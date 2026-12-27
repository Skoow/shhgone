package annuaire

import (
	"crypto/sha256"
	"database/sql"
	"errors"

	"github.com/skoow/shhdrop/server/internal/compte"
)

// Lectures sans session (conception de la messagerie §6, §9 bis ; plan de l'étape 1, tâche 6) :
// recherche et suggestions dans une fenêtre de recherche (fenetre.go), clé par boîte contre un
// jeton de demande dépensé même quand rien n'est trouvé. « Absent », « avec code » cherché sans
// le code ou avec un autre, « introuvable » et boîte inconnue suivent le même chemin (aucune ligne
// pour la clé cherchée) : même réponse, mêmes requêtes.

// Fiche : ce qu'il faut pour écrire une demande au compte trouvé ; KP (clé par boîte seulement,
// lot du 16 décembre, décision 16 : sinon une fenêtre de 10 recherches viderait les KeyPackages
// du compte cherché) : un KeyPackage ordinaire, effacé une fois rendu, sinon celui de dernier
// recours, qui reste.
type Fiche struct {
	IK          [32]byte
	CleDemandes []byte
	JourCle     uint32 // jour de création de la clé de demandes (jours depuis 1970 UTC)
	CertCle     [64]byte
	Boite       [16]byte
	Jetable     bool
	KP          []byte
}

// SuggestionsMax : pseudos rendus au plus par Suggerer.
const SuggestionsMax = 5

// sqlFiche : l'entrée d'une clé de recherche, si elle a un KeyPackage et une clé de demandes
// d'au plus ValiditeCleJours jours, à ToleranceJours près (sinon inutilisable : absente ; ?2 : le
// jour le plus ancien admis), et si l'identité n'est pas échue (?3 : aujourd'hui).
const sqlFiche = `SELECT a.ik, a.cle_demandes, a.jour_cle / 86400, a.cert_cle, a.boite, COALESCE(a.jetable, 0) FROM annuaire a
	WHERE a.cle_recherche=?1 AND a.jour_cle >= ?2 AND (a.fin_jour IS NULL OR a.fin_jour > ?3) AND EXISTS (SELECT 1 FROM kp k WHERE k.id = a.id)`

// jourCleMin : jour_cle (secondes) le plus ancien d'une clé de demandes encore servie : au-delà,
// le moteur de qui écrit la refuserait (cle_demandes_perimee), et un KeyPackage serait pris
// pour rien.
func (s *Service) jourCleMin() int64 {
	return (s.now().Unix()/jourS - ValiditeCleJours - ToleranceJours) * jourS
}

// Rechercher : fiche sans KeyPackage du compte au pseudo affiché pseudo (et au code, niveau
// « avec code »), nil si aucune, dans la fenêtre fen. Au-delà de limits.CodesFauxParPseudoJour
// codes faux pour ce pseudo aujourd'hui, toute recherche avec code est absente. Refus : pseudo ou
// code mal formé (ErrRequete, rien de compté) ; fenêtre (ErrFenetre).
func (s *Service) Rechercher(pseudo, code []byte, fen [16]byte) (*Fiche, error) {
	canon, ok := compte.CanonPseudo(pseudo)
	if !ok || code != nil && !compte.CodeRechercheValide(code) {
		return nil, ErrRequete
	}
	err := s.prendre(fen, func(x *fenetre) bool {
		if x.recherches >= RecherchesParFenetre || code != nil && x.codes >= CodesParFenetre {
			return false
		}
		x.recherches++
		if code != nil {
			x.codes++
		}
		return true
	})
	if err != nil {
		return nil, err
	}
	if code == nil {
		return s.chercher(canon, nil)
	}
	rendre, ok := s.lim.ReserverCodeFaux(canon)
	if !ok {
		return nil, nil
	}
	f, err := s.chercher(canon, code)
	if f != nil || err != nil {
		rendre()
	}
	return f, err
}

func (s *Service) chercher(canon, code []byte) (*Fiche, error) {
	cr, err := s.cles.EmpreinteRecherche(canon, code)
	if err != nil {
		// Pseudo réservé ou interdit : aucun compte ne le porte.
		return nil, nil
	}
	var f Fiche
	var ik, cert, boite []byte
	switch err := s.db.QueryRow(sqlFiche, cr[:], s.jourCleMin(), s.now().Unix()/jourS*jourS).Scan(&ik, &f.CleDemandes, &f.JourCle, &cert, &boite, &f.Jetable); {
	case errors.Is(err, sql.ErrNoRows):
		return nil, nil
	case err != nil:
		return nil, err
	}
	f.IK, f.CertCle, f.Boite = [32]byte(ik), [64]byte(cert), [16]byte(boite)
	return &f, nil
}

// CleParBoite : fiche du compte de la boîte de demandes boite (QR : ik ‖ boîte ‖ secret ; ou
// boîte d'une fiche de recherche, au moment d'envoyer la demande), quel que soit son niveau, et
// son premier KeyPackage ordinaire, effacé dans la même transaction (son empreinte gardée dans
// kp_pris : poserKeyPackagesTx), sinon celui de dernier
// recours ; nil sans entrée, identité échue, sans KeyPackage ou si la clé de demandes est trop vieille
// (sqlFiche) ; jeton de demande.
func (s *Service) CleParBoite(boite [16]byte, jeton []byte) (*Fiche, error) {
	if err := s.jetons.depenser(Demande, jeton); err != nil {
		return nil, err
	}
	var f Fiche
	err := s.tx(func(tx *sql.Tx) error {
		var id, ik, cert, b []byte
		var n, dernier int
		err := tx.QueryRow(`SELECT a.id, a.ik, a.cle_demandes, a.jour_cle / 86400, a.cert_cle, a.boite, COALESCE(a.jetable, 0), k.n, k.kp, k.dernier_recours
			FROM annuaire a JOIN kp k ON k.id = a.id WHERE a.boite=? AND a.jour_cle >= ?
			AND (a.fin_jour IS NULL OR a.fin_jour > ?) ORDER BY k.dernier_recours, k.n LIMIT 1`,
			boite[:], s.jourCleMin(), s.now().Unix()/jourS*jourS).
			Scan(&id, &ik, &f.CleDemandes, &f.JourCle, &cert, &b, &f.Jetable, &n, &f.KP, &dernier)
		if err != nil {
			return err
		}
		f.IK, f.CertCle, f.Boite = [32]byte(ik), [64]byte(cert), [16]byte(b)
		if dernier == 1 {
			return nil
		}
		if _, err = tx.Exec(`DELETE FROM kp WHERE id=? AND n=?`, id, n); err != nil {
			return err
		}
		e := sha256.Sum256(f.KP)
		_, err = tx.Exec(`INSERT OR IGNORE INTO kp_pris(id, e) VALUES(?,?)`, id, e[:])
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

const (
	// sqlSuggestionEgale : le compte « trouvable » dont la forme canonique est le début tapé.
	sqlSuggestionEgale = `SELECT pseudo_affiche FROM annuaire WHERE canon = ?`
	// sqlSuggestions : les autres, lus dans l'ordre de l'index annuaire_suggestions (3 premiers
	// caractères de la forme canonique, longueur, minuscules), qu'il couvre : sans tri, la lecture
	// s'arrête au LIMIT. Moins de réponses que LIMIT : tous les pseudos aux mêmes 3 premiers caractères
	// sont lus (≈ 10 ms pour 200 000).
	sqlSuggestions = `SELECT pseudo_affiche FROM annuaire WHERE substr(canon, 1, 3) = ? AND canon > ? AND canon < ?
	ORDER BY length(pseudo_affiche), lower(pseudo_affiche) LIMIT ?`
)

// Suggerer : au plus SuggestionsMax pseudos affichés de comptes « trouvables » dont la forme
// canonique commence par debut (forme canonique, 3 caractères ou plus) : l'égal d'abord, puis les
// plus courts, puis l'ordre alphabétique des minuscules, dans la fenêtre fen. Refus : debut mal
// formé (ErrRequete, rien de compté) ; fenêtre (ErrFenetre).
func (s *Service) Suggerer(debut string, fen [16]byte) ([]string, error) {
	if !debutCanonique(debut) {
		return nil, ErrRequete
	}
	err := s.prendre(fen, func(x *fenetre) bool {
		if x.suggestions >= SuggestionsParFenetre {
			return false
		}
		x.suggestions++
		return true
	})
	if err != nil {
		return nil, err
	}
	out := []string{}
	var p string
	switch err := s.db.QueryRow(sqlSuggestionEgale, debut).Scan(&p); {
	case err == nil:
		out = append(out, p)
	case !errors.Is(err, sql.ErrNoRows):
		return nil, err
	}
	// « { » suit « z » : toute forme canonique qui commence par debut est dans [debut, debut{).
	rows, err := s.db.Query(sqlSuggestions, debut[:3], debut, debut+"{", SuggestionsMax-len(out))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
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
