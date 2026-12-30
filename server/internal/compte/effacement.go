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

// Supprimer (session récente ; depuis le site, geste grave : attentes.go) : efface
// dans une transaction la ligne du compte (empreinte du pseudo, v_r, Env_r, deux coffres), ses
// passkeys (clés publiques, enveloppes), ses sessions, son entrée d'annuaire, ses KeyPackages et ses
// demandes de contact (cascade), et le note dans la file des comptes effacés (noter) ; son pseudo
// reste pris PseudoGardeJours jours ; WAL vidé ensuite. Rien ne se défait.
func (s *Service) Supprimer(c Courante) error {
	if !c.Recente {
		return ErrRecent
	}
	return s.supprimer(c.H, c.Site, func(tx *sql.Tx) error {
		if err := SessionOuverte(tx, c); err != nil {
			return err
		}
		attend, err := s.attend(tx, c, s.now())
		if err == nil && attend {
			err = ErrAttente
		}
		return err
	})
}

// supprimer : avant, puis le compte h est effacé, dans la même transaction ; ordre : son téléphone doit tout effacer (dans l'app, c'est elle
// qui supprime, et qui efface).
func (s *Service) supprimer(h [16]byte, ordre bool, avant func(*sql.Tx) error) error {
	var app, site [32]byte
	var note bool
	err := s.tx(func(tx *sql.Tx) error {
		err := avant(tx)
		if err != nil {
			return err
		}
		if ordre {
			if app, err = ordonnerTx(tx, h); err != nil {
				return err
			}
		} else if app, err = fermerSessionTx(tx, h, false); err != nil {
			return err
		}
		if site, err = fermerSessionTx(tx, h, true); err != nil {
			return err
		}
		if err := libererPseudoTx(tx, s.now(), h); err != nil {
			return err
		}
		note, err = s.effacerTx(tx, h)
		return err
	})
	if err != nil {
		if note {
			s.retirer([][16]byte{h})
		}
		return err
	}
	s.act.oublier(app)
	if site != ([32]byte{}) {
		s.act.fermer(site, s.now(), ErrSupprime)
	}
	s.oublierDefisDe(h)
	s.vider()
	s.cpt.tousEffaces.Add(1)
	s.cpt.suppressions.Add(1)
	return nil
}

// moisInactif : un compte est effacé au début du 14e mois qui suit le mois de son dernier
// usage (vu_mois, au mois) : jamais avant 13 mois pleins sans connexion, au plus 14.
const moisInactif = 14

// clePerimeeJours : au-delà, la recherche ne rend plus une entrée (annuaire.ValiditeCleJours et
// ToleranceJours).
const clePerimeeJours = 31

// Effacer : passe quotidienne (janitor) : comptes sans usage depuis 13 mois ou bloqués par un
// bannissement depuis BlocageJours jours pleins (et leurs
// passkeys et sessions, par cascade ; notés dans la file des comptes effacés ; le pseudo
// d'un inactif gardé PseudoGardeJours jours), identités ajoutées échues (avec leurs KeyPackages et
// leurs demandes ; notées et leur pseudo gardé de même), pseudos libérés échus, sessions échues,
// demandes de contact déposées depuis DemandesJours jours, levées épuisées ; WAL vidé ensuite. Rend le nombre de comptes effacés (aucun identifiant n'en
// sort).
func (s *Service) Effacer(now time.Time) (int, error) {
	seuil := time.Unix(moisDe(now), 0).UTC().AddDate(0, -moisInactif, 0).Unix()
	var hs, ids [][16]byte
	err := s.tx(func(tx *sql.Tx) error {
		if _, err := tx.Exec(`INSERT OR REPLACE INTO pseudos_liberes(p_exact, fin_jour) SELECT p_exact, ? FROM comptes WHERE vu_mois<=?`,
			finGarde(now), seuil); err != nil {
			return err
		}
		var err error
		if hs, err = effacesTx(tx, `DELETE FROM comptes WHERE vu_mois<=? OR h IN (SELECT h FROM bannis WHERE `+finBlocage+`) RETURNING h`,
			seuil, jourDebutEchu(now)); err != nil {
			return err
		}
		if _, err = tx.Exec(`INSERT OR REPLACE INTO pseudos_liberes(p_exact, fin_jour) SELECT p_exact, ? FROM annuaire WHERE fin_jour<=?`,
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
	s.cpt.tousEffaces.Add(int64(len(hs)))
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
