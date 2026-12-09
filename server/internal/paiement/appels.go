package paiement

import (
	"bytes"
	"crypto/sha256"
	"database/sql"
	"encoding/binary"
	"errors"
	"math/big"
	"time"

	"github.com/cloudflare/circl/blindsign/blindrsa"
	"github.com/skoow/shhdrop/server/internal/paris"
)

// Jetons d'appel (décision du propriétaire du 6 décembre, campagne d'essais, n° 30 ; remplace la
// dépense de JetonsAcces jetons de partage par appel de D42-103) : ouvrir les appels d'un salon
// ne décompte plus rien du volume de partage d'une offre Plus ou Pro ; à la place, un pass peut
// ouvrir les appels de AppelsParJour salons par jour de Paris, remis à zéro à minuit à Paris
// (jourDe, paquet paris). Depuis D42-111 (décision du propriétaire du 9 décembre), ce plafond
// n'est plus qu'un garde-fou contre les abus, au moins 10 fois l'usage humain (comme D42-106) :
// « Illimité » est vrai pour Plus et Pro.
//
// Le compteur le moins identifiant possible (même mécanisme que les jetons de partage, §7 de la
// conception du paiement) :
//   - le serveur compte, par pass (empreinte Q, la seule chose qu'il en garde déjà), les jetons
//     d'appel ÉMIS aujourd'hui (table appels_jour : Q, jour, nombre ; effacée avec le pass) ;
//   - un jeton d'appel est signé en aveugle (Privacy Pass, RFC 9578 type 2, même bibliothèque)
//     par une clé du jour PROPRE AUX APPELS, la même pour Plus et Pro : à la dépense
//     (POST /api/rooms/call), le serveur ne sait ni de quel pass ni de quelle offre il vient ;
//   - il n'est accepté que le jour de sa clé (pas le lendemain, contrairement aux jetons de
//     partage) : le plafond du jour vaut donc aussi pour les dépenses ;
//   - rien ne relie un salon, un siège ou un compte au pass : ni à l'émission (le serveur voit le
//     pass, pas le salon), ni à la dépense (il voit le salon, pas le pass). Écart résiduel, comme
//     S16 : une émission faite au moment de l'appel (réserve vide sur l'appareil) se suit d'une
//     dépense à quelques secondes ; le site garde donc un jeton d'appel d'avance, obtenu à une
//     heure tirée au hasard (web/src/paiement/appel.ts).
//
// Une clé à part est nécessaire : avec la clé des partages, un jeton de partage ouvrirait les
// appels (et inversement), et le plafond du jour ne pourrait pas être compté (l'émission est
// aveugle : le serveur ne voit pas à quoi servira le jeton).

// offreAppel : « formule » des clés d'appel dans le cache des clés (jamais une offre vendue).
const offreAppel Offre = 3

// AppelsParJour : salons dont un pass peut ouvrir les appels par jour de Paris (n° 30) ;
// plafond anti-abus qu'aucun usage normal n'atteint (D42-111 : 5 et 20 avant le 9 décembre).
func AppelsParJour(o Offre) int {
	switch o {
	case Plus:
		return 200
	case Pro:
		return 200
	}
	return 0
}

// ErrLimiteAppels : le pass a déjà reçu ses AppelsParJour jetons d'appel aujourd'hui.
var ErrLimiteAppels = errors.New("limite d'appels du jour atteinte")

// ClesAppel : clés publiques des jetons d'appel d'aujourd'hui à J+JoursAvance (tirées au besoin),
// par jour croissant. Mêmes règles que Cles (S17 sur l'appareil).
func (j *Jetons) ClesAppel() ([]CleDuJour, error) {
	auj := jourDe(j.now())
	out := make([]CleDuJour, 0, JoursAvance+1)
	for d := int64(0); d <= JoursAvance; d++ {
		jour := auj + d*jourS
		c, _, err := j.cle(jour, offreAppel, true)
		if err != nil {
			return nil, err
		}
		out = append(out, CleDuJour{jour, offreAppel, c.spki})
	}
	return out, nil
}

// EmettreAppel : signe en aveugle UNE demande de jeton d'appel avec la clé d'appel du jour, pour
// un pass valable dont l'offre comprend les appels ; décompte un appel du jour du pass (tout ou
// rien). ErrLimiteAppels : plafond du jour atteint ; ErrPasDeJetons : pass inconnu, révoqué, échu.
func (j *Jetons) EmettreAppel(s *Service, p Pass, requete []byte) ([]byte, error) {
	auj := jourDe(j.now())
	// Pass valable (payé, non révoqué, non échu) : peutPrendre sans jeton de partage (n = 0).
	offre, err := s.peutPrendre(p, 0)
	if err != nil {
		return nil, err
	}
	if !offre.A("appel_audio") {
		return nil, ErrPasDeJetons
	}
	c, _, err := j.cle(auj, offreAppel, true)
	if err != nil {
		return nil, err
	}
	if len(requete) != requeteLen || binary.BigEndian.Uint16(requete) != TypeJeton || requete[2] != c.kid[31] ||
		new(big.Int).SetBytes(requete[3:]).Cmp(c.sk.N) >= 0 {
		return nil, errJeton
	}
	sig, err := blindrsa.NewSigner(c.sk).BlindSign(requete[3:])
	if err != nil {
		return nil, errJeton
	}
	if err := s.prendreAppel(p, offre, auj); err != nil {
		return nil, err
	}
	j.cpt.appelsEmis.Add(1)
	return sig, nil
}

// prendreAppel : un appel du jour auj pour le pass p (offre o), dans la limite AppelsParJour.
func (s *Service) prendreAppel(p Pass, o Offre, auj int64) error {
	q := p.Empreinte()
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var jour int64
	var n int
	err = tx.QueryRow(`SELECT jour, n FROM appels_jour WHERE q=?`, q[:]).Scan(&jour, &n)
	switch {
	case errors.Is(err, sql.ErrNoRows):
		jour, n = auj, 0
	case err != nil:
		return err
	}
	if jour != auj {
		jour, n = auj, 0
	}
	if n >= AppelsParJour(o) {
		return ErrLimiteAppels
	}
	if _, err := tx.Exec(`INSERT INTO appels_jour(q, jour, n) VALUES(?,?,?) ON CONFLICT(q) DO UPDATE SET jour=excluded.jour, n=excluded.n`,
		q[:], jour, n+1); err != nil {
		return err
	}
	return tx.Commit()
}

// DepenserAppel : vérifie un jeton d'appel (clé d'appel d'AUJOURD'HUI seulement, défi, signature)
// puis le marque dépensé (empreinte SHA-256, avec le jour, comme Depenser). Un jeton de partage
// est refusé ici, et un jeton d'appel l'est par Depenser (clés différentes).
func (j *Jetons) DepenserAppel(jeton []byte) error {
	if len(jeton) != jetonLen || binary.BigEndian.Uint16(jeton) != TypeJeton {
		return errJeton
	}
	dd := sha256.Sum256(Defi(j.emetteur))
	if !bytes.Equal(jeton[34:66], dd[:]) {
		return errJeton
	}
	auj := jourDe(j.now())
	c, ok, err := j.cle(auj, offreAppel, false)
	if err != nil {
		return err
	}
	if !ok || !bytes.Equal(c.kid[:], jeton[66:98]) {
		return errJeton
	}
	v, err := blindrsa.NewVerifier(blindrsa.SHA384PSSDeterministic, &c.sk.PublicKey)
	if err != nil {
		return err
	}
	if v.Verify(jeton[:98], jeton[98:]) != nil {
		return errJeton
	}
	h := sha256.Sum256(jeton)
	res, err := j.db.Exec(`INSERT OR IGNORE INTO depenses(h, jour) VALUES(?,?)`, h[:], auj)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n != 1 {
		return errJeton // déjà dépensé
	}
	j.cpt.appelsDepenses.Add(1)
	return nil
}

// JusquaMinuit : délai jusqu'au prochain minuit de Paris, où le plafond d'appels repart à zéro.
func (j *Jetons) JusquaMinuit() time.Duration { return paris.JusquaMinuit(j.now()) }
