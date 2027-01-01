package compte

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"errors"
	"sync"
	"time"
)

// Sessions (conception §8.5) : jeton de 32 octets (crypto/rand) rendu une fois, envoyé dans
// X-Shh-Session ; la base n'en garde que SHA-256 (t_v), le mois d'ajout et le jour d'échéance.
// Aucune heure, aucune adresse IP, aucun nom d'appareil. Deux au plus par compte, une de
// l'app et une du site (décision du propriétaire, 30 décembre 2026) : la connexion ferme la précédente de sa
// sorte, et l'index unique sessions_h refuse qu'il y en ait une troisième.
//
//   - simple : 2 h sans usage (suivi en mémoire), et au plus jusqu'à la fin du jour UTC suivant
//     (expire_jour fixé à la création) ;
//   - app : 13 mois sans l'ouvrir (expire_jour reculé au plus une fois par jour), sans autre plafond (décision du propriétaire,
//     1er janvier 2027, D42-299) ; son compte inactif est effacé peu après (moisInactif) ;
//   - site, « rester connecté » : 30 jours sans usage, 90 jours au plus. Écart assumé : la base ne garde que le mois d'ajout (cree_mois, §8.2) ;
//     le plafond est compté depuis ce mois (cree_mois + 90 jours), donc entre 59 et 90 jours
//     après la création, jamais plus. Un plafond exact demanderait le jour d'ajout (signalé).
//   - récente : moins de 5 min après la connexion ou un reauth juste (mémoire).
//
// Un redémarrage remet l'inactivité à zéro (depuis le démarrage) sans prolonger aucun plafond.
const (
	inactiviteSimple = 2 * time.Hour
	dureeRecente     = 5 * time.Minute
	// Coffre privé lu depuis le site : un geste de passkey de moins de 2 min.
	dureeGeste     = 2 * time.Minute
	joursApp       = 396
	joursSansUsage = 30
	joursPlafond   = 90
)

// activite : dernier usage et fin de la « session récente », en mémoire ; cred : la passkey qui
// a signé la dernière assertion de cette session (inscription, connexion, reauth), seule à qui
// une enveloppe PRF peut être ajoutée (passkeys/envelope) ; nil : session ouverte par la clé de
// récupération, ou lien à relire en base (sessions.cred) ; geste : fin de validité du
// dernier geste de passkey (reauth).
type activite struct {
	vu, recente, geste time.Time
	// passkey, cle : fin de validité de la dernière preuve de chaque sorte (deuxPreuves).
	passkey, cle time.Time
	cred         []byte
	// fermee : pourquoi cette session du site n'existe plus (ErrRefus, ErrSupprime), jusqu'au balayage.
	fermee error
}

// activites : t_v → activité (allowedMaps de stats_test.go), son propre verrou (appelé sous
// s.mu par InscriptionFin).
type activites struct {
	mu     sync.Mutex
	m      map[[32]byte]activite
	debut  time.Time // démarrage : dernier usage supposé d'une session absente de la table
	balaye time.Time
}

// lire : activité de tv (absente : aucun usage depuis le démarrage) ; balayage au plus une
// fois par minute des entrées qui ne servent plus (inactives depuis 2 h, plus récentes).
func (a *activites) lire(tv [32]byte, now time.Time) activite {
	return a.modifier(tv, now, nil)
}

// modifier : f appliquée à l'activité de tv sous le verrou, puis gardée (nil : lecture seule) ;
// rend l'activité.
func (a *activites) modifier(tv [32]byte, now time.Time, f func(*activite)) activite {
	a.mu.Lock()
	defer a.mu.Unlock()
	if now.Sub(a.balaye) >= time.Minute {
		a.balaye = now
		for k, v := range a.m {
			if now.Sub(v.vu) >= inactiviteSimple && !now.Before(v.recente) {
				delete(a.m, k)
			}
		}
	}
	v, ok := a.m[tv]
	if !ok {
		v.vu = a.debut
	}
	if f != nil {
		f(&v)
		a.m[tv] = v
	}
	return v
}

// credDe : passkey liée à la session tv en mémoire ; nil après un redémarrage ou un balayage
// (sessions.cred la garde en base).
func (a *activites) credDe(tv [32]byte) []byte {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.m[tv].cred
}

// fermer : la session tv n'existe plus, et dit pourquoi à qui la présente encore.
func (a *activites) fermer(tv [32]byte, now time.Time, raison error) {
	a.modifier(tv, now, func(x *activite) { *x = activite{vu: now, fermee: raison} })
}

func (a *activites) oublier(tv [32]byte) {
	a.mu.Lock()
	delete(a.m, tv)
	a.mu.Unlock()
}

// Courante : la session de la requête.
type Courante struct {
	H       [16]byte
	Site    bool // session du site, sinon de l'app
	Recente bool
	Geste   bool // geste de passkey (reauth) de moins de 2 min
	partie  bool // téléphone d'un compte supprimé (Partie)
	tv      [32]byte
}

func plafond(creeMois int64) int64 { return creeMois + joursPlafond*jourS }

func echeance(o OptionsSession, creeMois int64, now time.Time) int64 {
	switch {
	case !o.Persistante:
		return jourDe(now) + 2*jourS
	case !o.Site:
		return jourDe(now) + joursApp*jourS
	}
	return min(jourDe(now)+joursSansUsage*jourS, plafond(creeMois))
}

// creerSessionTx : nouvelle session de h (récente) ; la précédente de la même sorte est fermée.
func (s *Service) creerSessionTx(tx *sql.Tx, h [16]byte, o OptionsSession, now time.Time) ([32]byte, error) {
	var jeton [32]byte
	// Son activité reste en mémoire jusqu'à son ménage : si la transaction échoue, elle vit encore.
	if _, err := fermerSessionTx(tx, h, o.Site); err != nil {
		return jeton, err
	}
	rand.Read(jeton[:])
	tv := sha256.Sum256(jeton[:])
	m := moisDe(now)
	if _, err := tx.Exec(`INSERT INTO sessions(t_v, h, cree_mois, expire_jour, persistante, site) VALUES(?,?,?,?,?,?)`,
		tv[:], h[:], m, echeance(o, m, now), boolInt(o.Persistante), boolInt(o.Site)); err != nil {
		return jeton, err
	}
	s.act.modifier(tv, now, func(a *activite) { a.vu, a.recente = now, now.Add(dureeRecente) })
	return jeton, nil
}

// Session : la session du jeton, ou ErrSession (inconnue, échue : la ligne est alors effacée), ou ErrEffacer (téléphone
// déconnecté) ou ErrSupprime (téléphone d'un compte supprimé), qui n'obtiennent rien d'autre.
// Chaque usage compte : inactivité remise à zéro, échéance d'une session persistante reculée
// (au plus une fois par jour), vu_mois du compte (au plus une fois par mois).
func (s *Service) Session(jeton [32]byte) (Courante, error) {
	now := s.now()
	tv := sha256.Sum256(jeton[:])
	var c Courante
	var creeMois, expire, vuMois int64
	var pers int
	err := s.lecture.QueryRow(`SELECT s.h, s.cree_mois, s.expire_jour, s.persistante, s.site, c.vu_mois
		FROM sessions s JOIN comptes c ON c.h = s.h WHERE s.t_v=?`, tv[:]).Scan(
		(*octets16)(&c.H), &creeMois, &expire, &pers, &c.Site, &vuMois)
	if errors.Is(err, sql.ErrNoRows) {
		var supprime bool
		err := s.lecture.QueryRow(`SELECT supprime FROM a_effacer WHERE t_v=?`, tv[:]).Scan(&supprime)
		if err == nil && supprime {
			return Courante{}, ErrSupprime
		}
		if err == nil {
			return Courante{}, ErrEffacer
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return Courante{}, err
		}
		if raison := s.act.lire(tv, now).fermee; raison != nil {
			return Courante{}, raison
		}
		return Courante{}, ErrSession
	}
	if err != nil {
		return Courante{}, err
	}
	a := s.act.lire(tv, now)
	if now.Unix() >= expire || (pers == 0 && now.Sub(a.vu) >= inactiviteSimple) {
		s.act.oublier(tv)
		if _, err := s.db.Exec(`DELETE FROM sessions WHERE t_v=?`, tv[:]); err != nil {
			return Courante{}, err
		}
		return Courante{}, ErrSession
	}
	a = s.act.modifier(tv, now, func(a *activite) { a.vu = now })
	if n := echeance(OptionsSession{Persistante: pers == 1, Site: c.Site}, creeMois, now); pers == 1 && n > expire {
		if _, err := s.db.Exec(`UPDATE sessions SET expire_jour=? WHERE t_v=?`, n, tv[:]); err != nil {
			return Courante{}, err
		}
	}
	if m := moisDe(now); vuMois != m {
		if _, err := s.db.Exec(`UPDATE comptes SET vu_mois=? WHERE h=?`, m, c.H[:]); err != nil {
			return Courante{}, err
		}
	}
	c.Recente, c.Geste, c.tv = now.Before(a.recente), now.Before(a.geste), tv
	return c, nil
}

// rendreRecente : la session courante est « récente » pendant 5 min (reauth juste) ; cred
// (non nil) : la passkey qui vient de signer lui est liée.
func (s *Service) rendreRecente(c Courante, cred []byte) {
	now := s.now()
	s.act.modifier(c.tv, now, func(a *activite) {
		a.recente, a.geste = now.Add(dureeRecente), now.Add(dureeGeste)
		if cred != nil {
			a.cred, a.passkey = bytes.Clone(cred), now.Add(dureePreuve)
		}
	})
	if cred != nil {
		s.garderCred(c.tv, cred)
	}
}

// prouverCle : la session courante vient de prouver la clé de récupération.
func (s *Service) prouverCle(c Courante) {
	now := s.now()
	s.act.modifier(c.tv, now, func(a *activite) {
		a.recente, a.cle = now.Add(dureeRecente), now.Add(dureePreuve)
	})
}

// cleProuvee : la session c a prouvé la clé de récupération depuis moins de 15 min.
func (s *Service) cleProuvee(c Courante) bool {
	now := s.now()
	return now.Before(s.act.lire(c.tv, now).cle)
}

// garderCred : passkey liée à la session, écrite aussi en base (sessions.cred, appareils.cred) : le lien survit
// à un redémarrage. Au mieux : un échec d'écriture laisse l'ancienne valeur.
func (s *Service) garderCred(tv [32]byte, cred []byte) {
	_ = s.tx(func(tx *sql.Tx) error { return garderCredTx(tx, tv, cred) })
}

func garderCredTx(tx *sql.Tx, tv [32]byte, cred []byte) error {
	if _, err := tx.Exec(`UPDATE sessions SET cred=? WHERE t_v=?`, cred, tv[:]); err != nil {
		return err
	}
	_, err := tx.Exec(`UPDATE appareils SET cred=?1 WHERE h=(SELECT h FROM sessions WHERE t_v=?2) AND t_v=?2`, cred, tv[:])
	return err
}

// lierPasskeyMemoire : la session du jeton tok, qui vient d'être créée, est récente et liée à la passkey cred.
func (s *Service) lierPasskeyMemoire(tok [32]byte, cred []byte) {
	now := s.now()
	s.act.modifier(sha256.Sum256(tok[:]), now, func(a *activite) { a.cred, a.passkey = bytes.Clone(cred), now.Add(dureePreuve) })
}

// credDe : la passkey liée à la session c (nil : aucune).
func (s *Service) credDe(c Courante) []byte {
	if cred := s.act.lire(c.tv, s.now()).cred; cred != nil {
		return cred
	}
	var cred []byte
	if s.lecture.QueryRow(`SELECT cred FROM sessions WHERE t_v=?`, c.tv[:]).Scan(&cred) != nil {
		return nil
	}
	return cred
}

// Deconnexion : la session courante est oubliée. L'app a tout effacé avant : plus d'ordre à lui donner.
func (s *Service) Deconnexion(c Courante) error {
	s.act.oublier(c.tv)
	return s.tx(func(tx *sql.Tx) error {
		if _, err := tx.Exec(`DELETE FROM sessions WHERE t_v=?`, c.tv[:]); err != nil {
			return err
		}
		_, err := tx.Exec(`UPDATE appareils SET t_v=NULL WHERE h=? AND t_v=?`, c.H[:], c.tv[:])
		return err
	})
}
