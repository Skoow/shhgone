package compte

import (
	"crypto/rand"
	"crypto/sha256"
	"errors"
	"net/netip"
	"testing"
	"time"
)

// recupAvec : clé de récupération du compte h, tapée sur l'appareil a.
func (b *banc) recupAvec(t testing.TB, h [16]byte, aR [32]byte, a appareilTest) (Ouverture, error) {
	t.Helper()
	vr := sha256.Sum256(aR[:])
	if _, err := b.db.Exec(`UPDATE comptes SET v_r=? WHERE h=?`, vr[:], h[:]); err != nil {
		t.Fatal(err)
	}
	var defi [32]byte
	rand.Read(defi[:])
	ipTest++
	return b.s.Recup(netip.AddrFrom4([4]byte{198, 51, byte(ipTest >> 8), byte(ipTest)}), aR, OptionsSession{}, a.signer(defi), defi)
}

var ipTest int // une adresse par essai : la limite des essais de clé ne compte pas ici

func attente(t *testing.T, err error) ErrEnAttente {
	t.Helper()
	var at ErrEnAttente
	if !errors.As(err, &at) {
		t.Fatalf("attendu une attente : %v", err)
	}
	return at
}

// D42-119 : appareil connu tout de suite ; nouvel appareil en attente, sans fermer la session de
// l'appareil connu ; une demande à la fois ; accepter (session récente), refuser (clé refusée,
// pause), entrée sans réponse après DemandeJours jours.
func TestAppareilConnu(t *testing.T) {
	b := nouveauBanc(t)
	h, _, _ := b.inscrire(t, "lea")
	aR := alea32()
	A, B, C := nouvelAppareil(), nouvelAppareil(), nouvelAppareil()

	// Compte sans appareil connu (d'avant le 20 décembre) : le premier devient connu.
	oa, err := b.recupAvec(t, h, aR, A)
	if err != nil {
		t.Fatal(err)
	}
	if o, err := b.recupAvec(t, h, aR, A); err != nil || o.Jeton == oa.Jeton {
		t.Fatalf("appareil connu : %v", err)
	}
	oa, _ = b.recupAvec(t, h, aR, A)

	// Nouvel appareil : aucune session, celle de A reste.
	at := attente(t, func() error { _, err := b.recupAvec(t, h, aR, B); return err }())
	fin := (b.clk.Now().Unix()/jourS + DemandeJours) * jourS
	if at.Fin != fin || at.Jeton == ([32]byte{}) {
		t.Fatalf("attente %+v, fin attendue %d", at, fin)
	}
	ca := b.session(t, oa.Jeton)
	// Même appareil qui redemande : nouveau jeton, l'ancien ne sert plus.
	at2 := attente(t, func() error { _, err := b.recupAvec(t, h, aR, B); return err }())
	if at2.Fin != fin || at2.Jeton == at.Jeton {
		t.Fatal(at2)
	}
	if _, err := b.s.Attendre(at.Jeton); !errors.Is(err, ErrAppareilRefuse) {
		t.Fatal(err)
	}
	// Un autre nouvel appareil : une demande à la fois.
	var dc ErrDemandeEnCours
	if _, err := b.recupAvec(t, h, aR, C); !errors.As(err, &dc) || dc.Fin != fin {
		t.Fatal(err)
	}
	et, err := b.s.Etat(ca)
	if err != nil || et.Demande == nil || !et.Demande.ParRecup || et.Demande.Fin != fin {
		t.Fatalf("état : %+v %v", et.Demande, err)
	}
	if _, err := b.s.Attendre(at2.Jeton); attente(t, err).Fin != fin {
		t.Fatal(err)
	}

	// Accepter : un geste de passkey de moins de 2 min, même si la session est récente (ouverte à
	// l'instant), consommé par l'accord ; puis B entre, A est fermée (un seul appareil).
	if ca = b.session(t, oa.Jeton); !ca.Recente || ca.Geste {
		t.Fatalf("session juste ouverte : %+v", ca)
	}
	if err := b.s.Repondre(ca, true); !errors.Is(err, ErrRecent) {
		t.Fatal(err)
	}
	b.s.rendreRecente(ca, nil)
	b.clk.Add(dureeGeste + time.Second)
	if err := b.s.Repondre(b.session(t, oa.Jeton), true); !errors.Is(err, ErrRecent) {
		t.Fatal("geste de plus de 2 min :", err)
	}
	b.s.rendreRecente(ca, nil)
	if err := b.s.Repondre(b.session(t, oa.Jeton), true); err != nil {
		t.Fatal(err)
	}
	if b.session(t, oa.Jeton).Geste {
		t.Fatal("geste non consommé")
	}
	ob, err := b.s.Attendre(at2.Jeton)
	if err != nil || ob.H != h || len(ob.EnvR) != 60 || ob.CredID != nil {
		t.Fatalf("entrée de B : %v", err)
	}
	if _, err := b.s.Session(oa.Jeton); !errors.Is(err, ErrSession) {
		t.Fatal("la session de A reste ouverte")
	}
	if _, err := b.s.Attendre(at2.Jeton); !errors.Is(err, ErrAppareilRefuse) {
		t.Fatal("jeton d'attente réutilisable")
	}
	if _, err := b.recupAvec(t, h, aR, B); err != nil {
		t.Fatalf("B connu : %v", err)
	}
	ob, _ = b.recupAvec(t, h, aR, B)

	// Refuser : C refusé (à la demande et ensuite), pause pour tout nouvel appareil.
	atc := attente(t, func() error { _, err := b.recupAvec(t, h, aR, C); return err }())
	if err := b.s.Repondre(b.session(t, ob.Jeton), false); err != nil {
		t.Fatal(err)
	}
	if _, err := b.s.Attendre(atc.Jeton); !errors.Is(err, ErrAppareilRefuse) {
		t.Fatal(err)
	}
	if _, err := b.recupAvec(t, h, aR, C); !errors.Is(err, ErrAppareilRefuse) {
		t.Fatal(err)
	}
	D := nouvelAppareil()
	var pause ErrPauseAppareil
	if _, err := b.recupAvec(t, h, aR, D); !errors.As(err, &pause) || pause.Fin != (b.clk.Now().Unix()/jourS+PauseJours)*jourS {
		t.Fatal(err)
	}
	if err := b.s.Repondre(b.session(t, ob.Jeton), false); !errors.Is(err, ErrEtape) {
		t.Fatal("réponse sans demande")
	}

	// Après la pause : D demande ; sans réponse, D entre à la fin.
	b.clk.Add(PauseJours * 24 * time.Hour)
	atd := attente(t, func() error { _, err := b.recupAvec(t, h, aR, D); return err }())
	b.clk.Add(time.Duration(atd.Fin-b.clk.Now().Unix()-1) * time.Second)
	if _, err := b.s.Attendre(atd.Jeton); attente(t, err).Fin != atd.Fin {
		t.Fatal(err)
	}
	b.clk.Add(time.Second)
	if _, err := b.s.Attendre(atd.Jeton); err != nil {
		t.Fatalf("entrée sans réponse : %v", err)
	}

	// Signature fausse : 400.
	var defi [32]byte
	x := A.signer(defi)
	x.Sig[3] ^= 1
	if _, err := b.s.Recup(netip.MustParseAddr("203.0.113.9"), aR, OptionsSession{}, x, defi); !errors.Is(err, ErrRequete) {
		t.Fatal(err)
	}
	n := 0
	b.db.QueryRow(`SELECT count(*) FROM appareils WHERE h=? AND refuse=0`, h[:]).Scan(&n)
	if n != 3 {
		t.Fatalf("%d appareils connus", n)
	}
}

// Une demande échue jamais relevée est oubliée DemandeOubliJours jours après sa fin : un autre
// appareil peut alors demander, et Effacer la retire.
func TestDemandeOubliee(t *testing.T) {
	b := nouveauBanc(t)
	h, _, _ := b.inscrire(t, "lea")
	aR := alea32()
	if _, err := b.recupAvec(t, h, aR, nouvelAppareil()); err != nil {
		t.Fatal(err)
	}
	at := attente(t, func() error { _, err := b.recupAvec(t, h, aR, nouvelAppareil()); return err }())
	b.clk.Add(time.Duration(at.Fin-b.clk.Now().Unix())*time.Second + DemandeOubliJours*24*time.Hour)
	if _, err := b.s.Effacer(b.clk.Now()); err != nil {
		t.Fatal(err)
	}
	if _, err := b.s.Attendre(at.Jeton); !errors.Is(err, ErrAppareilRefuse) {
		t.Fatal(err)
	}
	attente(t, func() error { _, err := b.recupAvec(t, h, aR, nouvelAppareil()); return err }())
}
