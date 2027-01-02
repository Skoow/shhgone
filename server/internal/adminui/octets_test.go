package adminui

import (
	"bytes"
	"io"
	"net"
	"net/http"
	"testing"
	"time"
)

// Une vidéo signalée arrive entière par une connexion lente mais régulière, au-delà du délai d'écriture du serveur.
func TestOctetsConnexionLente(t *testing.T) {
	const taille = 40 << 20
	s := Server(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		octets(w, bytes.NewReader(make([]byte, taille)), taille)
	}))
	s.WriteTimeout = 200 * time.Millisecond
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	go s.Serve(ln)
	defer s.Close()
	rep, err := http.Get("http://" + ln.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer rep.Body.Close()
	var n int64
	for err == nil {
		var k int64
		k, err = io.CopyN(io.Discard, rep.Body, 1<<20)
		n += k
		time.Sleep(20 * time.Millisecond)
	}
	if n != taille {
		t.Fatalf("reçu %d sur %d : %v", n, taille, err)
	}
}
