package api

import (
	"bytes"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"math"
	"net/http/httptest"
	"net/netip"
	"path/filepath"
	"strconv"
	"testing"

	"github.com/skoow/shhdrop/server/internal/annuaire"
	"github.com/skoow/shhdrop/server/internal/blob"
	"github.com/skoow/shhdrop/server/internal/boites"
	"github.com/skoow/shhdrop/server/internal/limits"
	"github.com/skoow/shhdrop/server/internal/segments"
)

func envMoments(t testing.TB) (envCompte, *annuaire.Service) {
	t.Helper()
	e, _ := envSignalements(t)
	places := placesDe(t, e)
	a, err := annuaire.NewService(annuaire.Config{DB: e.cdb, Cles: e.cles, Limites: e.srv.lim, Now: e.clk.Now, Emetteur: "shhgone.test",
		Signalements: true, Moments: true, Places: places})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { a.Close() })
	if err := a.OuvrirMoments(&blob.Store{Dir: filepath.Join(e.dir, "moments")}, 1<<40, func() bool { return false }); err != nil {
		t.Fatal(err)
	}
	e.servir(Reglages{Comptes: e.svc, Annuaire: a})
	return e, a
}

// placeMoments : de quoi publier, sans jeton à présenter.
func (e envCompte) placeMoments(t testing.TB, x gens) {
	t.Helper()
	db, err := boites.OuvrirBase(filepath.Join(e.dir, "messagerie.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	l := sha256.Sum256(append([]byte("shhgone/v1/places/moments"), x.ik()...))
	if _, err := db.Exec(`INSERT INTO places(h, l, jour, moments) SELECT randomblob(32), ?, 86400000000, 1`, l[:]); err != nil {
		t.Fatal(err)
	}
}

// geste de x : 0 lister, 1 supprimer, 2 contester, 3 publier.
func (x gens) geste(geste byte, m, texte []byte) string {
	h := sha256.Sum256(texte)
	o := append(append(append(append(jourBE("shhgone/v1/geste-moment", jourEnv), geste), x.ik()...), m...), h[:]...)
	return enc.EncodeToString(ed25519.Sign(x.priv, o))
}

func (x gens) corpsGeste(geste byte, m, texte []byte) map[string]any {
	c := map[string]any{"ik": enc.EncodeToString(x.ik()), "jour": jourEnv}
	if m == nil {
		m = make([]byte, 16)
	} else {
		c["m"] = enc.EncodeToString(m)
	}
	if texte != nil {
		c["texte"] = enc.EncodeToString(texte)
	}
	c["sig"] = x.geste(geste, m, texte)
	return c
}

// corpsMoment : une photo d'un morceau.
func (x gens) corpsMoment() (corps map[string]any, m, octets []byte) {
	m, octets = rnd(16), rnd(segments.SegmentSize(1, 0))
	h := sha256.Sum256(octets)
	o := append(append(append(jourBE("shhgone/v1/moment", jourEnv), x.ik()...), m...), 1)
	sig := ed25519.Sign(x.priv, append(binary.BigEndian.AppendUint32(o, 1), h[:]...))
	return map[string]any{"ik": enc.EncodeToString(x.ik()), "m": enc.EncodeToString(m), "sorte": 1, "morceaux": 1, "jour": jourEnv,
		"empreinte": enc.EncodeToString(h[:]), "sig": enc.EncodeToString(sig), "geste": x.geste(3, m, sig)}, m, octets
}

// Sans place, le serveur dit combien de jetons il faut ; avec eux, le même Moment passe.
func TestMomentJetons(t *testing.T) {
	e, a := envMoments(t)
	x := e.gens(t, remoteA, "bob")
	if _, err := e.cdb.Exec(`UPDATE annuaire SET cle_recherche=randomblob(32) WHERE ik=?`, x.ik()); err != nil {
		t.Fatal(err)
	}
	if err := a.PurgerMoments(); err != nil {
		t.Fatal(err)
	}
	cles := e.clesEspace(t)
	l := e.jetonsEspace(t, x.session, cles[len(cles)-1:])
	c, _, _ := x.corpsMoment()
	expect(t, e.poster("/api/moments", c), 409, `{"error":"espace","manque":1}`)
	c["jetons"] = []string{l[0][:471] + "AAAA"}
	expect(t, e.poster("/api/moments", c), 403, `{"error":"jeton"}`)
	c["jetons"] = make([]string, 42)
	expect(t, e.poster("/api/moments", c), 400, badRequest)
	c["jetons"] = l[:1]
	expect(t, e.poster("/api/moments", c), 200, "")
}

func corpsSignalementMoment(y gens, m []byte, motif byte, jeton string) map[string]any {
	o := append(append(append(jourBE("shhgone/v1/signalement-moment", jourEnv), y.ik()...), m...), motif)
	return map[string]any{"jeton": jeton, "m": enc.EncodeToString(m), "auteur": enc.EncodeToString(y.ik()), "jour": jourEnv, "motif": motif,
		"sig": enc.EncodeToString(ed25519.Sign(y.priv, o))}
}

func (e envCompte) segMoment(methode, jeton string, n int, corps []byte) *httptest.ResponseRecorder {
	return e.do(req{method: methode, path: "/api/moments/segments/" + strconv.Itoa(n), hdr: map[string]string{"Authorization": "Bearer " + jeton}, body: corps})
}

// publierMoment : un Moment visible de x, son numéro et ses octets.
func (e envCompte) publierMoment(t testing.TB, x gens) (m, octets []byte) {
	t.Helper()
	c, m, octets := x.corpsMoment()
	w := e.poster("/api/moments", c)
	d := jsonOf(t, w)
	if w.Code != 200 || len(d) != 1 {
		t.Fatal(w.Code, w.Body.String())
	}
	expect(t, e.segMoment("PUT", d["jeton"].(string), 0, octets), 204, "")
	return m, octets
}

func (e envCompte) lister(t testing.TB, x gens, fenetre string) []any {
	t.Helper()
	w := e.poster("/api/moments/list", map[string]any{"fenetre": fenetre, "ik": enc.EncodeToString(x.ik())})
	d := jsonOf(t, w)
	if w.Code != 200 || len(d) != 1 {
		t.Fatal(w.Code, w.Body.String())
	}
	return d["moments"].([]any)
}

// De la publication à l'effacement, sans session : publié, lu par fenêtre anonyme, signalé, masqué, contesté, supprimé.
func TestMomentDeBoutEnBout(t *testing.T) {
	e, _ := envMoments(t)
	x, y := e.gens(t, remoteA, "bob"), e.gens(t, remoteB, "lea")
	// Trouvable : sinon rien de public.
	c, _, _ := x.corpsMoment()
	expect(t, e.poster("/api/moments", c), 404, notFound)
	if _, err := e.cdb.Exec(`UPDATE annuaire SET cle_recherche=randomblob(32) WHERE ik=?`, x.ik()); err != nil {
		t.Fatal(err)
	}
	e.placeMoments(t, x)
	m, octets := e.publierMoment(t, x)
	f := e.fenetre(t, y.session)
	l := e.lister(t, x, f)
	if len(l) != 1 {
		t.Fatal(l)
	}
	v := l[0].(map[string]any)
	if len(v) != 8 || v["m"] != enc.EncodeToString(m) || v["sorte"] != 1.0 || v["fin"].(float64) < (jourEnv+2)*86400 {
		t.Fatal(v)
	}
	w := e.segMoment("GET", v["jeton"].(string), 0, nil)
	if w.Code != 200 || !bytes.Equal(w.Body.Bytes(), octets) || w.Header().Get("Content-Type") != "application/octet-stream" {
		t.Fatal(w.Code)
	}
	// Un droit de lecture n'écrit pas, et n'ouvre pas un fichier de la messagerie.
	expect(t, e.segMoment("PUT", v["jeton"].(string), 0, octets), 404, "")
	expect(t, e.segMoment("HEAD", v["jeton"].(string), 0, nil), 405, "")
	expect(t, e.segMoment("GET", "", 0, nil), 400, "")

	j := e.jetonsAnnuaire(t, y.session, "signalement", 1)[0]
	expect(t, e.poster("/api/moments/report", corpsSignalementMoment(y, m, 5, j)), 200, `{}`)
	expect(t, e.poster("/api/moments/report", corpsSignalementMoment(y, m, 5, j)), 403, `{"error":"jeton"}`)
	expect(t, e.segMoment("GET", v["jeton"].(string), 0, nil), 404, "")
	if l := e.lister(t, x, f); len(l) != 0 {
		t.Fatal(l)
	}
	sante := req{method: "GET", path: "/healthz", remote: "127.0.0.1:1"}
	expect(t, e.do(sante), 200, `{"ok":true,"refus_debit":0,"refus_capacite":0,"moderation":1}`)

	d := jsonOf(t, e.poster("/api/moments/mine", x.corpsGeste(0, nil, nil)))["moments"].([]any)
	if z := d[0].(map[string]any); len(d) != 1 || len(z) != 6 || z["vues"] != 1.0 || z["etat"] != "masque" || z["motif"] != 5.0 || z["contestation"] != "" {
		t.Fatal(d)
	}
	expect(t, e.poster("/api/moments/mine", y.corpsGeste(1, nil, nil)), 403, `{"error":"preuve"}`)
	texte := rnd(16384)
	expect(t, e.poster("/api/moments/contest", y.corpsGeste(2, m, texte)), 404, notFound)
	expect(t, e.poster("/api/moments/contest", x.corpsGeste(2, m, texte)), 200, `{}`)
	expect(t, e.poster("/api/moments/contest", x.corpsGeste(2, m, texte)), 409, `{"error":"deja_contestee"}`)
	expect(t, e.poster("/api/moments/delete", y.corpsGeste(1, m, nil)), 404, notFound)
	expect(t, e.poster("/api/moments/delete", x.corpsGeste(1, m, nil)), 200, `{}`)
	if d := jsonOf(t, e.poster("/api/moments/mine", x.corpsGeste(0, nil, nil)))["moments"].([]any); len(d) != 0 {
		t.Fatal(d)
	}
}

// Formes refusées ; place pleine : 409.
func TestMomentFormes(t *testing.T) {
	e, a := envMoments(t)
	x := e.gens(t, remoteA, "bob")
	if _, err := e.cdb.Exec(`UPDATE annuaire SET cle_recherche=randomblob(32)`); err != nil {
		t.Fatal(err)
	}
	for champ, v := range map[string]any{"ik": "AA", "m": "AA", "sorte": 3, "morceaux": -1, "jour": jourEnv - 3, "empreinte": enc.EncodeToString(rnd(32)),
		"sig": enc.EncodeToString(rnd(64)), "geste": enc.EncodeToString(rnd(64)), "legende": "x"} {
		c, _, _ := x.corpsMoment()
		c[champ] = v
		if w := e.poster("/api/moments", c); w.Code != 400 {
			t.Errorf("%s : %d %s", champ, w.Code, w.Body.String())
		}
	}
	if err := a.OuvrirMoments(&blob.Store{Dir: filepath.Join(e.dir, "moments")}, 10, func() bool { return false }); err != nil {
		t.Fatal(err)
	}
	c, _, _ := x.corpsMoment()
	expect(t, e.poster("/api/moments", c), 409, `{"error":"full"}`)
	expect(t, e.poster("/api/moments/list", map[string]any{"fenetre": enc.EncodeToString(rnd(16)), "ik": c["ik"]}), 403, `{"error":"fenetre"}`)
}

// Fermés (par défaut), même avec les signalements : la 404 des routes inconnues.
func TestMomentsFermes(t *testing.T) {
	e, _ := envSignalements(t)
	for _, p := range []string{"", "/list", "/mine", "/delete", "/report", "/contest"} {
		expect(t, e.poster("/api/moments"+p, map[string]any{}), 404, notFound)
	}
	expect(t, e.segMoment("GET", "x", 0, nil), 404, notFound)
}

func BenchmarkMomentAPI(b *testing.B) {
	e, _ := envMoments(b)
	x := e.gens(b, remoteA, "bob")
	if _, err := e.cdb.Exec(`UPDATE annuaire SET cle_recherche=randomblob(32)`); err != nil {
		b.Fatal(err)
	}
	e.placeMoments(b, x)
	e.publierMoment(b, x)
	for b.Loop() {
		if w := e.poster("/api/moments/mine", x.corpsGeste(0, nil, nil)); w.Code != 200 && w.Code != 429 {
			b.Fatal(w.Code)
		}
	}
}

// Place du jour de l'adresse épuisée : 409 full, rien de réservé ; un Moment refusé rend sa place.
func TestMomentPlaceDuJour(t *testing.T) {
	e, _ := envMoments(t)
	x := e.gens(t, remoteA, "bob")
	if _, err := e.cdb.Exec(`UPDATE annuaire SET cle_recherche=randomblob(32) WHERE ik=?`, x.ik()); err != nil {
		t.Fatal(err)
	}
	c, _, _ := x.corpsMoment()
	e.placeMoments(t, x)
	place := e.srv.lim.AllowPlaceFichiers(netip.MustParseAddr("198.51.100.7"))
	une := segments.TotalSize(1)
	if _, ok := place(limits.PlaceFichiersPer48Jour - une); !ok {
		t.Fatal("place déjà prise")
	}
	poster := func(c any) *httptest.ResponseRecorder {
		b, _ := json.Marshal(c)
		return e.do(req{method: "POST", path: "/api/moments", remote: "198.51.100.7:1", body: b, hdr: map[string]string{"Content-Type": "application/json"}})
	}
	sig := c["sig"]
	c["sig"] = enc.EncodeToString(rnd(64))
	if w := poster(c); w.Code == 200 || w.Code == 409 {
		t.Fatal("signature fausse :", w.Code)
	}
	c["sig"], c["morceaux"] = sig, math.MaxInt
	if w := poster(c); w.Code == 200 {
		t.Fatal("taille hors bornes acceptée")
	}
	c["morceaux"] = 1
	expect(t, poster(c), 200, "")
	c, _, _ = x.corpsMoment()
	expect(t, poster(c), 409, `{"error":"full"}`)
}
