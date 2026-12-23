package paiement

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/paris"
	_ "modernc.org/sqlite"
)

// faux : prestataire de test ; Lire rend les événements posés.
type faux struct {
	moyen Moyen
	url   string
	err   error
	evs   []Evenement
	vu    []Demande
}

func (f *faux) Moyen() Moyen { return f.moyen }
func (f *faux) Nom() string  { return "faux" }
func (f *faux) Creer(_ context.Context, d Demande) (Session, error) {
	f.vu = append(f.vu, d)
	return Session{URL: f.url}, f.err
}
func (f *faux) Lire(context.Context, http.Header, []byte) ([]Evenement, error) { return f.evs, f.err }
func (f *faux) Origines() []string                                             { return []string{"https://paie.example/"} }

type banc struct {
	s   *Service
	db  *sql.DB
	f   *faux
	now time.Time
}

// nouveauBanc : service avec un faux prestataire de carte (seul moyen, D42-121).
func nouveauBanc(t testing.TB) *banc {
	t.Helper()
	db, err := OuvrirBase(filepath.Join(t.TempDir(), "paiements.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	b := &banc{db: db, f: &faux{moyen: Carte, url: "https://paie.example/c/1"}, now: time.Date(2026, 11, 19, 15, 4, 5, 0, time.UTC)}
	b.s, err = NewService(Config{DB: db, Now: func() time.Time { return b.now }, Origine: "https://shhgone.test",
		Prestataires: []Prestataire{b.f}})
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func passN(n byte) Pass {
	var p Pass
	for i := range p {
		p[i] = n
	}
	return p
}

var plusMois = Formule{Plus, JoursMois, Carte}

// commander : commande créée, rend son identifiant (vu par le faux prestataire).
func (b *banc) commander(t testing.TB, p Pass, f Formule) Commande {
	t.Helper()
	u, err := b.s.Commander(context.Background(), p, f, true)
	if err != nil || u != b.f.url {
		t.Fatal(u, err)
	}
	return b.f.vu[len(b.f.vu)-1].Commande
}

func (b *banc) webhook(t testing.TB, evs ...Evenement) error {
	t.Helper()
	b.f.evs = evs
	return b.s.Webhook(context.Background(), b.f, nil, nil)
}

func confirme(c Commande, ref string, montant int64) Evenement {
	return Evenement{Sorte: Confirme, Commande: c, AvecCommande: true, Ref: ref, Montant: montant, Devise: "eur"}
}

func (b *banc) etat(t *testing.T, p Pass) Etat {
	t.Helper()
	e, err := b.s.EtatDe(p)
	if err != nil {
		t.Fatal(err)
	}
	return e
}

func TestCommanderDemande(t *testing.T) {
	b := nouveauBanc(t)
	c := b.commander(t, passN(1), plusMois)
	d := b.f.vu[0]
	if d.Retour != "https://shhgone.test/pricing/return" || d.Webhook != "https://shhgone.test/api/payment/webhook/faux" ||
		d.Montant != 1000 || d.RenonciationHeure != b.now.Unix() {
		t.Fatalf("%+v", d)
	}
	if e := b.etat(t, passN(1)); e.Etat != "attente" || e.Offre != Plus || e.Fin != 0 {
		t.Fatalf("%+v", e)
	}
	// La base ne garde que l'empreinte du pass, jamais le pass ; les colonnes de l'ancien
	// système d'abonnement (gardées sans migration, D42-44) restent à 0 et NULL.
	q := passN(1).Empreinte()
	var n int
	b.db.QueryRow(`SELECT count(*) FROM commandes WHERE id=? AND q=? AND moyen=1 AND renouvelle=0 AND abonnement IS NULL`, c[:], q[:]).Scan(&n)
	if n != 1 {
		t.Fatal("commande absente, ou colonnes d'abonnement remplies")
	}
	p := passN(1)
	var pleins int
	b.db.QueryRow(`SELECT count(*) FROM commandes WHERE q=?`, p[:]).Scan(&pleins)
	if pleins != 0 {
		t.Fatal("pass gardé en clair")
	}
}

// D42-45 : le pays de l'acheteur n'est ni demandé, ni transmis au prestataire, ni gardé. Rien
// dans la demande faite au prestataire, aucune colonne de paiements.db, et après une commande
// payée aucune valeur de la base n'est un texte (hors la table des noms d'accès offerts, vide ici).
func TestAucunPays(t *testing.T) {
	interdits := []string{"pays", "country", "locale", "langue", "adresse", "ip"}
	var champs func(ty reflect.Type, chemin string)
	champs = func(ty reflect.Type, chemin string) {
		for i := 0; i < ty.NumField(); i++ {
			f := ty.Field(i)
			for _, m := range interdits {
				if strings.EqualFold(f.Name, m) || strings.Contains(strings.ToLower(f.Name), "pays") || strings.Contains(strings.ToLower(f.Name), "country") {
					t.Errorf("champ interdit : %s.%s", chemin, f.Name)
				}
			}
			if f.Type.Kind() == reflect.Struct {
				champs(f.Type, chemin+"."+f.Name)
			}
		}
	}
	champs(reflect.TypeOf(Demande{}), "Demande")
	champs(reflect.TypeOf(Etat{}), "Etat")

	b := nouveauBanc(t)
	c := b.commander(t, passN(1), plusMois)
	if err := b.webhook(t, confirme(c, "np_1", 1000)); err != nil {
		t.Fatal(err)
	}
	tables, err := b.db.Query(`SELECT name FROM sqlite_master WHERE type='table'`)
	if err != nil {
		t.Fatal(err)
	}
	var noms []string
	for tables.Next() {
		var n string
		tables.Scan(&n)
		noms = append(noms, n)
	}
	tables.Close()
	if len(noms) < 5 {
		t.Fatal("tables de paiements.db :", noms)
	}
	lignes := 0
	for _, table := range noms {
		rows, err := b.db.Query(`SELECT * FROM "` + table + `"`)
		if err != nil {
			t.Fatal(table, err)
		}
		cols, _ := rows.Columns()
		for _, col := range cols {
			for _, m := range interdits {
				if strings.Contains(strings.ToLower(col), m) {
					t.Errorf("colonne interdite : %s.%s", table, col)
				}
			}
		}
		for rows.Next() {
			lignes++
			vals := make([]any, len(cols))
			ptrs := make([]any, len(cols))
			for i := range vals {
				ptrs[i] = &vals[i]
			}
			if err := rows.Scan(ptrs...); err != nil {
				t.Fatal(err)
			}
			for i, v := range vals {
				if s, ok := v.(string); ok {
					t.Errorf("texte gardé dans %s.%s : %q", table, cols[i], s)
				}
				// Blobs : identifiants et empreintes de 16 ou 32 octets, clés d'émission ; jamais
				// un code de pays (2 ou 3 octets).
				if o, ok := v.([]byte); ok && len(o) < 16 {
					t.Errorf("valeur courte gardée dans %s.%s : %x", table, cols[i], o)
				}
			}
		}
		rows.Close()
	}
	if lignes < 3 {
		t.Fatal("base presque vide : le test ne prouve rien", lignes)
	}
}

func TestCommanderRefus(t *testing.T) {
	b := nouveauBanc(t)
	ctx := context.Background()
	if _, err := b.s.Commander(ctx, passN(1), plusMois, false); err != ErrRenonciation {
		t.Error("sans renonciation", err)
	}
	// Moyens retirés (2 et 3), période ou offre inconnue : formule refusée.
	for _, f := range []Formule{{Plus, JoursMois, 3}, {Plus, JoursAn, 2}, {Plus, JoursAn, 0}, {Plus, 31, Carte}, {0, JoursAn, Carte}} {
		if _, err := b.s.Commander(ctx, passN(1), f, true); err != ErrFormule {
			t.Errorf("%+v : %v", f, err)
		}
	}
	if len(b.f.vu) != 0 {
		t.Error("prestataire appelé pour une commande refusée")
	}
	b.commander(t, passN(1), plusMois)
	if _, err := b.s.Commander(ctx, passN(1), plusMois, true); err != ErrConflit {
		t.Error("même pass deux fois", err)
	}
	// Adresse de redirection hors de la liste : refus, commande effacée.
	for _, u := range []string{"https://evil.example/x", "https://paie.example/", "https://paie.example/a b",
		"http://paie.example/x", "https://paie.example.evil/x", "https://paie.example/\n"} {
		b.f.url = u
		if _, err := b.s.Commander(ctx, passN(2), plusMois, true); err != ErrPrestataire {
			t.Errorf("%q : %v", u, err)
		}
	}
	if e := b.etat(t, passN(2)); e.Etat != "inconnue" {
		t.Error("commande refusée gardée", e)
	}
	// Erreur du prestataire : commande effacée.
	b.f.url, b.f.err = "https://paie.example/ok", errors.New("panne")
	if _, err := b.s.Commander(ctx, passN(3), plusMois, true); err == nil {
		t.Error("panne acceptée")
	}
	var n int
	b.db.QueryRow(`SELECT count(*) FROM commandes`).Scan(&n)
	if n != 1 {
		t.Error("commandes", n)
	}
}

// Plafond des commandes en attente (§8) : seules les commandes encore en attente ET
// créées dans les dernières heures bloquent les ventes.
func TestCommanderPlafondEnAttente(t *testing.T) {
	b := nouveauBanc(t)
	passI := func(i int) Pass {
		p := passN(0xee)
		p[0], p[1], p[2] = byte(i), byte(i>>8), byte(i>>16)
		return p
	}
	// 1 000 commandes en attente d'il y a plus de 4 heures (gardées 7 jours) : ne bloquent rien.
	for i := 0; i < maxEnAttente; i++ {
		c, _ := nouvelleCommande()
		q := passI(i).Empreinte()
		if _, err := b.db.Exec(`INSERT INTO commandes VALUES(?,?,1,30,0,3,1,NULL,0,0)`, c[:], q[:]); err != nil {
			t.Fatal(err)
		}
	}
	n := 0
	commander := func() error {
		n++
		_, err := b.s.Commander(context.Background(), passI(100000+n), plusMois, true)
		return err
	}
	// 1 000 commandes récentes, en attente : la suivante est refusée.
	for i := 0; i < maxEnAttente; i++ {
		if err := commander(); err != nil {
			t.Fatal(i, err)
		}
		if i == maxEnAttente/2 {
			b.now = b.now.Add(2 * time.Hour) // réparties sur plusieurs heures
		}
	}
	if err := commander(); err != ErrOccupe {
		t.Fatal("plafond", err)
	}
	// Après 4 heures, les premières ne sont plus récentes : une vente passe de nouveau…
	b.now = b.now.Add(2 * time.Hour)
	if err := commander(); err != nil {
		t.Fatal("vieilles commandes encore comptées", err)
	}
	// … et la ligne reste gardée (paiement tardif encore crédité).
	var lignes int
	b.db.QueryRow(`SELECT count(*) FROM commandes WHERE etat=?`, etatAttente).Scan(&lignes)
	if lignes != 2*maxEnAttente+1 {
		t.Fatal("lignes", lignes)
	}
	// Récentes mais payées (ou non abouties) : plus en attente, ne bloquent pas.
	b2 := nouveauBanc(t)
	for i := 0; i < maxEnAttente; i++ {
		b2.s.compterRecente(b2.now, 1)
	}
	if _, err := b2.s.Commander(context.Background(), passN(1), plusMois, true); err != nil {
		t.Fatal("récentes mais pas en attente", err)
	}
	// Un échec chez le prestataire efface la commande et la retire du compte.
	b3 := nouveauBanc(t)
	b3.f.err = errors.New("panne")
	b3.s.Commander(context.Background(), passN(2), plusMois, true)
	if b3.s.nRecentes(b3.now) != 0 {
		t.Fatal("commande effacée encore comptée")
	}
}

func TestConfirmeCrediteUneFois(t *testing.T) {
	b := nouveauBanc(t)
	c := b.commander(t, passN(1), plusMois)
	auj := jourDe(b.now)
	for i := 0; i < 3; i++ { // rejeu, double livraison
		if err := b.webhook(t, confirme(c, "pi_1", 1000)); err != nil {
			t.Fatal(err)
		}
	}
	e := b.etat(t, passN(1))
	if e.Etat != "payee" || e.Offre != Plus || e.Fin != auj+30*jourS {
		t.Fatalf("%+v", e)
	}
	// Même paiement apporté par un autre événement sans commande (retrouvé par sa référence) : rien.
	if err := b.webhook(t, Evenement{Sorte: Confirme, Ref: "pi_1", Montant: 1000, Devise: "eur"}); err != nil {
		t.Fatal(err)
	}
	if e := b.etat(t, passN(1)); e.Fin != auj+30*jourS {
		t.Fatal("crédité deux fois", e)
	}
	var refs int
	b.db.QueryRow(`SELECT count(*) FROM refs`).Scan(&refs)
	if refs != 1 {
		t.Fatal("références", refs)
	}
	// Second paiement de la même commande (autre référence), deux jours avant la fin : un mois
	// du calendrier de plus à partir de la fin (19 décembre → 19 janvier, 31 jours).
	b.now = b.now.Add(28 * 24 * time.Hour)
	if err := b.webhook(t, confirme(c, "in_2", 1000)); err != nil {
		t.Fatal(err)
	}
	if e := b.etat(t, passN(1)); e.Fin != ajouterMois(auj, 2, quantieme(auj)) {
		t.Fatal("second paiement avant la fin", e)
	}
	// Paiement arrivé 7 jours après la fin : la période part du jour du paiement, pas de
	// l'ancienne fin (« ça part du moment où il a payé »).
	b.now = b.now.Add(40 * 24 * time.Hour)
	if err := b.webhook(t, confirme(c, "in_3", 1000)); err != nil {
		t.Fatal(err)
	}
	paye := jourDe(b.now)
	if e := b.etat(t, passN(1)); e.Fin != ajouterMois(paye, 1, quantieme(paye)) {
		t.Fatal("paiement après la fin", e)
	}
	// Paiement suivant, pass en cours : s'ajoute à la fin.
	b.now = b.now.Add(24 * 24 * time.Hour)
	if err := b.webhook(t, confirme(c, "in_4", 1000)); err != nil {
		t.Fatal(err)
	}
	if e := b.etat(t, passN(1)); e.Etat != "payee" || e.Fin != ajouterMois(paye, 2, quantieme(paye)) {
		t.Fatal("paiement suivant", e)
	}
	// Second paiement au montant inattendu : compté en anomalie, aucun crédit, le pass payé
	// reste « payee » jusqu'à sa fin.
	if err := b.webhook(t, confirme(c, "in_5", 1)); err != nil {
		t.Fatal(err)
	}
	if e := b.etat(t, passN(1)); e.Etat != "payee" || e.Fin != ajouterMois(paye, 2, quantieme(paye)) {
		t.Fatal("montant inattendu sur un pass payé", e)
	}
	// Confirmation sans référence : refusée (rien ne garantirait l'idempotence), aucun crédit.
	if err := b.webhook(t, Evenement{Sorte: Confirme, Commande: c, AvecCommande: true, Montant: 1000, Devise: "eur"}); err == nil {
		t.Fatal("confirmation sans référence acceptée")
	}
	if e := b.etat(t, passN(1)); e.Fin != ajouterMois(paye, 2, quantieme(paye)) {
		t.Fatal("crédit sans référence", e)
	}
}

// D42-44 : plus aucune marge après la fin (elle couvrait le prélèvement d'un abonnement). Le
// pass s'arrête exactement à fin_jour, pour le mois comme pour l'an : la veille il donne des
// jetons, le jour de sa fin plus rien ; un pass révoqué ne donne rien.
func TestPassSArretePileASaFin(t *testing.T) {
	b := nouveauBanc(t)
	c := b.commander(t, passN(1), plusMois)
	u := b.commander(t, passN(2), Formule{Plus, JoursAn, Carte})
	if err := b.webhook(t, confirme(c, "in_1", 1000), confirme(u, "pi_u", 10000)); err != nil {
		t.Fatal(err)
	}
	prend := func(p Pass) int {
		t.Helper()
		n, _, err := prendre(b.s, p, 1)
		if err != nil {
			t.Fatal(err)
		}
		return n
	}
	debut := b.now
	for _, cas := range []struct {
		p     Pass
		jours int
	}{{passN(1), 30}, {passN(2), 365}} {
		fin := jourDe(debut) + int64(cas.jours)*jourS
		if e := b.etat(t, cas.p); e.Fin != fin {
			t.Fatal(cas.jours, e)
		}
		// Dernière seconde de la veille de la fin : encore un jeton.
		b.now = paris.Minuit(fin).Add(-time.Second) // fin est une étiquette de jour de Paris (point 14)
		if prend(cas.p) != 1 {
			t.Fatal(cas.jours, "veille de la fin : accès attendu")
		}
		if o, err := b.s.offreDuPass(cas.p); err != nil || o != Plus {
			t.Fatal(cas.jours, o, err)
		}
		// Première seconde du jour de la fin, puis plus tard ce jour-là et les deux jours
		// suivants (l'ancienne marge) : rien.
		for _, d := range []time.Duration{0, 15 * time.Hour, 24 * time.Hour, 47 * time.Hour, 48 * time.Hour} {
			b.now = paris.Minuit(fin).Add(d)
			if prend(cas.p) != 0 {
				t.Fatal(cas.jours, d, "jeton donné à partir du jour de la fin")
			}
			if _, err := b.s.offreDuPass(cas.p); err != ErrPasDeJetons {
				t.Fatal(cas.jours, d, err)
			}
			if n, err := prendreJour(b.s, cas.p, 1); n != 0 || err != nil {
				t.Fatal(cas.jours, d, "émission à partir du jour de la fin", n, err)
			}
		}
	}
	// Révoqué : plus rien, tout de suite.
	b2 := nouveauBanc(t)
	c2 := b2.commander(t, passN(3), plusMois)
	b2.webhook(t, confirme(c2, "in_1", 1000))
	b2.webhook(t, Evenement{Sorte: Revoque, Commande: c2, AvecCommande: true})
	if n, _, _ := prendre(b2.s, passN(3), 1); n != 0 {
		t.Fatal("révoqué")
	}
}

// Second paiement de la même commande le jour même de la fin (le pass ne donne déjà plus de
// jeton) : la période s'ajoute à la fin, sans dérive ; le lendemain de la fin : elle repart du
// jour du paiement.
func TestSecondPaiementLeJourDeLaFinEtApres(t *testing.T) {
	for _, cas := range []struct {
		nom    string
		retard int // jours après la fin
	}{{"jour de la fin", 0}, {"lendemain de la fin", 1}} {
		b := nouveauBanc(t)
		c := b.commander(t, passN(1), plusMois)
		if err := b.webhook(t, confirme(c, "in_1", 1000)); err != nil {
			t.Fatal(err)
		}
		auj := jourDe(b.now)
		fin := ajouterMois(auj, 1, quantieme(auj))
		b.now = time.Unix(fin, 0).UTC().Add(time.Duration(cas.retard)*24*time.Hour + 9*time.Hour)
		if n, _, _ := prendre(b.s, passN(1), 1); n != 0 {
			t.Fatal(cas.nom, "accès avant le second paiement")
		}
		if err := b.webhook(t, confirme(c, "in_2", 1000)); err != nil {
			t.Fatal(err)
		}
		attendu := ajouterMois(fin, 1, quantieme(auj)) // ajouté à la fin
		if cas.retard > 0 {
			paye := jourDe(b.now)
			attendu = ajouterMois(paye, 1, quantieme(paye)) // repart du jour du paiement
		}
		if e := b.etat(t, passN(1)); e.Etat != "payee" || e.Fin != attendu {
			t.Fatal(cas.nom, time.Unix(e.Fin, 0).UTC(), time.Unix(attendu, 0).UTC())
		}
		if n, _, _ := prendre(b.s, passN(1), 1); n != 1 {
			t.Fatal(cas.nom, "aucun accès après le second paiement")
		}
	}
}

func TestConfirmeMontantFaux(t *testing.T) {
	for _, ev := range []Evenement{{Montant: 999, Devise: "eur"}, {Montant: 1000, Devise: "usd"}, {Montant: 10000, Devise: "eur"}} {
		b := nouveauBanc(t)
		c := b.commander(t, passN(1), plusMois)
		ev.Sorte, ev.Commande, ev.AvecCommande, ev.Ref = Confirme, c, true, "pi_x"
		if err := b.webhook(t, ev); err != nil {
			t.Fatal(err)
		}
		if e := b.etat(t, passN(1)); e.Etat != "anomalie" || e.Fin != 0 {
			t.Fatalf("%+v → %+v", ev, e)
		}
	}
}

func TestConfirmeCommandeInconnue(t *testing.T) {
	b := nouveauBanc(t)
	var c Commande
	c[0] = 7
	if err := b.webhook(t, confirme(c, "pi_1", 1000)); err != nil {
		t.Fatal("commande dans les métadonnées mais inconnue : ignorée", err)
	}
	// Sans commande : référence inconnue, ou rien du tout : ignorée aussi (plus de ErrPasEncore,
	// qui ne servait qu'aux abonnements, D42-44).
	for _, ev := range []Evenement{{Sorte: Confirme, Ref: "s1", Montant: 1000, Devise: "eur"}, {Sorte: Confirme, Montant: 1000, Devise: "eur"},
		{Sorte: NonAbouti}, {Sorte: Revoque}} {
		if err := b.webhook(t, ev); err != nil {
			t.Fatalf("%+v : %v", ev, err)
		}
	}
	if err := b.webhook(t, Evenement{Sorte: Revoque, Ref: "inconnue"}); err != nil {
		t.Fatal(err)
	}
	for _, table := range []string{"commandes", "passes", "refs"} {
		var n int
		b.db.QueryRow(`SELECT count(*) FROM ` + table).Scan(&n)
		if n != 0 {
			t.Fatal(table, n)
		}
	}
}

func TestNonAbouti(t *testing.T) {
	b := nouveauBanc(t)
	c := b.commander(t, passN(1), plusMois)
	b.webhook(t, Evenement{Sorte: NonAbouti, Commande: c, AvecCommande: true})
	if e := b.etat(t, passN(1)); e.Etat != "non_aboutie" {
		t.Fatal(e)
	}
	c2 := b.commander(t, passN(2), plusMois)
	b.webhook(t, confirme(c2, "pi_2", 1000))
	b.webhook(t, Evenement{Sorte: NonAbouti, Commande: c2, AvecCommande: true}) // jamais après un paiement
	if e := b.etat(t, passN(2)); e.Etat != "payee" || e.Fin != jourDe(b.now)+30*jourS {
		t.Fatal(e)
	}
}

func TestRevocation(t *testing.T) {
	b := nouveauBanc(t)
	c := b.commander(t, passN(1), Formule{Pro, JoursAn, Carte})
	b.webhook(t, confirme(c, "pi_1", 25000))
	if n, _, _ := prendre(b.s, passN(1), 5); n != 5 {
		t.Fatal("jetons avant révocation", n)
	}
	b.now = b.now.Add(10 * 24 * time.Hour)
	// Remboursement partiel (montant connu, inférieur au prix) : aucun effet (DP-11).
	if err := b.webhook(t, Evenement{Sorte: Revoque, Ref: "pi_1", Montant: 1000}); err != nil {
		t.Fatal(err)
	}
	if e := b.etat(t, passN(1)); e.Etat != "payee" {
		t.Fatal("partiel révoqué", e)
	}
	// Remboursement retrouvé par la seule référence du paiement.
	if err := b.webhook(t, Evenement{Sorte: Revoque, Ref: "pi_1"}); err != nil {
		t.Fatal(err)
	}
	e := b.etat(t, passN(1))
	if e.Etat != "revoquee" || e.Fin != jourDe(b.now) {
		t.Fatal(e)
	}
	if n, _, _ := prendre(b.s, passN(1), 5); n != 0 {
		t.Fatal("jetons après révocation", n)
	}
	// Un paiement de plus sur un pass révoqué ne le recrédite pas.
	b.webhook(t, confirme(c, "pi_9", 25000))
	if e := b.etat(t, passN(1)); e.Etat != "revoquee" || e.Fin != jourDe(b.now) {
		t.Fatal(e)
	}
	// Révocation à la main.
	c2 := b.commander(t, passN(2), plusMois)
	b.webhook(t, confirme(c2, "pi_2", 1000))
	if ok, err := b.s.Revoquer(c2); !ok || err != nil {
		t.Fatal(ok, err)
	}
	if e := b.etat(t, passN(2)); e.Etat != "revoquee" {
		t.Fatal(e)
	}
	var inconnue Commande
	if ok, err := b.s.Revoquer(inconnue); ok || err != nil {
		t.Fatal(ok, err)
	}
}

func TestPrendreRecharge(t *testing.T) {
	b := nouveauBanc(t)
	c := b.commander(t, passN(1), Formule{Plus, JoursAn, Carte})
	b.webhook(t, confirme(c, "pi_1", 10000))
	total := 0
	for {
		n, o, err := prendre(b.s, passN(1), 500)
		if err != nil || o != Plus {
			t.Fatal(err, o)
		}
		if n == 0 {
			break
		}
		total += n
	}
	// D42-97, D42-103 : 15 360 jetons de 10 Mio (150 Gio) par mois pour Plus (1 024 de 100 Mio
	// avec D42-85, 100 de 1 Gio avant).
	if total != 15360 {
		t.Fatal("réserve de la première période", total)
	}
	// État : 0 Go restant, remise à neuf le 19 décembre (de date à date, achat le 19 novembre).
	if e, err := b.s.EtatDe(passN(1)); err != nil || e.Reste != 0 || e.Recharge != time.Date(2026, 12, 19, 0, 0, 0, 0, time.UTC).Unix() {
		t.Fatal("état après épuisement", e, err)
	}
	// 29 jours plus tard : toujours vide ; un mois : remise à 15 360 (sans report).
	b.now = b.now.Add(29 * 24 * time.Hour)
	if n, _, _ := prendre(b.s, passN(1), 5); n != 0 {
		t.Fatal("rechargé trop tôt")
	}
	b.now = b.now.Add(2 * 24 * time.Hour)
	if e, _ := b.s.EtatDe(passN(1)); e.Reste != 15360 {
		t.Fatal("état après la remise à neuf", e)
	}
	if n, _, _ := prendre(b.s, passN(1), 50000); n != 15360 {
		t.Fatal("recharge", n)
	}
	// Plusieurs périodes sans demande : une seule réserve, pas de cumul.
	b.now = b.now.Add(95 * 24 * time.Hour)
	if n, _, _ := prendre(b.s, passN(1), 50000); n != 15360 {
		t.Fatal("cumul", n)
	}
	// Après la fin : rien.
	b.now = b.now.Add(300 * 24 * time.Hour)
	if n, _, _ := prendre(b.s, passN(1), 1); n != 0 {
		t.Fatal("après la fin", n)
	}
	if n, o, _ := prendre(b.s, passN(8), 1); n != 0 || o != 0 {
		t.Fatal("pass inconnu")
	}
}

func TestPurge(t *testing.T) {
	b := nouveauBanc(t)
	debut := b.now
	cAtt := b.commander(t, passN(1), plusMois)
	cPay := b.commander(t, passN(2), plusMois)
	b.webhook(t, confirme(cPay, "pi_2", 1000))
	_ = cAtt
	compter := func(table string) int {
		var n int
		b.db.QueryRow(`SELECT count(*) FROM ` + table).Scan(&n)
		return n
	}
	b.now = debut.Add(6 * 24 * time.Hour)
	b.s.Purger()
	if compter("commandes") != 2 {
		t.Fatal("purgé trop tôt")
	}
	b.now = debut.Add(7 * 24 * time.Hour)
	b.s.Purger()
	if compter("commandes") != 1 || b.etat(t, passN(1)).Etat != "inconnue" {
		t.Fatal("commande en attente gardée")
	}
	// Pass : effacé 31 jours après sa fin (30 jours) ; commande : 180 jours après la fin.
	b.now = debut.Add(60 * 24 * time.Hour)
	b.s.Purger()
	if compter("passes") != 1 {
		t.Fatal("pass effacé trop tôt")
	}
	b.now = debut.Add(61 * 24 * time.Hour)
	b.s.Purger()
	if compter("passes") != 0 || compter("commandes") != 1 || compter("refs") != 1 {
		t.Fatal("pass", compter("passes"), compter("commandes"), compter("refs"))
	}
	b.now = debut.Add(210 * 24 * time.Hour)
	b.s.Purger()
	if compter("commandes") != 0 || compter("refs") != 0 {
		t.Fatal("commande payée gardée après sa garde")
	}
}

// TestSchemaPaiements : seulement des BLOB et des INTEGER, aucune colonne qui désigne une
// personne, un partage, un salon ou un compte (conception §3) ; base en 0600.
func TestSchemaPaiements(t *testing.T) {
	dir := t.TempDir()
	db, err := OuvrirBase(filepath.Join(dir, "paiements.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	rows, err := db.Query(`SELECT m.name, p.name, p.type FROM sqlite_master m JOIN pragma_table_info(m.name) p WHERE m.type='table' ORDER BY m.name, p.cid`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var got []string
	for rows.Next() {
		var tb, col, typ string
		rows.Scan(&tb, &col, &typ)
		if typ != "BLOB" && typ != "INTEGER" {
			t.Errorf("%s.%s : %s", tb, col, typ)
		}
		got = append(got, tb+"."+col)
	}
	want := "appels_jour.q appels_jour.jour appels_jour.n cles_appel.jour cles_appel.sk cles_jetons.jour cles_jetons.offre cles_jetons.sk " +
		"commandes.id commandes.q commandes.offre commandes.jours commandes.renouvelle commandes.moyen commandes.etat " +
		"commandes.abonnement commandes.cree_jour commandes.garde_jour depenses.h depenses.jour noms_offerts.q noms_offerts.nom passes.q passes.offre passes.debut_jour passes.fin_jour " +
		"passes.jetons passes.recharge_jour passes.revoque passes.emis_jour passes.emis_n passes.offert refs.r refs.commande refs.jour"
	if strings.Join(got, " ") != want {
		t.Fatalf("schéma :\n%s\nattendu :\n%s", strings.Join(got, " "), want)
	}
	fi, err := os.Stat(filepath.Join(dir, "paiements.db"))
	if err != nil || fi.Mode().Perm() != 0o600 {
		t.Fatal(fi.Mode(), err)
	}
	// Une heure n'entre pas : seulement des jours (témoin : des jours entiers entrent).
	for i, jours := range [][4]int64{{86400, 86400, 86400, 86400}, {86401, 0, 0, 0}, {0, 86401, 0, 0}, {0, 0, 86401, 0}, {0, 0, 0, 86401}} {
		_, err := db.Exec(`INSERT INTO passes VALUES(?,1,?,?,0,?,0,?,0,0)`, bytes.Repeat([]byte{byte(i)}, 32), jours[0], jours[1], jours[2], jours[3])
		if (err == nil) != (i == 0) {
			t.Error(jours, err)
		}
	}
	// Version plus récente : refus.
	db.Exec(`PRAGMA user_version=9`)
	db.Close()
	if _, err := OuvrirBase(filepath.Join(dir, "paiements.db")); err != ErrBasePlusRecente {
		t.Fatal(err)
	}
}

// Commande d'un ancien moyen (moyen 3) gardée dans une base déjà installée : son pass payé reste
// lisible et ses droits aussi.
func TestAncienMoyenLisible(t *testing.T) {
	b := nouveauBanc(t)
	c := b.commander(t, passN(1), plusMois)
	if err := b.webhook(t, confirme(c, "r1", 1000)); err != nil {
		t.Fatal(err)
	}
	if _, err := b.db.Exec(`UPDATE commandes SET moyen=3`); err != nil {
		t.Fatal(err)
	}
	if e := b.etat(t, passN(1)); e.Etat != "payee" || e.Offre != Plus || e.Reste == 0 {
		t.Fatalf("%+v", e)
	}
	if ok, err := b.s.Revoquer(c); !ok || err != nil {
		t.Fatal(ok, err)
	}
	if e := b.etat(t, passN(1)); e.Etat != "revoquee" {
		t.Fatalf("%+v", e)
	}
}

func TestNewServiceRefus(t *testing.T) {
	db, _ := OuvrirBase(filepath.Join(t.TempDir(), "p.db"))
	defer db.Close()
	now := time.Now
	f := &faux{moyen: Carte}
	if _, err := NewService(Config{DB: db, Now: now, Origine: "https://x", Prestataires: []Prestataire{f}}); err != nil {
		t.Fatal("configuration complète refusée", err)
	}
	// Aucun prestataire (D42-121) : accepté, rien de vendable.
	s, err := NewService(Config{DB: db, Now: now, Origine: "https://x", Emetteur: "x"})
	if err != nil {
		t.Fatal("service sans prestataire refusé", err)
	}
	if m := s.Moyens(); len(m) != 0 || s.PrestataireDe("") != nil {
		t.Fatal("moyen proposé sans prestataire :", m)
	}
	if _, err := s.Commander(context.Background(), passN(1), plusMois, true); !errors.Is(err, ErrMoyen) {
		t.Fatal("commande sans prestataire :", err)
	}
	if s.Jetons() == nil {
		t.Fatal("jetons absents sans prestataire")
	}
	for _, c := range []Config{
		{DB: db, Now: now, Origine: "https://x", Prestataires: []Prestataire{f, f}},
		{DB: db, Now: now, Prestataires: []Prestataire{f}},
		// Moyens retirés (2 et 3) ou inconnus : aucun prestataire ne s'y branche.
		{DB: db, Now: now, Origine: "https://x", Prestataires: []Prestataire{&faux{moyen: 3}}},
		{DB: db, Now: now, Origine: "https://x", Prestataires: []Prestataire{&faux{moyen: 2}}},
		{DB: db, Now: now, Origine: "https://x", Prestataires: []Prestataire{&faux{moyen: 0}}},
	} {
		if _, err := NewService(c); err == nil {
			t.Errorf("%+v accepté", c)
		}
	}
}

// schemaV2 : schéma de la version 2 (avant les accès offerts), reconstitué depuis l'actuel.
func schemaV2(t *testing.T) string {
	t.Helper()
	v2 := strings.Replace(schemaPaiements, `,
  offert INTEGER NOT NULL DEFAULT 0 CHECK(offert IN (0,1))) WITHOUT ROWID;`, ") WITHOUT ROWID;", 1)
	if strings.Contains(v2, "offert") {
		t.Fatal("schéma v2 mal reconstitué")
	}
	return v2
}

// baseAncienne : base écrite dans un schéma d'avant, avec un pass, à la version v.
func baseAncienne(t *testing.T, schema string, ligne string, v int) string {
	t.Helper()
	chemin := filepath.Join(t.TempDir(), "p.db")
	db, err := sql.Open("sqlite", "file:"+chemin)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(schema); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(ligne, make([]byte, 32)); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(fmt.Sprintf(`PRAGMA user_version=%d`, v)); err != nil {
		t.Fatal(err)
	}
	return chemin
}

// TestMigrationV1 : une base de la version 1 (sans jetons ni accès offerts) est migrée à
// l'ouverture jusqu'à la version actuelle, ses pass gardés (payés, jamais offerts).
func TestMigrationV1(t *testing.T) {
	v1 := strings.NewReplacer(`,
  emis_jour INTEGER NOT NULL DEFAULT 0 CHECK(typeof(emis_jour)='integer' AND emis_jour >= 0 AND emis_jour % 86400 = 0),
  emis_n INTEGER NOT NULL DEFAULT 0 CHECK(typeof(emis_n)='integer' AND emis_n >= 0)) WITHOUT ROWID;`, ") WITHOUT ROWID;").Replace(schemaV2(t))
	if strings.Contains(v1, "emis_n") {
		t.Fatal("schéma v1 mal reconstitué")
	}
	chemin := baseAncienne(t, v1, `INSERT INTO passes VALUES(?,1,0,86400,30,0,0)`, 1)
	db, err := OuvrirBase(chemin)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var n, emis, offert int
	db.QueryRow(`SELECT count(*), sum(emis_n), sum(offert) FROM passes`).Scan(&n, &emis, &offert)
	var v int
	db.QueryRow(`PRAGMA user_version`).Scan(&v)
	if n != 1 || emis != 0 || offert != 0 || v != VersionBase {
		t.Fatal(n, emis, offert, v)
	}
}

// TestMigrationV2 : une base de la version 2 reçoit la colonne offert (0 pour ses pass), puis
// refuse une valeur hors de 0 et 1 ; les colonnes obtenues sont celles d'une base neuve.
func TestMigrationV2(t *testing.T) {
	chemin := baseAncienne(t, schemaV2(t), `INSERT INTO passes VALUES(?,2,0,86400,100,0,0,0,0)`, 2)
	db, err := OuvrirBase(chemin)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var v, n, offert int
	db.QueryRow(`PRAGMA user_version`).Scan(&v)
	db.QueryRow(`SELECT count(*), sum(offert) FROM passes`).Scan(&n, &offert)
	if v != VersionBase || n != 1 || offert != 0 {
		t.Fatal(v, n, offert)
	}
	if _, err := db.Exec(`UPDATE passes SET offert=2`); err == nil {
		t.Error("offert=2 accepté après migration")
	}
	colonnes := func(d *sql.DB) string {
		var s string
		d.QueryRow(`SELECT group_concat(name || ':' || type || ':' || "notnull" || ':' || coalesce(dflt_value, ''), ' ') FROM pragma_table_info('passes')`).Scan(&s)
		return s
	}
	neuve, err := OuvrirBase(filepath.Join(t.TempDir(), "n.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer neuve.Close()
	if a, b := colonnes(db), colonnes(neuve); a != b || a == "" {
		t.Fatalf("colonnes migrées %q, neuves %q", a, b)
	}
	// Rouverte : rien à refaire, toujours lisible.
	db.Close()
	db2, err := OuvrirBase(chemin)
	if err != nil {
		t.Fatal(err)
	}
	db2.Close()
}

// D42-43, de date à date : un pass pris le 31 janvier finit le 28 février, puis le 31 mars (le
// quantième de départ est gardé) quand la même commande est payée de nouveau au plus tard le
// jour de sa fin ; la réserve de jetons se recharge aux mêmes dates. Aucune marge (D42-44) : le
// jour de la fin, le pass ne donne plus rien tant que le paiement n'est pas arrivé.
func TestPeriodesDeDateADate(t *testing.T) {
	b := nouveauBanc(t)
	j := func(m time.Month, d int) int64 { return time.Date(2027, m, d, 0, 0, 0, 0, time.UTC).Unix() }
	b.now = time.Date(2027, 1, 31, 10, 0, 0, 0, time.UTC)
	c := b.commander(t, passN(1), plusMois)
	if err := b.webhook(t, confirme(c, "in_1", 1000)); err != nil {
		t.Fatal(err)
	}
	if e := b.etat(t, passN(1)); e.Fin != j(2, 28) {
		t.Fatal("31 janvier → 28 février", time.Unix(e.Fin, 0).UTC())
	}
	for i, etape := range []struct {
		paye time.Time
		fin  int64
	}{
		{time.Date(2027, 2, 28, 10, 0, 0, 0, time.UTC), j(3, 31)},
		{time.Date(2027, 3, 31, 10, 0, 0, 0, time.UTC), j(4, 30)},
		// Payé le lendemain de la fin : la période part de ce jour.
		{time.Date(2027, 5, 1, 2, 0, 0, 0, time.UTC), j(6, 1)},
	} {
		b.now = etape.paye
		if n, _, err := prendre(b.s, passN(1), 1); err != nil || n != 0 {
			t.Fatal("accès à partir du jour de la fin, avant le paiement", i, n, err)
		}
		if err := b.webhook(t, confirme(c, fmt.Sprint("in_r", i), 1000)); err != nil {
			t.Fatal(err)
		}
		if e := b.etat(t, passN(1)); e.Fin != etape.fin {
			t.Fatal(i, time.Unix(e.Fin, 0).UTC())
		}
		if n, _, err := prendre(b.s, passN(1), 1); err != nil || n != 1 {
			t.Fatal("accès après le paiement", i, n, err)
		}
	}
	var recharge int64
	q := passN(1).Empreinte()
	if err := b.db.QueryRow(`SELECT recharge_jour FROM passes WHERE q=?`, q[:]).Scan(&recharge); err != nil || recharge != j(6, 1) {
		t.Fatal("recharge de date à date", time.Unix(recharge, 0).UTC(), err)
	}
}
