package compte

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"errors"
	"fmt"
	"math/big"
	"time"
)

// Téléphone du compte (décision du propriétaire du 30 décembre 2026, remplace D42-119 ; conception du
// compte par passkey §3.7). Un seul : celui de la dernière session d'app, reconnu à sa clé ECDSA P-256, que le
// système ne laisse pas lire et qui signe le défi de l'inscription, de la connexion ou de la clé de
// récupération. Il se reconnecte de lui-même ; un autre, ou le même déconnecté depuis le site, doit
// taper un code affiché par une session ouverte et récente du compte. Un navigateur n'a pas de clé.

const (
	dureeCode  = 10 * time.Minute
	essaisCode = 5
)

// Appareil : clé publique (non compressée) et signature r‖s du défi.
type Appareil struct {
	Cle [65]byte
	Sig [64]byte
}

var domaineAppareil = []byte("shhdrop/v3/compte/appareil\x00")

// DefiRecup : défi signé pour la clé de récupération, l'empreinte de la preuve ALTCHA (usage unique).
func DefiRecup(altcha string) [32]byte { return sha256.Sum256([]byte(altcha)) }

// verifier : signature du défi par la clé ; rend l'empreinte de la clé, ou ErrRequete.
func (a Appareil) verifier(defi [32]byte) ([32]byte, error) {
	pub, err := ecdsa.ParseUncompressedPublicKey(elliptic.P256(), a.Cle[:])
	if err != nil {
		return [32]byte{}, ErrRequete
	}
	d := sha256.Sum256(append(append([]byte{}, domaineAppareil...), defi[:]...))
	r, s := new(big.Int).SetBytes(a.Sig[:32]), new(big.Int).SetBytes(a.Sig[32:])
	if !ecdsa.Verify(pub, d[:], r, s) {
		return [32]byte{}, ErrRequete
	}
	return sha256.Sum256(a.Cle[:]), nil
}

// ErrCodeDemande : preuve juste, mais ce téléphone doit donner un code (OuvrirParCode) ; Jeton : cette
// connexion, jusqu'à Fin (secondes Unix).
type ErrCodeDemande struct {
	Jeton [32]byte
	Fin   int64
}

func (e ErrCodeDemande) Error() string { return "code_demande" }

// ErrCode : code faux, expiré, déjà servi ou jamais donné, sans dire lequel.
var ErrCode = errors.New("code")

// connuTx : le téléphone e se reconnecte sans code : celui de la dernière session d'app, pas déconnecté depuis le
// site, ou le tout premier du compte.
func connuTx(tx *sql.Tx, h [16]byte, e [32]byte) (bool, error) {
	var connu bool
	err := tx.QueryRow(`SELECT e=? AND coupe=0 FROM appareils WHERE h=?`, e[:], h[:]).Scan(&connu)
	if errors.Is(err, sql.ErrNoRows) {
		return true, nil
	}
	return connu, err
}

// entrerTx : e devient le téléphone du compte, avec la session de l'app qui vient de s'ouvrir.
func entrerTx(tx *sql.Tx, h [16]byte, e [32]byte, now time.Time) error {
	if _, err := tx.Exec(`INSERT INTO appareils(h, e, coupe, ajoute_mois) VALUES(?,?,0,?)
		ON CONFLICT(h) DO UPDATE SET e=excluded.e, coupe=0, ajoute_mois=excluded.ajoute_mois, att_mois=0
		WHERE e<>excluded.e OR coupe=1`, h[:], e[:], moisDe(now)); err != nil {
		return err
	}
	_, err := tx.Exec(`UPDATE appareils SET (t_v, cred)=(SELECT t_v, cred FROM sessions WHERE h=?1 AND site=0) WHERE h=?1`, h[:])
	return err
}

// codeTelephone : le code en cours d'un compte, en mémoire seulement : son empreinte, la session qui l'a donné, sa
// fin, les essais faux.
type codeTelephone struct {
	e, tv  [32]byte
	fin    time.Time
	essais int
}

// CodeTelephone : code à 8 chiffres pour connecter un téléphone, donné par une session récente du compte
// (geste grave : GesteCode, dont l'accord sert jusqu'à l'entrée du téléphone) ; il remplace le précédent. Fin : secondes Unix.
func (s *Service) CodeTelephone(c Courante) (code string, fin int64, err error) {
	if !c.Recente {
		return "", 0, ErrRecent
	}
	now := s.now()
	if err := s.txDe(c, func(tx *sql.Tx) error { return s.permisTx(tx, c, GesteCode, nil) }); err != nil {
		return "", 0, err
	}
	if !s.lim.AllowCode(c.H) {
		return "", 0, ErrLimit{jourSuivant(now)}
	}
	n, err := rand.Int(rand.Reader, big.NewInt(1e8))
	if err != nil {
		return "", 0, err
	}
	code = fmt.Sprintf("%08d", n)
	s.mu.Lock()
	defer s.mu.Unlock()
	for h, x := range s.codes {
		if !now.Before(x.fin) {
			delete(s.codes, h)
		}
	}
	s.codes[c.H] = codeTelephone{e: sha256.Sum256([]byte(code)), tv: c.tv, fin: now.Add(dureeCode)}
	return code, now.Add(dureeCode).Unix(), nil
}

// codeJusteLocked : code est celui du compte h ; juste, il ne sert plus ; faux, un essai de moins. Rend la session qui
// l'a donné.
func (s *Service) codeJusteLocked(h [16]byte, code string, now time.Time) (tv [32]byte, juste bool) {
	e := sha256.Sum256([]byte(code))
	x, ok := s.codes[h]
	if ok && !now.Before(x.fin) {
		x = codeTelephone{}
		delete(s.codes, h)
		ok = false
	}
	juste = subtle.ConstantTimeCompare(e[:], x.e[:]) == 1
	x.essais++
	switch {
	case !ok:
	case juste || x.essais == essaisCode:
		delete(s.codes, h)
	default:
		s.codes[h] = x
	}
	return x.tv, juste
}

// OuvrirParCode : signin/code : finit la connexion jeton, dont la preuve et le téléphone sont déjà vérifiés.
// Mauvais code : ErrCode, la connexion attend encore ; connexion inconnue ou échue : ErrEtape.
func (s *Service) OuvrirParCode(jeton [32]byte, code string) (Ouverture, error) {
	now := s.now()
	s.mu.Lock()
	e := s.et.trouverLocked(jeton, etapeCode, now)
	if e == nil {
		s.mu.Unlock()
		return Ouverture{}, ErrEtape
	}
	tv, juste := s.codeJusteLocked(e.h, code, now)
	s.mu.Unlock()
	if !juste {
		return Ouverture{}, ErrCode
	}
	en := e.entree
	en.parCode = tv[:]
	ov, err := s.ouvrir(e.h, en, now)
	if err == nil {
		s.mu.Lock()
		s.et.retirerLocked(jeton)
		s.mu.Unlock()
	}
	return ov, err
}

// FermerTelephone (site, session récente, geste grave) : déconnecte le téléphone, qui efface tout et ne
// revient qu'avec un code. passkey : retire aussi la passkey qui l'avait ouvert ; la seule du compte, ou celle
// d'ici, seulement si la clé de récupération vient d'être prouvée (ErrDerniere).
func (s *Service) FermerTelephone(c Courante, passkey bool) error {
	if !c.Site {
		return ErrSorte
	}
	if !c.Recente {
		return ErrRecent
	}
	ici, cle := s.credDe(c), s.cleProuvee(c)
	return s.couper(c.H, func(tx *sql.Tx) error {
		if err := SessionOuverte(tx, c); err != nil {
			return err
		}
		attend, err := s.attend(tx, c, s.now())
		if err != nil {
			return err
		}
		if attend {
			return ErrAttente
		}
		if passkey {
			cred, err := passkeyTelephoneTx(tx, c.H, ici, cle)
			if err != nil {
				return err
			}
			_, err = tx.Exec(`DELETE FROM passkeys WHERE cred_id=?`, cred)
			return err
		}
		return nil
	})
}

// couper : avant, puis le téléphone du compte h est déconnecté, dans la même transaction ; sa demande de déconnexion en
// cours est close.
func (s *Service) couper(h [16]byte, avant func(*sql.Tx) error) error {
	var fermee [32]byte
	err := s.tx(func(tx *sql.Tx) error {
		err := avant(tx)
		if err != nil {
			return err
		}
		if fermee, err = ordonnerTx(tx, h, false); err != nil {
			return err
		}
		if _, err = tx.Exec(`DELETE FROM attentes WHERE h=? AND geste IN (?,?)`, h[:], GesteTelephone, GestePasskeyTelephone); err != nil {
			return err
		}
		_, err = tx.Exec(`UPDATE appareils SET coupe=1 WHERE h=?`, h[:])
		return err
	})
	if err == nil {
		s.act.oublier(fermee)
		s.vider()
	}
	return err
}

// passkeyTelephoneTx : la passkey du téléphone du compte h, ou celle que vise la demande en cours ; ErrEtape : aucune
// (clé de récupération). Déjà retirée depuis la demande : nil.
// Pas la seule du compte, ni ici (celle du site), sauf cle : la clé de récupération, prouvée, l'ouvre toujours ; sinon ErrDerniere.
func passkeyTelephoneTx(tx *sql.Tx, h [16]byte, ici []byte, cle bool) ([]byte, error) {
	var cred []byte
	var n int
	var demandee bool
	err := tx.QueryRow(`SELECT iif(t.h IS NULL, a.cred, t.cred), t.h IS NOT NULL, (SELECT count(*) FROM passkeys WHERE h=?1)
		FROM appareils a LEFT JOIN attentes t ON t.h=a.h AND t.geste=?2 WHERE a.h=?1`, h[:], GestePasskeyTelephone).Scan(&cred, &demandee, &n)
	switch {
	case err == nil && cred == nil && demandee:
		return nil, nil
	case errors.Is(err, sql.ErrNoRows) || err == nil && cred == nil:
		return nil, ErrEtape
	case err == nil && !cle && (n == 1 || bytes.Equal(cred, ici)):
		return nil, ErrDerniere
	}
	return cred, err
}

// FermerSite (app, session récente) : ferme la session du site.
func (s *Service) FermerSite(c Courante) error {
	if c.Site {
		return ErrSorte
	}
	if !c.Recente {
		return ErrRecent
	}
	var fermee [32]byte
	err := s.txDe(c, func(tx *sql.Tx) (err error) {
		fermee, err = fermerSessionTx(tx, c.H, true)
		return err
	})
	if err == nil {
		s.act.oublier(fermee)
	}
	return err
}

// telephoneExport : le téléphone du compte dans l'export ; nil : aucun.
func (s *Service) telephoneExport(h [16]byte) (*TelephoneExport, error) {
	var t TelephoneExport
	var m, att int64
	err := s.lecture.QueryRow(`SELECT ajoute_mois, att_mois, coupe FROM appareils WHERE h=?`, h[:]).Scan(&m, &att, &t.Coupe)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	t.Ajoute = time.Unix(m, 0).UTC().Format("2006-01")
	if att != 0 {
		t.Atteste = time.Unix(att, 0).UTC().Format("2006-01")
	}
	return &t, nil
}
