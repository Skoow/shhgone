package annuaire

import (
	"database/sql"
	"errors"
	"strings"
)

// Accès aux tables annuaire et kp de comptes.db (schéma 12 : DDL et contraintes dans
// internal/compte/base.go, ddlAnnuaire, pour que la cascade depuis comptes et la remise à NULL au
// changement de pseudo restent dans le même fichier et la même transaction).

// ligne : ce que l'annuaire garde d'un compte ; cleRecherche nil : introuvable par la recherche.
type ligne struct {
	h            [16]byte
	cleRecherche []byte
	ik           [32]byte
	cleDemandes  []byte
	cert         [64]byte
	boite        [16]byte
	jour         int64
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

// ecrireTx : entrée du compte posée ou remplacée ; les KeyPackages restent, sauf si ik change
// (ils sont signés par l'ancienne identité). Boîte déjà tenue par un autre compte : ErrBoitePrise.
func ecrireTx(tx *sql.Tx, l ligne) error {
	var autre []byte
	err := tx.QueryRow(`SELECT h FROM annuaire WHERE boite=? AND h<>?`, l.boite[:], l.h[:]).Scan(&autre)
	switch {
	case err == nil:
		return ErrBoitePrise
	case !errors.Is(err, sql.ErrNoRows):
		return err
	}
	if _, err := tx.Exec(`DELETE FROM kp WHERE h=? AND EXISTS (SELECT 1 FROM annuaire WHERE h=? AND ik<>?)`,
		l.h[:], l.h[:], l.ik[:]); err != nil {
		return err
	}
	_, err = tx.Exec(`INSERT INTO annuaire(h, cle_recherche, ik, cle_demandes, cert_cle, boite, jour, pseudo_affiche, canon)
		VALUES(?,?,?,?,?,?,?,?,?)
		ON CONFLICT(h) DO UPDATE SET cle_recherche=excluded.cle_recherche, ik=excluded.ik,
		cle_demandes=excluded.cle_demandes, cert_cle=excluded.cert_cle, boite=excluded.boite, jour=excluded.jour,
		pseudo_affiche=excluded.pseudo_affiche, canon=excluded.canon`,
		l.h[:], l.cleRecherche, l.ik[:], l.cleDemandes, l.cert[:], l.boite[:], l.jour, nulSiVide(l.pseudo), nulSiVide(l.canon))
	return err
}

// effacerTx : entrée du compte et, par cascade, ses KeyPackages ; sans entrée : rien.
func effacerTx(tx *sql.Tx, h [16]byte) error {
	_, err := tx.Exec(`DELETE FROM annuaire WHERE h=?`, h[:])
	return err
}

// poserKeyPackagesTx : les KeyPackages du compte remplacés par kps (n = rang dans la liste),
// dernier étant celui de dernier recours. Sans entrée : ErrSansEntree.
func poserKeyPackagesTx(tx *sql.Tx, h [16]byte, kps [][]byte, dernier int) error {
	var x int
	if err := tx.QueryRow(`SELECT 1 FROM annuaire WHERE h=?`, h[:]).Scan(&x); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrSansEntree
		}
		return err
	}
	if _, err := tx.Exec(`DELETE FROM kp WHERE h=?`, h[:]); err != nil {
		return err
	}
	q := `INSERT INTO kp(h, n, kp, dernier_recours) VALUES` + strings.Repeat(`(?,?,?,?),`, len(kps)-1) + `(?,?,?,?)`
	args := make([]any, 0, 4*len(kps))
	for n, kp := range kps {
		d := 0
		if n == dernier {
			d = 1
		}
		args = append(args, h[:], n, kp, d)
	}
	_, err := tx.Exec(q, args...)
	return err
}
