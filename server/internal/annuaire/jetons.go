package annuaire

import (
	"bytes"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"database/sql"
	"encoding/binary"
	"errors"
	"math/big"
	"sync"
	"time"

	"github.com/cloudflare/circl/blindsign/blindrsa"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/paiement"
	"github.com/skoow/shhdrop/server/internal/paris"
)

// Jetons anonymes de l'annuaire (conception de la messagerie §6 ; plan de l'étape 1, tâche 6) :
// même protocole et même client que les jetons des offres (paiement/jetons.go : Privacy Pass,
// RFC 9578 type 2, circl blindrsa ; moteur engine/jetons-wasm), émis gratuitement à un compte
// connecté (limits.AllowJetonsAnnuaire), dépensés sans session. Une clé par sorte et par jour de
// Paris, la même pour tous, tirée à la première demande et gardée dans comptes.db
// (annuaire_cles, retirées des sauvegardes) ; publiée d'aujourd'hui à J+JoursAvance, comme celles
// des offres (S17 : l'appareil refuse une clé différente pour un jour déjà vu). Un jeton vaut le
// jour de sa clé et le lendemain ; son empreinte dépensée est gardée deux jours.

// Sorte : usage d'un jeton, chacune avec ses clés (un jeton de recherche n'ouvre pas une boîte).
type Sorte uint8

const (
	// Recherche : recherche par pseudo et suggestions.
	Recherche Sorte = 1
	// Demande : clé par boîte (QR) ; dépôt d'une demande (tâche 7).
	Demande Sorte = 2
)

// JoursAvance : jours de clés publiées d'avance (comme paiement.JoursAvance).
const JoursAvance = paiement.JoursAvance

const (
	nkJeton    = 256
	requeteLen = 2 + 1 + nkJeton
	jetonLen   = 2 + 32 + 32 + 32 + nkJeton
)

// ErrJeton : jeton refusé (forme, clé inconnue ou échue, signature, déjà dépensé), une seule
// erreur pour toutes les causes.
var ErrJeton = errors.New("jeton invalide")

// cleJeton : clé d'une sorte pour un jour ; sk nil : absente de la base (pas encore tirée).
type cleJeton struct {
	jour  int64
	sorte Sorte
	sk    *rsa.PrivateKey
	spki  []byte
	kid   [32]byte
}

// jetons : clés et dépenses, sur comptes.db.
type jetons struct {
	db       *sql.DB
	now      func() time.Time
	emetteur string
	mu       sync.Mutex
	cache    []cleJeton // de la veille à J+JoursAvance, absentes comprises
	purge    int64      // jour de la dernière purge
}

// cle : clé (jour, sorte), lue ou tirée (creer) ; sk nil si absente et !creer. Le cache garde
// aussi les absences : toutes les clés sont tirées par ce processus. Une fois par jour, les clés
// d'avant la veille et les dépenses d'avant-hier sont effacées.
func (j *jetons) cle(jour int64, s Sorte, creer bool) (cleJeton, error) {
	j.mu.Lock()
	defer j.mu.Unlock()
	auj := paris.Etiquette(j.now())
	if j.purge != auj {
		if _, err := j.db.Exec(`DELETE FROM annuaire_cles WHERE jour < ?`, auj-jourS); err != nil {
			return cleJeton{}, err
		}
		if _, err := j.db.Exec(`DELETE FROM annuaire_depenses WHERE jour < ?`, auj-jourS); err != nil {
			return cleJeton{}, err
		}
		garde := j.cache[:0]
		for _, c := range j.cache {
			if c.jour >= auj-jourS {
				garde = append(garde, c)
			}
		}
		j.cache, j.purge = garde, auj
	}
	i := -1
	for k, c := range j.cache {
		if c.jour == jour && c.sorte == s {
			if c.sk != nil || !creer {
				return c, nil
			}
			i = k
		}
	}
	var der []byte
	err := j.db.QueryRow(`SELECT sk FROM annuaire_cles WHERE jour=? AND sorte=?`, jour, s).Scan(&der)
	switch {
	case errors.Is(err, sql.ErrNoRows) && creer:
		sk, err := rsa.GenerateKey(rand.Reader, 2048)
		if err != nil {
			return cleJeton{}, err
		}
		der = x509.MarshalPKCS1PrivateKey(sk)
		if _, err := j.db.Exec(`INSERT INTO annuaire_cles(jour, sorte, sk) VALUES(?,?,?)`, jour, s, der); err != nil {
			return cleJeton{}, err
		}
	case errors.Is(err, sql.ErrNoRows):
		c := cleJeton{jour: jour, sorte: s}
		j.cache = append(j.cache, c)
		return c, nil
	case err != nil:
		return cleJeton{}, err
	}
	sk, err := x509.ParsePKCS1PrivateKey(der)
	if err != nil {
		return cleJeton{}, err
	}
	spki, err := paiement.SPKI(&sk.PublicKey)
	if err != nil {
		return cleJeton{}, err
	}
	c := cleJeton{jour: jour, sorte: s, sk: sk, spki: spki, kid: sha256.Sum256(spki)}
	if i >= 0 {
		j.cache[i] = c
	} else {
		j.cache = append(j.cache, c)
	}
	return c, nil
}

// CleDuJour : clé publique d'une sorte pour un jour (étiquette de Paris, paris.Etiquette).
type CleDuJour struct {
	Jour  int64
	Sorte Sorte
	SPKI  []byte
}

// Cles : clés publiques d'aujourd'hui à J+JoursAvance (tirées au besoin), par jour croissant
// puis recherche, demande.
func (s *Service) Cles() ([]CleDuJour, error) {
	auj := paris.Etiquette(s.now())
	out := make([]CleDuJour, 0, 2*(JoursAvance+1))
	for d := int64(0); d <= JoursAvance; d++ {
		for _, so := range []Sorte{Recherche, Demande} {
			c, err := s.jetons.cle(auj+d*jourS, so, true)
			if err != nil {
				return nil, err
			}
			out = append(out, CleDuJour{c.jour, so, c.spki})
		}
	}
	return out, nil
}

// Emetteur : issuer_name du défi (hôte du service, comme les jetons des offres).
func (s *Service) Emetteur() string { return s.jetons.emetteur }

// EmettreJetons : signe en aveugle les demandes (TokenRequest) de jetons de recherche et de
// demande du compte h avec les clés du jour ; toutes vérifiées avant de compter
// (limits.AllowJetonsAnnuaire, tout ou rien) et de signer. Refus : demande d'une autre clé ou mal
// formée, lot vide (ErrRequete) ; limite du jour (compte.ErrLimit, jusqu'à minuit à Paris).
func (s *Service) EmettreJetons(h [16]byte, recherche, demande [][]byte) (sr, sd [][]byte, err error) {
	if len(recherche)+len(demande) == 0 {
		return nil, nil, ErrRequete
	}
	auj := paris.Etiquette(s.now())
	cr, err := s.jetons.cle(auj, Recherche, true)
	if err != nil {
		return nil, nil, err
	}
	cd, err := s.jetons.cle(auj, Demande, true)
	if err != nil {
		return nil, nil, err
	}
	for _, x := range []struct {
		c    cleJeton
		reqs [][]byte
	}{{cr, recherche}, {cd, demande}} {
		for _, r := range x.reqs {
			if len(r) != requeteLen || binary.BigEndian.Uint16(r) != paiement.TypeJeton || r[2] != x.c.kid[31] ||
				new(big.Int).SetBytes(r[3:]).Cmp(x.c.sk.N) >= 0 {
				return nil, nil, ErrRequete
			}
		}
	}
	if !s.lim.AllowJetonsAnnuaire(h, len(recherche), len(demande)) {
		return nil, nil, compte.ErrLimit{Retry: s.lim.JourRetry()}
	}
	if sr, err = signer(cr, recherche); err != nil {
		return nil, nil, err
	}
	if sd, err = signer(cd, demande); err != nil {
		return nil, nil, err
	}
	return sr, sd, nil
}

func signer(c cleJeton, reqs [][]byte) ([][]byte, error) {
	sig := blindrsa.NewSigner(c.sk)
	out := make([][]byte, len(reqs))
	for i, r := range reqs {
		var err error
		if out[i], err = sig.BlindSign(r[3:]); err != nil {
			return nil, err
		}
	}
	return out, nil
}

// depenser : vérifie un jeton de la sorte s (clé du jour ou de la veille, défi, signature) puis
// garde son empreinte SHA-256 avec le jour ; rien d'autre.
func (j *jetons) depenser(s Sorte, jeton []byte) error {
	if len(jeton) != jetonLen || binary.BigEndian.Uint16(jeton) != paiement.TypeJeton {
		return ErrJeton
	}
	dd := sha256.Sum256(paiement.Defi(j.emetteur))
	if !bytes.Equal(jeton[34:66], dd[:]) {
		return ErrJeton
	}
	auj := paris.Etiquette(j.now())
	var pk *rsa.PublicKey
	for _, jour := range []int64{auj, auj - jourS} {
		c, err := j.cle(jour, s, false)
		if err != nil {
			return err
		}
		if c.sk != nil && bytes.Equal(c.kid[:], jeton[66:98]) {
			pk = &c.sk.PublicKey
		}
	}
	if pk == nil {
		return ErrJeton
	}
	v, err := blindrsa.NewVerifier(blindrsa.SHA384PSSDeterministic, pk)
	if err != nil {
		return err
	}
	if v.Verify(jeton[:98], jeton[98:]) != nil {
		return ErrJeton
	}
	e := sha256.Sum256(jeton)
	res, err := j.db.Exec(`INSERT OR IGNORE INTO annuaire_depenses(h, jour) VALUES(?,?)`, e[:], auj)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n != 1 {
		return ErrJeton
	}
	return nil
}
