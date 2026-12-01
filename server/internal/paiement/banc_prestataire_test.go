package paiement

import (
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
)

// Outils communs aux tests des prestataires (repris de l'ancien stripe_test.go, retiré le
// 1er décembre 2026, D42-44).

var cmdTest = Commande{0xa1, 0xb2, 0xc3, 0xd4, 0xe5, 0xf6, 0x07, 0x18, 0x29, 0x3a, 0x4b, 0x5c, 0x6d, 0x7e, 0x8f, 0x90}

// fauxServeur : faux prestataire HTTPS ; garde la dernière requête.
type fauxServeur struct {
	srv    *httptest.Server
	req    *http.Request
	corps  []byte
	statut int
	rep    string
	n      int
}

func nouveauFauxServeur(t *testing.T) *fauxServeur {
	f := &fauxServeur{statut: 200}
	f.srv = httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		f.n++
		f.req = r
		f.corps, _ = io.ReadAll(r.Body)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(f.statut)
		io.WriteString(w, f.rep)
	}))
	t.Cleanup(f.srv.Close)
	return f
}

func entete(k, v string) http.Header {
	h := http.Header{}
	h.Set(k, v)
	return h
}

func un(evs []Evenement) Evenement {
	if len(evs) != 1 {
		panic(len(evs))
	}
	return evs[0]
}
