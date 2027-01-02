// Package annuaire : annuaire de la messagerie (conception docs/conception/specs/2026-12-14-messagerie-design.md §6).
// Pour chaque compte qui l'a écrit : clé de recherche (empreinte à clé du pseudo, ou NULL), clé d'identité ik, clé de
// demandes certifiée par ik avec son jour de création (clé tournante : l'appareil la change chaque semaine), boîte de
// demandes et KeyPackages MLS publiés d'avance. Le serveur signe l'entrée « pseudo ↔ ik » de l'appareil sans la garder.
// Pseudo en clair (affiché et en minuscules) : niveau « trouvable » seulement, pour les suggestions en tapant ; aux
// autres niveaux, seulement les empreintes du compte ; ni code, ni secret. Recherche, suggestions, jetons et clé par
// boîte (QR) : jetons.go, fenetre.go, recherche.go ; boîte de demandes : boites.go ; identités ajoutées : identites.go.
package annuaire

import (
	"database/sql"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/lecture"
	"github.com/skoow/shhdrop/server/internal/limits"
	"github.com/skoow/shhdrop/server/internal/privacypass"
	"github.com/skoow/shhdrop/server/internal/store"
)

// Niveau : comment l'entrée se trouve par la recherche.
type Niveau uint8

const (
	// Trouvable : par le pseudo seul (cle_recherche = EmpreinteExacte(pseudo)).
	Trouvable Niveau = iota + 1
	// Introuvable : jamais par la recherche (cle_recherche NULL) ; QR et liens seulement.
	Introuvable
)

// Erreurs (traduites en codes HTTP par l'API). ErrRequete est celle du compte (400).
var (
	ErrRequete    = compte.ErrRequete
	ErrBoitePrise = errors.New("boite_prise")
	// ErrClePrise : clé d'identité déjà publiée par une autre entrée.
	ErrClePrise   = errors.New("cle_prise")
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
}

// Config : comptes.db (OuvrirBase du compte), sous-clés de K_serveur, limiteur de
// l'API, horloge, issuer_name des jetons (hôte de SHH_ORIGIN), file des signatures (nil : celle
// du service).
type Config struct {
	DB       *sql.DB
	Cles     compte.Cles
	Limites  *limits.Limiter
	Now      func() time.Time
	Emetteur string
	File     *privacypass.File
	// Signalements : signalements et blocages ouverts (SHH_SIGNALEMENTS=1).
	Signalements bool
	// Places : celles des fichiers des conversations (SHH_FICHIERS=1) ; nil : fermés, aucun jeton d'espace.
	Places Places
	// Moments : Moments publics ouverts (SHH_MOMENTS_PUBLICS=1), avec Signalements.
	Moments bool
}

// Service : écritures de l'annuaire d'un compte connecté, jetons anonymes et lectures sans
// session.
type Service struct {
	db       *sql.DB
	lecture  lectures // toutes celles hors d'une transaction
	cles     compte.Cles
	sig      Signataire
	lim      *limits.Limiter
	now      func() time.Time
	jetons   *jetons
	fenetres fenetres
	qrs      qrs
	mom      moments
	pho      photos
	can      Canaux // OuvrirCanaux ; nil : fermés
	// cleAuteurs : ouvre le bloc de l'auteur d'une publication signalée.
	cleAuteurs lecture.Cle

	places Places // nil : fichiers fermés

	signalements, momentsOuverts bool
}

// lectures : store.Lecture.
type lectures interface {
	QueryRow(q string, args ...any) *sql.Row
	Query(q string, args ...any) (*sql.Rows, error)
	Close() error
}

// Close : connexions de lecture fermées ; avant la fermeture de la base.
func (s *Service) Close() error { return s.lecture.Close() }

// NewService : rien n'est lu ni écrit. Graine de l'annuaire nulle : refus (clé non dérivée).
func NewService(c Config) (*Service, error) {
	if c.DB == nil || c.Limites == nil || c.Cles.Annuaire == [32]byte{} || c.Emetteur == "" ||
		c.Signalements && c.Cles.Signalements == [32]byte{} || c.Moments && !c.Signalements {
		return nil, errors.New("annuaire : configuration incomplète")
	}
	if c.Now == nil {
		c.Now = time.Now
	}
	if c.File == nil {
		c.File = privacypass.NouvelleFile()
	}
	sig := NouveauSignataire(c.Cles.Annuaire)
	lecture, err := store.NewLecture(c.DB)
	if err != nil {
		return nil, err
	}
	return &Service{db: c.DB, lecture: lecture, cles: c.Cles, sig: sig, lim: c.Limites, now: c.Now, signalements: c.Signalements, momentsOuverts: c.Moments && c.Places != nil, places: c.Places,
		jetons:   &jetons{db: c.DB, now: c.Now, emetteur: c.Emetteur, signe: sig, file: c.File, passes: privacypass.NouvelleFile(), espace: privacypass.NouvelleFile(), permis: privacypass.NouvelleFile()},
		fenetres: fenetres{ouvertes: map[[16]byte]*fenetre{}}, qrs: qrs{actifs: map[[16]byte][]qrActif{}}}, nil
}

// Cle : clé publique Ed25519 qui signe les entrées (GET /api/directory/key).
func (s *Service) Cle() [32]byte { return s.sig.Publique() }

const jourS = 86400

func (s *Service) tx(f func(*sql.Tx) error) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback() // même si f panique : la seule connexion serait perdue
	if err := f(tx); err != nil {
		return err
	}
	return tx.Commit()
}

// txDe : tx, si la session c est encore ouverte au moment d'écrire ; sinon compte.ErrSession.
func (s *Service) txDe(c compte.Courante, f func(*sql.Tx) error) error {
	return s.tx(func(tx *sql.Tx) error {
		if err := compte.SessionOuverte(tx, c); err != nil {
			return err
		}
		return f(tx)
	})
}

// EcrireEntree : pose (ou remplace) l'entrée du compte de la session c et rend l'entrée signée « pseudo ↔ ik » du jour
// du serveur, que l'appareil garde (champ entree du coffre) et joint à ses demandes ; le serveur ne la garde pas. Le
// pseudo doit être celui du compte (compte.CanonDuCompteTx), vérifié dans la même transaction que l'écriture de la clé
// de recherche (un changement de pseudo ne peut pas s'intercaler). Refus : requête mal formée, certificat de la clé de
// demandes faux (CleDemandesCertifiee), niveau ou code faux (ErrRequete) ; clé de demandes de plus de RotationCleJours
// jours ou datée de l'avenir, à ToleranceJours près (ErrClePerimee) ; autre pseudo (compte.ErrPseudoAutre) ; boîte ou
// clé d'identité d'une autre entrée (ErrBoitePrise, ErrClePrise) ; session fermée (compte.ErrSession). Pseudo en clair
// oublié : journal vidé avant la réponse.
func (s *Service) EcrireEntree(c compte.Courante, e Ecriture) ([]byte, error) {
	if err := s.verifier(e); err != nil {
		return nil, err
	}
	var oublie bool
	err := s.txDe(c, func(tx *sql.Tx) error {
		if err := compte.PseudoDuCompteTx(tx, s.cles, c.H, e.Pseudo); err != nil {
			return err
		}
		l, err := s.ligne(c.H, e)
		if err != nil {
			return err
		}
		oublie, err = ecrireTx(tx, l)
		return err
	})
	if err != nil {
		return nil, err
	}
	if oublie {
		s.vider()
	}
	return s.entree(e, false), nil
}

// entree : entrée signée du jour de e.
func (s *Service) entree(e Ecriture, jetable bool) []byte {
	return s.sig.entree(e.Pseudo, e.IK, s.jour(), jetable)
}

// Age : mois de création attesté de l'identité ik ; nil : identité ou mois inconnu, ou jetable (D42-303).
func (s *Service) Age(ik [32]byte) ([]byte, error) {
	var mois uint32
	err := s.lecture.QueryRow(`SELECT mois FROM annuaire WHERE ik=? AND mois>0 AND coalesce(jetable, 0)=0`, ik[:]).Scan(&mois)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return s.sig.age(ik, mois), nil
}

// moisDe : mois UTC depuis janvier 1970.
func moisDe(t time.Time) uint32 {
	t = t.UTC()
	return uint32((t.Year()-1970)*12 + int(t.Month()) - 1)
}

// jour : jours UTC depuis 1970.
func (s *Service) jour() uint32 { return uint32(s.now().Unix() / jourS) }

// verifier : forme, certificat et âge de la clé de demandes de e (ErrRequete, ErrClePerimee).
func (s *Service) verifier(e Ecriture) error {
	switch {
	case !compte.PseudoExactForme(e.Pseudo),
		e.Niveau < Trouvable || e.Niveau > Introuvable,
		!CleDemandesCertifiee(e.IK[:], Boite(e.SBoite), e.CleDemandes, e.JourCle, e.CertCle[:]):
		return ErrRequete
	case !cleRecente(e.JourCle, s.jour(), RotationCleJours):
		return ErrClePerimee
	}
	return nil
}

// ligne : la ligne id de l'écriture e, dont le pseudo est déjà comparé à celui du compte ou de
// l'identité.
func (s *Service) ligne(id [16]byte, e Ecriture) (ligne, error) {
	l := ligne{id: id, ik: e.IK, cleDemandes: e.CleDemandes, cert: e.CertCle, boite: Boite(e.SBoite), jourCle: e.JourCle, mois: moisDe(s.now())}
	if e.Niveau == Trouvable {
		cr, err := s.cles.EmpreinteRecherche(e.Pseudo)
		if err != nil {
			// Pseudo devenu réservé ou interdit depuis son choix : jamais trouvable.
			return l, compte.ErrPseudoAutre
		}
		l.cleRecherche = cr[:]
		l.pseudo, l.canon = string(e.Pseudo), strings.ToLower(string(e.Pseudo))
	}
	return l, nil
}

// EffacerEntree : l'entrée du compte de la session c et ses KeyPackages (sans entrée : rien). Le compte reste ;
// il redevient absent de l'annuaire (ni recherche, ni QR).
func (s *Service) EffacerEntree(c compte.Courante) error {
	if err := s.txDe(c, func(tx *sql.Tx) error { return effacerTx(tx, c.H) }); err != nil {
		return err
	}
	s.vider()
	return nil
}

// vider : plus aucun pseudo oublié dans le journal. Au mieux : base occupée par un autre processus,
// la passe de chaque minute (janitor) recommence.
func (s *Service) vider() { _ = store.Vider(s.db) }

// PoserKeyPackages : remplace les KeyPackages du compte de la session c par kps (1 à compte.KPMax, chacun de
// compte.KPTailleMin à compte.KPTailleMax octets, opaques : le serveur ne lit pas MLS), kps[dernier] étant celui de
// dernier recours. Entrée exigée (ErrSansEntree) ; sinon ErrRequete.
func (s *Service) PoserKeyPackages(c compte.Courante, kps [][]byte, dernier int) error {
	if !keyPackagesValides(kps, dernier) {
		return ErrRequete
	}
	return s.txDe(c, func(tx *sql.Tx) error { return poserKeyPackagesTx(tx, c.H, kps, dernier) })
}

func keyPackagesValides(kps [][]byte, dernier int) bool {
	return len(kps) >= 1 && len(kps) <= compte.KPMax && dernier >= 0 && dernier < len(kps) &&
		!slices.ContainsFunc(kps, func(kp []byte) bool { return len(kp) < compte.KPTailleMin || len(kp) > compte.KPTailleMax })
}
