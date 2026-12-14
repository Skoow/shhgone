package annuaire

import (
	"database/sql"
	"errors"

	"github.com/skoow/shhdrop/server/internal/compte"
)

// Lectures sans session (conception de la messagerie §6, §9 bis ; plan de l'étape 1, tâche 6),
// chacune contre un jeton anonyme dépensé même quand rien n'est trouvé. « Absent », « avec code »
// cherché sans le code ou avec un autre, « introuvable » et boîte inconnue suivent le même chemin
// (aucune ligne pour la clé cherchée) : même réponse, mêmes requêtes.

// Fiche : ce qu'il faut pour écrire une demande au compte trouvé ; KP : un KeyPackage ordinaire,
// effacé une fois rendu, sinon celui de dernier recours, qui reste.
type Fiche struct {
	IK          [32]byte
	CleDemandes []byte
	CertCle     [64]byte
	Boite       [16]byte
	KP          []byte
}

// SuggestionsMax : pseudos rendus au plus par Suggerer.
const SuggestionsMax = 5

// Rechercher : fiche du compte au pseudo affiché pseudo (et au code, niveau « avec code »),
// nil si aucune. Refus : pseudo ou code mal formé (ErrRequete, jeton non dépensé) ; jeton
// (ErrJeton).
func (s *Service) Rechercher(pseudo, code, jeton []byte) (*Fiche, error) {
	canon, ok := compte.CanonPseudo(pseudo)
	if !ok || code != nil && !compte.CodeRechercheValide(code) {
		return nil, ErrRequete
	}
	if err := s.jetons.depenser(Recherche, jeton); err != nil {
		return nil, err
	}
	cr, err := s.cles.EmpreinteRecherche(canon, code)
	if err != nil {
		// Pseudo réservé ou interdit : aucun compte ne le porte.
		return nil, nil
	}
	return s.fiche(`a.cle_recherche=?`, cr[:])
}

// CleParBoite : fiche du compte de la boîte de demandes boite (QR : ik ‖ boîte ‖ secret), quel
// que soit son niveau, nil si aucune ; jeton de demande.
func (s *Service) CleParBoite(boite [16]byte, jeton []byte) (*Fiche, error) {
	if err := s.jetons.depenser(Demande, jeton); err != nil {
		return nil, err
	}
	return s.fiche(`a.boite=?`, boite[:])
}

// fiche : l'entrée qui remplit cond et son premier KeyPackage ordinaire, effacé dans la même
// transaction, sinon celui de dernier recours ; nil sans entrée ou sans KeyPackage.
func (s *Service) fiche(cond string, arg []byte) (*Fiche, error) {
	var f Fiche
	err := s.tx(func(tx *sql.Tx) error {
		var h, ik, cert, boite []byte
		var n, dernier int
		err := tx.QueryRow(`SELECT a.h, a.ik, a.cle_demandes, a.cert_cle, a.boite, k.n, k.kp, k.dernier_recours
			FROM annuaire a JOIN kp k ON k.h = a.h WHERE `+cond+` ORDER BY k.dernier_recours, k.n LIMIT 1`, arg).
			Scan(&h, &ik, &f.CleDemandes, &cert, &boite, &n, &f.KP, &dernier)
		if err != nil {
			return err
		}
		f.IK, f.CertCle, f.Boite = [32]byte(ik), [64]byte(cert), [16]byte(boite)
		if dernier == 1 {
			return nil
		}
		_, err = tx.Exec(`DELETE FROM kp WHERE h=? AND n=?`, h, n)
		return err
	})
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &f, nil
}

const sqlSuggestions = `SELECT pseudo_affiche FROM annuaire WHERE canon >= ? AND canon < ?
	ORDER BY canon <> ?, length(pseudo_affiche), lower(pseudo_affiche) LIMIT ?`

// Suggerer : au plus SuggestionsMax pseudos affichés de comptes « trouvables » dont la forme
// canonique commence par debut (forme canonique, 3 caractères ou plus) : l'égal d'abord, puis les
// plus courts, puis l'ordre alphabétique. Lecture par intervalle sur l'index annuaire_canon.
// Refus : debut mal formé (ErrRequete, jeton non dépensé) ; jeton (ErrJeton).
func (s *Service) Suggerer(debut string, jeton []byte) ([]string, error) {
	if !debutCanonique(debut) {
		return nil, ErrRequete
	}
	if err := s.jetons.depenser(Recherche, jeton); err != nil {
		return nil, err
	}
	// « { » suit « z » : toute forme canonique qui commence par debut est dans [debut, debut{).
	rows, err := s.db.Query(sqlSuggestions, debut, debut+"{", debut, SuggestionsMax)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []string{}
	for rows.Next() {
		var p string
		if err := rows.Scan(&p); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// debutCanonique : 3 à 48 octets (longueur de la colonne canon) que compte.CanonPseudo laisse
// tels quels : a-z sauf « i » et « m », 2-9 (TestDebutCanonique).
func debutCanonique(d string) bool {
	if len(d) < 3 || len(d) > 48 {
		return false
	}
	for _, b := range []byte(d) {
		if !(b >= 'a' && b <= 'z' && b != 'i' && b != 'm' || b >= '2' && b <= '9') {
			return false
		}
	}
	return true
}
