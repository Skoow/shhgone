package main

// Essai du WebSocket des boîtes de la messagerie (GET /api/boxes/ws) à travers Caddy (spec §36 S2),
// lancé par deploy/test-proxy.sh, qui pose les variables ci-dessous ; sans elles, le test est
// sauté (go vet et go test de ce module restent possibles hors du banc). Bibliothèque standard
// seulement, comme shhcheck : le client WebSocket (RFC 6455, HTTP/1.1, trames masquées) est
// écrit ici, minimal, pour ce seul essai ; rien n'en part dans le binaire shhcheck.
//
//	SHH_PROXY_URL     https://nom:port du site, à travers Caddy (aussi l'origine SHH_ORIGIN du serveur)
//	SHH_PROXY_ADDR    adresse TCP où joindre Caddy (127.0.0.1:port)
//	SHH_PROXY_CA      autorités du test (PEM)
//	SHH_PROXY_BASE    comptes.db du serveur jetable : sa clé des laissez-passer en cours y est lue (sqlite3)
//	SHH_PROXY_GARDE   durée de garde du WebSocket en secondes (défaut 75, au-delà de « idle 1m »)
//	SHH_PROXY_SOURCE  adresse source des connexions (facultative : l'adresse repère du client du
//	                  banc, cherchée ensuite dans tout ce que Caddy et le serveur ont écrit)
//
// Ce qui est prouvé : la mise à niveau passe, avec l'origine du site ou sans origine (les apps) ;
// une origine étrangère reçoit 403, donc l'en-tête Origin arrive au serveur Go ; le WebSocket reste
// ouvert SHH_PROXY_GARDE secondes avec les pings du serveur (toutes les 20 s), puis répond encore à
// une requête (0x0B d'un fichier inconnu → 0x83, même identifiant).

import (
	"bufio"
	"bytes"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha1"
	"crypto/sha256"
	"crypto/sha512"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"
)

var b64u = base64.RawURLEncoding

type banc struct {
	url, addr string
	tls       *tls.Config
	dialer    *net.Dialer
}

func nouveauBanc(t *testing.T) *banc {
	u, addr, ca := os.Getenv("SHH_PROXY_URL"), os.Getenv("SHH_PROXY_ADDR"), os.Getenv("SHH_PROXY_CA")
	if u == "" || addr == "" || ca == "" {
		t.Skip("hors de deploy/test-proxy.sh (SHH_PROXY_URL, SHH_PROXY_ADDR, SHH_PROXY_CA)")
	}
	pem, err := os.ReadFile(ca)
	if err != nil {
		t.Fatal(err)
	}
	pool := x509.NewCertPool()
	if !pool.AppendCertsFromPEM(pem) {
		t.Fatal("autorités illisibles")
	}
	nom := strings.TrimPrefix(u, "https://")
	if i := strings.LastIndexByte(nom, ':'); i >= 0 {
		nom = nom[:i]
	}
	cfg := &tls.Config{RootCAs: pool, ServerName: nom, MinVersion: tls.VersionTLS13}
	dialer := &net.Dialer{Timeout: 5 * time.Second}
	if src := os.Getenv("SHH_PROXY_SOURCE"); src != "" {
		ip := net.ParseIP(src)
		if ip == nil {
			t.Fatalf("SHH_PROXY_SOURCE %q", src)
		}
		dialer.LocalAddr = &net.TCPAddr{IP: ip}
	}
	return &banc{url: u, addr: addr, tls: cfg, dialer: dialer}
}

func alea(n int) []byte {
	b := make([]byte, n)
	rand.Read(b)
	return b
}

// ws : connexion WebSocket ouverte (après 101).
type ws struct {
	c net.Conn
	r *bufio.Reader
}

// poignee envoie la mise à niveau HTTP/1.1 (TLS, ALPN http/1.1) avec l'origine donnée (vide :
// aucun en-tête Origin). Rend la connexion si 101, sinon le code reçu.
func (b *banc) poignee(t *testing.T, origine string) (*ws, int) {
	t.Helper()
	cfg := b.tls.Clone()
	cfg.NextProtos = []string{"http/1.1"}
	c, err := tls.DialWithDialer(b.dialer, "tcp", b.addr, cfg)
	if err != nil {
		t.Fatal(err)
	}
	cle := base64.StdEncoding.EncodeToString(alea(16))
	var req strings.Builder
	fmt.Fprintf(&req, "GET /api/boxes/ws HTTP/1.1\r\nHost: %s\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"+
		"Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: %s\r\n", strings.TrimPrefix(b.url, "https://"), cle)
	if origine != "" {
		fmt.Fprintf(&req, "Origin: %s\r\n", origine)
	}
	req.WriteString("\r\n")
	c.SetDeadline(time.Now().Add(10 * time.Second))
	if _, err := io.WriteString(c, req.String()); err != nil {
		t.Fatal(err)
	}
	r := bufio.NewReader(c)
	resp, err := http.ReadResponse(r, &http.Request{Method: "GET"})
	if err != nil {
		t.Fatal(err)
	}
	// Les apps se fient à l'heure du serveur, ouverture du WebSocket comprise (D42-218).
	if d := resp.Header.Values("Date"); len(d) != 1 {
		t.Errorf("%d : %d en-têtes Date", resp.StatusCode, len(d))
	} else if q, err := http.ParseTime(d[0]); err != nil || time.Since(q).Abs() > 2*time.Second {
		t.Errorf("%d : Date %q", resp.StatusCode, d[0])
	}
	if resp.StatusCode != http.StatusSwitchingProtocols {
		resp.Body.Close()
		c.Close()
		return nil, resp.StatusCode
	}
	h := sha1.Sum([]byte(cle + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"))
	if got := resp.Header.Get("Sec-WebSocket-Accept"); got != base64.StdEncoding.EncodeToString(h[:]) {
		t.Fatalf("Sec-WebSocket-Accept %q", got)
	}
	c.SetDeadline(time.Time{})
	return &ws{c: c, r: r}, resp.StatusCode
}

// ecrire envoie une trame (fin, opcode, masquée comme l'exige la RFC 6455 côté client).
func (w *ws) ecrire(op byte, p []byte) error {
	h := []byte{0x80 | op}
	switch n := len(p); {
	case n < 126:
		h = append(h, 0x80|byte(n))
	case n < 1<<16:
		h = append(h, 0x80|126, byte(n>>8), byte(n))
	default:
		h = append(h, 0x80|127)
		h = binary.BigEndian.AppendUint64(h, uint64(n))
	}
	m := alea(4)
	h = append(h, m...)
	q := make([]byte, len(p))
	for i := range p {
		q[i] = p[i] ^ m[i%4]
	}
	_, err := w.c.Write(append(h, q...))
	return err
}

// lire rend la trame suivante (opcode, données) ; refuse une trame masquée ou fragmentée.
func (w *ws) lire() (byte, []byte, error) {
	var h [2]byte
	if _, err := io.ReadFull(w.r, h[:]); err != nil {
		return 0, nil, err
	}
	if h[0]&0x80 == 0 || h[1]&0x80 != 0 {
		return 0, nil, errors.New("trame fragmentée ou masquée")
	}
	n := uint64(h[1] & 0x7f)
	switch n {
	case 126:
		var x [2]byte
		if _, err := io.ReadFull(w.r, x[:]); err != nil {
			return 0, nil, err
		}
		n = uint64(binary.BigEndian.Uint16(x[:]))
	case 127:
		var x [8]byte
		if _, err := io.ReadFull(w.r, x[:]); err != nil {
			return 0, nil, err
		}
		n = binary.BigEndian.Uint64(x[:])
	}
	if n > 1<<20 {
		return 0, nil, errors.New("trame trop grande")
	}
	p := make([]byte, n)
	_, err := io.ReadFull(w.r, p)
	return h[0] & 0x0f, p, err
}

// message lit jusqu'au prochain message binaire, en répondant aux pings du serveur ; compte
// les pings reçus.
func (w *ws) message(fin time.Time, pings *int) ([]byte, error) {
	w.c.SetReadDeadline(fin)
	for {
		op, p, err := w.lire()
		if err != nil {
			return nil, err
		}
		switch op {
		case 0x2:
			return p, nil
		case 0x9:
			*pings++
			if err := w.ecrire(0xA, p); err != nil {
				return nil, err
			}
		case 0x8:
			code := 0
			if len(p) >= 2 {
				code = int(binary.BigEndian.Uint16(p))
			}
			return nil, fmt.Errorf("fermé par le serveur (%d)", code)
		}
	}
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

func TestBoitesWSDerriereCaddy(t *testing.T) {
	b := nouveauBanc(t)
	garde := 75 * time.Second
	if v := os.Getenv("SHH_PROXY_GARDE"); v != "" {
		s, err := strconv.Atoi(v)
		if err != nil || s < 1 {
			t.Fatalf("SHH_PROXY_GARDE %q", v)
		}
		garde = time.Duration(s) * time.Second
	}

	if w, code := b.poignee(t, "https://origine-etrangere.example"); w != nil || code != http.StatusForbidden {
		t.Fatalf("origine étrangère : %d, attendu 403", code)
	}
	app, code := b.poignee(t, "")
	if app == nil {
		t.Fatalf("mise à niveau sans origine (app) : %d, attendu 101", code)
	}
	app.c.Close()

	w, code := b.poignee(t, b.url)
	if w == nil {
		t.Fatalf("mise à niveau à travers Caddy : %d, attendu 101", code)
	}
	defer w.c.Close()
	pings := 0
	// Premier message : identifiant de la base des boîtes (0x89).
	if m, err := w.message(time.Now().Add(10*time.Second), &pings); err != nil || len(m) != 17 || m[0] != 0x89 {
		t.Fatalf("premier message : %x, %v", m, err)
	}
	// Puis les clés des laissez-passer (0x8A), et un laissez-passer accepté.
	annonce, err := w.message(time.Now().Add(10*time.Second), &pings)
	if err != nil || len(annonce) != 101 || annonce[0] != 0x8A {
		t.Fatalf("deuxième message : %x, %v", annonce, err)
	}
	lue, err := exec.Command("sqlite3", "-readonly", os.Getenv("SHH_PROXY_BASE"),
		fmt.Sprintf("SELECT hex(sk) FROM annuaire_cles WHERE sorte=4 AND jour=%d", int64(binary.BigEndian.Uint32(annonce[1:]))*1800)).Output()
	if err != nil {
		t.Fatal("clé des laissez-passer :", err)
	}
	cle, err := hex.DecodeString(strings.TrimSpace(string(lue)))
	if err != nil {
		t.Fatal(err)
	}
	passe, err := laissezPasser(cle, annonce, b.tls.ServerName)
	if err != nil {
		t.Fatal(err)
	}
	if err := w.ecrire(0x2, passe); err != nil {
		t.Fatal(err)
	}
	if m, err := w.message(time.Now().Add(10*time.Second), &pings); err != nil || m[0] != 0x8A {
		t.Fatalf("laissez-passer : %x, %v", m, err)
	}
	// Garde : rien d'autre que les pings du serveur pendant `garde`.
	debut := time.Now()
	m, err := w.message(debut.Add(garde), &pings)
	var ne net.Error
	if !errors.As(err, &ne) || !ne.Timeout() {
		t.Fatalf("après %v : message %x, %v", time.Since(debut).Round(time.Second), m, err)
	}
	if min := int(garde / (20 * time.Second)); pings < min {
		t.Fatalf("%d pings du serveur en %v, attendu au moins %d", pings, garde, min)
	}
	// Toujours ouvert : 0x0B id ‖ boite 16 ‖ lecture 32 ‖ fichier 16, inconnus → 0x83 id ‖ code.
	id := alea(16)
	if err := w.ecrire(0x2, append(append([]byte{0x0B}, id...), alea(64)...)); err != nil {
		t.Fatal("requête après la garde :", err)
	}
	m, err = w.message(time.Now().Add(10*time.Second), &pings)
	if err != nil || len(m) != 18 || m[0] != 0x83 || !bytes.Equal(m[1:17], id) {
		t.Fatalf("réponse après la garde : %x, %v", m, err)
	}
	w.ecrire(0x8, []byte{0x03, 0xE8}) // fermeture normale (1000)
	t.Logf("WebSocket à travers Caddy : ouvert %v, %d pings du serveur, réponse reçue ensuite", garde, pings)
}
