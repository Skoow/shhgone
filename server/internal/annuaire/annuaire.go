// Package annuaire : annuaire de la messagerie (conception docs/conception/specs/
// 2026-12-14-messagerie-design.md §6 ; plan de l'étape 1, tâche 5). Pour chaque compte qui l'a
// écrit : clé de recherche (empreinte à clé du pseudo, ou NULL), clé d'identité ik, clé de
// demandes certifiée par ik avec son jour de création (clé tournante : l'appareil la change
// chaque semaine), boîte de demandes et KeyPackages MLS publiés d'avance. Le serveur
// signe l'entrée « pseudo ↔ ik » de l'appareil sans la garder. Pseudo en clair (affiché et forme
// canonique) : niveau « trouvable » seulement, pour les suggestions en tapant (décision du
// propriétaire du 14 décembre) ; aux autres niveaux, seulement p_empreinte et p_exact du compte ;
// ni code, ni secret. Recherche, suggestions, jetons et clé par boîte (QR) : jetons.go,
// fenetre.go, recherche.go ; boîte de demandes : boites.go ; identités ajoutées : identites.go.
package annuaire

import (
	"database/sql"
	"errors"
	"slices"
	"time"

	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/limits"
	"github.com/skoow/shhdrop/server/internal/paiement"
)

// Niveau : comment l'entrée se trouve par la recherche.
type Niveau uint8

const (
	// Trouvable : par le pseudo seul (cle_recherche = EmpreintePseudo(canon)).
	Trouvable Niveau = iota + 1
	// AvecCode : par le pseudo et un code à 4 chiffres (canon ‖ « # » ‖ code).
	AvecCode
	// Introuvable : jamais par la recherche (cle_recherche NULL) ; QR et liens seulement.
	Introuvable
)

// Erreurs (traduites en codes HTTP par l'API). ErrRequete est celle du compte (400).
var (
	ErrRequete    = compte.ErrRequete
	ErrBoitePrise = errors.New("boite_prise")
	ErrSansEntree = errors.New("sans_entree")
	// ErrClePerimee : clé de demandes bien certifiée mais trop vieille ou datée de l'avenir
	// (horloge de l'appareil) : l'appareil en fait une nouvelle.
	ErrClePerimee = errors.New("cle_perimee")
)

// Ecriture : ce que l'appareil envoie à PUT /api/directory/entry.
type Ecriture struct {
	Pseudo      []byte // pseudo affiché du compte, comparé à ses empreintes ; gardé en clair au niveau Trouvable seulement
	IK          [32]byte
	CleDemandes []byte // TailleCleDemandes octets
	JourCle     uint32 // jour de création de la clé de demandes (jours depuis 1970 UTC), signé par CertCle
	CertCle     [64]byte
	SBoite      [32]byte // secret de la boîte de demandes : le serveur en garde Boite(SBoite), jamais lui
	Niveau      Niveau
	Code        []byte // 4 chiffres ASCII au niveau AvecCode, nil sinon
}

// Config : comptes.db (OuvrirBase du compte, schéma 12), sous-clés de K_serveur, limiteur de
// l'API, horloge, issuer_name des jetons (hôte de SHH_ORIGIN), places de signature (nil : celles
// du service).
type Config struct {
	DB       *sql.DB
	Cles     compte.Cles
	Limites  *limits.Limiter
	Now      func() time.Time
	Emetteur string
	Places   paiement.Places
}

// Service : écritures de l'annuaire d'un compte connecté, jetons anonymes et lectures sans
// session.
type Service struct {
	db       *sql.DB
	cles     compte.Cles
	sig      Signataire
	lim      *limits.Limiter
	now      func() time.Time
	jetons   *jetons
	fenetres fenetres
}

// NewService : rien n'est lu ni écrit. Graine de l'annuaire nulle : refus (clé non dérivée).
func NewService(c Config) (*Service, error) {
	if c.DB == nil || c.Limites == nil || c.Cles.Annuaire == [32]byte{} || c.Emetteur == "" {
		return nil, errors.New("annuaire : configuration incomplète")
	}
	if c.Now == nil {
		c.Now = time.Now
	}
	if c.Places == nil {
		c.Places = paiement.NouvellesPlaces()
	}
	sig := NouveauSignataire(c.Cles.Annuaire)
	return &Service{db: c.DB, cles: c.Cles, sig: sig, lim: c.Limites, now: c.Now,
		jetons:   &jetons{db: c.DB, now: c.Now, emetteur: c.Emetteur, signe: sig, places: c.Places},
		fenetres: fenetres{ouvertes: map[[16]byte]*fenetre{}}}, nil
}

// Cle : clé publique Ed25519 qui signe les entrées (GET /api/directory/key).
func (s *Service) Cle() [32]byte { return s.sig.Publique() }

const jourS = 86400

func (s *Service) tx(f func(*sql.Tx) error) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	if err := f(tx); err != nil {
		tx.Rollback()
		return err
	}
	return tx.Commit()
}

// EcrireEntree : pose (ou remplace) l'entrée du compte h et rend l'entrée signée « pseudo ↔ ik »
// du jour du serveur, que l'appareil garde (champ entree du coffre) et joint à ses demandes ; le
// serveur ne la garde pas. Le pseudo doit être celui du compte (compte.CanonDuCompteTx), vérifié
// dans la même transaction que l'écriture de la clé de recherche (un changement de pseudo ne peut
// pas s'intercaler). Refus : requête mal formée, certificat de la clé de demandes faux
// (CleDemandesCertifiee), niveau ou code faux (ErrRequete) ; clé de demandes de plus de
// RotationCleJours jours ou datée de l'avenir, à ToleranceJours près (ErrClePerimee) ; autre pseudo
// (compte.ErrPseudoAutre) ; boîte d'un autre compte (ErrBoitePrise) ; compte inconnu
// (compte.ErrSession).
func (s *Service) EcrireEntree(h [16]byte, e Ecriture) ([]byte, error) {
	if err := s.verifier(e); err != nil {
		return nil, err
	}
	err := s.tx(func(tx *sql.Tx) error {
		canon, err := compte.CanonDuCompteTx(tx, s.cles, h, e.Pseudo)
		if err != nil {
			return err
		}
		l, err := s.ligne(h, e, canon)
		if err != nil {
			return err
		}
		return ecrireTx(tx, l)
	})
	if err != nil {
		return nil, err
	}
	return s.entree(e, false), nil
}

// entree : entrée signée du jour de e.
func (s *Service) entree(e Ecriture, jetable bool) []byte {
	return s.sig.entree(e.Pseudo, e.IK, s.jour(), jetable)
}

// jour : jours UTC depuis 1970.
func (s *Service) jour() uint32 { return uint32(s.now().Unix() / jourS) }

// verifier : forme, certificat et âge de la clé de demandes de e (ErrRequete, ErrClePerimee).
func (s *Service) verifier(e Ecriture) error {
	switch {
	case !compte.PseudoExactForme(e.Pseudo),
		e.Niveau < Trouvable || e.Niveau > Introuvable,
		(e.Niveau == AvecCode) != (e.Code != nil),
		e.Code != nil && !compte.CodeRechercheValide(e.Code),
		!CleDemandesCertifiee(e.IK[:], e.CleDemandes, e.JourCle, e.CertCle[:]):
		return ErrRequete
	case !cleRecente(e.JourCle, s.jour(), RotationCleJours):
		return ErrClePerimee
	}
	return nil
}

// ligne : la ligne id de l'écriture e, dont canon est la forme canonique du pseudo, déjà comparé à
// celui du compte ou de l'identité.
func (s *Service) ligne(id [16]byte, e Ecriture, canon []byte) (ligne, error) {
	l := ligne{id: id, ik: e.IK, cleDemandes: e.CleDemandes, cert: e.CertCle, boite: Boite(e.SBoite), jourCle: e.JourCle}
	if e.Niveau != Introuvable {
		cr, err := s.cles.EmpreinteRecherche(canon, e.Code)
		if err != nil {
			// Pseudo devenu réservé ou interdit depuis son choix : jamais trouvable.
			return l, compte.ErrPseudoAutre
		}
		l.cleRecherche = cr[:]
	}
	if e.Niveau == Trouvable {
		l.pseudo, l.canon = string(e.Pseudo), string(canon)
	}
	return l, nil
}

// EffacerEntree : l'entrée du compte h et ses KeyPackages (sans entrée : rien). Le compte reste ;
// il redevient absent de l'annuaire (ni recherche, ni QR).
func (s *Service) EffacerEntree(h [16]byte) error {
	return s.tx(func(tx *sql.Tx) error { return effacerTx(tx, h) })
}

// PoserKeyPackages : remplace les KeyPackages du compte h par kps (1 à compte.KPMax, chacun de
// compte.KPTailleMin à compte.KPTailleMax octets, opaques : le serveur ne lit pas MLS), kps[dernier]
// étant celui de dernier recours. Entrée exigée
// (ErrSansEntree) ; sinon ErrRequete.
func (s *Service) PoserKeyPackages(h [16]byte, kps [][]byte, dernier int) error {
	if !keyPackagesValides(kps, dernier) {
		return ErrRequete
	}
	return s.tx(func(tx *sql.Tx) error { return poserKeyPackagesTx(tx, h, kps, dernier) })
}

func keyPackagesValides(kps [][]byte, dernier int) bool {
	return len(kps) >= 1 && len(kps) <= compte.KPMax && dernier >= 0 && dernier < len(kps) &&
		!slices.ContainsFunc(kps, func(kp []byte) bool { return len(kp) < compte.KPTailleMin || len(kp) > compte.KPTailleMax })
}
