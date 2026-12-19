package compte

import (
	"errors"
	"fmt"
	"net/netip"
	"testing"
	"time"
)

// Table des étapes WebAuthn (20 000). Avant le 19 décembre : 2 500 étapes par bloc, et
// connexion/debut (sans preuve, 180 par minute par /48) remplissait les trois quarts partagés avec
// environ 17 blocs ; dès lors, toute personne qui tenait déjà une étape (connexion préchargée par
// la page) recevait « occupé » à l'inscription comme à la connexion. Maintenant : 60 étapes au plus
// par bloc et par sorte, la plus ancienne remplacée au-delà ; un bloc qui tient déjà une étape de
// cette sorte remplace la plus ancienne au lieu d'être refusé ; le dernier quart ne va qu'à un
// bloc qui ne tient aucune étape de cette sorte.
func TestEtapesPlafondParBloc(t *testing.T) {
	b := nouveauBanc(t)
	s := b.s
	now := b.clk.Now()
	ajouter := func(bloc string, sorte sorteEtape) ([32]byte, error) {
		s.mu.Lock()
		defer s.mu.Unlock()
		return s.nouvelleEtapeLocked(&etape{sorte: sorte, bloc: bloc}, now)
	}
	vivante := func(j [32]byte, sorte sorteEtape) bool {
		s.mu.Lock()
		defer s.mu.Unlock()
		return s.et.trouverLocked(j, sorte, now) != nil
	}
	insc, err := ajouter("a", etapeInscription)
	if err != nil {
		t.Fatal(err)
	}
	var jetons [][32]byte
	for i := range plafondEtapes + 3 {
		j, err := ajouter("a", etapeConnexion)
		if err != nil {
			t.Fatalf("connexion %d du bloc refusée : %v", i+1, err)
		}
		jetons = append(jetons, j)
	}
	// Les trois plus anciennes connexions sont remplacées ; l'inscription du bloc reste.
	for i, j := range jetons {
		if vivante(j, etapeConnexion) != (i >= 3) {
			t.Fatalf("connexion %d : vivante %v", i+1, i < 3)
		}
	}
	if !vivante(insc, etapeInscription) {
		t.Fatal("inscription du bloc remplacée par ses connexions")
	}
	s.mu.Lock()
	n, na := len(s.et.m), len(s.et.parGroupe[groupe{"a", etapeConnexion}])
	s.mu.Unlock()
	if n != plafondEtapes+1 || na != plafondEtapes {
		t.Fatalf("%d étapes, %d connexions du bloc", n, na)
	}

	// D'autres blocs remplissent la partie partagée (les 3/4).
	for i := 0; len(s.et.m) < etapesMax-reserveEtapes; i++ {
		if _, err := ajouter(fmt.Sprint("b", i/plafondEtapes), etapeConnexion); err != nil {
			t.Fatal(err)
		}
	}
	// Réserve : un bloc qui tient déjà une connexion y prend sa première étape d'une autre sorte ;
	// une connexion de plus remplace sa plus ancienne (la table ne grandit pas).
	if _, err := ajouter("b0", etapeInscription); err != nil {
		t.Fatal("inscription refusée à un bloc qui tient une connexion :", err)
	}
	avant := len(s.et.m)
	if _, err := ajouter("b0", etapeConnexion); err != nil {
		t.Fatal("connexion refusée au lieu de remplacer :", err)
	}
	if len(s.et.m) != avant {
		t.Fatal("la réserve a servi à un bloc qui tenait déjà une connexion")
	}
	// Table pleine : un nouveau venu est refusé ; un bloc qui tient une étape de la sorte remplace.
	for i := 0; len(s.et.m) < etapesMax; i++ {
		if _, err := ajouter(fmt.Sprint("r", i), etapeConnexion); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := ajouter("nouveau", etapeConnexion); !errors.Is(err, ErrBusy) {
		t.Fatal("table pleine : nouveau venu accepté :", err)
	}
	if _, err := ajouter("a", etapeInscription); err != nil {
		t.Fatal("table pleine : le bloc a perdu son inscription :", err)
	}
	if len(s.et.m) != etapesMax {
		t.Fatal("table au-delà de son plafond :", len(s.et.m))
	}
	// Échéance : les places reviennent (aucune fuite du compte par groupe).
	b.clk.Add(dureeInscription + time.Second)
	now = b.clk.Now()
	if _, err := ajouter("nouveau", etapeConnexion); err != nil {
		t.Fatal("places non rendues à l'échéance :", err)
	}
	s.mu.Lock()
	n, ng := len(s.et.m), len(s.et.parGroupe)
	s.mu.Unlock()
	if n != 1 || ng != 1 {
		t.Fatalf("après échéance : %d étapes, %d groupes", n, ng)
	}
}

// Étapes rendues : à l'usage (connexion/fin) comme à l'échéance, la place du bloc revient ; la
// clé du bloc n'est jamais l'adresse en clair.
func TestEtapesBlocIP(t *testing.T) {
	b := nouveauBanc(t)
	b.s.wa = ceremoniesTest(t)
	ip := netip.MustParseAddr("2001:db8:5:1::1")
	jeton, _, err := b.s.ConnexionDebut(ip)
	if err != nil {
		t.Fatal(err)
	}
	b.s.mu.Lock()
	for k := range b.s.et.parGroupe {
		if k.bloc == ip.String() || len(k.bloc) < 10 {
			t.Errorf("clé de bloc %q", k)
		}
	}
	if len(b.s.et.parGroupe) != 1 {
		t.Error("blocs :", len(b.s.et.parGroupe))
	}
	b.s.et.retirerLocked(jeton)
	if len(b.s.et.parGroupe) != 0 || len(b.s.et.m) != 0 {
		t.Error("place du bloc non rendue au retrait")
	}
	b.s.mu.Unlock()
	// Même /48, autre /64 : même bloc.
	b.s.ConnexionDebut(ip)
	b.s.ConnexionDebut(netip.MustParseAddr("2001:db8:5:2::1"))
	b.s.mu.Lock()
	defer b.s.mu.Unlock()
	if len(b.s.et.parGroupe) != 1 {
		t.Fatal("un /48 compté comme plusieurs blocs :", len(b.s.et.parGroupe))
	}
}

// Pire cas du remplacement : table remplie aux trois quarts, groupe au plafond ; chaque nouvelle
// étape remplace la plus ancienne du groupe (tête de sa liste, 60 clés au plus).
func BenchmarkEtapeRemplacee(b *testing.B) {
	bc := nouveauBanc(b)
	s := bc.s
	now := bc.clk.Now()
	s.mu.Lock()
	defer s.mu.Unlock()
	for i := 0; len(s.et.m) < etapesMax-reserveEtapes; i++ {
		if _, err := s.nouvelleEtapeLocked(&etape{sorte: etapeConnexion, bloc: fmt.Sprint("b", i/plafondEtapes)}, now); err != nil {
			b.Fatal(err)
		}
	}
	for b.Loop() {
		if _, err := s.nouvelleEtapeLocked(&etape{sorte: etapeConnexion, bloc: "b0"}, now); err != nil {
			b.Fatal(err)
		}
	}
}

// Réauthentification (déverrouillage, salons) : étapes comptées par compte, pas par adresse ;
// des comptes derrière une même adresse ne remplacent jamais l'étape d'un autre.
func TestEtapesReauthParCompte(t *testing.T) {
	b := nouveauBanc(t)
	b.s.wa = ceremoniesTest(t)
	var premier [32]byte
	for i := range plafondEtapes + 1 {
		_, tok, _ := b.inscrire(t, fmt.Sprintf("reauth%02d", i))
		// Même /48 (même bloc), une connexion /64 par compte (limite par minute de chacune).
		ip := netip.MustParseAddr(fmt.Sprintf("2001:db8:5:%x::1", i))
		j, _, err := b.s.ReauthDebut(ip, b.session(t, tok), ButSalons)
		if err != nil {
			t.Fatal(err)
		}
		if i == 0 {
			premier = j
		}
	}
	b.s.mu.Lock()
	defer b.s.mu.Unlock()
	if b.s.et.trouverLocked(premier, etapeReauthSalons, b.clk.Now()) == nil {
		t.Fatal("étape d'un compte remplacée par celles d'autres comptes de la même adresse")
	}
}
