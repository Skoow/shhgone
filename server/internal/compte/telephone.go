package compte

import (
	"cmp"
	"errors"
	"net/netip"
	"time"

	"github.com/skoow/shhdrop/server/internal/attestation"
	"github.com/skoow/shhdrop/server/internal/telephone"
)

// Bannir le téléphone (D42-208, conception 2026-12-25-attestation-design.md §7) : Apple ou Google garde
// une marque sur le téléphone, lue à la création d'un compte et à chaque attestation. Le serveur ne reçoit aucun identifiant
// de téléphone et ne garde que le nombre de téléphones marqués par bannissement.

// ErrTelephoneBanni : téléphone marqué, aucun compte ne s'y crée ni ne s'y ouvre.
var ErrTelephoneBanni = errors.New("telephone_banni")

func (s *Service) telephoneActif() bool {
	return s.att != nil && s.att.Exigee && s.att.Telephone != nil
}

// telephoneAdmis : ErrTelephoneBanni si le téléphone de la preuve p, déjà vérifiée, est marqué, sauf si
// p.Levee permet d'effacer la marque. Apple ou Google en panne : ErrBusy, on n'accorde rien sans réponse.
func (s *Service) telephoneAdmis(p *attestation.Preuve, vu bool, now time.Time) error {
	if !s.telephoneActif() {
		return nil
	}
	banni, err := s.att.Telephone.Banni(*p, vu, now)
	if err != nil {
		return s.erreurTelephone(err)
	}
	if !banni {
		return nil
	}
	id, ok := lireIDBan(p.Levee)
	if !ok {
		return ErrTelephoneBanni
	}
	r, err := s.db.Exec(`UPDATE bans_leves SET reste=reste-1 WHERE id=? AND reste>0`, id[:])
	if err != nil {
		return err
	}
	if n, err := r.RowsAffected(); err != nil || n == 0 {
		return cmp.Or(err, ErrTelephoneBanni)
	}
	if err := s.att.Telephone.Marquer(*p, false, now); err != nil {
		_, e := s.db.Exec(`UPDATE bans_leves SET reste=reste+1 WHERE id=?`, id[:])
		return cmp.Or(e, s.erreurTelephone(err))
	}
	return nil
}

func (s *Service) erreurTelephone(err error) error {
	switch err {
	case telephone.ErrAbsent:
		return ErrAttestationRequise
	case telephone.ErrIndisponible:
		s.cpt.telPannes.Add(1)
		return ErrBusy
	}
	return err
}

// offrirMarque : err, avec le jeton de MarquerTelephone si c'est ErrBanni. Donné seulement ici, après une
// signature ou une clé de récupération vérifiée : personne ne fait marquer un téléphone sans compte banni.
func (s *Service) offrirMarque(err error, ip netip.Addr, now time.Time) error {
	var ban ErrBanni
	if !s.telephoneActif() || !errors.As(err, &ban) {
		return err
	}
	id, _ := lireIDBan(ban.ID)
	s.mu.Lock()
	defer s.mu.Unlock()
	// Plus de place : le bannissement est dit quand même, sans jeton.
	ban.Jeton, _ = s.nouvelleEtapeLocked(&etape{sorte: etapeBanni, ban: id, bloc: s.blocIP(ip)}, now)
	return ban
}

// MarquerTelephone : ban/phone ; le téléphone qui prouve p est marqué chez Apple ou Google, si le
// bannissement n'a pas été levé entre-temps (ErrEtape). Le jeton ne sert qu'une fois, preuve juste ou non.
func (s *Service) MarquerTelephone(jeton [32]byte, app Appareil, p attestation.Preuve) error {
	if _, err := app.verifier(jeton); err != nil {
		return err
	}
	now := s.now()
	s.mu.Lock()
	e := s.et.trouverLocked(jeton, etapeBanni, now)
	if e != nil {
		s.et.retirerLocked(jeton)
	}
	s.mu.Unlock()
	if e == nil {
		return ErrEtape
	}
	_, vu, err := s.attester(&p, jeton, app.Cle, now)
	if err != nil {
		return err
	}
	// Déjà marqué : compté une fois de plus, il donnerait une levée pour un autre téléphone.
	if deja, err := s.att.Telephone.Banni(p, vu, now); err != nil || deja {
		return s.erreurTelephone(err)
	}
	// Compté avant d'être marqué : une marque sans levée possible serait pire qu'une levée de trop.
	r, err := s.db.Exec(`UPDATE bannis SET telephones=min(telephones+1, 10) WHERE id=?`, e.ban[:])
	if err != nil {
		return err
	}
	if n, err := r.RowsAffected(); err != nil || n == 0 {
		return cmp.Or(err, ErrEtape)
	}
	if err := s.att.Telephone.Marquer(p, true, now); err != nil {
		return s.erreurTelephone(err)
	}
	return nil
}
