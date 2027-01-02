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

// Suppression et effacements : on supprime ce dont la personne est l'auteur ou l'admin.

// Supprimer (session récente ; depuis le site, geste grave : attentes.go) : efface
// dans une transaction la ligne du compte (empreinte du pseudo, v_r, Env_r, deux coffres), ses
// passkeys (clés publiques, enveloppes), ses sessions, son entrée d'annuaire, ses KeyPackages et ses
// demandes de contact (cascade), et le note dans la file des comptes effacés (noter) ; son pseudo
// reste pris PseudoGardeJours jours ; WAL vidé ensuite. Rien ne se défait.
func (s *Service) Supprimer(c Courante) error {
	if !c.Recente {
		return ErrRecent
	}
	return s.supprimer(c.H, func(tx *sql.Tx) error {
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

// supprimer : avant, puis le compte h est effacé, dans la même transaction ; son téléphone doit tout effacer, même s'il l'a demandé lui-même :
// il a pu s'arrêter avant d'avoir fini.
func (s *Service) supprimer(h [16]byte, avant func(*sql.Tx) error) error {
	var app, site [32]byte
	var note bool
	err := s.tx(func(tx *sql.Tx) error {
		err := avant(tx)
		if err != nil {
			return err
		}
		if app, err = ordonnerTx(tx, h, true); err != nil {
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

// effacerLot : lignes au plus par transaction d'Effacer, qui retient les autres écritures (≈ 50 ms avec 100 000 comptes).
const effacerLot = 50

const sqlClesPerimees = `UPDATE annuaire SET cle_recherche=NULL, pseudo_affiche=NULL, canon=NULL WHERE id IN
	(SELECT id FROM annuaire WHERE jour_cle<? AND canon IS NOT NULL LIMIT ?)`

// SQLRendrePermis : les permis encore valables des identités choisies par la sous-requête, à rendre à qui tient leur
// boîte (annuaire.RendrePermis). Une identité bloquée n'en rend aucun : la supprimer n'efface pas le blocage. ?1 :
// exercice en cours ; ?2 : maintenant.
const SQLRendrePermis = `INSERT OR IGNORE INTO permis_rendus(boite, exercice, jetable)
	SELECT a.boite, x.e, a.jetable FROM annuaire a JOIN (SELECT ?1 AS e UNION ALL SELECT ?1 + 1) x ON x.e <= a.exercice
	WHERE NOT EXISTS (SELECT 1 FROM blocages b WHERE b.id=a.id AND b.niveau>0 AND b.etat NOT IN (2, 4) AND b.fin>?2) AND a.id IN `

// Exercice : celui de l'instant t.
func Exercice(t time.Time) int64 { return t.Unix() / (JoursExercice * jourS) }

// crochetEffacer : tests seulement (après chaque transaction d'Effacer) ; nil en production.
var crochetEffacer func()

// Effacer : passe quotidienne (janitor), par lots : comptes sans usage depuis 13 mois ou bloqués par un bannissement
// depuis BlocageJours jours pleins (leurs passkeys et sessions partent par cascade ; notés dans la file des comptes
// effacés ; le pseudo d'un inactif est gardé PseudoGardeJours jours, et son téléphone
// l'apprendra : ErrDisparu), identités ajoutées échues (avec KeyPackages et demandes ; notées, pseudo gardé de même,
// permis à rendre), pseudos libérés et sessions échus, demandes de contact de plus de DemandesJours jours, levées épuisées ; WAL vidé ensuite. Rend le nombre de comptes effacés, sans aucun identifiant.
func (s *Service) Effacer(now time.Time) (int, error) {
	defer s.vider()
	seuil := time.Unix(moisDe(now), 0).UTC().AddDate(0, -moisInactif, 0).Unix()
	j := jourDe(now)
	const (
		inactifs = ` FROM comptes WHERE vu_mois<=? ORDER BY vu_mois, rowid LIMIT ?`
		echues   = ` FROM annuaire WHERE efface_jour<=? ORDER BY efface_jour, id LIMIT ?`
	)
	comptes := 0
	for _, l := range []struct {
		// garder : pseudos des lignes effacées ; vide : aucun.
		garder, effacer string
		avant           int64
		// permis : à rendre ; disparu : le téléphone l'apprend (ErrDisparu).
		compte, permis, disparu bool
	}{
		{`SELECT p_exact, ?` + inactifs, `DELETE FROM comptes WHERE rowid IN (SELECT rowid` + inactifs + `) RETURNING h`, seuil, true, false, true},
		{"", `DELETE FROM comptes WHERE h IN (SELECT h FROM bannis WHERE ` + finBlocage + ` LIMIT ?) RETURNING h`, jourDebutEchu(now), true, false, false},
		{`SELECT p_exact, ?` + echues, `DELETE FROM annuaire WHERE id IN (SELECT id` + echues + `) RETURNING id`, j, false, true, false},
	} {
		for n := effacerLot; n == effacerLot; {
			var hs [][16]byte
			err := s.tx(func(tx *sql.Tx) error {
				if l.garder != "" {
					if _, err := tx.Exec(`INSERT OR REPLACE INTO pseudos_liberes(p_exact, fin_jour) `+l.garder, finGarde(now), l.avant, effacerLot); err != nil {
						return err
					}
				}
				if l.disparu {
					if _, err := tx.Exec(`INSERT OR IGNORE INTO a_effacer(t_v, supprime, lots) SELECT t_v, 2, 0 FROM appareils
						WHERE t_v IS NOT NULL AND h NOT IN (SELECT h FROM bannis WHERE h IS NOT NULL) AND h IN (SELECT h`+inactifs+`)`, l.avant, effacerLot); err != nil {
						return err
					}
				}
				if l.permis {
					if _, err := tx.Exec(SQLRendrePermis+`(SELECT id`+echues+`)`, Exercice(now), now.Unix(), l.avant, effacerLot); err != nil {
						return err
					}
				}
				var err error
				if hs, err = effacesTx(tx, l.effacer, l.avant, effacerLot); err != nil {
					return err
				}
				return s.noter(hs)
			})
			if err != nil {
				s.retirer(hs)
				return comptes, err
			}
			if n = len(hs); l.compte {
				comptes += n
				s.cpt.tousEffaces.Add(int64(n))
			}
			if crochetEffacer != nil {
				crochetEffacer()
			}
		}
	}
	for _, l := range []struct {
		q     string
		avant int64
	}{
		// Clé de demandes périmée : introuvable, donc plus suggérée ni en clair ; l'app qui revient republie tout.
		{sqlClesPerimees, j - clePerimeeJours*jourS},
		// Identité endormie : plus suggérée ; l'app qui la réveille réécrit son entrée.
		{`UPDATE annuaire SET pseudo_affiche=NULL, canon=NULL WHERE id IN (SELECT id FROM annuaire WHERE fin_jour<=? AND canon IS NOT NULL LIMIT ?)`, j},
		{`DELETE FROM permis_rendus WHERE (boite, exercice) IN (SELECT boite, exercice FROM permis_rendus WHERE exercice<? LIMIT ?)`, Exercice(now)},
		{`DELETE FROM sessions WHERE t_v IN (SELECT t_v FROM sessions WHERE expire_jour<=? LIMIT ?)`, now.Unix()},
		{`DELETE FROM demandes WHERE (boite, jour, n) IN (SELECT boite, jour, n FROM demandes WHERE jour<=? LIMIT ?)`, j - DemandesJours*jourS},
		{`DELETE FROM pseudos_liberes WHERE p_exact IN (SELECT p_exact FROM pseudos_liberes WHERE fin_jour<=? LIMIT ?)`, j},
		{`DELETE FROM bans_leves WHERE id IN (SELECT id FROM bans_leves WHERE reste<=? LIMIT ?)`, 0},
	} {
		for n := int64(effacerLot); n == effacerLot; {
			r, err := s.db.Exec(l.q, l.avant, effacerLot)
			if err != nil {
				return comptes, err
			}
			if n, err = r.RowsAffected(); err != nil {
				return comptes, err
			}
			if crochetEffacer != nil {
				crochetEffacer()
			}
		}
	}
	return comptes, nil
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

// noter : file des comptes effacés (Config.Supprimes), dans la transaction qui les efface : un fichier vide par
// compte, nommé par son h en hexadécimal (16 octets aléatoires, jamais réutilisés ; aussi son identifiant WebAuthn),
// ou par l'id d'une identité ajoutée, rendu durable avant la validation. deploy/sauvegarder.sh les envoie, chiffrés,
// au stockage des sauvegardes, pour qu'une copie plus ancienne restaurée les efface de nouveau (README §12.5). Un
// échec annule l'effacement ; une validation ratée retire les fichiers (retirer). Limite : un arrêt brutal entre la
// note et la validation laisse dans la file un compte encore là, qu'une restauration effacerait ; l'ordre inverse
// laisserait revenir un compte effacé.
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
