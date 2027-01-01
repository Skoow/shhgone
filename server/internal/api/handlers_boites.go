package api

import (
	"encoding/json"
	"net/http"
	"time"

	"github.com/coder/websocket"

	"github.com/skoow/shhdrop/server/internal/boites"
	"github.com/skoow/shhdrop/server/internal/maintenance"
)

// WebSocket des boîtes de conversation (plan de l'étape 2 de la messagerie, tâche 7 ; lot de
// corrections du 16 décembre, tâche 7), enregistré avec SHH_COMPTES=1 seulement (messagerie.db),
// sans session : il ne lit jamais X-Shh-Session (TestSessionJamaisLueBoites) ; un laissez-passer anonyme, signé pour une session
// ouverte (annuaire/passes.go), l'ouvre et le garde. Toute opération qui
// nomme une boîte (abonnement, dépôt, création, point, fichier) passe par lui, jamais par une route HTTP :
// ces requêtes ne partagent pas la connexion de la session (Caddy n'annonce pas le WebSocket sur
// HTTP/2, GODEBUG=http2xconnect=0, et le refuse en HTTP/3 : deploy/Caddyfile). Protocole :
// server/internal/boites/protocole.go.

// telephonesTotal : WebSocket des boîtes ouverts au plus sans capacité donnée (Capacity.Telephones).
const telephonesTotal = 10000

type boitesAPI struct {
	*server
	b      *boites.Service
	passes boites.Passes
	origin string
	turn   Turn
	// fichiers : nouveaux fichiers acceptés (Reglages.Fichiers).
	fichiers bool
	canaux   bool
}

func (a boitesAPI) routes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/boxes/ws", a.ws)
	mux.HandleFunc("PUT /api/boxes/files/segments/{n}", a.envoyerSegment)
	mux.HandleFunc("GET /api/boxes/files/segments/{n}", a.lireSegment)
	mux.HandleFunc("/api/boxes/files/segments/{n}", methodNotAllowed)
}

// ws : Origin (origineAnonyme), poignée de main vérifiée, puis une place de connexion anonyme
// (connexionsAnonymes : 500 par connexion, 1 500 par /48 ; 429 limit
// ou 503 busy), échéances effacées, compression coupée. Les limites de la connexion sont des
// seaux sans clé, plus les demandes de la minute (GardeBoites), le point et les jetons vérifiés à
// la création (AllowRecherche) de son adresse (clés HMAC du jour) ; l'adresse reste en mémoire tant que le WebSocket vit.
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
	sw := &statutW{ResponseWriter: w} // mesurer ne compte pas les refus de cette route
	k64, k48 := a.lim.KeyConnexion(ipOf(r))
	release, ok := a.slot(sw, a.connexionsAnonymes, k64, k48)
	if !ok {
		if sw.code == http.StatusServiceUnavailable {
			a.usage.RefusCapacite()
		}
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
	garde := a.lim.GardeBoites(ip)
	lim := boites.Limites{
		Demande: func(n int) bool {
			if garde(n) {
				return true
			}
			a.usage.RefusDebit()
			return false
		},
		Depot:   a.lim.AllowDepot(),
		Octets:  a.lim.AllowDepotOctets(ip),
		Message: a.lim.AllowMessage,
		Suivre:  a.lim.SuivreMessages,
		Point:   func() bool { return a.lim.AllowPoint(ip) },
		Jeton:   func() bool { return a.lim.AllowRecherche(ip) },
		Passes:  a.passes,
		Canaux:  a.canaux,
		Humain: func(preuve []byte) bool {
			var p struct {
				Altcha  string `json:"altcha"`
				ShownAt string `json:"shown_at"`
			}
			return json.Unmarshal(preuve, &p) == nil && a.antiRobot(p.Altcha, p.ShownAt, "", ip) == nil
		},
		Fermee: func() bool { return a.porte.Etat() != nil },
	}
	if a.turn.actif() {
		lim.Relais = a.relais
	}
	if a.fichiers {
		lim.Fichier, lim.Place = a.jetonFichier, a.lim.AllowPlaceFichiers(ip)
	}
	_ = a.b.Servir(r.Context(), wsLien{c}, lim)
}

// relais : identifiants du relais d'appel pour un lecteur de boîte (appels gratuits, sans durée
// comptée ; conception de la messagerie §9). Le serveur apprend qu'un lecteur de cette boîte veut
// appeler, jamais qui il est ni qui répond. Nil : appels en pause.
func (a boitesAPI) relais(lecteur []byte) ([]byte, error) {
	if a.gels.Gele(maintenance.Appels) {
		return nil, nil
	}
	nom, mdp, err := a.turn.identifiants(lecteur, turnTTL)
	if err != nil {
		return nil, err
	}
	a.usage.IdentifiantsTurn()
	return json.Marshal(struct {
		URLs       []string `json:"urls"`
		Username   string   `json:"username"`
		Credential string   `json:"credential"`
		TTL        int64    `json:"ttl_s"`
	}{a.turn.URLs, nom, mdp, int64(turnTTL / time.Second)})
}
