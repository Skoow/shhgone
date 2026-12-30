package boites

import (
	"time"

	"github.com/skoow/shhdrop/server/internal/store"
)

const (
	// JoursTrames : une trame déposée le jour J est effacée au jour J + JoursTrames.
	JoursTrames = 7
	// JoursBoite : boîte effacée (lecteurs et point compris) ce nombre de jours après son dernier
	// dépôt ou abonnement. Un compte inactif vit jusqu'à 14 mois (compte.Effacer), 428 jours au
	// plus : ses boîtes lui survivent (D42-148).
	JoursBoite = 430
	// JoursVide : boîte jamais utilisée effacée ce nombre de jours après sa création.
	JoursVide = 30
	// PurgeLot : trames, ou boîtes, effacées au plus par transaction de Purger, qui retient les dépôts (≈ 30 ms).
	PurgeLot = 1000
)

// crochetPurge : tests seulement (après chaque transaction d'un lot de trames) ; nil en
// production.
var crochetPurge func()

// lotEchues : PurgeLot trames échues au plus, dans l'ordre de l'index trames_jour (jour, boîte,
// rang) : pour chaque boîte, ses plus petits rangs (le jour croît avec le rang).
const lotEchues = `SELECT boite, rang FROM trames WHERE jour <= ?1 ORDER BY jour, boite, rang LIMIT ?2`

// Purger : trames d'au moins JoursTrames jours effacées par lots, le plus grand rang ainsi effacé
// gardé par boîte (trou) dans la transaction du lot, et toute trame de rang inférieur avec lui (déposée
// avant, sous une horloge en avance corrigée depuis) ; puis boîtes échues effacées par lots
// (JoursBoite, JoursVide). Appelée au démarrage et à chaque changement de jour UTC
// (janitor.Boites).
func (s *Service) Purger(maintenant time.Time) error {
	defer s.vidage.Demander()
	j := maintenant.Unix() / jourS
	for n := int64(PurgeLot); n >= PurgeLot; {
		var octets int64
		err := s.tx(func(tx *store.Tx) error {
			if _, err := tx.Exec(`UPDATE boites SET trou = max(trou, x.m)
				FROM (SELECT boite, max(rang) AS m FROM (`+lotEchues+`) GROUP BY boite) AS x
				WHERE boites.boite = x.boite`, j-JoursTrames, PurgeLot); err != nil {
				return err
			}
			var err error
			n, octets, err = effacerTrames(tx, `boite IN (SELECT boite FROM (`+lotEchues+`))
				AND rang <= (SELECT trou FROM boites b WHERE b.boite = trames.boite)`, j-JoursTrames, PurgeLot)
			return err
		})
		if err != nil {
			return err
		}
		s.octets.Add(-octets)
		if crochetPurge != nil {
			crochetPurge()
		}
	}
	for n := PurgeLot; n == PurgeLot; {
		var points int64
		n = 0
		err := s.tx(func(tx *store.Tx) error {
			// Les morceaux partent avec leur boîte (ON DELETE CASCADE) : comptés avant et après.
			const morceaux = `SELECT count(*) FROM morceaux_point`
			var avant, apres int64
			if err := tx.QueryRow(morceaux).Scan(&avant); err != nil {
				return err
			}
			rows, err := tx.Query(`DELETE FROM boites WHERE boite IN (SELECT boite FROM boites
				WHERE rang = 0 AND cree <= ?1 OR rang > 0 AND dernier <= ?2 LIMIT ?3) RETURNING point IS NOT NULL`,
				j-JoursVide, j-JoursBoite, PurgeLot)
			if err != nil {
				return err
			}
			defer rows.Close()
			for rows.Next() {
				var p int64
				if err := rows.Scan(&p); err != nil {
					return err
				}
				n++
				points += p
			}
			if err := rows.Err(); err != nil {
				return err
			}
			rows.Close()
			err = tx.QueryRow(morceaux).Scan(&apres)
			points += avant - apres
			return err
		})
		if err != nil {
			return err
		}
		s.octets.Add(-points * TaillePoint)
	}
	return nil
}
