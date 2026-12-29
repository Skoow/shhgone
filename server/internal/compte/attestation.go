package compte

import (
	"cmp"
	"database/sql"
	"errors"
	"time"

	"github.com/skoow/shhdrop/server/internal/attestation"
	"github.com/skoow/shhdrop/server/internal/telephone"
)

// Attestation de l'app (D42-155, conception 2026-12-25-attestation-design.md) : preuve d'Apple ou de
// Google que la clé d'appareil vient de notre app, à l'inscription puis chaque mois. Le serveur n'en
// garde que le mois. Périmée, elle ne ferme que l'entrée d'annuaire, les KeyPackages et les jetons.

// Attestation : Verifier rend nil, attestation.ErrRefusee ou attestation.ErrVersion. Sans Exigee
// (« mesure »), les preuves sont comptées et rien n'est refusé.
type Attestation struct {
	Exigee bool
	// marque : téléphone marqué « banni » d'après la preuve (Google).
	Verifier func(p attestation.Preuve, d [32]byte, maintenant time.Time) (marque bool, err error)
	// Telephone : marques d'Apple et de Google (telephone.go), nil : éteint ; ne joue qu'avec Exigee.
	Telephone *telephone.Marques
}

var (
	ErrAttestationRequise = errors.New("attestation_requise")
	// ErrTelephoneLie : la clé d'appareil est déjà connue d'un autre compte (§7).
	ErrTelephoneLie = errors.New("telephone_deja_lie")
)

// attester : juste si p prouve cle pour ce jeton d'étape ; refus seulement si l'attestation est
// exigée ; marque : voir Attestation.Verifier.
func (s *Service) attester(p *attestation.Preuve, jeton [32]byte, cle [65]byte, now time.Time) (juste, marque bool, refus error) {
	if s.att == nil {
		return false, false, nil
	}
	err := ErrAttestationRequise
	if p != nil {
		marque, err = s.att.Verifier(*p, attestation.Defi(jeton[:], cle[:], p.Telephone), now)
	}
	switch err {
	case nil:
		s.cpt.attJustes.Add(1)
	case ErrAttestationRequise:
		s.cpt.attAbsentes.Add(1)
	case attestation.ErrVersion:
		s.cpt.attVersions.Add(1)
	default:
		s.cpt.attRefusees.Add(1)
	}
	if !s.att.Exigee {
		return err == nil, marque, nil
	}
	return err == nil, marque, err
}

func noterAttestationTx(tx *sql.Tx, h [16]byte, e [32]byte, now time.Time) error {
	_, err := tx.Exec(`UPDATE appareils SET att_mois=? WHERE h=? AND e=?`, moisDe(now), h[:], e[:])
	return err
}

// telephoneLibreTx : attestation exigée, un seul compte par clé d'appareil.
func (s *Service) telephoneLibreTx(tx *sql.Tx, e [32]byte) error {
	if s.att == nil || !s.att.Exigee {
		return nil
	}
	var lie bool
	err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM appareils WHERE e=? AND refuse=0)`, e[:]).Scan(&lie)
	if err == nil && lie {
		return ErrTelephoneLie
	}
	return err
}

// Attestee : ErrAttestationRequise si l'appareil de la session n'a pas été attesté ce mois-ci ou le
// mois dernier, quand l'attestation est exigée.
func (s *Service) Attestee(c Courante) error {
	if s.att == nil || !s.att.Exigee {
		return nil
	}
	dernier := moisDe(time.Unix(moisDe(s.now())-1, 0))
	var ok bool
	err := s.db.QueryRow(`SELECT EXISTS(SELECT 1 FROM sessions s JOIN appareils a ON a.h=s.h AND a.e=s.e
		WHERE s.t_v=? AND a.refuse=0 AND a.att_mois>=?)`, c.tv[:], dernier).Scan(&ok)
	if err == nil && !ok {
		return ErrAttestationRequise
	}
	return err
}

// AttestationDebut : attest/begin ; ErrEtape quand l'attestation est éteinte.
func (s *Service) AttestationDebut(c Courante) ([32]byte, error) {
	if s.att == nil {
		return [32]byte{}, ErrEtape
	}
	now := s.now()
	if !s.lim.AllowAttestation(c.H) {
		return [32]byte{}, ErrLimit{jourSuivant(now)}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.nouvelleEtapeLocked(&etape{sorte: etapeAttestation, h: c.H, bloc: blocCompte(c.H)}, now)
}

// AttestationFin : attest/finish, pour la clé de l'appareil qui a ouvert la session (sinon
// ErrRequete) ; l'étape ne sert qu'une fois, preuve juste ou non. téléphone marqué, sans p.Levee qui
// efface la marque : ErrTelephoneBanni, les sessions du compte sur cet appareil sont fermées. Apple en
// panne : ErrBusy, la session reste et l'app réessaie.
func (s *Service) AttestationFin(c Courante, jeton [32]byte, app Appareil, p attestation.Preuve) error {
	a, err := app.vu(jeton)
	if err != nil {
		return err
	}
	now := s.now()
	s.mu.Lock()
	e := s.et.trouverLocked(jeton, etapeAttestation, now)
	if e == nil || e.h != c.H {
		s.mu.Unlock()
		return ErrEtape
	}
	s.et.retirerLocked(jeton)
	s.mu.Unlock()
	var sienne bool
	if err := s.db.QueryRow(`SELECT EXISTS(SELECT 1 FROM sessions WHERE t_v=? AND e=?)`, c.tv[:], a.e[:]).Scan(&sienne); err != nil {
		return err
	}
	if !sienne {
		return ErrRequete
	}
	juste, marque, err := s.attester(&p, jeton, a.cle, now)
	if err != nil || !juste {
		return err
	}
	err = s.telephoneAdmis(&p, marque, now)
	if err == ErrTelephoneBanni {
		s.act.oublier(c.tv)
		return cmp.Or(s.txDe(c, func(tx *sql.Tx) error {
			if _, err := tx.Exec(`UPDATE appareils SET att_mois=0 WHERE h=? AND e=?`, c.H[:], a.e[:]); err != nil {
				return err
			}
			_, err := tx.Exec(`DELETE FROM sessions WHERE h=? AND e=?`, c.H[:], a.e[:])
			return err
		}), err)
	}
	if err != nil {
		return err
	}
	return s.txDe(c, func(tx *sql.Tx) error { return noterAttestationTx(tx, c.H, a.e, now) })
}
