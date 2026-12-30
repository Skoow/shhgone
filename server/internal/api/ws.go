package api

import (
	"context"
	"encoding/base64"
	"net/http"
	"net/url"
	"strings"

	"github.com/coder/websocket"
)

// Outils des WebSocket des boîtes et des salons.

// origineAnonyme : Origin du WebSocket anonyme des boîtes. Absente : acceptée (apps, qui
// n'en envoient pas) ; présente une seule fois et égale à origin octet pour octet : acceptée ;
// autrement (autre site, en double) : refusée (403 forbidden). hote : l'hôte de l'origine publique
// (origineHote), pour Accept.
func origineAnonyme(r *http.Request, origin string) (hote string, ok bool) {
	if o := r.Header.Values("Origin"); len(o) > 1 || len(o) == 1 && o[0] != origin {
		return "", false
	}
	return origineHote(origin), true
}

// poigneeWS : poignée de main WebSocket (RFC 6455 §4.2.1) au moins aussi stricte que celle
// d'Accept, qui ne refuse donc jamais après elle : HTTP/1.1 ou plus en HTTP/1 (Hijack), GET,
// aucun corps, Upgrade contenant websocket et Connection contenant upgrade (jetons, sans
// tenir compte de la casse), Sec-WebSocket-Version 13 une seule fois, Sec-WebSocket-Key une
// seule fois, 24 caractères base64 standard canoniques pour 16 octets. version : le refus
// vient de Sec-WebSocket-Version (absent, en double ou autre que 13).
func poigneeWS(r *http.Request) (ok, version bool) {
	if r.ProtoMajor != 1 || r.ProtoMinor < 1 || r.Method != http.MethodGet ||
		r.ContentLength != 0 || len(r.TransferEncoding) > 0 {
		return false, false
	}
	if !jeton(r.Header.Values("Upgrade"), "websocket") || !jeton(r.Header.Values("Connection"), "upgrade") {
		return false, false
	}
	if v := r.Header.Values("Sec-WebSocket-Version"); len(v) != 1 || v[0] != "13" {
		return false, true
	}
	k := r.Header.Values("Sec-WebSocket-Key")
	if len(k) != 1 || len(k[0]) != 24 {
		return false, false
	}
	b, err := base64.StdEncoding.Strict().DecodeString(k[0])
	return err == nil && len(b) == 16, false
}

// jeton : un des jetons (listes séparées par des virgules) de vs vaut t, casse ignorée.
func jeton(vs []string, t string) bool {
	for _, v := range vs {
		for x := range strings.SplitSeq(v, ",") {
			if strings.EqualFold(strings.TrimSpace(x), t) {
				return true
			}
		}
	}
	return false
}

// origineHote : hôte (avec port) de l'origine publique, motif de OriginPatterns ; vide si
// elle est illisible ou porte un caractère de motif (path.Match), le salon étant alors fermé
// (403 partout). config.originOK n'admet déjà que des noms DNS : aucun motif invalide, donc
// jamais le log.Printf de coder/websocket (accept.go, path.ErrBadPattern).
func origineHote(origin string) string {
	u, err := url.Parse(origin)
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" ||
		strings.ContainsAny(u.Host, `*?[]\`) {
		return ""
	}
	return u.Host
}

// wsLien : salon.Lien et boites.Lien sur coder/websocket ; texte : l'erreur d'un message texte
// (salon.ErrProtocole ou boites.ErrProtocole, 4003).
type wsLien struct {
	c     *websocket.Conn
	texte error
}

// Lire : message binaire suivant ; un message texte rend l.texte.
func (l wsLien) Lire(ctx context.Context) ([]byte, error) {
	t, b, err := l.c.Read(ctx)
	if err != nil {
		return nil, err
	}
	if t != websocket.MessageBinary {
		return nil, l.texte
	}
	return b, nil
}

func (l wsLien) Ecrire(ctx context.Context, b []byte) error {
	return l.c.Write(ctx, websocket.MessageBinary, b)
}

func (l wsLien) Ping(ctx context.Context) error { return l.c.Ping(ctx) }

// Fermer : poignée de fermeture (au plus quelques secondes), puis la connexion est fermée et
// tout Read, Write ou Ping en cours rend une erreur.
func (l wsLien) Fermer(code int, raison string) error {
	return l.c.Close(websocket.StatusCode(code), raison)
}
