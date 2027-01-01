package boites

import (
	"database/sql"
	"encoding/binary"
	"errors"

	"github.com/skoow/shhdrop/server/internal/store"
)

// Liens d'un groupe (conception docs/conception/specs/2027-01-01-membres-et-lien-de-groupe-design.md §2) : mêmes
// messages que le lien d'un canal (canaux.go). Un lien ne donne aucun droit sur la boîte : il laisse une demande,
// que seuls les administrateurs lisent ; personne n'entre sans la liste de l'un d'eux (Lister).
// Le secret du groupe n'est pas dans l'accueil : un administrateur le donne dans sa réponse, scellée pour qui a demandé.

const (
	// DemandesGroupe : demandes d'entrée en attente au plus ; JoursLien : durée au plus d'un lien, JoursLienUnique :
	// pour une personne. LiensGroupe : liens en cours au plus, des deux sortes.
	DemandesGroupe  = 100
	LiensGroupe     = 20
	JoursLien       = 30
	JoursLienUnique = 7
	// demandesPage : demandes rendues à la fois, comme pour un canal (64 Kio).
	demandesPage = 5
	// tailleReponseGroupe : réponse scellée d'un administrateur, la même pour tous.
	tailleReponseGroupe = 512

	poidsLien = maxBlocsCanal * tailleBlocCanal
)

// schemaLienGroupe : version 8. liens_groupe : marque (dernière donnée à une demande), empreinte du jeton du lien, fin
// (heures depuis 1970 UTC), sert une seule fois ou non, et accueil scellé ; lien sans accueil : déjà servi, il ne se
// repose pas jusqu'à sa fin ; sans lien, la ligne garde la marque et les demandes. demandes_groupe.demande : la
// demande, puis la réponse à sa place (comptée au même poids). rowid au hasard, comme partout.
const schemaLienGroupe = `
CREATE TABLE liens_groupe(
  boite BLOB PRIMARY KEY REFERENCES boites(boite) ON DELETE CASCADE,
  marque INTEGER NOT NULL DEFAULT 0 CHECK(typeof(marque)='integer' AND marque >= 0),
  lien BLOB UNIQUE CHECK(lien IS NULL OR (typeof(lien)='blob' AND length(lien)=32)),
  fin INTEGER NOT NULL DEFAULT 0 CHECK(typeof(fin)='integer' AND fin >= 0),
  seul INTEGER NOT NULL DEFAULT 0 CHECK(seul IN (0, 1)),
  accueil BLOB CHECK(accueil IS NULL OR (typeof(accueil)='blob' AND length(accueil) BETWEEN 1 AND 32768)),
  CHECK(accueil IS NULL OR lien IS NOT NULL));
CREATE TABLE demandes_groupe(
  boite BLOB NOT NULL REFERENCES liens_groupe(boite) ON DELETE CASCADE,
  l BLOB NOT NULL CHECK(typeof(l)='blob' AND length(l)=32),
  marque INTEGER NOT NULL CHECK(typeof(marque)='integer' AND marque >= 1),
  jour INTEGER NOT NULL CHECK(typeof(jour)='integer' AND jour >= 0),
  demande BLOB NOT NULL CHECK(typeof(demande)='blob' AND length(demande) IN (12288, 512)),
  PRIMARY KEY(boite, l));
CREATE UNIQUE INDEX demandes_groupe_l ON demandes_groupe(l);
CREATE INDEX demandes_groupe_jour ON demandes_groupe(jour);`

// schemaLiensPoses : liens en cours d'un groupe, plusieurs à la fois ; mêmes champs que dans liens_groupe, qui ne garde
// plus que la marque des demandes. Les colonnes vides de liens_groupe restent : deploy/bases.sh revient en arrière tant
// qu'aucune n'est retirée.
const schemaLiensPoses = `
CREATE TABLE liens_poses(
  lien BLOB PRIMARY KEY CHECK(typeof(lien)='blob' AND length(lien)=32),
  boite BLOB NOT NULL REFERENCES boites(boite) ON DELETE CASCADE,
  fin INTEGER NOT NULL CHECK(typeof(fin)='integer' AND fin >= 1),
  seul INTEGER NOT NULL CHECK(seul IN (0, 1)),
  accueil BLOB CHECK(accueil IS NULL OR (typeof(accueil)='blob' AND length(accueil) BETWEEN 1 AND 32768))) WITHOUT ROWID;
CREATE INDEX liens_poses_boite ON liens_poses(boite);
CREATE INDEX liens_poses_fin ON liens_poses(fin);
INSERT INTO liens_poses(lien, boite, fin, seul, accueil) SELECT lien, boite, fin, seul, accueil FROM liens_groupe WHERE lien IS NOT NULL AND fin >= 1;
UPDATE liens_groupe SET lien=NULL, fin=0, seul=0, accueil=NULL;`

// ouvrirGroupe : groupe de a, qui l'administre, sinon ErrBoite.
func ouvrirGroupe(q ligne, a Acces) (etat, error) {
	x, err := ouvrir(q, a)
	if err == nil && !x.administre { // une boîte à deux n'a pas d'administrateur
		err = ErrBoite
	}
	return x, err
}

// lienDeGroupe : 0x14 (LireDemandes), 0x17, 0x18, 0x1A ou 0x1B pour un groupe ; ErrBoite : ce n'en est pas un, ou aucun
// droit.
func (s *Service) lienDeGroupe(d Demande, humain func([]byte) bool) ([]byte, error) {
	a := d.acces()
	switch {
	case d.Type == DemLireCanal && len(d.Corps) > 0 && d.Corps[0] == LireDemandes:
		return s.lireDemandesGroupe(a, d.Corps)
	case d.Type == DemPoserLien:
		return nil, s.poserLienGroupe(a, d.Corps)
	case d.Type == DemRefuserDemande:
		return nil, s.repondreDemande(a, d.Corps)
	case d.Type == DemOuvrirLien:
		if len(d.Corps) == 33 && d.Corps[0] == 1 {
			return s.reponseGroupe([32]byte(d.Corps[1:]))
		}
		if len(d.Corps) != 32 {
			return nil, ErrRequete
		}
		_, accueil, err := s.groupeParLien(s.lecture, [32]byte(d.Corps))
		return accueil, err
	case d.Type == DemDemanderEntree:
		return nil, s.demanderGroupe(d.Corps, humain)
	}
	return nil, ErrBoite
}

// poserLienGroupe : 0 ‖ empreintes des liens gardés 32 × n : les autres sont supprimés ; ou 1 ‖ empreinte du jeton du
// lien 32 ‖ fin u32 ‖ seul u8 (1 : pour une personne) ‖ accueil : lien posé, ou son accueil refait. Un lien qui a servi
// reste mort, retiré de la liste et reposé compris. Les demandes déjà là restent. Refus : ErrRequete (LiensGroupe
// autres liens en cours compris).
func (s *Service) poserLienGroupe(a Acces, corps []byte) error {
	c := champs{b: corps}
	faire := s.poserUnLien
	if c.u8() == 0 {
		faire = s.garderLiens
	}
	_, id := deriver(a.Ecriture)
	return s.peser(id, func(tx *store.Tx) error {
		if _, err := ouvrirGroupe(tx, a); err != nil {
			return err
		}
		// Après la vérification du droit : ce corps est peut-être celui d'un canal.
		if c.court {
			return ErrRequete
		}
		return faire(tx, id, c)
	})
}

func (s *Service) garderLiens(tx *store.Tx, id [16]byte, c champs) error {
	if len(c.b)%32 != 0 || len(c.b) > LiensGroupe*32 {
		return ErrRequete
	}
	_, err := tx.Exec(`DELETE FROM liens_poses WHERE boite=?1 AND accueil IS NOT NULL
		AND lien NOT IN (WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i+1 FROM n WHERE i<?3) SELECT coalesce(substr(?2, i*32+1, 32), x'') FROM n)`, id[:], c.b, LiensGroupe)
	return err
}

func (s *Service) poserUnLien(tx *store.Tx, id [16]byte, c champs) error {
	lien, fin, seul := c.pris(32), c.u32(), int64(c.u8())
	accueil, h, jours := c.b, s.heure(), int64(JoursLien)
	if seul == 1 {
		jours = JoursLienUnique
	}
	if c.court || seul > 1 || !blocs(accueil) || fin <= h || fin > h+jours*24+1 {
		return ErrRequete
	}
	var refus bool
	if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM liens_poses WHERE lien=?1 AND boite<>?2) OR EXISTS(SELECT 1 FROM canaux WHERE lien=?1)
		OR (SELECT count(*) FROM liens_poses WHERE boite=?2 AND lien<>?1 AND fin>?3 AND accueil IS NOT NULL)>=?4`, lien, id[:], h, LiensGroupe).Scan(&refus); err != nil {
		return err
	}
	if refus {
		return ErrRequete
	}
	_, err := tx.Exec(`INSERT INTO liens_poses(lien, boite, fin, seul, accueil) VALUES(?,?,?,?,?)
		ON CONFLICT(lien) DO UPDATE SET fin=excluded.fin, seul=excluded.seul, accueil=excluded.accueil WHERE accueil IS NOT NULL`, lien, id[:], fin, seul, accueil)
	return err
}

// groupeParLien : groupe d'un lien en cours.
func (s *Service) groupeParLien(q ligne, jeton [32]byte) (id, accueil []byte, err error) {
	h := empreinteLien(jeton)
	err = q.QueryRow(`SELECT boite, accueil FROM liens_poses WHERE lien=? AND fin>? AND accueil IS NOT NULL`, h[:], s.heure()).Scan(&id, &accueil)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrBoite
	}
	return id, accueil, err
}

// demanderGroupe : jeton du lien 32 ‖ empreinte du jeton d'accès 32 ‖ demande ‖ taille de la preuve u16 ‖ preuve
// anti-robot ‖ jeton de demande. Refus : ErrBoite (lien inconnu, fini ou déjà servi) ; ErrRequete (déjà membre) ;
// ErrDemandes (DemandesGroupe en attente) ; ErrReessayer (preuve refusée) ; ErrJeton. Un lien pour une personne sert à
// la première demande gardée, même refusée ensuite : des deux qui arrivent ensemble, la seconde ne le trouve plus dans
// sa transaction.
func (s *Service) demanderGroupe(corps []byte, humain func([]byte) bool) error {
	c := champs{b: corps}
	lien, l, demande := c.cle(), c.cle(), c.pris(tailleDemandeCanal)
	if c.court {
		return ErrRequete
	}
	var id []byte
	place := func(q ligne) (err error) {
		if id, _, err = s.groupeParLien(q, lien); err != nil {
			return err
		}
		var membre bool // ou empreinte déjà prise dans un autre groupe
		var n int
		if err := q.QueryRow(`SELECT EXISTS(SELECT 1 FROM lecteurs WHERE boite=?1 AND l=?2) OR EXISTS(SELECT 1 FROM demandes_groupe WHERE l=?2 AND boite<>?1),
			(SELECT count(*) FROM demandes_groupe WHERE boite=?1 AND l<>?2 AND length(demande)=?3)`, id, l[:], tailleDemandeCanal).Scan(&membre, &n); err != nil {
			return err
		}
		switch {
		case membre:
			return ErrRequete
		case n >= DemandesGroupe:
			return ErrDemandes
		}
		return nil
	}
	if err := place(s.lecture); err != nil {
		return err
	}
	preuve := c.pris(c.u16())
	if c.court {
		return ErrRequete
	}
	if humain == nil || !humain(preuve) {
		return ErrReessayer
	}
	if err := s.depenser(c.b); err != nil {
		return err
	}
	return s.peser([16]byte(id), func(tx *store.Tx) error {
		if err := place(tx); err != nil {
			return err
		}
		var m int64
		if err := tx.QueryRow(`INSERT INTO liens_groupe(rowid, boite, marque) VALUES(random(),?,1)
			ON CONFLICT(boite) DO UPDATE SET marque=marque+1 RETURNING marque`, id).Scan(&m); err != nil {
			return err
		}
		h := empreinteLien(lien)
		if _, err := tx.Exec(`UPDATE liens_poses SET accueil=NULL WHERE lien=? AND seul=1`, h[:]); err != nil {
			return err
		}
		_, err := tx.Exec(`INSERT INTO demandes_groupe(rowid, boite, l, marque, jour, demande) VALUES(random(),?,?,?,?,?)
			ON CONFLICT(boite, l) DO UPDATE SET marque=excluded.marque, jour=excluded.jour, demande=excluded.demande`, id, l[:], m, s.jour(), demande)
		return err
	})
}

// lireDemandesGroupe : LireDemandes u8 ‖ marque u64 → demandes de marque plus grande : marque u64 ‖ empreinte 32 ‖
// demande.
func (s *Service) lireDemandesGroupe(a Acces, corps []byte) ([]byte, error) {
	c := champs{b: corps[1:]}
	apres := int64(min(c.u64(), EpoqueMax))
	if !c.fini() {
		return nil, ErrRequete
	}
	x, err := ouvrirGroupe(s.lecture, a)
	if err != nil {
		return nil, err
	}
	rows, err := s.lecture.Query(`SELECT marque, l, demande FROM demandes_groupe WHERE boite=? AND marque>? AND length(demande)=? ORDER BY marque LIMIT ?`, x.id[:], apres, tailleDemandeCanal, demandesPage)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []byte
	for rows.Next() {
		var marque uint64
		var l, demande []byte
		if err := rows.Scan(&marque, &l, &demande); err != nil {
			return nil, err
		}
		out = append(append(binary.BigEndian.AppendUint64(out, marque), l...), demande...)
	}
	return out, rows.Err()
}

// repondreDemande : empreinte 32 : refusée, effacée ; suivie de la réponse scellée, qui prend la place de la demande :
// acceptée, seulement une fois l'empreinte dans la liste (Lister), donc jamais avant que la personne puisse entrer.
func (s *Service) repondreDemande(a Acces, corps []byte) error {
	if len(corps) != 32 && len(corps) != 32+tailleReponseGroupe {
		return ErrRequete
	}
	l, reponse := corps[:32], corps[32:]
	_, id := deriver(a.Ecriture)
	return s.peser(id, func(tx *store.Tx) error {
		if _, err := ouvrirGroupe(tx, a); err != nil {
			return err
		}
		if len(reponse) == 0 {
			_, err := demandeFinie(tx, id, l)
			return err
		}
		r, err := tx.Exec(`UPDATE demandes_groupe SET demande=?1, jour=?2 WHERE boite=?3 AND l=?4
			AND EXISTS(SELECT 1 FROM lecteurs WHERE boite=?3 AND l=?4)`, reponse, s.jour(), id[:], l)
		return touche(r, err, ErrRequete)
	})
}

// reponseGroupe : la réponse à qui a demandé avec ce jeton d'accès, vide tant qu'elle attend ; ErrBoite : refusée,
// échue, ou déjà entré.
func (s *Service) reponseGroupe(jeton [32]byte) ([]byte, error) {
	l := lecteur(jeton)
	var o []byte
	err := s.lecture.QueryRow(`SELECT CASE WHEN length(demande)=? THEN demande ELSE x'' END FROM demandes_groupe WHERE l=?`, tailleReponseGroupe, l[:]).Scan(&o)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrBoite
	}
	return o, err
}

// demandeFinie : demande de l effacée (refusée, ou entré) ; rend ses octets.
func demandeFinie(tx *store.Tx, id [16]byte, l []byte) (int64, error) {
	r, err := tx.Exec(`DELETE FROM demandes_groupe WHERE boite=? AND l=?`, id[:], l)
	if err != nil {
		return 0, err
	}
	n, err := r.RowsAffected()
	return n * tailleDemandeCanal, err
}

// purgerLiensGroupe : demandes de JoursDemande jours, liens finis ; rend les octets comptés.
func purgerLiensGroupe(tx *store.Tx, jour, heure int64) (int64, error) {
	r, err := tx.Exec(`DELETE FROM demandes_groupe WHERE jour<=?`, jour-JoursDemande)
	if err != nil {
		return 0, err
	}
	n, err := r.RowsAffected()
	if err != nil {
		return 0, err
	}
	r, err = tx.Exec(`DELETE FROM liens_poses WHERE fin<=?`, heure)
	if err != nil {
		return 0, err
	}
	liens, err := r.RowsAffected()
	return n*tailleDemandeCanal + liens*poidsLien, err
}
