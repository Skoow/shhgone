package annuaire

import (
	"crypto/rand"
	"database/sql"
	"errors"
	"sync"
	"syscall"

	"github.com/skoow/shhdrop/server/internal/blob"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/segments"
)

// Photos jointes à un signalement, à un message « Nous contacter » ou à la contestation d'un Moment (conception
// docs/conception/specs/2026-12-31-blocages-design.md §9) : chiffrées par
// l'app, leurs clés dans le texte scellé vers le propriétaire. Un fichier par signalement, un emplacement fixe par
// photo.

const (
	// PhotosMax : photos d'un signalement au plus.
	PhotosMax = 3
	// morceauxPhoto : palier d'une photo (engine/core/src/format.rs) : 960 Kio de JPEG au plus, toujours la même taille
	// envoyée.
	morceauxPhoto = 16
)

var taillePhoto = segments.TotalSize(morceauxPhoto)

type photos struct {
	st   *blob.Store
	gele func() bool
	max  int64
	mu   sync.Mutex // une création ou un ménage à la fois, comme moments.placeMu
}

// OuvrirPhotos : photos des signalements dans st, max octets au plus ; gele : plus aucune photo prise. À appeler avant
// de servir, même signalements fermés, pour effacer celles déjà gardées.
func (s *Service) OuvrirPhotos(st *blob.Store, max int64, gele func() bool) error {
	s.pho.st, s.pho.max, s.pho.gele = st, max, gele
	return s.PurgerPhotos()
}

// numeroPhotos : numéro tiré pour n photos, max octets au plus en tout ; zéro : aucune, en pause ou plus de place.
// s.pho.mu est tenu.
func (s *Service) numeroPhotos(n uint8, max int64) (p [16]byte, err error) {
	if n == 0 || s.pho.gele() {
		return p, nil
	}
	pris, err := s.pho.st.UsedBytes()
	if err == nil && pris+int64(n)*taillePhoto <= max {
		rand.Read(p[:])
	}
	return p, err
}

// reserverPhotos : la place du numéro p ; faux : le disque est plein, le texte reste sans photos.
func (s *Service) reserverPhotos(p [16]byte, n uint8) (bool, error) {
	err := s.pho.st.Reserve(nomMoment(p[:]), int64(n)*taillePhoto)
	if err == nil {
		return true, nil
	}
	derr := s.sansPhotos(p[:])
	if errors.Is(err, blob.ErrNoAllocate) || errors.Is(err, syscall.ENOSPC) || errors.Is(err, syscall.EDQUOT) {
		err = nil
	}
	return false, errors.Join(err, derr)
}

const sqlPhotos = `SELECT nb_photos, recues FROM signalements WHERE photos=?1 UNION ALL SELECT 1, recue FROM captures WHERE p=?1`

func (s *Service) sansPhotos(p []byte) error {
	_, err1 := s.db.Exec(`UPDATE signalements SET photos=NULL WHERE photos=?`, p)
	_, err2 := s.db.Exec(`DELETE FROM captures WHERE p=?`, p)
	return errors.Join(err1, err2)
}

// RecevoirPhoto : photo n du numéro p. Déjà reçue, signalement pas gardé ou effacé, photo pas annoncée : octets
// jetés, même réponse. Refus : segments.ErrBadRequest.
func (s *Service) RecevoirPhoto(p [16]byte, n int, corps []byte) error {
	if n < 0 || n >= PhotosMax || int64(len(corps)) != taillePhoto {
		return segments.ErrBadRequest
	}
	var nb, recues int
	err := s.lecture.QueryRow(sqlPhotos, p[:]).Scan(&nb, &recues)
	if errors.Is(err, sql.ErrNoRows) || err == nil && (n >= nb || recues&(1<<n) != 0) {
		return nil
	}
	if err != nil {
		return err
	}
	if err := s.pho.st.WriteAtSync(nomMoment(p[:]), int64(n)*taillePhoto, corps); err != nil {
		return err
	}
	r, err := s.db.Exec(`UPDATE signalements SET recues=recues|? WHERE photos=?`, 1<<n, p[:])
	if err != nil {
		return err
	}
	if k, err := r.RowsAffected(); err != nil || k > 0 {
		return err
	}
	_, err = s.db.Exec(`UPDATE captures SET recue=1 WHERE p=?`, p[:])
	return err
}

// PhotoSignalee : photo n du numéro p, encore chiffrée, pour le propriétaire. À fermer. Refus : compte.ErrEtape.
func (s *Service) PhotoSignalee(p [16]byte, n int) (*blob.Section, error) {
	var nb, recues int
	if err := s.lecture.QueryRow(sqlPhotos, p[:]).Scan(&nb, &recues); err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	if n < 0 || n >= PhotosMax || recues&(1<<n) == 0 {
		return nil, compte.ErrEtape
	}
	return s.pho.st.Open(nomMoment(p[:]), int64(n)*taillePhoto, taillePhoto)
}

// PurgerPhotos (chaque minute) : photos sans texte, textes sans fichier, place réservée la veille et jamais
// remplie.
func (s *Service) PurgerPhotos() error {
	s.pho.mu.Lock()
	defer s.pho.mu.Unlock()
	for _, q := range []string{`UPDATE signalements SET photos=NULL WHERE photos IS NOT NULL AND recues=0 AND jour<?`, `DELETE FROM captures WHERE recue=0 AND jour<?`} {
		if _, err := s.db.Exec(q, int64(s.jour())*jourS-jourS); err != nil {
			return err
		}
	}
	_, err := s.rapprocher(s.pho.st, func(nom string) { _ = s.pho.st.Delete(nom) },
		`SELECT photos FROM signalements WHERE photos IS NOT NULL UNION ALL SELECT p FROM captures`, s.sansPhotos)
	return err
}

// rapprocher : efface de st les fichiers sans ligne dans la requête lignesDe, retire par retirer les lignes sans
// fichier, et remet les dates à zéro. Rend les noms qui restent.
func (s *Service) rapprocher(st *blob.Store, effacer func(nom string), lignesDe string, retirer func([]byte) error) (map[string]bool, error) {
	noms, err := st.List()
	if err != nil {
		return nil, err
	}
	present := make(map[string]bool, len(noms))
	for _, nom := range noms {
		present[nom] = true
	}
	connus := map[string]bool{}
	var vides [][]byte
	if err := lignes(s.lecture, func(r *sql.Rows) error {
		var m []byte
		err := r.Scan(&m)
		if connus[nomMoment(m)] = true; !present[nomMoment(m)] {
			vides = append(vides, m)
		}
		return err
	}, lignesDe); err != nil {
		return nil, err
	}
	for _, m := range vides {
		if err := retirer(m); err != nil {
			return nil, err
		}
	}
	for _, nom := range noms {
		if !connus[nom] {
			effacer(nom)
		}
	}
	return connus, st.ScrubTimes()
}
