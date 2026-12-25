package main

import (
	"bufio"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/adminui"
	"github.com/skoow/shhdrop/server/internal/api"
	"github.com/skoow/shhdrop/server/internal/blob"
	"github.com/skoow/shhdrop/server/internal/boites"
	"github.com/skoow/shhdrop/server/internal/config"
	"github.com/skoow/shhdrop/server/internal/limits"
	"github.com/skoow/shhdrop/server/internal/share"
	"github.com/skoow/shhdrop/server/internal/store"
	"github.com/skoow/shhdrop/server/internal/usage"
)

// sondesVides : lectures du tableau de bord pour les tests sans serveur HTTP.
func sondesVides() api.Probes {
	zero := func() (int, int) { return 0, 0 }
	return api.Probes{Alert: func() bool { return false }, Usage: func() usage.Snapshot { return usage.Snapshot{} },
		Uploads: zero, Downloads: zero}
}

const jetonAdmin = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"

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
	return out
}

func cfgAdmin(dir string) config.Config {
	c := baseCfg(dir)
	c.AdminListen, c.AdminTokenHash = "127.0.0.1:0", sha256.Sum256([]byte(jetonAdmin))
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

	// Une ligne de salon existe en base : son identifiant ne doit paraître nulle part.
	s := nouveauSalonTest(t)
	insererSalon(t, dir, s)

	code, body := adminReq(t, "GET", "http://"+adm+"/api/state", jetonAdmin, "")
	if code != 200 {
		t.Fatalf("état : %d %s", code, body)
	}
	var brut any
	var st adminui.State
	if json.Unmarshal([]byte(body), &brut) != nil || json.Unmarshal([]byte(body), &st) != nil {
		t.Fatalf("JSON : %s", body)
	}
	var chaines []string
	chainesDe(brut, &chaines)
	for _, c := range chaines {
		// Seule autre chaîne : l'état de la maintenance, d'un ensemble fermé (ADMIN-4).
		if c != "" && c != "aucune" && c != "annoncee" && c != "imminente" {
			t.Errorf("chaîne inattendue dans l'état : %q", c)
		}
	}
	// Ni identifiant, ni adresse IP, ni date, ni chemin dans le texte de la réponse.
	if strings.Contains(body, s.id) || strings.Contains(body, dir) ||
		regexp.MustCompile(`\d+\.\d+\.\d+\.\d+|20\d\d-\d\d-\d\d`).MatchString(body) {
		t.Fatalf("fuite dans l'état : %s", body)
	}
	if st.Stockage.Plafond != 1<<30 || st.Stockage.Restant != 1<<30 || st.Stockage.Reserve != 1<<27 ||
		st.Stockage.DisqueLibre == 0 || st.Stockage.DisqueTotal < st.Stockage.DisqueLibre ||
		st.Sante.Gele || st.Sante.SalonActif || st.Salon != nil || st.Sante.AlerteSignalements ||
		st.Memoire.Goroutines == 0 || st.Memoire.Utilisee == 0 ||
		st.Capacite.EnvoisMax == 0 || st.Capacite.LecturesMax == 0 || st.Capacite.AppelsDisqueMax == 0 ||
		st.Capacite.PlafondSortie != share.DefaultEgressMax || st.Sante.PaiementActif || st.Sante.RelaisTurn ||
		st.Sante.AppelsOfferts || st.Sante.Maintenance != "aucune" || st.Sante.MaintenanceDebut != 0 {
		t.Fatalf("état incohérent : %+v", st)
	}
	// Historique quotidien (D42-57) : stats.db ouverte avec le tableau de bord, en 0600 ; accueil
	// présent, alertes éteintes ; 90 jours d'entiers, aucune chaîne.
	if fi, err := os.Stat(filepath.Join(dir, "stats.db")); err != nil || fi.Mode().Perm() != 0o600 {
		t.Fatalf("stats.db : %v", err)
	}
	if st.Historique == nil || st.Historique.JoursGardes != 1 || st.Historique.JoursDisque != -1 || st.Alertes.DisqueBas != adminui.DisqueBas(st.Stockage, st.Historique) {
		t.Fatalf("accueil : %+v, alertes %+v", st.Historique, st.Alertes)
	}
	code, body = adminReq(t, "GET", "http://"+adm+"/api/history", jetonAdmin, "")
	var hist adminui.Historique
	if code != 200 || json.Unmarshal([]byte(body), &hist) != nil || len(hist.Jours) != 90 ||
		hist.Jours[89].Jour != time.Now().Unix()/86400*86400 {
		t.Fatalf("historique : %d %.200s", code, body)
	}
	var brutH any
	json.Unmarshal([]byte(body), &brutH)
	var chainesH []string
	if chainesDe(brutH, &chainesH); len(chainesH) != 0 || strings.Contains(body, s.id) {
		t.Fatalf("chaînes dans l'historique : %q", chainesH)
	}
	// Versions (D42-57) : modules du binaire, sans réseau.
	if code, body := adminReq(t, "GET", "http://"+adm+"/api/versions", jetonAdmin, ""); code != 200 ||
		!strings.Contains(body, `"chemin":"modernc.org/sqlite"`) || strings.Contains(body, s.id) {
		t.Fatalf("versions : %d %.300s", code, body)
	}
	// Paiement désactivé : son onglet n'a pas de route (refus uniforme).
	if c, _ := adminReq(t, "GET", "http://"+adm+"/api/payment", jetonAdmin, ""); c != 404 {
		t.Fatalf("/api/payment sans paiement : %d", c)
	}

	// Usage : tout à zéro au départ ; une route publique inconnue ne compte rien, et les
	// compteurs ne sont pas servis par le port public (vérifié plus bas avec les autres routes).
	if st.Usage != (adminui.Usage{}) {
		t.Fatalf("usage non nul au démarrage : %+v", st.Usage)
	}

	// Gel puis dégel, comme « shhdrop admin freeze|unfreeze ».
	gele := func() bool {
		_, b := adminReq(t, "GET", "http://"+adm+"/api/state", jetonAdmin, "")
		var e adminui.State
		json.Unmarshal([]byte(b), &e)
		return e.Sante.Gele
	}
	if c, _ := adminReq(t, "POST", "http://"+adm+"/api/freeze", jetonAdmin, ""); c != 200 || !gele() {
		t.Fatal("geler")
	}
	if _, err := os.Stat(filepath.Join(dir, "frozen")); err != nil {
		t.Fatal("fichier de gel absent")
	}
	if c, _ := adminReq(t, "POST", "http://"+adm+"/api/freeze", jetonAdmin, ""); c != 200 || !gele() {
		t.Fatal("geler deux fois")
	}
	if c, _ := adminReq(t, "POST", "http://"+adm+"/api/unfreeze", jetonAdmin, ""); c != 200 || gele() {
		t.Fatal("dégeler")
	}

	// Sans jeton : rien. Sur le port public : aucune route d'administration, ni la page.
	if c, b := adminReq(t, "GET", "http://"+adm+"/api/state", "", ""); c != 404 || strings.Contains(b, "sante") {
		t.Fatalf("état sans jeton : %d", c)
	}
	for _, p := range []string{"/api/state", "/api/freeze", "/api/destroy", "/admin.js", "/admin.css"} {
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
	if _, err := os.Stat(filepath.Join(dir, "frozen")); !errors.Is(err, os.ErrNotExist) {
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

// Destruction d'un lien signalé depuis la page : partage, salon, lien de gestion refusé,
// lien inconnu ; les autres ne sont pas touchés.
func TestAdminDestroyDepuisLaPage(t *testing.T) {
	cfg, svc := adminSetup(t)
	d := adminDeps{svc: svc, db: svc.DB, start: time.Now(), lim: limits.New(time.Now), probes: sondesVides()}
	_, lien := mkLink(t, svc)
	mk(t, svc)
	if kind, err := adminDestroy(cfg, d, []byte(lien+"\n")); err != nil || kind != "partage" || count(t, svc) != 1 {
		t.Fatalf("partage : %q %v, reste %d", kind, err, count(t, svc))
	}
	// ADMIN-19 (campagne d'essais du 6 décembre) : un lien déjà supprimé par la modération répond
	// avec le jour de la suppression (pierre tombale), plus « introuvable ».
	var dm adminui.DejaModere
	if _, err := adminDestroy(cfg, d, []byte(lien)); !errors.As(err, &dm) ||
		dm.Jour != svc.Now().UTC().Format(time.DateOnly) || count(t, svc) != 1 {
		t.Fatalf("déjà détruit : %v %q", err, dm.Jour)
	}
	for _, mauvais := range []string{"", "bonjour", "https://exemple.org/", "https://exemple.org/#m" + strings.Repeat("A", 43),
		lien + "\n" + lien, "https://exemple.org/#" + strings.Repeat("A", 42)} {
		if _, err := adminDestroy(cfg, d, []byte(mauvais)); !errors.Is(err, adminui.ErrLienInvalide) {
			t.Errorf("%q : %v", mauvais, err)
		}
	}
	s, autre := nouveauSalonTest(t), nouveauSalonTest(t)
	insererSalon(t, cfg.DataDir, s)
	insererSalon(t, cfg.DataDir, autre)
	if kind, err := adminDestroy(cfg, d, []byte(s.lien)); err != nil || kind != "salon" ||
		salonLignes(t, svc.DB, s.id) != 0 || salonLignes(t, svc.DB, autre.id) != 1 {
		t.Fatalf("salon : %q %v", kind, err)
	}
	if _, err := adminDestroy(cfg, d, []byte(s.lien)); !errors.As(err, &dm) || dm.Jour != svc.Now().UTC().Format(time.DateOnly) {
		t.Fatalf("salon déjà détruit : %v", err)
	}
	// Un lien jamais vu (sans pierre tombale) reste « introuvable ».
	if _, err := adminDestroy(cfg, d, []byte(nouveauSalonTest(t).lien)); !errors.Is(err, adminui.ErrIntrouvable) {
		t.Fatalf("lien inconnu : %v", err)
	}
	if count(t, svc) != 1 {
		t.Fatal("un partage a disparu")
	}
	// D42-77 : une pierre tombale par lien détruit (partage, salon sans gestionnaire), aucune pour
	// un lien inconnu ou invalide.
	var n int
	if err := svc.DB.QueryRow(`SELECT count(*) FROM moderations`).Scan(&n); err != nil || n != 2 {
		t.Fatal("pierres tombales :", n, err)
	}
}

// Le tableau de bord montre le nombre de vidages du WAL ratés (un entier en mémoire). Un autre
// processus qui lit la base fait échouer le vidage : le compte monte ; il est nul sinon.
func TestEtatVidagesRates(t *testing.T) {
	cfg, svc := adminSetup(t)
	d := adminDeps{svc: svc, db: svc.DB, start: time.Now(), lim: limits.New(time.Now), probes: sondesVides()}
	st, err := adminState(cfg, d)
	if err != nil || st.Sante.VidagesRates != 0 {
		t.Fatal("au départ :", st.Sante.VidagesRates, err)
	}
	other, err := sql.Open("sqlite", "file:"+filepath.Join(cfg.DataDir, "shares.db")+"?_pragma=busy_timeout(5000)")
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
	if err := tx.QueryRow(`SELECT count(*) FROM shares`).Scan(&n); err != nil {
		t.Fatal(err)
	}
	mk(t, svc) // une écriture : le WAL n'est pas vide
	if err := svc.Vidage.Maintenant(); !errors.Is(err, store.ErrCheckpointBusy) {
		t.Fatal("vidage, base occupée :", err)
	}
	if st, err = adminState(cfg, d); err != nil || st.Sante.VidagesRates != 1 {
		t.Fatal("après un vidage raté :", st.Sante.VidagesRates, err)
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
		c, _ := adminReq(t, "GET", "http://"+pub+"/api/shares/meta", "", "")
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
	if st.Usage.PartagesCrees != 0 || st.Usage.ExpediteursDuJour != 0 {
		t.Fatalf("compteurs étrangers touchés : %+v", st.Usage)
	}
}

// « détruire » ne répond « salon » que si le salon est
// détruit. Un membre commence l'envoi d'une pièce pendant la destruction (la borne des appels
// disque, occupée, tient la fenêtre ouverte) : avant, la ligne du salon restait et la page
// répondait quand même « Salon détruit ».
func TestRT3SalonDetruitMalgreUnePieceDeposeePendant(t *testing.T) {
	cfg, svc := adminSetup(t)
	gate := blob.NewGate(1)
	d := adminDeps{svc: svc, db: svc.DB, gate: gate, start: time.Now(), lim: limits.New(time.Now), probes: sondesVides()}
	s := nouveauSalonTest(t)
	insererSalon(t, cfg.DataDir, s)
	p1 := share.NewID()
	if _, err := svc.DB.Exec(`INSERT INTO salon_pieces(id,salon_id,bucket,state,segments_mask) VALUES(?,?,1,'ready',x'')`, p1, s.id); err != nil {
		t.Fatal(err)
	}
	for _, f := range []string{filepath.Join("salon-pieces", p1), filepath.Join("salons", s.id)} {
		if err := os.MkdirAll(filepath.Dir(filepath.Join(cfg.DataDir, f)), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(cfg.DataDir, f), []byte("x"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	lache, pris := make(chan struct{}), make(chan struct{})
	go gate.Do(func() error { close(pris); <-lache; return nil })
	<-pris
	type res struct {
		kind string
		err  error
	}
	fin := make(chan res, 1)
	go func() { k, err := adminDestroy(cfg, d, []byte(s.lien)); fin <- res{k, err} }()
	time.Sleep(300 * time.Millisecond) // la destruction attend son tour pour effacer la première pièce
	// Dès cet instant, plus aucune requête ne voit le salon (ligne morte avant tout le reste).
	var vivant int
	if err := svc.DB.QueryRow(`SELECT count(*) FROM salons WHERE id=? AND failed_attempts<10`, s.id).Scan(&vivant); err != nil || vivant != 0 {
		t.Fatalf("pendant la destruction : ligne encore vivante (%d, %v)", vivant, err)
	}
	// Un membre du salon commence l'envoi d'une pièce : même INSERT que salon.CreerPieceID.
	p2 := share.NewID()
	if _, err := svc.DB.Exec(`INSERT INTO salon_pieces(id,salon_id,bucket,state,segments_mask) VALUES(?,?,1,'uploading',x'00')`, p2, s.id); err != nil {
		t.Fatal(err)
	}
	close(lache)
	r := <-fin
	var pieces int
	if err := svc.DB.QueryRow(`SELECT count(*) FROM salon_pieces WHERE salon_id=?`, s.id).Scan(&pieces); err != nil {
		t.Fatal(err)
	}
	lignes := salonLignes(t, svc.DB, s.id)
	if r.err == nil && r.kind == "salon" && (lignes != 0 || pieces != 0) {
		t.Fatalf("FAIBLESSE F2 : réponse « salon détruit », mais %d ligne de salon et %d pièce restent en base", lignes, pieces)
	}
	if r.err != nil || r.kind != "salon" {
		t.Fatalf("destruction : %q %v (lignes %d, pièces %d)", r.kind, r.err, lignes, pieces)
	}
}

// La destruction d'un salon depuis la page passe par le vidage regroupé (store.Vidage, demande non
// bloquante). Base lue par un autre programme : la destruction répond « salon » sans attendre,
// aucune autre requête n'attend, et le vidage raté est compté puis redemandé.
func TestRT3DestructionSalonBaseOccupee(t *testing.T) {
	cfg, svc := adminSetup(t)
	svc.Vidage = store.NewVidage(svc.DB)
	ctx, cancel := context.WithCancel(context.Background())
	vfini := make(chan struct{})
	go func() { svc.Vidage.Run(ctx); close(vfini) }()
	defer func() { cancel(); <-vfini }()
	d := adminDeps{svc: svc, db: svc.DB, start: time.Now(), lim: limits.New(time.Now), probes: sondesVides()}
	s := nouveauSalonTest(t)
	insererSalon(t, cfg.DataDir, s)
	autre, err := store.OpenExisting(filepath.Join(cfg.DataDir, "shares.db")) // « un autre programme »
	if err != nil {
		t.Fatal(err)
	}
	defer autre.Close()
	tx, err := autre.BeginTx(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	var n int
	if err := tx.QueryRow(`SELECT count(*) FROM salons`).Scan(&n); err != nil { // lecteur ouvert
		t.Fatal(err)
	}
	attente := make(chan time.Duration, 1)
	go func() {
		time.Sleep(50 * time.Millisecond)
		t0 := time.Now()
		svc.CountByState() // une requête ordinaire du serveur public
		attente <- time.Since(t0)
	}()
	t0 := time.Now()
	kind, err := adminDestroy(cfg, d, []byte(s.lien))
	dur := time.Since(t0)
	if err != nil || kind != "salon" || salonLignes(t, svc.DB, s.id) != 0 {
		t.Fatalf("FAIBLESSE F3 : destruction, base occupée : %q %v après %v (lignes : %d)", kind, err, dur, salonLignes(t, svc.DB, s.id))
	}
	if dur > time.Second {
		t.Fatalf("FAIBLESSE F3 : la destruction a tenu la base %v", dur)
	}
	if a := <-attente; a > time.Second {
		t.Fatalf("FAIBLESSE F3 : une requête ordinaire a attendu %v", a)
	}
	for fin := time.Now().Add(5 * time.Second); svc.Vidage.Rates() == 0; time.Sleep(20 * time.Millisecond) {
		if time.Now().After(fin) {
			t.Fatal("FAIBLESSE F3 : vidage raté ni compté ni redemandé")
		}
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

// Appels sans paiement (D42-66) : annoncés par /api/status, donc aussi par le tableau de bord.
func TestTableauDeBordAppelsSansPaiement(t *testing.T) {
	cfg := cfgAdmin(filepath.Join(t.TempDir(), "data"))
	cfg.Salons, cfg.SalonsMax, cfg.Origin = true, 200, origineTest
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
	if st.Sante.PaiementActif || !st.Sante.RelaisTurn || !st.Sante.AppelsOfferts {
		t.Fatalf("appels offerts attendus sans paiement : %+v", st.Sante)
	}
}

// Compte actif : la part réservée à la messagerie, même vide, compte dans la place utilisée, comme
// pour les créations (share.Service.ExtraUsed) ; les octets occupés sont dits à part, en un total.
func TestTableauDeBordMessagerie(t *testing.T) {
	cfg := cfgAdmin(filepath.Join(t.TempDir(), "data"))
	cfg.Salons, cfg.SalonsMax, cfg.Comptes, cfg.ComptesCleFile, cfg.ComptesMax = true, 10, true, cleCompteTest(t), 10
	cfg.Origin = "https://shhdrop.app"
	if err := os.MkdirAll(filepath.Join(cfg.DataDir, "blobs"), 0o700); err != nil {
		t.Fatal(err)
	}
	db, err := store.Open(filepath.Join(cfg.DataDir, "shares.db"))
	if err != nil {
		t.Fatal(err)
	}
	db.Close()
	cpt, err := setupComptes(cfg)
	if err != nil {
		t.Fatal(err)
	}
	_, err = cpt.msg.Exec(`INSERT INTO boites(boite, v, cree, dernier, rang, trou, epoque, point) VALUES(?,?,?,?,0,0,1,?)`,
		make([]byte, 16), make([]byte, 32), time.Now().Unix(), time.Now().Unix(), make([]byte, boites.TaillePoint))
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
	if s := st.Stockage; s.Messagerie != part || s.MessagerieOccupe != boites.TaillePoint || s.Utilise != part || s.Restant != cfg.StorageMaxBytes-part {
		t.Fatalf("%+v", s)
	}
}
