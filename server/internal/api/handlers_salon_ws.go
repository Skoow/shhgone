package api

import (
	"net/http"
	"time"

	"github.com/coder/websocket"

	"github.com/skoow/shhdrop/server/internal/salon"
)

// WebSocket du salon : GET /api/rooms/ws.
// Aucun secret dans l'URL : le jeton de membre arrive dans le premier message (accueil).

// Places des WebSocket ouverts : 2 000 au total, 32 par /64 IPv6, 250 par /48 (IPv6 ou IPv4).
// Un WebSocket par salon (décision du propriétaire du 10 décembre : une connexion commune à
// tous les salons d'une personne les relierait entre eux aux yeux du serveur) ; tous les salons
// de la liste restent connectés (messagerie, phase 2), y compris
// pour une famille ou un bureau derrière un même NAT IPv4. La part équitable (1/8 du total) reste au-dessus.
const wsTotal, wsPer64, wsPer48 = 2000, 32, 250

// salonWS : Origin présent une seule fois et égal à SHH_ORIGIN octet pour octet, sinon 403
// forbidden avant toute mise à niveau (aucun autre site ne peut ouvrir le WebSocket avec le
// navigateur d'un membre). Puis poignée de main vérifiée ici (poigneeWS : 400 bad_request
// fixe, sans rien recopier de la requête, quand Accept aurait refusé avec un texte qui la
// cite ; aucun corps admis ; refus de version : Sec-WebSocket-Version: 13 en plus). Puis
// place (429 limit, 503 busy) ; échéances HTTP de la connexion (ReadTimeout, WriteTimeout)
// effacées seulement alors, juste avant la mise à niveau : une requête refusée garde ses
// délais (un corps envoyé au goutte-à-goutte est coupé). Le WebSocket vit tant que les pings
// passent (le salon ferme un client muet après 45 s).
// Compression coupée (trames chiffrées, incompressibles ; pas d'attaque par compression ni de
// mémoire par connexion). Rien de la requête n'est journalisé ni gardé ; l'adresse ne sert
// qu'aux limites (clés HMAC).
func (a salonAPI) salonWS(w http.ResponseWriter, r *http.Request) {
	hote := origineWS(r, a.origin)
	if hote == "" {
		writeErr(w, http.StatusForbidden, "forbidden")
		return
	}
	if ok, version := poigneeWS(r); !ok {
		if version {
			// RFC 6455 §4.2.2 (MUST) : versions comprises par le serveur ; constante, rien
			// n'est recopié de la requête.
			w.Header().Set("Sec-WebSocket-Version", "13")
		}
		writeErr(w, http.StatusBadRequest, "bad_request")
		return
	}
	release, ok := a.slot(w, r, a.wsSlots)
	if !ok {
		return
	}
	defer release()
	// net/http efface déjà les échéances au Hijack (net/http/server.go, hijackLocked) : ce
	// double ne dépend pas de ce détail de la bibliothèque standard.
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
		// Inatteignable après poigneeWS (HTTP/2 y est déjà refusé), sauf ResponseWriter
		// enveloppé sans Hijack ou Hijack qui échoue : réponse déjà écrite par Accept ; la
		// connexion est coupée au lieu de rester sans échéance.
		_ = rc.SetReadDeadline(time.Now())
		return
	}
	c.SetReadLimit(salon.LimiteLecture)
	_ = a.m.Servir(r.Context(), wsLien{c, salon.ErrProtocole}, a.lim.FrameGuard(ipOf(r)))
}

// origineWS : hôte de l'origine publique (origineHote) si Origin est présent une seule fois et
// égal à origin octet pour octet ; "" sinon (403 forbidden). Salon.
func origineWS(r *http.Request, origin string) string {
	if o := r.Header.Values("Origin"); len(o) != 1 || o[0] != origin {
		return ""
	}
	return origineHote(origin)
}
