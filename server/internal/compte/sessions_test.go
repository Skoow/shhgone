package compte

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"errors"
	"testing"
	"time"
)

// Nom d'appareil posé après la connexion : il est chiffré par une clé tirée de
// K_compte, que l'appareil n'a qu'après la réponse de connexion. Seule la session courante
// change ; 64 octets exactement ; jamais en clair (le serveur garde les octets reçus).
func TestEtiquetteApresConnexion(t *testing.T) {
	b := nouveauBanc(t)
	h, j1, _ := b.inscrire(t, "lea")
	o, err := b.connecterAncienne(h)
	if err != nil {
		t.Fatal(err)
	}
	c2, err := b.s.Session(o.Jeton)
	if err != nil {
		t.Fatal(err)
	}
	etiq := make([]byte, 64)
	rand.Read(etiq)
	for _, mauvais := range [][]byte{nil, etiq[:63], append(bytes.Clone(etiq), 0)} {
		if err := b.s.EtiquetterSession(c2, mauvais); !errors.Is(err, ErrRequete) {
			t.Fatalf("%d octets : %v", len(mauvais), err)
		}
	}
	if err := b.s.EtiquetterSession(c2, etiq); err != nil {
		t.Fatal(err)
	}
	c1, err := b.s.Session(j1)
	if err != nil {
		t.Fatal(err)
	}
	vs, err := b.s.Sessions(c1)
	if err != nil || len(vs) != 2 {
		t.Fatal(len(vs), err)
	}
	for _, v := range vs {
		if v.Courante && v.Etiquette != nil {
			t.Fatal("la session 1 a changé")
		}
		if !v.Courante && !bytes.Equal(v.Etiquette, etiq) {
			t.Fatalf("session 2 : %x", v.Etiquette)
		}
	}
	// Session fermée : refus.
	if err := b.s.Deconnexion(c2); err != nil {
		t.Fatal(err)
	}
	if err := b.s.EtiquetterSession(c2, etiq); !errors.Is(err, ErrSession) {
		t.Fatal(err)
	}
}

// ouvrirSession : session de plus du compte h, simple ou « rester connecté ».
func (b *banc) ouvrirSession(t *testing.T, h [16]byte, persistante bool) [32]byte {
	t.Helper()
	var j [32]byte
	if err := b.s.tx(func(tx *sql.Tx) error {
		var err error
		j, err = b.s.insererSessionTx(tx, h, OptionsSession{Persistante: persistante, appareil: optionsTest.appareil}, false, b.clk.Now())
		return err
	}); err != nil {
		t.Fatal(err)
	}
	return j
}

// Échéances des sessions (conception §8.5), horloge figée au 14 novembre à 10 h UTC. Une session
// refusée est effacée de la base.
func TestEcheancesDesSessions(t *testing.T) {
	a := func(mois time.Month, jour, h, m, s int) time.Time {
		an := 2026
		if mois < time.November {
			an++
		}
		return time.Date(an, mois, jour, h, m, s, 0, time.UTC)
	}
	for _, c := range []struct {
		nom         string
		persistante bool
		pas         time.Duration // usage régulier jusqu'à la dernière heure valable (0 : aucun)
		relance     bool          // redémarrage avant la dernière heure valable
		valable     time.Time
		refusee     time.Duration // après le dernier usage
	}{
		{"simple, 2 h sans usage", false, 0, false, a(11, 14, 11, 59, 59), 2 * time.Hour},
		{"simple, jour d'échéance", false, time.Hour, false, a(11, 15, 23, 59, 59), time.Second},
		{"simple, redémarrage", false, time.Hour, true, a(11, 15, 23, 59, 59), time.Second},
		{"persistante, 30 jours sans usage", true, 0, false, a(12, 13, 23, 59, 59), 0},
		{"persistante, plafond", true, 7 * 24 * time.Hour, false, a(1, 29, 23, 59, 59), time.Second},
		{"persistante, plafond après un redémarrage", true, 7 * 24 * time.Hour, true, a(1, 29, 23, 59, 59), time.Second},
	} {
		t.Run(c.nom, func(t *testing.T) {
			b := nouveauBanc(t)
			h, _, _ := b.inscrire(t, "lea")
			j := b.ouvrirSession(t, h, c.persistante)
			if c.pas > 0 {
				for b.clk.Now().Add(c.pas).Before(c.valable) {
					b.clk.Add(c.pas)
					if _, err := b.s.Session(j); err != nil {
						t.Fatal(b.clk.Now(), err)
					}
				}
			}
			if c.relance {
				b.relancer(t)
			}
			b.clk.Add(c.valable.Sub(b.clk.Now()))
			if c.refusee == 0 {
				// Sans usage : la seconde suivante, sur une session identique jamais relue.
				b.clk.Add(time.Second)
			} else {
				if _, err := b.s.Session(j); err != nil {
					t.Fatal("refusée avant son échéance :", err)
				}
				b.clk.Add(c.refusee)
			}
			if _, err := b.s.Session(j); !errors.Is(err, ErrSession) {
				t.Fatal("ouverte après son échéance :", err)
			}
			tv := sha256.Sum256(j[:])
			var n int
			if err := b.db.QueryRow(`SELECT count(*) FROM sessions WHERE t_v=?`, tv[:]).Scan(&n); err != nil || n != 0 {
				t.Fatal("ligne gardée :", n, err)
			}
		})
	}
	// Persistante, lue la veille de ses 30 jours : reculée.
	b := nouveauBanc(t)
	h, _, _ := b.inscrire(t, "lea")
	j := b.ouvrirSession(t, h, true)
	b.clk.Add(29 * 24 * time.Hour)
	b.session(t, j)
	b.clk.Add(29 * 24 * time.Hour)
	b.session(t, j)
}

// Fermer une session : seulement celles de son propre compte ; fermer les autres ne touche ni la
// session courante ni les autres comptes.
func TestFermerSessions(t *testing.T) {
	b := nouveauBanc(t)
	ha, ja, _ := b.inscrire(t, "lea")
	_, jb, _ := b.inscrire(t, "zoe")
	ca, cb := b.session(t, ja), b.session(t, jb)
	if err := b.s.FermerSession(ca, cb.Sid); !errors.Is(err, ErrEtape) {
		t.Fatal("session d'un autre compte :", err)
	}
	b.session(t, jb)
	autres := [][32]byte{b.ouvrirSession(t, ha, false), b.ouvrirSession(t, ha, true)}
	if err := b.s.FermerAutres(ca); err != nil {
		t.Fatal(err)
	}
	for i, j := range autres {
		if _, err := b.s.Session(j); !errors.Is(err, ErrSession) {
			t.Fatal("autre session encore ouverte", i, err)
		}
	}
	b.session(t, ja)
	b.session(t, jb)
}
