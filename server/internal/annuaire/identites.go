package annuaire

import (
	"bytes"
	"crypto/rand"
	"database/sql"
	"errors"

	"github.com/skoow/shhdrop/server/internal/compte"
)

// Identités ajoutées (conception docs/conception/specs/2026-12-25-identites-design.md §4, §6) :
// créées contre un jeton « identité », puis tenues par leur seul s_boite, sans session : rien ne
// dit de quel compte elles viennent. Ces fonctions ne connaissent ni la première identité d'un
// compte, ni une identité échue.

// joursFixe : une identité fixe ajoutée est effacée ce nombre de jours après le dernier
// renouvellement de sa clé de demandes (durée des boîtes de conversation, D42-148).
const joursFixe = 430

// joursJetable : vie d'une identité jetable, et ce qu'ajoute chaque prolongation ; ProlongationsMax : 14 jours en tout
// (D42-303).
const (
	joursJetable     = 7
	ProlongationsMax = 1
)

// ajoutee : ce qu'une ligne d'identité ajoutée a de plus que la première d'un compte.
type ajoutee struct {
	px       []byte
	jetable  bool
	efface   int64 // minuit UTC à partir duquel elle est refusée, puis effacée
	exercice int64 // dernier exercice payé (permis.go)
}

// fin : jour à partir duquel elle est refusée : effacée, ou endormie faute de permis.
func (a *ajoutee) fin() int64 { return min(a.efface, debutExercice(a.exercice+1)) }

// finJour : premier minuit UTC qui suit ou égale maintenant + jours.
func finJour(maintenant int64, jours int) int64 {
	return (maintenant + int64(jours+1)*jourS - 1) / jourS * jourS
}

// CreerIdentite : identité ajoutée de l'écriture e, fixe (jours = 0) ou jetable (joursJetable),
// contre un jeton « identité » et un permis de sa sorte pour l'exercice en cours, dépensés seulement si elle est créée.
// Rend l'entrée signée et la fin
// exacte d'une jetable (0 : fixe). La même (boîte, ik et pseudo : réponse perdue) est rendue sans
// jeton ni changement. Refus : ceux d'EcrireEntree sur la forme ; ErrJeton ; compte.ErrPseudoPris ;
// ErrBoitePrise ; ErrClePrise.
func (s *Service) CreerIdentite(e Ecriture, jours int, jeton, permis []byte) (entree []byte, fin int64, err error) {
	if jours != 0 && jours != joursJetable {
		return nil, 0, ErrRequete
	}
	if err := s.verifier(e); err != nil {
		return nil, 0, err
	}
	errJeton := s.jetons.verifier(Identite, jeton)
	now := s.now()
	a := ajoutee{jetable: jours != 0, efface: finJour(now.Unix(), joursFixe), exercice: s.exercice()}
	if errJeton == nil && (permisExige || len(permis) > 0) {
		errJeton = s.verifierPermis(permis, a.jetable, a.exercice)
	}
	if a.jetable {
		a.efface, fin = finJour(now.Unix(), jours), now.Unix()+int64(jours)*jourS
	}
	err = s.tx(func(tx *sql.Tx) error {
		l, err := s.ajouteeTx(tx, e.SBoite)
		if err == nil && l.ik == e.IK && s.memePseudo(l, e.Pseudo) {
			if fin != 0 {
				fin = min(fin, l.ajoutee.efface)
			}
			a.jetable = l.ajoutee.jetable
			return nil
		}
		if err != nil && !errors.Is(err, ErrSansEntree) {
			return err
		}
		if errJeton != nil {
			return errJeton
		}
		// Avant le pseudo : un jeton déjà dépensé n'apprend pas si un pseudo existe.
		if err := s.jetons.marquer(tx, jeton); err != nil {
			return err
		}
		if len(permis) > 0 {
			if err := marquerPermis(tx, permis, a.exercice); err != nil {
				return err
			}
		}
		px, err := compte.PseudoNouveauTx(tx, s.cles, e.Pseudo, now)
		if err != nil {
			return err
		}
		a.px = px[:]
		var id [16]byte
		rand.Read(id[:])
		if l, err = s.ligne(id, e); err != nil {
			return err
		}
		l.ajoutee = &a
		_, err = ecrireTx(tx, l)
		return err
	})
	if err != nil {
		return nil, 0, err
	}
	return s.entree(e, a.jetable), fin, nil
}

// EcrireIdentite : réécrit l'identité ajoutée de e.SBoite et rend son entrée signée. Clé de demandes
// ou son jour changés : un jeton « demande », dépensé alors seulement (un compte supprimé ou banni
// n'en reçoit plus : ses identités sortent de la recherche), et la fin d'une fixe est repoussée ;
// celle d'une jetable ne bouge pas (ProlongerIdentite). Refus : ceux d'EcrireEntree sur la forme ; autre ik
// (ErrRequete) ; autre pseudo (compte.ErrPseudoAutre) ; ErrJeton ; ErrSansEntree ; ErrEndormie.
func (s *Service) EcrireIdentite(e Ecriture, jeton []byte) ([]byte, error) {
	if err := s.verifier(e); err != nil {
		return nil, err
	}
	errJeton := s.jetons.verifier(Demande, jeton)
	now := s.now().Unix()
	var jetable, oublie bool
	err := s.tx(func(tx *sql.Tx) error {
		avant, err := s.ajouteeTx(tx, e.SBoite)
		switch {
		case err != nil:
			return err
		case avant.ik != e.IK:
			return ErrRequete
		case !s.memePseudo(avant, e.Pseudo):
			return compte.ErrPseudoAutre
		}
		a := *avant.ajoutee
		jetable = a.jetable
		if !bytes.Equal(avant.cleDemandes, e.CleDemandes) || avant.jourCle != e.JourCle {
			if errJeton != nil {
				return errJeton
			}
			if err := s.jetons.marquer(tx, jeton); err != nil {
				return err
			}
			if !a.jetable {
				a.efface = finJour(now, joursFixe)
			}
		}
		l, err := s.ligne(avant.id, e)
		if err != nil {
			return err
		}
		l.ajoutee = &a
		oublie, err = ecrireTx(tx, l)
		return err
	})
	if err != nil {
		return nil, err
	}
	if oublie {
		s.vider()
	}
	return s.entree(e, jetable), nil
}

// ProlongerIdentite : la jetable de sBoite vit joursJetable jours de plus, pour la fois-ième fois ; fois déjà faite
// (réponse perdue) : rien. Refus : ErrSansEntree (inconnue, échue) ; ErrEndormie ; ErrRequete (fixe, étape sautée, plus de
// ProlongationsMax).
func (s *Service) ProlongerIdentite(sBoite [32]byte, fois int) error {
	return s.tx(func(tx *sql.Tx) error {
		l, err := s.ajouteeTx(tx, sBoite)
		if err != nil {
			return err
		}
		var faites int
		if err := tx.QueryRow(`SELECT prolongee FROM annuaire WHERE id=?`, l.id[:]).Scan(&faites); err != nil {
			return err
		}
		if !l.ajoutee.jetable || fois < 1 || fois > min(faites+1, ProlongationsMax) {
			return ErrRequete
		}
		if fois <= faites {
			return nil
		}
		l.ajoutee.efface += joursJetable * jourS
		_, err = tx.Exec(`UPDATE annuaire SET prolongee=?, efface_jour=?, fin_jour=? WHERE id=?`, fois, l.ajoutee.efface, l.ajoutee.fin(), l.id[:])
		return err
	})
}

// PoserKeyPackagesIdentite : comme PoserKeyPackages, pour l'identité ajoutée de sBoite.
func (s *Service) PoserKeyPackagesIdentite(sBoite [32]byte, kps [][]byte, dernier int) error {
	if !keyPackagesValides(kps, dernier) {
		return ErrRequete
	}
	return s.tx(func(tx *sql.Tx) error {
		l, err := s.ajouteeTx(tx, sBoite)
		if err != nil {
			return err
		}
		return poserKeyPackagesTx(tx, l.id, kps, dernier)
	})
}

// SupprimerIdentite : l'identité ajoutée de sBoite, elle seule ; inconnue ou déjà supprimée : rien.
// KeyPackages, demandes, clé de recherche et pseudo en clair effacés tout de suite, permis à rendre ; la ligne,
// échue, part à la passe quotidienne (compte.Effacer) avec toutes celles du jour : effacée ici, son
// id serait noté à la même minute que le h d'un compte supprimé avec elle, ce qui écrirait leur
// lien.
func (s *Service) SupprimerIdentite(sBoite [32]byte) error {
	err := s.tx(func(tx *sql.Tx) error {
		l, err := s.ajouteeTx(tx, sBoite)
		if err != nil && !errors.Is(err, ErrEndormie) {
			return err
		}
		for _, q := range []string{`DELETE FROM kp WHERE id=?`, `DELETE FROM kp_pris WHERE id=?`,
			`DELETE FROM demandes WHERE boite=(SELECT boite FROM annuaire WHERE id=?)`,
			`DELETE FROM annuaire_liens WHERE boite=(SELECT boite FROM annuaire WHERE id=?)`} {
			if _, err := tx.Exec(q, l.id[:]); err != nil {
				return err
			}
		}
		if _, err = tx.Exec(`UPDATE annuaire SET cle_recherche=NULL, pseudo_affiche=NULL, canon=NULL, fin_jour=?1, efface_jour=?1 WHERE id=?2`,
			s.now().Unix()/jourS*jourS, l.id[:]); err != nil {
			return err
		}
		return s.permisARendreTx(tx, l.boite)
	})
	if errors.Is(err, ErrSansEntree) {
		return nil
	}
	if err != nil {
		return err
	}
	s.vider()
	return nil
}

// memePseudo : p est le pseudo de l'identité ajoutée l (casse ignorée, comme p_exact).
func (s *Service) memePseudo(l ligne, p []byte) bool {
	px, err := s.cles.EmpreinteExacte(p)
	return err == nil && bytes.Equal(px[:], l.ajoutee.px)
}

// ajouteeTx : identité ajoutée non échue de sBoite (id, ik, boîte, clé de demandes et son jour, ajoutee) ; sinon
// ErrSansEntree. Endormie : rendue avec ErrEndormie.
func (s *Service) ajouteeTx(tx *sql.Tx, sBoite [32]byte) (ligne, error) {
	b := Boite(sBoite)
	var l ligne
	var a ajoutee
	var id, ik []byte
	jour := s.now().Unix() / jourS * jourS
	err := tx.QueryRow(`SELECT id, ik, cle_demandes, jour_cle / 86400, p_exact, jetable, efface_jour, exercice
		FROM annuaire WHERE boite=? AND h IS NULL AND efface_jour > ?`, b[:], jour).
		Scan(&id, &ik, &l.cleDemandes, &l.jourCle, &a.px, &a.jetable, &a.efface, &a.exercice)
	if errors.Is(err, sql.ErrNoRows) {
		return l, ErrSansEntree
	}
	if err != nil {
		return l, err
	}
	l.id, l.ik, l.boite, l.ajoutee = [16]byte(id), [32]byte(ik), b, &a
	if a.fin() <= jour {
		return l, ErrEndormie
	}
	return l, nil
}
