package api

import (
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/paiement"
)

// D42-86, D42-87 : salons des offres payantes. Un compte dont un pass Pro valable est rattaché
// (D42-61) a 10 salons ouverts à la fois et 20 places (D42-102), sans limite de nouveaux salons par jour
// ni par mois (D42-87 : compteurs retirés) ni la limite anti-robots par connexion ;
// renouvellement sans jeton. Sans session, ou pass échu : rien de tout cela.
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
	if et["offre"] != 2.0 || lim["salons"] != 10.0 || lim["places"] != 20.0 || lim["heures"] != 24.0 {
		t.Fatal("état Pro :", et)
	}
	for _, k := range []string{"salons_jour", "salons_mois", "salons_mois_max", "recharge"} {
		if _, ok := et[k]; ok {
			t.Fatal("compteur retiré encore rendu :", k)
		}
	}
	// 10 salons le même jour, même connexion, 20 places (D42-102) et 24 h dès le 1er jour (compte neuf) :
	// ni 5 par connexion, ni 5 vivants par adresse.
	var k0 = newKeys()
	for i := range 10 {
		k := newKeys()
		if i == 0 {
			k = k0
		}
		if code, body := e.creerPour(t, k, in.session, remoteA, 20, 24); code != 201 {
			t.Fatal("salon", i, code, body)
		}
	}
	// 11e : 10 ouverts à la fois au plus (palier de l'offre), depuis toute connexion.
	const palier = `{"error":"palier","salons":10,"places":20,"heures":24}`
	for _, r := range []string{remoteA, remoteB} {
		if code, body := e.creerAvec(t, newKeys(), in.session, r, 4); code != 409 || body != palier {
			t.Fatal("11e ouvert :", r, code, body)
		}
	}
	// Un salon fermé : une place revient, sans limite du jour ni du mois (11e création du jour).
	if err := e.m.Detruire(k0.gestion, nil); err != nil {
		t.Fatal(err)
	}
	k1 := newKeys()
	if code, body := e.creerAvec(t, k1, in.session, remoteA, 4); code != 201 {
		t.Fatal("après une fermeture :", code, body)
	}
	// Renouvellement d'un salon du compte Pro : aucun jeton ; un en-tête Authorization forgé
	// n'est pas lu.
	h := manage(k1)
	h["Authorization"] = "PrivateToken token=forge"
	expect(t, e.reglages(h, e.corpsRenouveler(t, 6, remoteB), remoteB), 200, "")
	// Session forgée : 401, jamais l'offre d'un autre compte.
	if code, body := e.creerAvec(t, newKeys(), enc.EncodeToString(rnd(32)), remoteA, 4); code != 401 || body != `{"error":"compte_requis"}` {
		t.Fatal("session forgée :", code, body)
	}
}

// D42-87 : Plus, 5 salons ouverts à la fois et 20 places (D42-102) ; le 6e est refusé (409 palier) même avec
// un en-tête de jeton forgé ; un compte gratuit garde 1 salon ouvert (20 places aussi).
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
	if et["offre"] != 1.0 || lim["salons"] != 5.0 || lim["places"] != 20.0 {
		t.Fatal("état Plus :", et)
	}
	for i := range 5 {
		if code, body := e.creerAvec(t, newKeys(), in.session, remoteA, 10); code != 201 {
			t.Fatal("salon", i+1, code, body)
		}
	}
	const palier = `{"error":"palier","salons":5,"places":20,"heures":24}`
	k := newKeys()
	alt, shown := e.captchaFor(t, remoteA)
	hd := k.createHdr()
	hd["X-Shh-Session"] = in.session
	hd["Authorization"] = "PrivateToken token=forge"
	w := e.do(req{method: "POST", path: "/api/rooms", hdr: hd, body: mustJSON(k.salonBody(4, alt, shown)), remote: remoteA})
	expect(t, w, 409, palier)

	// Compte sans pass (une autre connexion : remoteA a déjà ses salons vivants par adresse) :
	// 1 ouvert, 20 places (D42-102 ; 21 : requête invalide, plafond technique).
	in2 := e.inscrire(t, remoteB, "zoe")
	const gratuit = `{"error":"palier","salons":1,"places":20,"heures":24}`
	if code, body := e.creerAvec(t, newKeys(), in2.session, remoteB, 21); code != 400 {
		t.Fatal("gratuit, 21 places :", code, body)
	}
	if code, body := e.creerAvec(t, newKeys(), in2.session, remoteB, 20); code != 201 {
		t.Fatal("gratuit, 1er (20 places) :", code, body)
	}
	if code, body := e.creerAvec(t, newKeys(), in2.session, remoteB, 4); code != 409 || body != gratuit {
		t.Fatal("gratuit, 2e ouvert :", code, body)
	}
}

// Pass échu (accès offert d'un mois) : le compte redevient gratuit : 1 salon ouvert à la fois,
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
	if code, body := e.creerAvec(t, newKeys(), s, remoteA, 4); code != 409 || body != `{"error":"palier","salons":1,"places":20,"heures":24}` {
		t.Fatal("2e salon ouvert sans offre :", code, body)
	}
	expect(t, e.reglages(manage(k), e.corpsRenouveler(t, 6, remoteB), remoteB), 402, `{"error":"offre_requise"}`)
}
