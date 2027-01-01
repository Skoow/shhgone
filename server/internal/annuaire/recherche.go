package annuaire

import (
	"crypto/sha256"
	"database/sql"
	"errors"
	"strings"

	"github.com/skoow/shhdrop/server/internal/compte"
)

// Lectures sans session (conception de la messagerie §6, §9 bis ; plan de l'étape 1, tâche 6) :
// recherche et suggestions dans une fenêtre de recherche (fenetre.go), clé par boîte contre un
// jeton de demande dépensé même quand rien n'est trouvé. « Absent », « introuvable » et boîte inconnue suivent le même chemin (aucune ligne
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
	Bloc        []byte // celui du lien ouvert (OuvrirLien)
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

// Rechercher : fiche sans KeyPackage de l'identité trouvable au pseudo affiché pseudo, nil si
// aucune, dans la fenêtre fen. Refus : pseudo mal formé (ErrRequete, rien de compté) ; fenêtre
// (ErrFenetre).
func (s *Service) Rechercher(pseudo []byte, fen [16]byte) (*Fiche, error) {
	if !compte.PseudoExactForme(pseudo) {
		return nil, ErrRequete
	}
	err := s.prendre(fen, func(x *fenetre) bool {
		x.recherches++
		return x.recherches <= RecherchesParFenetre
	})
	if err != nil {
		return nil, err
	}
	cr, err := s.cles.EmpreinteRecherche(pseudo)
	if err != nil {
		// Pseudo réservé ou interdit : aucun compte ne le porte.
		return nil, nil
	}
	var f Fiche
	var ik, cert, boite []byte
	switch err := s.lecture.QueryRow(sqlFiche, cr[:], s.jourCleMin(), s.now().Unix()/jourS*jourS).Scan(&ik, &f.CleDemandes, &f.JourCle, &cert, &boite, &f.Jetable); {
	case errors.Is(err, sql.ErrNoRows):
		return nil, nil
	case err != nil:
		return nil, err
	}
	f.IK, f.CertCle, f.Boite = [32]byte(ik), [64]byte(cert), [16]byte(boite)
	return &f, nil
}

// CleParBoite : fiche du compte de la boîte de demandes boite, sur invitation (son QR affiché à
// l'instant, quel que soit son niveau, ou le nom d'une identité trouvable), et son premier
// KeyPackage ordinaire, effacé dans la même transaction (son empreinte gardée dans kp_pris :
// poserKeyPackagesTx), sinon celui de dernier recours ; nil sans entrée, invitation sans valeur,
// identité échue, sans KeyPackage ou si la clé de demandes est trop vieille (sqlFiche) ; jeton de
// demande, dépensé dans tous les cas, avec le reste ou pas du tout (écriture ratée).
func (s *Service) CleParBoite(boite [16]byte, i Invitation, jeton []byte) (*Fiche, error) {
	var cr any
	var invite bool
	if i.QR != nil {
		invite = s.qrs.vaut(boite, *i.QR, s.now())
	} else {
		x, err := s.cles.EmpreinteRecherche(i.Pseudo)
		cr, invite = x[:], err == nil
	}
	return s.donnerCle(jeton, cr, func(*sql.Tx) ([]byte, error) {
		if !invite {
			return nil, nil
		}
		return boite[:], nil
	})
}

// donnerCle : la fiche de la boîte que rend invite, ou nil si elle n'en rend pas ; cr : clé de recherche exigée, ou nil.
func (s *Service) donnerCle(jeton []byte, cr any, invite func(*sql.Tx) ([]byte, error)) (*Fiche, error) {
	if err := s.jetons.verifier(Demande, jeton); err != nil {
		return nil, err
	}
	var f *Fiche
	err := s.tx(func(tx *sql.Tx) error {
		if err := s.jetons.marquer(tx, jeton); err != nil {
			return err
		}
		boite, err := invite(tx)
		if err != nil || boite == nil {
			return err
		}
		var x Fiche
		var id, ik, cert, b []byte
		var n, dernier int
		err = tx.QueryRow(`SELECT a.id, a.ik, a.cle_demandes, a.jour_cle / 86400, a.cert_cle, a.boite, COALESCE(a.jetable, 0), k.n, k.kp, k.dernier_recours
			FROM annuaire a JOIN kp k ON k.id = a.id WHERE a.boite=?1 AND a.jour_cle >= ?2
			AND (a.fin_jour IS NULL OR a.fin_jour > ?3) AND (?4 IS NULL OR a.cle_recherche = ?4) ORDER BY k.dernier_recours, k.n LIMIT 1`,
			boite, s.jourCleMin(), s.now().Unix()/jourS*jourS, cr).
			Scan(&id, &ik, &x.CleDemandes, &x.JourCle, &cert, &b, &x.Jetable, &n, &x.KP, &dernier)
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		x.IK, x.CertCle, x.Boite = [32]byte(ik), [64]byte(cert), [16]byte(b)
		f = &x
		if dernier == 1 {
			return nil
		}
		if _, err = tx.Exec(`DELETE FROM kp WHERE id=? AND n=?`, id, n); err != nil {
			return err
		}
		e := sha256.Sum256(x.KP)
		_, err = tx.Exec(`INSERT OR IGNORE INTO kp_pris(id, e) VALUES(?,?)`, id, e[:])
		return err
	})
	if err != nil {
		return nil, err
	}
	return f, nil
}

const (
	// sqlSuggestionEgale : le compte « trouvable » dont le pseudo, en minuscules, est le début tapé.
	// Une identité échue (fin_jour), pas encore effacée, n'est plus suggérée.
	sqlSuggestionEgale = `SELECT pseudo_affiche FROM annuaire WHERE canon = ? AND (fin_jour IS NULL OR fin_jour > ?)`
	// sqlSuggestions : les autres, lus dans l'ordre de l'index annuaire_suggestions (3 premiers
	// caractères, longueur, minuscules), qu'il couvre : sans tri, la lecture
	// s'arrête au LIMIT. Moins de réponses que LIMIT : tous les pseudos aux mêmes 3 premiers caractères
	// sont lus (≈ 10 ms pour 200 000).
	sqlSuggestions = `SELECT pseudo_affiche FROM annuaire WHERE substr(canon, 1, 3) = ? AND canon > ? AND canon < ?
	AND id NOT IN (SELECT id FROM annuaire WHERE fin_jour <= ?)
	ORDER BY length(pseudo_affiche), lower(pseudo_affiche) LIMIT ?`
)

// Suggerer : au plus SuggestionsMax pseudos affichés de comptes « trouvables » dont le pseudo
// commence par debut (minuscules, 3 caractères ou plus) : l'égal d'abord, puis les
// plus courts, puis l'ordre alphabétique des minuscules, dans la fenêtre fen. Refus : debut mal
// formé (ErrRequete, rien de compté) ; fenêtre (ErrFenetre).
func (s *Service) Suggerer(debut string, fen [16]byte) ([]string, error) {
	if !debutValide(debut) {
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
	jour := s.now().Unix() / jourS * jourS
	switch err := s.lecture.QueryRow(sqlSuggestionEgale, debut, jour).Scan(&p); {
	case err == nil:
		out = append(out, p)
	case !errors.Is(err, sql.ErrNoRows):
		return nil, err
	}
	// « { » suit « z » : tout pseudo qui commence par debut est dans [debut, debut{).
	rows, err := s.lecture.Query(sqlSuggestions, debut[:3], debut, debut+"{", jour, SuggestionsMax-len(out))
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

// debutValide : le début d'un pseudo en minuscules, 3 caractères au moins.
func debutValide(d string) bool {
	return len(d) >= 3 && compte.PseudoExactForme([]byte(d)) && strings.ToLower(d) == d
}
