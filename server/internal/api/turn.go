package api

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha1" //nolint:gosec // HMAC-SHA1 imposé par le protocole TURN (identifiants temporaires « REST »), pas un choix
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"strconv"
	"time"
)

// Relais des appels. Tout le média y passe, chiffré de bout en bout, jamais
// en direct entre participants : l'adresse IP de chacun resterait visible des autres (spec §39.3.1).
//
// Identifiants temporaires (mécanisme « REST » de TURN, vérifié par deploy/shhcheck/turn.go) : nom = « <échéance
// Unix>:<16 octets en hex> », mot de passe = base64(HMAC-SHA1(secret partagé, nom)). Les 8
// premiers octets sont l'étiquette du lecteur (etiquette : HMAC-SHA-256 du secret et du lecteur
// de la boîte, tronqué), les 8 derniers sont aléatoires. Le relais compte ses allocations par
// étiquette : redemander des identifiants ne multiplie pas son quota (audit du 5 décembre).
// Le relais ne peut en retrouver ni la boîte, ni le compte ; il voit seulement que deux
// identifiants viennent du même lecteur. Rien n'est écrit sur disque.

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
// l'allocation : un appel dure donc 4 heures au plus pour chacun ; il suffit
// de rappeler. 4 h et non 6 (décision du propriétaire, 1er décembre, D42-43 ; 2 h trop court pour un
// appel) : des identifiants donnés valent jusqu'à leur échéance (le relais ne connaît personne, rien
// n'est révocable).
const turnTTL = 4 * time.Hour

// identifiantsTurn : nom et mot de passe temporaires valables jusqu'à exp.
func identifiantsTurn(secret []byte, exp time.Time, alea []byte) (nom, mdp string) {
	nom = strconv.FormatInt(exp.Unix(), 10) + ":" + hex.EncodeToString(alea)
	mac := hmac.New(sha1.New, secret)
	mac.Write([]byte(nom))
	return nom, base64.StdEncoding.EncodeToString(mac.Sum(nil))
}

// etiquette : HMAC-SHA-256(secret du relais, « shhdrop/turn/boite » ‖ 0 ‖ lecteur) : lecteur
// d'une boîte de conversation.
func etiquette(secret, lecteur []byte) []byte {
	m := hmac.New(sha256.New, secret)
	m.Write([]byte("shhdrop/turn/boite\x00"))
	m.Write(lecteur)
	return m.Sum(nil)
}

// identifiants : nom et mot de passe pour ttl. L'étiquette ouvre le nom : le relais compte les
// allocations par appareil, sans savoir de qui il s'agit.
func (t Turn) identifiants(lecteur []byte, ttl time.Duration) (nom, mdp string, err error) {
	var alea [16]byte
	copy(alea[:8], etiquette(t.Secret, lecteur))
	if _, err := rand.Read(alea[8:]); err != nil {
		return "", "", err
	}
	nom, mdp = identifiantsTurn(t.Secret, t.now().Add(ttl), alea[:])
	return nom, mdp, nil
}
