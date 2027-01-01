package api

import (
	"bufio"
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/skoow/shhdrop/server/internal/boites"
	"github.com/skoow/shhdrop/server/internal/segments"
	"github.com/skoow/shhdrop/server/internal/token"
)

// bancFic : une boîte de deux lecteurs, un WebSocket ouvert.
type bancFic struct {
	envCompte
	b       *boites.Service
	c       *websocket.Conn
	ecr     []byte
	boite   [16]byte
	a, dest []byte // auteur, destinataire
}

func newBancFic(t testing.TB) *bancFic {
	t.Helper()
	e, b, url := wsBoites(t)
	f := &bancFic{envCompte: e, b: b, ecr: rnd(32), a: rnd(32), dest: rnd(32)}
	f.boite = creerBoite(t, b, f.ecr, f.a, f.dest)
	c, _, err := dialBoites(t, url, nil)
	if err != nil {
		t.Fatal(err)
	}
	f.c = c
	return f
}

type etatFic struct {
	pret   bool
	jeton  string
	masque []byte
}

func lireEtat(t testing.TB, m []byte) etatFic {
	t.Helper()
	if m[0] != boites.EnrResultat {
		t.Fatalf("refus %x", m)
	}
	p := m[17:]
	n := int(binary.BigEndian.Uint16(p[5:]))
	return etatFic{p[0] == 1, string(p[7 : 7+n]), p[7+n:]}
}

func creerFicWS(id [16]byte, ecr, l []byte, morceaux int) []byte {
	m := append(append(append([]byte{boites.DemCreerFic}, id[:]...), ecr...), l...)
	return append(binary.BigEndian.AppendUint32(m, uint32(morceaux)), boites.JoursMedia)
}

func (f *bancFic) creer(t testing.TB, morceaux int) ([16]byte, string) {
	t.Helper()
	id := [16]byte(rnd(16))
	f.clk.Add(time.Second)
	return id, lireEtat(t, requeteWS(t, f.c, creerFicWS(id, f.ecr, f.a, morceaux))).jeton
}

// demande : 0x0B ou 0x0C par le lecteur l.
func (f *bancFic) demande(t testing.TB, dem byte, l []byte, id [16]byte) []byte {
	t.Helper()
	f.clk.Add(time.Second)
	m := append(append(append([]byte{dem}, rnd(16)...), f.boite[:]...), l...)
	return requeteWS(t, f.c, append(m, id[:]...))
}

func (f *bancFic) ouvrir(t testing.TB, l []byte, id [16]byte) etatFic {
	t.Helper()
	return lireEtat(t, f.demande(t, boites.DemOuvrirFic, l, id))
}

func cheminFic(n int) string { return "/api/boxes/files/segments/" + strconv.Itoa(n) }

func (e *env) segFic(methode, jeton string, n int, corps []byte) *httptest.ResponseRecorder {
	return e.do(req{method: methode, path: cheminFic(n), body: corps, hdr: map[string]string{"Authorization": "Bearer " + jeton}})
}

func (f *bancFic) envoyer(t testing.TB, morceaux int) ([16]byte, [][]byte) {
	t.Helper()
	id, jeton := f.creer(t, morceaux)
	segs := make([][]byte, segments.SegmentCount(morceaux))
	for n := range segs {
		segs[n] = rnd(segments.SegmentSize(morceaux, n))
		expect(t, f.segFic("PUT", jeton, n, segs[n]), 204, "")
	}
	return id, segs
}

// Bout en bout par le vrai WebSocket et les routes : envoi coupé puis repris, relève, effacement.
func TestFichierDeBoutEnBout(t *testing.T) {
	f := newBancFic(t)
	id, jeton := f.creer(t, 130)
	segs := make([][]byte, segments.SegmentCount(130))
	for n := range segs {
		segs[n] = rnd(segments.SegmentSize(130, n))
	}
	expect(t, f.segFic("PUT", jeton, 1, segs[1]), 204, "")
	repris := f.ouvrir(t, f.a, id)
	if repris.pret || !bytes.Equal(repris.masque, []byte{2}) {
		t.Fatalf("%+v", repris)
	}
	if m := f.demande(t, boites.DemOuvrirFic, f.dest, id); m[0] != boites.EnrRefus || m[17] != boites.RefusFichier {
		t.Fatalf("%x", m)
	}
	for _, n := range []int{0, 2} {
		expect(t, f.segFic("PUT", repris.jeton, n, segs[n]), 204, "")
	}
	if x := f.ouvrir(t, f.a, id); !x.pret || x.jeton != "" || len(x.masque) != 0 {
		t.Fatalf("auteur : %+v", x)
	}
	lecture := f.ouvrir(t, f.dest, id)
	for n := range segs {
		w := f.segFic("GET", lecture.jeton, n, nil)
		expect(t, w, 200, "")
		if !bytes.Equal(w.Body.Bytes(), segs[n]) || w.Header().Get("Content-Type") != "application/octet-stream" ||
			w.Header().Get("Cache-Control") != "no-store" || w.Header().Get("Content-Length") != strconv.Itoa(len(segs[n])) {
			t.Fatal("segment", n, w.Header())
		}
	}
	if m := f.demande(t, boites.DemFinirFic, f.dest, id); m[0] != boites.EnrResultat || len(m) != 17 {
		t.Fatalf("%x", m)
	}
	expect(t, f.segFic("GET", lecture.jeton, 0, nil), 404, notFound)
	if f.b.OctetsFichiers() != 0 {
		t.Fatal("fichier gardé après la relève")
	}
}

// Jetons et corps hostiles : refusés, rien d'écrit.
func TestFichierRequetesHostiles(t *testing.T) {
	f := newBancFic(t)
	pret, segs := f.envoyer(t, 1)
	lecture := f.ouvrir(t, f.dest, pret).jeton
	id, envoi := f.creer(t, 65)
	taille := segments.SegmentSize(65, 1)
	exp := f.clk.Now().Add(time.Hour)
	autre := f.sig.Issue(token.CaptchaShown, string(id[:]), exp)
	fin := "AA"
	if strings.HasSuffix(envoi, fin) {
		fin = "AE"
	}

	for nom, c := range map[string]struct {
		methode, jeton string
		n              int
		corps          []byte
		code           int
	}{
		"envoi sans jeton":                    {"PUT", "", 1, rnd(taille), 400},
		"envoi avec un jeton de lecture":      {"PUT", lecture, 1, rnd(taille), 404},
		"envoi avec un jeton d'un autre type": {"PUT", autre, 1, rnd(taille), 404},
		"jeton changé":                        {"PUT", envoi[:len(envoi)-2] + fin, 1, rnd(taille), 404},
		"trop court":                          {"PUT", envoi, 1, rnd(taille - 1), 400},
		"trop long":                           {"PUT", envoi, 1, rnd(taille + 1), 400},
		"au-delà d'un segment":                {"PUT", envoi, 0, rnd(maxSegmentLen + 1), 400},
		"vide":                                {"PUT", envoi, 1, nil, 400},
		"segment inconnu":                     {"PUT", envoi, 2, rnd(taille), 400},
		"lecture avec un jeton d'envoi":       {"GET", envoi, 0, nil, 404},
		"lecture d'un segment inconnu":        {"GET", lecture, 1, nil, 400},
		"HEAD":                                {"HEAD", lecture, 0, nil, 405},
		"DELETE":                              {"DELETE", envoi, 0, nil, 405},
		"POST":                                {"POST", envoi, 0, nil, 405},
	} {
		if w := f.segFic(c.methode, c.jeton, c.n, c.corps); w.Code != c.code {
			t.Errorf("%s : %d %s", nom, w.Code, w.Body)
		}
	}
	for _, n := range []string{"-1", "+1", "01", "1e1", "99999", "x", "%2e%2e", ""} {
		for _, m := range []string{"PUT", "GET"} {
			w := f.do(req{method: m, path: "/api/boxes/files/segments/" + n, body: rnd(taille),
				hdr: map[string]string{"Authorization": "Bearer " + map[string]string{"PUT": envoi, "GET": lecture}[m]}})
			if w.Code != 400 && w.Code != 404 {
				t.Errorf("%s segment %q : %d", m, n, w.Code)
			}
		}
	}
	if x := f.ouvrir(t, f.a, id); x.pret || !bytes.Equal(x.masque, []byte{0}) {
		t.Fatalf("segment noté : %+v", x)
	}
	if w := f.segFic("GET", lecture, 0, nil); w.Code != 200 || !bytes.Equal(w.Body.Bytes(), segs[0]) {
		t.Fatal("fichier abîmé", w.Code)
	}
	f.clk.Add(fichierTTL)
	expect(t, f.segFic("PUT", envoi, 1, rnd(taille)), 404, notFound)
	expect(t, f.segFic("GET", lecture, 0, nil), 404, notFound)
}

// Corps annoncé et coupé : rien de noté ; le même segment repasse.
func TestFichierEnvoiCoupe(t *testing.T) {
	f := newBancFic(t)
	id, jeton := f.creer(t, 1)
	srv := prodServer(t, f.h)
	corps := rnd(segments.SegmentSize(1, 0))
	cn := dialTCP(t, srv)
	fmt.Fprintf(cn, "PUT %s HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer %s\r\nContent-Length: %d\r\n\r\n", cheminFic(0), jeton, len(corps))
	cn.Write(corps[:len(corps)/2])
	cn.Close()
	time.Sleep(100 * time.Millisecond)
	if x := f.ouvrir(t, f.a, id); x.pret || !bytes.Equal(x.masque, []byte{0}) {
		t.Fatalf("%+v", x)
	}
	expect(t, f.segFic("PUT", jeton, 0, corps), 204, "")
}

// Effacé pendant un téléchargement que le client lit lentement : connexion coupée avant la fin.
func TestFichierEffacePendantLaLecture(t *testing.T) {
	f := newBancFic(t)
	id, _ := f.envoyer(t, 64)
	jeton := f.ouvrir(t, f.dest, id).jeton
	srv := prodServer(t, f.h)
	cn := dialTCP(t, srv)
	fmt.Fprintf(cn, "GET %s HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer %s\r\n\r\n", cheminFic(0), jeton)
	resp, err := http.ReadResponse(bufio.NewReader(cn), nil)
	if err != nil || resp.StatusCode != 200 {
		t.Fatal(resp, err)
	}
	if m := f.demande(t, boites.DemFinirFic, f.a, id); m[0] != boites.EnrResultat {
		t.Fatalf("%x", m)
	}
	cn.SetReadDeadline(time.Now().Add(5 * time.Second))
	if n, err := io.Copy(io.Discard, resp.Body); err == nil || n >= int64(segments.SegmentSize(64, 0)) {
		t.Fatal("téléchargement non coupé :", n, err)
	}
}

// Interrupteur fermé : aucun nouveau fichier.
func TestFichiersFermes(t *testing.T) {
	e, b := newEnvBoites(t)
	e.servir(Reglages{Origin: origineEssai, Comptes: e.svc, Boites: b, Passes: passesLibres{}})
	srv := httptest.NewServer(e.h)
	t.Cleanup(srv.Close)
	ecr, a := rnd(32), rnd(32)
	creerBoite(t, b, ecr, a, rnd(32))
	c, _, err := dialBoites(t, "ws"+strings.TrimPrefix(srv.URL, "http")+"/api/boxes/ws", nil)
	if err != nil {
		t.Fatal(err)
	}
	id := [16]byte{1}
	if m := requeteWS(t, c, creerFicWS(id, ecr, a, 1)); !bytes.Equal(m, boites.EnrRefusDe(id, boites.RefusRequete)) {
		t.Fatalf("%x", m)
	}
}

// Le serveur ne voit rien : un fichier chiffré comme par un client passe entier par le vrai
// WebSocket et les routes ; ni contenu, ni nom, ni type, ni clé, ni jeton des lecteurs sur le
// disque (brut, hexadécimal, base64) ; effacé, il n'en reste pas même le chiffré.
func TestFichierLeServeurNeVoitRien(t *testing.T) {
	f := newBancFic(t)
	cle, nonce := rnd(32), rnd(12)
	nom, marque := "vacances-secretes.jpg", []byte("contenu-que-le-serveur-ne-voit-pas")
	clair := append([]byte(nom+"\x00image/jpeg\x00"), bytes.Repeat(marque, 1000)...)
	taille := segments.SegmentSize(1, 0)
	clair = append(clair, make([]byte, taille-16-len(clair))...)
	bl, err := aes.NewCipher(cle)
	if err != nil {
		t.Fatal(err)
	}
	g, err := cipher.NewGCM(bl)
	if err != nil {
		t.Fatal(err)
	}
	chiffre := g.Seal(nil, nonce, clair, nil)
	id, jeton := f.creer(t, 1)
	expect(t, f.segFic("PUT", jeton, 0, chiffre), 204, "")
	lecture := f.ouvrir(t, f.dest, id).jeton
	w := f.segFic("GET", lecture, 0, nil)
	expect(t, w, 200, "")
	if lu, err := g.Open(nil, nonce, w.Body.Bytes(), nil); err != nil || !bytes.Equal(lu, clair) {
		t.Fatal("fichier reçu différent :", err)
	}
	extrait := chiffre[1000:1064]
	sur := func(x []byte) (vu bool) {
		t.Helper()
		formes := [][]byte{x, []byte(hex.EncodeToString(x)), []byte(base64.StdEncoding.EncodeToString(x)), []byte(base64.RawURLEncoding.EncodeToString(x))}
		err := filepath.WalkDir(f.dir, func(p string, d fs.DirEntry, err error) error {
			if err != nil || d.IsDir() {
				return err
			}
			b, err := os.ReadFile(p)
			for _, y := range formes {
				vu = vu || bytes.Contains(b, y) || strings.Contains(p, string(y))
			}
			return err
		})
		if err != nil {
			t.Fatal(err)
		}
		return vu
	}
	if !sur(extrait) {
		t.Fatal("chiffré introuvable : le balayage ne prouve rien")
	}
	for quoi, x := range map[string][]byte{"contenu": marque, "nom": []byte(nom), "type": []byte("image/jpeg"), "clé": cle,
		"jeton d'écriture": f.ecr, "jeton de l'auteur": f.a, "jeton du destinataire": f.dest,
		"jeton d'envoi": []byte(jeton), "jeton de lecture": []byte(lecture)} {
		if sur(x) {
			t.Error("sur le disque du serveur :", quoi)
		}
	}
	if m := f.demande(t, boites.DemFinirFic, f.dest, id); m[0] != boites.EnrResultat {
		t.Fatalf("%x", m)
	}
	if sur(extrait) {
		t.Error("chiffré encore sur le disque après l'effacement")
	}
}

func BenchmarkFichierWS(bm *testing.B) {
	for nom, dem := range map[string]byte{"creer": boites.DemCreerFic, "ouvrir": boites.DemOuvrirFic, "finir": boites.DemFinirFic} {
		bm.Run(nom, func(bm *testing.B) {
			f := newBancFic(bm)
			id, _ := f.envoyer(bm, 1)
			bm.ResetTimer()
			for range bm.N {
				if dem == boites.DemOuvrirFic {
					f.ouvrir(bm, f.dest, id)
					continue
				}
				if dem == boites.DemFinirFic {
					bm.StopTimer()
				}
				id, _ := f.creer(bm, 1)
				if dem == boites.DemFinirFic {
					bm.StartTimer()
				} else {
					bm.StopTimer()
				}
				if m := f.demande(bm, boites.DemFinirFic, f.a, id); m[0] != boites.EnrResultat {
					bm.Fatalf("%x", m)
				}
				bm.StartTimer()
			}
		})
	}
}

func BenchmarkFichierSegment(bm *testing.B) {
	const morceaux = 64 * 8
	taille := segments.SegmentSize(morceaux, 1)
	bm.Run("envoyer", func(bm *testing.B) {
		f := newBancFic(bm)
		corps := rnd(taille)
		var id [16]byte
		var jeton string
		bm.SetBytes(int64(taille))
		for i := range bm.N {
			if i%4 == 0 { // jamais complet, ni au-delà de boites.EcritureMax
				bm.StopTimer()
				if i > 0 {
					f.demande(bm, boites.DemFinirFic, f.a, id)
				}
				id, jeton = f.creer(bm, morceaux)
				bm.StartTimer()
			}
			f.clk.Add(time.Second)
			if w := f.segFic("PUT", jeton, 1+i%4, corps); w.Code != 204 {
				bm.Fatal(w.Code, w.Body)
			}
		}
	})
	bm.Run("lire", func(bm *testing.B) {
		f := newBancFic(bm)
		var id [16]byte
		var jeton string
		bm.SetBytes(int64(taille))
		for i := range bm.N {
			if i%8 == 0 { // sous segments.ReadBudget
				bm.StopTimer()
				if i > 0 {
					f.demande(bm, boites.DemFinirFic, f.a, id)
				}
				id, _ = f.envoyer(bm, morceaux)
				jeton = f.ouvrir(bm, f.dest, id).jeton
				bm.StartTimer()
			}
			f.clk.Add(time.Second)
			if w := f.segFic("GET", jeton, 1+i%7, nil); w.Code != 200 {
				bm.Fatal(w.Code, w.Body)
			}
		}
	})
}

func dialTCP(t *testing.T, srv *httptest.Server) net.Conn {
	t.Helper()
	cn, err := net.Dial("tcp", srv.Listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { cn.Close() })
	cn.(*net.TCPConn).SetReadBuffer(4096)
	return cn
}
