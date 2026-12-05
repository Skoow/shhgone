package compte

import (
	"database/sql"
	"errors"
)

// Pass payé rattaché au compte (D42-61, décision du propriétaire du 2 décembre 2026 ; avant :
// conception du paiement §6.4, pass et compte jamais reliés sur le serveur). Le serveur garde
// l'empreinte Q du pass (celle de paiements.db) → h dans comptes_pass. Rien d'autre : ni montant,
// ni offre, ni date. Effet : un bannissement comme une suppression du compte par la personne
// révoque ces pass (plus de jetons, plus de droits), puis le lien part avec le compte (cascade) ;
// l'effacement après 13 mois sans connexion efface seulement le lien. Les jetons anonymes restent
// aveugles : le serveur sait quel compte a demandé des jetons à un pass, jamais quel partage
// les a dépensés.
//
// Décision du propriétaire du 6 décembre (campagne d'essais, n° 14 ; OFFRES-11) : le pass est
// rattaché d'office au compte qui a passé la commande (LierCommande ; un compte est exigé avant
// de payer) et ne peut JAMAIS passer à un autre compte. Un accès offert (sans commande) est
// rattaché au premier compte qui le présente (POST /api/account/pass), puis de même pour
// toujours. Avant : « le dernier compte connecté qui le présente le garde », ce qui laissait
// contourner un bannissement (ranger le pass dans un autre compte) ou prendre le pass d'un autre.

// ErrPassInconnu : pass absent de paiements.db (jamais payé, purgé, ou paiement désactivé).
var ErrPassInconnu = errors.New("pass_inconnu")

// ErrPassAutreCompte : le pass est déjà rattaché à un autre compte (n° 14 du 6 décembre) ; rien
// ne change (409 pass_autre_compte).
var ErrPassAutreCompte = errors.New("pass_autre_compte")

// LierPass : le pass d'empreinte q est rattaché au compte de c, s'il ne l'est à aucun autre
// (ErrPassAutreCompte sinon ; déjà rattaché à c : rien, sans erreur). Pass inconnu du paiement
// (ou paiement désactivé) : ErrPassInconnu, rien n'est gardé.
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
// de créer la commande (un pass neuf, tiré par l'appareil : aucun autre compte ne peut le tenir).
// Commande jamais payée : le lien reste sans effet (révoquer un pass inconnu ne change rien) et
// part avec le compte.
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
		// Premier compte gagnant, pour toujours (n° 14) : un lien vers un autre compte n'est
		// jamais remplacé.
		var h []byte
		switch err := tx.QueryRow(`SELECT h FROM comptes_pass WHERE q=?`, q[:]).Scan(&h); {
		case errors.Is(err, sql.ErrNoRows):
		case err != nil:
			return err
		case string(h) == string(c.H[:]):
			return nil
		default:
			return ErrPassAutreCompte
		}
		_, err := tx.Exec(`INSERT INTO comptes_pass(q, h) VALUES(?,?)`, q[:], c.H[:])
		return err
	})
}

// PassRattache : le pass d'empreinte q est rattaché à un compte (POST /api/payment/revoke ne le
// révoque alors pas : seuls le bannissement et la suppression de ce compte le font).
func (s *Service) PassRattache(q [32]byte) (bool, error) {
	var x int
	err := s.db.QueryRow(`SELECT 1 FROM comptes_pass WHERE q=?`, q[:]).Scan(&x)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return err == nil, err
}

// revoquerPassDe : chaque pass rattaché au compte h est révoqué (crochet du paiement) ; le lien
// part ensuite avec le compte. Rend le nombre de pass encore actifs qui viennent d'être révoqués
// (n° 14 du 6 décembre : le bannissement l'affiche). Sans crochet (SHH_PAIEMENT absent : aucun
// pass n'est utilisable tant que le paiement est désactivé) : rien n'est révoqué, le
// bannissement n'est pas bloqué ; limite écrite : rallumer le paiement rendrait ces pass
// utilisables.
func (s *Service) revoquerPassDe(h [16]byte) (int, error) {
	if s.revoquerPass == nil {
		return 0, nil
	}
	rows, err := s.db.Query(`SELECT q FROM comptes_pass WHERE h=?`, h[:])
	if err != nil {
		return 0, err
	}
	var qs [][32]byte
	for rows.Next() {
		var q []byte
		if err := rows.Scan(&q); err != nil || len(q) != 32 {
			rows.Close()
			if err == nil {
				err = errors.New("compte : empreinte de pass illisible")
			}
			return 0, err
		}
		qs = append(qs, [32]byte(q))
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, err
	}
	n := 0
	for _, q := range qs {
		ok, err := s.revoquerPass(q)
		if err != nil {
			return n, err
		}
		if ok {
			n++
		}
	}
	return n, nil
}
