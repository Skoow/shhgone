package api

import (
	"crypto/rand"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"go/ast"
	"net/http/httptest"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/blob"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/compte/webauthntest"
	"github.com/skoow/shhdrop/server/internal/paiement"
	"github.com/skoow/shhdrop/server/internal/paris"
	"github.com/skoow/shhdrop/server/internal/salon"
	"github.com/skoow/shhdrop/server/internal/share"
)

// Création de salon réservée aux comptes (SHH_COMPTES=1), paliers,
// salons du compte, suppression qui ferme les salons ; le jeton de session ne sert qu'à la
// création.

// envSalonCompte : salon et compte actifs, branchés comme dans cmd/shhdrop (brancherComptes).
type envSalonCompte struct {
	envCompte
	m   *salon.Manager
	svc *compte.Service
	cdb *sql.DB // comptes.db
}

func newEnvSalonCompte(t *testing.T) envSalonCompte {
	t.Helper()
	e, _ := newEnvSalonCompteAvec(t, false)
	return e
}

// newEnvSalonCompteAvec : avec paiement (true), branché comme dans cmd/shhdrop : offre des pass
// rattachés (D42-86, OffreDuPass) et POST /api/account/pass.
func newEnvSalonCompteAvec(t *testing.T, paye bool) (envSalonCompte, *paiement.Service) {
	return newEnvSalonCompteOffre(t, paye, 0)
}

// newEnvSalonCompteOffre : offreFixe 1 (Plus) ou 2 (Pro) : tout pass rattaché vaut cette offre
// (crochets du paiement simulés, remise à neuf dans 30 jours) ; 0 : vrai service de paiement si
// paye.
func newEnvSalonCompteOffre(t *testing.T, paye bool, offreFixe int) (envSalonCompte, *paiement.Service) {
	t.Helper()
	e := newEnv(t, false, nil)
	var ps *paiement.Service
	if paye {
		ps, _ = servicePaiement(t, e)
	}
	db, err := compte.OuvrirBase(filepath.Join(e.dir, "comptes.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	var c compte.Cles
	rand.Read(c.Pseudo[:])
	var svc *compte.Service
	m, err := salon.NewManager(salon.Config{DB: e.db, Pieces: &blob.Store{Dir: filepath.Join(e.dir, "salon-pieces")},
		DossierConversations: filepath.Join(e.dir, "salons"), Now: e.clk.Now, Max: 200, StorageMax: 1 << 40,
		UsedPartages: e.svc.Blobs.UsedBytes, OnAbandon: e.srv.lim.AbandonUpload, Palier: PalierDuCompte(&svc)})
	if err != nil {
		t.Fatal(err)
	}
	cc := compte.Config{DB: db, Cles: c, Ceremonies: ceremoniesTest(t), Limites: e.srv.lim, Now: e.clk.Now, Max: 100}
	if ps != nil {
		cc.PassConnu, cc.RevoquerPass = ps.Connu, ps.RevoquerEmpreinte
		cc.OffreDuPass = func(q [32]byte) (int, int64, error) {
			o, r, err := ps.OffreActive(q)
			return int(o), r, err
		}
	}
	if offreFixe != 0 {
		cc.PassConnu = func([32]byte) (bool, error) { return true, nil }
		cc.RevoquerPass = func([32]byte) (bool, error) { return false, nil }
		cc.OffreDuPass = func([32]byte) (int, int64, error) {
			return offreFixe, e.clk.Now().Truncate(24 * time.Hour).Add(30 * 24 * time.Hour).Unix(), nil
		}
	}
	BrancherSalonsDuCompte(&cc, m)
	if svc, err = compte.NewService(cc); err != nil {
		t.Fatal(err)
	}
	e.h = newHandler(e.srv, htmlStatic(), Salons{Origin: "https://shhdrop.app", M: m, Comptes: svc, Paiement: ps})
	return envSalonCompte{envCompte{e, db, c, svc}, m, svc, db}, ps
}

// creerAvec : POST /api/rooms depuis remote, avec la session s ("" : sans en-tête), pour 1 h.
func (e envSalonCompte) creerAvec(t *testing.T, k keys, s, remote string, max int) (int, string) {
	t.Helper()
	return e.creerPour(t, k, s, remote, max, 1)
}

// creerPour : creerAvec pour ttl heures.
func (e envSalonCompte) creerPour(t *testing.T, k keys, s, remote string, max, ttl int) (int, string) {
	t.Helper()
	alt, shown := e.captchaFor(t, remote)
	h := k.createHdr()
	if s != "" {
		h["X-Shh-Session"] = s
	}
	b := k.salonBody(max, alt, shown)
	b["ttl_hours"] = ttl
	w := e.do(req{method: "POST", path: "/api/rooms", hdr: h, remote: remote, body: mustJSON(b)})
	return w.Code, strings.TrimSpace(w.Body.String())
}

// jusquAMinuit : Retry-After attendu d'un refus du quota du jour des salons (minuit à Paris,
// point 14 ; horloge à la seconde près).
func (e envSalonCompte) jusquAMinuit() int64 {
	return int64(paris.JusquaMinuit(e.clk.Now()) / time.Second)
}

// reconnecter : nouvelle session (la session simple ne dure que 2 h sans usage).
func (e envSalonCompte) reconnecter(t *testing.T, in inscrit) string {
	t.Helper()
	return e.recup(t, remoteA, in)
}

const remoteA, remoteB = "198.51.100.1:1", "198.51.100.2:1"

// SHH_COMPTES=1 : sans session valable, 401 compte_requis, rien de créé ni de compté au quota.
func TestCreationSansSessionRefusee(t *testing.T) {
	e := newEnvSalonCompte(t)
	for _, s := range []string{"", enc.EncodeToString(rnd(32)), "court"} {
		if code, body := e.creerAvec(t, newKeys(), s, remoteA, 4); code != 401 || body != `{"error":"compte_requis"}` {
			t.Fatalf("session %q : %d %s", s, code, body)
		}
	}
	var n int
	if err := e.db.QueryRow(`SELECT count(*) FROM salons`).Scan(&n); err != nil || n != 0 {
		t.Fatal("salons :", n, err)
	}
	// Le quota de la connexion n'a pas été pris : deux comptes derrière la même connexion créent
	// chacun leur salon ; le 2e du même compte le même jour (1 salon créé par jour en gratuit,
	// D42-109) : 429 salon_jour.
	in := e.inscrire(t, remoteA, "lea")
	in2 := e.inscrire(t, remoteB, "zoe")
	e.clk.Add(8 * 24 * time.Hour)
	s, s2 := e.reconnecter(t, in), e.reconnecter(t, in2)
	for i, x := range []string{s, s2} {
		if code, body := e.creerAvec(t, newKeys(), x, remoteA, 4); code != 201 {
			t.Fatalf("création %d : %d %s", i, code, body)
		}
	}
	if code, body := e.creerAvec(t, newKeys(), s, remoteA, 4); !salonJour(e, code, body) {
		t.Fatal("2e salon du jour du compte :", code, body)
	}
}

// salonJour : refus des salons créés du jour (D42-109) : 429 salon_jour, délai jusqu'à minuit
// à Paris (en-tête et corps).
func salonJour(e envSalonCompte, code int, body string) bool {
	return code == 429 && body == fmt.Sprintf(`{"error":"salon_jour","retry_after_s":%d}`, e.jusquAMinuit())
}

// D42-109 (8 décembre ; reprend D42-78) : 1 salon créé par jour de Paris pour un compte gratuit,
// 20 places (D42-102) ; un salon détruit le jour même reste compté ; le lendemain, un autre, même
// si le premier vit encore (plus de limite de salons ouverts à la fois, D42-87 retirée). Aucune
// limite par connexion (7 décembre) : un autre compte derrière la même connexion crée le sien.
func TestSalonGratuitHTTP(t *testing.T) {
	e := newEnvSalonCompte(t)
	in := e.inscrire(t, remoteA, "lea")
	e.clk.Add(8 * 24 * time.Hour)
	s := e.reconnecter(t, in)
	// D42-102 : 20 places en gratuit, le plafond technique : 21 est refusé comme requête invalide.
	if code, body := e.creerAvec(t, newKeys(), s, remoteA, 21); code != 400 {
		t.Fatal("21 places :", code, body)
	}
	k := newKeys()
	if code, body := e.creerAvec(t, k, s, remoteA, 4); code != 201 {
		t.Fatal("1er salon :", code, body)
	}
	if code, body := e.creerAvec(t, newKeys(), s, remoteB, 4); !salonJour(e, code, body) {
		t.Fatal("2e salon du jour :", code, body)
	}
	if err := e.m.Detruire(k.gestion, nil); err != nil {
		t.Fatal(err)
	}
	if code, body := e.creerAvec(t, newKeys(), s, remoteA, 4); !salonJour(e, code, body) {
		t.Fatal("après destruction, même jour :", code, body)
	}
	in2 := e.inscrire(t, remoteA, "zoe")
	if code, body := e.creerAvec(t, newKeys(), in2.session, remoteA, 4); code != 201 {
		t.Fatal("autre compte, même connexion :", code, body)
	}
	e.clk.Add(time.Duration(e.jusquAMinuit()+60) * time.Second)
	s = e.reconnecter(t, in)
	for i, k := range []keys{newKeys(), newKeys()} {
		code, body := e.creerAvec(t, k, s, remoteA, 4)
		if i == 0 && code != 201 || i == 1 && !salonJour(e, code, body) {
			t.Fatal("lendemain :", i, code, body)
		}
	}
}

// SHH_COMPTES=0 : création inchangée ; X-Shh-Session n'est pas lu (même réponse, colonne compte
// NULL).
func TestCreationSansComptesInchangee(t *testing.T) {
	e, _ := salonEnv(t)
	for _, s := range []string{"", enc.EncodeToString(rnd(32))} {
		k := newKeys()
		alt, shown := e.captchaFor(t, "")
		h := k.createHdr()
		if s != "" {
			h["X-Shh-Session"] = s
		}
		w := e.do(req{method: "POST", path: "/api/rooms", hdr: h, body: mustJSON(k.salonBody(10, alt, shown))})
		expect(t, w, 201, "")
		var col []byte
		if err := e.db.QueryRow(`SELECT compte FROM salons WHERE access_v=?`, share.Verifier(k.acces)).Scan(&col); err != nil || col != nil {
			t.Fatal("colonne compte :", col, err)
		}
	}
}

// Gratuit : 20 places au plus (D42-102 ; 4 avant), le plafond technique (21 : requête invalide,
// 400) ; plus de limite de salons ouverts à la fois (D42-109) : le lendemain, un 2e salon alors
// que le 1er vit encore.
func TestPalierGratuitHTTP(t *testing.T) {
	e := newEnvSalonCompte(t)
	in := e.inscrire(t, remoteA, "lea")
	if code, body := e.creerAvec(t, newKeys(), in.session, remoteA, 21); code != 400 {
		t.Fatal("21 places :", code, body)
	}
	k := newKeys()
	if code, body := e.creerPour(t, k, in.session, remoteA, 20, 24); code != 201 {
		t.Fatal("20 places :", code, body)
	}
	// 2e salon le lendemain, le 1er encore vivant : accepté (D42-109).
	e.clk.Add(time.Duration(e.jusquAMinuit()+60) * time.Second)
	s := e.reconnecter(t, in)
	if code, body := e.creerAvec(t, newKeys(), s, remoteA, 2); code != 201 {
		t.Fatal("2e salon :", code, body)
	}
	var col []byte
	if err := e.db.QueryRow(`SELECT compte FROM salons WHERE access_v=?`, share.Verifier(k.acces)).Scan(&col); err != nil ||
		enc.EncodeToString(col) != in.h {
		t.Fatal("colonne compte :", col, err)
	}
	et := jsonOf(t, e.do(req{method: "GET", path: "/api/account", hdr: sess(s)}))
	if et["salons_actifs"] != 2.0 || et["salons_jour"] != nil {
		t.Fatal(et)
	}
	// Réglages (sans session, lus par la ligne du salon) : 21 places refusées (requête invalide),
	// 12 acceptées.
	expect(t, e.do(req{method: "POST", path: "/api/rooms/settings", hdr: manage(k), body: []byte(`{"max_members":21}`)}), 400, "")
	expect(t, e.do(req{method: "POST", path: "/api/rooms/settings", hdr: manage(k), body: []byte(`{"max_members":12}`)}), 200, "")
}

// Compte de plus de 7 jours : mêmes limites gratuites (1 salon créé par jour, D42-109 ; 20 places ;
// plus de paliers « neuf » et « confirmé » depuis D42-94).
func TestPalierAncienHTTP(t *testing.T) {
	e := newEnvSalonCompte(t)
	in := e.inscrire(t, remoteA, "lea")
	e.clk.Add(7 * 24 * time.Hour)
	s := e.reconnecter(t, in)
	if code, body := e.creerAvec(t, newKeys(), s, remoteA, 4); code != 201 {
		t.Fatal(code, body)
	}
	et := jsonOf(t, e.do(req{method: "GET", path: "/api/account", hdr: sess(s)}))
	lim, _ := et["limites"].(map[string]any)
	if et["salons_actifs"] != 1.0 || lim["salons"] != 1.0 || lim["places"] != 20.0 {
		t.Fatal(et)
	}
}

// Bannissement (D42-60, D42-61, D42-167), par HTTP de bout en bout : le salon du compte est fermé,
// sa session ne sert plus, aucune création de salon. Sa passkey (et sa clé de récupération tant que
// le compte est bloqué) reçoit 403 « banni » avec le numéro, le motif et le jour d'effacement ; après
// l'effacement, la passkey le dit encore, sans ce jour. Seulement après la vérification de sa signature : le même identifiant signé par une autre clé reçoit « identifiants ». Son pseudo
// exact reste indisponible (inscription, invité de salon), ses sosies redeviennent libres.
func TestBannissementHTTP(t *testing.T) {
	e := newEnvSalonCompte(t)
	in := e.inscrire(t, remoteA, "lea")
	k := newKeys()
	if code, body := e.creerAvec(t, k, in.session, remoteA, 4); code != 201 {
		t.Fatal(code, body)
	}
	h, _ := enc.DecodeString(in.h)
	b, err := e.svc.Bannir([16]byte(h), 6)
	if err != nil || b.SalonsFermes != 1 {
		t.Fatal(b, err)
	}
	expect(t, e.do(req{method: "GET", path: "/api/rooms/meta", hdr: acces(k)}), 404, notFound)
	if code, body := e.creerAvec(t, newKeys(), in.session, remoteA, 4); code != 401 || body != `{"error":"compte_requis"}` {
		t.Fatal("création après le bannissement :", code, body)
	}
	expect(t, e.do(req{method: "GET", path: "/api/account", hdr: sess(in.session)}), 401, `{"error":"session"}`)
	// Passkey : signature vérifiée avec la clé publique gardée, puis « banni » ; aucune session.
	connexion := func(auth *webauthntest.Authentificateur, pk *webauthntest.Passkey) *httptest.ResponseRecorder {
		w := e.do(req{method: "POST", path: "/api/account/signin/begin", remote: remoteA, body: []byte(`{}`)})
		expect(t, w, 200, "")
		var d struct {
			Etape   string          `json:"etape"`
			Options json.RawMessage `json:"options"`
		}
		json.Unmarshal(w.Body.Bytes(), &d)
		var o struct {
			Challenge string `json:"challenge"`
			RPID      string `json:"rpId"`
		}
		json.Unmarshal(d.Options, &o)
		cred, err := auth.Signer(o.Challenge, o.RPID, origineCompte, pk, pk.UserHandle)
		if err != nil {
			t.Fatal(err)
		}
		return e.do(req{method: "POST", path: "/api/account/signin/finish", remote: remoteA, body: mustJSON(e.preuve(t, remoteA,
			map[string]any{"etape": d.Etape, "credential": json.RawMessage(cred), "persistante": false, "etiquette": ""}))})
	}
	sessions := compter(t, e.envCompte, "sessions")
	bloque := `{"error":"banni","id":"` + b.Vue.ID + `","motif":6,"efface":"` + b.Vue.Efface + `"}`
	recuperation := func() *httptest.ResponseRecorder {
		return e.do(req{method: "POST", path: "/api/account/recovery", remote: remoteA,
			body: mustJSON(e.preuve(t, remoteA, map[string]any{"a_r": in.aR, "persistante": false, "etiquette": ""}))})
	}
	expect(t, connexion(in.auth, in.pk), 403, bloque)
	expect(t, recuperation(), 403, bloque)
	if compter(t, e.envCompte, "sessions") != sessions {
		t.Fatal("session ouverte pour un banni")
	}
	// Le même identifiant de passkey, signé par une autre clé (sans la passkey bannie) : rien ne
	// dit que cet identifiant a été banni, compte bloqué comme effacé.
	autre := e.inscrire(t, remoteB, "zoe")
	autre.pk.ID = in.pk.ID
	expect(t, connexion(autre.auth, autre.pk), 403, `{"error":"identifiants"}`)
	if _, err := e.svc.Effacer(e.clk.Now().Add((compte.BlocageJours + 1) * 24 * time.Hour)); err != nil {
		t.Fatal(err)
	}
	expect(t, connexion(in.auth, in.pk), 403, `{"error":"banni","id":"`+b.Vue.ID+`","motif":6}`)
	expect(t, connexion(autre.auth, autre.pk), 403, `{"error":"identifiants"}`)
	// Clé de récupération : inconnue.
	expect(t, recuperation(), 403, `{"error":"identifiants"}`)
	// Pseudo exact du banni (« lea ») : pas disponible pour une nouvelle inscription ni pour un
	// invité de salon (même réponse qu'un pseudo pris), quelle que soit la casse ; ses autres
	// sosies (« le_a ») : libres.
	etape, _ := e.debutInscription(t, remoteB)
	for _, c := range []struct{ exact, libre string }{{"lea", "false"}, {"Lea", "false"}, {"le_a", "true"}} {
		expect(t, e.do(req{method: "POST", path: "/api/account/username/check", remote: remoteB,
			body: mustJSON(map[string]any{"etape": etape, "p_canon": "lea", "pseudo": c.exact})}), 200, `{"libre":`+c.libre+`}`)
		expect(t, e.do(req{method: "POST", path: "/api/account/username/available", remote: remoteB,
			body: mustJSON(map[string]any{"p_canon": "lea", "pseudo": c.exact})}), 200, `{"libre":`+c.libre+`}`)
	}
}

// Un signalement d'un salon du compte ne change pas ses limites (D42-94) ; plus d'ancienneté
// remise à zéro (retirée le 6 décembre, campagne d'essais, réponse finale sur ADMIN-3).
func TestSignalementGardeLesLimitesHTTP(t *testing.T) {
	e := newEnvSalonCompte(t)
	in := e.inscrire(t, remoteA, "lea")
	e.clk.Add(8 * 24 * time.Hour)
	in.session = e.reconnecter(t, in)
	k := newKeys()
	if code, body := e.creerAvec(t, k, in.session, remoteA, 4); code != 201 {
		t.Fatal(code, body)
	}
	var ms []string
	for i := range 2 {
		w := e.rejoindre(k, i == 0)
		expect(t, w, 200, "")
		ms = append(ms, jsonOf(t, w)["member_token"].(string))
	}
	if r := e.signaler(map[string]string{"X-Shh-Membre": ms[1]}, `{"categorie":6}`); r.code != 200 {
		t.Fatal(r)
	}
	et := jsonOf(t, e.do(req{method: "GET", path: "/api/account", hdr: sess(in.session)}))
	lim, _ := et["limites"].(map[string]any)
	if lim["salons"] != 1.0 || lim["places"] != 20.0 {
		t.Fatal(et)
	}
}

// Supprimer son compte ferme ses salons pour tous (salons_fermes).
func TestSuppressionFermeSalons(t *testing.T) {
	e := newEnvSalonCompte(t)
	in := e.inscrire(t, remoteA, "lea")
	k := newKeys()
	if code, body := e.creerAvec(t, k, in.session, remoteA, 4); code != 201 {
		t.Fatal(code, body)
	}
	expect(t, e.rejoindre(k, true), 200, "")
	w := e.do(req{method: "POST", path: "/api/account/delete", hdr: sess(in.session), body: []byte(`{}`)})
	expect(t, w, 200, `{"salons_fermes":1}`)
	expect(t, e.do(req{method: "GET", path: "/api/rooms/meta", hdr: acces(k)}), 404, notFound)
}

// GET /api/account/rooms : une ref aléatoire par salon vivant du compte, l'échéance au quart
// d'heure, places et sièges ; aucune valeur de la ligne salons (id, access_v, manage_v,
// proof_v, sel) ; detruire par la ref : même effet que « Détruire » du créateur.
func TestSalonsDuCompteSansIdentifiant(t *testing.T) {
	e := newEnvSalonCompte(t)
	in := e.inscrire(t, remoteA, "lea")
	k := newKeys()
	if code, body := e.creerAvec(t, k, in.session, remoteA, 4); code != 201 {
		t.Fatal(code, body)
	}
	expect(t, e.rejoindre(k, true), 200, "")
	w := e.do(req{method: "GET", path: "/api/account/rooms", hdr: sess(in.session)})
	expect(t, w, 200, "")
	corps := w.Body.String()
	var id string
	var av, mv, pv, sel []byte
	if err := e.db.QueryRow(`SELECT id, access_v, manage_v, proof_v, salt FROM salons`).Scan(&id, &av, &mv, &pv, &sel); err != nil {
		t.Fatal(err)
	}
	for _, x := range [][]byte{[]byte(id), av, mv, pv, sel} {
		for _, f := range []string{string(x), hex.EncodeToString(x), enc.EncodeToString(x), b64Std(x)} {
			if len(f) > 0 && strings.Contains(corps, f) {
				t.Fatalf("valeur de la ligne dans la réponse : %s", corps)
			}
		}
	}
	d := jsonOf(t, w)
	ls, _ := d["salons"].([]any)
	if len(d) != 1 || len(ls) != 1 {
		t.Fatal(corps)
	}
	l := ls[0].(map[string]any)
	ref, _ := l["ref"].(string)
	exp, _ := l["expire_vers"].(string)
	if cles(l) != "expire_vers,places,ref,sieges" || len(ref) != 22 || l["places"] != 4.0 || l["sieges"] != 1.0 {
		t.Fatal(corps)
	}
	if tm, err := time.Parse("2006-01-02T15:04Z", exp); err != nil || tm.Unix()%900 != 0 || !tm.After(e.clk.Now()) {
		t.Fatal("expire_vers :", exp, err)
	}
	// Un autre compte : 404, le salon reste.
	in2 := e.inscrire(t, remoteB, "leo")
	expect(t, e.do(req{method: "POST", path: "/api/account/rooms/destroy", hdr: sess(in2.session),
		body: mustJSON(map[string]string{"ref": ref})}), 404, notFound)
	expect(t, e.do(req{method: "GET", path: "/api/rooms/meta", hdr: acces(k)}), 200, "")
	// Corps strict.
	for _, b := range []string{`{}`, `{"ref":"court"}`, `{"ref":null}`, `{"ref":"` + ref + `","x":1}`} {
		expect(t, e.do(req{method: "POST", path: "/api/account/rooms/destroy", hdr: sess(in.session), body: []byte(b)}), 400, badRequest)
	}
	expect(t, e.do(req{method: "POST", path: "/api/account/rooms/destroy", hdr: sess(in.session),
		body: mustJSON(map[string]string{"ref": ref})}), 200, `{}`)
	expect(t, e.do(req{method: "GET", path: "/api/rooms/meta", hdr: acces(k)}), 404, notFound)
	w = e.do(req{method: "GET", path: "/api/account/rooms", hdr: sess(in.session)})
	expect(t, w, 200, `{"salons":[]}`)
	// Sans session : 401.
	expect(t, e.do(req{method: "GET", path: "/api/account/rooms"}), 401, `{"error":"session"}`)
}

// Le jeton de session ne part que vers /api/account/* et la création : sur toute autre route
// du salon, l'en-tête est ignoré (même réponse, octet pour octet).
func TestSessionJamaisLueAilleurs(t *testing.T) {
	e := newEnvSalonCompte(t)
	in := e.inscrire(t, remoteA, "lea")
	k := newKeys()
	if code, body := e.creerAvec(t, k, in.session, remoteA, 4); code != 201 {
		t.Fatal(code, body)
	}
	inconnu := map[string]string{"X-Shh-Access": enc.EncodeToString(rnd(32)), "X-Shh-Manage": enc.EncodeToString(rnd(32)),
		"X-Shh-Membre": enc.EncodeToString(rnd(32)), "X-Shh-Piece": enc.EncodeToString(rnd(16))}
	corps := map[string]string{"/api/rooms/join": `{"proof":"` + enc.EncodeToString(rnd(32)) + `"}`,
		"/api/rooms/settings": `{"max_members":3}`, "/api/rooms/attachments": `{"bucket":1,"vocal":false}`}
	for _, r := range routesDuCode(t, "/api/rooms/") {
		body := corps[r.path]
		if body == "" && r.method != "GET" {
			body = `{}`
		}
		var rep [2]string
		for i, avec := range []bool{false, true} {
			h := map[string]string{}
			for n, v := range inconnu {
				h[n] = v
			}
			if avec {
				h["X-Shh-Session"] = in.session
			}
			e.clk.Add(time.Minute)
			w := e.do(req{method: r.method, path: r.path, hdr: h, body: []byte(body), remote: remoteB})
			rep[i] = w.Result().Status + w.Body.String()
		}
		if rep[0] != rep[1] {
			t.Errorf("%s %s : %q sans session, %q avec", r.method, r.path, rep[0], rep[1])
		}
	}
	// Sources : sessionCreation et sessionAchat (seules lectures de X-Shh-Session hors de
	// handlers_compte.go) ne sont appelées que par creer, dans handlers_salon.go, et par
	// commande, dans handlers_paiement.go (D42-65 : une offre s'achète avec un compte).
	// sessionAnnuaire : seulement par les routes de l'annuaire écrites par le compte (messagerie
	// étape 1), dans handlers_annuaire.go.
	type lieu struct {
		fichier   string
		fonctions []string
	}
	permis := map[string]lieu{"sessionCreation": {"handlers_salon.go", []string{"creer"}}, "sessionAchat": {"handlers_paiement.go", []string{"commande"}},
		"sessionAnnuaire": {"handlers_annuaire.go", []string{"ecrire", "effacer", "keyPackages", "jetons"}}}
	vu := map[string]int{}
	for _, sf := range serverSources(t) {
		ast.Inspect(sf.f, func(n ast.Node) bool {
			if c, ok := n.(*ast.CallExpr); ok {
				if id, ok := c.Fun.(*ast.Ident); ok {
					if p, ok := permis[id.Name]; ok {
						vu[id.Name]++
						if filepath.Base(sf.path) != p.fichier || !slices.Contains(p.fonctions, enclosing(sf.f, c.Pos())) {
							t.Errorf("%s : %s hors de %v", sf.fset.Position(c.Pos()), id.Name, p.fonctions)
						}
					}
				}
			}
			return true
		})
	}
	if vu["sessionCreation"] != 1 || vu["sessionAchat"] != 1 || vu["sessionAnnuaire"] != 4 {
		t.Fatal("appels :", vu)
	}
}

func b64Std(b []byte) string { return base64.StdEncoding.EncodeToString(b) }
