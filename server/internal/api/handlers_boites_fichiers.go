package api

import (
	"context"
	"errors"
	"io"
	"net/http"
	"strconv"
	"time"

	"github.com/skoow/shhdrop/server/internal/segments"
	"github.com/skoow/shhdrop/server/internal/token"
)

// Segments des fichiers de la messagerie (boites/fichiers.go), en HTTP pour ne pas retenir les
// messages derrière un fichier de 5 Go. Le jeton signé, reçu par le WebSocket des boîtes, dit seul
// de quel fichier il s'agit : la requête ne nomme pas la boîte et ne lit aucune session. Mêmes
// places, débit minimal et coupure que les segments des partages.

// fichierTTL : durée d'un jeton de segments ; au-delà, le client rouvre le fichier (0x0B).
const fichierTTL = 6 * time.Hour

// jetonFichier : jeton d'envoi du fichier id (l zéro), ou de lecture par le lecteur d'empreinte l.
func (a boitesAPI) jetonFichier(id [16]byte, l [32]byte) string {
	exp := a.svc.Now().Add(fichierTTL)
	if l == [32]byte{} {
		return a.sig.Issue(token.FichierEnvoi, string(id[:]), 0, exp)
	}
	return a.sig.Issue(token.FichierLecture, string(id[:])+string(l[:]), 0, exp)
}

// envoyerSegment : PUT /api/boxes/files/segments/{n}. 204 : segment gardé même après un redémarrage.
func (a boitesAPI) envoyerSegment(w http.ResponseWriter, r *http.Request) {
	sujet, _, err := a.checkToken(r, token.FichierEnvoi)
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
	ouvert, err := a.b.EnvoiOuvert(id)
	if err != nil {
		fail(w, err)
		return
	}
	if !ouvert {
		refuseUnread(w)
		return
	}
	release, ok := a.xferSlot(w, r, a.xfer.perUp, "f:"+sujet, a.xfer.ul)
	if !ok {
		return
	}
	defer release()
	rc := http.NewResponseController(w)
	p := newPacer(rc.SetReadDeadline, a.xfer)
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
	if err := a.b.RecevoirSegment(id, n, (*buf)[:k]); err != nil {
		fail(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// lireSegment : GET /api/boxes/files/segments/{n}, en flux ; fichier effacé pendant la lecture :
// connexion coupée tout de suite.
func (a boitesAPI) lireSegment(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet { // HEAD
		methodNotAllowed(w, r)
		return
	}
	sujet, _, err := a.checkToken(r, token.FichierLecture)
	if err != nil {
		fail(w, err)
		return
	}
	n, err := segNum(r.PathValue("n"))
	if err != nil {
		fail(w, err)
		return
	}
	release, ok := a.xferSlot(w, r, a.xfer.perOpen, "f:"+sujet, a.xfer.dl)
	if !ok {
		return
	}
	defer release()
	l, err := a.b.LireSegment(r.Context(), [16]byte([]byte(sujet)), [32]byte([]byte(sujet[16:])), n)
	if err != nil {
		fail(w, err)
		return
	}
	defer l.Close()
	rc := http.NewResponseController(w)
	p := newPacer(rc.SetWriteDeadline, a.xfer)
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
}
