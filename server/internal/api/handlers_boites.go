package api

import (
	"net/http"
	"time"

	"github.com/coder/websocket"

	"github.com/skoow/shhdrop/server/internal/boites"
)

// WebSocket des boîtes de conversation (plan de l'étape 2 de la messagerie, tâche 7 ; lot de
// corrections du 16 décembre, tâche 7), enregistré avec SHH_COMPTES=1 seulement (messagerie.db),
// sans session : il ne lit jamais X-Shh-Session (TestSessionJamaisLueBoites). Toute opération qui
// nomme une boîte (abonnement, dépôt, création, point) passe par lui, jamais par une route HTTP :
// ces requêtes ne partagent pas la connexion de la session (Caddy n'annonce pas le WebSocket sur
// HTTP/2, GODEBUG=http2xconnect=0, et le refuse en HTTP/3 : deploy/Caddyfile). Protocole :
// server/internal/boites/protocole.go.

type boitesAPI struct {
	*server
	b      *boites.Service
	origin string
}

func (a boitesAPI) routes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/boxes/ws", a.ws)
}

// ws : Origin (origineAnonyme), poignée de main vérifiée, puis une place de connexion anonyme
// (connexionsAnonymes : 500 par connexion, 1 500 par /48, à part des places du salon ; 429 limit
// ou 503 busy), échéances effacées, compression coupée. Les limites de la connexion sont des
// seaux sans clé, plus le point et les jetons vérifiés à la création (AllowRecherche) de son
// adresse (clés HMAC du jour) ; l'adresse reste en mémoire tant que le WebSocket vit.
func (a boitesAPI) ws(w http.ResponseWriter, r *http.Request) {
	hote, ok := origineAnonyme(r, a.origin)
	if !ok {
		writeErr(w, http.StatusForbidden, "forbidden")
		return
	}
	if ok, version := poigneeWS(r); !ok {
		if version {
			w.Header().Set("Sec-WebSocket-Version", "13")
		}
		writeErr(w, http.StatusBadRequest, "bad_request")
		return
	}
	release, ok := a.slot(w, r, a.connexionsAnonymes)
	if !ok {
		return
	}
	defer release()
	rc := http.NewResponseController(w)
	if rc.SetReadDeadline(time.Time{}) != nil || rc.SetWriteDeadline(time.Time{}) != nil {
		writeErr(w, http.StatusInternalServerError, "internal")
		return
	}
	c, err := websocket.Accept(w, r, &websocket.AcceptOptions{
		CompressionMode: websocket.CompressionDisabled,
		OriginPatterns:  []string{hote},
	})
	if err != nil {
		_ = rc.SetReadDeadline(time.Now())
		return
	}
	c.SetReadLimit(boites.LimiteLecture)
	ip := ipOf(r)
	_ = a.b.Servir(r.Context(), wsLien{c, boites.ErrProtocole}, boites.Limites{
		Depot:   a.lim.AllowDepot(),
		Octets:  a.lim.AllowDepotOctets(ip),
		Message: a.lim.AllowMessage,
		Point:   func() bool { return a.lim.AllowPoint(ip) },
		Jeton:   func() bool { return a.lim.AllowRecherche(ip) },
	})
}
