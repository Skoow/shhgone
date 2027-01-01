package api

import (
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/binary"
	"encoding/json"
	"go/ast"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/cloudflare/circl/blindsign/blindrsa"
	"github.com/skoow/shhdrop/server/internal/annuaire"
	"github.com/skoow/shhdrop/server/internal/limits"
	"github.com/skoow/shhdrop/server/internal/maintenance"
	"github.com/skoow/shhdrop/server/internal/paris"
	"github.com/skoow/shhdrop/server/internal/privacypass"
)

// envAnnuaire : compte (SHH_COMPTES=1) et annuaire sur la même comptes.db.
func newEnvAnnuaire(t *testing.T) (envCompte, *annuaire.Service) {
	t.Helper()
	return newEnvAnnuaireFile(t, nil)
}

func newEnvAnnuaireFile(t *testing.T, file *privacypass.File) (envCompte, *annuaire.Service) {
	t.Helper()
	return newEnvCompte(t).avecAnnuaire(t, file)
}

func (e envCompte) avecAnnuaire(t testing.TB, file *privacypass.File) (envCompte, *annuaire.Service) {
	t.Helper()
	e.cles.Annuaire[0] = 1
	a, err := annuaire.NewService(annuaire.Config{DB: e.cdb, Cles: e.cles, Limites: e.srv.lim, Now: e.clk.Now,
		Emetteur: "shhgone.test", File: file})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { a.Close() })
	e.servir(Reglages{Comptes: e.svc, Annuaire: a})
	return e, a
}

// jourEnv : jour de l'horloge d'un environnement neuf (2026-11-04), jours depuis 1970 UTC.
const jourEnv = 20761

// corpsEntree : corps d'un PUT de l'entrée, avec une clé de demandes du jour de l'environnement.
func corpsEntree(pseudo, niveau string) (map[string]any, ed25519.PublicKey) {
	b, priv := corpsEntreePriv(pseudo, niveau)
	return b, priv.Public().(ed25519.PublicKey)
}

func corpsEntreePriv(pseudo, niveau string) (map[string]any, ed25519.PrivateKey) {
	pub, priv, _ := ed25519.GenerateKey(rand.Reader)
	cle := rnd(annuaire.TailleCleDemandes)
	sb := rnd(32)
	b := map[string]any{"pseudo": pseudo, "ik": enc.EncodeToString(pub), "cle_demandes": enc.EncodeToString(cle),
		"jour_cle": jourEnv, "cert_cle": certCle(priv, sb, jourEnv, cle), "s_boite": enc.EncodeToString(sb), "niveau": niveau}
	return b, priv
}

func certCle(priv ed25519.PrivateKey, sb []byte, jour uint32, cle []byte) string {
	b := annuaire.Boite([32]byte(sb))
	m := binary.BigEndian.AppendUint32(append([]byte(annuaire.EtiquetteCleDemandes), b[:]...), jour)
	return enc.EncodeToString(ed25519.Sign(priv, append(m, cle...)))
}

// Routes de l'annuaire (session) : PUT de l'entrée → entrée signée vérifiable par la clé de
// GET /api/directory/key ; KeyPackages ; effacement. Sans session : 401, rien n'est écrit.
func TestAnnuaireRoutes(t *testing.T) {
	e, a := newEnvAnnuaire(t)
	in := e.inscrire(t, remoteA, "lea")
	s := map[string]string{"X-Shh-Session": in.session}

	w := e.do(req{method: "GET", path: "/api/directory/key"})
	expect(t, w, 200, "")
	cle := a.Cle()
	if jsonOf(t, w)["cle"] != enc.EncodeToString(cle[:]) || len(jsonOf(t, w)) != 1 {
		t.Fatalf("clé : %s", w.Body.String())
	}

	for _, niveau := range []string{"trouvable", "introuvable"} {
		corps, ik := corpsEntree("lea", niveau)
		w = e.do(req{method: "PUT", path: "/api/directory/entry", hdr: s, body: mustJSON(corps)})
		expect(t, w, 200, "")
		d := jsonOf(t, w)
		o, err := enc.DecodeString(d["entree"].(string))
		if err != nil || len(d) != 2 || len(d["age"].(string)) != 91 || len(o) != 1+3+32+4+64 || string(o[1:4]) != "lea" || string(o[4:36]) != string(ik) {
			t.Fatalf("%s : %s", niveau, w.Body.String())
		}
		m := append([]byte(annuaire.EtiquetteAnnuaire), o[:40]...)
		if !ed25519.Verify(cle[:], m, o[40:]) || int64(binary.BigEndian.Uint32(o[36:40])) != e.clk.Now().Unix()/86400 {
			t.Fatalf("%s : entrée non vérifiable", niveau)
		}
	}

	corps, priv1 := corpsEntreePriv("lea", "trouvable")
	// Refus : sans session, autre pseudo, champ en trop, null, certificat faux, niveau inconnu.
	expect(t, e.do(req{method: "PUT", path: "/api/directory/entry", body: mustJSON(corps)}), 401, `{"error":"session"}`)
	autre, _ := corpsEntree("bob", "trouvable")
	expect(t, e.do(req{method: "PUT", path: "/api/directory/entry", hdr: s, body: mustJSON(autre)}), 409, `{"error":"pseudo"}`)
	for nom, modif := range map[string]func(map[string]any){
		"champ en trop": func(m map[string]any) { m["x"] = 1 },
		"null":          func(m map[string]any) { m["s_boite"] = nil },
		"certificat":    func(m map[string]any) { m["cert_cle"] = enc.EncodeToString(rnd(64)) },
		"niveau":        func(m map[string]any) { m["niveau"] = "public" },
		"niveau code":   func(m map[string]any) { m["niveau"] = "code" },
		"code en trop":  func(m map[string]any) { m["code"] = "1234" },
		"ik courte":     func(m map[string]any) { m["ik"] = enc.EncodeToString(rnd(31)) },
		"boite":         func(m map[string]any) { m["boite"] = enc.EncodeToString(rnd(16)) },
		"s_boite court": func(m map[string]any) { m["s_boite"] = enc.EncodeToString(rnd(16)) },
		"pseudo vide":   func(m map[string]any) { m["pseudo"] = "" },
	} {
		c, _ := corpsEntree("lea", "trouvable")
		modif(c)
		if w := e.do(req{method: "PUT", path: "/api/directory/entry", hdr: s, body: mustJSON(c)}); w.Code != 400 ||
			w.Body.String() != badRequest+"\n" && w.Body.String() != badRequest {
			t.Errorf("%s : %d %s", nom, w.Code, w.Body.String())
		}
	}
	// Clé de demandes trop vieille pour être publiée (certificat valide) : 400 cle_perimee.
	vieille, _ := corpsEntree("lea", "trouvable")
	_, priv, _ := ed25519.GenerateKey(rand.Reader)
	cleV, _ := enc.DecodeString(vieille["cle_demandes"].(string))
	sb, _ := enc.DecodeString(vieille["s_boite"].(string))
	vieille["ik"] = enc.EncodeToString(priv.Public().(ed25519.PublicKey))
	vieille["jour_cle"] = jourEnv - 9
	vieille["cert_cle"] = certCle(priv, sb, jourEnv-9, cleV)
	expect(t, e.do(req{method: "PUT", path: "/api/directory/entry", hdr: s, body: mustJSON(vieille)}), 400, `{"error":"cle_perimee"}`)
	// Jour de la clé absent, négatif ou hors de 32 bits : 400.
	for _, j := range []any{nil, -1, int64(1 << 32), "20761", 1.5} {
		c, _ := corpsEntree("lea", "trouvable")
		if j == nil {
			delete(c, "jour_cle")
		} else {
			c["jour_cle"] = j
		}
		if w := e.do(req{method: "PUT", path: "/api/directory/entry", hdr: s, body: mustJSON(c)}); w.Code != 400 {
			t.Errorf("jour_cle %v : %d", j, w.Code)
		}
	}
	// Boîte d'un autre compte (même s_boite) : 409, jamais 500.
	in2 := e.inscrire(t, remoteB, "bob")
	c2, priv2 := corpsEntreePriv("bob", "trouvable")
	sb1, _ := enc.DecodeString(corps["s_boite"].(string))
	cle2, _ := enc.DecodeString(c2["cle_demandes"].(string))
	c2["s_boite"], c2["cert_cle"] = corps["s_boite"], certCle(priv2, sb1, jourEnv, cle2)
	expect(t, e.do(req{method: "PUT", path: "/api/directory/entry", hdr: s, body: mustJSON(corps)}), 200, "")
	expect(t, e.do(req{method: "PUT", path: "/api/directory/entry", hdr: map[string]string{"X-Shh-Session": in2.session},
		body: mustJSON(c2)}), 409, `{"error":"boite_prise"}`)
	// Clé d'identité d'un autre compte : recopiée, 400 ; par qui la tient, 409.
	copie, _ := corpsEntree("bob", "trouvable")
	for _, k := range []string{"ik", "cle_demandes", "cert_cle"} {
		copie[k] = corps[k]
	}
	expect(t, e.do(req{method: "PUT", path: "/api/directory/entry", hdr: map[string]string{"X-Shh-Session": in2.session},
		body: mustJSON(copie)}), 400, `{"error":"bad_request"}`)
	sb3, _ := enc.DecodeString(copie["s_boite"].(string))
	cle1, _ := enc.DecodeString(corps["cle_demandes"].(string))
	copie["cert_cle"] = certCle(priv1, sb3, jourEnv, cle1)
	expect(t, e.do(req{method: "PUT", path: "/api/directory/entry", hdr: map[string]string{"X-Shh-Session": in2.session},
		body: mustJSON(copie)}), 409, `{"error":"cle_prise"}`)

	// KeyPackages : 1 à 20, un de dernier recours.
	kps := []string{enc.EncodeToString(rnd(2780)), enc.EncodeToString(rnd(2780))}
	expect(t, e.do(req{method: "POST", path: "/api/directory/keypackages", hdr: s,
		body: mustJSON(map[string]any{"kps": kps, "dernier_recours": 1})}), 200, `{}`)
	expect(t, e.do(req{method: "POST", path: "/api/directory/keypackages", hdr: s,
		body: mustJSON(map[string]any{"kps": kps, "dernier_recours": 2})}), 400, badRequest)
	expect(t, e.do(req{method: "POST", path: "/api/directory/keypackages",
		body: mustJSON(map[string]any{"kps": kps, "dernier_recours": 0})}), 401, `{"error":"session"}`)
	expect(t, e.do(req{method: "POST", path: "/api/directory/keypackages", hdr: map[string]string{"X-Shh-Session": in2.session},
		body: mustJSON(map[string]any{"kps": kps, "dernier_recours": 0})}), 404, notFound)
	var n int
	e.cdb.QueryRow(`SELECT count(*) FROM kp`).Scan(&n)
	if n != 2 {
		t.Fatalf("%d KeyPackages", n)
	}

	// Effacement : l'entrée et les KeyPackages partent.
	expect(t, e.do(req{method: "DELETE", path: "/api/directory/entry"}), 401, `{"error":"session"}`)
	expect(t, e.do(req{method: "DELETE", path: "/api/directory/entry", hdr: s}), 200, `{}`)
	e.cdb.QueryRow(`SELECT (SELECT count(*) FROM kp) + (SELECT count(*) FROM annuaire)`).Scan(&n)
	if n != 0 {
		t.Fatalf("%d lignes restées", n)
	}
}

// Sans annuaire (SHH_COMPTES=0) : la 404 uniforme des routes inconnues.
func TestAnnuaireAbsent(t *testing.T) {
	e := newEnvCompte(t)
	for _, r := range []req{{method: "GET", path: "/api/directory/key"}, {method: "PUT", path: "/api/directory/entry", body: []byte(`{}`)}} {
		expect(t, e.do(r), 404, notFound)
	}
}

// jetonsAnnuaire : n jetons de la sorte (« recherche » ou « demande ») du compte de session.
func (e envCompte) jetonsAnnuaire(t testing.TB, session, sorte string, n int) []string {
	t.Helper()
	w := e.do(req{method: "GET", path: "/api/directory/token-keys"})
	var cl struct {
		V        int
		Emetteur string
		Cles     []struct{ Jour, Sorte, SPKI, Sig string }
	}
	sortes := 3
	if sorte == "signalement" {
		sortes = 4
	}
	if json.Unmarshal(w.Body.Bytes(), &cl); w.Code != 200 || cl.V != 1 || cl.Emetteur != "shhgone.test" ||
		len(cl.Cles) < sortes*(annuaire.JoursAvance+1) || cl.Cles[0].Sorte != "recherche" || cl.Cles[1].Sorte != "demande" || cl.Cles[2].Sorte != "identite" ||
		cl.Cles[0].Jour != e.clk.Now().In(paris.Lieu).Format("2006-01-02") {
		t.Fatal(w.Code, w.Body.String())
	}
	spki, _ := enc.DecodeString(cl.Cles[map[string]int{"recherche": 0, "demande": 1, "identite": 2, "signalement": 3}[sorte]].SPKI)
	pk, err := x509.ParsePKCS1PublicKey(spki[72:])
	if err != nil {
		t.Fatal(err)
	}
	c, _ := blindrsa.NewClient(blindrsa.SHA384PSSDeterministic, pk)
	kid := sha256.Sum256(spki)
	dd := sha256.Sum256(privacypass.Defi("shhgone.test"))
	reqs, msgs, etats := make([]string, n), make([][]byte, n), make([]blindrsa.State, n)
	for i := range n {
		msgs[i] = append(append(append([]byte{0, 2}, rnd(32)...), dd[:]...), kid[:]...)
		bl, st, err := c.Blind(rand.Reader, msgs[i])
		if err != nil {
			t.Fatal(err)
		}
		reqs[i], etats[i] = enc.EncodeToString(append([]byte{0, 2, kid[31]}, bl...)), st
	}
	w = e.do(req{method: "POST", path: "/api/directory/tokens", hdr: map[string]string{"X-Shh-Session": session},
		body: mustJSON(map[string]any{sorte: reqs})})
	var rep map[string][]string
	if json.Unmarshal(w.Body.Bytes(), &rep); w.Code != 200 || len(rep[sorte]) != n || len(rep) != sortes {
		t.Fatal(w.Code, w.Body.String())
	}
	out := make([]string, n)
	for i, r := range rep[sorte] {
		sig, _ := enc.DecodeString(r)
		f, err := c.Finalize(etats[i], sig)
		if err != nil {
			t.Fatal(err)
		}
		out[i] = enc.EncodeToString(append(msgs[i], f...))
	}
	return out
}

// fenetre : une fenêtre de recherche ouverte avec un jeton du compte de session.
func (e envCompte) fenetre(t *testing.T, session string) string {
	t.Helper()
	w := e.do(req{method: "POST", path: "/api/directory/window", body: mustJSON(map[string]any{"jeton": e.jetonsAnnuaire(t, session, "recherche", 1)[0]})})
	d := jsonOf(t, w)
	if f, err := enc.DecodeString(d["fenetre"].(string)); w.Code != 200 || len(d) != 1 || err != nil || len(f) != 16 {
		t.Fatal(w.Code, w.Body.String())
	}
	return d["fenetre"].(string)
}

// publier : entrée du compte de session au niveau donné et deux KeyPackages ; rend sa boîte.
func (e envCompte) publier(t *testing.T, session, pseudo, niveau string) string {
	t.Helper()
	boite, _ := e.publierBoite(t, session, pseudo, niveau)
	return boite
}

// publierBoite : publier, avec le secret de la boîte.
func (e envCompte) publierBoite(t *testing.T, session, pseudo, niveau string) (boite, sBoite string) {
	t.Helper()
	s := map[string]string{"X-Shh-Session": session}
	c, _ := corpsEntree(pseudo, niveau)
	expect(t, e.do(req{method: "PUT", path: "/api/directory/entry", hdr: s, body: mustJSON(c)}), 200, "")
	expect(t, e.do(req{method: "POST", path: "/api/directory/keypackages", hdr: s,
		body: mustJSON(map[string]any{"kps": []string{enc.EncodeToString(rnd(2780)), enc.EncodeToString(rnd(2780))}, "dernier_recours": 1})}), 200, `{}`)
	return boiteDe(c), c["s_boite"].(string)
}

// boiteDe : la boîte (base64url) du corps d'entrée c, dérivée de son s_boite.
func boiteDe(c map[string]any) string {
	sb, _ := enc.DecodeString(c["s_boite"].(string))
	b := annuaire.Boite([32]byte(sb))
	return enc.EncodeToString(b[:])
}

// Émission : session exigée ; 100 jetons de recherche, 150 de demande et 1 d'identité par jour, puis 429.
func TestJetonsAnnuaireRoutes(t *testing.T) {
	e, _ := newEnvAnnuaire(t)
	in := e.inscrire(t, remoteA, "lea")
	expect(t, e.do(req{method: "POST", path: "/api/directory/tokens", body: []byte(`{"recherche":[]}`)}), 401, `{"error":"session"}`)
	s := map[string]string{"X-Shh-Session": in.session}
	expect(t, e.do(req{method: "POST", path: "/api/directory/tokens", hdr: s, body: []byte(`{}`)}), 400, badRequest)
	expect(t, e.do(req{method: "POST", path: "/api/directory/tokens", hdr: s, body: []byte(`{"recherche":["!"]}`)}), 400, badRequest)
	e.jetonsAnnuaire(t, in.session, "recherche", 100)
	e.jetonsAnnuaire(t, in.session, "demande", 150)
	e.jetonsAnnuaire(t, in.session, "identite", 1)
	var cl struct{ Cles []struct{ SPKI string } }
	json.Unmarshal(e.do(req{method: "GET", path: "/api/directory/token-keys"}).Body.Bytes(), &cl)
	for i, sorte := range []string{"recherche", "demande", "identite"} {
		spki, _ := enc.DecodeString(cl.Cles[i].SPKI)
		kid := sha256.Sum256(spki)
		w := e.do(req{method: "POST", path: "/api/directory/tokens", hdr: s, body: mustJSON(map[string]any{sorte: []string{
			enc.EncodeToString(append([]byte{0, 2, kid[31]}, make([]byte, 256)...))}})})
		if w.Code != 429 || jsonOf(t, w)["error"] != "limit" {
			t.Fatal(sorte, w.Code, w.Body.String())
		}
	}
}

// Absent, introuvable, boîte inconnue : même code,
// même corps ; jeton de la boîte dépensé (rejoué : 403).
func TestRechercheAbsentEtIntrouvableIdentiques(t *testing.T) {
	e, _ := newEnvAnnuaire(t)
	e.publier(t, e.inscrire(t, remoteA, "bob").session, "bob", "introuvable")
	moi := e.inscrire(t, remoteB, "zed").session
	f := e.fenetre(t, moi)
	jd := e.jetonsAnnuaire(t, moi, "demande", 1)
	for _, b := range []map[string]any{{"pseudo": "zoe"}, {"pseudo": "bob"}} {
		b["fenetre"] = f
		expect(t, e.do(req{method: "POST", path: "/api/directory/search", body: mustJSON(b)}), 200, `{"trouve":false}`)
	}
	r := req{method: "POST", path: "/api/requests/" + enc.EncodeToString(rnd(16)) + "/key", body: mustJSON(map[string]any{"jeton": jd[0], "pseudo": "bob"})}
	expect(t, e.do(r), 200, `{"trouve":false}`)
	expect(t, e.do(r), 403, `{"error":"jeton"}`)
}

// Fiche d'un compte trouvable, sans KeyPackage ; le code d'avant (D42-184) est refusé.
func TestRechercheTrouvable(t *testing.T) {
	e, _ := newEnvAnnuaire(t)
	boite := e.publier(t, e.inscrire(t, remoteA, "lea").session, "lea", "trouvable")
	f := e.fenetre(t, e.inscrire(t, remoteB, "zed").session)
	expect(t, e.do(req{method: "POST", path: "/api/directory/search", body: mustJSON(map[string]any{"pseudo": "lea", "code": "0042", "fenetre": f})}), 400, badRequest)
	w := e.do(req{method: "POST", path: "/api/directory/search", body: mustJSON(map[string]any{"pseudo": "lea", "fenetre": f})})
	d := jsonOf(t, w)
	if w.Code != 200 || d["trouve"] != true || d["boite"] != boite || len(d) != 6 || d["jour_cle"] != float64(jourEnv) {
		t.Fatal(w.Code, w.Body.String())
	}
	for k, n := range map[string]int{"ik": 32, "cle_demandes": annuaire.TailleCleDemandes, "cert_cle": 64} {
		if b, err := enc.DecodeString(d[k].(string)); err != nil || len(b) != n {
			t.Errorf("%s : %d octets", k, len(b))
		}
	}
}

// Clé par boîte : le QR affiché à l'instant ou le nom, un seul des deux ; boîte inconnue ou QR
// remplacé : comme absent ; jeton de demande exigé ; corps ou boîte mal formés : 400, jeton gardé.
func TestCleParBoite(t *testing.T) {
	e, _ := newEnvAnnuaire(t)
	bob := e.inscrire(t, remoteA, "bob").session
	boite, sb := e.publierBoite(t, bob, "bob", "introuvable")
	moi := e.inscrire(t, remoteB, "zed").session
	jd := e.jetonsAnnuaire(t, moi, "demande", 4)
	jr := e.jetonsAnnuaire(t, moi, "recherche", 1)
	post := func(chemin string, corps map[string]any) *httptest.ResponseRecorder {
		return e.do(req{method: "POST", path: "/api/requests/" + chemin, body: mustJSON(corps)})
	}
	qr, vieux := enc.EncodeToString(rnd(32)), enc.EncodeToString(rnd(32))
	poser := func(q string) map[string]any { return map[string]any{"s_boite": sb, "qr": q, "garde": false} }
	expect(t, post(boite+"/qr", poser(vieux)), 200, `{}`)
	expect(t, post(boite+"/qr", poser(qr)), 200, `{}`)
	expect(t, post(boite+"/qr", poser("AA")), 400, badRequest)
	expect(t, post(enc.EncodeToString(rnd(16))+"/qr", poser(qr)), 403, `{"error":"preuve"}`)
	cle := func(b, q, j string) *httptest.ResponseRecorder {
		return post(b+"/key", map[string]any{"jeton": j, "qr": q})
	}
	expect(t, cle(boite, qr, jr[0]), 403, `{"error":"jeton"}`)
	expect(t, cle("x", qr, jd[0]), 400, badRequest)
	expect(t, cle(enc.EncodeToString(rnd(17)), qr, jd[0]), 400, badRequest)
	expect(t, cle(boite, "AA", jd[0]), 400, badRequest)
	expect(t, post(boite+"/key", map[string]any{"jeton": jd[0]}), 400, badRequest)
	expect(t, post(boite+"/key", map[string]any{"jeton": jd[0], "qr": qr, "pseudo": "bob"}), 400, badRequest)
	w := cle(boite, qr, jd[0])
	if d := jsonOf(t, w); w.Code != 200 || d["trouve"] != true || d["boite"] != boite || len(d) != 7 || d["kp"] == nil {
		t.Fatal(w.Code, w.Body.String())
	}
	expect(t, cle(enc.EncodeToString(rnd(16)), qr, jd[1]), 200, `{"trouve":false}`)
	expect(t, cle(boite, vieux, jd[2]), 200, `{"trouve":false}`)
	expect(t, post(boite+"/key", map[string]any{"jeton": jd[3], "pseudo": "bob"}), 200, `{"trouve":false}`)
}

// Lien d'invitation : posé avec s_boite, il ouvre une fois ; jamais avec une autre invitation.
func TestCleParLien(t *testing.T) {
	e, _ := newEnvAnnuaire(t)
	boite, sb := e.publierBoite(t, e.inscrire(t, remoteA, "bob").session, "bob", "introuvable")
	jd := e.jetonsAnnuaire(t, e.inscrire(t, remoteB, "zed").session, "demande", 4)
	post := func(chemin string, corps map[string]any) *httptest.ResponseRecorder {
		return e.do(req{method: "POST", path: "/api/requests/" + chemin, body: mustJSON(corps)})
	}
	ouvrir := func(j, lien string) *httptest.ResponseRecorder {
		return e.do(req{method: "POST", path: "/api/links", body: mustJSON(map[string]any{"jeton": j, "lien": lien})})
	}
	lien, bloc := enc.EncodeToString(rnd(32)), enc.EncodeToString(rnd(80))
	poser := func(l, b any) map[string]any { return map[string]any{"s_boite": sb, "lien": l, "bloc": b} }
	expect(t, ouvrir(jd[0], lien), 200, `{"trouve":false}`)
	expect(t, post(boite+"/link", poser(lien, bloc)), 200, `{}`)
	for _, c := range []map[string]any{
		poser("AA", bloc), poser(lien, "AA"), poser(lien, ""), poser(lien, enc.EncodeToString(rnd(79))),
		poser(lien, enc.EncodeToString(rnd(81))), {"s_boite": sb, "lien": lien},
	} {
		expect(t, post(boite+"/link", c), 400, badRequest)
	}
	expect(t, post(enc.EncodeToString(rnd(16))+"/link", poser(lien, bloc)), 403, `{"error":"preuve"}`)
	// Mal formé : jeton gardé. Un lien n'est ni un QR ni une invitation de l'autre route.
	expect(t, ouvrir(jd[1], "AA"), 400, badRequest)
	expect(t, post(boite+"/key", map[string]any{"jeton": jd[1], "lien": lien}), 400, badRequest)
	expect(t, post(boite+"/key", map[string]any{"jeton": jd[1], "qr": lien}), 200, `{"trouve":false}`)
	w := ouvrir(jd[2], lien)
	if d := jsonOf(t, w); w.Code != 200 || d["trouve"] != true || d["boite"] != boite || d["bloc"] != bloc || len(d) != 8 || d["kp"] == nil {
		t.Fatal(w.Code, w.Body.String())
	}
	expect(t, ouvrir(jd[2], lien), 403, `{"error":"jeton"}`)
	expect(t, post(boite+"/links", map[string]any{"s_boite": sb}), 200, `{"fin":0}`)
	autre := enc.EncodeToString(rnd(32))
	expect(t, post(boite+"/link", poser(autre, bloc)), 200, `{}`)
	w = post(boite+"/links", map[string]any{"s_boite": sb})
	if d := jsonOf(t, w); w.Code != 200 || len(d) != 1 || d["fin"].(float64) <= 0 {
		t.Fatal(w.Code, w.Body.String())
	}
	expect(t, post(boite+"/links", map[string]any{"s_boite": enc.EncodeToString(rnd(32)), "couper": true}), 403, `{"error":"preuve"}`)
	expect(t, post(boite+"/links", map[string]any{"s_boite": "AA"}), 400, badRequest)
	expect(t, post(boite+"/links", map[string]any{"s_boite": sb, "couper": true}), 200, `{"fin":0}`)
	expect(t, post(boite+"/links", map[string]any{"s_boite": sb}), 200, `{"fin":0}`)
	expect(t, ouvrir(jd[3], lien), 200, `{"trouve":false}`)
}

// Les routes sans session ne lisent jamais X-Shh-Session : même réponse avec ou sans, et
// sessionAnnuaire n'est appelée que par les routes écrites par le compte.
func TestRechercheSansSession(t *testing.T) {
	e, _ := newEnvAnnuaire(t)
	e.publier(t, e.inscrire(t, remoteA, "lea").session, "lea", "trouvable")
	moi := e.inscrire(t, remoteB, "zed").session
	jr := e.jetonsAnnuaire(t, moi, "recherche", 2)
	jd := e.jetonsAnnuaire(t, moi, "demande", 2)
	for i, avec := range []bool{false, true} {
		h := map[string]string{}
		if avec {
			h["X-Shh-Session"] = moi
		}
		w := e.do(req{method: "POST", path: "/api/directory/window", hdr: h, body: mustJSON(map[string]any{"jeton": jr[i]})})
		f, _ := jsonOf(t, w)["fenetre"].(string)
		if w.Code != 200 || f == "" {
			t.Fatalf("fenêtre (session %v) : %d %s", avec, w.Code, w.Body.String())
		}
		for _, r := range []req{
			{method: "POST", path: "/api/directory/search", hdr: h, body: mustJSON(map[string]any{"pseudo": "zoe", "fenetre": f})},
			{method: "POST", path: "/api/directory/suggest", hdr: h, body: mustJSON(map[string]any{"debut": "lea", "fenetre": f})},
			{method: "POST", path: "/api/requests/" + enc.EncodeToString(rnd(16)) + "/key", hdr: h, body: mustJSON(map[string]any{"jeton": jd[i], "pseudo": "lea"})},
		} {
			w := e.do(r)
			if w.Code != 200 || (w.Body.String() != `{"trouve":false}` && w.Body.String() != `{"pseudos":["lea"]}`) {
				t.Errorf("%s (session %v) : %d %s", r.path, avec, w.Code, w.Body.String())
			}
		}
	}
	permis := map[string]bool{"ecrire": true, "effacer": true, "keyPackages": true, "jetons": true, "espace": true, "passes": true}
	for _, sf := range serverSources(t) {
		if filepath.Base(sf.path) != "handlers_annuaire.go" {
			continue
		}
		ast.Inspect(sf.f, func(n ast.Node) bool {
			if c, ok := n.(*ast.CallExpr); ok {
				if id, ok := c.Fun.(*ast.Ident); ok && id.Name == "sessionAnnuaire" && !permis[enclosing(sf.f, c.Pos())] {
					t.Errorf("%s : session lue dans %s", sf.fset.Position(c.Pos()), enclosing(sf.f, c.Pos()))
				}
			}
			return true
		})
	}
}

// Suggestions par HTTP : 3 caractères canoniques au moins, trouvables seuls, dans une fenêtre ;
// fenêtre mal formée : 400 ; inconnue ou échue (2 min) : 403 fenetre.
func TestSuggestionsRoute(t *testing.T) {
	e, _ := newEnvAnnuaire(t)
	e.publier(t, e.inscrire(t, remoteA, "lea").session, "lea", "trouvable")
	e.publier(t, e.inscrire(t, remoteA, "leane").session, "leane", "introuvable")
	f := e.fenetre(t, e.inscrire(t, remoteB, "zed").session)
	sug := func(d, f string) *httptest.ResponseRecorder {
		return e.do(req{method: "POST", path: "/api/directory/suggest", body: mustJSON(map[string]any{"debut": d, "fenetre": f})})
	}
	expect(t, sug("le", f), 400, badRequest)
	expect(t, sug("lea", f), 200, `{"pseudos":["lea"]}`)
	expect(t, sug("zzz", f), 200, `{"pseudos":[]}`)
	expect(t, sug("lea", "x"), 400, badRequest)
	expect(t, sug("lea", enc.EncodeToString(rnd(16))), 403, `{"error":"fenetre"}`)
	e.clk.Add(annuaire.FenetreRecherche)
	expect(t, sug("lea", f), 403, `{"error":"fenetre"}`)
}

// Limite par connexion des routes sans session, commune à toutes : RecherchesPer48 par heure en IPv4, puis 429 (même un
// jeton faux compte) ; les recherches et suggestions d'une fenêtre ne comptent pas.
func TestRechercheLimiteConnexion(t *testing.T) {
	e, _ := newEnvAnnuaire(t)
	f := e.fenetre(t, e.inscrire(t, remoteB, "zed").session)
	for range annuaire.SuggestionsParFenetre {
		expect(t, e.do(req{method: "POST", path: "/api/directory/suggest", remote: "203.0.113.9:1", body: mustJSON(map[string]any{"debut": "zzz", "fenetre": f})}),
			200, `{"pseudos":[]}`)
	}
	r := req{method: "POST", path: "/api/directory/window", remote: "203.0.113.9:1", body: []byte(`{"jeton":""}`)}
	for i := range limits.RecherchesPer48 {
		if i%5000 == 4999 {
			e.clk.Add(time.Minute) // sous limits.RequestsPerMin
		}
		expect(t, e.do(r), 403, `{"error":"jeton"}`)
	}
	if w := e.do(r); w.Code != 429 || jsonOf(t, w)["error"] != "limit" {
		t.Fatal(w.Code, w.Body.String())
	}
	boite := "/api/requests/" + enc.EncodeToString(rnd(16))
	for _, p := range []string{boite + "/key", boite + "/qr", boite + "/link", boite + "/links", boite, boite + "/read", boite + "/ack"} {
		if w := e.do(req{method: "POST", path: p, remote: r.remote, body: []byte(`{}`)}); w.Code != 429 {
			t.Fatal(p, w.Code, w.Body.String())
		}
	}
	r.remote = "203.0.114.9:1"
	expect(t, e.do(r), 403, `{"error":"jeton"}`)
}

// Export du compte : bloc annuaire (niveau, pseudo en clair au niveau « trouvable » seulement,
// ik, boîte, nombre de KeyPackages, nombre de demandes en attente) ; absent sans entrée.
func TestExportAnnuaire(t *testing.T) {
	e, _ := newEnvAnnuaire(t)
	in := e.inscrire(t, remoteA, "lea")
	s := map[string]string{"X-Shh-Session": in.session}
	if x := jsonOf(t, e.do(req{method: "GET", path: "/api/account/export", hdr: s})); x["annuaire"] != nil {
		t.Fatal(x)
	}
	boite := e.publier(t, in.session, "lea", "trouvable")
	x := jsonOf(t, e.do(req{method: "GET", path: "/api/account/export", hdr: s}))
	a, _ := x["annuaire"].(map[string]any)
	if a["niveau"] != "trouvable" || a["pseudo"] != "lea" || a["boite"] != boite || a["keypackages"] != 2.0 ||
		a["demandes"] != 0.0 || len(a) != 6 {
		t.Fatal(x)
	}
	b := e.publier(t, in.session, "lea", "introuvable")
	j := e.jetonsAnnuaire(t, e.inscrire(t, remoteB, "zed").session, "demande", 1)
	expect(t, e.do(req{method: "POST", path: "/api/requests/" + b, body: rnd(16384),
		hdr: map[string]string{"Content-Type": "application/octet-stream", "Authorization": "PrivateToken token=" + j[0]}}), 200, `{}`)
	a = jsonOf(t, e.do(req{method: "GET", path: "/api/account/export", hdr: s}))["annuaire"].(map[string]any)
	if a["niveau"] != "introuvable" || a["pseudo"] != nil || a["demandes"] != 1.0 || len(a) != 5 {
		t.Fatal(a)
	}
}

// Compte déjà dans la file des signatures (privacypass.ErrOccupe) : 503 « busy ».
func TestJetonsAnnuaireOccupe(t *testing.T) {
	file := privacypass.NouvelleFile()
	e, a := newEnvAnnuaireFile(t, file)
	session := e.inscrire(t, remoteA, "lea").session
	cl, err := a.Cles(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	r := append([]byte{0, 2, sha256.Sum256(cl[0].SPKI)[31]}, make([]byte, 256)...)
	var h []byte
	if err := e.cdb.QueryRow(`SELECT h FROM comptes`).Scan(&h); err != nil {
		t.Fatal(err)
	}
	rendre, err := file.Prendre(t.Context(), [16]byte(h))
	if err != nil {
		t.Fatal(err)
	}
	defer rendre()
	w := e.do(req{method: "POST", path: "/api/directory/tokens", hdr: map[string]string{"X-Shh-Session": session},
		body: mustJSON(map[string]any{"recherche": []string{enc.EncodeToString(r)}})})
	if w.Header().Get("Retry-After") != "5" {
		t.Fatal(w.Header())
	}
	expect(t, w, 503, `{"error":"busy","retry_after_s":5}`)
}

// Boîte de demandes par HTTP : dépôt sans session (« Authorization: PrivateToken », jeton de
// demande, 16 384 octets pile, sinon 400 sans dépenser le jeton) ; boîte inconnue : même réponse,
// jeton dépensé ; relevé et effacement par s_boite, sans session (autre s_boite : 403).
func TestDemandesRoutes(t *testing.T) {
	e, _ := newEnvAnnuaire(t)
	in := e.inscrire(t, remoteA, "lea")
	c, _ := corpsEntree("lea", "introuvable")
	expect(t, e.do(req{method: "PUT", path: "/api/directory/entry", hdr: map[string]string{"X-Shh-Session": in.session},
		body: mustJSON(c)}), 200, "")
	boite, sb := boiteDe(c), c["s_boite"].(string)
	moi := e.inscrire(t, remoteB, "zed").session
	jd := e.jetonsAnnuaire(t, moi, "demande", 3)
	jr := e.jetonsAnnuaire(t, moi, "recherche", 1)
	deposer := func(b string, corps []byte, j string) *httptest.ResponseRecorder {
		h := map[string]string{"Content-Type": "application/octet-stream", "X-Shh-Session": moi}
		if j != "" {
			h["Authorization"] = "PrivateToken token=" + j
		}
		return e.do(req{method: "POST", path: "/api/requests/" + b, hdr: h, body: corps})
	}
	d := rnd(16384)
	expect(t, deposer(boite, d[1:], jd[0]), 400, badRequest)
	expect(t, deposer(boite, append(d, 0), jd[0]), 400, badRequest)
	expect(t, deposer("x", d, jd[0]), 400, badRequest)
	expect(t, deposer(boite, d, ""), 403, `{"error":"jeton"}`)
	expect(t, deposer(boite, d, jr[0]), 403, `{"error":"jeton"}`)
	expect(t, deposer(enc.EncodeToString(rnd(16)), d, jd[1]), 200, `{}`)
	expect(t, deposer(boite, d, jd[1]), 403, `{"error":"jeton"}`)
	// Nouveaux contacts en pause : refusé, jeton gardé.
	geler(t, e.env, maintenance.Contacts)
	expect(t, deposer(boite, d, jd[0]), 503, `{"error":"frozen"}`)
	if err := os.Remove(e.gel(maintenance.Contacts)); err != nil {
		t.Fatal(err)
	}
	expect(t, deposer(boite, d, jd[0]), 200, `{}`)

	lire := func(b, s string) *httptest.ResponseRecorder {
		return e.do(req{method: "POST", path: "/api/requests/" + b + "/read", body: mustJSON(map[string]any{"s_boite": s})})
	}
	expect(t, lire(boite, enc.EncodeToString(rnd(32))), 403, `{"error":"preuve"}`)
	expect(t, lire(boite, ""), 400, badRequest)
	w := lire(boite, sb)
	var r struct {
		Demandes []struct {
			N       int64
			Demande string
			Jour    int64
		}
	}
	// jour : jour du dépôt, en jours depuis 1970 UTC (un entier de jours, jamais une heure).
	if json.Unmarshal(w.Body.Bytes(), &r); w.Code != 200 || len(r.Demandes) != 1 || r.Demandes[0].Demande != enc.EncodeToString(d) ||
		r.Demandes[0].Jour != e.clk.Now().Unix()/86400 {
		t.Fatal(w.Code, len(r.Demandes))
	}
	ack := func(s string) *httptest.ResponseRecorder {
		return e.do(req{method: "POST", path: "/api/requests/" + boite + "/ack",
			body: mustJSON(map[string]any{"s_boite": s, "n": []int64{r.Demandes[0].N}})})
	}
	expect(t, ack(enc.EncodeToString(rnd(32))), 403, `{"error":"preuve"}`)
	expect(t, ack(sb), 200, `{}`)
	expect(t, lire(boite, sb), 200, `{"demandes":[]}`)

	expect(t, deposer(boite, d, jd[2]), 200, `{}`)
	apres := func(c any) *httptest.ResponseRecorder {
		return e.do(req{method: "POST", path: "/api/requests/" + boite + "/read", body: mustJSON(map[string]any{"s_boite": sb, "apres": c})})
	}
	w = apres(map[string]int64{"jour": r.Demandes[0].Jour - 1, "n": 0})
	if json.Unmarshal(w.Body.Bytes(), &r); w.Code != 200 || len(r.Demandes) != 1 {
		t.Fatal(w.Code, w.Body.String())
	}
	expect(t, apres(map[string]int64{"jour": r.Demandes[0].Jour, "n": r.Demandes[0].N}), 200, `{"demandes":[]}`)
	expect(t, apres(map[string]int64{"jour": -1, "n": 0}), 400, badRequest)
}

// Clés de jetons : chacune signée par la clé de GET /api/directory/key.
func TestClesJetonsSigneesRoute(t *testing.T) {
	e, a := newEnvAnnuaire(t)
	w := e.do(req{method: "GET", path: "/api/directory/token-keys"})
	var cl struct {
		Cles []struct{ Jour, Sorte, SPKI, Sig string }
	}
	if json.Unmarshal(w.Body.Bytes(), &cl); w.Code != 200 || len(cl.Cles) != 3*(annuaire.JoursAvance+1) {
		t.Fatal(w.Code, w.Body.String())
	}
	cle := a.Cle()
	for _, c := range cl.Cles {
		j, _ := time.Parse("2006-01-02", c.Jour)
		spki, _ := enc.DecodeString(c.SPKI)
		sig, _ := enc.DecodeString(c.Sig)
		m := append([]byte(annuaire.EtiquetteCleJetons), map[string]byte{"recherche": 1, "demande": 2, "identite": 3}[c.Sorte])
		m = append(binary.BigEndian.AppendUint32(m, uint32(j.Unix()/86400)), spki...)
		if !ed25519.Verify(cle[:], m, sig) {
			t.Errorf("%s %s : signature fausse", c.Jour, c.Sorte)
		}
	}
}
