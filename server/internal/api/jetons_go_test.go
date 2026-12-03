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

// D42-81 (3 décembre 2026) : les jetons des offres payantes se comptent en Go (1 jeton = 1 Gio
// de réservation, share.CoutGo du palier). Tests « client malveillant » : requêtes forgées
// directement à l'API, sans le site ; toutes les limites sont tenues par le serveur.

// paliersMontee : paliers d'un brouillon, de 400 au plus grand palier payant ; un agrandissement
// ne passe qu'au palier voisin de ce qui est reçu (growLimit), comme le fait le vrai client.
var paliersMontee = []int{400, 800, 1600, 4000, 8000, 16385, 32769, 81921, 163841, 327681, 491521}

// growJ : un morceau au dernier segment plein du palier actuel (fait avancer ce qui est reçu,
// sans envoyer tout le palier), puis POST /api/shares/grow vers next avec ces jetons.
func (e envPaiement) growJ(t *testing.T, c created, bucket, next int, jetons []string) (int, string) {
	t.Helper()
	n := (bucket-1)/64 - 1
	if w := e.do(req{method: "PUT", path: fmt.Sprintf("/api/shares/segments/%d?from=0", n), body: rnd(share.ChunkCT), hdr: auth(c.UploadToken)}); w.Code != 204 {
		t.Fatal("morceau", bucket, w.Code, w.Body.String())
	}
	corps := map[string]any{"bucket": next}
	if jetons != nil {
		corps["jetons"] = jetons
	}
	w := e.do(req{method: "POST", path: "/api/shares/grow", body: mustJSON(corps), hdr: auth(c.UploadToken)})
	return w.Code, w.Body.String()
}

// monter : brouillon de 1 → `jusqua` (palier de paliersMontee), payé au plus juste à chaque pas
// avec les jetons de `stock` ; rend les jetons restants.
func (e envPaiement) monter(t *testing.T, c created, jusqua int, stock []string) []string {
	t.Helper()
	bucket := 1
	if w := e.do(req{method: "POST", path: "/api/shares/grow", body: mustJSON(map[string]int{"bucket": 400}), hdr: auth(c.UploadToken)}); w.Code != 204 {
		t.Fatal("400", w.Code, w.Body.String())
	}
	bucket = 400
	for _, next := range paliersMontee[1:] {
		if next > jusqua {
			break
		}
		k := share.CoutGo(next) - share.CoutGo(bucket)
		if code, body := e.growJ(t, c, bucket, next, stock[:k]); code != 204 {
			t.Fatal("palier", next, code, body)
		}
		stock, bucket = stock[k:], next
	}
	return stock
}

// TestCoutGoDesPaliers : coût en Go de chaque palier (capacité arrondie au Gio supérieur).
func TestCoutGoDesPaliers(t *testing.T) {
	for b, n := range map[int]int{1: 1, 400: 1, 16385: 1, 32769: 2, 81921: 5, 163841: 10, 327681: 20, 491521: 30} {
		if share.CoutGo(b) != n {
			t.Errorf("palier %d : %d Go, attendu %d", b, share.CoutGo(b), n)
		}
	}
	if share.Plus.MaxBucket() != 163841 || share.Pro.MaxBucket() != 327681 {
		t.Fatal("tailles au plus : Plus 10 Gio, Pro 20 Gio")
	}
}

// TestMalveillantGrowPlus : partage Plus ; chaque agrandissement qui coûte des Go exige
// exactement leur nombre en jetons Plus valables, jamais dépensés ; sinon refus et rien de
// dépensé ; au-delà de 10 Go : refus sans rien dépenser ; segments hors de la réservation et
// finalisation à un palier plus grand que payé : refusés.
func TestMalveillantGrowPlus(t *testing.T) {
	e := newEnvPaiement(t)
	e.svc.Blobs.CreuxPourTests = true // brouillons de 10 Gio : fichiers creux sur la machine de test
	pass := e.passPaye(t, 1, corpsCommande)
	j := e.jetonsPour(t, pass, "plus", 10)
	pro := e.passPaye(t, 2, `{"offre":"pro","jours":30,"moyen":"crypto","renonciation":true}`)
	jPro := e.jetonsPour(t, pro, "pro", 1)
	pt := map[string]string{"Authorization": "PrivateToken token=" + j[0]}
	code, c := e.creerAvec(t, newKeys(), 1, pt)
	if code != 201 {
		t.Fatal(code)
	}
	// Jusqu'à 1 Gio : rien de plus à payer (le jeton de la création couvre 1 Go) ; un jeton
	// envoyé quand rien n'est dû : 402, rien dépensé.
	_ = e.monter(t, c, 8000, nil)
	if code, body := e.growJ(t, c, 8000, 16385, j[1:2]); code != 402 || body != `{"error":"jetons","manque":0}` {
		t.Fatal("jeton de trop accepté", code, body)
	}
	if code, body := e.growJ(t, c, 8000, 16385, nil); code != 204 {
		t.Fatal(code, body)
	}
	// 1 → 2 Gio : 1 jeton. Aucun, deux : 402 avec le nombre dû, rien de dépensé.
	for _, js := range [][]string{nil, {}, j[1:3]} {
		if code, body := e.growJ(t, c, 16385, 32769, js); code != 402 || body != `{"error":"jetons","manque":1}` {
			t.Fatal("nombre faux", len(js), code, body)
		}
	}
	// Jeton forgé (octets au hasard), base64 invalide, jeton Pro sur un partage Plus : 400.
	faux := make([]byte, 354)
	rand.Read(faux)
	for _, js := range [][]string{{enc.EncodeToString(faux)}, {"!!!"}, jPro} {
		if code, _ := e.growJ(t, c, 16385, 32769, js); code != 400 {
			t.Fatal("jeton refusé attendu", js[0][:8], code)
		}
	}
	// Le jeton Pro refusé a été rendu : il sert encore à un partage Pro.
	if code, _ := e.creerAvec(t, newKeys(), 1, map[string]string{"Authorization": "PrivateToken token=" + jPro[0]}); code != 201 {
		t.Fatal("jeton Pro non rendu après le refus", code)
	}
	if code, body := e.growJ(t, c, 16385, 32769, j[1:2]); code != 204 {
		t.Fatal(code, body)
	}
	// Double dépense : le même jeton dans un autre partage, ou deux fois dans la même requête.
	_, c2 := e.creerAvec(t, newKeys(), 1, map[string]string{"Authorization": "PrivateToken token=" + j[2]})
	_ = e.monter(t, c2, 16385, nil)
	if code, _ := e.growJ(t, c2, 16385, 32769, j[1:2]); code != 400 {
		t.Fatal("jeton dépensé deux fois", code)
	}
	// 2 → 5 Gio : 3 jetons ; un en double dans la requête : 400, et les deux autres sont rendus.
	if code, _ := e.growJ(t, c, 32769, 81921, []string{j[3], j[4], j[3]}); code != 400 {
		t.Fatal("jeton en double dans une requête", code)
	}
	if code, body := e.growJ(t, c, 32769, 81921, j[3:6]); code != 204 {
		t.Fatal("jetons non rendus après le refus", code, body)
	}
	// Segment au-delà de la réservation (payée) : refusé avant toute écriture.
	n := share.SegmentCount(81921)
	if w := e.do(req{method: "PUT", path: fmt.Sprintf("/api/shares/segments/%d?from=0", n), body: rnd(share.ChunkCT), hdr: auth(c.UploadToken)}); w.Code != 400 {
		t.Fatal("segment hors de la réservation", w.Code)
	}
	// Finalisation à un palier plus grand que réservé (payé) : refusée.
	if w := e.do(req{method: "POST", path: "/api/shares/finalize", hdr: auth(c.UploadToken), body: mustJSON(c.k.finBody(10, 72, 163841))}); w.Code == 200 {
		t.Fatal("finalisé au-delà de ce qui est payé")
	}
	// Sauter un palier (de 5 à 20 Gio) : refusé, rien dépensé.
	if code, _ := e.growJ(t, c, 81921, 327681, append(append([]string{}, j[6:10]...), j[6:10]...)[:5]); code != 400 {
		t.Fatal("palier sauté", code)
	}
	// 5 → 10 Gio : 5 jetons ; Plus n'a plus que 4 jetons : on en obtient d'autres.
	j2 := append(append([]string{}, j[6:10]...), e.jetonsPour(t, pass, "plus", 1)...)
	if code, body := e.growJ(t, c, 81921, 163841, j2); code != 204 {
		t.Fatal(code, body)
	}
	// Au-delà de 10 Go (Plus) : refusé avant toute dépense.
	j3 := e.jetonsPour(t, pass, "plus", 10)
	if code, _ := e.growJ(t, c, 163841, 327681, j3); code != 400 {
		t.Fatal("Plus au-delà de 10 Go", code)
	}
	_, c3 := e.creerAvec(t, newKeys(), 1, map[string]string{"Authorization": "PrivateToken token=" + j3[0]})
	if c3.UploadToken == "" {
		t.Fatal("jeton dépensé par un agrandissement refusé")
	}
}

// TestMalveillantGrowPro : Pro va jusqu'à 20 Go (20 jetons au total), jamais 30 ; un partage
// gratuit n'accepte aucun jeton et ne passe jamais 2 Gio ; un brouillon payant n'est jamais
// agrandi sans payer.
func TestMalveillantGrowPro(t *testing.T) {
	e := newEnvPaiement(t)
	e.svc.Blobs.CreuxPourTests = true // brouillons de 20 Gio : fichiers creux sur la machine de test
	pro := e.passPaye(t, 2, `{"offre":"pro","jours":30,"moyen":"crypto","renonciation":true}`)
	j := append(e.jetonsPour(t, pro, "pro", 10), e.jetonsPour(t, pro, "pro", 10)...)
	_, c := e.creerAvec(t, newKeys(), 1, map[string]string{"Authorization": "PrivateToken token=" + j[0]})
	reste := e.monter(t, c, 327681, j[1:])
	if len(reste) != 0 {
		t.Fatal("20 Go : 20 jetons attendus", len(reste))
	}
	more := e.jetonsPour(t, pro, "pro", 10)
	if code, _ := e.growJ(t, c, 327681, 491521, more); code != 400 {
		t.Fatal("Pro au-delà de 20 Go", code)
	}
	// Gratuit : aucun jeton accepté, rien au-delà de 2 Gio.
	_, g := e.creerAvec(t, newKeys(), 1, nil)
	_ = e.monter(t, g, 16385, nil)
	if code, body := e.growJ(t, g, 16385, 32769, more[:1]); code != 402 || body != `{"error":"jetons","manque":0}` {
		t.Fatal("jeton sur un partage gratuit", code, body)
	}
	if code, body := e.growJ(t, g, 16385, 32769, nil); code != 204 {
		t.Fatal("gratuit jusqu'à 2 Gio", code, body)
	}
	if code, _ := e.growJ(t, g, 32769, 81921, nil); code != 400 {
		t.Fatal("gratuit au-delà de 2 Gio", code)
	}
	if code, _ := e.growJ(t, g, 32769, 81921, more[:3]); code != 400 {
		t.Fatal("gratuit au-delà de 2 Gio avec des jetons", code)
	}
	// Brouillon Pro : sans jeton, aucun agrandissement qui coûte (le nombre dû est dit).
	_, c2 := e.creerAvec(t, newKeys(), 1, map[string]string{"Authorization": "PrivateToken token=" + more[0]})
	_ = e.monter(t, c2, 16385, nil)
	if code, body := e.growJ(t, c2, 16385, 32769, nil); code != 402 || body != `{"error":"jetons","manque":1}` {
		t.Fatal(code, body)
	}
}

// TestMalveillantEmissionMensuelle : un pass Plus obtient 100 jetons (Go) par mois au plus,
// 30 par jour ; rejouer une demande déjà signée ou en changer la taille n'en donne pas un de
// plus ; la remise à neuf vient au jour du mois suivant ; l'état dit les Go restants.
func TestMalveillantEmissionMensuelle(t *testing.T) {
	e := newEnvPaiement(t)
	pass := e.passPaye(t, 1, `{"offre":"plus","jours":365,"moyen":"crypto","renonciation":true}`) // un an : la remise à neuf se voit
	etat := func() (int, string) {
		w := e.do(req{method: "POST", path: "/api/payment/status", hdr: map[string]string{"X-Shh-Pass": pass}})
		var s struct {
			Go       int    `json:"go_restants"`
			Recharge string `json:"recharge"`
		}
		json.Unmarshal(w.Body.Bytes(), &s)
		return s.Go, s.Recharge
	}
	if g, r := etat(); g != 100 || r == "" {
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
	for jour := 0; jour < 5; jour++ {
		for {
			w := e.jetonsOuRien(t, pass, "plus", 10)
			if w == 0 {
				// Le reste du jour, pris un par un.
				for e.jetonsOuRien(t, pass, "plus", 1) == 1 {
					total++
				}
				break
			}
			total += w
		}
		// Rejouer ou grossir une demande ne donne rien de plus.
		if c := emettre(paiement.MaxRequetes + 1); c != 400 {
			t.Fatal("demande de 11 jetons", c)
		}
		e.clk.Add(24 * time.Hour)
	}
	if total != 100 {
		t.Fatal("jetons émis dans le mois", total)
	}
	if g, _ := etat(); g != 0 {
		t.Fatal("Go restants après épuisement", g)
	}
	// Remise à neuf au même jour du mois suivant (achat le jour 0 ; on est au jour 5).
	e.clk.Add(26 * 24 * time.Hour)
	if g, _ := etat(); g != 100 {
		t.Fatal("remise à neuf", g)
	}
}

// jetonsOuRien : n jetons du pass, ou 0 si le serveur refuse (409 aucun_jeton).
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
