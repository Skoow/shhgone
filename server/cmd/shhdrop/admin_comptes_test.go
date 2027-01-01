package main

import (
	"crypto/rand"
	"database/sql"
	"encoding/base64"
	"encoding/binary"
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
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/config"
	"github.com/skoow/shhdrop/server/internal/limits"
	"github.com/skoow/shhdrop/server/internal/store"
)

// Comptes : tableau de bord et ligne de commande du bannissement, branchés sur le vrai service.
// Bannissement par compte seulement (conception du compte par passkey §7.4).

func coffreTest(magic string) []byte {
	b := make([]byte, 4096+45)
	rand.Read(b)
	copy(b, magic)
	binary.BigEndian.PutUint64(b[9:], 1)
	return b
}

// inscrireTest : un compte complet (pseudo p) écrit directement dans comptes.db (ligne du compte
// et d'une passkey, comme inscription/fin ; la cérémonie WebAuthn est testée par internal/api et
// internal/compte) ; rend h.
func inscrireTest(t *testing.T, db *sql.DB, cles compte.Cles, pseudo string) [16]byte {
	t.Helper()
	var h [16]byte
	rand.Read(h[:])
	px, err := cles.EmpreinteExacte([]byte(pseudo))
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC()
	jour := now.Unix() / 86400 * 86400
	mois := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC).Unix()
	if _, err := db.Exec(`INSERT INTO comptes(h, p_exact, v_r, env_r, blob_profil, gen_profil, blob_prive,
		gen_prive, cree_jour, vu_mois) VALUES(?,?,randomblob(32),randomblob(60),?,1,?,1,?,?)`,
		h[:], px[:], coffreTest("SHH-PROF1"), coffreTest("SHH-ACCT1"), jour, mois); err != nil {
		t.Fatal(err)
	}
	cred := make([]byte, 32)
	rand.Read(cred)
	if _, err := db.Exec(`INSERT INTO passkeys(cred_id, h, cle_pub, alg, be, etiquette, ajoutee_mois)
		VALUES(?,?,randomblob(77),-7,1,NULL,?)`, cred, h[:], mois); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO enveloppes(cred_id, n, env) VALUES(?,0,randomblob(60))`, cred); err != nil {
		t.Fatal(err)
	}
	return h
}

// fixtureComptes : serveur sans écoute, service du compte branché comme par serve (setupComptes,
// brancherComptes).
type fixtureComptes struct {
	cfg config.Config
	d   adminDeps
	cpt *comptes
	h   http.Handler
}

func cleCompteTest(t *testing.T) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), "cle")
	k := make([]byte, 32)
	rand.Read(k)
	if err := os.WriteFile(p, k, 0o400); err != nil {
		t.Fatal(err)
	}
	return p
}

func nouvelleFixture(t *testing.T) *fixtureComptes { return fixtureAvec(t, func(*config.Config) {}) }

func fixtureAvec(t *testing.T, regler func(*config.Config)) *fixtureComptes {
	t.Helper()
	cfg := adminSetup(t)
	regler(&cfg)
	cpt, err := setupComptes(cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { cpt.db.Close(); cpt.msg.Close() })
	if err := brancherComptes(cfg, cpt, limits.New(time.Now), nil); err != nil {
		t.Fatal(err)
	}
	f := &fixtureComptes{cfg: cfg, cpt: cpt, d: adminDeps{presents: &adminui.Repos[compte.Presents]{}, machine: &adminui.Mesures{}, probes: sondesVides(), start: time.Now(),
		cpt: cpt.svc, annuaire: cpt.annuaire, boites: cpt.boites, vidages: []*store.Vidage{cpt.vidageComptes, cpt.vidage}}}
	f.h = adminui.New(adminConfig(cfg, f.d))
	entrerPanneau(t, cfg, func(lien string) (int, string) { return f.avec(lien, "POST", "/api/session", "") })
	return f
}

func (f *fixtureComptes) req(t *testing.T, method, path, corps string) (int, string) {
	t.Helper()
	return f.avec(jetonAdmin, method, path, corps)
}

func (f *fixtureComptes) avec(jeton, method, path, corps string) (int, string) {
	r := httptest.NewRequest(method, path, strings.NewReader(corps))
	r.RemoteAddr, r.Host = "127.0.0.1:40000", "localhost:9191"
	r.Header.Set("Authorization", "Bearer "+jeton)
	w := httptest.NewRecorder()
	f.h.ServeHTTP(w, r)
	return w.Code, w.Body.String()
}

// Bout en bout, vrais services : bannir par pseudo exact, sans signalement ; le compte ne se
// connecte plus, est effacé 7 jours après, se lève depuis la liste ; et aucune réponse ne contient un
// h, une empreinte de pseudo, un pseudo, un identifiant ou une clé de passkey.
func TestTableauDeBordComptes(t *testing.T) {
	f := nouvelleFixture(t)
	const pseudo = "zorglubien"
	h := inscrireTest(t, f.cpt.db, f.cpt.cles, pseudo)
	h2 := inscrireTest(t, f.cpt.db, f.cpt.cles, "bidulon")
	var toutes strings.Builder
	note := func(voulu, code int, corps string) string {
		t.Helper()
		if code != voulu {
			t.Fatalf("%d %s, attendu %d", code, corps, voulu)
		}
		toutes.WriteString(corps)
		return corps
	}
	req := func(voulu int, method, path, corps string) string {
		t.Helper()
		code, c := f.req(t, method, path, corps)
		return note(voulu, code, c)
	}
	req(200, "GET", "/api/state", "")
	// Valeurs à chercher dans les réponses, lues avant le bannissement.
	var vr, pe, cred, pub []byte
	f.cpt.db.QueryRow(`SELECT v_r, p_exact FROM comptes WHERE h=?`, h[:]).Scan(&vr, &pe)
	f.cpt.db.QueryRow(`SELECT cred_id, cle_pub FROM passkeys WHERE h=?`, h[:]).Scan(&cred, &pub)
	var res struct {
		Ban *compte.BanVue `json:"ban"`
	}
	if c := req(200, "POST", "/api/ban", `{"pseudo":"`+pseudo+`","motif":2}`); json.Unmarshal([]byte(c), &res) != nil ||
		res.Ban == nil || res.Ban.Motif != 2 || res.Ban.ID == "" {
		t.Fatal(c)
	}
	// Bloqué tout de suite : le pseudo ne désigne plus un compte actif, et l'autre compte n'est pas touché.
	if _, err := f.cpt.svc.CompteDe([]byte(pseudo)); !errors.Is(err, compte.ErrEtape) {
		t.Fatal("compte banni encore actif :", err)
	}
	if v, err := f.cpt.svc.CompteDe([]byte("bidulon")); err != nil || v != h2 {
		t.Fatal("autre compte touché :", err)
	}
	refus := req(200, "POST", "/api/ban", `{"pseudo":"`+pseudo+`","motif":2}`)
	if c := req(200, "POST", "/api/ban", `{"pseudo":"inconnue","motif":2}`); c != refus {
		t.Fatal("réponses différentes :", refus, c)
	}
	// Ni par lien, ni par adresse, ni par recherche.
	req(400, "POST", "/api/ban", `{"lien":"https://shhgone.com/#c`+strings.Repeat("A", 43)+`","motif":10}`)
	req(400, "POST", "/api/ban", `{"email":"inconnue@exemple.fr","motif":8}`)
	req(400, "POST", "/api/ban", `{"pseudo":"inconnue@exemple.fr","motif":8}`)
	inconnue := req(404, "GET", "/api/inconnue", "")
	for _, p := range []string{"/api/banned/search", "/api/reports", "/api/rooms/action", "/api/destroy", "/api/payment"} {
		if c := req(404, "POST", p, `{}`); c != inconnue {
			t.Fatal("ancienne route encore servie :", p, c)
		}
	}
	var liste struct {
		Bannis []compte.BanVue `json:"bannis"`
		Total  int             `json:"total"`
	}
	if l := req(200, "POST", "/api/banned", `{"page":0}`); json.Unmarshal([]byte(l), &liste) != nil || liste.Total != 1 {
		t.Fatal(l)
	}
	req(200, "POST", "/api/banned/action", `{"id":"`+liste.Bannis[0].ID+`","action":"lever"}`)
	if v, err := f.cpt.svc.CompteDe([]byte(pseudo)); err != nil || v != h {
		t.Fatal("compte non rendu :", err)
	}
	// Banni de nouveau, puis effacé après le délai.
	req(200, "POST", "/api/ban", `{"pseudo":"`+pseudo+`","motif":1}`)
	if _, err := f.cpt.svc.Effacer(time.Now().Add((compte.BlocageJours + 1) * 24 * time.Hour)); err != nil {
		t.Fatal(err)
	}
	if n := lignesCompte(t, f.cpt.db, h); n != 0 {
		t.Fatal("lignes du compte banni gardées :", n)
	}
	req(200, "GET", "/api/state", "")
	if e := req(200, "GET", "/api/state", ""); !strings.Contains(e, `"comptes_actif":true`) {
		t.Fatal("la page ne saura pas montrer les comptes :", e)
	}
	// Fouille : rien qui désigne une personne.
	tout := strings.ToLower(toutes.String())
	interdits := []string{pseudo, "bidulon"}
	for _, b := range [][]byte{h[:], h2[:], vr, pe, cred, pub} {
		if len(b) == 0 {
			t.Fatal("valeur de fouille vide")
		}
		interdits = append(interdits, hex.EncodeToString(b), strings.ToLower(base64.StdEncoding.EncodeToString(b)),
			strings.ToLower(base64.RawURLEncoding.EncodeToString(b)))
	}
	for _, x := range interdits {
		if strings.Contains(tout, x) {
			t.Errorf("une réponse contient %q", x)
		}
	}
}

// Signalements, vrais services : bannir depuis la modération bannit le compte, catégorie du motif, et vide la liste ; fermés
// (par défaut), les routes n'existent pas.
func TestTableauDeBordModeration(t *testing.T) {
	if code, _ := nouvelleFixture(t).req(t, "POST", "/api/limited", `{"vue":"a_decider"}`); code != 404 {
		t.Fatal("ouverts par défaut", code)
	}
	f := fixtureAvec(t, func(c *config.Config) { c.Signalements = true })
	h := inscrireTest(t, f.cpt.db, f.cpt.cles, "zorglubien")
	jour := time.Now().Unix() / 86400 * 86400
	if _, err := f.cpt.db.Exec(`INSERT INTO blocages(n, id, rang, niveau, motif, debut_jour, fin, etat) VALUES(9, ?, 1, 0, 4, ?, 0, 1)`, h[:], jour); err != nil {
		t.Fatal(err)
	}
	if _, c := f.req(t, "POST", "/api/limited", `{"vue":"a_decider"}`); !strings.Contains(c, `"n":9,"nom":"","compte":true`) || !strings.Contains(c, `"total":1`) {
		t.Fatal(c)
	}
	if code, c := f.req(t, "POST", "/api/limited/action", `{"n":9,"action":"bannir"}`); code != 200 || c != `{"ok":true}` {
		t.Fatal(code, c)
	}
	var motif int
	if err := f.cpt.db.QueryRow(`SELECT motif FROM bannis WHERE h=?`, h[:]).Scan(&motif); err != nil || motif != 3 {
		t.Fatal(motif, err)
	}
	// Le numéro reçu par e-mail, tapé à la main, ouvre le dossier.
	l, _, err := f.cpt.svc.ListeBans(0)
	if err != nil || len(l) != 1 {
		t.Fatal(l, err)
	}
	if _, c := f.req(t, "POST", "/api/banned", `{"id":" `+strings.ToLower(strings.ReplaceAll(l[0].ID[2:], "-", " "))+`"}`); !strings.Contains(c, l[0].ID) ||
		!strings.Contains(c, `"dossier":{"n":9,"nom":"","compte":true`) {
		t.Fatal(c)
	}
	if _, c := f.req(t, "POST", "/api/limited/action", `{"n":9,"action":"bannir"}`); c != `{"introuvable":true}` {
		t.Fatal("banni deux fois", c)
	}
	if _, c := f.req(t, "POST", "/api/limited", `{"vue":"a_decider"}`); c != `{"gens":[],"total":0}` {
		t.Fatal(c)
	}
}

// Moments publics, vrais services : la liste, et rien d'ouvert par défaut, même avec les signalements.
func TestTableauDeBordMoments(t *testing.T) {
	if code, _ := fixtureAvec(t, func(c *config.Config) { c.Signalements = true }).req(t, "POST", "/api/moments", `{}`); code != 404 {
		t.Fatal("ouverts par défaut", code)
	}
	f := fixtureAvec(t, func(c *config.Config) { c.Signalements, c.Moments = true, true })
	if code, c := f.req(t, "POST", "/api/moments", `{}`); code != 200 || c != `{"moments":[],"total":0}` {
		t.Fatal(code, c)
	}
	if _, c := f.req(t, "GET", "/api/state", ""); !strings.Contains(c, `"en_cours":0,"moments":0}`) {
		t.Fatal(c)
	}
}

// Comptes désactivés (SHH_COMPTES=0) : les routes du compte répondent comme une route
// inconnue.
func TestTableauDeBordSansComptes(t *testing.T) {
	f := nouvelleFixture(t)
	f.d.cpt = nil
	f.h = adminui.New(adminConfig(f.cfg, f.d))
	ref, _ := f.req(t, "GET", "/api/inconnue", "")
	for _, p := range [][2]string{{"POST", "/api/banned"}, {"POST", "/api/ban"}} {
		if code, _ := f.req(t, p[0], p[1], `{}`); code != ref {
			t.Errorf("%s : %d", p[1], code)
		}
	}
	if _, e := f.req(t, "GET", "/api/state", ""); !strings.Contains(e, `"comptes_actif":false`) {
		t.Fatal(e)
	}
}

// Ligne de commande : « shhdrop admin bannir - » lit le pseudo sur l'entrée standard (jamais en
// argument) et ne le réaffiche pas : seulement l'identifiant B-… ; compte bloqué 7 jours puis effacé
// par le serveur (D42-167) ; « bannis liste|lever <B-…> » (levée : correction d'une erreur).
func TestAdminBannirStdin(t *testing.T) {
	cfg := adminSetup(t)
	cles, err := compte.LireCles(cfg.ComptesCleFile)
	if err != nil {
		t.Fatal(err)
	}
	cdb, err := compte.OuvrirBase(filepath.Join(cfg.DataDir, "comptes.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer cdb.Close() // le serveur en marche tient aussi la base
	h := inscrireTest(t, cdb, cles, "zorglubien")
	code, out, errOut := runIn(cfg, "zorglubien\n", "bannir", "-", "--motif", "6")
	if code != 0 || !strings.Contains(out, "B-") || !strings.Contains(out, "motif 6") || !strings.Contains(out, "compte bloqué, effacé le 20") {
		t.Fatal(code, out, errOut)
	}
	if strings.Contains(out+errOut, "zorglubien") {
		t.Fatal("la sortie reprend le pseudo")
	}
	if n := lignesCompte(t, cdb, h); n == 0 {
		t.Fatal("compte bloqué déjà effacé")
	}
	// Déjà banni, ou inconnu : même réponse.
	for _, p := range []string{"zorglubien", "personne"} {
		if code, out, errOut := runIn(cfg, p+"\n", "bannir", "-"); code != 1 || out != "" || !strings.Contains(errOut, "introuvable") || strings.Contains(errOut, p) {
			t.Fatal(code, out, errOut)
		}
	}
	// Ni adresse, ni lien, ni vide, ni plusieurs lignes, ni trop long : erreur d'usage, rien n'est fait.
	for _, in := range []string{"", "\n", " Lea@Exemple.fr \n", "https://shhgone.com/#c" + strings.Repeat("A", 43), "abcd\nabcd\n",
		strings.Repeat("a", maxSaisie+1)} {
		if code, out, errOut := runIn(cfg, in, "bannir", "-"); code != 2 || out != "" || strings.Contains(strings.ToLower(errOut), "lea@") {
			t.Fatalf("%.30q : %d %q %q", in, code, out, errOut)
		}
	}
	code, out, _ = run(cfg, "bannis", "liste")
	if code != 0 || strings.Count("\n"+out, "\nB-") != 1 {
		t.Fatal(code, out)
	}
	id := out[:17]
	if code, out, errOut := run(cfg, "bannis", "lever", id); code != 0 || !strings.Contains(out, "avant :") || !strings.Contains(out, "compte rendu") {
		t.Fatal(code, out, errOut)
	}
	if code, _, errOut := run(cfg, "bannis", "lever", id); code != 1 || !strings.Contains(errOut, "introuvable") {
		t.Fatal("levée deux fois :", code, errOut)
	}
	for _, args := range [][]string{{"bannir", "zorglubien"}, {"bannir", "-", "--duree", "365"}, {"bannir", "-", "--motif", "0"},
		{"bannis"}, {"bannis", "lever"}, {"bannis", "effacer", id}, {"bannis", "suspendre", id}, {"bannis", "echeance", id, "2030-01-01"},
		{"bannis", "liste", "actifs"}} {
		if code, _, errOut := runIn(cfg, "zorglubien\n", args...); code != 2 || strings.Contains(errOut, "zorglubien") {
			t.Errorf("%v : %d %q", args, code, errOut)
		}
	}
	// Sans SHH_COMPTES : refus d'usage, rien d'ouvert.
	cfg.Comptes = false
	if code, _, errOut := runIn(cfg, "zorglubien\n", "bannir", "-"); code != 2 || !strings.Contains(errOut, "SHH_COMPTES") {
		t.Fatal(code, errOut)
	}
}

// lignesCompte : lignes du compte h dans toutes les tables qui ont une colonne h, sauf les bannis.
func lignesCompte(t *testing.T, db *sql.DB, h [16]byte) int {
	t.Helper()
	n := 0
	rows, err := db.Query(`SELECT m.name FROM sqlite_master m JOIN pragma_table_info(m.name) c
		WHERE m.type='table' AND c.name='h' AND m.name<>'bannis'`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var tables []string
	for rows.Next() {
		var nom string
		if err := rows.Scan(&nom); err != nil {
			t.Fatal(err)
		}
		tables = append(tables, nom)
	}
	if err := rows.Err(); err != nil || len(tables) < 6 {
		t.Fatal("tables du compte :", tables, err)
	}
	for _, table := range tables {
		var k int
		if err := db.QueryRow(`SELECT count(*) FROM `+table+` WHERE h=?`, h[:]).Scan(&k); err != nil {
			t.Fatal(err)
		}
		n += k
	}
	return n
}
