package api

import (
	"crypto/rand"
	"encoding/json"
	"fmt"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/paiement"
	"github.com/skoow/shhdrop/server/internal/share"
)

// D42-85 (3 décembre 2026, amende D42-81), D42-97 (tranches de 10 Mio) : un partage payant paie
// ses octets envoyés, par tranches de 10 Mio (1 jeton = share.OctetsParJeton), jamais son palier. Le jeton de la création
// paie la première tranche ; POST /api/shares/pay en paie d'autres, avant les segments qu'elles
// couvrent. Tests « client malveillant » : requêtes forgées directement à l'API, sans le site ;
// toutes les limites sont tenues par le serveur.

// paliersMontee : paliers d'un brouillon, de 400 au plus grand palier payant ; un agrandissement
// ne passe qu'au palier voisin de ce qui est reçu (growLimit), comme le fait le vrai client.
var paliersMontee = []int{400, 800, 1600, 4000, 8000, 16385, 32769, 81921, 163841, 327681, 491521}

// morceauAu : PUT d'un morceau au segment n ; rend le code et le corps.
func (e envPaiement) morceauAu(c created, n int) (int, string) {
	w := e.do(req{method: "PUT", path: fmt.Sprintf("/api/shares/segments/%d?from=0", n), body: rnd(share.ChunkCT), hdr: auth(c.UploadToken)})
	return w.Code, w.Body.String()
}

// payer : POST /api/shares/pay avec ces jetons (corps brut) ; rend le code et le corps.
func (e envPaiement) payer(c created, corps any) (int, string) {
	w := e.do(req{method: "POST", path: "/api/shares/pay", body: mustJSON(corps), hdr: auth(c.UploadToken)})
	return w.Code, w.Body.String()
}

// grandir : POST /api/shares/grow (corps brut) ; rend le code et le corps.
func (e envPaiement) grandir(c created, corps any) (int, string) {
	w := e.do(req{method: "POST", path: "/api/shares/grow", body: mustJSON(corps), hdr: auth(c.UploadToken)})
	return w.Code, w.Body.String()
}

// monter : brouillon de 1 → `jusqua`, comme le vrai client : avant chaque palier, un morceau au
// dernier segment plein du palier actuel (payé d'abord avec les jetons de `stock` s'il le faut,
// au plus juste), puis l'agrandissement, qui ne coûte rien. Rend les jetons restants.
func (e envPaiement) monter(t *testing.T, c created, jusqua int, stock []string) []string {
	t.Helper()
	if code, body := e.grandir(c, map[string]int{"bucket": 400}); code != 204 {
		t.Fatal("400", code, body)
	}
	payes, bucket := 1, 400
	for _, next := range paliersMontee[1:] {
		if next > jusqua {
			break
		}
		n := (bucket-1)/64 - 1
		if k := share.JetonsPour(n+1) - payes; k > 0 {
			for k > 0 {
				m := min(k, share.JetonsParPaiement)
				if code, body := e.payer(c, map[string]any{"jetons": stock[:m]}); code != 200 {
					t.Fatal("payer", next, code, body)
				}
				stock, payes, k = stock[m:], payes+m, k-m
			}
		}
		if code, body := e.morceauAu(c, n); code != 204 {
			t.Fatal("morceau", bucket, code, body)
		}
		if code, body := e.grandir(c, map[string]int{"bucket": next}); code != 204 {
			t.Fatal("palier", next, code, body)
		}
		bucket = next
	}
	return stock
}

// TestJetonsParTranches : unité et bornes (D42-97 : 10 Mio, comptés au segment de 4 Mio près ;
// Plus 10 Gio = 1 024 tranches, Pro 20 Gio = 2 048) ; un partage de 2,03 Gio coûte 208 tranches
// (2,03 Go), pas les 5 Gio de son palier.
func TestJetonsParTranches(t *testing.T) {
	if share.OctetsParJeton != 10<<20 || share.Plus.MaxJetons() != 1024 || share.Pro.MaxJetons() != 2048 || share.JetonsParPaiement != 100 {
		t.Fatal("unité", share.OctetsParJeton, share.Plus.MaxJetons(), share.Pro.MaxJetons())
	}
	segs := func(octets int64) int { return int((octets + 4<<20 - 1) / (4 << 20)) }
	for octets, n := range map[int64]int{1: 1, 8 << 20: 1, 8<<20 + 1: 2, 10 << 20: 2, 2179695903: 208, 10 << 30: 1024, 20 << 30: 2048} {
		if got := share.JetonsPour(segs(octets)); got != n {
			t.Errorf("%d octets : %d jetons, attendu %d", octets, got, n)
		}
	}
	if share.JetonsPour(0) != 1 {
		t.Fatal("au moins 1 jeton")
	}
	if share.Plus.MaxBucket() != 163841 || share.Pro.MaxBucket() != 327681 {
		t.Fatal("tailles au plus : Plus 10 Gio, Pro 20 Gio")
	}
}

// jetonsEnLots : n jetons du pass, demandés par lots de paiement.MaxRequetes.
func (e envPaiement) jetonsEnLots(t *testing.T, pass, offre string, n int) []string {
	t.Helper()
	var out []string
	for len(out) < n {
		out = append(out, e.jetonsPour(t, pass, offre, min(paiement.MaxRequetes, n-len(out)))...)
	}
	return out
}

// TestMalveillantPayerPlus : envoyer au-delà de ce qui est payé (402 avec ce qui manque, rien
// écrit), jetons forgés, d'une autre offre, rejoués, en double, en trop ou en nombre hors bornes
// (400, ceux déjà dépensés rendus), paiement d'un partage gratuit, ancien champ « jetons » d'un
// agrandissement, payer au-delà de la plus grande taille Plus ; finalisation sans paiement.
func TestMalveillantPayerPlus(t *testing.T) {
	e := newEnvPaiement(t)
	e.svc.Blobs.CreuxPourTests = true // brouillons de 10 Gio : fichiers creux sur la machine de test
	pass := e.passPaye(t, 1, corpsCommande)
	j := e.jetonsEnLots(t, pass, "plus", 200)
	pro := e.passPaye(t, 2, `{"offre":"pro","jours":30,"moyen":"crypto","renonciation":true}`)
	jPro := e.jetonsPour(t, pro, "pro", 1)
	code, c := e.creerAvec(t, newKeys(), 1, map[string]string{"Authorization": "PrivateToken token=" + j[0]})
	if code != 201 {
		t.Fatal(code)
	}
	// Jusqu'au palier de 1 600 morceaux (segment 11, 48 Mio) : 5 jetons, dont celui de la
	// création ; agrandir est gratuit.
	stock := e.monter(t, c, 1600, j[1:])
	if used := len(j) - 1 - len(stock); used != 4 {
		t.Fatal("jetons payés pour monter à 1 600", used)
	}
	// 10 jetons : 100 Mio, segments 0 à 24.
	if code, body := e.payer(c, map[string]any{"jetons": stock[:5]}); code != 200 || body != `{"payes":10}` {
		t.Fatal(code, body)
	}
	stock = stock[5:]
	if code, body := e.morceauAu(c, 24); code != 204 {
		t.Fatal(code, body)
	}
	if code, body := e.grandir(c, map[string]int{"bucket": 4000}); code != 204 {
		t.Fatal(code, body)
	}
	// Ancien format (D42-81) : « jetons » dans un agrandissement : corps refusé, rien dépensé.
	if code, _ := e.grandir(c, map[string]any{"bucket": 4000, "jetons": stock[0:1]}); code != 400 {
		t.Fatal("champ jetons accepté sur grow", code)
	}
	// Au-delà : 402 avec le nombre de tranches qui manquent ; rien n'est écrit. Segment 55 :
	// 224 Mio, 23 tranches.
	if code, body := e.morceauAu(c, 25); code != 402 || body != `{"error":"jetons","manque":1}` {
		t.Fatal("segment non payé accepté", code, body)
	}
	if code, body := e.morceauAu(c, 55); code != 402 || body != `{"error":"jetons","manque":13}` {
		t.Fatal(code, body)
	}
	if w := e.do(req{method: "PUT", path: "/api/shares/segments/30", body: rnd(share.SegmentSize(4000, 30)), hdr: auth(c.UploadToken)}); w.Code != 402 {
		t.Fatal("segment entier non payé accepté", w.Code)
	}
	// Corps hors bornes : aucun, vide, 101 jetons ; base64 invalide ; jeton forgé ; jeton Pro.
	faux := make([]byte, 354)
	rand.Read(faux)
	for _, corps := range []any{map[string]any{}, map[string]any{"jetons": []string{}}, map[string]any{"jetons": stock[:share.JetonsParPaiement+1]},
		map[string]any{"jetons": []string{"!!!"}}, map[string]any{"jetons": []string{enc.EncodeToString(faux)}},
		map[string]any{"jetons": jPro}, map[string]any{"jetons": stock[0:1], "bucket": 4000}} {
		if code, _ := e.payer(c, corps); code != 400 {
			t.Fatal("paiement invalide accepté", corps, code)
		}
	}
	// Le jeton Pro refusé a été rendu : il sert encore à un partage Pro.
	if code, _ := e.creerAvec(t, newKeys(), 1, map[string]string{"Authorization": "PrivateToken token=" + jPro[0]}); code != 201 {
		t.Fatal("jeton Pro non rendu après le refus", code)
	}
	// Un jeton en double dans la requête : 400, et l'autre est rendu.
	if code, _ := e.payer(c, map[string]any{"jetons": []string{stock[0], stock[1], stock[0]}}); code != 400 {
		t.Fatal("jeton en double accepté", code)
	}
	if code, body := e.payer(c, map[string]any{"jetons": stock[0:2]}); code != 200 || body != `{"payes":12}` {
		t.Fatal("jetons non rendus après le refus", code, body)
	}
	// Rejoué (même partage ou un autre) : 400.
	if code, _ := e.payer(c, map[string]any{"jetons": stock[0:1]}); code != 400 {
		t.Fatal("jeton rejoué accepté", code)
	}
	stock = stock[2:]
	// 12 tranches : 120 Mio, jusqu'au segment 29 (120 Mio) ; le segment 30 non.
	for _, n := range []int{25, 29} {
		if code, body := e.morceauAu(c, n); code != 204 {
			t.Fatal("segment payé refusé", n, code, body)
		}
	}
	if code, _ := e.morceauAu(c, 30); code != 402 {
		t.Fatal("13e tranche non payée acceptée", code)
	}
	// Partage gratuit : aucun paiement accepté, aucun jeton dépensé.
	_, g := e.creerAvec(t, newKeys(), 1, nil)
	if code, _ := e.payer(g, map[string]any{"jetons": stock[0:1]}); code != 400 {
		t.Fatal("paiement d'un partage gratuit", code)
	}
	// Au-delà de la plus grande taille Plus (1 024 tranches) : refusé avant toute dépense.
	payes := 12
	paye := func(n int) (int, string) {
		if len(stock) < n+1 {
			stock = append(stock, e.jetonsEnLots(t, pass, "plus", share.JetonsParPaiement)...)
		}
		return e.payer(c, map[string]any{"jetons": stock[:n]})
	}
	for payes+share.JetonsParPaiement <= 1000 {
		if code, body := paye(share.JetonsParPaiement); code != 200 {
			t.Fatal(payes, code, body)
		}
		stock, payes = stock[share.JetonsParPaiement:], payes+share.JetonsParPaiement
	}
	if code, body := paye(1000 - payes); code != 200 || body != `{"payes":1000}` {
		t.Fatal(code, body)
	}
	stock = stock[1000-payes:]
	if code, _ := paye(25); code != 400 {
		t.Fatal("payé au-delà de 10 Go (1 025 tranches)", code)
	}
	if code, body := paye(24); code != 200 || body != `{"payes":1024}` {
		t.Fatal("jetons non rendus après le refus de la borne", code, body)
	}
	// Le jeton de trop n'a pas été dépensé : il paie encore la création d'un autre partage.
	if code, _ := e.creerAvec(t, newKeys(), 1, map[string]string{"Authorization": "PrivateToken token=" + stock[24]}); code != 201 {
		t.Fatal("jeton dépensé par un paiement refusé", code)
	}
}

// TestMalveillantFinSansPayer : un client qui n'a pas payé ne fait jamais écrire, ni finaliser,
// plus que ce qui est payé ; un partage payé finalise à son palier, payé à ses tranches (2,1 Gio
// → 216 tranches de 10 Mio, réservation au palier de 5 Gio sans jeton de plus).
func TestMalveillantFinSansPayer(t *testing.T) {
	e := newEnvPaiement(t)
	e.svc.Blobs.CreuxPourTests = true
	pro := e.passPaye(t, 2, `{"offre":"pro","jours":30,"moyen":"crypto","renonciation":true}`)
	const n0 = 230
	j := e.jetonsEnLots(t, pro, "pro", n0)
	_, c := e.creerAvec(t, newKeys(), 1, map[string]string{"Authorization": "PrivateToken token=" + j[0]})
	// 2,1 Gio de données : 538 segments (2 152 Mio), 216 tranches ; réservation au palier de 5 Gio.
	reste := e.monter(t, c, 81921, j[1:])
	if got := n0 - 1 - len(reste); got != share.JetonsPour(32769/64)-1 || got != 204 {
		t.Fatal("jetons payés pour monter à 5 Gio", got)
	}
	payes := n0 - len(reste)
	k := share.JetonsPour(538) - payes
	if k <= 0 || share.JetonsPour(538) != 216 {
		t.Fatal(k, share.JetonsPour(538))
	}
	if code, _ := e.morceauAu(c, 537); code != 402 {
		t.Fatal("fin des 2,1 Gio sans payer", code)
	}
	if code, body := e.payer(c, map[string]any{"jetons": reste[:k]}); code != 200 || body != fmt.Sprintf(`{"payes":%d}`, 216) {
		t.Fatal(code, body)
	}
	if code, body := e.morceauAu(c, 537); code != 204 {
		t.Fatal(code, body)
	}
	if code, _ := e.morceauAu(c, 550); code != 402 {
		t.Fatal("au-delà des 216 tranches", code)
	}
	// Finalisation au palier de 5 Gio : payée 216 tranches, jamais 5 Gio (512 tranches).
	w := e.do(req{method: "POST", path: "/api/shares/finalize", hdr: auth(c.UploadToken), body: mustJSON(c.k.finBody(1, 24, 81921))})
	if w.Code == 402 {
		t.Fatal("finalisation qui demande des jetons", w.Body.String())
	}
	// Brouillon Pro qui n'a payé que la création : rien au-delà de 10 Mio (segments 0 et 1),
	// ni écrit, ni réservé.
	_, c2 := e.creerAvec(t, newKeys(), 1, map[string]string{"Authorization": "PrivateToken token=" + reste[k]})
	if code, body := e.grandir(c2, map[string]int{"bucket": 400}); code != 204 {
		t.Fatal(code, body)
	}
	if code, body := e.morceauAu(c2, 1); code != 204 {
		t.Fatal(code, body)
	}
	if code, _ := e.morceauAu(c2, 2); code != 402 {
		t.Fatal(code)
	}
	if code, _ := e.grandir(c2, map[string]int{"bucket": 81921}); code != 400 {
		t.Fatal("réservé bien au-delà de ce qui est reçu", code)
	}
}

// TestMalveillantEmissionMensuelle : un pass Plus obtient 15 360 jetons de 10 Mio (150 Gio) par
// mois au plus, 1 536 par jour, 100 par demande (D42-97, D42-103) ; rejouer une demande déjà signée ou en changer la taille n'en
// donne pas un de plus ; la remise à neuf vient au jour du mois suivant ; l'état dit les jetons
// restants.
func TestMalveillantEmissionMensuelle(t *testing.T) {
	e := newEnvPaiement(t)
	pass := e.passPaye(t, 1, `{"offre":"plus","jours":365,"moyen":"crypto","renonciation":true}`) // un an : la remise à neuf se voit
	etat := func() (int, string) {
		w := e.do(req{method: "POST", path: "/api/payment/status", hdr: map[string]string{"X-Shh-Pass": pass}})
		var s struct {
			Jetons   int    `json:"jetons_restants"`
			Recharge string `json:"recharge"`
		}
		json.Unmarshal(w.Body.Bytes(), &s)
		return s.Jetons, s.Recharge
	}
	if g, r := etat(); g != 15360 || r == "" {
		t.Fatal("état initial", g, r)
	}
	total := 0
	emettre := func(n int) int {
		reqs := make([]string, n)
		for i := range reqs {
			reqs[i] = enc.EncodeToString(append([]byte{0, 2, 0}, make([]byte, 256)...))
		}
		return e.do(req{method: "POST", path: "/api/payment/tokens", hdr: map[string]string{"X-Shh-Pass": pass}, body: mustJSON(map[string]any{"requetes": reqs})}).Code
	}
	for jour := 0; jour < 10; jour++ {
		duJour := 0
		for {
			w := e.jetonsOuRien(t, pass, "plus", paiement.MaxRequetes)
			if w == 0 {
				for _, m := range []int{10, 1} { // le reste du jour, par lots plus petits
					for e.jetonsOuRien(t, pass, "plus", m) == m {
						duJour += m
					}
				}
				break
			}
			duJour += w
		}
		if duJour > paiement.EmisParJour(paiement.Plus) {
			t.Fatal("émis dans un jour", duJour)
		}
		total += duJour
		// Rejouer ou grossir une demande ne donne rien de plus.
		if c := emettre(paiement.MaxRequetes + 1); c != 400 {
			t.Fatal("demande de 101 jetons", c)
		}
		e.clk.Add(24 * time.Hour)
	}
	if total != 15360 {
		t.Fatal("jetons émis dans le mois", total)
	}
	if g, _ := etat(); g != 0 {
		t.Fatal("jetons restants après épuisement", g)
	}
	// Remise à neuf au même jour du mois suivant (achat le jour 0 ; on est au jour 10).
	e.clk.Add(21 * 24 * time.Hour)
	if g, _ := etat(); g != 15360 {
		t.Fatal("remise à neuf", g)
	}
}

// Décision du propriétaire du 6 décembre (campagne d'essais, n° 3) et OFFRES-4 : la limite du
// jour atteinte, l'état dit « jetons_jour_restants » 0 (la réserve du mois reste) et une demande
// reçoit 409 « limite_jour », distinct de « aucun_jeton », avant toute signature : même un lot
// que la validation refuserait (400) reçoit ce refus.
func TestLimiteDuJourDistincte(t *testing.T) {
	e := newEnvPaiement(t)
	pass := e.passPaye(t, 1, corpsCommande)
	hp := map[string]string{"X-Shh-Pass": pass}
	etat := func() (int, int) {
		w := e.do(req{method: "POST", path: "/api/payment/status", hdr: hp})
		var s struct {
			Mois int `json:"jetons_restants"`
			Jour int `json:"jetons_jour_restants"`
		}
		json.Unmarshal(w.Body.Bytes(), &s)
		return s.Mois, s.Jour
	}
	if m, j := etat(); m != 15360 || j != 1536 {
		t.Fatal("état initial", m, j)
	}
	faux := mustJSON(map[string]any{"requetes": []string{enc.EncodeToString(append([]byte{0, 2, 0}, make([]byte, 256)...))}})
	duJour := 0
	for _, m := range []int{paiement.MaxRequetes, 10, 1} {
		for e.jetonsOuRien(t, pass, "plus", m) == m {
			duJour += m
		}
	}
	if duJour != paiement.EmisParJour(paiement.Plus) {
		t.Fatal("émis dans le jour", duJour)
	}
	if m, j := etat(); m != 15360-1536 || j != 0 {
		t.Fatal("état à la limite du jour", m, j)
	}
	expect(t, e.do(req{method: "POST", path: "/api/payment/tokens", hdr: hp, body: faux}), 409, `{"error":"limite_jour"}`)
	// Pass inconnu : toujours « aucun_jeton ».
	expect(t, e.do(req{method: "POST", path: "/api/payment/tokens", hdr: map[string]string{"X-Shh-Pass": passB64(9)}, body: faux}), 409, `{"error":"aucun_jeton"}`)
	e.clk.Add(24 * time.Hour)
	if _, j := etat(); j != 1536 {
		t.Fatal("lendemain", j)
	}
}

// jetonsOuRien : n jetons du pass, ou 0 si le serveur refuse (409 aucun_jeton ou limite_jour).
func (e envPaiement) jetonsOuRien(t *testing.T, pass, offre string, n int) int {
	t.Helper()
	out, code := e.jetonsEssai(t, pass, offre, n)
	if code == 409 {
		return 0
	}
	if code != 200 {
		t.Fatal("émission", code)
	}
	return len(out)
}
