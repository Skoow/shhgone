package boites

import (
	"encoding/hex"
	"encoding/json"
	"slices"
	"time"

	"github.com/skoow/shhdrop/server/internal/store"
)

const (
	// JoursTrames : une trame déposée le jour J est effacée au jour J + JoursTrames.
	JoursTrames = 7
	// JoursOuverture : un abonnement ne porte le jour de la boîte à aujourd'hui que s'il a plus de jours que cela.
	JoursOuverture = 7
	// JoursBoite : boîte effacée (lecteurs et point compris) ce nombre de jours après le jour gardé, donc 430 à
	// 437 jours après sa dernière ouverture (dépôt ou abonnement). Un compte inactif vit jusqu'à 14 mois
	// (compte.Effacer), 428 jours au plus : ses boîtes lui survivent (D42-148).
	JoursBoite = 430 + JoursOuverture
	// JoursVide : boîte jamais utilisée effacée ce nombre de jours après sa création.
	JoursVide = 30
	// PurgeLot : trames, ou boîtes, effacées au plus par transaction de Purger, qui retient les dépôts (≈ 30 ms).
	PurgeLot = 1000
	// JoursInacheve : morceaux d'un point resté inachevé effacés ce nombre de jours après le premier (entre 24 et 48 h).
	JoursInacheve = 2
	// purgePoints : points inachevés effacés au plus par transaction (≈ 60 Mo).
	purgePoints = 64
)

// crochetPurge : tests seulement (après chaque transaction d'un lot de trames) ; nil en
// production.
var crochetPurge func()

// lotEchues : PurgeLot trames échues au plus, dans l'ordre de l'index trames_jour (jour, boîte,
// rang) : pour chaque boîte, ses plus petits rangs (le jour croît avec le rang).
const lotEchues = `SELECT boite, rang FROM trames WHERE jour <= ?1 ORDER BY jour, boite, rang LIMIT ?2`

// echue : condition d'une boîte à effacer.
const echue = `(rang = 0 AND canal = 0 AND cree <= ?1 OR (rang > 0 OR canal = 1) AND dernier <= ?2)`

// lotBoites : celles du lot ?3 (tableau JSON d'hexadécimaux) encore échues.
const lotBoites = `(SELECT boite FROM boites WHERE boite IN (SELECT unhex(value) FROM json_each(?3)) AND ` + echue + `)`

// Purger : trames d'au moins JoursTrames jours effacées par lots, le plus grand rang ainsi effacé gardé par boîte
// (trou) dans la transaction du lot, et toute trame de rang inférieur avec lui (déposée avant, sous une horloge en
// avance corrigée depuis) ; puis boîtes échues effacées par lots (JoursBoite, JoursVide), et morceaux des points
// inachevés (JoursInacheve). Appelée au démarrage et à chaque changement de jour UTC (janitor.Boites).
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
	if err := s.purgerCanaux(j); err != nil {
		return err
	}
	ids, err := idsFichiers(s.lecture, `SELECT boite FROM boites WHERE `+echue, j-JoursVide, j-JoursBoite)
	if err != nil {
		return err
	}
	for lot := range slices.Chunk(ids, PurgeLot) {
		if err := s.effacerBoites(j, lot); err != nil {
			return err
		}
	}
	for n := int64(purgePoints); n == purgePoints; {
		var points int64
		err := s.tx(func(tx *store.Tx) error {
			const inacheves = `(SELECT boite FROM boites WHERE inacheve > 0 AND inacheve <= ?1 ORDER BY inacheve, rowid LIMIT ?2)`
			r, err := tx.Exec(`DELETE FROM morceaux_point WHERE boite IN `+inacheves+`
				AND (epoque, administre) <> (SELECT epoque, point_administre FROM boites b WHERE b.boite = morceaux_point.boite)`, j-JoursInacheve, purgePoints)
			if err != nil {
				return err
			}
			if points, err = r.RowsAffected(); err != nil {
				return err
			}
			if r, err = tx.Exec(`UPDATE boites SET inacheve=0 WHERE boite IN `+inacheves, j-JoursInacheve, purgePoints); err != nil {
				return err
			}
			n, err = r.RowsAffected()
			return err
		})
		if err != nil {
			return err
		}
		s.octets.Add(-points * TaillePoint)
	}
	return nil
}

// effacerBoites : boîtes du lot encore échues au moment d'écrire, effacées avec leurs lecteurs, trames et points
// (cascade). Le lot se choisit hors de l'écriture : le parcours de la table entière retiendrait les dépôts.
func (s *Service) effacerBoites(j int64, lot [][16]byte) error {
	hexa := make([]string, len(lot))
	for i, id := range lot {
		hexa[i] = hex.EncodeToString(id[:])
	}
	l, err := json.Marshal(hexa)
	if err != nil {
		return err
	}
	liste := string(l)
	var points, canaux int64
	err = s.tx(func(tx *store.Tx) error {
		if err := tx.QueryRow(`SELECT count(*) FROM morceaux_point WHERE boite IN `+lotBoites,
			j-JoursVide, j-JoursBoite, liste).Scan(&points); err != nil {
			return err
		}
		var err error
		if canaux, err = poidsCanaux(tx, `boite IN `+lotBoites, j-JoursVide, j-JoursBoite, liste); err != nil {
			return err
		}
		_, err = tx.Exec(`DELETE FROM boites WHERE boite IN `+lotBoites, j-JoursVide, j-JoursBoite, liste)
		return err
	})
	if err != nil {
		return err
	}
	s.octets.Add(-points*TaillePoint - canaux)
	return nil
}
