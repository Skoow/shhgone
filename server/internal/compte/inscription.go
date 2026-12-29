package compte

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"errors"
	"net/netip"
	"time"

	"github.com/skoow/shhdrop/server/internal/attestation"
	"github.com/skoow/shhdrop/server/internal/limits"
	"github.com/skoow/shhdrop/server/internal/paris"
)

// Inscription et connexion par passkey (conception du compte par passkey §3.1, §3.2, §5.2,
// §5.3, §6.4, §7.2). Les options sont rendues avant le geste (contrainte de Safari, §3) ; le
// défi vit dureeInscription ou dureeEtape dans une étape en mémoire, à usage unique.

var errSansCeremonies = errors.New("compte : cérémonies WebAuthn absentes (Config.Ceremonies)")

// InscriptionDebut : inscription/debut (l'anti-robot est vérifié avant, par l'API). Ne compte dans
// aucune limite (décision du propriétaire du 16 décembre : rien n'y est consommé, la page peut se
// recharger sans fin) ; plafonds des comptes (SHH_COMPTES_MAX, SHH_COMPTES_JOUR, 10 par jour par
// connexion) dits dès ici, sans rien compter, pour ne pas faire créer une passkey qui ne servira
// pas ; h de 16 octets tiré ici (user.id de WebAuthn). Rien n'est écrit.
func (s *Service) InscriptionDebut(ip netip.Addr) ([32]byte, json.RawMessage, error) {
	if s.wa == nil {
		return [32]byte{}, nil, errSansCeremonies
	}
	now := s.now()
	if !s.lim.PeutCreerCompte(ip) {
		return [32]byte{}, nil, ErrLimit{jourSuivant(now)}
	}
	var n int
	if err := s.db.QueryRow(`SELECT count(*) FROM comptes`).Scan(&n); err != nil {
		return [32]byte{}, nil, err
	}
	if n >= s.max {
		return [32]byte{}, nil, ErrBusy
	}
	var h [16]byte
	tirer(h[:])
	opts, sd, err := s.wa.debutCreation(h, nil)
	if err != nil {
		return [32]byte{}, nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.plafondJourLocked(now, ip) {
		return [32]byte{}, nil, ErrBusy
	}
	jeton, err := s.nouvelleEtapeLocked(&etape{sorte: etapeInscription, h: h, defi: sd, bloc: s.blocIP(ip)}, now)
	if err != nil {
		return [32]byte{}, nil, err
	}
	return jeton, opts, nil
}

// plafondJourLocked : SHH_COMPTES_JOUR comptes déjà créés aujourd'hui (jour de Paris, point 14),
// pour tout le serveur ; le dernier quart (limits.FairReserve) ne va qu'à un bloc qui n'a créé
// aucun compte aujourd'hui, pour que quelques adresses ne ferment pas l'inscription à tous.
func (s *Service) plafondJourLocked(now time.Time, ip netip.Addr) bool {
	if j := paris.Etiquette(now); j != s.jourCrees {
		s.jourCrees, s.creesJour = j, 0
	}
	return s.creesJour >= int64(s.jour) ||
		s.creesJour >= int64(s.jour-s.jour/limits.FairReserve) && s.lim.BlocACreeCompte(ip)
}

// FinInscription : ce que l'appareil envoie à inscription/fin en plus du compte : la réponse de
// navigator.credentials.create (sortie PRF retirée), l'enveloppe PRF de K_compte (60 octets, ou
// nil si la passkey n'a pas PRF), le libellé chiffré de la passkey (64 octets ou nil).
type FinInscription struct {
	Credential    []byte
	Env           []byte
	CredEtiquette []byte
	Attestation   *attestation.Preuve // nil : aucune
}

// InscriptionFin : la passkey est vérifiée pour le h de l'étape, puis le compte, la passkey et
// une session sont créés dans une même transaction (le compte n'existe sur disque qu'ici).
// Pseudo pris, réservé par une autre inscription ou interdit : ErrPseudoPris ; plafonds :
// ErrBusy (SHH_COMPTES_MAX, SHH_COMPTES_JOUR et sa réserve) ou ErrLimit (10 par jour par connexion, 100 par
// /48) ; corps faux : ErrRequete. Dans ces cas l'étape reste valable jusqu'à son échéance (même passkey : la
// personne n'a pas à en recréer une). Une passkey refusée par la vérification consomme
// l'étape ; le succès aussi.
func (s *Service) InscriptionFin(ip netip.Addr, jeton [32]byte, nc NouveauCompte, f FinInscription, o OptionsSession, app Appareil) ([32]byte, [16]byte, error) {
	if s.wa == nil {
		return [32]byte{}, [16]byte{}, errSansCeremonies
	}
	a, err := app.vu(jeton)
	if err != nil || (f.Env != nil && len(f.Env) != EnveloppeLen) || (f.CredEtiquette != nil && len(f.CredEtiquette) != 64) || !o.valide() {
		return [32]byte{}, [16]byte{}, ErrRequete
	}
	now := s.now()
	s.mu.Lock()
	e := s.et.trouverLocked(jeton, etapeInscription, now)
	var h [16]byte
	var sd *defi
	if e != nil {
		h, sd = e.h, e.defi
	}
	s.mu.Unlock()
	if e == nil {
		return [32]byte{}, [16]byte{}, ErrEtape
	}
	if !s.lim.PeutCreerCompte(ip) {
		return [32]byte{}, [16]byte{}, ErrLimit{jourSuivant(now)}
	}
	// Vérification hors du verrou (signature RSA : quelques ms).
	pk, err := s.wa.finCreation(h, sd, f.Credential)
	if err != nil {
		s.mu.Lock()
		s.et.retirerLocked(jeton)
		s.mu.Unlock()
		return [32]byte{}, [16]byte{}, err
	}
	pk.Env, pk.Etiquette = bytes.Clone(f.Env), bytes.Clone(f.CredEtiquette)
	// p_canon recalculé depuis le pseudo affiché (audit R2) : sinon 400.
	if !PseudoChoisi(nc.PCanon, nc.PExact) {
		return [32]byte{}, [16]byte{}, ErrRequete
	}
	px, err := s.cles.EmpreinteExacte(nc.PExact)
	if err != nil {
		return [32]byte{}, [16]byte{}, ErrRequete
	}
	k := cleEtape(jeton)
	// « Pris » dit l'existence d'un compte : même limite que pseudo/verifier, par étape.
	if !s.lim.AllowPseudoVerifier(k[:]) {
		return [32]byte{}, [16]byte{}, ErrLimit{heureSuivante(now)}
	}
	atteste, marque, err := s.attester(f.Attestation, jeton, a.cle, now)
	if err != nil {
		return [32]byte{}, [16]byte{}, err
	}
	if err := s.telephoneAdmis(f.Attestation, marque, now); err != nil {
		return [32]byte{}, [16]byte{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	ei := s.et.trouverLocked(jeton, etapeInscription, now)
	if ei == nil {
		return [32]byte{}, [16]byte{}, ErrEtape
	}
	if s.pseudoReserveLocked(px, k, ei.bloc, now) {
		return [32]byte{}, [16]byte{}, ErrPseudoPris
	}
	if s.plafondJourLocked(now, ip) {
		return [32]byte{}, [16]byte{}, ErrBusy
	}
	// Relu sous le verrou : des étapes finies ensemble ont toutes passé le premier contrôle.
	if !s.lim.PeutCreerCompte(ip) {
		return [32]byte{}, [16]byte{}, ErrLimit{jourSuivant(now)}
	}
	var tok [32]byte
	err = s.tx(func(tx *sql.Tx) error {
		if err := s.telephoneLibreTx(tx, a.e); err != nil {
			return err
		}
		o.appareil = a.e[:]
		var err error
		if tok, err = s.creerCompteTx(tx, h, nc, pk, o, now); err != nil {
			return err
		}
		if err := ajouterConnuTx(tx, h, a, now); err != nil || !atteste {
			return err
		}
		return noterAttestationTx(tx, h, a.e, now)
	})
	if err != nil {
		return [32]byte{}, [16]byte{}, err
	}
	s.et.retirerLocked(jeton)
	s.creesJour++
	s.lim.NoterCompte(ip)
	s.cpt.inscriptions.Add(1)
	return tok, h, nil
}

// ConnexionDebut : connexion/debut (sans preuve : la connexion doit rester un clic), 60 par
// minute par connexion ; options d'une connexion découvrable (aucune passkey nommée).
func (s *Service) ConnexionDebut(ip netip.Addr) ([32]byte, json.RawMessage, error) {
	if s.wa == nil {
		return [32]byte{}, nil, errSansCeremonies
	}
	now := s.now()
	if !s.lim.AllowConnexionDebut(ip) {
		return [32]byte{}, nil, ErrLimit{s.lim.MinuteRetry()}
	}
	opts, sd, err := s.wa.debutAssertion(nil, nil)
	if err != nil {
		return [32]byte{}, nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	jeton, err := s.nouvelleEtapeLocked(&etape{sorte: etapeConnexion, defi: sd, bloc: s.blocIP(ip)}, now)
	if err != nil {
		return [32]byte{}, nil, err
	}
	return jeton, opts, nil
}

// passkeyDe : la passkey cred_id et son compte (inconnue : ErrIdentifiants).
func (s *Service) passkeyDe(credID []byte) ([16]byte, Passkey, error) {
	var h [16]byte
	var p Passkey
	var be int
	err := s.db.QueryRow(`SELECT h, cred_id, cle_pub, alg, be, etiquette, sign_count FROM passkeys WHERE cred_id=?`, credID).Scan(
		(*octets16)(&h), &p.CredID, &p.ClePub, &p.Alg, &be, &p.Etiquette, &p.SignCount)
	if errors.Is(err, sql.ErrNoRows) {
		return h, p, ErrIdentifiants
	}
	p.BE = be == 1
	return h, p, err
}

// chercherConnexion : la passkey credID et son compte ; sinon une passkey bannie gardée avec sa
// clé publique et son bannissement ; sinon ErrIdentifiants.
func (s *Service) chercherConnexion(credID []byte) ([16]byte, Passkey, *BanVue, error) {
	h, p, err := s.passkeyDe(credID)
	if !errors.Is(err, ErrIdentifiants) {
		return h, p, nil, err
	}
	p, ban, err := s.passkeyBannie(credID)
	return [16]byte{}, p, ban, err
}

// ConnexionFin : connexion/fin. L'étape sert une fois, juste ou fausse. Passkey inconnue,
// signature fausse, userHandle d'un autre compte, BE changé : ErrIdentifiants (même réponse),
// compté dans les échecs de la connexion (20 par heure, 200 par /48). Juste : session, enveloppe
// PRF de cette passkey (ou nil) et coffres ; vu_mois mis à jour. La passkey
// d'un compte banni, bloqué ou effacé, reçoit ErrBanni après la vérification de sa signature
// (D42-61 ; aucune session, rien n'est compté comme échec) ; une passkey bannie gardée sans clé (schéma 8) est inconnue (ErrIdentifiants). La session est liée à cette passkey (passkeys/enveloppe).
func (s *Service) ConnexionFin(ip netip.Addr, jeton [32]byte, credential []byte, o OptionsSession, app Appareil) (Ouverture, error) {
	if s.wa == nil {
		return Ouverture{}, errSansCeremonies
	}
	a, err := app.vu(jeton)
	if err != nil || !o.valide() {
		return Ouverture{}, ErrRequete
	}
	now := s.now()
	rendre, ok := s.lim.ReserverEchecConnexion(ip)
	if !ok {
		return Ouverture{}, ErrLimit{heureSuivante(now)}
	}
	echec := false
	defer func() {
		if !echec {
			rendre()
		}
	}()
	s.mu.Lock()
	e := s.et.trouverLocked(jeton, etapeConnexion, now)
	s.et.retirerLocked(jeton)
	s.mu.Unlock()
	if e == nil {
		return Ouverture{}, ErrEtape
	}
	h, credID, n, err := s.wa.verifierAssertion(e.defi, credential, s.chercherConnexion, nil, nil)
	if errors.Is(err, ErrIdentifiants) {
		echec = true // l'essai réservé reste compté
		s.cpt.echecs.Add(1)
	}
	if err != nil {
		return Ouverture{}, s.offrirMarque(err, ip, now)
	}
	if err := s.noterCompteur(credID, n); err != nil {
		return Ouverture{}, err
	}
	ov := Ouverture{H: h, CredID: credID}
	if ov.Enveloppes, err = s.enveloppesDe(credID); err != nil {
		return Ouverture{}, err
	}
	var vuMois int64
	if err := s.db.QueryRow(`SELECT blob_profil, gen_profil, blob_prive, gen_prive, vu_mois FROM comptes WHERE h=?`, h[:]).Scan(
		&ov.BlobProfil, &ov.GenProfil, &ov.BlobPrive, &ov.GenPrive, &vuMois); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return Ouverture{}, ErrIdentifiants // supprimé entre-temps
		}
		return Ouverture{}, err
	}
	if ov.Jeton, err = s.ouvrirSession(h, vuMois, a, entree{cred: credID, o: o}, now); err != nil {
		return Ouverture{}, s.offrirMarque(err, ip, now)
	}
	s.lierPasskey(ov.Jeton, credID)
	s.cpt.connexions.Add(1)
	return ov, nil
}

// enveloppesDe : les enveloppes PRF de la passkey cred_id (ordre n ; vide : aucune).
func (s *Service) enveloppesDe(credID []byte) ([][]byte, error) {
	rows, err := s.db.Query(`SELECT env FROM enveloppes WHERE cred_id=? ORDER BY n`, credID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := [][]byte{}
	for rows.Next() {
		var e []byte
		if err := rows.Scan(&e); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}
