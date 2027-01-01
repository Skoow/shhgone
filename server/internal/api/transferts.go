package api

import (
	"context"
	"errors"
	"io"
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/skoow/shhdrop/server/internal/segments"
)

// Outils des segments envoyés et servis ; débit minimal et places : api.go.

// checkToken : jeton Bearer du type attendu ; rend l'id interne qu'il désigne (signé par le
// serveur : aucun id dans le chemin, spec §32).
func (s *server) checkToken(r *http.Request, kind byte) (string, error) {
	tok, err := bearer(r)
	if err != nil {
		return "", err
	}
	return s.sig.Subject(tok, kind)
}

// refuseUnread : 404 uniforme sans lire le corps, connexion fermée ensuite (net/http lirait
// sinon jusqu'à 256 Kio du corps restant pour réutiliser la connexion).
func refuseUnread(w http.ResponseWriter) {
	w.Header().Set("Connection", "close")
	writeErr(w, http.StatusNotFound, "not_found")
}

// readBody lit le corps d'un segment dans buf (maxSegmentLen octets, repris de segBufs : pas
// de tampon de 4 Mio alloué par envoi) et rend sa longueur. Longueur annoncée
// (Content-Length, déjà plafonnée par l'appelant) : un corps plus court est une erreur, et
// net/http ne livre jamais plus que l'annonce. Longueur inconnue (envoi par blocs) : borné
// par le lecteur reçu (MaxBytesReader), un octet de plus est une erreur. En cas d'erreur, la
// longueur rendue est celle des octets déjà lus.
func readBody(r io.Reader, announced int64, buf []byte) (int, error) {
	if announced >= 0 {
		return io.ReadFull(r, buf[:announced])
	}
	n, err := io.ReadFull(r, buf)
	switch {
	case errors.Is(err, io.EOF), errors.Is(err, io.ErrUnexpectedEOF):
		return n, nil
	case err != nil:
		return n, err
	}
	var one [1]byte
	if _, err := io.ReadFull(r, one[:]); !errors.Is(err, io.EOF) {
		return n, errBadRequest
	}
	return n, nil
}

// segBufs : tampons des segments reçus (un par envoi en cours, ulTotal au plus). Le contenu
// est du chiffré, écrit tel quel : un tampon repris n'a pas à être effacé ; seuls les octets
// lus pour la requête en cours sont utilisés.
var segBufs = sync.Pool{New: func() any { b := make([]byte, maxSegmentLen); return &b }}

// copyBufs : tampons de copie des segments servis (un par téléchargement en cours).
var copyBufs = sync.Pool{New: func() any { b := make([]byte, 256<<10); return &b }}

// recevoirSegment : segment {n} du fichier que désigne le jeton de la sorte kind. 204 : gardé même après un redémarrage.
func (s *server) recevoirSegment(w http.ResponseWriter, r *http.Request, kind byte, ouvert func([16]byte) (bool, error), garder func([16]byte, int, []byte) error) {
	sujet, err := s.checkToken(r, kind)
	if err != nil {
		fail(w, err)
		return
	}
	n, err := segNum(r.PathValue("n"))
	if err != nil || r.ContentLength > maxSegmentLen {
		fail(w, errBadRequest)
		return
	}
	id := [16]byte([]byte(sujet))
	ok, err := ouvert(id)
	if err != nil {
		fail(w, err)
		return
	}
	if !ok {
		refuseUnread(w)
		return
	}
	release, ok := s.xferSlot(w, r, s.xfer.perUp, string(kind)+":"+sujet, s.xfer.ul)
	if !ok {
		return
	}
	defer release()
	rc := http.NewResponseController(w)
	p := newPacer(rc.SetReadDeadline, s.xfer)
	if err := p.arm(); err != nil {
		fail(w, err)
		return
	}
	buf := segBufs.Get().(*[]byte)
	defer segBufs.Put(buf)
	k, err := readBody(paceReader{http.MaxBytesReader(w, r.Body, maxSegmentLen), p}, r.ContentLength, *buf)
	if err != nil {
		fail(w, errBadRequest)
		return
	}
	leverEcheance(rc)
	if err := garder(id, n, (*buf)[:k]); err != nil {
		failAnnuaire(w, err)
		return
	}
	s.usage.Recu(int64(k))
	w.WriteHeader(http.StatusNoContent)
}

// servirSegment : segment {n} en flux ; fichier révoqué pendant la lecture : connexion coupée tout de suite.
func (s *server) servirSegment(w http.ResponseWriter, r *http.Request, kind byte, lire func(context.Context, string, int) (*segments.Lecture, error)) {
	if r.Method != http.MethodGet { // HEAD
		methodNotAllowed(w, r)
		return
	}
	sujet, err := s.checkToken(r, kind)
	if err != nil {
		fail(w, err)
		return
	}
	n, err := segNum(r.PathValue("n"))
	if err != nil {
		fail(w, err)
		return
	}
	release, ok := s.xferSlot(w, r, s.xfer.perOpen, string(kind)+":"+sujet, s.xfer.dl)
	if !ok {
		return
	}
	defer release()
	l, err := lire(r.Context(), sujet, n)
	if err != nil {
		fail(w, err)
		return
	}
	defer l.Close()
	rc := http.NewResponseController(w)
	p := newPacer(rc.SetWriteDeadline, s.xfer)
	stop := context.AfterFunc(l.Context(), func() {
		if errors.Is(context.Cause(l.Context()), segments.ErrRevoked) {
			p.stop(time.Unix(1, 0))
		}
	})
	defer stop()
	if err := p.arm(); err != nil {
		fail(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Length", strconv.FormatInt(l.Size(), 10))
	w.WriteHeader(http.StatusOK)
	buf := copyBufs.Get().(*[]byte)
	k, err := io.CopyBuffer(paceWriter{w, p}, l, *buf)
	copyBufs.Put(buf)
	if err != nil || k != l.Size() {
		panic(http.ErrAbortHandler) // réponse tronquée : connexion coupée
	}
	s.usage.Servi(k)
}
