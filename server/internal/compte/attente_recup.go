package compte

import (
	"database/sql"
	"errors"
	"time"
)

// Attente après une récupération (décision du propriétaire du 20 décembre ; conception du compte
// par passkey §3.4) : une clé de récupération volée ne doit pas tout verrouiller avant que la
// personne revienne. Pendant AttenteRecupJours jours après une ouverture par la clé (au jour près
// : 48 à 72 h), retirer une passkey, créer une nouvelle clé de récupération et supprimer le
// compte ne sont permis qu'à une session dont la dernière passkey qui a signé existait avant la
// récupération (passkeys.apres_recup = 0). Une session ouverte par la clé, ou par une passkey
// ajoutée pendant l'attente, reçoit ErrAttenteRecup. Ajouter une passkey reste permis (une vraie
// personne qui a tout perdu en a besoin) ; elle est marquée apres_recup.
const AttenteRecupJours = 3

// ErrAttenteRecup : action refusée jusqu'à Fin (secondes Unix, minuit UTC).
type ErrAttenteRecup struct{ Fin int64 }

func (e ErrAttenteRecup) Error() string { return "attente_recup" }

// commencerAttenteTx : ouverture par la clé de récupération du compte h. Une attente échue :
// toutes les passkeys du compte deviennent anciennes ; une attente en cours : celles ajoutées
// depuis restent nouvelles (une seconde ouverture par la clé ne les blanchit pas). L'attente
// finit au plus tôt AttenteRecupJours jours après le jour de cette ouverture.
func commencerAttenteTx(tx *sql.Tx, h [16]byte, now time.Time) error {
	if _, err := tx.Exec(`UPDATE passkeys SET apres_recup=0 WHERE h=? AND apres_recup=1
		AND (SELECT recup_fin FROM comptes WHERE h=?) <= ?`, h[:], h[:], now.Unix()); err != nil {
		return err
	}
	_, err := tx.Exec(`UPDATE comptes SET recup_fin=max(recup_fin, ?) WHERE h=?`, jourDe(now)+AttenteRecupJours*jourS, h[:])
	return err
}

// marquerSiAttenteTx : passkey cred ajoutée au compte h pendant une attente : marquée.
func marquerSiAttenteTx(tx *sql.Tx, h [16]byte, cred []byte, now time.Time) error {
	_, err := tx.Exec(`UPDATE passkeys SET apres_recup=1 WHERE cred_id=? AND h=?
		AND (SELECT recup_fin FROM comptes WHERE h=?) > ?`, cred, h[:], h[:], now.Unix())
	return err
}

// horsAttente : nil si la session c peut faire une action sensible (voir plus haut), sinon
// ErrAttenteRecup (ou l'erreur de lecture).
func (s *Service) horsAttente(c Courante) error {
	fin, err := s.recupFin(c.H)
	if err != nil || fin == 0 {
		return err
	}
	if cred := s.credDe(c); cred != nil {
		var apres int
		switch err := s.db.QueryRow(`SELECT apres_recup FROM passkeys WHERE cred_id=? AND h=?`, cred, c.H[:]).Scan(&apres); {
		case err == nil && apres == 0:
			return nil
		case err != nil && !errors.Is(err, sql.ErrNoRows):
			return err
		}
	}
	return ErrAttenteRecup{fin}
}

// recupFin : fin de l'attente en cours du compte h, 0 sans attente.
func (s *Service) recupFin(h [16]byte) (int64, error) {
	var fin int64
	err := s.db.QueryRow(`SELECT recup_fin FROM comptes WHERE h=?`, h[:]).Scan(&fin)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, ErrSession
	}
	if err != nil || s.now().Unix() >= fin {
		return 0, err
	}
	return fin, nil
}
