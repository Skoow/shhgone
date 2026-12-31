package historique

import (
	"context"
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"strconv"
	"sync"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

	"github.com/skoow/shhdrop/server/internal/store"
)

// banc : horloge et relevé réglables.
type banc struct {
	now    time.Time
	lu     Compteurs // ce que rend Lire
	mois   Mois
	chemin string
}

func nouveauBanc(t *testing.T) *banc {
	t.Helper()
	return &banc{now: time.Date(2026, 12, 2, 10, 0, 0, 0, time.UTC), chemin: filepath.Join(t.TempDir(), "stats.db")}
}

func (b *banc) ouvrir(t *testing.T) *Historique {
	t.Helper()
	h, err := Ouvrir(Config{Chemin: b.chemin, Now: func() time.Time { return b.now }, Lire: func() (Compteurs, Mois) { return b.lu, b.mois },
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
// fini ; pics : plus haut.
func TestReleveEtMinuit(t *testing.T) {
	b := nouveauBanc(t)
	h := b.ouvrir(t)
	b.lu = Compteurs{Inscriptions: 3, OctetsRecus: 100, PicEnvois: 4, DisqueLibre: 500}
	releve(t, h)
	b.lu = Compteurs{Inscriptions: 5, OctetsRecus: 150, PicEnvois: 1, DisqueLibre: 480}
	releve(t, h)
	r := h.Resume()
	if a := r.Aujourdhui; a.Inscriptions != 5 || a.OctetsRecus != 150 || a.PicEnvois != 4 || a.DisqueLibre != 480 {
		t.Fatalf("aujourd'hui : %+v", a)
	}
	// Minuit : 2 inscriptions de plus avant le relevé.
	b.now = time.Date(2026, 12, 3, 0, 0, 0, 0, time.UTC)
	b.lu = Compteurs{Inscriptions: 7, OctetsRecus: 150, PicEnvois: 2, DisqueLibre: 470}
	releve(t, h)
	r = h.Resume()
	if r.Hier.Inscriptions != 7 || r.Hier.PicEnvois != 4 || r.Hier.DisqueLibre != 470 {
		t.Fatalf("hier : %+v", r.Hier)
	}
	if a := r.Aujourdhui; a.Inscriptions != 0 || a.PicEnvois != 2 || a.DisqueLibre != 470 {
		t.Fatalf("nouveau jour : %+v", a)
	}
	if r.Sept.Inscriptions != 7 || r.Sept.DisqueLibre != 0 {
		t.Fatalf("7 jours : %+v", r.Sept)
	}
}

// Au redémarrage, la journée en cours reprend ses totaux ; les compteurs du nouveau processus
// repartent de zéro et s'y ajoutent. Un relevé sans changement n'écrit rien.
func TestRepriseApresRedemarrage(t *testing.T) {
	b := nouveauBanc(t)
	h := b.ouvrir(t)
	b.lu = Compteurs{Inscriptions: 4, OctetsRecus: 9}
	releve(t, h)
	h.Close()

	b.now = b.now.Add(2 * time.Hour)
	b.lu = Compteurs{} // nouveau processus
	h2 := b.ouvrir(t)
	if a := h2.Resume().Aujourdhui; a.Inscriptions != 4 || a.OctetsRecus != 9 {
		t.Fatalf("repris : %+v", a)
	}
	b.lu = Compteurs{Inscriptions: 1}
	releve(t, h2)
	if a := h2.Resume().Aujourdhui; a.Inscriptions != 5 || a.OctetsRecus != 9 {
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
		if err := h.ecrire(j, Compteurs{Inscriptions: 1}); err != nil {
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

// Le serveur ne voit rien : stats.db n'a que deux tables, jours et mois, dont toutes les colonnes sont
// des entiers ≥ 0 (CHECK : ni texte, ni BLOB, ni réel, ni négatif) ; aucune colonne ne peut
// porter un identifiant, une adresse, un nom ou une heure. Fichier en 0600.
func TestServeurNeVoitRien(t *testing.T) {
	b := nouveauBanc(t)
	h := b.ouvrir(t)
	b.lu = Compteurs{Inscriptions: 1, OctetsRecus: 12345, DisqueLibre: 9}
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
	if !reflect.DeepEqual(objets, []string{"table:jours", "table:mois"}) {
		t.Fatalf("objets de stats.db : %v", objets)
	}
	rows, err = h.db.Query(`SELECT name, type FROM pragma_table_info('jours') UNION ALL SELECT name, type FROM pragma_table_info('mois')`)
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
	if n != len(champs)+1+reflect.TypeOf(Mois{}).NumField() {
		t.Fatalf("%d colonnes", n)
	}
	// Toute valeur non entière ou négative est refusée par la base elle-même.
	auj := jourUnix(b.now)
	for _, q := range []struct {
		sql string
		arg any
	}{
		{`UPDATE jours SET inscriptions=? WHERE jour=?`, "un identifiant"},
		{`UPDATE jours SET inscriptions=? WHERE jour=?`, []byte{1, 2, 3}},
		{`UPDATE jours SET inscriptions=? WHERE jour=?`, 1.5},
		{`UPDATE jours SET inscriptions=? WHERE jour=?`, -1},
		{`UPDATE jours SET jour=? WHERE jour=?`, auj + 3600},
	} {
		if _, err := h.db.Exec(q.sql, q.arg, auj); err == nil {
			t.Errorf("accepté : %s %v", q.sql, q.arg)
		}
	}
	for _, v := range []any{"un identifiant", []byte{1}, 1.5, -1} {
		if _, err := h.db.Exec(`UPDATE mois SET actifs=?`, v); err == nil {
			t.Errorf("mois : %v accepté", v)
		}
	}
	if _, err := h.db.Exec(`UPDATE mois SET mois=mois+86400`); err == nil {
		t.Error("mois : autre jour que le premier accepté")
	}
	// Chaque valeur de chaque ligne est un entier.
	var autres int
	if err := h.db.QueryRow(`SELECT count(*) FROM jours WHERE typeof(jour) != 'integer' OR typeof(inscriptions) != 'integer'`).Scan(&autres); err != nil || autres != 0 {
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

// Autre version : refus d'ouvrir (le service démarre sans historique).
func TestAutreVersion(t *testing.T) {
	b := nouveauBanc(t)
	h := b.ouvrir(t)
	h.db.Exec(`PRAGMA user_version=99`)
	h.Close()
	if _, err := Ouvrir(Config{Chemin: b.chemin, Now: time.Now, Lire: func() (Compteurs, Mois) { return Compteurs{}, Mois{} }}); !errors.Is(err, store.ErrVersion) {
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
	if _, err := db.Exec(`CREATE TABLE jours(jour INTEGER PRIMARY KEY, inscriptions INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID; PRAGMA user_version=` + strconv.Itoa(Version)); err != nil {
		t.Fatal(err)
	}
	db.Exec(`INSERT INTO jours VALUES(?, 3)`, jourUnix(b.now))
	db.Close()
	h := b.ouvrir(t)
	if a := h.Resume().Aujourdhui; a.Inscriptions != 3 || a.Erreurs5xxAutres != 0 {
		t.Fatalf("%+v", a)
	}
}

// Jours restants de disque et de plafond au rythme des 7 derniers jours.
func TestResumeEtDisque(t *testing.T) {
	b := nouveauBanc(t) // 2 décembre
	h := b.ouvrir(t)
	auj := jourUnix(b.now)
	h.ecrire(auj-7*jourS, Compteurs{DisqueLibre: 1400, OctetsUtilises: 300, Inscriptions: 10})
	h.ecrire(auj-8*jourS, Compteurs{Inscriptions: 6})
	h.ecrire(auj-2*jourS, Compteurs{Inscriptions: 4})
	h.ecrire(auj-1*jourS, Compteurs{Inscriptions: 1})
	b.lu = Compteurs{DisqueLibre: 700, OctetsUtilises: 650, Inscriptions: 2}
	releve(t, h)
	r := h.Resume()
	if r.Sept.Inscriptions != 15 || r.SeptAvant.Inscriptions != 6 || r.Hier.Inscriptions != 1 {
		t.Fatalf("périodes : %+v / %+v", r.Sept, r.SeptAvant)
	}
	// Disque : 700 octets pris en 7 jours, 700 restants → 7 jours ; plafond 1000 : 350 pris,
	// 350 restants → 7 jours.
	if r.JoursDisque != 7 || r.JoursPlafond != 7 {
		t.Fatalf("jours restants : %d, %d", r.JoursDisque, r.JoursPlafond)
	}
	// Courbes : jours finis, du plus ancien à la veille, un jour sans ligne à zéro.
	js, err := h.Jours()
	n := len(js)
	if err != nil || n != MaxJours || js[n-1].Jour != auj-jourS || js[n-1].Inscriptions != 1 || js[n-7].Jour != auj-7*jourS ||
		js[n-7].Inscriptions != 10 || js[n-6].Inscriptions != 0 || r.Jour != auj {
		t.Fatalf("jours : %+v (%v)", js, err)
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
	b.lu = Compteurs{Erreurs5xxCompte: 2, Paniques: 1}
	releve(t, h)
	b.now = b.now.Add(2 * time.Hour) // 12:37 : rien de nouveau pour les 5xx, une panique de plus
	b.lu = Compteurs{Erreurs5xxCompte: 2, Paniques: 2}
	releve(t, h)
	e := h.Resume().Erreurs
	dix := time.Date(2026, 12, 2, 10, 0, 0, 0, time.UTC).Unix()
	if e.Erreurs5xxCompte != (Erreur{DepuisDemarrage: 2, Aujourdhui: 2, DerniereHeure: dix}) ||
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
		Lire: func() (Compteurs, Mois) {
			if panique {
				panic("donnée inattendue")
			}
			return b.lu, b.mois
		}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { h.Close() })
	h.releveSur(true)
	if !h.Resume().EcritureRatee {
		t.Fatal("panique non comptée comme relevé raté")
	}
	panique = false
	h.releveSur(true)
	if h.Resume().EcritureRatee {
		t.Fatal("relevé suivant encore raté")
	}
}

// Écriture refusée au relevé de minuit : le jour fini reste en cours, rien n'est perdu, et il est
// écrit au relevé suivant.
func TestMinuitEcritureRefusee(t *testing.T) {
	b := nouveauBanc(t)
	h := b.ouvrir(t)
	b.lu = Compteurs{Inscriptions: 3}
	releve(t, h)
	if _, err := h.db.Exec(`CREATE TRIGGER plein BEFORE INSERT ON jours BEGIN SELECT RAISE(ABORT, 'plein'); END`); err != nil {
		t.Fatal(err)
	}
	b.now = time.Date(2026, 12, 3, 0, 0, 0, 0, time.UTC)
	b.lu.Inscriptions = 5
	if h.Releve() == nil {
		t.Fatal("témoin : écriture acceptée")
	}
	if _, err := h.db.Exec(`DROP TRIGGER plein`); err != nil {
		t.Fatal(err)
	}
	b.now = b.now.Add(time.Minute)
	releve(t, h)
	if r := h.Resume(); r.Hier.Inscriptions != 5 || r.Aujourdhui.Inscriptions != 0 {
		t.Fatalf("hier %+v, aujourd'hui %+v", r.Hier, r.Aujourdhui)
	}
}

// Run : relevé chaque minute, à minuit UTC, et un dernier à l'arrêt.
func TestRun(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		time.Sleep(24*time.Hour - 90*time.Second) // 23 h 58 min 30 s
		var lu atomic.Int64
		h, err := Ouvrir(Config{Chemin: filepath.Join(t.TempDir(), "stats.db"), Now: time.Now, Plafond: 1000,
			Lire: func() (Compteurs, Mois) { return Compteurs{Inscriptions: lu.Load()}, Mois{} }})
		if err != nil {
			t.Fatal(err)
		}
		ctx, cancel := context.WithCancel(context.Background())
		done := make(chan struct{})
		go func() { h.Run(ctx); close(done) }()
		attendu := func(quand string, hier, auj int64) {
			t.Helper()
			synctest.Wait()
			j := jourUnix(time.Now())
			v, err1 := h.ligne(j - jourS)
			a, err2 := h.ligne(j)
			if err := errors.Join(err1, err2); err != nil || v.Inscriptions != hier || a.Inscriptions != auj {
				t.Fatalf("%s : hier %d, aujourd'hui %d en base (%v)", quand, v.Inscriptions, a.Inscriptions, err)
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

func moisUnix(a int, m time.Month) int64 { return time.Date(a, m, 1, 0, 0, 0, 0, time.UTC).Unix() }

func lireMois(t *testing.T, h *Historique) []Mois {
	t.Helper()
	ms, err := h.Mois()
	if err != nil {
		t.Fatal(err)
	}
	return append(ms, h.Resume().Mois)
}

// Totaux du mois : différences ajoutées, comptes au dernier relevé, actifs au plus haut du mois (un compte
// supprimé ou déjà revenu le mois d'après ne l'abaisse pas) ; repris après un redémarrage, clos à minuit.
func TestMois(t *testing.T) {
	b := nouveauBanc(t) // 2 décembre 2026
	h := b.ouvrir(t)
	b.mois = Mois{Inscriptions: 3, Suppressions: 1, Depots: 100, OctetsRecus: 7, IdentifiantsTurn: 2, Comptes: 40, Actifs: 30}
	releve(t, h)
	h.Close()
	b.mois = Mois{Comptes: 40, Actifs: 30} // nouveau processus
	h = b.ouvrir(t)
	b.now = time.Date(2026, 12, 31, 23, 59, 0, 0, time.UTC)
	b.mois = Mois{Inscriptions: 1, Depots: 11, Comptes: 41, Actifs: 28}
	releve(t, h)
	b.now = time.Date(2027, 1, 1, 0, 0, 0, 0, time.UTC)
	b.mois = Mois{Inscriptions: 2, Depots: 12, Comptes: 42, Actifs: 12} // 12 déjà revenus en janvier
	releve(t, h)
	b.mois.Depots = 20
	releve(t, h)
	dec := Mois{Mois: moisUnix(2026, 12), Inscriptions: 5, Suppressions: 1, Depots: 112, OctetsRecus: 7, IdentifiantsTurn: 2, Comptes: 42, Actifs: 30}
	jan := Mois{Mois: moisUnix(2027, 1), Depots: 8, Comptes: 42, Actifs: 12}
	if ms := lireMois(t, h); !reflect.DeepEqual(ms, []Mois{dec, jan}) {
		t.Fatalf("mois : %+v", ms)
	}
	// Comptes illisibles un instant : dernières valeurs gardées.
	b.mois.Comptes, b.mois.Actifs = -1, -1
	releve(t, h)
	if ms := lireMois(t, h); ms[1] != jan {
		t.Fatalf("après une lecture ratée : %+v", ms[1])
	}
}

// Les mois restent au-delà de Garde jours.
func TestMoisSansLimite(t *testing.T) {
	b := nouveauBanc(t)
	h := b.ouvrir(t)
	b.mois = Mois{Inscriptions: 1}
	releve(t, h)
	b.now = b.now.AddDate(5, 0, 0)
	releve(t, h)
	if ms := lireMois(t, h); len(ms) != 2 || ms[0].Mois != moisUnix(2026, 12) || ms[0].Inscriptions != 1 {
		t.Fatalf("mois : %+v", ms)
	}
}

// Moins de MinActifs comptes actifs : ni leur nombre ni les dépôts du mois ne sont rendus, le mois en
// cours comme les mois finis ; sans actif ni dépôt, zéro.
func TestMoisPetitsNombres(t *testing.T) {
	b := nouveauBanc(t)
	h := b.ouvrir(t)
	for _, c := range []struct{ actifs, depots, a, d int64 }{{0, 0, 0, 0}, {0, 5, -1, -1}, {1, 5, -1, -1}, {9, 5, -1, -1}, {10, 5, 10, 5}} {
		b.mois = Mois{Depots: c.depots, Actifs: c.actifs, Comptes: 12}
		if m := h.Resume().Mois; m.Actifs != c.a || m.Depots != c.d || m.Comptes != 12 {
			t.Errorf("%d actifs : %+v", c.actifs, m)
		}
	}
	h.mois.Actifs, b.mois.Actifs = 9, 0
	b.now = b.now.AddDate(0, 1, 0)
	h.Resume()
	if m := lireMois(t, h)[0]; m.Actifs != -1 || m.Depots != -1 {
		t.Errorf("mois fini : %+v", m)
	}
}

// Page ouverte : chaque lecture donne la valeur de l'instant, sans rien écrire ; plusieurs lecteurs et
// le relevé de la minute ne comptent rien deux fois ; ce qui a été lu est écrit au relevé suivant.
func TestLectureEnDirect(t *testing.T) {
	var total atomic.Int64
	h, err := Ouvrir(Config{Chemin: filepath.Join(t.TempDir(), "stats.db"), Now: time.Now, Plafond: 1000,
		Lire: func() (Compteurs, Mois) {
			n := total.Load()
			return Compteurs{Inscriptions: n, DisqueLibre: 500}, Mois{Inscriptions: n, Actifs: 20}
		}})
	if err != nil {
		t.Fatal(err)
	}
	defer h.Close()
	// Avant tout relevé : le disque est déjà lu (pas de fausse alerte au redémarrage).
	if r := h.Resume(); r.Aujourdhui.DisqueLibre != 500 {
		t.Fatalf("premier état : %+v", r.Aujourdhui)
	}
	ecritures := func() (n int64) { h.db.QueryRow(`SELECT total_changes()`).Scan(&n); return n }
	avant := ecritures()
	var wg sync.WaitGroup
	for range 8 {
		wg.Go(func() {
			for range 200 {
				total.Add(1)
				h.Resume()
			}
		})
	}
	wg.Wait()
	if r := h.Resume(); r.Aujourdhui.Inscriptions != 1600 || r.Sept.Inscriptions != 0 || r.Mois.Inscriptions != 1600 {
		t.Fatalf("après 1600 : %+v, mois %+v", r.Aujourdhui, r.Mois)
	}
	if n := ecritures(); n != avant {
		t.Fatalf("%d écritures pour des lectures", n-avant)
	}
	releve(t, h)
	if c, err := h.ligne(jourUnix(time.Now())); err != nil || c.Inscriptions != 1600 {
		t.Fatalf("en base : %+v (%v)", c, err)
	}
}

// Changement de jour, de mois et d'année vu par une lecture avant le relevé de minuit : le jour fini est
// écrit, le nouveau repart de zéro, et un redémarrage reprend tout.
func TestLectureAuNouvelAn(t *testing.T) {
	b := nouveauBanc(t)
	b.now = time.Date(2026, 12, 31, 23, 59, 59, 0, time.UTC)
	h := b.ouvrir(t)
	b.lu, b.mois = Compteurs{Inscriptions: 4}, Mois{Inscriptions: 4, Depots: 9, Comptes: 30, Actifs: 30}
	h.Resume()
	b.now = time.Date(2027, 1, 1, 0, 0, 0, 0, time.UTC)
	b.mois.Actifs = 2
	verifier := func(quand string, h *Historique) {
		t.Helper()
		r := h.Resume()
		if r.Jour != b.now.Unix() || r.Hier.Inscriptions != 4 || r.Aujourdhui.Inscriptions != 0 || r.Sept.Inscriptions != 4 ||
			r.Mois.Mois != b.now.Unix() || r.Mois.Inscriptions != 0 {
			t.Fatalf("%s : %+v", quand, r)
		}
		if ms := lireMois(t, h); ms[0] != (Mois{Mois: moisUnix(2026, 12), Inscriptions: 4, Depots: 9, Comptes: 30, Actifs: 30}) {
			t.Fatalf("%s, décembre : %+v", quand, ms[0])
		}
		if js, _ := h.Jours(); js[len(js)-1].Inscriptions != 4 {
			t.Fatalf("%s, dernier jour fini : %+v", quand, js[len(js)-1])
		}
	}
	verifier("à minuit", h)
	h.Close()
	b.lu, b.mois = Compteurs{}, Mois{Comptes: 30, Actifs: 2}
	verifier("après un redémarrage", b.ouvrir(t))
}

// Lire peut passer minuit : l'heure est prise avant, les actifs de décembre ne vont jamais à janvier.
func TestLectureACheval(t *testing.T) {
	now := time.Date(2026, 12, 31, 23, 59, 59, 0, time.UTC)
	actifs := int64(500)
	h, err := Ouvrir(Config{Chemin: filepath.Join(t.TempDir(), "stats.db"), Now: func() time.Time { return now }, Plafond: 1,
		Lire: func() (Compteurs, Mois) {
			m := Mois{Actifs: actifs}
			now, actifs = time.Date(2027, 1, 1, 0, 0, 0, 0, time.UTC), 12
			return Compteurs{}, m
		}})
	if err != nil {
		t.Fatal(err)
	}
	defer h.Close()
	h.Resume()
	if m := h.Resume().Mois; m.Actifs != 12 {
		t.Fatalf("janvier : %+v", m)
	}
}

// Un an de jours finis, tous écrits : ce que /api/history relit (une fois à l'ouverture, puis à minuit).
func BenchmarkJours(b *testing.B) {
	bc := &banc{now: time.Date(2026, 12, 2, 10, 0, 0, 0, time.UTC), chemin: filepath.Join(b.TempDir(), "stats.db")}
	h, err := Ouvrir(Config{Chemin: bc.chemin, Now: func() time.Time { return bc.now }, Lire: func() (Compteurs, Mois) { return bc.lu, bc.mois }})
	if err != nil {
		b.Fatal(err)
	}
	defer h.Close()
	for j := range Garde {
		if _, err := h.db.Exec(`INSERT OR REPLACE INTO jours (jour) VALUES (?)`, h.jour-int64(j)*jourS); err != nil {
			b.Fatal(err)
		}
	}
	for b.Loop() {
		if js, err := h.Jours(); err != nil || len(js) != MaxJours {
			b.Fatal(len(js), err)
		}
	}
}
