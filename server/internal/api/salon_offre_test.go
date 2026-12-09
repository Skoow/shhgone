package api

import (
	"strings"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/paiement"
)

// D42-86, D42-109 : salons des offres payantes. Un compte dont un pass Pro valable est rattaché
// (D42-61) n'a aucune limite de salons (ni créés par jour, ni ouverts à la fois : 10 avant le
// 8 décembre), 20 places (D42-102) ; seul le plafond anti-abus du serveur (part équitable de
// SHH_SALONS_MAX par adresse, 25 ici) reste, jamais affiché ; renouvellement sans jeton. Sans
// session, ou pass échu : rien de tout cela.
func TestSalonsPayantsHTTP(t *testing.T) {
	e, ps := newEnvSalonCompteAvec(t, true)
	in := e.inscrire(t, remoteA, "lea")
	p, _, errP := ps.Offrir(paiement.JoursOffertAn, "")
	if errP != nil {
		t.Fatal(errP)
	}
	if code, body := lierPassHTTP(e.envCompte, in.session, p); code != 200 {
		t.Fatal("pass :", code, body)
	}
	et := jsonOf(t, e.do(req{method: "GET", path: "/api/account", hdr: sess(in.session), remote: remoteA}))
	lim, _ := et["limites"].(map[string]any)
	if et["offre"] != 2.0 || lim["salons"] != 0.0 || lim["places"] != 20.0 || lim["heures"] != 168.0 {
		t.Fatal("état Pro :", et)
	}
	for _, k := range []string{"salons_jour", "salons_mois", "salons_mois_max", "recharge"} {
		if _, ok := et[k]; ok {
			t.Fatal("compteur retiré encore rendu :", k)
		}
	}
	// 25 salons le même jour, même connexion, 20 places (D42-102) et 24 h dès le 1er jour (compte
	// neuf) : ni limite du jour, ni 5 vivants par adresse, ni 10 ouverts à la fois.
	var k0 = newKeys()
	for i := range 25 {
		k := newKeys()
		if i == 0 {
			k = k0
		}
		if code, body := e.creerPour(t, k, in.session, remoteA, 20, 24); code != 201 {
			t.Fatal("salon", i, code, body)
		}
	}
	// 26e depuis la même adresse : plafond anti-abus du serveur (part équitable), 429 limit
	// générique jusqu'au quart d'heure ; depuis une autre adresse, accepté.
	if code, _ := e.creerAvec(t, newKeys(), in.session, remoteA, 4); code != 429 {
		t.Fatal("26e, même adresse :", code)
	}
	if code, body := e.creerAvec(t, newKeys(), in.session, remoteB, 4); code != 201 {
		t.Fatal("26e, autre adresse :", code, body)
	}
	// Un salon fermé : une place de l'adresse revient.
	if err := e.m.Detruire(k0.gestion, nil); err != nil {
		t.Fatal(err)
	}
	k1 := newKeys()
	if code, body := e.creerPour(t, k1, in.session, remoteA, 4, 168); code != 201 {
		t.Fatal("après une fermeture, 7 jours (Pro) :", code, body)
	}
	// Renouvellement d'un salon du compte Pro : aucun jeton ; un en-tête Authorization forgé
	// n'est pas lu.
	h := manage(k1)
	h["Authorization"] = "PrivateToken token=forge"
	expect(t, e.reglages(h, e.corpsRenouveler(t, 6, remoteB), remoteB), 200, "")
	// Durées de Pro au renouvellement aussi (décision du propriétaire du 6 décembre) : 3 et 7 jours.
	for _, d := range []int{72, 168} {
		expect(t, e.reglages(h, e.corpsRenouveler(t, d, remoteB), remoteB), 200, "")
	}
	// Session forgée : 401, jamais l'offre d'un autre compte.
	if code, body := e.creerAvec(t, newKeys(), enc.EncodeToString(rnd(32)), remoteA, 4); code != 401 || body != `{"error":"compte_requis"}` {
		t.Fatal("session forgée :", code, body)
	}
}

// D42-109 : Plus, aucune limite de salons (5 ouverts à la fois avant, D42-87) et 20 places
// (D42-102) ; un compte gratuit : 1 salon créé par jour (20 places aussi), même avec un en-tête de
// jeton forgé.
func TestSalonsPlusOuvertsHTTP(t *testing.T) {
	e, _ := newEnvSalonCompteOffre(t, false, 1)
	in := e.inscrire(t, remoteA, "lea")
	var p paiement.Pass
	p[0] = 1
	if code, body := lierPassHTTP(e.envCompte, in.session, p); code != 200 {
		t.Fatal("pass :", code, body)
	}
	et := jsonOf(t, e.do(req{method: "GET", path: "/api/account", hdr: sess(in.session)}))
	lim, _ := et["limites"].(map[string]any)
	if et["offre"] != 1.0 || lim["salons"] != 0.0 || lim["places"] != 20.0 {
		t.Fatal("état Plus :", et)
	}
	for i := range 6 {
		if code, body := e.creerAvec(t, newKeys(), in.session, remoteA, 10); code != 201 {
			t.Fatal("salon", i+1, code, body)
		}
	}

	// Compte sans pass (une autre connexion : remoteA a déjà ses salons vivants par adresse) :
	// 1 créé par jour, 20 places (D42-102 ; 21 : requête invalide, plafond technique).
	in2 := e.inscrire(t, remoteB, "zoe")
	if code, body := e.creerAvec(t, newKeys(), in2.session, remoteB, 21); code != 400 {
		t.Fatal("gratuit, 21 places :", code, body)
	}
	if code, body := e.creerAvec(t, newKeys(), in2.session, remoteB, 20); code != 201 {
		t.Fatal("gratuit, 1er (20 places) :", code, body)
	}
	k := newKeys()
	alt, shown := e.captchaFor(t, remoteB)
	hd := k.createHdr()
	hd["X-Shh-Session"] = in2.session
	hd["Authorization"] = "PrivateToken token=forge"
	w := e.do(req{method: "POST", path: "/api/rooms", hdr: hd, body: mustJSON(k.salonBody(4, alt, shown)), remote: remoteB})
	if !salonJour(e, w.Code, strings.TrimSpace(w.Body.String())) {
		t.Fatal("gratuit, 2e du jour, jeton forgé :", w.Code, w.Body.String())
	}
}

// Pass échu (accès offert d'un mois) : le compte redevient gratuit : 1 salon créé par jour,
// renouvellement sans jeton refusé (402 offre_requise), état sans offre.
func TestSalonsOffreEchueHTTP(t *testing.T) {
	e, ps := newEnvSalonCompteAvec(t, true)
	in := e.inscrire(t, remoteA, "lea")
	if code, _ := lierPassHTTP(e.envCompte, in.session, passOffert(t, ps)); code != 200 {
		t.Fatal("pass")
	}
	e.clk.Add(40 * 24 * time.Hour)
	s := e.reconnecter(t, in)
	et := jsonOf(t, e.do(req{method: "GET", path: "/api/account", hdr: sess(s)}))
	if et["offre"] != 0.0 {
		t.Fatal("état sans offre :", et)
	}
	k := newKeys()
	if code, body := e.creerAvec(t, k, s, remoteA, 4); code != 201 {
		t.Fatal(code, body)
	}
	if code, body := e.creerAvec(t, newKeys(), s, remoteA, 4); !salonJour(e, code, body) {
		t.Fatal("2e salon du jour sans offre :", code, body)
	}
	expect(t, e.reglages(manage(k), e.corpsRenouveler(t, 6, remoteB), remoteB), 402, `{"error":"offre_requise"}`)
}

// Durée d'un salon par offre (décision du propriétaire du 6 décembre, campagne d'essais) :
// Gratuit 1, 6, 12 ou 24 h ; Plus, en plus, 3 jours ; Pro, en plus, 3 et 7 jours (TestSalonsPayantsHTTP).
// Vérifiée selon l'offre du compte créateur à la création et au renouvellement (409 palier) ;
// toute autre durée : 400.
func TestDureesSalonParOffreHTTP(t *testing.T) {
	e, _ := newEnvSalonCompteOffre(t, false, 1)
	in := e.inscrire(t, remoteA, "lea")
	var p paiement.Pass
	p[0] = 1
	if code, body := lierPassHTTP(e.envCompte, in.session, p); code != 200 {
		t.Fatal("pass :", code, body)
	}
	const plus = `{"error":"palier","salons":0,"places":20,"heures":72}`
	if code, body := e.creerPour(t, newKeys(), in.session, remoteA, 4, 168); code != 409 || body != plus {
		t.Fatal("Plus, 7 jours :", code, body)
	}
	for _, d := range []int{48, 25, 0, 169} {
		if code, body := e.creerPour(t, newKeys(), in.session, remoteA, 4, d); code != 400 {
			t.Fatal("durée hors liste :", d, code, body)
		}
	}
	k := newKeys()
	if code, body := e.creerPour(t, k, in.session, remoteA, 4, 72); code != 201 {
		t.Fatal("Plus, 3 jours :", code, body)
	}
	expect(t, e.reglages(manage(k), e.corpsRenouveler(t, 168, remoteA), remoteA), 409, plus)
	expect(t, e.reglages(manage(k), e.corpsRenouveler(t, 72, remoteA), remoteA), 200, "")

	// Compte gratuit : 24 h au plus, à la création.
	in2 := e.inscrire(t, remoteB, "zoe")
	const gratuit = `{"error":"palier","salons":1,"places":20,"heures":24}`
	for _, d := range []int{72, 168} {
		if code, body := e.creerPour(t, newKeys(), in2.session, remoteB, 4, d); code != 409 || body != gratuit {
			t.Fatal("gratuit :", d, code, body)
		}
	}
	if code, body := e.creerPour(t, newKeys(), in2.session, remoteB, 4, 24); code != 201 {
		t.Fatal("gratuit, 24 h :", code, body)
	}
}
