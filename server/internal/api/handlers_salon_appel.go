package api

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha1" //nolint:gosec // HMAC-SHA1 imposé par le protocole TURN (identifiants temporaires « REST »), pas un choix
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"math"
	"net/http"
	"strconv"
	"time"

	"github.com/skoow/shhdrop/server/internal/paiement"
	"github.com/skoow/shhdrop/server/internal/salon"
	"github.com/skoow/shhdrop/server/internal/share"
)

// Appels audio et vidéo du salon (conception des appels). Le serveur ne voit ni
// le son, ni l'image, ni la signalisation (messages du salon, chiffrés par MLS) : il donne
// seulement à un membre des identifiants temporaires du relais TURN, par où passe tout le
// média (jamais en direct entre participants : l'adresse IP de chacun resterait visible des
// autres, spec §39.3.1).
//
// Identifiants temporaires (mécanisme « REST » de TURN, vérifié par deploy/shhcheck/turn.go) : nom = « <échéance
// Unix>:<16 octets en hex> », mot de passe = base64(HMAC-SHA1(secret partagé, nom)). Les 8
// premiers octets sont l'étiquette du siège (etiquetteSiege : HMAC-SHA-256 du secret, du salon et
// du siège, tronqué), les 8 derniers sont aléatoires. Le relais compte ses allocations par
// étiquette : redemander des identifiants ne multiplie pas son quota (audit du 5 décembre).
// Le relais ne peut en retrouver ni le salon, ni le siège, ni le compte ; il voit seulement que
// deux identifiants viennent du même siège. Rien n'est écrit sur disque.

// Turn : relais des appels. Secret : secret partagé avec le relais (deploy/shhcheck/turn.go).
type Turn struct {
	URLs   []string
	Secret []byte
	// Now : horloge (tests) ; nil : time.Now.
	Now func() time.Time
}

func (t Turn) now() time.Time {
	if t.Now != nil {
		return t.Now()
	}
	return time.Now()
}

func (t Turn) actif() bool { return len(t.URLs) != 0 && len(t.Secret) != 0 }

// turnTTL : durée de vie des identifiants. Le relais les vérifie à chaque renouvellement de
// l'allocation : un appel dure donc 4 heures au plus pour chacun (le site le dit dix minutes
// avant, web/src/salon/appel.ts ; il suffit de rappeler). 4 h et non 6 (décision du
// propriétaire, 1er décembre, D42-43 ; 2 h essayé puis écarté : trop court pour un appel) : un
// membre exclu garde ses identifiants jusqu'à leur échéance (le relais ne connaît personne,
// rien n'est révocable).
const turnTTL = 4 * time.Hour

// identifiantsTurn : nom et mot de passe temporaires valables jusqu'à exp.
func identifiantsTurn(secret []byte, exp time.Time, alea []byte) (nom, mdp string) {
	nom = strconv.FormatInt(exp.Unix(), 10) + ":" + hex.EncodeToString(alea)
	mac := hmac.New(sha1.New, secret)
	mac.Write([]byte(nom))
	return nom, base64.StdEncoding.EncodeToString(mac.Sum(nil))
}

// appels : les appels sont offerts par ce serveur dès que le relais est configuré (D42-66) :
// gratuits, 2 min par salon puis 30 min d'attente (salon/appels.go) ; sans limite pour le siège
// qui présente un jeton Plus ou Pro (paiement ouvert seulement).
// etiquetteSiege : HMAC-SHA-256(secret du relais, « shhdrop/turn/siege » ‖ 0 ‖ cle du siège).
func etiquetteSiege(secret, cle []byte) []byte {
	m := hmac.New(sha256.New, secret)
	m.Write([]byte("shhdrop/turn/siege\x00"))
	m.Write(cle)
	return m.Sum(nil)
}

func (a salonAPI) appels() bool { return a.turn.actif() }

// errOffreRequise : aucun droit payant sur ce siège et aucun jeton présenté (402 offre_requise).
var errOffreRequise = errors.New("offre requise")

// appel : POST /api/rooms/call (X-Shh-Membre ; corps {} ou {"gratuit":true} ; sans « gratuit »
// seulement, facultatifs « Authorization: PrivateToken token=<base64url> » (RFC 9577) et, avec
// lui, {"jetons":[…]} : les paiement.JetonsAcces − 1 autres jetons, D42-97) →
// {urls, username, credential, ttl_s, gratuit, attente_s}.
//
// Droits (conception des appels §5.1, D42-66), comptés avec l'horloge du serveur :
//   - siège qui a déjà le droit payant : identifiants jusqu'à min(4 h, fin du salon), aucun jeton lu ;
//   - avec les 10 jetons (paiement.JetonsAcces, 100 Mio : la valeur d'un jeton d'avant D42-97)
//     d'une offre qui comprend `appel_audio` (Plus, Pro) : jetons dépensés, droit payant pour CE
//     siège jusqu'à la fin du salon (jetons rendus si le droit existait déjà) ;
//   - corps {} sans jeton : 402 offre_requise (rien n'est ouvert : un site qui a un pass présente
//     alors un jeton, sans quoi il redemande en gratuit, sans gâcher la fenêtre gratuite) ;
//   - corps {"gratuit":true} : fenêtre gratuite du salon (2 min, puis 30 min d'attente) ;
//     identifiants jusqu'à sa fin (le relais coupe alors l'allocation), `gratuit` vrai et
//     `attente_s`, délai avant le prochain appel gratuit ; hors fenêtre : 429 appel_attente avec
//     retry_after_s.
//
// En-tête absent ou mal formé, corps autre, nombre de jetons faux (un seul : site d'avant
// D42-97), jeton invalide ou déjà dépensé, offre sans le droit, jeton avec {"gratuit":true} : 400 ; jeton de membre inconnu, salon échu : 404 ; jeton révoqué :
// 403 excluded ; plus de 20 demandes par heure pour ce membre : 429 limit (avant toute dépense).
// Route absente (404 uniforme) sans relais.
func (a salonAPI) appel(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Gratuit *bool    `json:"gratuit"`
		Jetons  []string `json:"jetons"`
	}
	if err := readJSONMax(w, r, &b, maxJetonsAccesJSON); err != nil {
		failSalon(w, err)
		return
	}
	gratuit := b.Gratuit != nil && *b.Gratuit
	if (b.Gratuit != nil && !gratuit) || (gratuit && (len(r.Header.Values("Authorization")) != 0 || b.Jetons != nil)) {
		failSalon(w, errBadRequest)
		return
	}
	mb, jeton, err := a.membre(r)
	if err != nil {
		failSalon(w, err)
		return
	}
	v := share.Verifier(jeton)
	if !a.lim.AllowAppel(v[:]) {
		writeLimit(w, time.Hour)
		return
	}
	reste, paye, err := a.m.AppelPaye(mb)
	if err != nil {
		failSalon(w, err)
		return
	}
	var attente time.Duration
	switch {
	case paye:
		gratuit = false // droit payant : le corps {"gratuit":true} ne le réduit pas
	case gratuit:
		var nouveau bool
		reste, attente, nouveau, err = a.m.AppelGratuit(mb)
		if err != nil {
			failSalon(w, err)
			return
		}
		if reste == 0 {
			writeRetry(w, http.StatusTooManyRequests, "appel_attente", attente)
			return
		}
		if nouveau {
			a.usage.AppelsGratuits()
		}
	default:
		if reste, err = a.ouvrirAppelPaye(r, b.Jetons, mb); err != nil {
			if errors.Is(err, errOffreRequise) {
				writeErr(w, http.StatusPaymentRequired, "offre_requise")
				return
			}
			failSalon(w, err)
			return
		}
	}
	var alea [16]byte
	et := etiquetteSiege(a.turn.Secret, mb.Cle())
	copy(alea[:8], et[:8])
	if _, err := rand.Read(alea[8:]); err != nil {
		failSalon(w, err)
		return
	}
	ttl := min(turnTTL, reste).Truncate(time.Second)
	nom, mdp := identifiantsTurn(a.turn.Secret, a.turn.now().Add(ttl), alea[:])
	a.usage.IdentifiantsTurn()
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, struct {
		URLs       []string `json:"urls"`
		Username   string   `json:"username"`
		Credential string   `json:"credential"`
		TTL        int64    `json:"ttl_s"`
		Gratuit    bool     `json:"gratuit"`
		Attente    int64    `json:"attente_s"`
	}{a.turn.URLs, nom, mdp, int64(ttl / time.Second), gratuit, int64(math.Ceil(attente.Seconds()))})
}

// ouvrirAppelPaye : dépense les jetons présentés (jetonsAcces, D42-97 : 10 jetons ;
// errOffreRequise sans en-tête ou sans jetons configurés) et donne le droit payant au siège de
// mb ; les jetons sont rendus si leur offre n'a pas le droit, si l'ouverture échoue, ou si le
// siège l'avait déjà. Rend le temps restant du droit.
func (a salonAPI) ouvrirAppelPaye(r *http.Request, extra []string, mb salon.Membre) (time.Duration, error) {
	if a.jetons == nil {
		if len(r.Header.Values("Authorization")) != 0 || extra != nil {
			return 0, errBadRequest
		}
		return 0, errOffreRequise
	}
	tier, jp, err := a.jetonsAcces(r, extra)
	if err != nil {
		return 0, err
	}
	if jp == nil {
		return 0, errOffreRequise
	}
	if !paiement.Offre(tier).A("appel_audio") {
		a.rendreJetons(jp)
		return 0, errBadRequest
	}
	reste, deja, err := a.m.OuvrirAppelPaye(mb)
	if err != nil || deja {
		a.rendreJetons(jp)
	} else {
		a.usage.AppelsOuverts()
	}
	return reste, err
}
