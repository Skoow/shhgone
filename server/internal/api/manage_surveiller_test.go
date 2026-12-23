package api

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/limits"
)

// Revue finale : « Mes partages » a sa propre réserve de places (manageSlots), distincte de
// celle des surveillances des destinataires (watchSlots) : des pages « Mes partages » ne
// prennent plus les places de GET /api/shares/watch, et inversement.
func TestManageSurveillerReserveAPart(t *testing.T) {
	e := newEnv(t, false, nil)
	fw := newFakeWait()
	e.srv.wait = fw.wait
	k := newKeys()
	c := e.create(t, "", k, 1, 2)
	e.upload(t, c, 1)
	// Toutes les places des destinataires prises : « Mes partages » attend quand même.
	e.srv.watchSlots = limits.NewSlots(1, 1, 1)
	rel, err := e.srv.watchSlots.Acquire("a", "b")
	if err != nil {
		t.Fatal(err)
	}
	defer rel()
	res := make(chan *httptest.ResponseRecorder, 1)
	go func() {
		res <- e.do(req{method: "POST", path: "/api/manage/watch", body: corpsSuivi(k, 0, "ready")})
	}()
	select {
	case w := <-res:
		t.Fatalf("refusé faute de place des destinataires : %d %s", w.Code, w.Body)
	case <-time.After(100 * time.Millisecond):
	}
	if e.srv.manageSlots.Len() != 1 || e.srv.watchSlots.Len() != 1 {
		t.Fatal("place prise dans la mauvaise réserve :", e.srv.manageSlots.Len(), e.srv.watchSlots.Len())
	}
	fw.ch <- time.Now()
	if et := etatsDe(t, <-res); et[0].State != "ready" {
		t.Fatalf("%+v", et)
	}
	// Réserve « Mes partages » pleine : 503, même si celle des destinataires a de la place.
	rel()
	e.srv.manageSlots = limits.NewSlots(1, 1, 1)
	rel2, err := e.srv.manageSlots.Acquire("a", "b")
	if err != nil {
		t.Fatal(err)
	}
	defer rel2()
	if w := e.do(req{method: "POST", path: "/api/manage/watch", body: corpsSuivi(k, 0, "ready")}); w.Code != 503 {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
}

// Revue finale : une liste dont aucun partage n'existe plus (tous échus, supprimés, ou secrets
// inventés) reçoit tout de suite « absent » pour chacun, sans tenir de place ni attendre 25 s.
// Pas de 400 : le site, dont l'échéance locale n'est pas encore passée pour un partage effacé
// ailleurs, relancerait sinon la même liste toutes les 5 s en affichant une erreur ; avec
// « absent », il marque ses entrées et arrête de surveiller.
func TestManageSurveillerToutAbsent(t *testing.T) {
	e := newEnv(t, false, nil)
	fw := newFakeWait()
	e.srv.wait = fw.wait
	e.srv.manageSlots = limits.NewSlots(1, 1, 1)
	rel, err := e.srv.manageSlots.Acquire("a", "b")
	if err != nil {
		t.Fatal(err)
	}
	defer rel()
	suivis := make([]map[string]any, surveillerMax)
	for i := range suivis {
		suivis[i] = map[string]any{"gestion": enc.EncodeToString(rnd(32)), "opens_used": 0, "state": "absent"}
	}
	w := e.do(req{method: "POST", path: "/api/manage/watch", body: mustJSON(map[string]any{"suivis": suivis})})
	et := etatsDe(t, w)
	if len(et) != surveillerMax {
		t.Fatal(len(et))
	}
	for _, x := range et {
		if x != (suiviEtat{State: "absent"}) { // lien inconnu : aucune cause
			t.Fatalf("%+v", x)
		}
	}
	if fw.last() != 0 {
		t.Fatal("attente démarrée pour une liste sans partage :", fw.last())
	}
}

func corpsSuivi(k keys, opens int, state string) []byte {
	return mustJSON(map[string]any{"suivis": []map[string]any{{"gestion": enc.EncodeToString(k.gestion), "opens_used": opens, "state": state}}})
}

func etatsDe(t *testing.T, w *httptest.ResponseRecorder) []suiviEtat {
	t.Helper()
	var d struct {
		Etats []suiviEtat `json:"etats"`
	}
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &d) != nil {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	return d.Etats
}

// « Mes partages » en direct (28 novembre) : la surveillance attend tant que rien ne change, répond
// dès une ouverture (opens_used +1), tout de suite si l'état connu est déjà dépassé, « absent »
// après une suppression, l'état présent à la fin de l'attente ; corps vérifié.
func TestManageSurveiller(t *testing.T) {
	e := newEnv(t, false, nil)
	fw := newFakeWait()
	e.srv.wait = fw.wait
	k := newKeys()
	c := e.create(t, "", k, 1, 2)
	e.upload(t, c, 1)

	// Rien de changé : elle attend ; une ouverture la réveille.
	res := make(chan *httptest.ResponseRecorder, 1)
	go func() {
		res <- e.do(req{method: "POST", path: "/api/manage/watch", body: corpsSuivi(k, 0, "ready")})
	}()
	select {
	case w := <-res:
		t.Fatalf("répondu sans changement : %d %s", w.Code, w.Body)
	case <-time.After(100 * time.Millisecond):
	}
	e.unlock(t, c.ID, k)
	select {
	case w := <-res:
		if et := etatsDe(t, w); et[0].OpensUsed != 1 || et[0].MaxOpens != 2 || et[0].State != "ready" {
			t.Fatalf("%+v", et)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("ouverture non signalée")
	}

	// État connu dépassé : réponse immédiate.
	if et := etatsDe(t, e.do(req{method: "POST", path: "/api/manage/watch", body: corpsSuivi(k, 0, "ready")})); et[0].OpensUsed != 1 {
		t.Fatalf("%+v", et)
	}

	// Fin de l'attente sans changement : l'état présent, échéance comprise.
	avant := etatsDe(t, e.do(req{method: "POST", path: "/api/manage/watch", body: corpsSuivi(k, 0, "ready")}))[0].ExpiresIn
	go func() {
		res <- e.do(req{method: "POST", path: "/api/manage/watch", body: corpsSuivi(k, 1, "ready")})
	}()
	time.Sleep(100 * time.Millisecond)
	e.clk.Add(20 * time.Second)
	fw.ch <- time.Now()
	if et := etatsDe(t, <-res); et[0].OpensUsed != 1 || fw.last() != watchHold || et[0].ExpiresIn != avant-20 {
		t.Fatalf("%+v %v (échéance avant l'attente : %d)", et, fw.last(), avant)
	}

	// Suppression pendant l'attente : « absent ».
	go func() {
		res <- e.do(req{method: "POST", path: "/api/manage/watch", body: corpsSuivi(k, 1, "ready")})
	}()
	time.Sleep(100 * time.Millisecond)
	expect(t, e.do(req{method: "POST", path: "/api/manage/destroy", hdr: manage(k)}), 204, "")
	select {
	case w := <-res:
		if et := etatsDe(t, w); et[0].State != "absent" {
			t.Fatalf("%+v", et)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("suppression non signalée")
	}

	// Corps : liste vide, plus de 40, secret mal formé, champ inconnu → 400.
	trop := make([]map[string]any, 41)
	for i := range trop {
		trop[i] = map[string]any{"gestion": enc.EncodeToString(rnd(32)), "opens_used": 0, "state": "ready"}
	}
	for _, b := range [][]byte{
		mustJSON(map[string]any{"suivis": []any{}}),
		mustJSON(map[string]any{"suivis": trop}),
		[]byte(`{"suivis":[{"gestion":"court","opens_used":0,"state":"ready"}]}`),
		[]byte(`{"suivis":[],"x":1}`),
	} {
		w := e.do(req{method: "POST", path: "/api/manage/watch", body: b})
		if w.Code != 400 || !strings.Contains(w.Body.String(), "bad_request") {
			t.Fatalf("%d %s", w.Code, w.Body)
		}
	}
}
