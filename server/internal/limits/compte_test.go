package limits

import (
	"encoding/hex"
	"fmt"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/paris"
)

// Limites du compte (conception du compte §8.8 ; conception du compte par passkey §7.2) : bornes
// exactes, oubli à la rotation, aucune adresse ni h gardés en clair.

func hDe(s string) [16]byte {
	var h [16]byte
	copy(h[:], s)
	return h
}

// Comptes créés : 10 par jour par connexion, 30 par /48 ; compté seulement par NoterCompte (un
// refus de création ne coûte rien) ; le nombre du jour se lit (difficulté de la preuve).
func TestComptesCrees(t *testing.T) {
	now := t0
	l := newLim(&now)
	a := ip("2001:db8:1:1::1")
	for i := 0; i < InscriptionsPer64; i++ {
		if !l.PeutCreerCompte(a) || l.ComptesCreesDuJour(a) != i {
			t.Fatalf("compte %d refusé", i+1)
		}
		l.NoterCompte(a)
	}
	if l.PeutCreerCompte(ip("2001:db8:1:1::2")) || l.ComptesCreesDuJour(a) != InscriptionsPer64 {
		t.Fatal("11e compte du jour pour la même connexion accepté")
	}
	n := InscriptionsPer64
	for i := 2; n < InscriptionsPer48; i++ {
		b := ip(fmt.Sprintf("2001:db8:1:%x::1", i))
		if !l.PeutCreerCompte(b) {
			t.Fatalf("compte %d du /48 refusé", n+1)
		}
		l.NoterCompte(b)
		n++
	}
	if l.PeutCreerCompte(ip("2001:db8:1:ff::1")) {
		t.Fatal("31e compte du /48 accepté")
	}
	if !l.PeutCreerCompte(ip("2001:db8:2::1")) || l.ComptesCreesDuJour(ip("2001:db8:2::1")) != 0 {
		t.Fatal("autre /48 refusé")
	}
	now = t0.Add(24 * time.Hour)
	if !l.PeutCreerCompte(a) || l.ComptesCreesDuJour(a) != 0 {
		t.Fatal("quota de comptes non remis à zéro à minuit")
	}
	if InscriptionsPer64 != 10 || InscriptionsPer48 != 30 {
		t.Fatal("bornes : 10 par connexion, 30 par /48")
	}
}

// allowN : f permis n fois, puis refusé.
func allowN(t *testing.T, nom string, n int, f func() bool) {
	t.Helper()
	for i := 0; i < n; i++ {
		if !f() {
			t.Fatalf("%s : %d refusé", nom, i+1)
		}
	}
	if f() {
		t.Fatalf("%s : %d accepté", nom, n+1)
	}
}

// inscription/debut 20 par heure, connexion/debut 60 par minute, passkeys/debut 10 par heure et
// par compte (conception §7.2).
func TestDebutsDeCeremonie(t *testing.T) {
	now := t0
	l := newLim(&now)
	a := ip("192.0.2.1")
	allowN(t, "inscription/debut", InscriptionsDebutParHeure, func() bool { return l.AllowInscriptionDebut(a) })
	allowN(t, "connexion/debut", ConnexionsDebutParMinute, func() bool { return l.AllowConnexionDebut(a) })
	allowN(t, "passkeys/debut", AjoutsPasskeyParHeure, func() bool { return l.AllowAjoutPasskey(hDe("a")) })
	if !l.AllowInscriptionDebut(ip("192.0.2.2")) || !l.AllowConnexionDebut(ip("192.0.2.2")) || !l.AllowAjoutPasskey(hDe("b")) {
		t.Fatal("autre connexion ou autre compte refusé")
	}
	// Les ajouts de passkey ne prennent rien aux écritures des coffres (même table, sortes séparées).
	allowN(t, "coffre", EcrituresCoffreParHeure, func() bool { return l.AllowEcritureCoffre(hDe("a")) })
	now = t0.Add(time.Minute)
	if !l.AllowConnexionDebut(a) || l.AllowInscriptionDebut(a) {
		t.Fatal("connexion/debut non oublié à la minute, ou inscription/debut oublié")
	}
	now = t0.Add(time.Hour)
	if !l.AllowInscriptionDebut(a) || !l.AllowAjoutPasskey(hDe("a")) {
		t.Fatal("limites de l'heure non oubliées")
	}
	// /48 : 60 par heure, même réparties sur des /64 différents ; un autre /48 passe.
	now = t0.Add(2 * time.Hour)
	n := 0
	for i := 0; i < 200; i++ {
		if l.AllowInscriptionDebut(ip(fmt.Sprintf("2001:db8:0:%x::1", i))) {
			n++
		}
	}
	if n != InscriptionsDebutPer48Heure || !l.AllowInscriptionDebut(ip("2001:db9::1")) {
		t.Fatalf("inscription/debut par /48 : %d acceptées", n)
	}
	if InscriptionsDebutParHeure != 20 || ConnexionsDebutParMinute != 60 || AjoutsPasskeyParHeure != 10 {
		t.Fatal("bornes de la conception §7.2")
	}
}

func TestEchecsConnexion(t *testing.T) {
	now := t0
	l := newLim(&now)
	for i := 0; i < EchecsConnexionPer64; i++ {
		if !l.AllowEchecConnexion(ip("192.0.2.1")) {
			t.Fatalf("connexion refusée après %d échecs", i)
		}
		l.NoterEchecConnexion(ip("192.0.2.1"))
	}
	if l.AllowEchecConnexion(ip("192.0.2.1")) {
		t.Fatal("connexion permise après 20 échecs dans l'heure")
	}
	if !l.AllowEchecConnexion(ip("192.0.2.2")) {
		t.Fatal("autre connexion refusée")
	}
	for i := 0; i < EchecsConnexionPer48; i++ {
		l.NoterEchecConnexion(ip(fmt.Sprintf("2001:db8:5:%x::1", i)))
	}
	if l.AllowEchecConnexion(ip("2001:db8:5:ffff::1")) {
		t.Fatal("connexion permise après 60 échecs du /48 dans l'heure")
	}
	now = t0.Add(time.Hour)
	if !l.AllowEchecConnexion(ip("192.0.2.1")) || !l.AllowEchecConnexion(ip("2001:db8:5:ffff::1")) {
		t.Fatal("échecs de connexion non oubliés à l'heure suivante")
	}
	if EchecsConnexionPer64 != 20 || EchecsConnexionPer48 != 60 {
		t.Fatal("bornes de la conception §7.2 : 20 par connexion, 60 par /48")
	}
}

// Clé de récupération : 10 essais par heure par connexion, 30 par /48, justes ou faux.
func TestAllowRecup(t *testing.T) {
	now := t0
	l := newLim(&now)
	allowN(t, "recup", RecupPer64, func() bool { return l.AllowRecup(ip("192.0.2.1")) })
	n := 0
	for i := 0; n < RecupPer48; i++ {
		b := ip(fmt.Sprintf("2001:db8:7:%x::1", i))
		for k := 0; k < RecupPer64 && n < RecupPer48; k++ {
			if !l.AllowRecup(b) {
				t.Fatalf("essai %d du /48 refusé", n+1)
			}
			n++
		}
	}
	if l.AllowRecup(ip("2001:db8:7:ffff::1")) {
		t.Fatal("31e essai du /48 accepté")
	}
	now = t0.Add(time.Hour)
	if !l.AllowRecup(ip("192.0.2.1")) {
		t.Fatal("essais non oubliés à l'heure suivante")
	}
	if RecupPer64 != 10 || RecupPer48 != 30 {
		t.Fatal("bornes de la conception §7.2 : 10 par connexion, 30 par /48")
	}
}

// Demandes d'identifiants du relais des appels : 60 par heure et par membre (décision du
// propriétaire du 7 décembre), puis refus ; un autre membre n'est pas touché ; oubliées à
// l'heure suivante.
func TestAllowAppel(t *testing.T) {
	if AppelsParHeure != 60 {
		t.Fatal("borne : 60 demandes par heure", AppelsParHeure)
	}
	now := t0
	l := newLim(&now)
	allowN(t, "appel", AppelsParHeure, func() bool { return l.AllowAppel([]byte("membre-a")) })
	if !l.AllowAppel([]byte("membre-b")) {
		t.Fatal("autre membre refusé")
	}
	now = t0.Add(time.Hour)
	if !l.AllowAppel([]byte("membre-a")) {
		t.Fatal("demandes non oubliées à l'heure suivante")
	}
}

func TestAllowEcritureCoffre(t *testing.T) {
	now := t0
	l := newLim(&now)
	h := hDe("compte-a")
	for i := 0; i < EcrituresCoffreParHeure; i++ {
		if !l.AllowEcritureCoffre(h) {
			t.Fatalf("écriture %d refusée", i+1)
		}
	}
	if l.AllowEcritureCoffre(h) {
		t.Fatal("601e écriture de l'heure acceptée")
	}
	if !l.AllowEcritureCoffre(hDe("compte-b")) {
		t.Fatal("autre compte refusé")
	}
	now = t0.Add(time.Hour)
	if !l.AllowEcritureCoffre(h) {
		t.Fatal("écritures non oubliées à l'heure suivante")
	}
	if EcrituresCoffreParHeure != 600 {
		t.Fatal("borne : 600 écritures par heure (les deux coffres ensemble)")
	}
}

// Annuaire : 60 écritures par heure et par compte, à part des coffres (même table, autre sorte).
func TestAllowEcritureAnnuaire(t *testing.T) {
	now := t0
	l := newLim(&now)
	h := hDe("compte-a")
	for i := 0; i < EcrituresAnnuaireParHeure; i++ {
		if !l.AllowEcritureAnnuaire(h) {
			t.Fatalf("écriture %d refusée", i+1)
		}
	}
	if l.AllowEcritureAnnuaire(h) {
		t.Fatal("61e écriture de l'heure acceptée")
	}
	if !l.AllowEcritureCoffre(h) || !l.AllowEcritureAnnuaire(hDe("compte-b")) {
		t.Fatal("coffre ou autre compte refusé")
	}
	now = t0.Add(time.Hour)
	if !l.AllowEcritureAnnuaire(h) {
		t.Fatal("écritures non oubliées à l'heure suivante")
	}
	if EcrituresAnnuaireParHeure != 60 {
		t.Fatal("borne : 60 écritures par heure")
	}
}

func TestAllowPseudoVerifier(t *testing.T) {
	now := t0
	l := newLim(&now)
	etape := make([]byte, 32)
	for i := 0; i < PseudoVerifierParHeure; i++ {
		if !l.AllowPseudoVerifier(etape) {
			t.Fatalf("vérification %d refusée", i+1)
		}
	}
	if l.AllowPseudoVerifier(etape) {
		t.Fatal("31e vérification de l'heure acceptée")
	}
	// Un h de 16 octets nuls n'est pas l'étape de 32 octets nuls.
	if !l.AllowPseudoVerifier(make([]byte, 16)) {
		t.Fatal("identifiants de longueurs différentes confondus")
	}
	now = t0.Add(time.Hour)
	if !l.AllowPseudoVerifier(etape) {
		t.Fatal("vérifications non oubliées à l'heure suivante")
	}
	if PseudoVerifierParHeure != 30 {
		t.Fatal("borne : 30 par heure")
	}
}

func TestAllowBannir(t *testing.T) {
	now := t0
	l := newLim(&now)
	for i := 0; i < BannissementsParHeure; i++ {
		if !l.AllowBannir() {
			t.Fatalf("bannissement %d refusé", i+1)
		}
	}
	if l.AllowBannir() {
		t.Fatal("21e bannissement de l'heure accepté")
	}
	now = t0.Add(time.Hour)
	if !l.AllowBannir() {
		t.Fatal("bannissements non oubliés à l'heure suivante")
	}
	if BannissementsParHeure != 20 {
		t.Fatal("borne de la conception §21.11 : 20 par heure")
	}
}

// mapsCompte : les compteurs du compte, par nom de champ ; tout champ ajouté au Limiter sans
// être listé ici fait échouer TestLimitesCompteOublieesALaRotation (-1).
var mapsCompte = []string{"insc64", "insc48", "inscD64", "inscD48", "echec64", "echec48", "recup64", "recup48", "coffreCpt",
	"pseudoCpt", "cnx64"}

func compteMaps(l *Limiter) map[string]int {
	v := reflect.ValueOf(l).Elem()
	out := map[string]int{}
	for _, n := range mapsCompte {
		f := v.FieldByName(n)
		if !f.IsValid() {
			out[n] = -1
			continue
		}
		out[n] = f.Len()
	}
	return out
}

// Plus aucune limite d'e-mail ni de TOTP.
func TestPlusDeLimitesEmail(t *testing.T) {
	ty := reflect.TypeFor[Limiter]()
	for _, n := range []string{"mail64", "mail48", "mailAdr", "mailAdr48", "echecCpt", "totpCpt"} {
		if _, ok := ty.FieldByName(n); ok {
			t.Errorf("champ %s du compte par e-mail encore là", n)
		}
	}
}

func remplir(l *Limiter) {
	a := ip("192.0.2.1")
	l.NoterCompte(a)
	l.AllowInscriptionDebut(a)
	l.NoterEchecConnexion(a)
	l.AllowRecup(a)
	l.AllowEcritureCoffre(hDe("a"))
	l.AllowPseudoVerifier([]byte("etape"))
	l.AllowConnexionDebut(a)
	l.AllowBannir()
}

func TestLimitesCompteOublieesALaRotation(t *testing.T) {
	now := t0
	l := newLim(&now)
	remplir(l)
	for n, v := range compteMaps(l) {
		if v != 1 {
			t.Fatalf("%s : %d entrées après remplissage (champ absent : -1)", n, v)
		}
	}
	// À la minute suivante : connexion/debut vidé.
	now = t0.Add(time.Minute)
	l.AllowBannir()
	if m := compteMaps(l); m["cnx64"] != 0 || m["inscD64"] != 1 {
		t.Fatal("minute :", m)
	}
	// À l'heure suivante : les compteurs de l'heure sont vides, ceux du jour restent.
	now = t0.Add(time.Hour)
	l.AllowBannir() // déclenche la rotation
	jour := map[string]bool{"insc64": true, "insc48": true}
	for n, v := range compteMaps(l) {
		if !jour[n] && v != 0 {
			t.Errorf("%s non vidé à l'heure suivante (%d)", n, v)
		}
		if jour[n] && v != 1 {
			t.Errorf("%s vidé avant minuit (%d)", n, v)
		}
	}
	if l.bannirHeure != 1 {
		t.Errorf("bannissements de l'heure : %d, attendu 1 (remis à zéro puis compté)", l.bannirHeure)
	}
	// À minuit à Paris (23 h UTC le 4 novembre) : tout est vide.
	remplir(l)
	now = time.Date(2026, 11, 4, 23, 0, 0, 0, time.UTC)
	l.Key(ip("192.0.2.1"))
	for n, v := range compteMaps(l) {
		if v != 0 {
			t.Errorf("%s non vidé à minuit (%d)", n, v)
		}
	}
	if l.bannirHeure != 0 {
		t.Error("bannissements non remis à zéro")
	}
}

// TestAucuneAdresseGardee : aucune clé de map du compte ne contient le h, l'adresse IP ou son
// préfixe, en clair ou en hexadécimal ; les clés sont des HMAC sous le secret du jour (qui
// tourne à minuit).
func TestAucuneAdresseGardee(t *testing.T) {
	now := t0
	l := newLim(&now)
	h := hDe("h-du-compte-16oc")
	a := ip("2001:db8:1:2::1")
	l.NoterCompte(a)
	l.AllowInscriptionDebut(a)
	l.NoterEchecConnexion(a)
	l.AllowRecup(a)
	l.AllowConnexionDebut(a)
	l.AllowEcritureCoffre(h)
	l.AllowAjoutPasskey(h)
	l.AllowPseudoVerifier(h[:])
	l.AllowCreerBoite(a)
	l.AllowPoint(a)
	reperes := []string{string(h[:]), hex.EncodeToString(h[:]), "2001:db8:1:2", "2001:db8:1::"}
	v := reflect.ValueOf(l).Elem()
	for _, n := range append(mapsCompte, "creerBoite", "pointBoite", "pointBoite48") {
		it := v.FieldByName(n).MapRange()
		for it.Next() {
			k := it.Key().String()
			if len(k) != 64 {
				t.Errorf("%s : clé de %d caractères, attendu un HMAC-SHA-256 en hexadécimal", n, len(k))
			}
			for _, r := range reperes {
				if strings.Contains(k, r) {
					t.Errorf("%s : clé %q contient un repère", n, k)
				}
			}
		}
	}
	// Même h le lendemain : clé différente (secret du jour).
	before := map[string]bool{}
	it := v.FieldByName("coffreCpt").MapRange()
	for it.Next() {
		before[it.Key().String()] = true
	}
	now = t0.Add(24 * time.Hour)
	l.AllowEcritureCoffre(h)
	it = v.FieldByName("coffreCpt").MapRange()
	for it.Next() {
		if before[it.Key().String()] {
			t.Fatal("clé du compte identique d'un jour à l'autre")
		}
	}
}

// connexion/debut par /48 : un /48 découpé en /64 ne multiplie plus la limite (chaque étape
// prend une place de la table globale des étapes WebAuthn).
func TestConnexionDebutPar48(t *testing.T) {
	now := t0
	l := newLim(&now)
	n := 0
	for i := 0; n < ConnexionsDebutPer48Minute; i++ {
		a := ip(fmt.Sprintf("2001:db8:7:%x::1", i))
		for j := 0; j < ConnexionsDebutParMinute && n < ConnexionsDebutPer48Minute; j++ {
			if !l.AllowConnexionDebut(a) {
				t.Fatalf("connexion/debut %d du /48 refusé", n+1)
			}
			n++
		}
	}
	if l.AllowConnexionDebut(ip("2001:db8:7:ffff::1")) {
		t.Fatal("connexion/debut au-delà du plafond du /48 accepté")
	}
	if !l.AllowConnexionDebut(ip("2001:db8:8::1")) {
		t.Fatal("autre /48 refusé")
	}
	now = t0.Add(time.Minute)
	if !l.AllowConnexionDebut(ip("2001:db8:7:ffff::1")) {
		t.Fatal("plafond du /48 non oublié à la minute")
	}
}

// Essais simultanés (audit du 12 décembre) : jamais plus de 20 passent dans l'heure, même tous en
// même temps ; un essai rendu (connexion réussie) libère sa place, une seule fois.
func TestReserverEchecConnexion(t *testing.T) {
	now := t0
	l := newLim(&now)
	a := ip("192.0.2.1")
	var mu sync.Mutex
	var rendus []func()
	var wg sync.WaitGroup
	for range 200 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if r, ok := l.ReserverEchecConnexion(a); ok {
				mu.Lock()
				rendus = append(rendus, r)
				mu.Unlock()
			}
		}()
	}
	wg.Wait()
	if len(rendus) != EchecsConnexionPer64 {
		t.Fatalf("%d essais simultanés passés, %d attendus", len(rendus), EchecsConnexionPer64)
	}
	if _, ok := l.ReserverEchecConnexion(a); ok {
		t.Fatal("essai permis au-delà de la limite")
	}
	rendus[0]()
	rendus[0]() // une seule fois
	if _, ok := l.ReserverEchecConnexion(a); !ok {
		t.Fatal("place rendue non reprise")
	}
	if _, ok := l.ReserverEchecConnexion(a); ok {
		t.Fatal("un essai rendu deux fois a libéré deux places")
	}
	now = t0.Add(time.Hour)
	r, ok := l.ReserverEchecConnexion(a)
	if !ok {
		t.Fatal("essais non oubliés à l'heure suivante")
	}
	now = t0.Add(2 * time.Hour)
	rendus[1]() // heure passée : ne touche plus l'heure en cours
	r()
	for i := range EchecsConnexionPer64 {
		if _, ok := l.ReserverEchecConnexion(a); !ok {
			t.Fatalf("essai %d refusé dans une heure neuve", i)
		}
	}
}

// Notes vocales de salon commencées (audit du 12 décembre, point 12) : 60 par heure et par
// connexion, 180 par /48 même répartis sur des /64 différents ; oubliées à l'heure suivante.
func TestAllowVocal(t *testing.T) {
	if VocauxParHeure != 60 || VocauxPer48Heure != 180 {
		t.Fatal("bornes", VocauxParHeure, VocauxPer48Heure)
	}
	now := t0
	l := newLim(&now)
	a := ip("192.0.2.1")
	allowN(t, "vocal", VocauxParHeure, func() bool { return l.AllowVocal(a) })
	if !l.AllowVocal(ip("192.0.2.2")) {
		t.Fatal("autre connexion refusée")
	}
	now = t0.Add(time.Hour)
	if !l.AllowVocal(a) {
		t.Fatal("vocaux non oubliés à l'heure suivante")
	}
	n := 0
	for i := range 400 {
		if l.AllowVocal(ip(fmt.Sprintf("2001:db8:0:%x::1", i))) {
			n++
		}
	}
	if n != VocauxPer48Heure {
		t.Fatalf("vocaux par /48 : %d acceptés", n)
	}
}

// Jetons anonymes de l'annuaire (lot du 16 décembre, décision 17) : 100 de recherche et 150 de
// demande par compte et par jour de Paris, tout ou rien ; un refus ne compte rien.
func TestAllowJetonsAnnuaire(t *testing.T) {
	now := t0
	l := newLim(&now)
	h := hDe("compte-a")
	if JetonsRechercheParJour != 100 || JetonsDemandeParJour != 150 {
		t.Fatal("bornes : 100 jetons de recherche et 150 de demande par jour")
	}
	if !l.AllowJetonsAnnuaire(h, 95, 0) || !l.AllowJetonsAnnuaire(h, 0, 150) {
		t.Fatal("premiers lots refusés")
	}
	// 6 de recherche dépasseraient 100 : refus, et rien n'est compté (ni les 0 de demande).
	if l.AllowJetonsAnnuaire(h, 6, 0) || l.AllowJetonsAnnuaire(h, 1, 1) {
		t.Fatal("lot au-delà de la borne accepté")
	}
	if !l.AllowJetonsAnnuaire(h, 5, 0) || l.AllowJetonsAnnuaire(h, 1, 0) || l.AllowJetonsAnnuaire(h, 0, 1) {
		t.Fatal("tout ou rien faux")
	}
	if !l.AllowJetonsAnnuaire(hDe("compte-b"), 100, 150) {
		t.Fatal("autre compte refusé")
	}
	for _, n := range [][2]int{{101, 0}, {0, 151}} {
		if l.AllowJetonsAnnuaire(hDe("compte-c"), n[0], n[1]) {
			t.Fatalf("lot %v accepté", n)
		}
	}
	// Remis à zéro à minuit à Paris, pas à l'heure suivante.
	now = t0.Add(time.Hour)
	if l.AllowJetonsAnnuaire(h, 1, 0) {
		t.Fatal("compteur oublié à l'heure suivante")
	}
	if l.JourRetry() <= 0 || l.JourRetry() > 24*time.Hour {
		t.Fatal("délai jusqu'à minuit", l.JourRetry())
	}
	now = paris.ProchainMinuit(now)
	if !l.AllowJetonsAnnuaire(h, 100, 150) {
		t.Fatal("compteurs non remis à zéro à minuit à Paris")
	}
}

// Codes faux (lot du 16 décembre, décision 18) : 20 par pseudo et par jour de Paris ; un essai
// rendu (code juste) ne compte pas ; un rendu après minuit ne touche pas le jour neuf.
func TestReserverCodeFaux(t *testing.T) {
	now := t0
	l := newLim(&now)
	if CodesFauxParPseudoJour != 20 {
		t.Fatal("borne : 20 codes faux par pseudo et par jour")
	}
	rendre, ok := l.ReserverCodeFaux([]byte("lea"))
	if !ok {
		t.Fatal("premier essai refusé")
	}
	rendre()
	rendre()
	for i := range CodesFauxParPseudoJour {
		if _, ok := l.ReserverCodeFaux([]byte("lea")); !ok {
			t.Fatalf("essai %d refusé", i+1)
		}
	}
	if _, ok := l.ReserverCodeFaux([]byte("lea")); ok {
		t.Fatal("21e code faux accepté")
	}
	if _, ok := l.ReserverCodeFaux([]byte("leo")); !ok {
		t.Fatal("autre pseudo refusé")
	}
	// Même table que les jetons, sorte séparée : aucun jeton pris.
	if !l.AllowJetonsAnnuaire(hDe("lea"), JetonsRechercheParJour, JetonsDemandeParJour) {
		t.Fatal("codes faux comptés comme jetons")
	}
	rendre, _ = l.ReserverCodeFaux([]byte("zoe"))
	now = paris.ProchainMinuit(now)
	rendre()
	if _, ok := l.ReserverCodeFaux([]byte("lea")); !ok {
		t.Fatal("non remis à zéro à minuit à Paris")
	}
}

// Fenêtres de recherche, clé par boîte et boîtes de demandes (sans session) : RecherchesPer64
// par heure par connexion et RecherchesPer48 par /48, comptées à l'appel.
func TestAllowRecherche(t *testing.T) {
	now := t0
	l := newLim(&now)
	if RecherchesPer64 != 1000 || RecherchesPer48 != 3000 {
		t.Fatal("bornes : 1 000 par connexion et 3 000 par /48, par heure")
	}
	for i := 0; i < RecherchesPer64; i++ {
		if !l.AllowRecherche(ip("2001:db8:9:1::1")) {
			t.Fatalf("recherche %d refusée", i+1)
		}
	}
	if l.AllowRecherche(ip("2001:db8:9:1::2")) {
		t.Fatal("même /64 au-delà de la borne")
	}
	for p := 2; p <= 3; p++ {
		for i := 0; i < RecherchesPer64; i++ {
			if !l.AllowRecherche(ip(fmt.Sprintf("2001:db8:9:%x::1", p))) {
				t.Fatalf("/64 n° %d, recherche %d refusée", p, i+1)
			}
		}
	}
	if l.AllowRecherche(ip("2001:db8:9:4::1")) {
		t.Fatal("/48 au-delà de la borne")
	}
	if !l.AllowRecherche(ip("198.51.100.7")) {
		t.Fatal("autre connexion refusée")
	}
	now = t0.Add(time.Hour)
	if !l.AllowRecherche(ip("2001:db8:9:1::1")) {
		t.Fatal("compteurs non oubliés à l'heure suivante")
	}
}
