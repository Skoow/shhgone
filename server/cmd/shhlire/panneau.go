package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"github.com/skoow/shhdrop/server/internal/adminui/page"
)

const (
	// portPanneau : celui des liens de « shhdrop admin panneau » (adminui.Local).
	portPanneau = 9191
	// Serveur, vu de la machine où mène la connexion SSH de ce nom (deploy/admin-lien.sh).
	hoteSSH      = "shhgone-admin"
	ecouteurSSH  = "172.30.53.2:9191"
	nomCookie    = "shhgone_panneau"
	reponseMax   = 16 << 20
	csp          = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; media-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'"
	erreurTunnel = `{"error":"tunnel"}`
)

// routes : ce que la page peut demander au serveur, et rien d'autre. Les textes, les photos et les Moments encore scellés n'y sont
// pas : ce programme les lit lui-même (lire.go).
var routes = []string{
	"GET /api/state", "POST /api/state", "GET /api/history", "GET /api/versions", "GET /api/entretien", "POST /api/entretien",
	"POST /api/entretien/action", "POST /api/restauration", "POST /api/pause", "POST /api/message", "POST /api/version",
	"POST /api/close", "POST /api/open", "POST /api/banned", "POST /api/banned/action", "POST /api/ban", "POST /api/limited",
	"POST /api/limited/action", "POST /api/moments", "POST /api/moments/action", "POST /api/channels", "POST /api/channels/action",
	"POST /api/support", "POST /api/support/close",
}

var formeSecret = regexp.MustCompile(`^[\w-]{43}$`)

// panneau : sert les pages à ce navigateur seul, garde sa session dans un cookie, et passe ses demandes au serveur par SSH
// (conception docs/conception/specs/2027-01-01-panneau-local-design.md).
type panneau struct {
	hote    string // 127.0.0.1:port, seul nom servi
	distant http.RoundTripper
	ouvert  ouvert // dernière lecture
	vers    atomic.Pointer[vers]
}

func nouveauPanneau(port int, relier func(context.Context) (net.Conn, error)) *panneau {
	return &panneau{hote: "127.0.0.1:" + strconv.Itoa(port), distant: &http.Transport{
		DialContext:     func(ctx context.Context, _, _ string) (net.Conn, error) { return relier(ctx) },
		MaxConnsPerHost: 2, IdleConnTimeout: 90 * time.Second, DisableCompression: true,
	}}
}

// ouvrirPanneau : jusqu'à la fermeture de la fenêtre. Déjà lancé : rouvre seulement la page.
func ouvrirPanneau(out io.Writer, port int) error {
	p := nouveauPanneau(port, tunnel)
	adresse := "http://" + p.hote + "/"
	ln, err := net.Listen("tcp", p.hote)
	if err != nil {
		if !dejaLance(adresse) {
			return fmt.Errorf("l'adresse %s est prise par un autre programme, à fermer d'abord", p.hote)
		}
		return naviguer(adresse)
	}
	fmt.Fprintf(out, "Panneau ouvert dans le navigateur : %s\nFermer cette fenêtre ferme le panneau.\n", adresse)
	if naviguer(adresse) != nil {
		fmt.Fprintln(out, "Navigateur introuvable : ouvrir cette adresse à la main.")
	}
	srv := &http.Server{Handler: p, ReadHeaderTimeout: 10 * time.Second, MaxHeaderBytes: 16 << 10, ErrorLog: log.New(io.Discard, "", 0)}
	return srv.Serve(ln)
}

func dejaLance(adresse string) bool {
	c := http.Client{Timeout: 3 * time.Second}
	r, err := c.Get(adresse + "admin.js")
	if err != nil {
		return false
	}
	defer r.Body.Close()
	notre, _ := page.Fichiers.ReadFile("admin.js")
	lu, _ := io.ReadAll(io.LimitReader(r.Body, int64(len(notre))+1))
	return bytes.Equal(lu, notre)
}

func naviguer(adresse string) error {
	switch runtime.GOOS {
	case "windows":
		return exec.Command("rundll32", "url.dll,FileProtocolHandler", adresse).Run()
	case "darwin":
		return exec.Command("open", adresse).Run()
	}
	return exec.Command("xdg-open", adresse).Run()
}

// tunnel : une connexion au panneau du serveur, par le programme ssh du système, qui demande lui-même ce qu'il lui faut.
func tunnel(context.Context) (net.Conn, error) {
	cmd := exec.Command("ssh", "-W", ecouteurSSH, hoteSSH)
	entree, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	sortie, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	cmd.Stderr = os.Stderr
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	return &conn{Reader: sortie, WriteCloser: entree, cmd: cmd}, nil
}

// conn : les deux tuyaux de ssh. Sans échéance : http.Transport ferme la connexion à la fin du contexte.
type conn struct {
	io.Reader
	io.WriteCloser
	cmd *exec.Cmd
}

func (c *conn) Close() error {
	c.WriteCloser.Close()
	c.cmd.Process.Kill()
	go c.cmd.Wait()
	return nil
}

func (*conn) LocalAddr() net.Addr              { return &net.TCPAddr{} }
func (*conn) RemoteAddr() net.Addr             { return &net.TCPAddr{} }
func (*conn) SetDeadline(time.Time) error      { return nil }
func (*conn) SetReadDeadline(time.Time) error  { return nil }
func (*conn) SetWriteDeadline(time.Time) error { return nil }

func (p *panneau) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	for k, v := range map[string]string{"Content-Security-Policy": csp, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
		"X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer", "Cross-Origin-Resource-Policy": "same-origin", "Cross-Origin-Opener-Policy": "same-origin"} {
		w.Header().Set(k, v)
	}
	if !p.dIci(r) {
		http.NotFound(w, r)
		return
	}
	route := r.Method + " " + r.RequestURI
	switch fichier := map[string][2]string{
		"GET /": {"index.html", "text/html"}, "GET /admin.css": {"admin.css", "text/css"}, "GET /admin.js": {"admin.js", "text/javascript"},
	}[route]; {
	case fichier[0] != "":
		b, _ := page.Fichiers.ReadFile(fichier[0])
		w.Header().Set("Content-Type", fichier[1]+"; charset=utf-8")
		w.Write(b)
	case route == "POST /entrer":
		p.entrer(w, r)
	case route == "POST /sortir":
		p.ouvert.fermer()
		p.vers.Store(nil)
		http.SetCookie(w, cookie("", -1))
		p.relayer(w, r, "/api/session/fin")
	case route == "POST /lire":
		p.lire(w, r)
	case route == "POST /repondre":
		p.repondre(w, r)
	case strings.HasPrefix(route, "GET /vu/"):
		p.ouvert.servir(w, r)
	case slices.Contains(routes, route):
		p.relayer(w, r, r.RequestURI)
	default:
		http.NotFound(w, r)
	}
}

// dIci : demandé par cette page ou par l'adresse tapée, jamais par un autre site ni sous un autre nom (DNS rebinding).
func (p *panneau) dIci(r *http.Request) bool {
	if r.Host != p.hote {
		return false
	}
	o, site := r.Header.Get("Origin"), r.Header.Get("Sec-Fetch-Site")
	if r.Method != http.MethodGet {
		return o == "http://"+p.hote && (site == "" || site == "same-origin")
	}
	return (o == "" || o == "http://"+p.hote) && (site == "" || site == "same-origin" || site == "none")
}

func cookie(session string, duree int) *http.Cookie {
	return &http.Cookie{Name: nomCookie, Value: session, Path: "/", MaxAge: duree, HttpOnly: true, SameSite: http.SameSiteStrictMode}
}

func session(r *http.Request) string {
	c, err := r.Cookie(nomCookie)
	if err != nil || !formeSecret.MatchString(c.Value) {
		return ""
	}
	return c.Value
}

// entrer : le lien, dans le corps, contre une session.
func (p *panneau) entrer(w http.ResponseWriter, r *http.Request) {
	lien, err := io.ReadAll(io.LimitReader(r.Body, 64))
	if err != nil || !formeSecret.Match(lien) {
		http.NotFound(w, r)
		return
	}
	var s struct {
		Session string `json:"session"`
		Fin     int64  `json:"fin"`
	}
	err = p.demander(r.Context(), string(lien), "/api/session", nil, func(rep *http.Response) error {
		return json.NewDecoder(io.LimitReader(rep.Body, 1<<10)).Decode(&s)
	})
	duree := time.Until(time.Unix(s.Fin, 0))
	switch {
	case errors.Is(err, errRefus) || err == nil && !formeSecret.MatchString(s.Session):
		http.NotFound(w, r)
	case err != nil:
		ecrire(w, http.StatusBadGateway, []byte(erreurTunnel))
	default:
		http.SetCookie(w, cookie(s.Session, int(min(duree, 31*24*time.Hour)/time.Second)))
		ecrire(w, http.StatusOK, []byte(`{"ok":true}`))
	}
}

var errRefus = errors.New("refusé")

// demander : une demande faite par ce programme lui-même. Refus du serveur : errRefus.
func (p *panneau) demander(ctx context.Context, jeton, chemin string, corps []byte, lire func(*http.Response) error) error {
	ctx, fin := context.WithTimeout(ctx, 5*time.Minute)
	defer fin()
	rep, err := p.distant.RoundTrip(p.demande(ctx, http.MethodPost, chemin, jeton, bytes.NewReader(corps), int64(len(corps))))
	if err != nil {
		return err
	}
	defer rep.Body.Close()
	if rep.StatusCode != http.StatusOK {
		return errRefus
	}
	return lire(rep)
}

func (p *panneau) demande(ctx context.Context, methode, chemin, jeton string, corps io.Reader, taille int64) *http.Request {
	r := &http.Request{Method: methode, URL: &url.URL{Scheme: "http", Host: p.hote, Path: chemin}, Host: p.hote,
		Header: http.Header{"Authorization": {"Bearer " + jeton}, "User-Agent": {""}}, ContentLength: taille}
	if taille != 0 {
		r.Body = io.NopCloser(corps)
	}
	return r.WithContext(ctx)
}

// relayer : le corps et le type à l'aller ; le statut, l'heure et du JSON au retour. Aucun autre en-tête du serveur n'arrive au
// navigateur : il ne peut ni poser un cookie, ni écrire une page.
func (p *panneau) relayer(w http.ResponseWriter, r *http.Request, chemin string) {
	q := p.demande(r.Context(), r.Method, chemin, session(r), r.Body, r.ContentLength)
	if t := r.Header.Get("Content-Type"); t != "" {
		q.Header.Set("Content-Type", t)
	}
	rep, err := p.distant.RoundTrip(q)
	if err != nil {
		ecrire(w, http.StatusBadGateway, []byte(erreurTunnel))
		return
	}
	defer rep.Body.Close()
	b, err := io.ReadAll(io.LimitReader(rep.Body, reponseMax+1))
	if err != nil || len(b) > reponseMax {
		ecrire(w, http.StatusBadGateway, []byte(erreurTunnel))
		return
	}
	if d, err := http.ParseTime(rep.Header.Get("Date")); err == nil {
		w.Header().Set("Date", d.UTC().Format(http.TimeFormat))
	}
	ecrire(w, rep.StatusCode, b)
}

func ecrire(w http.ResponseWriter, code int, b []byte) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	w.Write(b)
}
