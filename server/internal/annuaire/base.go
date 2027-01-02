package annuaire

import (
	"crypto/sha256"
	"database/sql"
	"errors"
	"strings"
)

// Accès aux tables annuaire et kp de comptes.db (DDL et contraintes dans
// internal/compte/base.go, ddlAnnuaire, pour que la cascade depuis comptes et la remise à NULL au
// changement de pseudo restent dans le même fichier et la même transaction).

// ligne : une entrée de l'annuaire ; ajoutee nil : la première identité du compte id ;
// cleRecherche nil : introuvable par la recherche.
type ligne struct {
	id           [16]byte
	ajoutee      *ajoutee
	cleRecherche []byte
	ik           [32]byte
	cleDemandes  []byte
	cert         [64]byte
	boite        [16]byte
	jourCle      uint32 // jour de création de la clé de demandes (jours depuis 1970 UTC)
	mois         uint32 // de création, pour une ligne ou une ik neuve (mois depuis janvier 1970 UTC)
	// pseudo et canon : en clair au niveau « trouvable » seulement (suggestions), "" sinon (NULL).
	pseudo, canon string
}

// nulSiVide : "" → NULL.
func nulSiVide(s string) any {
	if s == "" {
		return nil
	}
	return s
}

// ecrireTx : entrée posée ou remplacée ; les KeyPackages restent, sauf si ik change (ils sont signés par l'ancienne
// identité) et son mois ne vaut que pour elle. Boîte ou ik déjà tenue par une autre entrée, même échue : ErrBoitePrise,
// ErrClePrise. oublie : un pseudo en clair a disparu (journal à vider, store.Vider).
func ecrireTx(tx *sql.Tx, l ligne) (oublie bool, err error) {
	var boite, cle bool
	err = tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM annuaire WHERE boite=?1 AND id<>?3), EXISTS(SELECT 1 FROM annuaire WHERE ik=?2 AND id<>?3)`,
		l.boite[:], l.ik[:], l.id[:]).Scan(&boite, &cle)
	switch {
	case err != nil:
		return false, err
	case boite:
		return false, ErrBoitePrise
	case cle:
		return false, ErrClePrise
	}
	if l.canon == "" {
		if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM annuaire WHERE id=? AND canon IS NOT NULL)`, l.id[:]).Scan(&oublie); err != nil {
			return false, err
		}
	}
	if _, err := tx.Exec(`DELETE FROM kp WHERE id=? AND EXISTS (SELECT 1 FROM annuaire WHERE id=? AND ik<>?)`,
		l.id[:], l.id[:], l.ik[:]); err != nil {
		return false, err
	}
	var h, px, jetable, fin, efface any
	var exercice int64
	if a := l.ajoutee; a == nil {
		h = l.id[:]
	} else {
		px, jetable, fin, efface, exercice = a.px, a.jetable, a.fin(), a.efface, a.exercice
	}
	_, err = tx.Exec(`INSERT INTO annuaire(id, h, p_exact, jetable, fin_jour, efface_jour, exercice, cle_recherche, ik, cle_demandes, cert_cle, boite,
		jour_cle, pseudo_affiche, canon, mois) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
		ON CONFLICT(id) DO UPDATE SET cle_recherche=excluded.cle_recherche, ik=excluded.ik,
		cle_demandes=excluded.cle_demandes, cert_cle=excluded.cert_cle, boite=excluded.boite, jour_cle=excluded.jour_cle,
		pseudo_affiche=excluded.pseudo_affiche, canon=excluded.canon, fin_jour=excluded.fin_jour, efface_jour=excluded.efface_jour,
		mois=iif(annuaire.ik=excluded.ik AND mois>0, mois, excluded.mois)`,
		l.id[:], h, px, jetable, fin, efface, exercice, l.cleRecherche, l.ik[:], l.cleDemandes, l.cert[:], l.boite[:], int64(l.jourCle)*jourS, nulSiVide(l.pseudo), nulSiVide(l.canon), l.mois)
	return oublie, err
}

// effacerTx : entrée du compte et, par cascade, ses KeyPackages ; sans entrée : rien.
func effacerTx(tx *sql.Tx, h [16]byte) error {
	_, err := tx.Exec(`DELETE FROM annuaire WHERE h=?`, h[:])
	return err
}

// poserKeyPackagesTx : les KeyPackages de l'entrée id remplacés par kps (n = rang dans la liste),
// dernier étant celui de dernier recours, sauf ceux déjà donnés (kp_pris), écartés sans erreur :
// un lot reposé tel quel (état de l'appareil écrit avant la fin de la publication, puis relu)
// ne redonne jamais un KeyPackage ordinaire déjà donné. kp_pris ne garde que les empreintes du
// lot reposé. Sans entrée : ErrSansEntree.
func poserKeyPackagesTx(tx *sql.Tx, id [16]byte, kps [][]byte, dernier int) error {
	var x int
	if err := tx.QueryRow(`SELECT 1 FROM annuaire WHERE id=?`, id[:]).Scan(&x); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrSansEntree
		}
		return err
	}
	donnes := map[[32]byte]bool{}
	rows, err := tx.Query(`SELECT e FROM kp_pris WHERE id=?`, id[:])
	if err != nil {
		return err
	}
	for rows.Next() {
		var e []byte
		if err := rows.Scan(&e); err != nil {
			rows.Close()
			return err
		}
		donnes[[32]byte(e)] = true
	}
	if err := rows.Close(); err != nil {
		return err
	}
	for _, q := range []string{`DELETE FROM kp WHERE id=?`, `DELETE FROM kp_pris WHERE id=?`} {
		if _, err := tx.Exec(q, id[:]); err != nil {
			return err
		}
	}
	var reposes [][32]byte
	args := make([]any, 0, 4*len(kps))
	for n, kp := range kps {
		d := 0
		if n == dernier {
			d = 1
		} else if e := sha256.Sum256(kp); donnes[e] {
			reposes = append(reposes, e)
			continue
		}
		args = append(args, id[:], n, kp, d)
	}
	q := `INSERT INTO kp(id, n, kp, dernier_recours) VALUES` + strings.Repeat(`(?,?,?,?),`, len(args)/4-1) + `(?,?,?,?)`
	if _, err := tx.Exec(q, args...); err != nil {
		return err
	}
	for _, e := range reposes {
		if _, err := tx.Exec(`INSERT OR IGNORE INTO kp_pris(id, e) VALUES(?,?)`, id[:], e[:]); err != nil {
			return err
		}
	}
	return nil
}
