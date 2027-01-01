package compte

import (
	"database/sql"
	"errors"
	"path/filepath"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/offres"
	"github.com/skoow/shhdrop/server/internal/store"
)

// changeurDeNom : ouvre une session une heure plus tard (hors de la limite horaire des vérifications), puis change de
// pseudo pour lettres(n).
func changeurDeNom(t *testing.T, b *banc, h [16]byte) func(n int) error {
	return func(n int) error {
		t.Helper()
		b.clk.Add(time.Hour)
		o, err := b.connecter(h)
		if err != nil {
			t.Fatal(err)
		}
		p := lettres(n)
		return b.s.ChangerPseudo(b.session(t, o.Jeton), []byte(p), []byte(p))
	}
}

// Le pseudo de l'inscription est libre ; ensuite un changement par an (D42-306), dès le premier jour.
func TestPseudoUnParAnDesLInscription(t *testing.T) {
	b := nouveauBanc(t)
	h, _, _ := b.inscrire(t, lettres(500))
	changer := changeurDeNom(t, b, h)
	premier := jourDe(b.clk.Now().Add(time.Hour))
	if err := changer(501); err != nil {
		t.Fatal(err)
	}
	var lim ErrLimit
	if err := changer(502); !errors.As(err, &lim) {
		t.Fatal("2e changement dans l'année :", err)
	}
	fin := time.Unix(premier, 0).UTC().AddDate(1, 0, 0)
	if got := b.clk.Now().Add(lim.Retry); !got.Equal(fin) {
		t.Fatalf("attente jusqu'à %v, attendu %v", got, fin)
	}
	b.clk.Add(fin.Add(-2 * time.Hour).Sub(b.clk.Now()))
	if err := changer(502); !errors.As(err, &lim) {
		t.Fatal("la veille :", err)
	}
	if err := changer(502); err != nil {
		t.Fatal("un an plus tard :", err)
	}
	if err := changer(503); !errors.As(err, &lim) {
		t.Fatal("aussitôt après :", err)
	}
}

func TestPseudoAttente(t *testing.T) {
	j := func(s string) int64 {
		d, _ := time.Parse("2006-01-02", s)
		return d.Unix()
	}
	now := time.Date(2027, 2, 1, 12, 0, 0, 0, time.UTC)
	for _, c := range []struct {
		nom     string
		dernier int64
		o       offres.Offre
		jusqua  string // vide : permis
	}{
		{"gratuit, aucun changement", 0, offres.Gratuit, ""},
		{"gratuit, il y a un an", j("2026-02-01"), offres.Gratuit, ""},
		{"gratuit, la veille d'un an", j("2026-02-02"), offres.Gratuit, "2027-02-02"},
		{"gratuit, le mois dernier", j("2027-01-01"), offres.Gratuit, "2028-01-01"},
		{"Confort, il y a un mois", j("2027-01-01"), offres.Confort, ""},
		{"Confort, la veille d'un mois", j("2027-01-02"), offres.Confort, "2027-02-02"},
		{"Premium, comme Confort", j("2027-01-02"), offres.Premium, "2027-02-02"},
	} {
		d := pseudoAttente(now, c.dernier, c.o)
		if c.jusqua == "" {
			if d != 0 {
				t.Errorf("%s : attente %v", c.nom, d)
			}
		} else if got := now.Add(d).Unix(); got != j(c.jusqua) {
			t.Errorf("%s : jusqu'au %v", c.nom, time.Unix(got, 0).UTC())
		}
	}
	// 29 février : un an plus tard, le 1er mars.
	now = time.Date(2028, 2, 29, 12, 0, 0, 0, time.UTC)
	if got := now.Add(pseudoAttente(now, j("2028-02-29"), offres.Gratuit)); got.Unix() != j("2029-03-01") {
		t.Fatal(got)
	}
}

// Réponse perdue ou coffre pas écrit : l'app redemande le même pseudo ; ce n'est pas un changement, la limite de
// l'année ne le refuse pas.
func TestPseudoMemeApresLaLimite(t *testing.T) {
	b := nouveauBanc(t)
	h, _, _ := b.inscrire(t, lettres(600))
	changer := changeurDeNom(t, b, h)
	if err := changer(601); err != nil {
		t.Fatal(err)
	}
	if err := changer(601); err != nil {
		t.Fatal("même pseudo après le changement de l'année :", err)
	}
	var lim ErrLimit
	if err := changer(700); !errors.As(err, &lim) {
		t.Fatal("autre pseudo :", err)
	}
}

// Base au schéma 27, compte qui a déjà changé deux fois dans l'année : il attend un an après le dernier changement ;
// les jours plus anciens, inutiles à la règle, s'effacent.
func TestBaseVersion27(t *testing.T) {
	p := filepath.Join(t.TempDir(), "comptes.db")
	db, err := store.Ouvrir(p, 27, schemaComptes, schemaProlongee, schemaEspace, schemaSessions)
	if err != nil {
		t.Fatal(err)
	}
	if err := insCompte(db, h1, "", ""); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`UPDATE comptes SET pseudo_jour=?, pseudo_jour2=?`, jour+30*86400, jour); err != nil {
		t.Fatal(err)
	}
	db.Close()
	if db, err = OuvrirBase(p); err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var dernier int64
	if err := db.QueryRow(`SELECT pseudo_jour FROM comptes`).Scan(&dernier); err != nil || dernier != jour+30*86400 {
		t.Fatal(dernier, err)
	}
	if err := db.QueryRow(`SELECT pseudo_jour2 FROM comptes`).Scan(new(sql.NullInt64)); err == nil {
		t.Fatal("pseudo_jour2 est encore là")
	}
	now := time.Unix(jour+60*86400, 0).UTC()
	fin := time.Unix(dernier, 0).UTC().AddDate(1, 0, 0)
	if got := now.Add(pseudoAttente(now, dernier, offres.Gratuit)); !got.Equal(fin) {
		t.Fatalf("attente jusqu'à %v, attendu %v", got, fin)
	}
}
