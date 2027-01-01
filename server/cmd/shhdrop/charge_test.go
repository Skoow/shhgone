//go:build charge

package main

import (
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"database/sql"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	mrand "math/rand/v2"
	"net"
	"net/http"
	_ "net/http/pprof"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/cloudflare/circl/blindsign/blindrsa"
	"github.com/coder/websocket"

	"github.com/skoow/shhdrop/server/internal/adminui"
	"github.com/skoow/shhdrop/server/internal/annuaire"
	"github.com/skoow/shhdrop/server/internal/boites"
	"github.com/skoow/shhdrop/server/internal/captcha"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/compte/webauthntest"
	"github.com/skoow/shhdrop/server/internal/privacypass"
	"github.com/skoow/shhdrop/server/internal/segments"
)

// Essai de charge (docs/suivi/2026-12-30-essai-de-charge.md) : toutes les tâches du serveur à la fois, par
// paliers, contre un serveur jetable lancé ici, sur ses propres cœurs. Jamais contre un autre.
//
//	go test -tags charge -c -o /tmp/charge ./cmd/shhdrop && CHARGE_DIR=/tmp/essai /tmp/charge -test.run '^TestCharge$' -test.v -test.timeout 0
//
// Les limites par adresse et par compte restent celles de la production : chaque téléphone simulé a son /48
// (X-Shh-Client-IP, comme derrière Caddy).

func reglage(nom string, defaut int) int {
	if n, err := strconv.Atoi(os.Getenv(nom)); err == nil {
		return n
	}
	return defaut
}

var (
	nbTel     = reglage("CHARGE_TEL", 4000)      // téléphones connectés
	nbConv    = reglage("CHARGE_CONV", 10)       // conversations de chacun
	nbComptes = reglage("CHARGE_COMPTES", 20000) // comptes, tous « trouvables »
	duree     = time.Duration(reglage("CHARGE_DUREE", 30)) * time.Second
	enc       = base64.RawURLEncoding
)

const origineCharge = "https://essai.test"

// TestServeurDeCharge : le serveur, dans un processus à part, avec pprof et GET /mesure sur CHARGE_PPROF.
func TestServeurDeCharge(t *testing.T) {
	adr := os.Getenv("CHARGE_PPROF")
	if adr == "" {
		t.Skip("lancé par TestCharge")
	}
	runtime.SetMutexProfileFraction(reglage("CHARGE_MUTEX", 0))
	runtime.SetBlockProfileRate(reglage("CHARGE_BLOCK", 0))
	http.HandleFunc("/mesure", func(w http.ResponseWriter, _ *http.Request) {
		var m runtime.MemStats
		runtime.ReadMemStats(&m)
		fmt.Fprint(w, runtime.NumGoroutine(), m.HeapInuse>>20, m.PauseTotalNs/1000)
	})
	go http.ListenAndServe(adr, nil)
	if c := runCmd([]string{"shhdrop", "serve"}, os.Stdout, os.Stderr); c != 0 {
		t.Fatal(c)
	}
}

func empreinte(prefixe string, b []byte) []byte {
	h := sha256.Sum256(append([]byte(prefixe), b...))
	return h[:]
}

func graine(sorte string, n int) []byte { return empreinte(sorte, []byte(strconv.Itoa(n))) }

func pseudoN(i int) string { return fmt.Sprintf("%c%c%cx%d", 'a'+i%23, 'a'+i/23%23, 'a'+i/529%23, i) }

func boiteDe(i int) []byte {
	return empreinte("shhgone/v1/boite/id", empreinte("shhgone/v1/boite/verif", graine("ecriture", i)))[:16]
}

func octetsDe(magie string, gen uint64, n int) []byte {
	b := alea(n)
	copy(b, magie)
	binary.BigEndian.PutUint64(b[9:], gen)
	return b
}

// preparer : les deux bases remplies, écrites une fois dans CHARGE_DIR/modele.
func preparer(t *testing.T, dir string, cle []byte) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	f := filepath.Join(dir, "..", "cle")
	os.WriteFile(f, cle, 0o400)
	cles, err := compte.LireCles(f)
	if err != nil {
		t.Fatal(err)
	}
	remplir := func(db *sql.DB, err error, n int, f func(ex func(string, ...any), i int)) {
		if err != nil {
			t.Fatal(err)
		}
		defer db.Close()
		db.Exec("PRAGMA synchronous=OFF")
		for i := 0; i < n; {
			tx, _ := db.Begin()
			for ; i < n; i++ {
				f(func(q string, a ...any) {
					if _, err := tx.Exec(q, a...); err != nil {
						t.Fatal(err)
					}
				}, i)
				if i%1000 == 999 {
					i++
					break
				}
			}
			tx.Commit()
		}
		db.Exec("PRAGMA wal_checkpoint(TRUNCATE)")
	}
	jour := time.Now().Unix() / 86400 * 86400
	an, mo, _ := time.Now().UTC().Date()
	mois := time.Date(an, mo, 1, 0, 0, 0, 0, time.UTC).Unix()
	db, err := compte.OuvrirBase(filepath.Join(dir, "comptes.db"))
	remplir(db, err, nbComptes, func(ex func(string, ...any), i int) {
		h, p := graine("h", i)[:16], pseudoN(i)
		px, _ := cles.EmpreinteExacte([]byte(p))
		ex(`INSERT INTO comptes(rowid, h, p_exact, v_r, env_r, blob_profil, gen_profil, blob_prive, gen_prive, cree_jour, vu_mois) VALUES(random(),?,?,?,?,?,1,?,1,?,?)`,
			h, px[:], alea(32), alea(60), octetsDe("SHH-PROF1", 1, 4096+45), octetsDe("SHH-ACCT1", 1, 16384+45), jour, mois)
		ex(`INSERT INTO sessions(t_v, h, cree_mois, expire_jour, persistante, site) VALUES(?,?,?,?,1,0)`, empreinte("", graine("session", i)), h, mois, jour+30*86400)
		ex(`INSERT INTO annuaire(id, h, cle_recherche, ik, cle_demandes, cert_cle, boite, jour_cle, pseudo_affiche, canon) VALUES(?1,?1,?2,?3,?4,?5,?6,?7,?8,?8)`,
			h, px[:], alea(32), alea(annuaire.TailleCleDemandes), alea(64), empreinte(annuaire.EtiquetteBoite, graine("sboite", i))[:16], jour, p)
		for n := range 2 {
			ex(`INSERT INTO kp(id, n, kp, dernier_recours) VALUES(?,?,?,?)`, h, n, alea(2780), n)
		}
	})
	db, err = boites.OuvrirBase(filepath.Join(dir, "messagerie.db"))
	remplir(db, err, nbTel*nbConv/2, func(ex func(string, ...any), i int) {
		p := octetsDe("SHP1", 0, boites.TaillePoint)
		binary.BigEndian.PutUint64(p[4:], 1)
		ex(`INSERT INTO boites(rowid, boite, v, cree, dernier, rang, trou, epoque) VALUES(random(),?,?,?,?,0,0,1)`, boiteDe(i),
			empreinte("shhgone/v1/boite/verif", graine("ecriture", i)), jour/86400, jour/86400)
		ex(`INSERT INTO morceaux_point(rowid, boite, epoque, i, point) VALUES(random(),?,1,0,?)`, boiteDe(i), p)
		for _, x := range []string{"a", "b"} {
			ex(`INSERT INTO lecteurs(boite, l, curseur) VALUES(?,?,0)`, boiteDe(i), empreinte("shhgone/v1/boite/lecteur", graine(x, i)))
		}
	})
}

// cible : processus du serveur, sur les cœurs CHARGE_COEURS.
type cible struct {
	adr, admin, pprof string
	cmd               *exec.Cmd
	data              string
	session           string // du panneau
}

func (s *cible) entrer(t *testing.T, lien string) {
	q, _ := http.NewRequest("POST", "http://"+s.admin+"/api/session", nil)
	q.Header.Set("Authorization", "Bearer "+lien)
	r, err := http.DefaultClient.Do(q)
	if err != nil {
		t.Fatal(err)
	}
	defer r.Body.Close()
	var x struct{ Session string }
	if json.NewDecoder(r.Body).Decode(&x) != nil || x.Session == "" {
		t.Fatal("panneau : ", r.Status)
	}
	s.session = x.Session
}

func portLibre() string {
	l, _ := net.Listen("tcp", "127.0.0.1:0")
	defer l.Close()
	return l.Addr().String()
}

func lancer(t *testing.T) *cible {
	racine := os.Getenv("CHARGE_DIR")
	if racine == "" {
		t.Skip("CHARGE_DIR absent")
	}
	cle, _ := os.ReadFile(filepath.Join(racine, "cle"))
	if len(cle) != 32 {
		cle = alea(32)
	}
	modele := filepath.Join(racine, fmt.Sprintf("modele-%d-%d-%d", nbTel, nbConv, nbComptes))
	if _, err := os.Stat(modele); err != nil {
		preparer(t, modele+".tmp", cle)
		os.Rename(modele+".tmp", modele)
	}
	s := &cible{data: filepath.Join(racine, "data"), adr: portLibre(), admin: portLibre(), pprof: portLibre()}
	os.RemoveAll(s.data)
	if b, err := exec.Command("cp", "-r", modele, s.data).CombinedOutput(); err != nil {
		t.Fatal(string(b))
	}
	turn := filepath.Join(racine, "turn")
	os.WriteFile(turn, []byte(hex.EncodeToString(alea(32))), 0o400)
	lien, err := (&adminui.Acces{Dir: s.data}).Lien(7, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	coeurs := os.Getenv("CHARGE_COEURS")
	if coeurs == "" {
		coeurs = "0,1"
	}
	arg := append(strings.Fields(os.Getenv("CHARGE_DEVANT")), "taskset", "-c", coeurs, os.Args[0], "-test.run", "^TestServeurDeCharge$", "-test.timeout", "0")
	s.cmd = exec.Command(arg[0], arg[1:]...)
	s.cmd.Env = append(os.Environ(), "CHARGE_PPROF="+s.pprof, "SHH_DATA_DIR="+s.data, "SHH_LISTEN="+s.adr, "SHH_ORIGIN="+origineCharge,
		"SHH_BEHIND_PROXY=1", "SHH_TRUSTED_PROXY=127.0.0.0/8", "SHH_COMPTES=1", "SHH_COMPTES_CLE_FILE="+filepath.Join(racine, "cle"),
		"SHH_COMPTES_JOUR=100000", "SHH_FICHIERS=1", "SHH_STORAGE_MAX=8000000000", "SHH_ADMIN_LISTEN="+s.admin,
		"SHH_TURN_URLS=turn:essai.test:3478", "SHH_TURN_SECRET_FILE="+turn)
	s.cmd.Stderr = os.Stderr
	s.cmd.Stdout = os.Stderr
	if err := s.cmd.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		s.cmd.Process.Signal(os.Interrupt)
		s.cmd.Wait()
	})
	for range 600 {
		if c, err := net.Dial("tcp", s.adr); err == nil {
			c.Close()
			s.entrer(t, lien)
			return s
		}
		time.Sleep(100 * time.Millisecond)
	}
	t.Fatal("serveur absent")
	return nil
}

// releve : temps de processeur du serveur et du générateur (secondes), mémoire (Mio), descripteurs, goroutines,
// tas (Mio).
type releve struct {
	cpu, moi             float64
	rss, fd, gor, tas    int
	debut                time.Time
	pauses, wal, bloqueS int
}

func cpuDe(pid string) float64 {
	b, _ := os.ReadFile("/proc/" + pid + "/stat")
	_, r, _ := strings.Cut(string(b), ") ")
	f := strings.Fields(r)
	if len(f) < 13 {
		return 0
	}
	u, _ := strconv.Atoi(f[11])
	k, _ := strconv.Atoi(f[12])
	return float64(u+k) / 100
}

func (s *cible) relever() (r releve) {
	pid := strconv.Itoa(s.cmd.Process.Pid) // taskset se remplace par le serveur
	r.cpu, r.moi, r.debut = cpuDe(pid), cpuDe("self"), time.Now()
	b, _ := os.ReadFile("/proc/" + pid + "/status")
	if _, x, ok := strings.Cut(string(b), "VmRSS:"); ok {
		fmt.Sscan(x, &r.rss)
		r.rss >>= 10
	}
	es, _ := os.ReadDir("/proc/" + pid + "/fd")
	r.fd = len(es)
	if fi, err := os.Stat(filepath.Join(s.data, "messagerie.db-wal")); err == nil {
		r.wal = int(fi.Size() >> 20)
	}
	if w, err := http.Get("http://" + s.pprof + "/mesure"); err == nil {
		fmt.Fscan(w.Body, &r.gor, &r.tas, &r.pauses)
		w.Body.Close()
	}
	return r
}

func (s *cible) profil(nom, chemin string) {
	if d := os.Getenv("CHARGE_PROFILS"); d != "" {
		if w, err := http.Get("http://" + s.pprof + "/debug/pprof/" + chemin); err == nil {
			f, _ := os.Create(filepath.Join(d, nom))
			io.Copy(f, w.Body)
			f.Close()
			w.Body.Close()
		}
	}
}

// mesures : latences par tâche depuis l'heure prévue de la requête (et non son départ : l'attente compte).
type mesures struct {
	mu  sync.Mutex
	lat map[string][]time.Duration
	err map[string]int
}

func (m *mesures) noter(tache string, prevu time.Time, err error) {
	d := time.Since(prevu)
	m.mu.Lock()
	defer m.mu.Unlock()
	if err != nil {
		if m.err[tache+" : "+err.Error()]++; len(m.err) > 200 {
			m.err = map[string]int{"trop d'erreurs différentes": 1}
		}
		return
	}
	m.lat[tache] = append(m.lat[tache], d)
}

func (m *mesures) vider() (map[string][]time.Duration, map[string]int) {
	m.mu.Lock()
	defer m.mu.Unlock()
	l, e := m.lat, m.err
	m.lat, m.err = map[string][]time.Duration{}, map[string]int{}
	return l, e
}

func ms(d time.Duration) string { return fmt.Sprintf("%.1f", float64(d)/1e6) }

func (m *mesures) tableau(s *cible, titre string, avant releve) {
	r := s.relever()
	l, e := m.vider()
	t := r.debut.Sub(avant.debut).Seconds()
	fmt.Printf("\n## %s (%.0f s)\nserveur %.0f %% d'un cœur, générateur %.0f %% ; mémoire %d Mio (tas %d), %d goroutines, %d descripteurs, journal %d Mio\n",
		titre, t, 100*(r.cpu-avant.cpu)/t, 100*(r.moi-avant.moi)/t, r.rss, r.tas, r.gor, r.fd, r.wal)
	var ts []string
	for k := range l {
		ts = append(ts, k)
	}
	slices.Sort(ts)
	fmt.Println("| tâche | par s | p50 ms | p95 | p99 | max |\n|---|---:|---:|---:|---:|---:|")
	for _, k := range ts {
		v := l[k]
		slices.Sort(v)
		q := func(p int) string { return ms(v[min(len(v)-1, len(v)*p/100)]) }
		fmt.Printf("| %s | %.1f | %s | %s | %s | %s |\n", k, float64(len(v))/t, q(50), q(95), q(99), ms(v[len(v)-1]))
	}
	for k, n := range e {
		fmt.Printf("ERREUR %s : %d\n", k, n)
	}
}

// banc : le générateur.
type banc struct {
	*mesures
	s                  *cible
	http               *http.Client
	tels               []*tel
	attentes           sync.Map // identifiant de requête → chan []byte
	recherche, demande chan string
	fenetres           chan string
}

func ipDe(n int) string  { return fmt.Sprintf("2a01:%x:%x::1", n>>16+1, n&0xffff) }
func ipAuHasard() string { return fmt.Sprintf("2a02:%x:%x::1", mrand.IntN(1<<16), mrand.IntN(1<<16)) }

func nouveauBanc(s *cible) *banc {
	b := &banc{mesures: &mesures{lat: map[string][]time.Duration{}, err: map[string]int{}}, s: s,
		http:      &http.Client{Timeout: 60 * time.Second, Transport: &http.Transport{MaxIdleConnsPerHost: 2000, DialContext: composer}},
		recherche: make(chan string, 1<<16), demande: make(chan string, 1<<16), fenetres: make(chan string, 1<<16)}
	return b
}

// composer : adresses de la boucle locale au hasard, sinon les ports d'une seule manqueraient.
func composer(ctx context.Context, reseau, adr string) (net.Conn, error) {
	d := net.Dialer{Timeout: 30 * time.Second, LocalAddr: &net.TCPAddr{IP: net.IPv4(127, 0, 0, byte(2+mrand.IntN(200)))}}
	return d.DialContext(ctx, reseau, adr)
}

// appeler : une requête de l'API ; autre code que 2xx : erreur.
func (b *banc) appeler(ip, methode, chemin string, h map[string]string, corps any) (map[string]any, error) {
	var r io.Reader
	switch c := corps.(type) {
	case nil:
	case []byte:
		r = bytes.NewReader(c)
	default:
		j, _ := json.Marshal(c)
		r = bytes.NewReader(j)
	}
	q, _ := http.NewRequest(methode, "http://"+b.s.adr+chemin, r)
	q.Header.Set("X-Shh-Client-IP", ip)
	if _, brut := corps.([]byte); !brut && corps != nil {
		q.Header.Set("Content-Type", "application/json")
	}
	for k, v := range h {
		q.Header.Set(k, v)
	}
	w, err := b.http.Do(q)
	if err != nil {
		return nil, errors.New("réseau")
	}
	defer w.Body.Close()
	x, err := io.ReadAll(w.Body)
	if err != nil {
		return nil, errors.New("réponse coupée")
	}
	var m map[string]any
	json.Unmarshal(x, &m)
	if w.StatusCode/100 != 2 {
		return m, fmt.Errorf("%s %d %v", chemin[:min(len(chemin), 24)], w.StatusCode, m["error"])
	}
	return m, nil
}

func session(i int) map[string]string {
	return map[string]string{"X-Shh-Session": enc.EncodeToString(graine("session", i))}
}

// tel : un téléphone connecté, abonné à ses conversations ; il acquitte chaque trame reçue.
type tel struct {
	b      *banc
	n      int
	mu     sync.Mutex // écritures
	co     sync.Mutex // connexions
	ws     *websocket.Conn
	passe  []byte        // laissez-passer des boîtes, gardé d'une connexion à l'autre
	finP   time.Time     // sa fin
	pret   chan struct{} // toutes ses conversations à jour
	muet   bool          // ne lit plus après l'abonnement
	vivant atomic.Bool
}

// conv : la k-ième conversation du téléphone n, et sa lettre de lecteur. Chaque boîte joint 2i et 2i+1.
func (x *tel) conv(k int) (int, string) { return x.n/2*nbConv + k, []string{"a", "b"}[x.n%2] }

func (x *tel) envoyer(b []byte) error {
	x.mu.Lock()
	defer x.mu.Unlock()
	if x.ws == nil {
		return errors.New("déconnecté")
	}
	ctx, fin := context.WithTimeout(context.Background(), 20*time.Second)
	defer fin()
	if x.ws.Write(ctx, websocket.MessageBinary, b) != nil {
		return errors.New("écriture")
	}
	return nil
}

// prendrePasse : un lot de laissez-passer du compte n ; le premier sert.
func (x *tel) prendrePasse() error {
	debut, ip := time.Now(), ipDe(x.n)
	r, err := x.b.appeler(ip, "POST", "/api/directory/passes", session(x.n), map[string]any{"periode": 0, "requetes": []string{}})
	if err != nil {
		return err
	}
	reqs, finir, err := aveugler(r["cles"].([]any)[0].(string), annuaire.LotPasses)
	if err != nil {
		return err
	}
	if r, err = x.b.appeler(ip, "POST", "/api/directory/passes", session(x.n), map[string]any{"periode": r["periode"], "requetes": reqs}); err != nil {
		return err
	}
	x.b.noter("laissez-passer : 6 signés", debut, nil)
	l, err := finir(r["signatures"].([]any)[:1])
	if err != nil {
		return err
	}
	x.passe, x.finP = l[0], debut.Add(time.Duration(r["reste_s"].(float64))*time.Second)
	return nil
}

// connecter : laissez-passer pris s'il en manque un, WebSocket ouvert, abonnements demandés ; rend quand tout est à jour.
func (x *tel) connecter() error {
	x.co.Lock()
	defer x.co.Unlock()
	ctx, fin := context.WithTimeout(context.Background(), 60*time.Second)
	defer fin()
	if time.Until(x.finP) < 5*time.Minute {
		if err := x.prendrePasse(); err != nil {
			return err
		}
	}
	ws, _, err := websocket.Dial(ctx, "ws://"+x.b.s.adr+"/api/boxes/ws", &websocket.DialOptions{HTTPHeader: http.Header{"X-Shh-Client-IP": {ipDe(x.n)}},
		HTTPClient: &http.Client{Transport: &http.Transport{DialContext: composer, DisableKeepAlives: true}}})
	if err != nil {
		return fmt.Errorf("ouverture : %.110s", err)
	}
	ws.SetReadLimit(1 << 20)
	pret := make(chan struct{})
	x.mu.Lock()
	x.ws, x.pret = ws, pret
	x.mu.Unlock()
	m := binary.BigEndian.AppendUint16([]byte{boites.DemAbonner}, uint16(nbConv))
	for k := range nbConv {
		i, l := x.conv(k)
		m = binary.BigEndian.AppendUint64(append(append(m, boiteDe(i)...), graine(l, i)...), 0)
	}
	go x.lire(ws, pret)
	if err := x.envoyer(append([]byte{boites.DemPasse}, x.passe...)); err != nil {
		return err
	}
	if err := x.envoyer(m); err != nil {
		return err
	}
	select {
	case <-pret:
		x.vivant.Store(true)
		return nil
	case <-ctx.Done():
		return errors.New("jamais à jour")
	}
}

func (x *tel) lire(ws *websocket.Conn, pret chan struct{}) {
	defer func() {
		x.vivant.Store(false)
		ws.CloseNow()
	}()
	reste := nbConv
	for {
		_, m, err := ws.Read(context.Background())
		if err != nil {
			return
		}
		switch m[0] {
		case boites.EnrAJour:
			if reste--; reste == 0 {
				close(pret)
				if x.muet {
					return
				}
			}
		case boites.EnrTrame:
			rang := binary.BigEndian.Uint64(m[17:])
			t := m[25:]
			if int(binary.BigEndian.Uint32(t[13:])) != x.n && t[4]&1 == 0 {
				x.b.noter("message : reçu", time.Unix(0, int64(binary.BigEndian.Uint64(t[5:]))), nil)
			}
			if rang == 0 {
				continue
			}
			for k := range nbConv {
				if i, l := x.conv(k); bytes.Equal(boiteDe(i), m[1:17]) {
					x.envoyer(binary.BigEndian.AppendUint64(append(append([]byte{boites.DemLu}, m[1:17]...), graine(l, i)...), rang))
				}
			}
		case boites.EnrAccuse, boites.EnrResultat, boites.EnrRefus:
			if c, ok := x.b.attentes.LoadAndDelete([16]byte(m[1:])); ok {
				c.(chan []byte) <- m
			}
		}
	}
}

// demander : une demande et sa réponse.
func (x *tel) demander(m []byte, id [16]byte) ([]byte, error) {
	c := make(chan []byte, 1)
	x.b.attentes.Store(id, c)
	defer x.b.attentes.Delete(id)
	if err := x.envoyer(m); err != nil {
		return nil, err
	}
	select {
	case r := <-c:
		if r[0] == boites.EnrRefus {
			return nil, fmt.Errorf("refus %d", r[17])
		}
		return r[17:], nil
	case <-time.After(30 * time.Second):
		return nil, errors.New("sans réponse")
	}
}

func debutDemande(t byte) ([]byte, [16]byte) {
	id := [16]byte(alea(16))
	return append([]byte{t}, id[:]...), id
}

// trameDe : trame SHC4 du palier p (0 à 3) qui porte l'heure prévue et l'expéditeur.
func trameDe(p, volatil byte, prevu time.Time, n int) []byte {
	t := make([]byte, []int{boites.TailleTrame, 512, 1024, 2048}[p])
	copy(t, "SHC4")
	t[4] = p<<1 | volatil
	binary.BigEndian.PutUint64(t[5:], uint64(prevu.UnixNano()))
	binary.BigEndian.PutUint32(t[13:], uint32(n))
	return t
}

// auHasard : un téléphone connecté (nil : aucun).
func (b *banc) auHasard() *tel {
	for range 50 {
		if x := b.tels[mrand.IntN(len(b.tels))]; x.vivant.Load() && !x.muet {
			return x
		}
	}
	return nil
}

func (b *banc) deposer(palier byte) func(time.Time) error {
	return func(prevu time.Time) error {
		x := b.auHasard()
		if x == nil {
			return errors.New("aucun téléphone")
		}
		i, _ := x.conv(mrand.IntN(nbConv))
		m, id := debutDemande(boites.DemDeposer)
		_, err := x.demander(append(append(append(m, graine("ecriture", i)...), 1), trameDe(palier, 0, prevu, x.n)...), id)
		return err
	}
}

// jetons : n jetons d'une sorte du compte i, signés par le serveur ; sans finir (utiles == nil), la seule émission.
func (b *banc) jetons(i int, sorte string, n int, utiles chan string) error {
	cl, err := b.appeler(ipAuHasard(), "GET", "/api/directory/token-keys", nil, nil)
	if err != nil {
		return err
	}
	rang := map[string]int{"recherche": 0, "demande": 1}[sorte]
	reqs, finir, err := aveugler(cl["cles"].([]any)[rang].(map[string]any)["spki"].(string), n)
	if err != nil {
		return err
	}
	debut := time.Now()
	r, err := b.appeler(ipAuHasard(), "POST", "/api/directory/tokens", session(i), map[string]any{sorte: reqs})
	if utiles == nil || err != nil {
		if err == nil {
			b.noter("jetons : 10 signés", debut, nil)
		}
		return err
	}
	l, err := finir(r[sorte].([]any))
	for _, j := range l {
		utiles <- enc.EncodeToString(j)
	}
	return err
}

// aveugler : n demandes de jetons pour la clé, et de quoi finaliser leurs signatures.
func aveugler(cle string, n int) ([]string, func([]any) ([][]byte, error), error) {
	spki, _ := enc.DecodeString(cle)
	pk, err := x509.ParsePKCS1PublicKey(spki[72:])
	if err != nil {
		return nil, nil, err
	}
	c, _ := blindrsa.NewClient(blindrsa.SHA384PSSDeterministic, pk)
	kid, defi := sha256.Sum256(spki), sha256.Sum256(privacypass.Defi("essai.test"))
	reqs, msgs, etats := make([]string, n), make([][]byte, n), make([]blindrsa.State, n)
	for k := range n {
		msgs[k] = slices.Concat([]byte{0, 2}, alea(32), defi[:], kid[:])
		bl, st, err := c.Blind(rand.Reader, msgs[k])
		if err != nil {
			return nil, nil, err
		}
		reqs[k], etats[k] = enc.EncodeToString(append([]byte{0, 2, kid[31]}, bl...)), st
	}
	return reqs, func(sigs []any) ([][]byte, error) {
		var out [][]byte
		for k, x := range sigs {
			sig, _ := enc.DecodeString(x.(string))
			f, err := c.Finalize(etats[k], sig)
			if err != nil {
				return nil, err
			}
			out = append(out, append(msgs[k], f...))
		}
		return out, nil
	}, nil
}

func (b *banc) fenetre(prevu time.Time) error {
	r, err := b.appeler(ipAuHasard(), "POST", "/api/directory/window", nil, map[string]string{"jeton": <-b.recherche})
	if err == nil {
		b.fenetres <- r["fenetre"].(string)
	}
	return err
}

// preuve : m complété d'une preuve anti-robot pour ip, attendue 3 s.
func (b *banc) preuve(ip string, m map[string]any) error {
	debut := time.Now()
	r, err := b.appeler(ip, "GET", "/api/captcha", nil, nil)
	b.noter("compte : défi anti-robot", debut, err)
	if err != nil {
		return err
	}
	var c captcha.Challenge
	j, _ := json.Marshal(r)
	json.Unmarshal(j, &c)
	for n := int64(0); n <= c.MaxNumber; n++ {
		if h := sha256.Sum256(strconv.AppendInt([]byte(c.Salt), n, 10)); hex.EncodeToString(h[:]) == c.Challenge {
			p, _ := json.Marshal(map[string]any{"algorithm": c.Algorithm, "challenge": c.Challenge, "number": n, "salt": c.Salt, "signature": c.Signature})
			m["altcha"], m["hp"], m["shown_at"] = base64.StdEncoding.EncodeToString(p), "", r["shown_at"]
			time.Sleep(time.Until(debut.Add(3100 * time.Millisecond)))
			return nil
		}
	}
	return errors.New("défi insoluble")
}

func signerAppareil(k *ecdsa.PrivateKey, etape string) map[string]string {
	defi, _ := enc.DecodeString(etape)
	d := sha256.Sum256(append([]byte("shhdrop/v3/compte/appareil\x00"), defi...))
	r, s, _ := ecdsa.Sign(rand.Reader, k, d[:])
	sig := make([]byte, 64)
	r.FillBytes(sig[:32])
	s.FillBytes(sig[32:])
	pub, _ := k.PublicKey.Bytes()
	return map[string]string{"cle": enc.EncodeToString(pub), "sig": enc.EncodeToString(sig)}
}

var inscrits atomic.Int64

// inscrireConnecter : une inscription entière, puis une connexion du même compte par le même téléphone.
func (b *banc) inscrireConnecter(time.Time) error {
	ip, k := ipAuHasard(), nbComptes+int(inscrits.Add(1))
	cle, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	a := webauthntest.Nouveau(webauthntest.ES256)
	etape := func(chemin string, m map[string]any) (string, []byte, error) {
		debut := time.Now()
		r, err := b.appeler(ip, "POST", chemin, nil, m)
		b.noter("compte : début", debut, err)
		if err != nil {
			return "", nil, err
		}
		o, _ := json.Marshal(r["options"])
		return r["etape"].(string), o, nil
	}
	m := map[string]any{}
	if err := b.preuve(ip, m); err != nil {
		return err
	}
	e, o, err := etape("/api/account/signup/begin", m)
	if err != nil {
		return err
	}
	cred, pk, err := a.Creer(o, origineCharge, "")
	if err != nil {
		return err
	}
	p := pseudoN(k)
	canon, _ := compte.CanonPseudo([]byte(p))
	debut := time.Now()
	_, err = b.appeler(ip, "POST", "/api/account/signup/finish", nil, map[string]any{"etape": e, "credential": json.RawMessage(cred), "p_canon": string(canon), "pseudo": p,
		"env": enc.EncodeToString(alea(60)), "v_r": enc.EncodeToString(alea(32)), "env_r": enc.EncodeToString(alea(60)),
		"blob_profil": enc.EncodeToString(octetsDe("SHH-PROF1", 1, 4096+45)), "blob_prive": enc.EncodeToString(octetsDe("SHH-ACCT1", 1, 16384+45)),
		"persistante": true, "cred_etiquette": enc.EncodeToString(alea(64)), "appareil": signerAppareil(cle, e)})
	b.noter("compte : inscription", debut, err)
	if err != nil {
		return nil
	}
	m = map[string]any{}
	if err := b.preuve(ip, m); err != nil {
		return err
	}
	if e, o, err = etape("/api/account/signin/begin", map[string]any{}); err != nil {
		return err
	}
	if cred, err = a.Obtenir(o, origineCharge, pk); err != nil {
		return err
	}
	m["etape"], m["credential"], m["persistante"], m["appareil"] = e, json.RawMessage(cred), true, signerAppareil(cle, e)
	debut = time.Now()
	_, err = b.appeler(ip, "POST", "/api/account/signin/finish", nil, m)
	b.noter("compte : connexion", debut, err)
	return nil
}

// fichier : 256 Kio déposés par un téléphone, lus puis finis par l'autre de la conversation.
func (b *banc) fichier(time.Time) error {
	x := b.auHasard()
	if x == nil || !b.tels[x.n^1].vivant.Load() {
		return nil
	}
	y := b.tels[x.n^1]
	i, l := x.conv(mrand.IntN(nbConv))
	_, ly := y.conv(0)
	jeton := func(r []byte) string { return string(r[7 : 7+binary.BigEndian.Uint16(r[5:])]) }
	etape := func(nom string, f func() error) error {
		debut := time.Now()
		err := f()
		b.noter("fichier : "+nom, debut, err)
		return err
	}
	const morceaux = 4
	m, id := debutDemande(boites.DemCreerFic)
	var r []byte
	var err error
	if etape("créer", func() error {
		r, err = x.demander(append(binary.BigEndian.AppendUint32(slices.Concat(m, graine("ecriture", i), graine(l, i)), morceaux), boites.JoursMedia), id)
		return err
	}) != nil {
		return nil
	}
	if etape("envoyer 256 Kio", func() error {
		_, err := b.appeler(ipDe(x.n), "PUT", "/api/boxes/files/segments/0", map[string]string{"Authorization": "Bearer " + jeton(r)}, alea(segments.SegmentSize(morceaux, 0)))
		return err
	}) != nil {
		return nil
	}
	suite := func(t byte) ([]byte, error) {
		m, q := debutDemande(t)
		return y.demander(slices.Concat(m, boiteDe(i), graine(ly, i), id[:]), q)
	}
	if r, err = suite(boites.DemOuvrirFic); err != nil {
		return err
	}
	etape("lire 256 Kio", func() error {
		_, err := b.appeler(ipDe(y.n), "GET", "/api/boxes/files/segments/0", map[string]string{"Authorization": "Bearer " + jeton(r)}, nil)
		return err
	})
	_, err = suite(boites.DemFinirFic)
	return err
}

// tache : f à cadence par seconde.
type tache struct {
	nom     string
	cadence float64
	f       func(prevu time.Time) error
}

// taches : le mélange, pour m messages par seconde.
func (b *banc) taches(m float64) []tache {
	compteAuHasard := func() int { return mrand.IntN(nbComptes) }
	return []tache{
		{"message : déposé", m, b.deposer(1)},
		{"« vu » : déposé", m / 2, b.deposer(1)},
		{"", m / 2, func(prevu time.Time) error { // « écrit… » : sans réponse
			x := b.auHasard()
			if x == nil {
				return nil
			}
			i, _ := x.conv(mrand.IntN(nbConv))
			return x.envoyer(slices.Concat([]byte{boites.DemVolatil}, graine("ecriture", i), trameDe(1, 1, prevu, x.n)))
		}},
		{"point : lu", m / 100, b.point(false)},
		{"point : posé", m / 100, b.point(true)},
		{"appel : relais", m / 100, func(time.Time) error {
			x := b.auHasard()
			if x == nil {
				return nil
			}
			i, l := x.conv(mrand.IntN(nbConv))
			d, id := debutDemande(boites.DemRelais)
			_, err := x.demander(slices.Concat(d, boiteDe(i), graine(l, i)), id)
			return err
		}},
		{"boîte : créée", m / 100, func(time.Time) error {
			x := b.auHasard()
			if x == nil {
				return nil
			}
			j, _ := enc.DecodeString(<-b.demande)
			d, id := debutDemande(boites.DemCreer)
			d = binary.BigEndian.AppendUint16(slices.Concat(d, alea(32), []byte{2}, alea(64)), uint16(len(j)))
			_, err := x.demander(append(d, j...), id)
			return err
		}},
		{"", m / 50, b.fichier},
		{"compte : lu", m / 10, func(time.Time) error {
			_, err := b.appeler(ipAuHasard(), "GET", "/api/account", session(compteAuHasard()), nil)
			return err
		}},
		{"coffre : lu", m / 20, func(time.Time) error {
			_, err := b.appeler(ipAuHasard(), "GET", "/api/account/vault/private", session(compteAuHasard()), nil)
			return err
		}},
		{"coffre : écrit", m / 20, func(time.Time) error {
			i := int(ecrits.Add(1))
			_, err := b.appeler(ipAuHasard(), "PUT", "/api/account/vault/private", session(i%nbComptes), map[string]any{"if_gen": 1 + i/nbComptes,
				"blob": enc.EncodeToString(octetsDe("SHH-ACCT1", uint64(2+i/nbComptes), 16384+45))})
			return err
		}},
		{"annuaire : fenêtre", m / 50, b.fenetre},
		{"annuaire : recherche", m / 25, func(time.Time) error {
			f := <-b.fenetres
			_, err := b.appeler(ipAuHasard(), "POST", "/api/directory/search", nil, map[string]string{"pseudo": pseudoN(compteAuHasard()), "fenetre": f})
			if err == nil {
				b.fenetres <- f
				return nil
			}
			return nil // fenêtre épuisée : prévu
		}},
		{"annuaire : suggestions", m / 10, func(time.Time) error {
			f := <-b.fenetres
			_, err := b.appeler(ipAuHasard(), "POST", "/api/directory/suggest", nil, map[string]string{"debut": pseudoN(compteAuHasard())[:3], "fenetre": f})
			if err == nil {
				b.fenetres <- f
			}
			return nil
		}},
		{"", m / 200, func(time.Time) error { return b.jetons(compteAuHasard(), "recherche", 10, nil) }},
		{"demande : déposée", m / 100, func(time.Time) error {
			_, err := b.appeler(ipAuHasard(), "POST", "/api/requests/"+enc.EncodeToString(empreinte(annuaire.EtiquetteBoite, graine("sboite", compteAuHasard()))[:16]),
				map[string]string{"Authorization": "PrivateToken token=" + <-b.demande}, alea(compte.TailleDemande))
			return err
		}},
		{"demande : relevée", m / 10, func(time.Time) error {
			s := graine("sboite", compteAuHasard())
			_, err := b.appeler(ipAuHasard(), "POST", "/api/requests/"+enc.EncodeToString(empreinte(annuaire.EtiquetteBoite, s)[:16])+"/read", nil,
				map[string]string{"s_boite": enc.EncodeToString(s)})
			return err
		}},
		{"", m / 100, b.inscrireConnecter},
		{"reconnexion : à jour", m / 20, func(time.Time) error {
			x := b.auHasard()
			if x == nil {
				return nil
			}
			x.vivant.Store(false)
			x.ws.CloseNow()
			return x.connecter()
		}},
		{"tableau de bord", 0.2, func(time.Time) error {
			for _, p := range []string{"state", "history"} {
				q, _ := http.NewRequest("GET", "http://"+b.s.admin+"/api/"+p, nil)
				q.Header.Set("Authorization", "Bearer "+b.s.session)
				w, err := b.http.Do(q)
				if err != nil {
					return errors.New("réseau")
				}
				io.Copy(io.Discard, w.Body)
				if w.Body.Close(); w.StatusCode != 200 {
					return fmt.Errorf("%s %d", p, w.StatusCode)
				}
			}
			return nil
		}},
	}
}

var ecrits atomic.Int64

func (b *banc) point(poser bool) func(time.Time) error {
	return func(time.Time) error {
		x := b.auHasard()
		if x == nil {
			return nil
		}
		i, _ := x.conv(mrand.IntN(nbConv))
		if poser {
			m, id := debutDemande(boites.DemPoserPoint)
			p := octetsDe("SHP1", 0, boites.TaillePoint)
			binary.BigEndian.PutUint64(p[4:], uint64(time.Now().UnixMicro()))
			_, err := x.demander(slices.Concat(m, graine("ecriture", i), p), id)
			return err
		}
		m, id := debutDemande(boites.DemLirePoint)
		_, err := x.demander(append(m, graine("ecriture", i)...), id)
		return err
	}
}

// jouer : les tâches à leur cadence pendant d ; au plus 3 000 requêtes d'une tâche en attente, les suivantes comptées
// en erreur.
func (b *banc) jouer(ts []tache, d time.Duration) {
	var wg sync.WaitGroup
	fin := time.Now().Add(d)
	for _, t := range ts {
		wg.Go(func() {
			places := make(chan struct{}, 3000)
			prevu := time.Now().Add(time.Duration(mrand.Float64() / t.cadence * 1e9))
			for prevu.Before(fin) {
				time.Sleep(time.Until(prevu))
				select {
				case places <- struct{}{}:
					go func(prevu time.Time) {
						defer func() { <-places }()
						if err := t.f(prevu); t.nom != "" || err != nil {
							b.noter(t.nom, prevu, err)
						}
					}(prevu)
				default:
					b.noter(t.nom, prevu, errors.New("abandonnée, 3 000 en attente"))
				}
				prevu = prevu.Add(time.Duration(mrand.ExpFloat64() / t.cadence * 1e9))
			}
		})
	}
	wg.Wait()
}

// tous : les téléphones connectés, délai au hasard entre delai/2 et delai (comme le moteur : 1 s).
func (b *banc) tous(nom string, delai time.Duration) time.Duration {
	debut := time.Now()
	var wg sync.WaitGroup
	places := make(chan struct{}, reglage("CHARGE_OUVERTURES", 2000))
	for _, x := range b.tels {
		wg.Go(func() {
			time.Sleep(delai/2 + mrand.N(delai/2+1))
			for essai := range 5 {
				places <- struct{}{}
				err := x.connecter()
				<-places
				b.noter(nom, debut, err)
				if err == nil {
					return
				}
				time.Sleep(time.Second<<essai/2 + mrand.N(time.Second<<essai/2))
			}
		})
	}
	wg.Wait()
	return time.Since(debut)
}

func (b *banc) couper() {
	for _, x := range b.tels {
		x.vivant.Store(false)
		if x.ws != nil {
			x.ws.CloseNow()
		}
	}
}

// CHARGE_PALIERS : messages par seconde de chaque palier ; CHARGE_PANNE : palier pendant lequel tous les
// téléphones perdent le réseau puis reviennent ; CHARGE_LENTS : téléphones qui ne lisent plus.
func TestCharge(t *testing.T) {
	s := lancer(t)
	b := nouveauBanc(s)
	m := s.relever()
	fmt.Printf("serveur prêt : %d Mio, %d goroutines\n", m.rss, m.gor)
	for n := range nbTel {
		b.tels = append(b.tels, &tel{b: b, n: n})
	}
	for i := range reglage("CHARGE_LOTS_JETONS", 40) {
		if err := errors.Join(b.jetons(i, "recherche", 100, b.recherche), b.jetons(i, "demande", 100, b.demande)); err != nil {
			t.Fatal(err)
		}
	}
	for range 50 {
		b.fenetre(time.Now())
	}
	m = s.relever()
	fmt.Printf("\n%d téléphones, %d conversations chacun : tous à jour en %s\n", nbTel, nbConv, b.tous("ouverture : à jour", time.Second))
	b.tableau(s, "Ouverture de tous", m)
	m = s.relever()
	s.profil("cpu-inactifs", "profile?seconds=20")
	time.Sleep(time.Until(m.debut.Add(20 * time.Second)))
	b.tableau(s, "Tous inactifs", m)
	for i := range reglage("CHARGE_LENTS", 0) {
		x := b.tels[i]
		x.vivant.Store(false)
		x.ws.CloseNow()
		x.muet = true
		x.connecter()
	}
	for _, p := range strings.Split(os.Getenv("CHARGE_PALIERS"), ",") {
		n, _ := strconv.ParseFloat(p, 64)
		if n <= 0 {
			continue
		}
		b.jouer(b.taches(n), 5*time.Second) // mise en route
		b.vider()
		m = s.relever()
		go func() {
			time.Sleep(duree / 4)
			s.profil("cpu-"+p, "profile?seconds="+strconv.Itoa(max(1, int(duree.Seconds()/2))))
		}()
		b.jouer(b.taches(n), duree)
		b.tableau(s, p+" messages par seconde", m)
		for _, x := range []string{"mutex", "block", "allocs", "heap", "goroutine"} {
			s.profil(x+"-"+p, x)
		}
	}
	if n := reglage("CHARGE_PANNE", 0); n > 0 {
		m = s.relever()
		b.vider()
		var wg sync.WaitGroup
		wg.Go(func() { b.jouer(b.taches(float64(n)), duree) })
		time.Sleep(duree / 3)
		b.couper()
		fmt.Printf("\npanne : tous à jour en %s\n", b.tous("retour : à jour", time.Second))
		wg.Wait()
		b.tableau(s, fmt.Sprintf("Panne de réseau puis retour, à %d messages par seconde", n), m)
	}
	b.couper()
	time.Sleep(10 * time.Second)
	m = s.relever()
	fmt.Printf("\naprès, plus personne : %d Mio (tas %d), %d goroutines, %d descripteurs, journal %d Mio\n", m.rss, m.tas, m.gor, m.fd, m.wal)
}
