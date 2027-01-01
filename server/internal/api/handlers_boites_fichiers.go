package api

import (
	"context"
	"net/http"
	"time"

	"github.com/skoow/shhdrop/server/internal/segments"
	"github.com/skoow/shhdrop/server/internal/token"
)

// Segments des fichiers de la messagerie (boites/fichiers.go), en HTTP pour ne pas retenir les
// messages derrière un fichier de 2 Go. Le jeton signé, reçu par le WebSocket des boîtes, dit seul
// de quel fichier il s'agit : la requête ne nomme pas la boîte et ne lit aucune session.

// fichierTTL : durée d'un jeton de segments ; au-delà, le client rouvre le fichier (0x0B).
const fichierTTL = 6 * time.Hour

// jetonFichier : jeton d'envoi du fichier id (l zéro), ou de lecture par le lecteur d'empreinte l.
func (a boitesAPI) jetonFichier(id [16]byte, l [32]byte) string {
	exp := a.now().Add(fichierTTL)
	if l == [32]byte{} {
		return a.sig.Issue(token.FichierEnvoi, string(id[:]), exp)
	}
	return a.sig.Issue(token.FichierLecture, string(id[:])+string(l[:]), exp)
}

// envoyerSegment : PUT /api/boxes/files/segments/{n}.
func (a boitesAPI) envoyerSegment(w http.ResponseWriter, r *http.Request) {
	a.recevoirSegment(w, r, token.FichierEnvoi, a.b.EnvoiOuvert, a.b.RecevoirSegment)
}

// lireSegment : GET /api/boxes/files/segments/{n}.
func (a boitesAPI) lireSegment(w http.ResponseWriter, r *http.Request) {
	a.servirSegment(w, r, token.FichierLecture, func(ctx context.Context, sujet string, n int) (*segments.Lecture, error) {
		return a.b.LireSegment(ctx, [16]byte([]byte(sujet)), [32]byte([]byte(sujet[16:])), n)
	})
}
