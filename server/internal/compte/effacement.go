package compte

import (
	"database/sql"
	"errors"
	"time"
)

// Suppression et effacements (conception §8.5, §12.4, §21.12, §16 durées) : on supprime ce
// dont la personne est l'auteur ou l'admin.

// Supprimer (session récente, sans attente : conception du compte par passkey §8) : ferme
// d'abord les salons créés par le compte (crochet du salon ; un échec arrête tout, le
// compte reste et la personne peut réessayer ; une seconde passe suit l'effacement), puis efface
// dans une transaction la ligne du compte (empreinte du pseudo, v_r, Env_r, deux coffres), ses
// passkeys (clés publiques, enveloppes) et ses sessions (cascade) ; WAL vidé ensuite. Les partages créés sont détruits
// par l'appareil avant cet appel (§21.12) : le serveur ne sait pas lesquels viennent du compte.
// Rend le nombre de salons fermés.
func (s *Service) Supprimer(c Courante) (int, error) {
	if !c.Recente {
		return 0, ErrRecent
	}
	var x int
	if err := s.db.QueryRow(`SELECT 1 FROM comptes WHERE h=?`, c.H[:]).Scan(&x); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return 0, ErrSession
		}
		return 0, err
	}
	n := 0
	if s.fermerSalons != nil {
		var err error
		if n, err = s.fermerSalons(c.H); err != nil {
			return 0, err
		}
	}
	// Pass payés rattachés au compte (D42-61, décision du propriétaire) : révoqués, l'offre est
	// perdue comme au bannissement ; un échec arrête tout (la personne peut réessayer). Le lien
	// part ensuite avec le compte (cascade) ; paiements.db ne garde que l'empreinte révoquée.
	if _, err := s.revoquerPassDe(c.H); err != nil {
		return 0, err
	}
	var fermees [][32]byte
	err := s.tx(func(tx *sql.Tx) error {
		var err error
		if fermees, err = fermerSessionsTx(tx, c.H, nil); err != nil {
			return err
		}
		_, err = tx.Exec(`DELETE FROM comptes WHERE h=?`, c.H[:])
		return err
	})
	if err != nil {
		return 0, err
	}
	// Seconde passe, le compte effacé : une création commencée avant (palier lu, compte encore
	// là) et finie après la première passe est fermée ici ; une création qui lit le palier
	// maintenant est refusée (salon.Manager.Creer : palier et insertion sous le même verrou que
	// cette passe). Un échec ici ne rend pas le compte : ces salons échoient (7 jours au plus).
	if s.fermerSalons != nil {
		if k, err := s.fermerSalons(c.H); err == nil {
			n += k
		}
	}
	for _, tv := range fermees {
		s.act.oublier(tv)
	}
	s.oublierDefisDe(c.H)
	s.vider()
	s.cpt.suppressions.Add(1)
	return n, nil
}

// moisInactif : un compte est effacé au début du 14e mois qui suit le mois de son dernier
// usage (vu_mois, au mois) : jamais avant 13 mois pleins sans connexion, au plus 14.
const moisInactif = 14

// Effacer : passe quotidienne (janitor) : comptes sans usage depuis 13 mois (et leurs
// passkeys et sessions, par cascade), sessions échues, demandes de contact déposées depuis
// DemandesJours jours ; WAL vidé ensuite. Les bannissements
// n'échoient plus (définitifs, D42-60). Rend
// le nombre de comptes effacés (aucun identifiant n'en sort).
func (s *Service) Effacer(now time.Time) (int, error) {
	seuil := time.Unix(moisDe(now), 0).UTC().AddDate(0, -moisInactif, 0).Unix()
	var n int64
	err := s.tx(func(tx *sql.Tx) error {
		r, err := tx.Exec(`DELETE FROM comptes WHERE vu_mois<=?`, seuil)
		if err != nil {
			return err
		}
		n, _ = r.RowsAffected()
		if _, err = tx.Exec(`DELETE FROM sessions WHERE expire_jour<=?`, now.Unix()); err != nil {
			return err
		}
		_, err = tx.Exec(`DELETE FROM demandes WHERE jour<=?`, jourDe(now)-DemandesJours*jourS)
		return err
	})
	if err != nil {
		return 0, err
	}
	s.vider()
	s.cpt.effaces.Store(n)
	return int(n), nil
}
