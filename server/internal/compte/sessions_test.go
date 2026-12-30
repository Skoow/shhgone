package compte

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"errors"
	"sync"
	"sync/atomic"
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

// Session fermée entre sa vérification et l'écriture (requête en vol pendant que la personne se
// reconnecte ailleurs) : rien n'est écrit ; deux suppressions à la fois comptent une fois.
func TestSessionFermeeAvantEcriture(t *testing.T) {
	b := nouveauBanc(t)
	h, j, _ := b.inscrire(t, "lea")
	c := b.session(t, j)
	b.s.rendreRecente(c, b.credsDe(t, h)[0])
	c = b.session(t, j)
	ecritures := map[string]func() error{
		"fermer une session": func() error { return b.s.FermerSession(c, c.Sid) },
		"fermer les autres":  func() error { return b.s.FermerAutres(c) },
		"nommer":             func() error { return b.s.PasskeysNommer(c, b.credsDe(t, h)[0], make([]byte, 64)) },
		"supprimer":          func() error { return b.s.Supprimer(c) },
		"changer pseudo":     func() error { return b.s.ChangerPseudo(c, []byte("zoe"), []byte("zoe")) },
		"écrire coffre":      func() error { _, err := b.s.EcrireCoffre(c, Profil, 1, coffreTest("SHH-PROF1", 2, 4096)); return err },
		"répondre":           func() error { return b.s.Repondre(c, false) },
		"enveloppe":          func() error { return b.s.PasskeysEnveloppe(c, make([]byte, EnveloppeLen)) },
		"retirer passkey":    func() error { return b.s.PasskeysRetirer(c, b.credsDe(t, h)[0]) },
	}
	if _, err := b.db.Exec(`DELETE FROM sessions`); err != nil {
		t.Fatal(err)
	}
	for nom, f := range ecritures {
		if err := f(); !errors.Is(err, ErrSession) {
			t.Errorf("%s : %v", nom, err)
		}
	}
	_, j2, _ := b.inscrire(t, "bob")
	c2 := b.session(t, j2)
	var faites atomic.Int32
	var w sync.WaitGroup
	for range 8 {
		w.Go(func() {
			if b.s.Supprimer(c2) == nil {
				faites.Add(1)
			}
		})
	}
	w.Wait()
	if n := faites.Load(); n != 1 || b.s.cpt.suppressions.Load() != 1 {
		t.Errorf("%d suppressions rendues, %d comptées", n, b.s.cpt.suppressions.Load())
	}
}

// Passkey retirée, clé de récupération renouvelée ou compte supprimé entre la preuve et l'ouverture de
// la session : aucune session ne s'ouvre.
func TestPreuveRetireeAvantOuverture(t *testing.T) {
	b := nouveauBanc(t)
	h, j, _ := b.inscrire(t, "lea")
	b.inscrire(t, "bob")
	a := nouvelAppareil()
	if _, err := b.recupConnu(t, h, alea32(), a); err != nil {
		t.Fatal(err)
	}
	vu, _ := a.signer([32]byte{}).vu([32]byte{})
	cred, vr := b.credsDe(t, h)[0], alea32()
	for _, q := range []string{`UPDATE passkeys SET h=(SELECT h FROM comptes WHERE h<>?1) WHERE h=?1`, `DELETE FROM comptes WHERE h=?1`} {
		if _, err := b.db.Exec(q, h[:]); err != nil {
			t.Fatal(err)
		}
		for _, en := range []entree{{cred: cred}, {parRecup: true, vr: vr[:]}} {
			if _, err := b.s.ouvrirSession(h, 0, vu, en, b.clk.Now()); !errors.Is(err, ErrIdentifiants) {
				t.Errorf("clé %v : %v", en.parRecup, err)
			}
		}
	}
	if _, err := b.s.Session(j); !errors.Is(err, ErrSession) {
		t.Fatal(err)
	}
}

// Compte supprimé pendant son export : export entier ou ErrSession, jamais une erreur du serveur.
func TestExportPendantSuppression(t *testing.T) {
	b := nouveauBanc(t)
	for range 60 {
		h, j, _ := b.inscrire(t, "lea")
		c := b.session(t, j)
		var w sync.WaitGroup
		partis := make(chan struct{}, 4)
		for range 4 {
			w.Go(func() {
				for i := 0; ; i++ {
					if i == 1 {
						partis <- struct{}{}
					}
					_, err := b.s.Export(c)
					if errors.Is(err, ErrSession) {
						return
					}
					if err != nil {
						t.Error(err)
						return
					}
				}
			})
		}
		for range 4 {
			<-partis
		}
		for _, q := range []string{`DELETE FROM comptes WHERE h=?`, `DELETE FROM pseudos_liberes WHERE ?1=?1`} {
			if _, err := b.db.Exec(q, h[:]); err != nil {
				t.Fatal(err)
			}
		}
		w.Wait()
	}
}
