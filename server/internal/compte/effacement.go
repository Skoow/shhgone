package compte

import (
	"database/sql"
	"encoding/hex"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"time"
)

// Suppression et effacements (conception §8.5, §12.4, §21.12, §16 durées) : on supprime ce
// dont la personne est l'auteur ou l'admin.

// Supprimer (session récente, sans attente : conception du compte par passkey §8) : ferme
// d'abord les salons créés par le compte (crochet du salon ; un échec arrête tout, le
// compte reste et la personne peut réessayer ; une seconde passe suit l'effacement), puis efface
// dans une transaction la ligne du compte (empreinte du pseudo, v_r, Env_r, deux coffres), ses
// passkeys (clés publiques, enveloppes), ses sessions, son entrée d'annuaire, ses KeyPackages, ses
// demandes de contact et ses liens de pass (cascade), et le note dans la file des comptes effacés
// (noter) ; son pseudo reste pris PseudoGardeJours jours ; WAL vidé ensuite. Rien n'attend et rien ne se défait. Les partages créés sont détruits
// par l'appareil avant cet appel (§21.12) : le serveur ne sait pas lesquels viennent du compte.
// Rend le nombre de salons fermés.
func (s *Service) Supprimer(c Courante) (int, error) {
	if !c.Recente {
		return 0, ErrRecent
	}
	var x int
	if err := s.db.QueryRow(`SELECT 1 FROM comptes WHERE h=?`, c.H[:]).Scan(&x); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return 0, ErrSession
		}
		return 0, err
	}
	n := 0
	if s.fermerSalons != nil {
		var err error
		if n, err = s.fermerSalons(c.H); err != nil {
			return 0, err
		}
	}
	// Pass payés rattachés au compte (D42-61, décision du propriétaire) : révoqués, l'offre est
	// perdue comme au bannissement ; un échec arrête tout (la personne peut réessayer). Le lien
	// part ensuite avec le compte (cascade) ; paiements.db ne garde que l'empreinte révoquée.
	if err := s.revoquerPassDe(`SELECT q FROM comptes_pass WHERE h=?`, c.H[:]); err != nil {
		return 0, err
	}
	var fermees [][32]byte
	var note bool
	err := s.tx(func(tx *sql.Tx) error {
		var err error
		if fermees, err = fermerSessionsTx(tx, c.H); err != nil {
			return err
		}
		if err := libererPseudoTx(tx, s.now(), c.H); err != nil {
			return err
		}
		note, err = s.effacerTx(tx, c.H)
		return err
	})
	if err != nil {
		if note {
			s.retirer([][16]byte{c.H})
		}
		return 0, err
	}
	// Seconde passe, le compte effacé : une création commencée avant (palier lu, compte encore
	// là) et finie après la première passe est fermée ici ; une création qui lit le palier
	// maintenant est refusée (salon.Manager.Creer : palier et insertion sous le même verrou que
	// cette passe). Un échec ici ne rend pas le compte : ces salons échoient (7 jours au plus).
	if s.fermerSalons != nil {
		if k, err := s.fermerSalons(c.H); err == nil {
			n += k
		}
	}
	for _, tv := range fermees {
		s.act.oublier(tv)
	}
	s.oublierDefisDe(c.H)
	s.vider()
	s.cpt.suppressions.Add(1)
	return n, nil
}

// moisInactif : un compte est effacé au début du 14e mois qui suit le mois de son dernier
// usage (vu_mois, au mois) : jamais avant 13 mois pleins sans connexion, au plus 14.
const moisInactif = 14

// clePerimeeJours : au-delà, la recherche ne rend plus une entrée (annuaire.ValiditeCleJours et
// ToleranceJours).
const clePerimeeJours = 31

// Effacer : passe quotidienne (janitor) : comptes sans usage depuis 13 mois ou bloqués par un
// bannissement depuis BlocageJours jours pleins, pass révoqués d'abord (et leurs
// passkeys et sessions, par cascade ; notés dans la file des comptes effacés ; le pseudo
// d'un inactif gardé PseudoGardeJours jours), identités ajoutées échues (avec leurs KeyPackages et
// leurs demandes ; notées et leur pseudo gardé de même), pseudos libérés échus, sessions échues,
// demandes de contact déposées depuis DemandesJours jours, levées épuisées ; WAL vidé ensuite. Rend le nombre de comptes effacés (aucun identifiant n'en
// sort).
func (s *Service) Effacer(now time.Time) (int, error) {
	seuil := time.Unix(moisDe(now), 0).UTC().AddDate(0, -moisInactif, 0).Unix()
	if err := s.revoquerPassDe(`SELECT q FROM comptes_pass JOIN bannis USING(h) WHERE `+finBlocage, jourDebutEchu(now)); err != nil {
		return 0, err
	}
	var hs, ids [][16]byte
	err := s.tx(func(tx *sql.Tx) error {
		if _, err := tx.Exec(`INSERT OR REPLACE INTO pseudos_liberes(p_empreinte, fin_jour) SELECT p_empreinte, ? FROM comptes WHERE vu_mois<=?`,
			finGarde(now), seuil); err != nil {
			return err
		}
		var err error
		if hs, err = effacesTx(tx, `DELETE FROM comptes WHERE vu_mois<=? OR h IN (SELECT h FROM bannis WHERE `+finBlocage+`) RETURNING h`,
			seuil, jourDebutEchu(now)); err != nil {
			return err
		}
		if _, err = tx.Exec(`INSERT OR REPLACE INTO pseudos_liberes(p_empreinte, fin_jour) SELECT p_empreinte, ? FROM annuaire WHERE fin_jour<=?`,
			finGarde(now), jourDe(now)); err != nil {
			return err
		}
		// Clé de demandes périmée : introuvable, donc plus suggérée ni en clair ; l'app qui revient republie tout.
		if _, err = tx.Exec(`UPDATE annuaire SET cle_recherche=NULL, pseudo_affiche=NULL, canon=NULL WHERE jour_cle<? AND canon IS NOT NULL`,
			jourDe(now)-clePerimeeJours*jourS); err != nil {
			return err
		}
		if ids, err = effacesTx(tx, `DELETE FROM annuaire WHERE fin_jour<=? RETURNING id`, jourDe(now)); err != nil {
			return err
		}
		if _, err = tx.Exec(`DELETE FROM sessions WHERE expire_jour<=?`, now.Unix()); err != nil {
			return err
		}
		if _, err = tx.Exec(`DELETE FROM demandes WHERE jour<=?`, jourDe(now)-DemandesJours*jourS); err != nil {
			return err
		}
		if _, err = tx.Exec(`DELETE FROM pseudos_liberes WHERE fin_jour<=?`, jourDe(now)); err != nil {
			return err
		}
		if _, err = tx.Exec(`DELETE FROM demandes_appareil WHERE fin_jour<=?`, now.Unix()-DemandeOubliJours*jourS); err != nil {
			return err
		}
		if _, err = tx.Exec(`DELETE FROM bans_leves WHERE reste=0`); err != nil {
			return err
		}
		return s.noter(append(ids, hs...))
	})
	if err != nil {
		s.retirer(append(ids, hs...))
		return 0, err
	}
	s.vider()
	s.cpt.effaces.Store(int64(len(hs)))
	return len(hs), nil
}

// effacesTx : identifiants (16 octets) rendus par la suppression q.
func effacesTx(tx *sql.Tx, q string, args ...any) ([][16]byte, error) {
	rows, err := tx.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out [][16]byte
	for rows.Next() {
		var id []byte
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out = append(out, [16]byte(id))
	}
	return out, rows.Err()
}

// noter : file des comptes effacés (Config.Supprimes), dans la transaction qui les efface : un
// fichier vide par compte, nommé par son h en hexadécimal (16 octets tirés au hasard, jamais
// réutilisés ; aussi l'identifiant WebAuthn du compte), ou par l'id d'une identité ajoutée, rendu
// durable avant la validation.
// deploy/sauvegarder.sh les envoie, chiffrés, au stockage des sauvegardes, pour qu'une copie plus ancienne restaurée les efface
// de nouveau (README §12.5). Un échec annule l'effacement ; une validation ratée retire les
// fichiers (retirer). Limite : arrêt brutal entre la note et la validation, la file nomme un compte
// encore là, qu'une restauration effacerait ; l'ordre inverse laisserait revenir un compte effacé.
func (s *Service) noter(hs [][16]byte) error {
	if s.supprimes == "" || len(hs) == 0 {
		return nil
	}
	if err := os.Mkdir(s.supprimes, 0o700); err != nil && !errors.Is(err, fs.ErrExist) {
		return err
	}
	for _, h := range hs {
		if err := os.WriteFile(filepath.Join(s.supprimes, hex.EncodeToString(h[:])), nil, 0o600); err != nil {
			return err
		}
	}
	d, err := os.Open(s.supprimes)
	if err != nil {
		return err
	}
	defer d.Close()
	return d.Sync()
}

// effacerTx : efface le compte h (cascade) et, s'il était là, le note ; rend s'il l'a noté.
func (s *Service) effacerTx(tx *sql.Tx, h [16]byte) (bool, error) {
	r, err := tx.Exec(`DELETE FROM comptes WHERE h=?`, h[:])
	if err != nil {
		return false, err
	}
	if n, _ := r.RowsAffected(); n == 0 {
		return false, nil
	}
	return true, s.noter([][16]byte{h})
}

func (s *Service) retirer(hs [][16]byte) {
	if s.supprimes == "" {
		return
	}
	for _, h := range hs {
		os.Remove(filepath.Join(s.supprimes, hex.EncodeToString(h[:])))
	}
}
