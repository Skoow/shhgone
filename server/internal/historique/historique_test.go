package historique

import (
	"context"
	"database/sql"
	"os"
	"path/filepath"
	"reflect"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

	"github.com/skoow/shhdrop/server/internal/paiement"
)

// banc : horloge et relevé réglables.
type banc struct {
	now    time.Time
	lu     Compteurs // ce que rend Lire
	chemin string
}

func nouveauBanc(t *testing.T) *banc {
	t.Helper()
	return &banc{now: time.Date(2026, 12, 2, 10, 0, 0, 0, time.UTC), chemin: filepath.Join(t.TempDir(), "stats.db")}
}

func (b *banc) ouvrir(t *testing.T) *Historique {
	t.Helper()
	h, err := Ouvrir(Config{Chemin: b.chemin, Now: func() time.Time { return b.now }, Lire: func() Compteurs { return b.lu },
		Plafond: 1000})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { h.Close() })
	return h
}

func releve(t *testing.T, h *Historique) {
	t.Helper()
	if err := h.Releve(); err != nil {
		t.Fatal(err)
	}
}

func jourUnix(t time.Time) int64 { return jourDe(t) }

// Différences de relevés ajoutées au jour ; à minuit, ce qui précède le relevé reste au jour
// fini, les expéditeurs (quotas du jour, remis à zéro) vont au nouveau jour ; pics : plus haut.
func TestReleveEtMinuit(t *testing.T) {
	b := nouveauBanc(t)
	h := b.ouvrir(t)
	b.lu = Compteurs{PartagesCrees: 3, OctetsRecus: 100, Expediteurs: 2, PicEnvois: 4, DisqueLibre: 500}
	releve(t, h)
	b.lu = Compteurs{PartagesCrees: 5, OctetsRecus: 150, Expediteurs: 3, PicEnvois: 1, DisqueLibre: 480}
	releve(t, h)
	r := h.Resume()
	if a := r.Aujourdhui; a.PartagesCrees != 5 || a.OctetsRecus != 150 || a.Expediteurs != 3 || a.PicEnvois != 4 || a.DisqueLibre != 480 {
		t.Fatalf("aujourd'hui : %+v", a)
	}
	// Minuit : 2 partages de plus avant le relevé ; les quotas ont déjà tourné (1 expéditeur).
	b.now = time.Date(2026, 12, 3, 0, 0, 0, 0, time.UTC)
	b.lu = Compteurs{PartagesCrees: 7, OctetsRecus: 150, Expediteurs: 1, PicEnvois: 2, DisqueLibre: 470}
	releve(t, h)
	r = h.Resume()
	if r.Hier.PartagesCrees != 7 || r.Hier.Expediteurs != 3 || r.Hier.PicEnvois != 4 || r.Hier.DisqueLibre != 470 {
		t.Fatalf("hier : %+v", r.Hier)
	}
	if a := r.Aujourdhui; a.PartagesCrees != 0 || a.Expediteurs != 1 || a.PicEnvois != 2 || a.DisqueLibre != 470 {
		t.Fatalf("nouveau jour : %+v", a)
	}
	if r.Sept.PartagesCrees != 7 || r.Sept.Expediteurs != 3 || r.Sept.DisqueLibre != 0 || r.JoursGardes != 2 {
		t.Fatalf("7 jours : %+v (%d jours)", r.Sept, r.JoursGardes)
	}
}

// Au redémarrage, la journée en cours reprend ses totaux ; les compteurs du nouveau processus
// repartent de zéro et s'y ajoutent. Un relevé sans changement n'écrit rien.
func TestRepriseApresRedemarrage(t *testing.T) {
	b := nouveauBanc(t)
	h := b.ouvrir(t)
	b.lu = Compteurs{PartagesCrees: 4, VentesProAn: 1, Expediteurs: 5}
	releve(t, h)
	h.Close()

	b.now = b.now.Add(2 * time.Hour)
	b.lu = Compteurs{} // nouveau processus
	h2 := b.ouvrir(t)
	if a := h2.Resume().Aujourdhui; a.PartagesCrees != 4 || a.VentesProAn != 1 || a.Expediteurs != 5 {
		t.Fatalf("repris : %+v", a)
	}
	b.lu = Compteurs{PartagesCrees: 1, Expediteurs: 2} // quotas du nouveau processus : plus bas
	releve(t, h2)
	if a := h2.Resume().Aujourdhui; a.PartagesCrees != 5 || a.Expediteurs != 5 {
		t.Fatalf("après reprise : %+v", a)
	}
	var avant, apres int64
	h2.db.QueryRow(`SELECT total_changes()`).Scan(&avant)
	releve(t, h2) // rien de nouveau
	h2.db.QueryRow(`SELECT total_changes()`).Scan(&apres)
	if apres != avant {
		t.Fatalf("écriture sans changement : %d → %d", avant, apres)
	}
	// Ce qui est en base est ce que montre la page.
	c, err := h2.ligne(jourUnix(b.now))
	if err != nil || c != h2.Resume().Aujourdhui {
		t.Fatalf("base %+v, mémoire %+v (%v)", c, h2.Resume().Aujourdhui, err)
	}
}

// 400 jours gardés (aujourd'hui compris) : le 400e jour avant est effacé, à l'ouverture et au
// passage de minuit.
func TestPurge400Jours(t *testing.T) {
	b := nouveauBanc(t)
	h := b.ouvrir(t)
	auj := jourUnix(b.now)
	for _, j := range []int64{auj - 400*jourS, auj - 399*jourS, auj - 1*jourS} {
		if err := h.ecrire(j, Compteurs{PartagesCrees: 1}); err != nil {
			t.Fatal(err)
		}
	}
	h.Close()
	h = b.ouvrir(t)
	present := func(j int64) bool {
		var n int
		h.db.QueryRow(`SELECT count(*) FROM jours WHERE jour=?`, j).Scan(&n)
		return n == 1
	}
	if present(auj-400*jourS) || !present(auj-399*jourS) || !present(auj-jourS) {
		t.Fatal("purge à l'ouverture")
	}
	b.now = b.now.Add(24 * time.Hour)
	releve(t, h)
	if present(auj-399*jourS) || !present(auj-jourS) {
		t.Fatal("purge au passage de minuit")
	}
}

// Le serveur ne voit rien : stats.db n'a qu'une table, jours, dont toutes les colonnes sont
// des entiers ≥ 0 (CHECK : ni texte, ni BLOB, ni réel, ni négatif) ; aucune colonne ne peut
// porter un identifiant, une adresse, un nom ou une heure. Fichier en 0600.
func TestServeurNeVoitRien(t *testing.T) {
	b := nouveauBanc(t)
	h := b.ouvrir(t)
	b.lu = Compteurs{PartagesCrees: 1, OctetsRecus: 12345, DisqueLibre: 9}
	releve(t, h)

	var objets []string
	rows, err := h.db.Query(`SELECT type || ':' || name FROM sqlite_master`)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var o string
		rows.Scan(&o)
		objets = append(objets, o)
	}
	rows.Close()
	if !reflect.DeepEqual(objets, []string{"table:jours"}) {
		t.Fatalf("objets de stats.db : %v", objets)
	}
	rows, err = h.db.Query(`SELECT name, type FROM pragma_table_info('jours')`)
	if err != nil {
		t.Fatal(err)
	}
	n := 0
	for rows.Next() {
		var nom, ty string
		rows.Scan(&nom, &ty)
		if ty != "INTEGER" {
			t.Errorf("colonne %s : %s", nom, ty)
		}
		n++
	}
	rows.Close()
	if n != len(champs)+1 {
		t.Fatalf("%d colonnes", n)
	}
	// Toute valeur non entière ou négative est refusée par la base elle-même.
	auj := jourUnix(b.now)
	for _, q := range []struct {
		sql string
		arg any
	}{
		{`UPDATE jours SET partages_crees=? WHERE jour=?`, "un identifiant"},
		{`UPDATE jours SET partages_crees=? WHERE jour=?`, []byte{1, 2, 3}},
		{`UPDATE jours SET partages_crees=? WHERE jour=?`, 1.5},
		{`UPDATE jours SET partages_crees=? WHERE jour=?`, -1},
		{`UPDATE jours SET jour=? WHERE jour=?`, auj + 3600},
	} {
		if _, err := h.db.Exec(q.sql, q.arg, auj); err == nil {
			t.Errorf("accepté : %s %v", q.sql, q.arg)
		}
	}
	// Chaque valeur de chaque ligne est un entier.
	var autres int
	if err := h.db.QueryRow(`SELECT count(*) FROM jours WHERE typeof(jour) != 'integer' OR typeof(partages_crees) != 'integer'`).Scan(&autres); err != nil || autres != 0 {
		t.Fatal(autres, err)
	}
	// Le type Compteurs ne porte que des entiers (un champ texte ajouté plus tard échoue ici
	// et à l'initialisation du paquet).
	ty := reflect.TypeOf(Compteurs{})
	for i := 0; i < ty.NumField(); i++ {
		if ty.Field(i).Type.Kind() != reflect.Int64 {
			t.Errorf("champ %s : %s", ty.Field(i).Name, ty.Field(i).Type)
		}
	}
	for _, f := range []string{b.chemin, b.chemin + "-wal"} {
		fi, err := os.Stat(f)
		if err != nil {
			t.Fatal(err)
		}
		if fi.Mode().Perm() != 0o600 {
			t.Errorf("%s : %v", f, fi.Mode().Perm())
		}
	}
}

// Version plus récente : refus d'ouvrir (le service démarre sans historique).
func TestVersionPlusRecente(t *testing.T) {
	b := nouveauBanc(t)
	h := b.ouvrir(t)
	h.db.Exec(`PRAGMA user_version=99`)
	h.Close()
	if _, err := Ouvrir(Config{Chemin: b.chemin, Now: time.Now, Lire: func() Compteurs { return Compteurs{} }}); err != ErrPlusRecente {
		t.Fatal(err)
	}
}

// Colonne ajoutée par une version plus récente du code : ajoutée à l'ouverture, 0 pour les
// jours d'avant.
func TestColonneAjoutee(t *testing.T) {
	b := nouveauBanc(t)
	db, err := sql.Open("sqlite", "file:"+b.chemin)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`CREATE TABLE jours(jour INTEGER PRIMARY KEY, partages_crees INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID`); err != nil {
		t.Fatal(err)
	}
	db.Exec(`INSERT INTO jours VALUES(?, 3)`, jourUnix(b.now))
	db.Close()
	h := b.ouvrir(t)
	if a := h.Resume().Aujourdhui; a.PartagesCrees != 3 || a.Erreurs5xxAutres != 0 {
		t.Fatalf("%+v", a)
	}
}

// Chiffre d'affaires estimé : pass vendus × prix public (offres.go), par jour, mois et total ;
// jours restants de disque et de plafond au rythme des 7 derniers jours.
func TestResumeCAEtDisque(t *testing.T) {
	b := nouveauBanc(t) // 2 décembre
	h := b.ouvrir(t)
	auj := jourUnix(b.now)
	// 25 novembre (7 jours avant) : 1 Pro an ; 30 novembre : 2 Plus mois ; 1er décembre : 1 Pro mois.
	h.ecrire(auj-7*jourS, Compteurs{VentesProAn: 1, DisqueLibre: 1400, OctetsUtilises: 300, PartagesCrees: 10})
	h.ecrire(auj-2*jourS, Compteurs{VentesPlusMois: 2, PartagesCrees: 4})
	h.ecrire(auj-1*jourS, Compteurs{VentesProMois: 1, PartagesCrees: 1})
	b.lu = Compteurs{VentesPlusAn: 1, DisqueLibre: 700, OctetsUtilises: 650, PartagesCrees: 2}
	releve(t, h)
	r := h.Resume()
	prix := paiement.Prix
	if r.CAJour != prix(paiement.Plus, paiement.JoursAn) ||
		r.CAMois != prix(paiement.Plus, paiement.JoursAn)+prix(paiement.Pro, paiement.JoursMois) ||
		r.CATotal != r.CAMois+2*prix(paiement.Plus, paiement.JoursMois)+prix(paiement.Pro, paiement.JoursAn) {
		t.Fatalf("CA : %+v", r)
	}
	if r.Sept.PartagesCrees != 7 || r.SeptAvant.PartagesCrees != 10 || r.Hier.PartagesCrees != 1 {
		t.Fatalf("périodes : %+v / %+v", r.Sept, r.SeptAvant)
	}
	// Disque : 700 octets pris en 7 jours, 700 restants → 7 jours ; plafond 1000 : 350 pris,
	// 350 restants → 7 jours.
	if r.JoursDisque != 7 || r.JoursPlafond != 7 {
		t.Fatalf("jours restants : %d, %d", r.JoursDisque, r.JoursPlafond)
	}
	// Courbes : 10 jours, du plus ancien au plus récent, un jour sans ligne à zéro.
	js, err := h.Jours(10)
	if err != nil || len(js) != 10 || js[9].Jour != auj || js[2].Jour != auj-7*jourS || js[2].VentesProAn != 1 ||
		js[3].PartagesCrees != 0 || js[9].CAEstime != r.CAJour {
		t.Fatalf("jours : %+v (%v)", js, err)
	}
	if js, _ := h.Jours(1000); len(js) != MaxJours {
		t.Fatalf("plafond des jours : %d", len(js))
	}
}

// Sans 7 jours d'historique : jours restants inconnus (-1) ; disque qui ne baisse pas : -2.
func TestJoursRestantsInconnus(t *testing.T) {
	b := nouveauBanc(t)
	h := b.ouvrir(t)
	b.lu = Compteurs{DisqueLibre: 100}
	releve(t, h)
	if r := h.Resume(); r.JoursDisque != -1 || r.JoursPlafond != -1 {
		t.Fatalf("%+v", r)
	}
	h.ecrire(jourUnix(b.now)-7*jourS, Compteurs{DisqueLibre: 90, OctetsUtilises: 0})
	releve(t, h)
	if r := h.Resume(); r.JoursDisque != -2 || r.JoursPlafond != -2 {
		t.Fatalf("%+v", r)
	}
}

// Erreurs et problèmes : depuis le démarrage (relevé du processus), aujourd'hui (repris après
// un redémarrage), et heure de la dernière apparition, arrondie à l'heure, en mémoire.
func TestErreursEtDerniereHeure(t *testing.T) {
	b := nouveauBanc(t) // 10:00
	h := b.ouvrir(t)
	b.now = b.now.Add(37 * time.Minute)
	b.lu = Compteurs{Erreurs5xxSalons: 2, Paniques: 1}
	releve(t, h)
	b.now = b.now.Add(2 * time.Hour) // 12:37 : rien de nouveau pour les 5xx, une panique de plus
	b.lu = Compteurs{Erreurs5xxSalons: 2, Paniques: 2}
	releve(t, h)
	e := h.Resume().Erreurs
	dix := time.Date(2026, 12, 2, 10, 0, 0, 0, time.UTC).Unix()
	if e.Erreurs5xxSalons != (Erreur{DepuisDemarrage: 2, Aujourdhui: 2, DerniereHeure: dix}) ||
		e.Paniques != (Erreur{DepuisDemarrage: 2, Aujourdhui: 2, DerniereHeure: dix + 2*3600}) ||
		e.VidagesWalRates != (Erreur{}) {
		t.Fatalf("erreurs : %+v", e)
	}
	h.Close()
	b.lu = Compteurs{}
	h = b.ouvrir(t) // redémarrage : le jour reste, le démarrage et l'heure repartent de zéro
	if e := h.Resume().Erreurs; e.Paniques != (Erreur{Aujourdhui: 2}) {
		t.Fatalf("après redémarrage : %+v", e.Paniques)
	}
}

// Chaque catégorie d'erreur de Compteurs a sa ligne dans Erreurs, et rien d'autre n'y est.
func TestErreursCommeCompteurs(t *testing.T) {
	var cols []string
	for _, f := range champs {
		if f.erreur {
			cols = append(cols, f.col)
		}
	}
	ty := reflect.TypeOf(Erreurs{})
	var noms []string
	for i := 0; i < ty.NumField(); i++ {
		noms = append(noms, ty.Field(i).Tag.Get("json"))
	}
	if !reflect.DeepEqual(cols, noms) {
		t.Fatalf("Compteurs %v\nErreurs %v", cols, noms)
	}
	if len(champs) > 64 {
		t.Fatal("dernieres trop court")
	}
}

// Une panique pendant un relevé (lecture des compteurs) n'arrête plus le serveur : le relevé
// compte comme raté, le verrou est rendu et le relevé suivant a lieu normalement.
func TestReleveSurPanique(t *testing.T) {
	b := nouveauBanc(t)
	panique := true
	h, err := Ouvrir(Config{Chemin: b.chemin, Now: func() time.Time { return b.now }, Plafond: 1000,
		Lire: func() Compteurs {
			if panique {
				panic("donnée inattendue")
			}
			return b.lu
		}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { h.Close() })
	h.releveSur()
	if !h.Resume().EcritureRatee {
		t.Fatal("panique non comptée comme relevé raté")
	}
	panique = false
	h.releveSur()
	if h.Resume().EcritureRatee {
		t.Fatal("relevé suivant encore raté")
	}
}

// Écriture refusée au relevé de minuit : le jour fini reste en cours, rien n'est perdu, et il est
// écrit au relevé suivant.
func TestMinuitEcritureRefusee(t *testing.T) {
	b := nouveauBanc(t)
	h := b.ouvrir(t)
	b.lu = Compteurs{PartagesCrees: 3}
	releve(t, h)
	if _, err := h.db.Exec(`CREATE TRIGGER plein BEFORE INSERT ON jours BEGIN SELECT RAISE(ABORT, 'plein'); END`); err != nil {
		t.Fatal(err)
	}
	b.now = time.Date(2026, 12, 3, 0, 0, 0, 0, time.UTC)
	b.lu.PartagesCrees = 5
	if h.Releve() == nil {
		t.Fatal("témoin : écriture acceptée")
	}
	if _, err := h.db.Exec(`DROP TRIGGER plein`); err != nil {
		t.Fatal(err)
	}
	b.now = b.now.Add(time.Minute)
	releve(t, h)
	if r := h.Resume(); r.Hier.PartagesCrees != 5 || r.Aujourdhui.PartagesCrees != 0 {
		t.Fatalf("hier %+v, aujourd'hui %+v", r.Hier, r.Aujourdhui)
	}
}

// Run : relevé chaque minute, à minuit UTC, et un dernier à l'arrêt.
func TestRun(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		time.Sleep(24*time.Hour - 90*time.Second) // 23 h 58 min 30 s
		var lu atomic.Int64
		h, err := Ouvrir(Config{Chemin: filepath.Join(t.TempDir(), "stats.db"), Now: time.Now, Plafond: 1000,
			Lire: func() Compteurs { return Compteurs{PartagesCrees: lu.Load()} }})
		if err != nil {
			t.Fatal(err)
		}
		ctx, cancel := context.WithCancel(context.Background())
		done := make(chan struct{})
		go func() { h.Run(ctx); close(done) }()
		attendu := func(quand string, hier, auj int64) {
			t.Helper()
			synctest.Wait()
			if r := h.Resume(); r.Hier.PartagesCrees != hier || r.Aujourdhui.PartagesCrees != auj {
				t.Fatalf("%s : hier %d, aujourd'hui %d", quand, r.Hier.PartagesCrees, r.Aujourdhui.PartagesCrees)
			}
		}
		lu.Store(1)
		time.Sleep(61 * time.Second)
		attendu("après une minute", 0, 1)
		lu.Store(3)
		time.Sleep(30 * time.Second) // minuit passé d'une seconde
		attendu("à minuit", 3, 0)
		lu.Store(4)
		cancel()
		<-done
		attendu("à l'arrêt", 3, 1)
		if err := h.Close(); err != nil {
			t.Fatal(err)
		}
	})
}
