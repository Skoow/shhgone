package compte

import (
	"crypto/rand"
	"errors"
	"testing"
	"time"
)

// paiementTest : crochets du paiement en mémoire (pass connus, révoqués).
type paiementTest struct {
	connus   map[[32]byte]bool
	revoques map[[32]byte]int
	echec    error
}

func (b *banc) brancherPaiement() *paiementTest {
	p := &paiementTest{connus: map[[32]byte]bool{}, revoques: map[[32]byte]int{}}
	b.s.passConnu = func(q [32]byte) (bool, error) { return p.connus[q], nil }
	b.s.revoquerPass = func(q [32]byte) (bool, error) {
		if p.echec != nil {
			return false, p.echec
		}
		p.revoques[q]++
		return p.revoques[q] == 1, nil
	}
	return p
}

func (p *paiementTest) nouveau() [32]byte {
	var q [32]byte
	rand.Read(q[:])
	p.connus[q] = true
	return q
}

// D42-61 : un pass connu du paiement se rattache au compte de la session (empreinte Q seule) ;
// pass inconnu (ou paiement désactivé) : rien n'est gardé ; un autre compte qui présente le même
// pass est refusé (n° 14 du 6 décembre).
func TestLierPass(t *testing.T) {
	b := nouveauBanc(t)
	h, j, _ := b.inscrire(t, "lea")
	if err := b.s.LierPass(b.session(t, j), [32]byte{1}); !errors.Is(err, ErrPassInconnu) {
		t.Fatal("paiement désactivé :", err)
	}
	p := b.brancherPaiement()
	if err := b.s.LierPass(b.session(t, j), [32]byte{2}); !errors.Is(err, ErrPassInconnu) {
		t.Fatal("pass inconnu :", err)
	}
	q := p.nouveau()
	for range 2 { // rejoué : une seule ligne
		if err := b.s.LierPass(b.session(t, j), q); err != nil {
			t.Fatal(err)
		}
	}
	if n := lignes(t, b.db, `SELECT count(*) FROM comptes_pass WHERE q=? AND h=?`, q[:], h[:]); n[0] != "1" ||
		lignes(t, b.db, `SELECT count(*) FROM comptes_pass`)[0] != "1" {
		t.Fatal("lien :", n)
	}
	h2, j2, _ := b.inscrire(t, "zoe")
	// Décision du propriétaire du 6 décembre (campagne d'essais, n° 14 ; OFFRES-11) : un pass
	// rattaché ne passe jamais à un autre compte (avant : le dernier compte le reprenait).
	if err := b.s.LierPass(b.session(t, j2), q); !errors.Is(err, ErrPassAutreCompte) {
		t.Fatal("pass repris par un autre compte :", err)
	}
	if err := b.s.LierCommande(b.session(t, j2), q); !errors.Is(err, ErrPassAutreCompte) {
		t.Fatal("pass repris par une commande d'un autre compte :", err)
	}
	if n := lignes(t, b.db, `SELECT count(*) FROM comptes_pass WHERE q=? AND h=?`, q[:], h[:]); n[0] != "1" ||
		lignes(t, b.db, `SELECT count(*) FROM comptes_pass WHERE h=?`, h2[:])[0] != "0" {
		t.Fatal("lien déplacé :", n)
	}
	if ok, err := b.s.PassRattache(q); !ok || err != nil {
		t.Fatal("PassRattache :", ok, err)
	}
	if ok, err := b.s.PassRattache([32]byte{9}); ok || err != nil {
		t.Fatal("PassRattache d'un pass libre :", ok, err)
	}
}

// OFFRES-11 (cas 2 du constat) : le compte Y qui présente le pass du compte X ne le prend pas ;
// X banni, le bannissement donne le nombre de ses pass, révoqués à l'effacement du compte.
func TestBannirSansContournement(t *testing.T) {
	b := nouveauBanc(t)
	p := b.brancherPaiement()
	hX, jX, _ := b.inscrire(t, "lea")
	_, jY, _ := b.inscrire(t, "zoe")
	q := p.nouveau()
	if err := b.s.LierPass(b.session(t, jX), q); err != nil {
		t.Fatal(err)
	}
	if err := b.s.LierPass(b.session(t, jY), q); !errors.Is(err, ErrPassAutreCompte) {
		t.Fatal(err)
	}
	ban, err := b.s.Bannir(hX, 6)
	if err != nil {
		t.Fatal(err)
	}
	if p.revoques[q] != 0 || ban.PassRattaches != 1 {
		t.Fatal("pass révoqué avant la fin du blocage :", p.revoques, ban.PassRattaches)
	}
	if b.effacerBans(t); p.revoques[q] != 1 {
		t.Fatal("pass non révoqué à l'effacement :", p.revoques)
	}
}

// Bannissement : chaque pass rattaché au compte est révoqué avant l'effacement du compte, puis le
// lien part avec lui ; les pass des autres comptes ne sont pas touchés. Révocation en échec :
// le compte reste bloqué, la passe suivante recommence.
func TestBannirRevoquePass(t *testing.T) {
	b := nouveauBanc(t)
	p := b.brancherPaiement()
	h, j, _ := b.inscrire(t, "lea")
	_, jZ, _ := b.inscrire(t, "zoe")
	q1, q2, qz := p.nouveau(), p.nouveau(), p.nouveau()
	for _, q := range [][32]byte{q1, q2} {
		if err := b.s.LierPass(b.session(t, j), q); err != nil {
			t.Fatal(err)
		}
	}
	if err := b.s.LierPass(b.session(t, jZ), qz); err != nil {
		t.Fatal(err)
	}
	if ban := b.ban(t, h, 6); ban.PassRattaches != 2 {
		t.Fatal("nombre de pass rattachés :", ban.PassRattaches)
	}
	b.clk.Add((BlocageJours + 1) * 24 * time.Hour)
	p.echec = errors.New("paiements.db")
	if _, err := b.s.Effacer(b.clk.Now()); err == nil || b.nComptes(t) != 2 {
		t.Fatal("compte effacé sans révoquer les pass :", err)
	}
	p.echec = nil
	if n, err := b.s.Effacer(b.clk.Now()); err != nil || n != 1 {
		t.Fatal(n, err)
	}
	if p.revoques[q1] != 1 || p.revoques[q2] != 1 || p.revoques[qz] != 0 {
		t.Fatal("révocations :", p.revoques)
	}
	if n := lignes(t, b.db, `SELECT count(*) FROM comptes_pass WHERE h=?`, h[:]); n[0] != "0" {
		t.Fatal("lien du banni gardé")
	}
	if n := lignes(t, b.db, `SELECT count(*) FROM comptes_pass WHERE q=?`, qz[:]); n[0] != "1" {
		t.Fatal("lien d'un autre compte perdu")
	}
}

// Suppression du compte par la personne (D42-61, décision du propriétaire) : le pass rattaché
// est révoqué (offre perdue, comme au bannissement), puis le lien est effacé avec le compte.
// Révocation en échec : rien n'est supprimé, la personne peut réessayer.
func TestSupprimerRevoquePass(t *testing.T) {
	b := nouveauBanc(t)
	p := b.brancherPaiement()
	_, j, _ := b.inscrire(t, "lea")
	q := p.nouveau()
	if err := b.s.LierPass(b.session(t, j), q); err != nil {
		t.Fatal(err)
	}
	c := b.session(t, j)
	b.s.rendreRecente(c, nil)
	p.echec = errors.New("paiements.db")
	if _, err := b.s.Supprimer(b.session(t, j)); err == nil || b.nComptes(t) != 1 {
		t.Fatal("suppression sans révoquer le pass :", err)
	}
	p.echec = nil
	if _, err := b.s.Supprimer(b.session(t, j)); err != nil {
		t.Fatal(err)
	}
	if p.revoques[q] != 1 {
		t.Fatal("pass non révoqué à la suppression :", p.revoques)
	}
	if n := lignes(t, b.db, `SELECT count(*) FROM comptes_pass`); n[0] != "0" {
		t.Fatal("lien gardé après la suppression")
	}
}
