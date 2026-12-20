package compte

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"errors"
	"net/netip"
	"testing"
	"time"
)

// Attente après une récupération (décision du propriétaire du 20 décembre) : une session ouverte
// par la clé, ou par une passkey ajoutée depuis, ne peut ni retirer une passkey, ni créer une
// nouvelle clé, ni supprimer le compte pendant 48 à 72 h ; une passkey d'avant la récupération
// le peut. Une seconde récupération ne blanchit pas les passkeys ajoutées pendant l'attente.
func TestAttenteRecup(t *testing.T) {
	b := nouveauBanc(t)
	h, _, _ := b.inscrire(t, "lea")
	var ancienne []byte
	if err := b.db.QueryRow(`SELECT cred_id FROM passkeys WHERE h=?`, h[:]).Scan(&ancienne); err != nil {
		t.Fatal(err)
	}
	ip := netip.MustParseAddr("2001:db8:1:1::1")
	recuperer := func() Courante {
		t.Helper()
		var r [32]byte
		rand.Read(r[:])
		vr := sha256.Sum256(r[:])
		if _, err := b.db.Exec(`UPDATE comptes SET v_r=? WHERE h=?`, vr[:], h[:]); err != nil {
			t.Fatal(err)
		}
		ov, err := b.s.Recup(ip, r, OptionsSession{})
		if err != nil {
			t.Fatal(err)
		}
		return b.session(t, ov.Jeton)
	}
	ajouter := func() []byte {
		t.Helper()
		pk := passkeyTest()
		if err := b.s.tx(func(tx *sql.Tx) error {
			if err := insererPasskeyTx(tx, h, pk, b.clk.Now()); err != nil {
				return err
			}
			return marquerSiAttenteTx(tx, h, pk.CredID, b.clk.Now())
		}); err != nil {
			t.Fatal(err)
		}
		return pk.CredID
	}
	// Les trois actions, sur une session récente liée à cred (nil : aucune passkey).
	refusees := func(c Courante, cred []byte) bool {
		t.Helper()
		b.s.rendreRecente(c, cred)
		c.Recente = true
		var vr [32]byte
		rand.Read(vr[:])
		e1 := b.s.RecupRenouveler(c, vr, [60]byte{})
		e2 := b.s.PasskeysRetirer(c, []byte("inconnue"))
		_, e3 := b.s.Supprimer(c)
		var at ErrAttenteRecup
		n := 0
		for _, e := range []error{e1, e2, e3} {
			if errors.As(e, &at) {
				n++
			}
		}
		if n != 0 && n != 3 {
			t.Fatal("refus partiel :", e1, e2, e3)
		}
		return n == 3
	}

	b.clk.Add(10 * time.Hour) // 14 novembre 2026, 20 h
	c := recuperer()
	fin := jourDe(b.clk.Now()) + AttenteRecupJours*jourS
	if et, err := b.s.Etat(c); err != nil || et.RecupFin != fin {
		t.Fatal("état :", et.RecupFin, err)
	}
	if !refusees(c, nil) {
		t.Fatal("session de la clé : permis")
	}
	nouvelle := ajouter()
	if !refusees(c, nouvelle) {
		t.Fatal("passkey ajoutée pendant l'attente : permis")
	}
	// Une seconde récupération pendant l'attente ne rend pas la nouvelle passkey ancienne.
	c = recuperer()
	if !refusees(c, nouvelle) {
		t.Fatal("seconde récupération : passkey ajoutée blanchie")
	}
	// La personne revient avec sa passkey d'avant : tout lui est permis.
	o, err := b.connecter(h)
	if err != nil {
		t.Fatal(err)
	}
	if refusees(b.session(t, o.Jeton), ancienne) {
		t.Fatal("passkey d'avant la récupération : refusé")
	}
	if b.nComptes(t) != 0 {
		t.Fatal("suppression par la passkey d'avant : compte gardé")
	}

	// Attente échue (48 h au moins, au jour près) : permis à la session de la clé.
	b2 := nouveauBanc(t)
	b = b2
	h, _, _ = b.inscrire(t, "leo")
	c = recuperer()
	b.clk.Add(48*time.Hour - time.Minute)
	if !refusees(c, nil) {
		t.Fatal("avant 48 h : permis")
	}
	b.clk.Add(24 * time.Hour)
	if et, err := b.s.Etat(c); err != nil || et.RecupFin != 0 {
		t.Fatal("état après l'attente :", et.RecupFin, err)
	}
	if refusees(c, nil) {
		t.Fatal("après l'attente : refusé")
	}
}
