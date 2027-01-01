package main

import (
	"bufio"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/adminui"
	"github.com/skoow/shhdrop/server/internal/api"
	"github.com/skoow/shhdrop/server/internal/boites"
	"github.com/skoow/shhdrop/server/internal/config"
	"github.com/skoow/shhdrop/server/internal/historique"
	"github.com/skoow/shhdrop/server/internal/limits"
	"github.com/skoow/shhdrop/server/internal/maintenance"
	"github.com/skoow/shhdrop/server/internal/store"
	"github.com/skoow/shhdrop/server/internal/usage"
)

// sondesVides : lectures du tableau de bord pour les tests sans serveur HTTP.
func sondesVides() api.Probes {
	zero := func() (int, int) { return 0, 0 }
	return api.Probes{Usage: func() usage.Snapshot { return usage.Snapshot{} },
		Uploads: zero, Downloads: zero}
}

// jetonAdmin : session ouverte par entrerPanneau sur le dernier serveur de test.
var jetonAdmin string

// entrerPanneau : un lien, échangé contre une session par poster (POST /api/session).
func entrerPanneau(t *testing.T, cfg config.Config, poster func(lien string) (int, string)) {
	t.Helper()
	now := time.Now()
	if cfg.Now != nil {
		now = cfg.Now()
	}
	lien, err := (&adminui.Acces{Dir: cfg.DataDir}).Lien(7, now)
	if err != nil {
		t.Fatal(err)
	}
	var s struct{ Session string }
	if c, corps := poster(lien); c != 200 || json.Unmarshal([]byte(corps), &s) != nil || s.Session == "" {
		t.Fatal("entrer", c, corps)
	}
	jetonAdmin = s.Session
}

// serveAdmin : serve avec le tableau de bord ; rend les lignes de sortie (2 attendues).
func serveAdmin(t *testing.T, cfg config.Config, lignes int) []string {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	pr, pw := io.Pipe()
	errc := make(chan error, 1)
	go func() { errc <- serve(ctx, cfg, pw); pw.Close() }()
	sc := bufio.NewScanner(pr)
	var out []string
	for len(out) < lignes && sc.Scan() {
		out = append(out, sc.Text())
	}
	if len(out) < lignes {
		cancel()
		t.Fatalf("serve : %d lignes sur %d : %v", len(out), lignes, <-errc)
	}
	go io.Copy(io.Discard, pr)
	t.Cleanup(func() {
		cancel()
		if err := <-errc; err != nil {
			t.Error(err)
		}
	})
	if adm, ok := strings.CutPrefix(out[len(out)-1], "SHH_ADMIN_LISTENING "); ok {
		entrerPanneau(t, cfg, func(lien string) (int, string) { return adminReq(t, "POST", "http://"+adm+"/api/session", lien, "") })
	}
	return out
}

func cfgAdmin(dir string) config.Config {
	c := baseCfg(dir)
	c.AdminListen = "127.0.0.1:0"
	return c
}

func adminReq(t *testing.T, method, url, jeton, corps string) (int, string) {
	t.Helper()
	r, err := http.NewRequest(method, url, strings.NewReader(corps))
	if err != nil {
		t.Fatal(err)
	}
	if jeton != "" {
		r.Header.Set("Authorization", "Bearer "+jeton)
	}
	res, err := http.DefaultClient.Do(r)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(res.Body)
	return res.StatusCode, string(b)
}

// chainesDe : toutes les chaînes (valeurs) d'un JSON décodé.
func chainesDe(v any, out *[]string) {
	switch x := v.(type) {
	case string:
		*out = append(*out, x)
	case map[string]any:
		for _, e := range x {
			chainesDe(e, out)
		}
	case []any:
		for _, e := range x {
			chainesDe(e, out)
		}
	}
}

// Bout en bout : écouteur distinct, état agrégé sans identifiant ni adresse, gel et dégel,
// routes d'administration absentes du port public.
func TestTableauDeBord(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "data")
	out := serveAdmin(t, cfgAdmin(dir), 2)
	pub, ok1 := strings.CutPrefix(out[0], "SHH_LISTENING ")
	adm, ok2 := strings.CutPrefix(out[1], "SHH_ADMIN_LISTENING ")
	if !ok1 || !ok2 || pub == adm || !strings.HasPrefix(adm, "127.0.0.1:") {
		t.Fatalf("sortie %q", out)
	}

	code, body := adminReq(t, "GET", "http://"+adm+"/api/state", jetonAdmin, "")
	if code != 200 {
		t.Fatalf("état : %d %s", code, body)
	}
	var brut any
	var st adminui.State
	if json.Unmarshal([]byte(body), &brut) != nil || json.Unmarshal([]byte(body), &st) != nil {
		t.Fatalf("JSON : %s", body)
	}
	delete(brut.(map[string]any), "suite") // empreinte des parties (adminui/suite.go)
	var chaines []string
	chainesDe(brut, &chaines)
	for _, c := range chaines {
		// Seule autre chaîne : l'état de la maintenance, d'un ensemble fermé (ADMIN-4).
		if c != "" && c != "aucune" && c != "annoncee" && c != "imminente" {
			t.Errorf("chaîne inattendue dans l'état : %q", c)
		}
	}
	// Ni adresse IP, ni date, ni chemin dans le texte de la réponse.
	if strings.Contains(body, dir) ||
		regexp.MustCompile(`\d+\.\d+\.\d+\.\d+|20\d\d-\d\d-\d\d`).MatchString(body) {
		t.Fatalf("fuite dans l'état : %s", body)
	}
	if st.Stockage.FichiersMax != 1<<30 || st.Stockage.MessagesMax != 0 ||
		st.Stockage.DisqueLibre == 0 || st.Stockage.DisqueTotal < st.Stockage.DisqueLibre ||
		len(st.Sante.Pauses) != 0 || st.Sante.ComptesActif ||
		st.Machine.Memoire.Utilise == 0 || st.Machine.Processeur.Total == 0 || st.Sante.FichiersActif ||
		st.Capacite.EnvoisMax == 0 || st.Capacite.LecturesMax == 0 ||
		st.Sante.RelaisTurn ||
		st.Sante.AppelsOfferts || st.Sante.Maintenance != "aucune" || st.Sante.MaintenanceDebut != 0 {
		t.Fatalf("état incohérent : %+v", st)
	}
	// Historique quotidien (D42-57) : stats.db ouverte avec le tableau de bord, en 0600 ; accueil
	// présent, alertes éteintes ; un an d'entiers, aucune chaîne.
	if fi, err := os.Stat(filepath.Join(dir, "stats.db")); err != nil || fi.Mode().Perm() != 0o600 {
		t.Fatalf("stats.db : %v", err)
	}
	if st.Historique == nil || st.Historique.JoursDisque != -1 || st.Alertes.DisqueBas != adminui.DisqueBas(st.Stockage, st.Historique) {
		t.Fatalf("accueil : %+v, alertes %+v", st.Historique, st.Alertes)
	}
	code, body = adminReq(t, "GET", "http://"+adm+"/api/history", jetonAdmin, "")
	var hist adminui.Historique
	if code != 200 || json.Unmarshal([]byte(body), &hist) != nil || len(hist.Jours) != historique.MaxJours ||
		hist.Jours[historique.MaxJours-1].Jour != st.Historique.Jour-86400 {
		t.Fatalf("historique : %d %.200s", code, body)
	}
	var brutH any
	json.Unmarshal([]byte(body), &brutH)
	var chainesH []string
	if chainesDe(brutH, &chainesH); len(chainesH) != 0 {
		t.Fatalf("chaînes dans l'historique : %q", chainesH)
	}
	// Versions (D42-57), sans réseau.
	if code, body := adminReq(t, "GET", "http://"+adm+"/api/versions", jetonAdmin, ""); code != 200 ||
		!strings.Contains(body, `"go":"go`) {
		t.Fatalf("versions : %d %.300s", code, body)
	}
	// Usage : tout à zéro au départ ; une route publique inconnue ne compte rien, et les
	// compteurs ne sont pas servis par le port public (vérifié plus bas avec les autres routes).
	if st.Usage != (adminui.Usage{Telephones: -1}) {
		t.Fatalf("usage non nul au démarrage : %+v", st.Usage)
	}

	// Pauses et annonces : l'état du panneau les relit, GET /api/status les dit à l'app (api, TestPauses).
	sante := func(chemin, corps string) adminui.Sante {
		t.Helper()
		if c, b := adminReq(t, "POST", "http://"+adm+chemin, jetonAdmin, corps); c != 200 {
			t.Fatal(chemin, corps, c, b)
		}
		_, b := adminReq(t, "GET", "http://"+adm+"/api/state", jetonAdmin, "")
		var e adminui.State
		json.Unmarshal([]byte(b), &e)
		return e.Sante
	}
	for _, f := range maintenance.Fonctions {
		for range 2 {
			if p := sante("/api/pause", `{"fonction":"`+f+`","pause":true}`).Pauses; !slices.Equal(p, []string{f}) {
				t.Fatal(f, p)
			}
		}
		if p := sante("/api/pause", `{"fonction":"`+f+`","pause":false}`).Pauses; len(p) != 0 {
			t.Fatal(f, p)
		}
	}
	if m := sante("/api/message", `{"texte":"Coupure ce soir."}`).Message; m != "Coupure ce soir." {
		t.Fatal(m)
	}
	if v := sante("/api/version", `{"texte":"1.4.0"}`).VersionMin; v != "1.4.0" {
		t.Fatal(v)
	}
	sante("/api/message", `{"texte":""}`)
	if e := sante("/api/version", `{"texte":""}`); e.Message != "" || e.VersionMin != "" {
		t.Fatalf("%+v", e)
	}

	// Tout fermé depuis le panneau, qui reste ouvert ; l'effet sur l'API : TestToutFerme (api).
	if c, b := adminReq(t, "POST", "http://"+adm+"/api/close", jetonAdmin, `{"texte":"Nous revenons vite.","retour":0}`); c != 200 {
		t.Fatal("fermer", c, b)
	}
	ferme := func() bool {
		_, b := adminReq(t, "GET", "http://"+adm+"/api/state", jetonAdmin, "")
		var e adminui.State
		json.Unmarshal([]byte(b), &e)
		return e.Sante.Ferme
	}
	if !ferme() {
		t.Fatal("pas dit fermé")
	}
	if c, _ := adminReq(t, "POST", "http://"+adm+"/api/open", jetonAdmin, ""); c != 200 || ferme() {
		t.Fatal("rouvrir")
	}

	// Sans jeton : rien. Sur le port public : aucune route d'administration, ni la page.
	if c, b := adminReq(t, "GET", "http://"+adm+"/api/state", "", ""); c != 404 || strings.Contains(b, "sante") {
		t.Fatalf("état sans jeton : %d", c)
	}
	for _, p := range []string{"/api/state", "/api/pause", "/api/message", "/api/version", "/api/close", "/api/open", "/api/destroy", "/admin.js", "/admin.css"} {
		for _, m := range []string{"GET", "POST"} {
			c, b := adminReq(t, m, "http://"+pub+p, jetonAdmin, "")
			if c == 200 || strings.Contains(b, "sante") || strings.Contains(b, "Poste de pilotage") || strings.Contains(b, "jeton") {
				t.Errorf("port public %s %s : %d %s", m, p, c, b)
			}
		}
	}
	if _, b := adminReq(t, "GET", "http://"+pub+"/", "", ""); strings.Contains(b, "Poste de pilotage") {
		t.Fatal("la page d'administration est servie sur le port public")
	}
	if _, err := os.Stat(maintenance.Gels(dir).Fichier(maintenance.Comptes)); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("le port public a gelé le serveur")
	}
}

// Désactivé par défaut : sans SHH_ADMIN_LISTEN, une seule ligne de sortie et un seul écouteur.
func TestTableauDeBordDesactiveParDefaut(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	pr, pw := io.Pipe()
	errc := make(chan error, 1)
	go func() { errc <- serve(ctx, baseCfg(filepath.Join(t.TempDir(), "data")), pw); pw.Close() }()
	sc := bufio.NewScanner(pr)
	if !sc.Scan() {
		t.Fatal(<-errc)
	}
	cancel()
	rest, _ := io.ReadAll(pr)
	if err := <-errc; err != nil || len(rest) != 0 || !strings.HasPrefix(sc.Text(), "SHH_LISTENING ") || sc.Scan() {
		t.Fatalf("sortie en trop : %q %v", rest, err)
	}
}

// L'écouteur d'administration ne s'ouvre pas : une ligne fixe le dit, sans détail système,
// et le serveur public sert quand même.
func TestTableauDeBordIndisponible(t *testing.T) {
	orig := adminListen
	adminListen = func(string) (net.Listener, error) { return nil, errors.New("bind /chemin/SECRET : refusé") }
	t.Cleanup(func() { adminListen = orig })
	out := serveAdmin(t, cfgAdmin(filepath.Join(t.TempDir(), "data")), 2)
	if out[1] != "SHH_ADMIN_INDISPONIBLE" {
		t.Fatalf("sortie %q", out)
	}
	pub := strings.TrimPrefix(out[0], "SHH_LISTENING ")
	res, err := http.Get("http://" + pub + "/")
	if err != nil || res.StatusCode != 200 {
		t.Fatalf("serveur public : %v", err)
	}
	res.Body.Close()
}

// Le tableau de bord montre le nombre de vidages du WAL ratés (un entier en mémoire), toutes bases
// confondues. Un autre processus qui tient la base fait échouer les vidages de suite : le compte monte.
func TestEtatVidagesRates(t *testing.T) {
	f := nouvelleFixture(t)
	st, err := adminState(f.cfg, f.d)
	if err != nil || st.Sante.VidagesRates != 0 {
		t.Fatal("au départ :", st.Sante.VidagesRates, err)
	}
	for i, base := range []string{"comptes.db", "messagerie.db"} {
		other, err := sql.Open("sqlite", "file:"+filepath.Join(f.cfg.DataDir, base)+"?_pragma=busy_timeout(5000)")
		if err != nil {
			t.Fatal(err)
		}
		defer other.Close()
		tx, err := other.Begin()
		if err != nil {
			t.Fatal(err)
		}
		defer tx.Rollback()
		var n int
		if err := tx.QueryRow(`SELECT count(*) FROM sqlite_master`).Scan(&n); err != nil {
			t.Fatal(err)
		}
		// Une écriture : le WAL n'est pas vide.
		if _, err := []*sql.DB{f.cpt.db, f.cpt.msg}[i].Exec(`CREATE TABLE essai(x)`); err != nil {
			t.Fatal(err)
		}
		for range store.RatesDeSuite {
			if err := f.d.vidages[i].Maintenant(); !errors.Is(err, store.ErrCheckpointBusy) {
				t.Fatal("vidage, base occupée :", err)
			}
		}
		if st, err = adminState(f.cfg, f.d); err != nil || st.Sante.VidagesRates != int64(i+1) {
			t.Fatal("après un vidage raté :", st.Sante.VidagesRates, err)
		}
	}
}

// Les compteurs d'usage bougent avec l'activité réelle : plus de limits.RequestsPer48Min requêtes dans la
// minute depuis une même adresse → un refus de débit compté, sans rien d'autre que des nombres.
func TestUsageCompteLesRefusDeDebit(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "data")
	out := serveAdmin(t, cfgAdmin(dir), 2)
	pub := strings.TrimPrefix(out[0], "SHH_LISTENING ")
	adm := strings.TrimPrefix(out[1], "SHH_ADMIN_LISTENING ")
	refuse := false
	for i := 0; !refuse && i <= 2*limits.RequestsPer48Min; i++ { // IPv4 : plafond du bloc ; 2 × : la minute peut tourner pendant le test
		c, _ := adminReq(t, "GET", "http://"+pub+"/api/status", "", "")
		refuse = c == 429
	}
	if !refuse {
		t.Fatal("limite de débit jamais atteinte")
	}
	_, body := adminReq(t, "GET", "http://"+adm+"/api/state", jetonAdmin, "")
	var st adminui.State
	if json.Unmarshal([]byte(body), &st) != nil || st.Usage.RefusDebit != 1 {
		t.Fatalf("refus comptés %d, attendu 1 : %s", st.Usage.RefusDebit, body)
	}
}

// Sans tableau de bord (SHH_ADMIN_LISTEN vide), aucun historique : stats.db n'est pas créée
// (D42-57 : rien n'est gardé sans page pour le lire).
func TestPasDHistoriqueSansTableauDeBord(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "data")
	// Serveur prêt puis arrêté : la base serait créée après la ligne SHH_LISTENING.
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	pr, pw := io.Pipe()
	errc := make(chan error, 1)
	go func() { errc <- serve(ctx, baseCfg(dir), pw); pw.Close() }()
	if !bufio.NewScanner(pr).Scan() {
		t.Fatal(<-errc)
	}
	go io.Copy(io.Discard, pr)
	cancel()
	if err := <-errc; err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(dir, "stats.db")); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("stats.db créée sans tableau de bord : %v", err)
	}
}

// Appels (D42-66) : annoncés par /api/status, donc aussi par le tableau de bord.
func TestTableauDeBordAppels(t *testing.T) {
	cfg := adminSetup(t)
	cfg.Listen, cfg.StorageMaxBytes = "127.0.0.1:0", 1<<30
	cfg.AdminListen = "127.0.0.1:0"
	cfg.TurnURLs = []string{"turn:relais.example:3478"}
	cfg.TurnSecretFile = filepath.Join(t.TempDir(), "turn")
	if err := os.WriteFile(cfg.TurnSecretFile, []byte(strings.Repeat("s", 32)), 0o400); err != nil {
		t.Fatal(err)
	}
	out := serveAdmin(t, cfg, 2)
	adm, _ := strings.CutPrefix(out[1], "SHH_ADMIN_LISTENING ")
	code, body := adminReq(t, "GET", "http://"+adm+"/api/state", jetonAdmin, "")
	var st adminui.State
	if code != 200 || json.Unmarshal([]byte(body), &st) != nil {
		t.Fatalf("état : %d %s", code, body)
	}
	if !st.Sante.RelaisTurn || !st.Sante.AppelsOfferts {
		t.Fatalf("appels attendus : %+v", st.Sante)
	}
}

// Compte actif : messages et fichiers ont chacun leur place et leurs octets, en totaux.
func TestTableauDeBordMessagerie(t *testing.T) {
	cfg := adminSetup(t)
	cfg.Listen, cfg.StorageMaxBytes = "127.0.0.1:0", 1<<30
	cfg.AdminListen = "127.0.0.1:0"
	cpt, err := setupComptes(cfg)
	if err != nil {
		t.Fatal(err)
	}
	_, err = cpt.msg.Exec(`INSERT INTO boites(boite, v, cree, dernier, rang, trou, epoque) VALUES(?1,?2,?3,?3,0,0,1);
		INSERT INTO morceaux_point(boite, epoque, i, point) VALUES(?1,1,0,?4)`,
		make([]byte, 16), make([]byte, 32), time.Now().Unix(), make([]byte, boites.TaillePoint))
	if err := errors.Join(err, cpt.msg.Close(), cpt.db.Close()); err != nil {
		t.Fatal(err)
	}
	out := serveAdmin(t, cfg, 2)
	code, body := adminReq(t, "GET", "http://"+strings.TrimPrefix(out[1], "SHH_ADMIN_LISTENING ")+"/api/state", jetonAdmin, "")
	var st adminui.State
	if code != 200 || json.Unmarshal([]byte(body), &st) != nil {
		t.Fatal(code, body)
	}
	part := cfg.StorageMaxBytes / boites.PartMessagerie
	if s := st.Stockage; s.Messages != boites.TaillePoint || s.MessagesMax != part || s.Fichiers != 0 || s.FichiersMax != cfg.StorageMaxBytes-part {
		t.Fatalf("%+v", s)
	}
}
