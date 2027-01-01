package api

import (
	"bytes"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/annuaire"
	"github.com/skoow/shhdrop/server/internal/blob"
	"github.com/skoow/shhdrop/server/internal/token"
)

// envSignalements : annuaire aux signalements ouverts.
func envSignalements(t testing.TB) (envCompte, *annuaire.Service) {
	t.Helper()
	e := newEnvCompte(t)
	e.cles.Annuaire[0], e.cles.Signalements[0] = 1, 1
	a, err := annuaire.NewService(annuaire.Config{DB: e.cdb, Cles: e.cles, Limites: e.srv.lim, Now: e.clk.Now,
		Emetteur: "shhgone.test", Signalements: true})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { a.Close() })
	if err := a.OuvrirPhotos(&blob.Store{Dir: filepath.Join(e.dir, "signalements")}, 1<<40, func() bool { return false }); err != nil {
		t.Fatal(err)
	}
	e.servir(Reglages{Comptes: e.svc, Annuaire: a})
	return e, a
}

// gens : un compte publié, et sa clé d'identité.
type gens struct {
	session string
	priv    ed25519.PrivateKey
	sBoite  string
}

func (g gens) ik() []byte { return g.priv.Public().(ed25519.PublicKey) }

func (e envCompte) gens(t testing.TB, remote, pseudo string) gens {
	t.Helper()
	s := e.inscrire(t, remote, pseudo).session
	c, priv := corpsEntreePriv(pseudo, "introuvable")
	expect(t, e.do(req{method: "PUT", path: "/api/directory/entry", hdr: sess(s), body: mustJSON(c)}), 200, "")
	return gens{s, priv, c["s_boite"].(string)}
}

func jourBE(etiquette string, jour uint32) []byte {
	return binary.BigEndian.AppendUint32([]byte(etiquette), jour)
}

func corpsSignalement(x, y gens, motif byte, jeton string) map[string]any {
	parle := append(append(jourBE("shhgone/v1/parle", jourEnv), x.ik()...), y.ik()...)
	texte := rnd(16384)
	h := sha256.Sum256(texte)
	m := append(append(append(jourBE("shhgone/v1/signalement", jourEnv), x.ik()...), y.ik()...), motif)
	return map[string]any{"jeton": jeton, "vise": enc.EncodeToString(x.ik()), "auteur": enc.EncodeToString(y.ik()),
		"jour_parle": jourEnv, "parle": enc.EncodeToString(ed25519.Sign(x.priv, parle)), "jour": jourEnv, "motif": motif,
		"texte": enc.EncodeToString(texte), "sig": enc.EncodeToString(ed25519.Sign(y.priv, append(m, h[:]...)))}
}

func corpsLimite(x gens) map[string]any {
	return map[string]any{"ik": enc.EncodeToString(x.ik()), "jour": jourEnv,
		"sig": enc.EncodeToString(ed25519.Sign(x.priv, append(jourBE("shhgone/v1/limite", jourEnv), x.ik()...)))}
}

func corpsContestation(x gens) map[string]any {
	texte := rnd(16384)
	h := sha256.Sum256(texte)
	return map[string]any{"ik": enc.EncodeToString(x.ik()), "jour": jourEnv, "texte": enc.EncodeToString(texte),
		"sig": enc.EncodeToString(ed25519.Sign(x.priv, append(append(jourBE("shhgone/v1/contestation", jourEnv), x.ik()...), h[:]...)))}
}

func (e envCompte) poster(chemin string, corps map[string]any) *httptest.ResponseRecorder {
	return e.do(req{method: "POST", path: chemin, body: mustJSON(corps)})
}

// vieux : tous les comptes ont 40 jours.
func (e envCompte) vieux(t testing.TB) {
	t.Helper()
	if _, err := e.cdb.Exec(`UPDATE comptes SET cree_jour=cree_jour-40*86400`); err != nil {
		t.Fatal(err)
	}
}

// Signalé dix fois en deux jours, pour la deuxième fois : plus de recherche, de demande, d'identité ni d'invitation ; la personne lit son blocage et
// conteste, une fois ; personne d'autre ne le lit. Aucune route ne lit la session.
func TestSignalementEtBlocage(t *testing.T) {
	e, _ := envSignalements(t)
	x := e.gens(t, remoteA, "bob")
	var ys []gens
	for i := range 10 {
		ys = append(ys, e.gens(t, remoteN(i), []string{"ana", "zoe", "lea", "zed", "paul", "yan", "hugo", "eva", "theo", "kara"}[i]))
	}
	if _, err := e.cdb.Exec(`INSERT INTO blocages(n, id, rang, niveau, motif, debut_jour, fin, etat) SELECT 1, id, 1, 1, 1, ?1, ?1, 0 FROM annuaire WHERE ik=?2`,
		(jourEnv-3)*86400, x.ik()); err != nil {
		t.Fatal(err)
	}
	e.vieux(t)
	for i, y := range ys {
		j := e.jetonsAnnuaire(t, y.session, "signalement", 1)[0]
		c := corpsSignalement(x, y, 2, j)
		expect(t, e.poster("/api/reports", c), 200, `{}`)
		expect(t, e.poster("/api/reports", c), 403, `{"error":"jeton"}`)
		if i == 4 {
			if d := jsonOf(t, e.poster("/api/limited/read", corpsLimite(x))); d["niveau"] != 1.0 {
				t.Fatal(d)
			}
			if _, err := e.cdb.Exec(`UPDATE signalements SET jour=jour-86400`); err != nil {
				t.Fatal(err)
			}
		}
	}
	w := e.poster("/api/limited/read", corpsLimite(x))
	d := jsonOf(t, w)
	if w.Code != 200 || len(d) != 6 || d["niveau"] != 2.0 || d["motif"] != 2.0 || d["etat"] != "en_cours" || d["contestation"] != "" {
		t.Fatal(w.Code, w.Body.String())
	}
	fin := d["fin"].(float64)
	var cl struct{ Cles []struct{ SPKI string } }
	json.Unmarshal(e.do(req{method: "GET", path: "/api/directory/token-keys"}).Body.Bytes(), &cl)
	for i, sorte := range []string{"recherche", "demande", "identite"} {
		cle, _ := enc.DecodeString(cl.Cles[i].SPKI)
		kid := sha256.Sum256(cle)
		w := e.do(req{method: "POST", path: "/api/directory/tokens", hdr: sess(x.session), body: mustJSON(map[string]any{sorte: []string{enc.EncodeToString(append([]byte{0, 2, kid[31]}, make([]byte, 256)...))}})})
		if d := jsonOf(t, w); w.Code != 403 || d["error"] != "limited" || d["fin"] != fin {
			t.Fatal(sorte, w.Code, w.Body.String())
		}
	}
	e.jetonsAnnuaire(t, x.session, "signalement", 1)
	sb, _ := enc.DecodeString(x.sBoite)
	b := annuaire.Boite([32]byte(sb))
	for _, r := range []string{"/link", "/qr"} {
		corps := map[string]any{"s_boite": x.sBoite, "qr": enc.EncodeToString(rnd(32))}
		if r == "/link" {
			corps = map[string]any{"s_boite": x.sBoite, "lien": enc.EncodeToString(rnd(32)), "bloc": enc.EncodeToString(rnd(80))}
		}
		w := e.poster("/api/requests/"+enc.EncodeToString(b[:])+r, corps)
		if w.Code != 403 || jsonOf(t, w)["error"] != "limited" {
			t.Fatal(r, w.Code, w.Body.String())
		}
	}
	faux := corpsLimite(ys[0])
	faux["ik"] = enc.EncodeToString(x.ik())
	expect(t, e.poster("/api/limited/read", faux), 403, `{"error":"preuve"}`)
	c := corpsContestation(x)
	expect(t, e.poster("/api/limited/contest", c), 200, `{}`)
	expect(t, e.poster("/api/limited/contest", c), 409, `{"error":"deja_contestee"}`)
	expect(t, e.poster("/api/limited/contest", corpsContestation(ys[0])), 404, notFound)
	if d := jsonOf(t, e.poster("/api/limited/read", corpsLimite(x))); d["contestation"] != "attend" {
		t.Fatal(d)
	}
}

// Formes refusées, jeton gardé ; onzième signalement en 30 jours : 429.
func TestSignalementFormes(t *testing.T) {
	e, _ := envSignalements(t)
	x, y := e.gens(t, remoteA, "bob"), e.gens(t, remoteB, "lea")
	j := e.jetonsAnnuaire(t, y.session, "signalement", 1)[0]
	for champ, v := range map[string]any{"jeton": "!", "vise": "AA", "auteur": "AA", "parle": enc.EncodeToString(rnd(64)),
		"motif": 7, "texte": enc.EncodeToString(rnd(16383)), "sig": enc.EncodeToString(rnd(64)), "jour": jourEnv - 3, "pseudo": "yann"} {
		c := corpsSignalement(x, y, 1, j)
		c[champ] = v
		if w := e.poster("/api/reports", c); w.Code != 400 {
			t.Errorf("%s : %d %s", champ, w.Code, w.Body.String())
		}
	}
	e.vieux(t)
	for i := range 10 {
		if _, err := e.cdb.Exec(`INSERT INTO signalements(lien, id, jour, motif, auteur, texte) SELECT randomblob(32), randomblob(16), ?, 1, ?, zeroblob(16384)`,
			jourEnv*86400, []byte(fmt.Sprintf("%032d", i/10))); err != nil {
			t.Fatal(err)
		}
	}
	expect(t, e.poster("/api/reports", corpsSignalement(x, y, 1, j)), 200, `{}`)
	if _, err := e.cdb.Exec(`UPDATE signalements SET auteur=(SELECT auteur FROM signalements WHERE id=(SELECT id FROM annuaire WHERE ik=?))`, x.ik()); err != nil {
		t.Fatal(err)
	}
	expect(t, e.poster("/api/reports", corpsSignalement(e.gens(t, remoteN(9), "zed"), y, 1, e.jetonsAnnuaire(t, y.session, "signalement", 1)[0])), 429, `{"error":"signalements"}`)
}

// /healthz dit combien de personnes attendent le propriétaire (deploy/alerte.sh) ; fermés, il n'en parle pas.
func TestHealthzModeration(t *testing.T) {
	e, _ := envSignalements(t)
	x, y := e.gens(t, remoteA, "bob"), e.gens(t, remoteB, "lea")
	sante := req{method: "GET", path: "/healthz", remote: "127.0.0.1:1"}
	expect(t, e.do(sante), 200, `{"ok":true,"refus_debit":0,"refus_capacite":0,"moderation":0}`)
	expect(t, e.poster("/api/reports", corpsSignalement(x, y, 5, e.jetonsAnnuaire(t, y.session, "signalement", 1)[0])), 200, `{}`)
	expect(t, e.do(sante), 200, `{"ok":true,"refus_debit":0,"refus_capacite":0,"moderation":1}`)
}

// Le serveur ne voit rien de plus : après un signalement et une contestation, ni l'attestation, ni les signatures, ni les jetons
// ne sont dans le dossier de données ; les textes scellés y sont, tels que reçus (témoin), et aucune réponse ne les rend.
func TestSignalementRienDePlusGarde(t *testing.T) {
	e, _ := envSignalements(t)
	x, y := e.gens(t, remoteA, "bob"), e.gens(t, remoteB, "lea")
	j := e.jetonsAnnuaire(t, y.session, "signalement", 1)[0]
	s := corpsSignalement(x, y, 5, j)
	expect(t, e.poster("/api/reports", s), 200, `{}`)
	if _, err := e.cdb.Exec(`UPDATE blocages SET niveau=1, fin=?`, (jourEnv+3)*86400); err != nil {
		t.Fatal(err)
	}
	c := corpsContestation(x)
	expect(t, e.poster("/api/limited/contest", c), 200, `{}`)
	var fichiers []byte
	for _, f := range []string{"comptes.db", "comptes.db-wal"} {
		b, err := os.ReadFile(filepath.Join(e.dir, f))
		if err != nil {
			t.Fatal(err)
		}
		fichiers = append(fichiers, b...)
	}
	garde := func(v any) bool {
		b, err := enc.DecodeString(v.(string))
		if err != nil {
			t.Fatal(err)
		}
		return bytes.Contains(fichiers, b[:min(len(b), 64)])
	}
	if !garde(s["texte"]) || !garde(c["texte"]) {
		t.Fatal("témoin absent")
	}
	for nom, v := range map[string]any{"attestation": s["parle"], "signature": s["sig"], "jeton": s["jeton"], "signature de la contestation": c["sig"]} {
		if garde(v) {
			t.Error(nom, "gardé")
		}
	}
}

// Fermés (par défaut) : la 404 uniforme des routes inconnues.
func TestSignalementsFermes(t *testing.T) {
	e, _ := newEnvAnnuaire(t)
	for _, p := range []string{"/api/reports", "/api/limited/read", "/api/limited/contest"} {
		expect(t, e.poster(p, map[string]any{}), 404, notFound)
	}
}

// Une publication de canal se signale avec sa preuve, celle du moteur (canal-v1.json) ; mal formée : refusée.
func TestSignalerUnCanalParLaRoute(t *testing.T) {
	e, _ := envSignalements(t)
	brut, err := os.ReadFile(filepath.Join("..", "..", "..", "engine", "vectors", "canal-v1.json"))
	if err != nil {
		t.Fatal(err)
	}
	var v struct{ Preuve string }
	if err := json.Unmarshal(brut, &v); err != nil {
		t.Fatal(err)
	}
	preuve, err := hex.DecodeString(v.Preuve)
	if err != nil {
		t.Fatal(err)
	}
	y := e.gens(t, remoteB, "lea")
	corps := func(x ed25519.PublicKey, preuve []byte) map[string]any {
		c := corpsSignalement(gens{priv: append(make([]byte, 32), x...)}, y, 1, e.jetonsAnnuaire(t, y.session, "signalement", 1)[0])
		delete(c, "parle")
		delete(c, "jour_parle")
		c["canal"] = enc.EncodeToString(preuve)
		return c
	}
	cle := ed25519.PublicKey(preuve[32:64])
	// Canaux fermés : comme une preuve mal formée.
	expect(t, e.poster("/api/reports", corps(cle, preuve)), 400, `{"error":"bad_request"}`)
	can := &canauxTest{}
	if _, err := e.srv.annuaire.OuvrirCanaux(can); err != nil {
		t.Fatal(err)
	}
	expect(t, e.poster("/api/reports", corps(cle, preuve[1:])), 400, `{"error":"bad_request"}`)
	if can.n != 0 {
		t.Fatal("canal suspendu sans signalement")
	}
	// Bloc scellé vers une autre clé de serveur : accepté, auteur introuvable, sans le dire.
	expect(t, e.poster("/api/reports", corps(cle, preuve)), 200, `{}`)
	if can.n != 1 {
		t.Fatal("canal pas suspendu")
	}
}

type canauxTest struct{ n int }

func (c *canauxTest) SuspendreCanal(_, _ [32]byte, _ uint8, _ []byte) error { c.n++; return nil }
func (c *canauxTest) CanauxSuspendus() (int, error)                         { return c.n, nil }

// Photos : un jeton d'envoi seulement si elles sont annoncées ; il n'ouvre rien d'autre, et rien d'autre n'ouvre leur route.
func TestPhotosSignalement(t *testing.T) {
	e, a := envSignalements(t)
	x, y := e.gens(t, remoteA, "bob"), e.gens(t, remoteN(1), "ana")
	j := e.jetonsAnnuaire(t, y.session, "signalement", 2)
	c := corpsSignalement(x, y, 1, j[0])
	c["photos"] = 4
	expect(t, e.poster("/api/reports", c), 400, `{"error":"bad_request"}`)
	c["photos"] = 2
	w := e.poster("/api/reports", c)
	d := jsonOf(t, w)
	jeton, _ := d["envoi"].(string)
	if w.Code != 200 || len(d) != 1 || jeton == "" {
		t.Fatal(w.Code, w.Body.String())
	}
	envoyer := func(methode, chemin, jeton string, corps []byte) *httptest.ResponseRecorder {
		return e.do(req{method: methode, path: chemin, hdr: map[string]string{"Authorization": "Bearer " + jeton}, body: corps})
	}
	o := rnd(1_048_880)
	expect(t, envoyer("PUT", "/api/reports/photos/0", jeton, o), 204, "")
	expect(t, envoyer("PUT", "/api/reports/photos/1", jeton, o[1:]), 400, `{"error":"bad_request"}`)
	expect(t, envoyer("PUT", "/api/reports/photos/3", jeton, o), 400, `{"error":"bad_request"}`)
	expect(t, envoyer("GET", "/api/reports/photos/0", jeton, nil), 405, "")
	sujet, err := e.srv.sig.Subject(jeton, token.PhotoEnvoi)
	if err != nil {
		t.Fatal(err)
	}
	autre := e.srv.sig.Issue(token.FichierEnvoi, sujet, e.clk.Now().Add(time.Hour))
	expect(t, envoyer("PUT", "/api/reports/photos/1", autre, o), 404, `{"error":"not_found"}`)
	s, err := a.PhotoSignalee([16]byte([]byte(sujet)), 0)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if g, err := io.ReadAll(s); err != nil || !bytes.Equal(g, o) {
		t.Fatal("photo", err)
	}
	// Une deuxième fois : même réponse.
	c = corpsSignalement(x, y, 1, j[1])
	c["photos"] = 1
	d = jsonOf(t, e.poster("/api/reports", c))
	expect(t, envoyer("PUT", "/api/reports/photos/0", d["envoi"].(string), o), 204, "")
}
