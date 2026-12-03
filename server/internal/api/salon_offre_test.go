package api

import (
	"fmt"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/limits"
	"github.com/skoow/shhdrop/server/internal/paiement"
)

// D42-86 : salons des offres payantes. Un compte dont un pass Pro valable est rattaché (D42-61)
// crée ses salons à la limite du mois de son offre (200 en Pro), de date à date, sans les limites
// du jour (1 par compte, 5 par connexion) ni la limite de 5 salons vivants par adresse, jusqu'à 10
// salons ouverts à la fois ; renouvellement sans jeton. Sans session, ou pass échu : rien de tout
// cela.
func TestSalonsPayantsParMoisHTTP(t *testing.T) {
	e, ps := newEnvSalonCompteAvec(t, true)
	in := e.inscrire(t, remoteA, "lea")
	// Accès Pro offert d'un an : remise à neuf mensuelle (un accès d'un mois finit à sa remise).
	p, _, errP := ps.Offrir(paiement.JoursOffertAn, "")
	if errP != nil {
		t.Fatal(errP)
	}
	if code, body := lierPassHTTP(e.envCompte, in.session, p); code != 200 {
		t.Fatal("pass :", code, body)
	}
	et := jsonOf(t, e.do(req{method: "GET", path: "/api/account", hdr: sess(in.session), remote: remoteA}))
	lim, _ := et["limites"].(map[string]any)
	if et["offre"] != 2.0 || et["salons_mois"] != 200.0 || et["salons_mois_max"] != 200.0 ||
		lim["salons"] != 10.0 || lim["places"] != 10.0 || lim["heures"] != 24.0 {
		t.Fatal("état Pro :", et)
	}
	r, err := time.Parse("2006-01-02", fmt.Sprint(et["recharge"]))
	if err != nil {
		t.Fatal("recharge :", et["recharge"])
	}
	// 10 salons le même jour, même connexion, 10 places et 24 h dès le 1er jour (compte neuf) :
	// ni 1 par jour, ni 5 par connexion, ni 5 vivants par adresse.
	var k0 = newKeys()
	for i := range 10 {
		k := newKeys()
		if i == 0 {
			k = k0
		}
		if code, body := e.creerPour(t, k, in.session, remoteA, 10, 24); code != 201 {
			t.Fatal("salon", i, code, body)
		}
	}
	// 11e : 10 ouverts à la fois au plus (palier de l'offre), et la création est rendue au mois.
	const palier = `{"error":"palier","salons":10,"places":10,"heures":24}`
	if code, body := e.creerAvec(t, newKeys(), in.session, remoteA, 4); code != 409 || body != palier {
		t.Fatal("11e ouvert :", code, body)
	}
	if et := jsonOf(t, e.do(req{method: "GET", path: "/api/account", hdr: sess(in.session)})); et["salons_mois"] != 190.0 {
		t.Fatal("refus du palier non rendu :", et["salons_mois"])
	}
	// Renouvellement d'un salon du compte Pro : aucun jeton ; un en-tête Authorization forgé
	// n'est pas lu.
	h := manage(k0)
	h["Authorization"] = "PrivateToken token=forge"
	expect(t, e.reglages(h, e.corpsRenouveler(t, 6, remoteB), remoteB), 200, "")
	expect(t, e.reglages(manage(k0), e.corpsRenouveler(t, 12, remoteB), remoteB), 200, "")

	// Limite du mois : les 190 restantes prises, la suivante refusée jusqu'à la remise à neuf
	// (429 limit, Retry-After), depuis toute connexion, rien de créé.
	var hc [16]byte
	b, _ := enc.DecodeString(in.h)
	copy(hc[:], b)
	rec := r.Unix()
	for range 190 {
		if !e.srv.lim.AllowSalonMois(hc, 2, rec) {
			t.Fatal("limite du mois atteinte trop tôt")
		}
	}
	if err := e.m.Detruire(k0.gestion, nil); err != nil { // une place ouverte : seul le mois refuse
		t.Fatal(err)
	}
	var n0 int
	e.db.QueryRow(`SELECT count(*) FROM salons`).Scan(&n0)
	for _, rem := range []string{remoteA, remoteB} {
		code, body := e.creerAvec(t, newKeys(), in.session, rem, 4)
		if attendu := fmt.Sprintf(`{"error":"limit","retry_after_s":%d}`, rec-e.clk.Now().Unix()); code != 429 || body != attendu {
			t.Fatal("201e salon du mois :", rem, code, body)
		}
	}
	var n1 int
	e.db.QueryRow(`SELECT count(*) FROM salons`).Scan(&n1)
	if n1 != n0 {
		t.Fatal("salon créé malgré la limite du mois")
	}
	// Session forgée : 401, jamais l'offre d'un autre compte.
	if code, body := e.creerAvec(t, newKeys(), enc.EncodeToString(rnd(32)), remoteA, 4); code != 401 || body != `{"error":"compte_requis"}` {
		t.Fatal("session forgée :", code, body)
	}
	// Remise à neuf : de nouveau 200.
	e.clk.Add(time.Duration(rec-e.clk.Now().Unix()+60) * time.Second)
	s := e.reconnecter(t, in)
	et = jsonOf(t, e.do(req{method: "GET", path: "/api/account", hdr: sess(s)}))
	if et["offre"] != 2.0 || et["salons_mois"] != 200.0 {
		t.Fatal("après la remise à neuf :", et)
	}
	if code, body := e.creerAvec(t, newKeys(), s, remoteA, 4); code != 201 {
		t.Fatal("après la remise à neuf :", code, body)
	}
}

// Pass échu (accès offert d'un mois) : le compte redevient gratuit : 1 salon par jour, palier
// du compte, renouvellement sans jeton refusé (402 offre_requise), état sans offre.
func TestSalonsOffreEchueHTTP(t *testing.T) {
	e, ps := newEnvSalonCompteAvec(t, true)
	in := e.inscrire(t, remoteA, "lea")
	if code, _ := lierPassHTTP(e.envCompte, in.session, passOffert(t, ps)); code != 200 {
		t.Fatal("pass")
	}
	e.clk.Add(40 * 24 * time.Hour)
	s := e.reconnecter(t, in)
	et := jsonOf(t, e.do(req{method: "GET", path: "/api/account", hdr: sess(s)}))
	if et["offre"] != 0.0 || et["salons_mois"] != nil || et["recharge"] != nil || et["palier"] != "confirme" {
		t.Fatal("état sans offre :", et)
	}
	k := newKeys()
	if code, body := e.creerAvec(t, k, s, remoteA, 4); code != 201 {
		t.Fatal(code, body)
	}
	if code, _ := e.creerAvec(t, newKeys(), s, remoteA, 4); code != 429 {
		t.Fatal("2e salon du jour sans offre :", code)
	}
	expect(t, e.reglages(manage(k), e.corpsRenouveler(t, 6, remoteB), remoteB), 402, `{"error":"offre_requise"}`)
}

// Unités du compteur du mois (limits) : 60 Plus, 200 Pro, période fermée refusée.
func TestSalonsParMoisValeurs(t *testing.T) {
	if limits.SalonsParMois(1) != 60 || limits.SalonsParMois(2) != 200 || limits.SalonsParMois(0) != 0 || limits.SalonsParMois(3) != 0 {
		t.Fatal("limites du mois")
	}
}
