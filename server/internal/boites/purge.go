package boites

import (
	"database/sql"
	"time"
)

const (
	// JoursTrames : une trame déposée le jour J est effacée au jour J + JoursTrames.
	JoursTrames = 30
	// JoursBoite : boîte effacée (lecteurs et point compris) ce nombre de jours après son dernier
	// dépôt, plus que la suppression des comptes inactifs (12 mois).
	JoursBoite = 395
	// JoursVide : boîte jamais utilisée effacée ce nombre de jours après sa création.
	JoursVide = 30
)

// Purger : trames d'au moins JoursTrames jours effacées, le plus grand rang ainsi effacé gardé
// par boîte (trou) ; boîtes échues effacées (JoursBoite, JoursVide). Appelée au démarrage et à
// chaque changement de jour UTC (janitor.Boites).
func (s *Service) Purger(maintenant time.Time) error {
	j := maintenant.Unix() / jourS
	return s.tx(func(tx *sql.Tx) error {
		if _, err := tx.Exec(`UPDATE boites SET trou = max(trou, x.m)
			FROM (SELECT boite, max(rang) AS m FROM trames WHERE jour <= ?1 GROUP BY boite) AS x
			WHERE boites.boite = x.boite`, j-JoursTrames); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM trames WHERE jour <= ?`, j-JoursTrames); err != nil {
			return err
		}
		_, err := tx.Exec(`DELETE FROM boites WHERE rang = 0 AND cree <= ? OR rang > 0 AND dernier <= ?`,
			j-JoursVide, j-JoursBoite)
		return err
	})
}
