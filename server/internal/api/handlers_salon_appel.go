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

	"github.com/skoow/shhdrop/server/internal/salon"
)

// Appels audio et vidéo du salon (conception des appels). Le serveur ne voit ni
// le son, ni l'image, ni la signalisation (messages du salon, chiffrés par MLS) : il donne
// seulement à un membre des identifiants temporaires du relais TURN, par où passe tout le
// média (jamais en direct entre participants : l'adresse IP de chacun resterait visible des
// autres, spec §39.3.1).
//
// Identifiants temporaires (mécanisme « REST » de TURN, vérifié par deploy/shhcheck/turn.go) : nom = « <échéance
// Unix>:<16 octets en hex> », mot de passe = base64(HMAC-SHA1(secret partagé, nom)). Les 8
// premiers octets sont l'étiquette du siège (etiquette : HMAC-SHA-256 du secret, du salon et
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

// etiquette : HMAC-SHA-256(secret du relais, « shhdrop/turn/ » ‖ sorte ‖ 0 ‖ cle) ; sorte :
// « siege » (salon) ou « boite » (lecteur d'une boîte de conversation).
func etiquette(secret []byte, sorte string, cle []byte) []byte {
	m := hmac.New(sha256.New, secret)
	m.Write([]byte("shhdrop/turn/" + sorte + "\x00"))
	m.Write(cle)
	return m.Sum(nil)
}

// identifiants : nom et mot de passe pour ttl. L'étiquette ouvre le nom : le relais compte les
// allocations par appareil, sans savoir de qui il s'agit.
func (t Turn) identifiants(sorte string, cle []byte, ttl time.Duration) (nom, mdp string, err error) {
	var alea [16]byte
	copy(alea[:8], etiquette(t.Secret, sorte, cle))
	if _, err := rand.Read(alea[8:]); err != nil {
		return "", "", err
	}
	nom, mdp = identifiantsTurn(t.Secret, t.now().Add(ttl), alea[:])
	return nom, mdp, nil
}

// appels : les appels sont offerts par ce serveur dès que le relais est configuré (D42-66) :
// gratuits, 2 min par salon puis 30 min d'attente (salon/appels.go) ; sans limite pour le siège
// qui présente un jeton Plus ou Pro (paiement ouvert seulement).
func (a salonAPI) appels() bool { return a.turn.actif() }

// errOffreRequise : aucun droit payant sur ce siège et aucun jeton présenté (402 offre_requise).
var errOffreRequise = errors.New("offre requise")

// appel : POST /api/rooms/call (X-Shh-Membre ; corps {}, {"gratuit":true} ou
// {"gratuit":true,"sonde":true} ; avec {} seulement, facultatif « Authorization: PrivateToken
// token=<base64url> » (RFC 9577) : UN jeton d'appel, campagne d'essais n° 30) →
// {urls, username, credential, ttl_s, gratuit, attente_s}.
//
// Droits (conception des appels §5.1, D42-66), comptés avec l'horloge du serveur :
//   - siège qui a déjà le droit payant : identifiants jusqu'à min(4 h, fin du salon), aucun jeton lu ;
//   - avec un jeton d'appel (paiement/appels.go : émis à un pass Plus ou Pro, AppelsParJour par
//     jour de Paris, rien de décompté du volume de partage ; décision du propriétaire du
//     6 décembre, campagne d'essais n° 30, qui remplace les 10 jetons de partage de D42-97 et
//     D42-103) : jeton dépensé, droit payant pour CE siège jusqu'à la fin du salon (jeton rendu
//     si le droit existait déjà) ;
//   - corps {} sans jeton : 402 offre_requise (rien n'est ouvert : un site qui a un pass présente
//     alors un jeton, sans quoi il passe au gratuit, sans gâcher la fenêtre gratuite) ;
//   - corps {"gratuit":true,"sonde":true} : rien n'est ouvert ni donné ; 200 {"gratuit":…,
//     "ttl_s":…} si un appel gratuit est possible maintenant (le site de l'appelant fait sonner
//     sans identifiants : la fenêtre part au premier décroché, campagne d'essais n° 8), sinon le
//     même refus que ci-dessous ;
//   - corps {"gratuit":true} : fenêtre gratuite du salon (2 min, puis 30 min d'attente), ouverte
//     par la première de ces demandes ; identifiants jusqu'à sa fin (le relais coupe alors
//     l'allocation), `gratuit` vrai et `attente_s`, délai avant le prochain appel gratuit ;
//     refus : 429 appel_attente (attente après une fenêtre) ou appel_se_termine (fenêtre ouverte
//     qui finit dans moins de 10 s, campagne d'essais APPELS-3), avec retry_after_s.
//
// En-tête absent ou mal formé, corps autre (dont l'ancien champ « jetons »), jeton invalide, déjà
// dépensé ou d'une autre clé, jeton avec « gratuit » : 400 ; jeton de membre inconnu, salon
// échu : 404 ; jeton révoqué : 403 excluded. Aucune limite par heure (décision du propriétaire
// du 15 décembre) : la fenêtre gratuite et les jetons bornent déjà les appels. Route absente (404
// uniforme) sans relais.
func (a salonAPI) appel(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Gratuit *bool `json:"gratuit"`
		Sonde   *bool `json:"sonde"`
	}
	if err := readJSON(w, r, &b); err != nil {
		failSalon(w, err)
		return
	}
	gratuit := b.Gratuit != nil && *b.Gratuit
	sonde := b.Sonde != nil && *b.Sonde
	if (b.Gratuit != nil && !gratuit) || (b.Sonde != nil && (!sonde || !gratuit)) || (gratuit && len(r.Header.Values("Authorization")) != 0) {
		failSalon(w, errBadRequest)
		return
	}
	mb, _, err := a.membre(r)
	if err != nil {
		failSalon(w, err)
		return
	}
	reste, paye, err := a.m.AppelPaye(mb)
	if err != nil {
		failSalon(w, err)
		return
	}
	var attente time.Duration
	switch {
	case paye && sonde:
		writeJSON(w, http.StatusOK, struct {
			Gratuit bool  `json:"gratuit"`
			TTL     int64 `json:"ttl_s"`
		}{false, int64(min(turnTTL, reste) / time.Second)})
		return
	case paye:
		gratuit = false // droit payant : le corps {"gratuit":true} ne le réduit pas
	case sonde:
		ttl, attente, finit, err := a.m.AppelGratuitSonde(mb)
		if err != nil {
			failSalon(w, err)
			return
		}
		if ttl == 0 {
			refusGratuit(w, attente, finit)
			return
		}
		writeJSON(w, http.StatusOK, struct {
			Gratuit bool  `json:"gratuit"`
			TTL     int64 `json:"ttl_s"`
		}{true, int64(ttl / time.Second)})
		return
	case gratuit:
		var nouveau, finit bool
		reste, attente, nouveau, finit, err = a.m.AppelGratuit(mb)
		if err != nil {
			failSalon(w, err)
			return
		}
		if reste == 0 {
			refusGratuit(w, attente, finit)
			return
		}
		if nouveau {
			a.usage.AppelsGratuits()
		}
	default:
		if len(r.Header.Values("Authorization")) == 0 {
			writeErr(w, http.StatusPaymentRequired, "offre_requise")
			return
		}
		if reste, err = a.ouvrirAppelPaye(r, mb); err != nil {
			failSalon(w, err)
			return
		}
	}
	ttl := min(turnTTL, reste).Truncate(time.Second)
	nom, mdp, err := a.turn.identifiants("siege", mb.Cle(), ttl)
	if err != nil {
		failSalon(w, err)
		return
	}
	a.usage.IdentifiantsTurn()
	writeJSON(w, http.StatusOK, struct {
		URLs       []string `json:"urls"`
		Username   string   `json:"username"`
		Credential string   `json:"credential"`
		TTL        int64    `json:"ttl_s"`
		Gratuit    bool     `json:"gratuit"`
		Attente    int64    `json:"attente_s"`
	}{a.turn.URLs, nom, mdp, int64(ttl / time.Second), gratuit, int64(math.Ceil(attente.Seconds()))})
}

// refusGratuit : 429, appel_se_termine (fenêtre ouverte qui finit dans moins de 10 s) ou
// appel_attente, et le délai avant le prochain appel gratuit.
func refusGratuit(w http.ResponseWriter, attente time.Duration, finit bool) {
	code := "appel_attente"
	if finit {
		code = "appel_se_termine"
	}
	writeRetry(w, http.StatusTooManyRequests, code, attente)
}

// ouvrirAppelPaye : dépense le jeton d'appel présenté (jetonAppelDe ; 400 sans paiement ou
// jeton refusé) et donne le droit payant au siège de mb ; le jeton est rendu si l'ouverture
// échoue ou si le siège avait déjà le droit. Rend le temps restant du droit.
func (a salonAPI) ouvrirAppelPaye(r *http.Request, mb salon.Membre) (time.Duration, error) {
	j, err := a.jetonAppelDe(r)
	if err != nil {
		return 0, err
	}
	if j == nil {
		return 0, errBadRequest
	}
	reste, deja, err := a.m.OuvrirAppelPaye(mb)
	if err != nil || deja {
		a.rendreJeton(j)
	} else {
		a.usage.AppelsOuverts()
	}
	return reste, err
}
