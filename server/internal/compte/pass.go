package compte

import (
	"database/sql"
	"errors"
)

// Pass payé rattaché au compte (D42-61, décision du propriétaire du 2 décembre 2026 ; avant :
// conception du paiement §6.4, pass et compte jamais reliés sur le serveur). L'appareil connecté
// présente chaque pass qu'il détient (POST /api/account/pass) ; le serveur garde l'empreinte Q du
// pass (celle de paiements.db) → h dans comptes_pass. Rien d'autre : ni montant, ni offre, ni
// date. Effet : un bannissement comme une suppression du compte par la personne révoque ces pass
// (plus de jetons, plus de droits), puis le lien part avec le compte (cascade) ; l'effacement
// après 13 mois sans connexion efface seulement le lien. Les jetons anonymes restent
// aveugles : le serveur sait quel compte a demandé des jetons à un pass, jamais quel partage
// les a dépensés.

// ErrPassInconnu : pass absent de paiements.db (jamais payé, purgé, ou paiement désactivé).
var ErrPassInconnu = errors.New("pass_inconnu")

// LierPass : le pass d'empreinte q est rattaché au compte de c (remplace un lien vers un autre
// compte : le dernier compte connecté qui le présente le garde). Pass inconnu du paiement (ou
// paiement désactivé) : ErrPassInconnu, rien n'est gardé.
func (s *Service) LierPass(c Courante, q [32]byte) error {
	if s.passConnu == nil {
		return ErrPassInconnu
	}
	ok, err := s.passConnu(q)
	if err != nil {
		return err
	}
	if !ok {
		return ErrPassInconnu
	}
	return s.lier(c, q)
}

// LierCommande : le pass d'empreinte q d'une commande que le serveur vient de créer pour la
// session c (POST /api/payment/order) est rattaché au compte dès la commande (D42-65,
// décision du propriétaire du 2 décembre : une offre s'achète avec un compte). Le pass n'est
// pas encore payé (absent de la table des pass) : pas de contrôle passConnu, l'appelant vient
// de créer la commande. Commande jamais payée : le lien reste sans effet (révoquer un pass
// inconnu ne change rien) et part avec le compte.
func (s *Service) LierCommande(c Courante, q [32]byte) error {
	return s.lier(c, q)
}

func (s *Service) lier(c Courante, q [32]byte) error {
	return s.tx(func(tx *sql.Tx) error {
		var x int
		if err := tx.QueryRow(`SELECT 1 FROM comptes WHERE h=?`, c.H[:]).Scan(&x); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return ErrSession
			}
			return err
		}
		_, err := tx.Exec(`INSERT INTO comptes_pass(q, h) VALUES(?,?) ON CONFLICT(q) DO UPDATE SET h=excluded.h`, q[:], c.H[:])
		return err
	})
}

// revoquerPassDe : chaque pass rattaché au compte h est révoqué (crochet du paiement) ; le lien
// part ensuite avec le compte. Sans crochet (SHH_PAIEMENT absent : aucun pass n'est utilisable
// tant que le paiement est désactivé) : rien n'est révoqué, le bannissement n'est pas bloqué ;
// limite écrite : rallumer le paiement rendrait ces pass utilisables.
func (s *Service) revoquerPassDe(h [16]byte) error {
	if s.revoquerPass == nil {
		return nil
	}
	rows, err := s.db.Query(`SELECT q FROM comptes_pass WHERE h=?`, h[:])
	if err != nil {
		return err
	}
	var qs [][32]byte
	for rows.Next() {
		var q []byte
		if err := rows.Scan(&q); err != nil || len(q) != 32 {
			rows.Close()
			if err == nil {
				err = errors.New("compte : empreinte de pass illisible")
			}
			return err
		}
		qs = append(qs, [32]byte(q))
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, q := range qs {
		if err := s.revoquerPass(q); err != nil {
			return err
		}
	}
	return nil
}
