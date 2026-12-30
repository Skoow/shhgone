package compte

import (
	"crypto/rand"
	"crypto/sha256"
	"net/netip"
	"slices"
	"time"

	"github.com/skoow/shhdrop/server/internal/limits"
)

// Étapes en mémoire (conception du compte par passkey §6.2) : une cérémonie WebAuthn commencée
// (inscription, connexion, réauthentification, ajout de passkey), désignée par un jeton de
// 32 octets rendu au client ; la table ne garde que SHA-256 du jeton. Usage unique, 15 min (30 pour l'inscription)
// (contrainte de Safari, §3 : les options sont chargées avant le clic), 20 000 vivantes au plus.
// Rien sur disque : un redémarrage les perd.
const (
	dureeEtape = 15 * time.Minute
	// dureeInscription : l'étape d'inscription couvre aussi le temps de noter puis de vérifier la
	// clé de récupération, entre la feuille de passkey et inscription/fin (trop court, la
	// passkey resterait orpheline). Le pseudo reste réservé autant.
	dureeInscription = 30 * time.Minute
	etapesMax        = 20000
	// plafondEtapes : étapes vivantes par bloc (/48, ou compte pour un ajout de passkey) et par
	// sorte ; au-delà, la plus ancienne du groupe est remplacée. Un bloc qui tient déjà une étape
	// de cette sorte remplace aussi sa plus ancienne quand la table est pleine, au lieu d'être
	// refusé ; reserveEtapes : le dernier quart ne va qu'à un groupe vide. Avant (2 500 par bloc,
	// refus au-delà), environ 17 blocs remplissaient la table par connexion/debut, et toute
	// personne qui tenait déjà une étape recevait « occupé » (19 décembre).
	plafondEtapes = 60
	reserveEtapes = etapesMax / limits.FairReserve
)

type sorteEtape uint8

const (
	etapeInscription sorteEtape = iota + 1
	etapeConnexion
	etapeReauth
	etapeAjout
	etapeAttestation
	// etapeBanni : marquer le téléphone d'un compte banni (telephone.go).
	etapeBanni
	// etapeCode : connexion d'un autre téléphone, en attente de son code (appareils.go).
	etapeCode
)

// etape : une cérémonie en cours. h : compte (inscription : tiré au début ; reauth et ajout :
// compte de la session ; connexion : nul). px : empreinte du pseudo réservé pendant
// l'inscription (pseudo/verifier libre, conception §6.4), nulle sinon. defi : données de la
// bibliothèque WebAuthn (défi, rp.id, vérification exigée, passkeys permises), jamais écrites.
type etape struct {
	sorte  sorteEtape
	h      [16]byte
	px     [32]byte
	defi   *defi
	expire time.Time
	// bloc : clé du bloc qui l'a commencée (plafondEtapes) : clé HMAC du jour du /48
	// (limits.Limiter.Key, jamais le préfixe en clair) ou, pour un ajout de passkey, le compte.
	bloc   string
	ban    [8]byte // etapeBanni : le bannissement
	entree entree  // etapeCode
	ecrit  bool    // etapeInscription : son compte est en cours d'écriture
}

// groupe : les étapes d'une sorte commencées par un bloc.
type groupe struct {
	bloc  string
	sorte sorteEtape
}

// etapes : SHA-256 du jeton → étape ; parGroupe : clés des étapes vivantes de chaque groupe, de
// la plus ancienne à la plus récente (allowedMaps de stats_test.go).
type etapes struct {
	m         map[[32]byte]*etape
	parGroupe map[groupe][][32]byte
}

// oterLocked : retire l'étape de clé k (et sa place dans son groupe).
func (t *etapes) oterLocked(k [32]byte) {
	e := t.m[k]
	if e == nil {
		return
	}
	delete(t.m, k)
	g := groupe{e.bloc, e.sorte}
	l := slices.DeleteFunc(t.parGroupe[g], func(c [32]byte) bool { return c == k })
	if len(l) == 0 {
		delete(t.parGroupe, g)
	} else {
		t.parGroupe[g] = l
	}
}

func cleEtape(jeton [32]byte) [32]byte { return sha256.Sum256(jeton[:]) }

// trouverLocked : l'étape vivante de cette sorte, ou nil (une étape échue est retirée).
func (t *etapes) trouverLocked(jeton [32]byte, sorte sorteEtape, now time.Time) *etape {
	k := cleEtape(jeton)
	e := t.m[k]
	if e == nil {
		return nil
	}
	if !now.Before(e.expire) {
		t.oterLocked(k)
		return nil
	}
	if e.sorte != sorte {
		return nil
	}
	return e
}

func (t *etapes) retirerLocked(jeton [32]byte) { t.oterLocked(cleEtape(jeton)) }

// balayerLocked : retire les étapes échues.
func (t *etapes) balayerLocked(now time.Time) {
	for k, e := range t.m {
		if !now.Before(e.expire) {
			t.oterLocked(k)
		}
	}
}

// nouvelleEtapeLocked : jeton tiré, étape gardée dureeEtape, ou dureeInscription (s.mu tenu),
// comptée dans son groupe (bloc, sorte). Groupe au plafond, ou table pleine pour un groupe qui
// tient déjà une étape : sa plus ancienne est remplacée. Table pleine (réserve comprise) pour un
// groupe vide : busy.
func (s *Service) nouvelleEtapeLocked(e *etape, now time.Time) ([32]byte, error) {
	g := groupe{e.bloc, e.sorte}
	if len(s.et.parGroupe[g]) >= plafondEtapes {
		s.et.oterLocked(s.et.parGroupe[g][0])
	} else if !s.et.placeLocked(g) {
		s.et.balayerLocked(now)
		if !s.et.placeLocked(g) {
			if len(s.et.parGroupe[g]) == 0 {
				return [32]byte{}, ErrBusy
			}
			s.et.oterLocked(s.et.parGroupe[g][0])
		}
	}
	var jeton [32]byte
	rand.Read(jeton[:])
	if e.sorte == etapeInscription {
		e.expire = now.Add(dureeInscription)
	} else {
		e.expire = now.Add(dureeEtape)
	}
	k := cleEtape(jeton)
	s.et.m[k] = e
	s.et.parGroupe[g] = append(s.et.parGroupe[g], k)
	return jeton, nil
}

// placeLocked : une étape de plus du groupe g tient dans la table, hors du dernier quart s'il en
// tient déjà une.
func (t *etapes) placeLocked(g groupe) bool {
	n := len(t.m)
	return n < etapesMax && (n < etapesMax-reserveEtapes || len(t.parGroupe[g]) == 0)
}

// blocIP : clé du bloc /48 de ip pour la part équitable des étapes.
func (s *Service) blocIP(ip netip.Addr) string {
	_, k48 := s.lim.Key(ip)
	return "ip|" + k48
}

// blocCompte : bloc d'un ajout de passkey (session du compte h, pas d'adresse).
func blocCompte(h [16]byte) string { return "h|" + string(h[:]) }

// pseudoReserveLocked : une inscription vivante autre que sauf, venue d'un AUTRE bloc, a réservé
// l'empreinte px. Une inscription du même bloc (même connexion, clé HMAC du jour) ne bloque pas :
// sans cela, recharger la page ou recommencer une inscription rendait son propre pseudo
// « pas disponible » pendant 15 min (décision du 2 décembre). L'unicité finale reste garantie par
// la base à inscription/fin.
func (s *Service) pseudoReserveLocked(px [32]byte, sauf [32]byte, bloc string, now time.Time) bool {
	for k, e := range s.et.m {
		if k != sauf && e.sorte == etapeInscription && e.px == px && now.Before(e.expire) &&
			(bloc == "" || e.bloc != bloc) {
			return true
		}
	}
	return false
}

// oublierDefisDe : les étapes du compte h (suppression, bannissement).
func (s *Service) oublierDefisDe(h [16]byte) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for k, e := range s.et.m {
		if e.h == h {
			s.et.oterLocked(k)
		}
	}
}
