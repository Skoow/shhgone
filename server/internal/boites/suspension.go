package boites

import (
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"

	"github.com/skoow/shhdrop/server/internal/lecture"
	"github.com/skoow/shhdrop/server/internal/store"
)

// Canal dont une publication est signalée sans que son auteur se laisse trouver (bloc faux, compte effacé) : plus rien
// ne s'y publie avant la décision du propriétaire. Conception docs/conception/specs/2027-01-01-canaux-design.md, «
// Signalement ».

// OuvrirAuteurs : clé publique du serveur (HPKE) donnée aux administrateurs, vers qui leurs apps scellent le bloc de
// l'auteur.
func (s *Service) OuvrirAuteurs(cle []byte) { s.cleAuteurs = cle }

// SuspendreCanal : canal où la clé cle publie, et texte scellé du signalement de cette publication (son empreinte).
// Déjà signalée, ou déjà jugée, ou clé d'aucun canal (fermé, administrateur parti depuis longtemps) : rien ne change.
func (s *Service) SuspendreCanal(cle, publication [32]byte, motif uint8, texte []byte) error {
	var id []byte
	err := s.lecture.QueryRow(`SELECT boite FROM cles_canal WHERE cle=?`, cle[:]).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	return s.peser([16]byte(id), func(tx *store.Tx) error {
		r, err := tx.Exec(`INSERT OR IGNORE INTO signales_canal(rowid, publication, boite, jour, motif, texte) SELECT random(),?1,?2,?3,?4,?5
			WHERE (SELECT count(*) FROM signales_canal WHERE boite=?2 AND texte IS NOT NULL) < ?6`, publication[:], id, s.jour(), motif, texte, TextesCanalMax)
		if err != nil {
			return err
		}
		if n, err := r.RowsAffected(); err != nil || n == 0 {
			return err
		}
		_, err = tx.Exec(`UPDATE canaux SET suspendu=1 WHERE boite=?`, id)
		return err
	})
}

// CanalSuspendu : une ligne de la file du propriétaire. B : boîte du canal, seul nom que le serveur lui connaisse.
type CanalSuspendu struct {
	B       string `json:"b"` // base64url
	Membres int    `json:"membres"`
	Depuis  int64  `json:"depuis"` // secondes Unix, à minuit
	Motifs  []int  `json:"motifs"` // un par publication signalée
}

// CanauxSuspendus : combien attendent une décision.
func (s *Service) CanauxSuspendus() (n int, err error) {
	err = s.lecture.QueryRow(`SELECT count(*) FROM canaux WHERE suspendu=1`).Scan(&n)
	return n, err
}

// canauxMax : lignes rendues au plus par CanauxADecider.
const canauxMax = 50

// CanauxADecider : les premiers, du plus ancien au plus récent.
func (s *Service) CanauxADecider() ([]CanalSuspendu, error) {
	rows, err := s.lecture.Query(`SELECT c.boite, (SELECT count(*) FROM lecteurs l WHERE l.boite=c.boite), min(x.jour)*86400 j, json_group_array(x.motif)
		FROM canaux c JOIN signales_canal x ON x.boite=c.boite AND x.texte IS NOT NULL WHERE c.suspendu=1
		GROUP BY c.boite ORDER BY j, c.boite LIMIT ?`, canauxMax)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []CanalSuspendu{}
	for rows.Next() {
		var c CanalSuspendu
		var b, motifs []byte
		if err := rows.Scan(&b, &c.Membres, &c.Depuis, &motifs); err != nil {
			return nil, err
		}
		c.B = base64.RawURLEncoding.EncodeToString(b)
		if err := json.Unmarshal(motifs, &c.Motifs); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

// TextesCanal : textes scellés des signalements du canal, pour le programme du propriétaire. Canal déjà jugé ou fermé :
// ErrBoite.
func (s *Service) TextesCanal(boite [16]byte) (lecture.Dossier, error) {
	d := lecture.Dossier{Version: lecture.VersionDossier, Textes: []lecture.Texte{}}
	rows, err := s.lecture.Query(`SELECT motif, jour, texte FROM signales_canal WHERE boite=? AND texte IS NOT NULL ORDER BY jour DESC, publication`, boite[:])
	if err != nil {
		return d, err
	}
	defer rows.Close()
	for rows.Next() {
		var t lecture.Texte
		if err := rows.Scan(&t.Motif, &t.Jour, &t.Scelle); err != nil {
			return d, err
		}
		d.Textes = append(d.Textes, t)
	}
	if err := rows.Err(); err != nil || len(d.Textes) > 0 {
		return d, err
	}
	return d, ErrBoite
}

// TrancherCanal : fermé, ou rendu à ses administrateurs ; les textes s'effacent, et les publications jugées ne le
// suspendent plus. Pas suspendu : ErrBoite.
func (s *Service) TrancherCanal(boite [16]byte, fermer bool) error {
	if fermer {
		var l []byte
		err := s.lecture.QueryRow(`SELECT l FROM lecteurs JOIN canaux USING(boite) WHERE boite=? AND administre AND suspendu=1 LIMIT 1`, boite[:]).Scan(&l)
		if errors.Is(err, sql.ErrNoRows) {
			return ErrBoite
		}
		if err != nil {
			return err
		}
		return s.fermerPrevenir(boite, [32]byte(l))
	}
	return s.peser(boite, func(tx *store.Tx) error {
		r, err := tx.Exec(`UPDATE canaux SET suspendu=0 WHERE boite=? AND suspendu=1`, boite[:])
		if err := touche(r, err, ErrBoite); err != nil {
			return err
		}
		_, err = tx.Exec(`UPDATE signales_canal SET texte=NULL WHERE boite=?`, boite[:])
		return err
	})
}
