package api

import (
	"errors"
	"fmt"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/boites"
	"github.com/skoow/shhdrop/server/internal/compte/webauthntest"
	"github.com/skoow/shhdrop/server/internal/maintenance"
	"github.com/skoow/shhdrop/server/internal/segments"
)

// annoncer : annonce d'une maintenance dans e.dir (comme deploy/maintenance.sh), début dans
// dans, durée et avance en minutes ; le suivi est celui d'un serveur démarré une heure plus tôt.
func (e *env) annoncer(t *testing.T, dans time.Duration, duree, avance int) time.Time {
	t.Helper()
	p := filepath.Join(e.dir, "maintenance")
	now := e.clk.Now()
	debut := now.Add(dans)
	if err := os.WriteFile(p, fmt.Appendf(nil, "v1 %d %d %d %d\n", now.Unix(), debut.Unix(), duree, avance), 0o600); err != nil {
		t.Fatal(err)
	}
	premier := true
	e.srv.maint = maintenance.Nouveau(p, func() time.Time {
		if premier { // heure de démarrage du processus
			premier = false
			return now.Add(-time.Hour)
		}
		return e.clk.Now()
	})
	return debut
}

// Services d'un serveur de test avec compte et sans relais d'appel.
const (
	servicesOK          = `"services":{"appels":"ferme","compte":"ok"}`
	servicesMaintenance = `"services":{"appels":"ferme","compte":"maintenance"}`
)

// GET /api/status : rien sans annonce ; l'horaire annoncé seulement, puis imminente.
func TestEtatService(t *testing.T) {
	e := newEnvCompte(t)
	expect(t, e.do(req{method: "GET", path: "/api/status"}), 200, `{"maintenance":null,`+servicesOK+`}`)
	e.srv.maint = maintenance.Nouveau(filepath.Join(e.dir, "maintenance"), e.clk.Now)
	expect(t, e.do(req{method: "GET", path: "/api/status"}), 200, `{"maintenance":null,`+servicesOK+`}`)
	debut := e.annoncer(t, time.Hour, 30, 10)
	w := e.do(req{method: "GET", path: "/api/status"})
	expect(t, w, 200, fmt.Sprintf(`{"maintenance":{"debut":%d,"duree_min":30,"retour":%d,"imminente":false,"fermeture":%d},`+servicesOK+`}`,
		debut.Unix(), debut.Add(30*time.Minute).Unix(), debut.Add(-10*time.Minute).Unix()))
	if w.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("Cache-Control :", w.Header().Get("Cache-Control"))
	}
	e.clk.Add(50 * time.Minute)
	expect(t, e.do(req{method: "GET", path: "/api/status"}), 200, fmt.Sprintf(`{"maintenance":{"debut":%d,"duree_min":30,"retour":%d,"imminente":true,"fermeture":%d},`+servicesMaintenance+`}`,
		debut.Unix(), debut.Add(30*time.Minute).Unix(), debut.Add(-10*time.Minute).Unix()))
}

// inscriptionDebut : une demande d'inscription depuis remote.
func (e envCompte) inscriptionDebut(t *testing.T, remote string) *httptest.ResponseRecorder {
	t.Helper()
	alt, shown := e.captchaFor(t, remote)
	return e.do(req{method: "POST", path: "/api/account/signup/begin", remote: remote,
		body: mustJSON(map[string]any{"altcha": alt, "hp": "", "shown_at": shown})})
}

// Gel des comptes : aucune inscription (503 frozen, au début comme à la fin), les nouveaux fichiers
// passent. Gel des fichiers : aucun nouveau fichier, les inscriptions passent. Comptes existants,
// appels, messages et fichiers commencés continuent. La maintenance imminente l'emporte dans l'état
// annoncé.
func TestGel(t *testing.T) {
	f := newBancSeg(t, defaultTransfers(), 2)
	lea := f.inscrire(t, remoteA, "lea")
	id, envoi := f.envoi(t, 1)
	etape, opts := f.debutInscription(t, remoteB)
	cred, _, err := webauthntest.Nouveau(webauthntest.ES256).Creer(opts, origineCompte, "")
	if err != nil {
		t.Fatal(err)
	}
	fichier := func() error {
		_, err := f.b.CreerFichier(f.ecr, f.auteur, [16]byte(rnd(16)), 1, 1)
		return err
	}
	geler(t, f.env, maintenance.Comptes)
	statut := func(services string) {
		t.Helper()
		if w := f.do(req{method: "GET", path: "/api/status"}); !strings.Contains(w.Body.String(), `"services":`+services) {
			t.Fatalf("%s, attendu %s", w.Body, services)
		}
	}
	statut(`{"appels":"ok","compte":"suspendu"}`)
	expect(t, f.inscriptionDebut(t, remoteB), 503, `{"error":"frozen"}`)
	expect(t, f.do(req{method: "POST", path: "/api/account/signup/finish", remote: remoteB,
		body: mustJSON(corpsFin(etape, cred, "bob", rnd(32)))}), 503, `{"error":"frozen"}`)
	if err := fichier(); err != nil {
		t.Fatal("nouveau fichier pendant le gel des comptes :", err)
	}
	geler(t, f.env, maintenance.Fichiers)
	if err := fichier(); !errors.Is(err, boites.ErrPleine) {
		t.Fatal("nouveau fichier pendant le gel des fichiers :", err)
	}
	expect(t, f.do(req{method: "GET", path: "/api/account", hdr: sess(lea.session)}), 200, "")
	f.connecter(t, remoteA, lea)
	expect(t, f.segFic("PUT", envoi, 0, rnd(segments.SegmentSize(1, 0))), 204, "")
	expect(t, f.segFic("GET", f.lecture(t, id, f.lecteurs[0]), 0, nil), 200, "")
	f.annoncer(t, 5*time.Minute, 10, 10)
	statut(`{"appels":"maintenance","compte":"maintenance"}`)
	if err := os.Remove(f.gel(maintenance.Comptes)); err != nil {
		t.Fatal(err)
	}
	f.srv.maint = nil
	f.inscrire(t, remoteB, "bob")
}

// Mode « redémarrage imminent » : une nouvelle inscription est refusée (503 maintenance, heure de
// retour) ; une connexion continue. Annoncée seulement (avant le seuil), ou une fois la durée
// passée : rien n'est refusé.
func TestMaintenanceImminente(t *testing.T) {
	e := newEnvCompte(t)
	lea := e.inscrire(t, remoteA, "lea")
	debut := e.annoncer(t, 30*time.Minute, 20, 10)
	e.inscrire(t, remoteB, "bob")
	e.clk.Add(21 * time.Minute)
	retour := debut.Add(20 * time.Minute)
	w := e.inscriptionDebut(t, remoteN(2))
	secs := int64(retour.Sub(e.clk.Now()) / time.Second)
	expect(t, w, 503, fmt.Sprintf(`{"error":"maintenance","retour":%d,"retry_after_s":%d}`, retour.Unix(), secs))
	if w.Header().Get("Retry-After") != strconv.FormatInt(secs, 10) {
		t.Fatal("Retry-After :", w.Header().Get("Retry-After"))
	}
	e.connecter(t, remoteA, lea)
	e.clk.Add(30 * time.Minute)
	expect(t, e.inscriptionDebut(t, remoteN(3)), 200, "")
}

// Un serveur redémarré pendant la maintenance (nouveau processus) accepte tout de suite les
// inscriptions, et l'annonce s'efface d'elle-même une fois la durée passée.
func TestMaintenanceApresRedemarrage(t *testing.T) {
	e := newEnvCompte(t)
	debut := e.annoncer(t, 15*time.Minute, 10, 10)
	e.clk.Add(16 * time.Minute)
	expect(t, e.inscriptionDebut(t, remoteN(1)), 503, "")
	p := filepath.Join(e.dir, "maintenance")
	e.srv.maint = maintenance.Nouveau(p, e.clk.Now) // redémarré
	expect(t, e.inscriptionDebut(t, remoteN(2)), 200, "")
	expect(t, e.do(req{method: "GET", path: "/api/status"}), 200, `{"maintenance":null,`+servicesOK+`}`)
	e.clk.Add(debut.Add(10*time.Minute).Sub(e.clk.Now()) + time.Minute)
	expect(t, e.do(req{method: "GET", path: "/api/status"}), 200, `{"maintenance":null,`+servicesOK+`}`)
	if _, err := os.Stat(p); !os.IsNotExist(err) {
		t.Fatal("annonce non effacée après la maintenance :", err)
	}
}

// GET /api/status : les fonctions en pause, le message à tous et la version minimale ; relus en une seconde.
func TestEtatAnnonces(t *testing.T) {
	e := newEnvCompte(t)
	e.servir(Reglages{Comptes: e.svc})
	geler(t, e.env, maintenance.Position)
	geler(t, e.env, maintenance.Messages)
	if err := maintenance.PoserMessage(filepath.Join(e.dir, maintenance.Message), "Coupure ce soir."); err != nil {
		t.Fatal(err)
	}
	if err := maintenance.PoserVersion(filepath.Join(e.dir, maintenance.VersionMin), "1.4.0"); err != nil {
		t.Fatal(err)
	}
	etat := req{method: "GET", path: "/api/status", hdr: map[string]string{"X-Shh-App-Version": "1.3.9"}}
	expect(t, e.do(etat), 200, `{"maintenance":null,`+servicesOK+`,"pauses":["messages","position"],"message":"Coupure ce soir.","version_min":"1.4.0"}`)
	vieille := req{method: "GET", path: "/api/account", hdr: map[string]string{"X-Shh-App-Version": "1.3.9"}}
	expect(t, e.do(vieille), 403, `{"error":"app_outdated"}`)
	for _, f := range []string{e.gel(maintenance.Messages), e.gel(maintenance.Position), filepath.Join(e.dir, maintenance.Message), filepath.Join(e.dir, maintenance.VersionMin)} {
		if err := os.Remove(f); err != nil {
			t.Fatal(err)
		}
	}
	e.clk.Add(time.Second)
	expect(t, e.do(etat), 200, `{"maintenance":null,`+servicesOK+`}`)
	expect(t, e.do(vieille), 401, "")
}

// Tout fermé (D42-267) : chaque route de l'API répond 503 closed, sauf GET /api/status, qui porte le
// message ; une app d'une version refusée apprend d'abord la fermeture. Rouvert : tout revient.
func TestToutFerme(t *testing.T) {
	f := newBancSeg(t, defaultTransfers(), 2)
	lea := f.inscrire(t, remoteA, "lea")
	p := filepath.Join(f.dir, maintenance.Ferme)
	retour := f.clk.Now().Add(time.Hour).Unix()
	if err := maintenance.Fermer(p, maintenance.Fermeture{Texte: "Nous revenons vite.", Retour: retour}, f.clk.Now()); err != nil {
		t.Fatal(err)
	}
	f.clk.Add(time.Second)
	f.srv.versionMin = versionMin(maintenance.Version{9, 0, 0})
	for _, r := range []req{
		{method: "GET", path: "/api/account", hdr: sess(lea.session)},
		{method: "GET", path: "/api/captcha"},
		{method: "POST", path: "/api/account/signin/begin", hdr: map[string]string{"X-Shh-App-Version": "1.0.0"}},
		{method: "GET", path: "/api/boxes/ws"},
		{method: "GET", path: "/api/directory/token-keys"},
		{method: "GET", path: "/api/status/"},
		{method: "GET", path: "/api/inconnue"},
	} {
		expect(t, f.do(r), 503, `{"error":"closed"}`)
	}
	expect(t, f.do(req{method: "GET", path: "/api/status"}), 200, fmt.Sprintf(
		`{"maintenance":null,"services":{"appels":"maintenance","compte":"maintenance"},"ferme":{"texte":"Nous revenons vite.","retour":%d},"version_min":"9.0.0"}`, retour))
	if err := os.Remove(p); err != nil {
		t.Fatal(err)
	}
	f.clk.Add(time.Second)
	f.srv.versionMin = nil
	expect(t, f.do(req{method: "GET", path: "/api/account", hdr: sess(lea.session)}), 200, "")
}
