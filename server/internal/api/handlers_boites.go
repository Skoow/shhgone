package api

import (
	"encoding/binary"
	"errors"
	"io"
	"net/http"
	"time"

	"github.com/coder/websocket"

	"github.com/skoow/shhdrop/server/internal/boites"
	"github.com/skoow/shhdrop/server/internal/compte"
)

// Routes des boîtes de conversation (plan de l'étape 2 de la messagerie, tâche 7), enregistrées
// avec SHH_COMPTES=1 seulement (messagerie.db), toutes sans session : aucune ne lit
// X-Shh-Session (TestSessionJamaisLueBoites). Le serveur ne reçoit que le jeton d'écriture, des
// jetons de lecture et des octets scellés. Octets en base64url sans bourrage, de longueur exacte.
//   - POST /api/boxes { ecriture, lecteurs, jeton? } → { boite } : création contre un jeton
//     « demande », ou remplacement des lecteurs ;
//   - PUT /api/boxes/point : ecriture (32) ‖ epoque u64 ‖ point (65 536), octets → {} ;
//   - POST /api/boxes/point/read { ecriture } → epoque u64 ‖ point, octets ; aucun : 404 ;
//   - GET /api/boxes/ws : WebSocket de la connexion unique (boites.Service.Servir).

type boitesAPI struct {
	*server
	b      *boites.Service
	origin string
}

const (
	// maxBoitesJSON : 200 lecteurs de 43 caractères, le jeton et la marge.
	maxBoitesJSON = 16 << 10
	taillePoint   = 32 + 8 + boites.TaillePoint
)

func (a boitesAPI) routes(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/boxes", a.creer)
	mux.HandleFunc("PUT /api/boxes/point", a.poserPoint)
	mux.HandleFunc("POST /api/boxes/point/read", a.lirePoint)
	mux.HandleFunc("GET /api/boxes/ws", a.ws)
}

// failBoites : boîte inconnue ou jeton faux, et point absent : 404 not_found ; point d'une époque déjà
// dépassée : 409 perime ; budget de la messagerie atteint : 507 boite_pleine ; puis les erreurs de l'annuaire (jeton : 403) et du compte (requête :
// 400 ; boîte effacée pendant la création : 503 busy, à refaire).
func failBoites(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, boites.ErrBoite), errors.Is(err, boites.ErrPasDePoint):
		writeErr(w, http.StatusNotFound, "not_found")
	case errors.Is(err, boites.ErrPerime):
		writeErr(w, http.StatusConflict, "perime")
	case errors.Is(err, boites.ErrPleine):
		writeErr(w, http.StatusInsufficientStorage, "boite_pleine")
	default:
		failAnnuaire(w, err)
	}
}

// creer : 1 par seconde, rafale 30, par connexion (429 au-delà).
func (a boitesAPI) creer(w http.ResponseWriter, r *http.Request) {
	if !a.lim.AllowCreerBoite(ipOf(r)) {
		writeLimit(w, time.Second)
		return
	}
	var b struct {
		Ecriture string   `json:"ecriture"`
		Lecteurs []string `json:"lecteurs"`
		Jeton    *string  `json:"jeton"`
	}
	if err := a.lireGros(w, r, &b, maxBoitesJSON); err != nil {
		failBoites(w, err)
		return
	}
	e, err := secret(b.Ecriture, 32)
	if err != nil {
		failBoites(w, err)
		return
	}
	ls := make([][32]byte, len(b.Lecteurs))
	for i, s := range b.Lecteurs {
		l, err := secret(s, 32)
		if err != nil {
			failBoites(w, err)
			return
		}
		ls[i] = [32]byte(l)
	}
	var j []byte
	if b.Jeton != nil {
		if j, err = b64.DecodeString(*b.Jeton); err != nil {
			failBoites(w, errBadRequest)
			return
		}
	}
	id, err := a.b.Creer([32]byte(e), ls, j)
	if err != nil {
		failBoites(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Boite string `json:"boite"`
	}{b64.EncodeToString(id[:])})
}

// poserPoint : 2 par seconde, rafale 120, par connexion (429 au-delà) ; corps de taillePoint
// octets pile, lu sous une place des gros corps (comme lireGros).
func (a boitesAPI) poserPoint(w http.ResponseWriter, r *http.Request) {
	ip := ipOf(r)
	if !a.lim.AllowPoint(ip) {
		writeLimit(w, time.Second)
		return
	}
	if r.ContentLength != taillePoint {
		w.Header().Set("Connection", "close")
		failBoites(w, errBadRequest)
		return
	}
	rendre, err := grosCorps.Acquire(a.lim.Key(ip))
	if err != nil {
		w.Header().Set("Connection", "close")
		failBoites(w, compte.ErrBusy)
		return
	}
	defer rendre()
	if err := http.NewResponseController(w).SetReadDeadline(time.Now().Add(echeanceLecture(taillePoint))); err != nil &&
		!errors.Is(err, http.ErrNotSupported) {
		failBoites(w, errBadRequest)
		return
	}
	c := make([]byte, taillePoint)
	if _, err := io.ReadFull(r.Body, c); err != nil {
		failBoites(w, errBadRequest)
		return
	}
	if err := a.b.PoserPoint([32]byte(c), c[40:]); err != nil {
		failBoites(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct{}{})
}

// lirePoint : { ecriture } → epoque ‖ point (application/octet-stream) ; aucun point : 404,
// comme une boîte inconnue.
func (a boitesAPI) lirePoint(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Ecriture string `json:"ecriture"`
	}
	if err := lire(w, r, &b, maxJSON); err != nil {
		failBoites(w, err)
		return
	}
	e, err := secret(b.Ecriture, 32)
	if err != nil {
		failBoites(w, err)
		return
	}
	ep, p, err := a.b.LirePoint([32]byte(e))
	if err != nil {
		failBoites(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	w.WriteHeader(http.StatusOK)
	w.Write(binary.BigEndian.AppendUint64(nil, ep))
	w.Write(p)
}

// ws : comme le WebSocket du salon (salonWS) : Origin exacte, poignée de main vérifiée, puis
// une place de connexion de boîtes (8 par connexion, 429 limit) et une place de WebSocket
// (wsSlots, communes avec les salons : mémoire budgétée), échéances effacées, compression
// coupée. Les limites de la connexion sont des seaux sans clé, plus les octets déposés du jour de
// son adresse (clés HMAC du jour, en mémoire) ; l'adresse n'est lue qu'ici.
func (a boitesAPI) ws(w http.ResponseWriter, r *http.Request) {
	hote := origineWS(r, a.origin)
	if hote == "" {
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
	rendreCnx, ok := a.lim.AllowConnexionBoites(ipOf(r))
	if !ok {
		writeLimit(w, slotRetry)
		return
	}
	defer rendreCnx()
	release, ok := a.slot(w, r, a.wsSlots)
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
	_ = a.b.Servir(r.Context(), wsLien{c, boites.ErrProtocole}, a.lim.AllowDepot(), a.lim.AllowDepotOctets(ipOf(r)), a.lim.AllowLu())
}
