package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/adminui"
	"github.com/skoow/shhdrop/server/internal/config"
	"github.com/skoow/shhdrop/server/internal/paiement"
	"github.com/skoow/shhdrop/server/internal/store"
)

func cfgPaiement(t *testing.T) config.Config {
	return config.Config{DataDir: t.TempDir(), Origin: "https://shhgone.test", Now: time.Now, Paiement: true,
		Pay: config.Paiement{Essai: true}}
}

func TestSetupPaiementDesactive(t *testing.T) {
	dir := t.TempDir()
	p, err := setupPaiement(config.Config{DataDir: dir})
	if p != nil || err != nil {
		t.Fatal(p, err)
	}
	if _, err := os.Stat(filepath.Join(dir, "paiements.db")); !os.IsNotExist(err) {
		t.Fatal("paiements.db créée sans SHH_PAIEMENT=1")
	}
}

func TestSetupPaiement(t *testing.T) {
	cfg := cfgPaiement(t)
	p, err := setupPaiement(cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer p.db.Close()
	fi, err := os.Stat(filepath.Join(cfg.DataDir, "paiements.db"))
	if err != nil || fi.Mode().Perm() != 0o600 {
		t.Fatal(fi, err)
	}
	// Sans clé OxaPay (D42-54) : aucun prestataire, donc aucun moyen proposé et aucune commande
	// possible ; les jetons anonymes (et les accès offerts) fonctionnent.
	if m := p.svc.Moyens(); len(m) != 0 {
		t.Fatal("moyens", m)
	}
	if _, err := p.svc.Commander(context.Background(), paiement.Pass{1}, paiement.Formule{Offre: paiement.Plus,
		Jours: 30, Moyen: paiement.Crypto}, true); !errors.Is(err, paiement.ErrMoyen) {
		t.Fatal("commande sans prestataire :", err)
	}
	if p.svc.Jetons() == nil {
		t.Fatal("jetons absents")
	}
}

func secretTest(t *testing.T, dir, nom, val string) string {
	t.Helper()
	p := filepath.Join(dir, nom)
	if err := os.WriteFile(p, []byte(val+"\n"), 0o400); err != nil {
		t.Fatal(err)
	}
	return p
}

// D42-54 : avec la clé marchand d'OxaPay posée, la crypto est proposée et le webhook
// « oxapay » est lu ; aucun autre prestataire.
func TestSetupPaiementOxaPay(t *testing.T) {
	cfg := cfgPaiement(t)
	cfg.Pay.OxaPayCleFile = secretTest(t, t.TempDir(), "oxapay", "OXA-cle-secrete")
	p, err := setupPaiement(cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer p.db.Close()
	if m := p.svc.Moyens(); len(m) != 1 || m[0] != paiement.Crypto || p.svc.PrestataireDe("oxapay") == nil {
		t.Fatal("moyens", m)
	}
	for _, nom := range []string{"nowpayments", "btcpay", "stripe", "paypal"} {
		if p.svc.PrestataireDe(nom) != nil {
			t.Error(nom, "branché")
		}
	}
}

// Clé OxaPay illisible : refus de démarrer avant de créer paiements.db ; le message ne montre
// jamais la valeur.
func TestSetupPaiementOxaPayRefus(t *testing.T) {
	cas := map[string]func(d string) string{
		"fichier absent": func(d string) string { return filepath.Join(d, "absent") },
		"clé vide":       func(d string) string { return secretTest(t, d, "v", "") },
		"clé avec espace": func(d string) string {
			return secretTest(t, d, "e", "OXA secret_large")
		},
		"droits larges": func(d string) string {
			p := secretTest(t, d, "z", "OXA_cle_large")
			os.Chmod(p, 0o644)
			return p
		},
	}
	for nom, chemin := range cas {
		cfg := cfgPaiement(t)
		cfg.Pay.OxaPayCleFile = chemin(t.TempDir())
		p, err := setupPaiement(cfg)
		if err == nil {
			p.db.Close()
			t.Errorf("%s accepté", nom)
			continue
		}
		msg := publicMessage(err)
		if strings.Contains(msg, "secret_large") || strings.Contains(msg, "OXA_cle") || msg == "" {
			t.Errorf("%s : message %q", nom, msg)
		}
		if _, err := os.Stat(filepath.Join(cfg.DataDir, "paiements.db")); !os.IsNotExist(err) {
			t.Errorf("%s : base créée malgré le refus", nom)
		}
	}
}

// TestSetupPaiementModeBase : une paiements.db créée en essai (préproduction) fait refuser le
// démarrage en production, message dit à l'exploitant.
func TestSetupPaiementModeBase(t *testing.T) {
	cfg := cfgPaiement(t)
	p, err := setupPaiement(cfg)
	if err != nil {
		t.Fatal(err)
	}
	p.db.Close()
	cfg.Pay.Essai = false
	p, err = setupPaiement(cfg)
	if err == nil {
		p.db.Close()
		t.Fatal("base d'essai ouverte en production")
	}
	if msg := publicMessage(err); !strings.Contains(msg, "mode essai") {
		t.Errorf("message %q", msg)
	}
	cfg.Pay.Essai = true
	if p, err = setupPaiement(cfg); err != nil {
		t.Fatal("retour en essai :", err)
	}
	p.db.Close()
}

// TestRetourOffresServi : /pricing/return sert la page des Offres (aucune donnée dans l'adresse) ;
// /pricing/gift, l'application en 200 (le pass d'un accès offert suit « # »).
func TestRetourOffresServi(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "index.html"), []byte("<!doctype html>index"), 0o644)
	os.WriteFile(filepath.Join(dir, "pricing.html"), []byte("<!doctype html>offres"), 0o644)
	h, err := staticHandler(dir, false, false)
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range []string{"/pricing/return", "/pricing"} {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest(http.MethodGet, p, nil))
		if w.Code != 200 || !strings.Contains(w.Body.String(), "offres") {
			t.Errorf("%s : %d %q", p, w.Code, w.Body.String())
		}
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/pricing/gift", nil))
	if w.Code != 200 || !strings.Contains(w.Body.String(), "index") {
		t.Errorf("/pricing/gift : %d %q", w.Code, w.Body.String())
	}
	w = httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/pricing/autre", nil))
	if w.Code != 404 {
		t.Error("/pricing/autre :", w.Code)
	}
}

// TestAdminPaiementRevoquer : révocation à la main par l'identifiant de commande.
func TestAdminPaiementRevoquer(t *testing.T) {
	cfg, _ := adminSetup(t)
	cfg.Now = time.Now
	c := "a1b2c3d4e5f60718293a4b5c6d7e8f90"
	if code, _, e := run(cfg, "paiement", "revoquer", c); code != 1 || !strings.Contains(e, "paiements.db") {
		t.Fatal("sans base :", code, e)
	}
	db, err := paiement.OuvrirBase(filepath.Join(cfg.DataDir, "paiements.db"))
	if err != nil {
		t.Fatal(err)
	}
	id, _ := paiement.CommandeDe(c)
	q := make([]byte, 32)
	// Ligne d'avant D42-44 (renouvelle=1, moyen=1 : abonnement par carte, encore possible dans une
	// base installée) : révoquée comme les autres, sans prestataire à joindre.
	if _, err := db.Exec(`INSERT INTO commandes VALUES(?,?,1,30,1,1,2,?,0,86400000)`, id[:], q, []byte("sub_1Abc")); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO passes(q, offre, debut_jour, fin_jour, jetons, recharge_jour, revoque) VALUES(?,1,0,8640000000,30,0,0)`, q); err != nil {
		t.Fatal(err)
	}
	db.Close()
	if code, o, e := run(cfg, "paiement", "revoquer", c); code != 0 || !strings.Contains(o, "révoqué") {
		t.Fatal(code, o, e)
	}
	db, _ = paiement.OuvrirBase(filepath.Join(cfg.DataDir, "paiements.db"))
	defer db.Close()
	var rev, etat int
	db.QueryRow(`SELECT revoque FROM passes`).Scan(&rev)
	db.QueryRow(`SELECT etat FROM commandes`).Scan(&etat)
	if rev != 1 || etat != 5 {
		t.Fatal(rev, etat)
	}
	if code, _, _ := run(cfg, "paiement", "revoquer", "b1b2c3d4e5f60718293a4b5c6d7e8f90"); code != 1 {
		t.Fatal("commande inconnue")
	}
	for _, a := range [][]string{{"paiement"}, {"paiement", "revoquer"}, {"paiement", "revoquer", "XYZ"}, {"paiement", "lister", c},
		{"paiement", "revoquer-pass", "ABCD"}, {"paiement", "offerts", "x"}, {"paiement", "ventes"}, {"paiement", "ventes", "ouvrir"}} {
		if code, _, _ := run(cfg, a...); code != 2 {
			t.Errorf("%v : %d", a, code)
		}
	}
}

// OFFRES-19 (campagne d'essais du 6 décembre) : « paiement revoquer-pass <empreinte> » révoque un
// accès offert par son identifiant de la liste (sans le tableau de bord) ; « paiement offerts »
// le liste, sans jamais le pass. N° 35 : « paiement ventes suspendre|retablir|etat » pose et
// retire le fichier de suspension, que le serveur lit (gardé au redémarrage).
func TestAdminPaiementPassEtVentes(t *testing.T) {
	cfg, _ := adminSetup(t)
	cfg.Now = time.Now
	db, err := paiement.OuvrirBase(filepath.Join(cfg.DataDir, "paiements.db"))
	if err != nil {
		t.Fatal(err)
	}
	s, err := paiement.NewService(paiement.Config{DB: db, Now: time.Now, Origine: "https://shhgone.test"})
	if err != nil {
		t.Fatal(err)
	}
	pass, a, err := s.Offrir(paiement.JoursOffertMois, "Léa")
	if err != nil {
		t.Fatal(err)
	}
	db.Close()
	code, o, e := run(cfg, "paiement", "offerts")
	if code != 0 || !strings.Contains(o, a.ID) || !strings.Contains(o, `"Léa"`) || !strings.Contains(o, "actif") ||
		strings.Contains(o, base64.RawURLEncoding.EncodeToString(pass[:])) {
		t.Fatal(code, o, e)
	}
	if code, o, e := run(cfg, "paiement", "revoquer-pass", a.ID); code != 0 || !strings.Contains(o, "pass révoqué") {
		t.Fatal(code, o, e)
	}
	if code, _, _ := run(cfg, "paiement", "revoquer-pass", a.ID); code != 1 {
		t.Fatal("révoqué deux fois")
	}
	db, _ = paiement.OuvrirBase(filepath.Join(cfg.DataDir, "paiements.db"))
	s, _ = paiement.NewService(paiement.Config{DB: db, Now: time.Now, Origine: "https://shhgone.test"})
	if et, err := s.EtatDe(pass); err != nil || et.Etat != "revoquee" {
		t.Fatal(et, err)
	}
	db.Close()

	f := filepath.Join(cfg.DataDir, FichierVentesSuspendues)
	if code, o, _ := run(cfg, "paiement", "ventes", "suspendre"); code != 0 || !strings.Contains(o, "ventes suspendues") {
		t.Fatal(code, o)
	}
	if fi, err := os.Stat(f); err != nil || fi.Mode().Perm() != 0o600 {
		t.Fatal("fichier de suspension :", err)
	}
	if code, o, _ := run(cfg, "paiement", "ventes", "etat"); code != 0 || !strings.Contains(o, "ventes suspendues") {
		t.Fatal(code, o)
	}
	if code, o, _ := run(cfg, "paiement", "ventes", "retablir"); code != 0 || !strings.Contains(o, "ventes ouvertes") {
		t.Fatal(code, o)
	}
	if _, err := os.Stat(f); !os.IsNotExist(err) {
		t.Fatal("fichier de suspension gardé :", err)
	}
}

// Tableau de bord, paiement activé : agrégats (nombres et booléens, ni pass, ni commande, ni
// montant, ni pays) et suspension des ventes, réversible, sans redémarrage.
func TestAdminPaiementAgregats(t *testing.T) {
	cfg := cfgPaiement(t)
	p, err := setupPaiement(cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer p.db.Close()
	cfg.AdminTokenHash = sha256.Sum256([]byte(jetonAdmin))
	h := adminui.New(adminConfig(cfg, adminDeps{pai: p.svc}))
	appel := func(method, path string) (int, string) {
		r := httptest.NewRequest(method, path, nil)
		r.RemoteAddr, r.Host = "127.0.0.1:4000", "localhost:9191"
		r.Header.Set("Authorization", "Bearer "+jetonAdmin)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w.Code, w.Body.String()
	}
	code, body := appel("GET", "/api/payment")
	var v any
	if code != 200 || json.Unmarshal([]byte(body), &v) != nil {
		t.Fatal(code, body)
	}
	var chaines []string
	chainesDe(v, &chaines)
	if len(chaines) != 0 {
		t.Fatalf("chaînes dans les agrégats du paiement : %q", chaines)
	}
	if b := strings.ToLower(body); strings.Contains(b, "pays") || strings.Contains(b, "country") || strings.Contains(b, "montant") {
		t.Fatalf("pays ou montant dans les agrégats du paiement : %s", body)
	}
	var a paiement.Agregats
	json.Unmarshal([]byte(body), &a)
	// Sans clé OxaPay (D42-54) : aucun prestataire, « non configuré » ; jetons actifs.
	if a.Crypto.Configure || a.Crypto.Vendable || !a.JetonsActif || a.Suspendu {
		t.Fatalf("%+v", a)
	}
	// Plus aucun champ des abonnements dans la réponse (D42-44).
	for _, cle := range []string{"abonnements_renouveles", "renouvellements_arretes_inactifs"} {
		if strings.Contains(body, `"`+cle+`"`) {
			t.Errorf("champ %q encore rendu : %s", cle, body)
		}
	}
	if c, _ := appel("POST", "/api/payment/suspend"); c != 200 {
		t.Fatal("suspendre", c)
	}
	if _, body := appel("GET", "/api/payment"); !strings.Contains(body, `"ventes_suspendues":true`) {
		t.Fatal(body)
	}
	// N° 35 du 6 décembre (ADMIN-7) : écrite sur disque, la suspension survit au redémarrage.
	p.db.Close()
	p2, err := setupPaiement(cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer p2.db.Close()
	if !p2.svc.Suspendue() {
		t.Fatal("suspension perdue au redémarrage")
	}
	h = adminui.New(adminConfig(cfg, adminDeps{pai: p2.svc}))
	if c, _ := appel("POST", "/api/payment/restore"); c != 200 {
		t.Fatal("rétablir", c)
	}
	if _, body := appel("GET", "/api/payment"); !strings.Contains(body, `"ventes_suspendues":false`) {
		t.Fatal(body)
	}
}

// TestAdminAccesOffert : de bout en bout par le tableau de bord, paiement activé : le lien rendu
// pointe vers SHH_ORIGIN/offres/offert#P, P donne l'état Pro payé, la liste ne montre que
// l'empreinte, paiements.db ne contient jamais P, et la révocation coupe l'accès.
func TestAdminAccesOffert(t *testing.T) {
	cfg := cfgPaiement(t)
	p, err := setupPaiement(cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer p.db.Close()
	cfg.AdminTokenHash = sha256.Sum256([]byte(jetonAdmin))
	h := adminui.New(adminConfig(cfg, adminDeps{pai: p.svc}))
	appel := func(method, path, corps string) (int, http.Header, string) {
		r := httptest.NewRequest(method, path, strings.NewReader(corps))
		r.RemoteAddr, r.Host = "127.0.0.1:4000", "localhost:9191"
		r.Header.Set("Authorization", "Bearer "+jetonAdmin)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w.Code, w.Header(), w.Body.String()
	}
	code, hd, body := appel("POST", "/api/payment/gift", `{"duree":"sans_fin"}`)
	if code != 200 || hd.Get("Cache-Control") != "no-store" {
		t.Fatal(code, hd, body)
	}
	var v struct {
		Lien  string               `json:"lien"`
		Acces paiement.AccesOffert `json:"acces"`
	}
	json.Unmarshal([]byte(body), &v)
	b64, ok := strings.CutPrefix(v.Lien, "https://shhgone.test/pricing/gift#")
	if !ok {
		t.Fatal(v.Lien)
	}
	pass, err := paiement.PassDe(b64)
	if err != nil {
		t.Fatal(err)
	}
	e, err := p.svc.EtatDe(pass)
	if err != nil || e.Etat != "payee" || e.Offre != paiement.Pro {
		t.Fatalf("%+v %v", e, err)
	}
	q := pass.Empreinte()
	if v.Acces.ID != hex.EncodeToString(q[:]) {
		t.Fatal(v.Acces)
	}
	_, _, liste := appel("GET", "/api/payment/gifts", "")
	if strings.Contains(liste, b64) || strings.Contains(liste, hex.EncodeToString(pass[:])) || !strings.Contains(liste, v.Acces.ID) {
		t.Fatal(liste)
	}
	fichiers, _ := filepath.Glob(filepath.Join(cfg.DataDir, "paiements.db*"))
	if len(fichiers) == 0 {
		t.Fatal("aucun fichier de base")
	}
	for _, f := range fichiers {
		c, _ := os.ReadFile(f)
		if bytes.Contains(c, pass[:]) || bytes.Contains(c, []byte(b64)) {
			t.Fatal("P écrit dans", f)
		}
	}
	if code, _, body := appel("POST", "/api/payment/gifts/revoke", `{"id":"`+v.Acces.ID+`"}`); code != 200 || body != `{"revoque":true}` {
		t.Fatal(code, body)
	}
	if e, _ := p.svc.EtatDe(pass); e.Etat != "revoquee" {
		t.Fatalf("%+v", e)
	}
	if _, _, body := appel("GET", "/api/payment", ""); !strings.Contains(body, `"acces_offerts":0`) {
		t.Fatal(body)
	}
}

// paiements.db d'une version plus récente (retour arrière) : la commande le dit, au lieu de « erreur
// système, détail non affiché ».
func TestAdminPaiementBasePlusRecente(t *testing.T) {
	cfg := cfgAdmin(t.TempDir())
	db, err := store.Open(filepath.Join(cfg.DataDir, "shares.db"))
	if err != nil {
		t.Fatal(err)
	}
	db.Close()
	if db, err = paiement.OuvrirBase(filepath.Join(cfg.DataDir, "paiements.db")); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`PRAGMA user_version=9999`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	var out, errOut bytes.Buffer
	if code := runAdmin([]string{"paiement", "offerts"}, cfg, strings.NewReader(""), &out, &errOut); code != 1 ||
		!strings.Contains(errOut.String(), paiement.ErrBasePlusRecente.Error()) {
		t.Fatal(code, out.String(), errOut.String())
	}
}
