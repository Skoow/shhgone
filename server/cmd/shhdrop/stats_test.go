package main

import (
	"bytes"
	"context"
	"crypto"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/sha512"
	"crypto/x509"
	"database/sql"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/skoow/shhdrop/server/internal/adminui"
	"github.com/skoow/shhdrop/server/internal/annuaire"
	"github.com/skoow/shhdrop/server/internal/boites"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/compte/webauthntest"
	"github.com/skoow/shhdrop/server/internal/config"
	"github.com/skoow/shhdrop/server/internal/historique"
	"github.com/skoow/shhdrop/server/internal/segments"
	"github.com/skoow/shhdrop/server/internal/usage"
)

// Tableau de bord de bout en bout : de vraies actions sur un vrai serveur (inscription, connexion,
// récupération, suppression, messages, fichiers, appels, téléphones connectés, gel, bannissement), puis
// chaque nombre lu par la page, comparé au compte exact.

var b64 = base64.RawURLEncoding

// bancStats : le serveur, son horloge réglable et ses deux adresses.
type bancStats struct {
	t        *testing.T
	cfg      config.Config
	avance   atomic.Int64 // horloge du serveur moins l'heure vraie (ns)
	pub, adm string
	arreter  func()
	app      *ecdsa.PrivateKey
	ecriture [32]byte // d'une boîte à deux lecteurs
	lecteurs [2][32]byte
	boite    [16]byte
}

type personne struct {
	session string
	aR      []byte
	auth    *webauthntest.Authentificateur
	pk      *webauthntest.Passkey
}

// nouveauBancStats : base de presents comptes, actifs ce mois-ci, et une conversation.
func nouveauBancStats(t *testing.T, presents int) *bancStats {
	t.Helper()
	b := &bancStats{t: t, cfg: adminSetup(t)}
	b.app, _ = ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	now := time.Now().UTC()
	b.avance.Store(int64(time.Date(now.Year(), now.Month(), now.Day(), 12, 0, 0, 0, time.UTC).Sub(now))) // loin de minuit
	b.cfg.Now = func() time.Time { return time.Now().Add(time.Duration(b.avance.Load())) }
	b.cfg.Listen, b.cfg.StorageMaxBytes, b.cfg.Fichiers = "127.0.0.1:0", 1<<30, true
	b.cfg.AdminListen = "127.0.0.1:0"
	b.cfg.TurnURLs, b.cfg.TurnSecretFile = []string{"turn:relais.example:3478"}, filepath.Join(t.TempDir(), "turn")
	if err := os.WriteFile(b.cfg.TurnSecretFile, []byte(strings.Repeat("s", 32)), 0o400); err != nil {
		t.Fatal(err)
	}
	cpt, err := setupComptes(b.cfg)
	if err != nil {
		t.Fatal(err)
	}
	for i := range presents {
		inscrireTest(t, cpt.db, cpt.cles, "present"+strconv.Itoa(i))
	}
	b.ecriture, b.lecteurs = [32]byte(alea(32)), [2][32]byte{[32]byte(alea(32)), [32]byte(alea(32))}
	svc, err := boites.NewService(cpt.msg, func([]byte) error { return nil }, b.cfg.Now, 1<<30, 1<<30, nil)
	if err != nil {
		t.Fatal(err)
	}
	if b.boite, err = svc.Creer(b.ecriture, b.lecteurs[:], nil); err != nil {
		t.Fatal(err)
	}
	if err := errors.Join(cpt.msg.Close(), cpt.db.Close()); err != nil {
		t.Fatal(err)
	}
	b.demarrer()
	t.Cleanup(func() { b.arreter() })
	return b
}

func (b *bancStats) entrer() {
	b.t.Helper()
	entrerPanneau(b.t, b.cfg, func(lien string) (int, string) { return adminReq(b.t, "POST", b.adm+"/api/session", lien, "") })
}

func (b *bancStats) demarrer() {
	b.t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	pr, pw := io.Pipe()
	errc := make(chan error, 1)
	go func() { errc <- serve(ctx, b.cfg, pw); pw.Close() }()
	var l [2]string
	d := make([]byte, 0, 200)
	for un := make([]byte, 1); bytes.Count(d, []byte{'\n'}) < 2; {
		if _, err := pr.Read(un); err != nil {
			b.t.Fatal(<-errc)
		}
		d = append(d, un[0])
	}
	copy(l[:], strings.Split(string(d), "\n"))
	b.pub, b.adm = strings.TrimPrefix(l[0], "SHH_LISTENING "), "http://"+strings.TrimPrefix(l[1], "SHH_ADMIN_LISTENING ")
	go io.Copy(io.Discard, pr)
	b.entrer()
	b.arreter = func() {
		b.arreter = func() {}
		cancel()
		if err := <-errc; err != nil {
			b.t.Error(err)
		}
	}
}

func (b *bancStats) etat() (st adminui.State) {
	b.t.Helper()
	if c, corps := adminReq(b.t, "GET", b.adm+"/api/state", jetonAdmin, ""); c != 200 || json.Unmarshal([]byte(corps), &st) != nil {
		b.t.Fatal(c, corps)
	}
	return st
}

// post : corps JSON au site ; le code attendu, puis la réponse.
func (b *bancStats) post(chemin, session string, corps any, voulu int) map[string]json.RawMessage {
	b.t.Helper()
	j, _ := json.Marshal(corps)
	r, _ := http.NewRequest("POST", "http://"+b.pub+chemin, bytes.NewReader(j))
	r.Header.Set("Content-Type", "application/json")
	if session != "" {
		r.Header.Set("X-Shh-Session", session)
	}
	res, err := http.DefaultClient.Do(r)
	if err != nil {
		b.t.Fatal(err)
	}
	defer res.Body.Close()
	rep, _ := io.ReadAll(res.Body)
	if res.StatusCode != voulu {
		b.t.Fatalf("%s : %d %s, attendu %d", chemin, res.StatusCode, rep, voulu)
	}
	var m map[string]json.RawMessage
	json.Unmarshal(rep, &m)
	return m
}

func texte(m json.RawMessage) (s string) { json.Unmarshal(m, &s); return s }

// preuve : m et la preuve anti-robot, l'horloge avancée des 3 s qu'elle demande.
func (b *bancStats) preuve(m map[string]any) map[string]any {
	b.t.Helper()
	_, corps := appel(b.t, b.pub, "GET", "/api/captcha", nil)
	var c struct {
		Algorithm, Challenge, Salt, Signature string
		MaxNumber                             int64
		ShownAt                               string `json:"shown_at"`
	}
	if json.Unmarshal(corps, &c) != nil || c.Salt == "" {
		b.t.Fatalf("défi : %s", corps)
	}
	var n int64
	for ; n <= c.MaxNumber; n++ {
		if h := sha256.Sum256([]byte(c.Salt + strconv.FormatInt(n, 10))); hex.EncodeToString(h[:]) == c.Challenge {
			break
		}
	}
	p, _ := json.Marshal(map[string]any{"algorithm": c.Algorithm, "challenge": c.Challenge, "number": n, "salt": c.Salt, "signature": c.Signature})
	b.avance.Add(int64(3 * time.Second))
	m["altcha"], m["hp"], m["shown_at"] = base64.StdEncoding.EncodeToString(p), "", c.ShownAt
	return m
}

// appareil : m signé par la clé de l'appareil de test.
func (b *bancStats) appareil(m map[string]any) map[string]any {
	var defi [32]byte
	if s, ok := m["etape"].(string); ok {
		d, _ := b64.DecodeString(s)
		copy(defi[:], d)
	} else {
		defi = compte.DefiRecup(m["altcha"].(string))
	}
	pub, _ := b.app.PublicKey.Bytes()
	d := sha256.Sum256(append([]byte("shhdrop/v3/compte/appareil\x00"), defi[:]...))
	r, s, _ := ecdsa.Sign(rand.Reader, b.app, d[:])
	sig := make([]byte, 64)
	r.FillBytes(sig[:32])
	s.FillBytes(sig[32:])
	m["appareil"] = map[string]string{"cle": b64.EncodeToString(pub), "sig": b64.EncodeToString(sig)}
	return m
}

func (b *bancStats) inscrire(pseudo string) personne {
	b.t.Helper()
	d := b.post("/api/account/signup/begin", "", b.preuve(map[string]any{}), 200)
	p := personne{aR: alea(32), auth: webauthntest.Nouveau(webauthntest.ES256)}
	cred, pk, err := p.auth.Creer(d["options"], origineTest, "")
	if err != nil {
		b.t.Fatal(err)
	}
	p.pk = pk
	vr := sha256.Sum256(p.aR)
	r := b.post("/api/account/signup/finish", "", b.appareil(map[string]any{"etape": texte(d["etape"]), "credential": json.RawMessage(cred),
		"p_canon": pseudo, "pseudo": pseudo, "env": b64.EncodeToString(alea(60)), "v_r": b64.EncodeToString(vr[:]),
		"env_r": b64.EncodeToString(alea(60)), "blob_profil": b64.EncodeToString(coffreTest("SHH-PROF1")),
		"blob_prive": b64.EncodeToString(coffreTest("SHH-ACCT1")), "persistante": false, "cred_etiquette": b64.EncodeToString(alea(64))}), 201)
	p.session = texte(r["session"])
	return p
}

// connecter : rend la nouvelle session (l'ancienne se ferme).
func (b *bancStats) connecter(p personne) string {
	b.t.Helper()
	d := b.post("/api/account/signin/begin", "", map[string]any{}, 200)
	cred, err := p.auth.Obtenir(d["options"], origineTest, p.pk)
	if err != nil {
		b.t.Fatal(err)
	}
	return texte(b.post("/api/account/signin/finish", "", b.appareil(b.preuve(map[string]any{"etape": texte(d["etape"]), "credential": json.RawMessage(cred), "persistante": false})), 200)["session"])
}

func (b *bancStats) recuperer(aR []byte, voulu int) {
	b.t.Helper()
	b.post("/api/account/recovery", "", b.appareil(b.preuve(map[string]any{"a_r": b64.EncodeToString(aR), "persistante": false})), voulu)
}

// laissezPasser : 0x0E ‖ jeton pour l'émetteur, signé par la clé cle (PKCS #1) lue dans la base du serveur jetable, en
// cours dans son annonce (0x8A).
func laissezPasser(cle, annonce []byte, emetteur string) ([]byte, error) {
	sk, err := x509.ParsePKCS1PrivateKey(cle)
	if err != nil {
		return nil, err
	}
	defi := sha256.Sum256(slices.Concat([]byte{0, 2, 0, byte(len(emetteur))}, []byte(emetteur), []byte{0, 0, 0}))
	m := slices.Concat([]byte{0, 2}, alea(32), defi[:], annonce[37:69])
	h := sha512.Sum384(m)
	sig, err := rsa.SignPSS(rand.Reader, sk, crypto.SHA384, h[:], &rsa.PSSOptions{SaltLength: 48})
	return slices.Concat([]byte{0x0E}, m, sig), err
}

// lireWS : le message suivant, dont le type est attendu.
func (b *bancStats) lireWS(c *websocket.Conn, voulu byte) []byte {
	b.t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_, m, err := c.Read(ctx)
	if err != nil || m[0] != voulu {
		b.t.Fatalf("%x %v", m, err)
	}
	return m
}

func (b *bancStats) telephone() *websocket.Conn {
	b.t.Helper()
	c, _, err := websocket.Dial(context.Background(), "ws://"+b.pub+"/api/boxes/ws", &websocket.DialOptions{HTTPHeader: http.Header{"Origin": {origineTest}}})
	if err != nil {
		b.t.Fatal(err)
	}
	c.SetReadLimit(1 << 20)
	b.lireWS(c, boites.EnrBase)
	a := b.lireWS(c, boites.EnrPasses)
	db, err := sql.Open("sqlite", "file:"+filepath.Join(b.cfg.DataDir, "comptes.db")+"?mode=ro&_pragma=busy_timeout(5000)")
	if err != nil {
		b.t.Fatal(err)
	}
	defer db.Close()
	var cle []byte
	if err := db.QueryRow(`SELECT sk FROM annuaire_cles WHERE sorte=4 AND jour=?`, int64(binary.BigEndian.Uint32(a[1:]))*annuaire.PeriodePasse).Scan(&cle); err != nil {
		b.t.Fatal(err)
	}
	p, err := laissezPasser(cle, a, emetteurJetons(origineTest))
	if err != nil {
		b.t.Fatal(err)
	}
	if err := c.Write(context.Background(), websocket.MessageBinary, p); err != nil {
		b.t.Fatal(err)
	}
	b.lireWS(c, boites.EnrPasses)
	return c
}

// demande : un message du WebSocket ; sa réponse (hors trames), du type voulu.
func (b *bancStats) demande(c *websocket.Conn, voulu byte, m ...[]byte) []byte {
	b.t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := c.Write(ctx, websocket.MessageBinary, bytes.Join(m, nil)); err != nil {
		b.t.Fatal(err)
	}
	for {
		_, r, err := c.Read(ctx)
		if err != nil {
			b.t.Fatal(err)
		}
		if r[0] == boites.EnrTrame {
			continue
		}
		if r[0] != voulu {
			b.t.Fatalf("réponse %x, attendu %x", r[:min(len(r), 20)], voulu)
		}
		return r
	}
}

func (b *bancStats) segment(methode, jeton string, n int, corps []byte, voulu int) {
	b.t.Helper()
	r, _ := http.NewRequest(methode, "http://"+b.pub+"/api/boxes/files/segments/"+strconv.Itoa(n), bytes.NewReader(corps))
	r.Header.Set("Authorization", "Bearer "+jeton)
	res, err := http.DefaultClient.Do(r)
	if err != nil {
		b.t.Fatal(err)
	}
	io.Copy(io.Discard, res.Body)
	res.Body.Close()
	if res.StatusCode != voulu {
		b.t.Fatalf("segment %s : %d", methode, res.StatusCode)
	}
}

// jetonFichier : le jeton d'un 0x0A ou 0x0B.
func jetonFichier(r []byte) string {
	p := r[17:]
	return string(p[7 : 7+binary.BigEndian.Uint16(p[5:])])
}

func (b *bancStats) admin(chemin, corps string) map[string]json.RawMessage {
	b.t.Helper()
	c, r := adminReq(b.t, "POST", b.adm+chemin, jetonAdmin, corps)
	var m map[string]json.RawMessage
	if json.Unmarshal([]byte(r), &m); c != 200 {
		b.t.Fatal(chemin, c, r)
	}
	return m
}

func TestStatistiquesDeBoutEnBout(t *testing.T) {
	const presents = 12
	b := nouveauBancStats(t, presents)
	type attendu struct {
		cpt                compte.AgregatsComptes
		u                  adminui.Usage
		auj                historique.Compteurs
		mois               historique.Mois
		messages, fichiers int64
	}
	reserve := b.cfg.StorageMaxBytes / boites.PartMessagerie
	x := attendu{cpt: compte.AgregatsComptes{Comptes: presents, Actifs: presents, Passkeys: presents, PasskeysPRF: presents},
		mois: historique.Mois{Comptes: presents, Actifs: presents}}
	comparer := func(quand string) (ecarts []string) {
		st := b.etat()
		if st.Comptes == nil || *st.Comptes != x.cpt {
			ecarts = append(ecarts, fmt.Sprintf("%s : comptes\n%+v\nattendu\n%+v", quand, st.Comptes, x.cpt))
		}
		u := st.Usage
		x.u.EnvoisPic, x.u.LecturesPic = u.EnvoisPic, u.LecturesPic
		u.Telephones = x.u.Telephones // vérifié par TestTelephonesConnectes
		if u != x.u {
			ecarts = append(ecarts, fmt.Sprintf("%s : usage\n%+v\nattendu\n%+v", quand, u, x.u))
		}
		a := st.Historique.Aujourdhui
		x.auj.DisqueLibre, x.auj.PicEnvois, x.auj.PicLectures = 0, a.PicEnvois, a.PicLectures
		if a != x.auj {
			ecarts = append(ecarts, fmt.Sprintf("%s : aujourd'hui\n%+v\nattendu\n%+v", quand, a, x.auj))
		}
		x.mois.Mois = st.Historique.Mois.Mois
		if st.Historique.Mois != x.mois {
			ecarts = append(ecarts, fmt.Sprintf("%s : mois\n%+v\nattendu\n%+v", quand, st.Historique.Mois, x.mois))
		}
		if s := st.Stockage; s.Messages != x.messages || s.Fichiers != x.fichiers || s.MessagesMax != reserve || s.FichiersMax != b.cfg.StorageMaxBytes-reserve {
			ecarts = append(ecarts, fmt.Sprintf("%s : stockage %+v, attendu %d de messages, %d de fichiers", quand, s, x.messages, x.fichiers))
		}
		return ecarts
	}
	// verifier : chaque nombre exact, en 10 s au plus : les agrégats se reposent 20 fois le temps de leur lecture, plus d'une
	// seconde sur une machine chargée.
	verifier := func(quand string) {
		t.Helper()
		var ecarts []string
		for fin := time.Now().Add(10 * time.Second); time.Now().Before(fin); time.Sleep(10 * time.Millisecond) {
			if ecarts = comparer(quand); len(ecarts) == 0 {
				return
			}
		}
		t.Fatal(strings.Join(ecarts, "\n"))
	}
	verifier("au départ")

	lea, lou := b.inscrire("lea"), b.inscrire("lou")
	x.cpt.Inscriptions, x.cpt.Comptes, x.cpt.Actifs, x.cpt.Passkeys, x.cpt.PasskeysPRF = 2, presents+2, presents+2, presents+2, presents+2
	x.auj.Inscriptions, x.mois.Inscriptions, x.mois.Comptes, x.mois.Actifs = 2, 2, presents+2, presents+2
	verifier("deux inscriptions")

	lea.session = b.connecter(lea)
	b.recuperer(lou.aR, 200)
	b.recuperer(alea(32), 403)
	x.cpt.Connexions, x.cpt.Recuperations, x.cpt.EchecsConnexion = 1, 1, 1
	verifier("connexion, récupération, clé fausse")

	// Un message de deux trames, puis renvoyé tel quel : un seul envoi.
	c := b.telephone()
	defer c.CloseNow()
	id := alea(16)
	for range 2 {
		b.demande(c, boites.EnrAccuse, []byte{boites.DemDeposer}, id, b.ecriture[:], []byte{2}, trame4(), trame4())
	}
	x.mois.Depots, x.messages = 1, 2*boites.TailleTrame
	verifier("un message")

	// Un fichier d'un morceau, envoyé puis lu.
	donnerPlace(t, b.cfg)
	fic := alea(16)
	r := b.demande(c, boites.EnrResultat, []byte{boites.DemCreerFic}, fic, b.ecriture[:], b.lecteurs[0][:], []byte{0, 0, 0, 1, 1})
	b.segment("PUT", jetonFichier(r), 0, alea(segments.SegmentSize(1, 0)), 204)
	taille := segments.TotalSize(1)
	x.u.OctetsRecus, x.auj.OctetsRecus, x.mois.OctetsRecus = taille, taille, taille
	x.fichiers, x.auj.OctetsUtilises = taille, taille
	verifier("un fichier envoyé")
	r = b.demande(c, boites.EnrResultat, []byte{boites.DemOuvrirFic}, alea(16), b.boite[:], b.lecteurs[1][:], fic)
	b.segment("GET", jetonFichier(r), 0, nil, 200)
	x.u.OctetsServis, x.auj.OctetsServis = taille, taille
	verifier("un fichier lu")

	// Un appel : le lecteur est abonné, puis demande le relais.
	b.demande(c, boites.EnrAJour, []byte{boites.DemAbonner, 0, 1}, b.boite[:], b.lecteurs[1][:], make([]byte, 8))
	b.demande(c, boites.EnrResultat, []byte{boites.DemRelais}, alea(16), b.boite[:], b.lecteurs[1][:])
	x.u.IdentifiantsTurn, x.mois.IdentifiantsTurn = 1, 1
	verifier("un appel")

	// Gel des comptes : une inscription refusée (503). Gel des fichiers : refus dans l'app.
	b.admin("/api/pause", `{"fonction":"comptes","pause":true}`)
	b.admin("/api/pause", `{"fonction":"fichiers","pause":true}`)
	b.post("/api/account/signup/begin", "", b.preuve(map[string]any{}), 503)
	x.u.RefusCapacite = 1
	b.demande(c, boites.EnrRefus, []byte{boites.DemCreerFic}, alea(16), b.ecriture[:], b.lecteurs[0][:], []byte{0, 0, 0, 1, 1})
	verifier("gel")
	if s := b.etat().Sante; len(s.Pauses) != 2 || !s.FichiersActif {
		t.Fatalf("gels : %+v", s)
	}
	b.admin("/api/pause", `{"fonction":"comptes","pause":false}`)
	b.admin("/api/pause", `{"fonction":"fichiers","pause":false}`)

	// Bannissement : le compte reste compté (bloqué 7 jours) ; levé, plus rien.
	var ban compte.BanVue
	json.Unmarshal(b.admin("/api/ban", `{"pseudo":"lou","motif":2}`)["ban"], &ban)
	x.cpt.Bannis = 1
	verifier("un bannissement")
	b.admin("/api/banned/action", `{"id":"`+ban.ID+`","action":"lever"}`)
	x.cpt.Bannis = 0
	verifier("bannissement levé")

	b.post("/api/account/delete", lea.session, map[string]any{}, 200)
	x.cpt.Suppressions, x.cpt.Comptes, x.cpt.Actifs, x.cpt.Passkeys, x.cpt.PasskeysPRF = 1, presents+1, presents+1, presents+1, presents+1
	x.mois.Suppressions, x.mois.Comptes = 1, presents+1 // les actifs restent au plus haut du mois
	verifier("une suppression")

	// Redémarrage : le jour et le mois reprennent, le reste repart de zéro.
	c.CloseNow()
	b.arreter()
	b.demarrer()
	x.cpt.Inscriptions, x.cpt.Connexions, x.cpt.Recuperations, x.cpt.EchecsConnexion, x.cpt.Suppressions = 0, 0, 0, 0, 0
	x.u = adminui.Usage{Snapshot: usage.Snapshot{}}
	verifier("après un redémarrage")

	// Le mois suivant : hier et le mois fini gardent leurs totaux, le nouveau repart de zéro ; personne
	// n'est encore revenu, donc aucun actif.
	avant := b.etat().Historique
	mois := time.Unix(avant.Mois.Mois, 0).UTC().AddDate(0, 1, 0)
	b.avance.Store(int64(time.Until(mois)))
	b.entrer() // un mois plus tard, la session est finie
	x.auj = historique.Compteurs{OctetsUtilises: taille}
	x.mois = historique.Mois{Comptes: presents + 1}
	x.cpt.Actifs = -1 // moins de MinActifs
	// Le premier ménage du redémarrage, lancé en parallèle, a pu passer après le saut : les messages ont alors expiré.
	x.messages = min(x.messages, b.etat().Stockage.Messages)
	verifier("le mois suivant")
	h := b.etat().Historique
	if h.Jour != mois.Unix() || h.Mois.Mois != mois.Unix() {
		t.Fatalf("jour %d, mois %d", h.Jour, h.Mois.Mois)
	}
	_, corps := adminReq(t, "GET", b.adm+"/api/history", jetonAdmin, "")
	var hist adminui.Historique
	if json.Unmarshal([]byte(corps), &hist) != nil || len(hist.Mois) != 1 || hist.Mois[0] != avant.Mois {
		t.Fatalf("mois fini : %+v, attendu %+v", hist.Mois, avant.Mois)
	}
	var total int64
	for _, j := range hist.Jours {
		total += j.Inscriptions
	}
	if total != 2 {
		t.Fatalf("%d inscriptions dans les jours finis", total)
	}
}

// Téléphones connectés : compté à l'instant à partir de MinTelephones, jamais en dessous ; rendu à zéro
// quand ils partent.
func TestTelephonesConnectes(t *testing.T) {
	b := nouveauBancStats(t, 0)
	var cs []*websocket.Conn
	for n := 1; n <= adminui.MinTelephones+1; n++ {
		cs = append(cs, b.telephone())
		voulu := n
		if n < adminui.MinTelephones {
			voulu = -1
		}
		if v := b.etat().Usage.Telephones; v != voulu {
			t.Fatalf("%d connectés : %d", n, v)
		}
	}
	for _, c := range cs {
		c.CloseNow()
	}
	for fin := time.Now().Add(5 * time.Second); b.etat().Usage.Telephones != -1; time.Sleep(20 * time.Millisecond) {
		if time.Now().After(fin) {
			t.Fatal("téléphones partis encore comptés")
		}
	}
}

// Moins de MinActifs comptes actifs : l'appel et l'envoi d'une personne ne se datent pas sur la page.
func TestPetitsNombresEnDirect(t *testing.T) {
	b := nouveauBancStats(t, 3)
	b.etat()
	c := b.telephone()
	defer c.CloseNow()
	b.demande(c, boites.EnrAccuse, []byte{boites.DemDeposer}, alea(16), b.ecriture[:], []byte{1}, trame4())
	b.demande(c, boites.EnrAJour, []byte{boites.DemAbonner, 0, 1}, b.boite[:], b.lecteurs[1][:], make([]byte, 8))
	b.demande(c, boites.EnrResultat, []byte{boites.DemRelais}, alea(16), b.boite[:], b.lecteurs[1][:])
	lire := func() (int64, historique.Mois) { st := b.etat(); return st.Usage.IdentifiantsTurn, st.Historique.Mois }
	if n, m := lire(); n != 0 || m.IdentifiantsTurn != 0 || m.Depots != -1 || m.Actifs != -1 {
		t.Fatalf("tout de suite : %d, %+v", n, m)
	}
	b.avance.Add(int64(time.Minute))
	if n, m := lire(); n != 1 || m.IdentifiantsTurn != 1 || m.Depots != -1 {
		t.Fatalf("une minute après : %d, %+v", n, m)
	}
}
