package salon

import (
	"encoding/binary"
	"errors"
	"time"
)

// Salon à entrée libre (conception docs/conception/specs/2026-12-08-salon-entree-libre-design.md
// §7.4, D42-113). Le serveur garde, pour chaque salon v4, trois sortes d'octets que seuls les
// membres savent ouvrir ou vérifier :
//   - la description du groupe : `R_d` (rang jusqu'auquel le déposant avait tout traité, aussi
//     lié à la description par son AEAD) et un blob de taille fixe chiffré sous `K_desc` ;
//   - une clé de retour par titulaire de siège : clé publique HPKE ‖ clé de sa feuille MLS ‖
//     signature de la feuille (1 312 octets, publics) ;
//   - un colis de rotation par siège restant (1 236 octets, chiffré pour sa clé de retour,
//     signé par la clé de rôle du créateur), déposé avec l'exclusion.
//
// Le serveur ne lit rien de tout cela : il n'a ni `K_desc`, ni le GroupInfo, ni les clés privées
// de retour, ni `K_maître_s'`. Il contrôle seulement les tailles, l'ordre des `R_d`, l'accès
// (jeton du salon ; exclu : ErrExcluded ; gestion : J_gestion) et la cadence.
//
// En mémoire (64 Kio par salon pour la description, 2,5 Ko par siège au plus), et dans la ligne
// de reprise (bloc de genre genreEntree, chiffré sous la clé de la conversation comme le reste
// de la ligne) quand la clé maîtresse est posée. Oubliés avec le siège (départ, exclusion) ou
// avec le salon (fin).

const (
	// TailleDescription : description scellée, toujours cette taille (moteur, description.rs).
	TailleDescription = 65536
	// TailleCleRetour : clé publique HPKE (X-Wing, 1 216) ‖ clé publique Ed25519 de la feuille
	// MLS du titulaire (32) ‖ signature de la feuille sur l'énoncé de la clé de retour (64).
	TailleCleRetour = 1216 + 32 + 64
	// TailleColis : colis de rotation (1 120 + 52 + 64).
	TailleColis = 1236
	// rafaleDepot, depotSeconde : dépôts (description, clé de retour) par siège, rafale de 5
	// puis 1 par seconde (conception §7.4).
	rafaleDepot  = 5
	depotSeconde = 1.0
	// genreEntree : bloc de la ligne de reprise qui porte l'état de l'entrée libre (n = 0).
	genreEntree = 2
)

var (
	// ErrSansDescription : aucune description déposée pour ce salon (salon v3, ou créateur qui
	// n'a pas encore ouvert son salon) : 404 no_description.
	ErrSansDescription = errors.New("salon: aucune description")
	// ErrSansColis : aucun colis pour ce titulaire : 404 no_parcel.
	ErrSansColis = errors.New("salon: aucun colis")
)

// Colis : colis de rotation d'un siège restant, déposé avec l'exclusion.
type Colis struct {
	Siege uint8
	Nonce [16]byte
	Blob  []byte
}

// CleRetour : clé de retour d'un titulaire présent (GET /api/rooms/return-keys).
type CleRetour struct {
	Siege uint8
	Nonce [16]byte
	Cle   []byte
}

// EnrDescription : 0x12, description à jour : `R_d` (8), sans rang (seq porte le dernier rang
// attribué), 17 octets. Les anciens clients l'ignorent.
func EnrDescription(seq, rD uint64) []byte {
	return binary.BigEndian.AppendUint64(enr(0x12, seq, 8), rD)
}

// plancherTramesLocked : premier rang servi à un nouveau titulaire du siège (arrivée, reprise),
// annoncé au rang seq : salon v4 (description déposée), le rang de la description courante,
// borné par le dernier renouvellement et la dernière rotation (rien d'avant n'est plus utile, ni
// servi) ; sinon le rang de son annonce, comme en v3. Jamais au-delà de seq. Appelé sous s.mu.
func (s *salon) plancherTramesLocked(seq uint64) uint64 {
	if s.desc == nil {
		return seq
	}
	return min(seq, max(s.rD, s.depart, s.rotSeq))
}

// depotLocked : un dépôt du siège n (description, clé de retour), sinon *Attente. Sous s.mu.
func (s *salon) depotLocked(n uint8, now time.Time) error {
	l := &s.limites[n]
	if l.depot.cap == 0 {
		l.depot = seau{jetons: rafaleDepot, cap: rafaleDepot, parSeconde: depotSeconde}
	}
	if ok, d := l.depot.prendre(now); !ok {
		return &Attente{Retry: d}
	}
	return nil
}

// membreActifLocked : mb vaut encore (sinon ErrExcluded ou ErrNotFound). Sous s.mu.
func (s *salon) membreActifLocked(mb Membre, now time.Time) error {
	if !s.membreLocked(mb, now) {
		return s.perimeLocked(mb, now)
	}
	return nil
}

// DeposerDescription : PUT /api/rooms/description. Acceptée si rD ≤ dernier rang attribué,
// rD ≥ R_d gardé (à égalité, la dernière remplace : même époque, carnet à jour d'un profil
// publié après le premier dépôt) et rD > rang de la dernière rotation (une
// description de l'ancien groupe ne remplace jamais celle du nouveau) ; sinon ErrStale. Taille
// fausse : ErrBadRequest. Diffuse 0x12.
func (m *Manager) DeposerDescription(mb Membre, rD uint64, blob []byte) error {
	if len(blob) != TailleDescription {
		return ErrBadRequest
	}
	s := mb.salon
	now := m.cfg.Now()
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.membreActifLocked(mb, now); err != nil {
		return err
	}
	if rD > s.seq || (s.desc != nil && rD < s.rD) || (s.rotSeq != 0 && rD <= s.rotSeq) {
		return ErrStale
	}
	if err := s.depotLocked(mb.siege, now); err != nil {
		return err
	}
	s.desc, s.rD = append([]byte(nil), blob...), rD
	s.salirEntreeLocked()
	s.diffuserLocked(EnrDescription(s.seq, rD), genreDescription, nil)
	return nil
}

// Description : GET /api/rooms/description → R_d et une copie du blob ; ErrSansDescription.
func (m *Manager) Description(mb Membre) (uint64, []byte, error) {
	s := mb.salon
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.membreActifLocked(mb, m.cfg.Now()); err != nil {
		return 0, nil, err
	}
	if s.desc == nil {
		return 0, nil, ErrSansDescription
	}
	return s.rD, append([]byte(nil), s.desc...), nil
}

// DeposerCleRetour : PUT /api/rooms/return-key, gardée pour le titulaire du jeton (remplace la
// précédente). Taille fausse : ErrBadRequest.
func (m *Manager) DeposerCleRetour(mb Membre, cle []byte) error {
	if len(cle) != TailleCleRetour {
		return ErrBadRequest
	}
	s := mb.salon
	now := m.cfg.Now()
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.membreActifLocked(mb, now); err != nil {
		return err
	}
	if err := s.depotLocked(mb.siege, now); err != nil {
		return err
	}
	s.sieges[mb.siege].retour = append([]byte(nil), cle...)
	s.salirEntreeLocked()
	return nil
}

// ColisDe : GET /api/rooms/parcel → copie du colis du titulaire ; ErrSansColis.
func (m *Manager) ColisDe(mb Membre) ([]byte, error) {
	s := mb.salon
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.membreActifLocked(mb, m.cfg.Now()); err != nil {
		return nil, err
	}
	c := s.sieges[mb.siege].colis
	if c == nil {
		return nil, ErrSansColis
	}
	return append([]byte(nil), c...), nil
}

// ClesRetour : GET /api/rooms/return-keys (X-Shh-Manage = J_gestion) → clés de retour des
// titulaires présents (siège, nonce_arrivée, clé), siège 0 compris s'il en a publié une.
// J_gestion d'aucun salon vivant : ErrNotFound ; salon pas en mémoire : liste vide.
func (m *Manager) ClesRetour(jGestion []byte) ([]CleRetour, error) {
	if len(jGestion) != 32 {
		return nil, ErrNotFound
	}
	now := m.cfg.Now()
	var id string
	if err := m.cfg.DB.QueryRow(`SELECT id FROM salons WHERE manage_v=? AND expires_at>? AND failed_attempts<?`,
		jGestion, now.Unix(), maxEssais).Scan(&id); err != nil {
		return nil, notFound(err)
	}
	m.mu.Lock()
	s := m.salons[id]
	m.mu.Unlock()
	if s == nil {
		return nil, nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.fini {
		return nil, ErrNotFound
	}
	var out []CleRetour
	for n, x := range s.sieges {
		if x != nil && x.retour != nil {
			out = append(out, CleRetour{Siege: uint8(n), Nonce: x.nonce, Cle: append([]byte(nil), x.retour...)})
		}
	}
	return out, nil
}

// entreeValide : description et colis d'une exclusion (ExclureReq), formes seulement : sans
// description, aucun colis ; colis de 1 236 octets, sièges distincts, jamais l'exclu ; R_d
// donné avec la description.
func (r ExclureReq) entreeValide() bool {
	if r.Description == nil {
		return len(r.Colis) == 0 && r.RD == 0
	}
	if len(r.Description) != TailleDescription || len(r.Colis) >= nbSieges {
		return false
	}
	var vus [nbSieges]bool
	for _, c := range r.Colis {
		if c.Siege >= nbSieges || vus[c.Siege] || len(c.Blob) != TailleColis || (r.Siege != nil && c.Siege == *r.Siege) {
			return false
		}
		vus[c.Siege] = true
	}
	return true
}

// appliquerEntreeLocked : partie « entrée libre » d'une rotation appliquée (0x09 au rang seq,
// sous s.mu) : description du nouveau groupe rangée avec le R_d du créateur (lié à son AEAD),
// colis remis à chaque titulaire nommé encore là (même nonce_arrivée), tous les autres colis
// oubliés (ils portent une clé périmée). Sans description (salon v3, ancien client) : la
// description de l'ancien groupe est oubliée (elle ferait entrer dans un groupe que plus personne
// ne lit).
func (s *salon) appliquerEntreeLocked(r ExclureReq, seq uint64) {
	s.rotSeq = seq
	for _, x := range s.sieges {
		if x != nil {
			x.colis = nil
		}
	}
	if r.Description == nil {
		s.desc, s.rD = nil, 0
		s.salirEntreeLocked()
		return
	}
	s.desc, s.rD = append([]byte(nil), r.Description...), min(r.RD, seq)
	for _, c := range r.Colis {
		if x := s.sieges[c.Siege]; x != nil && x.nonce == c.Nonce {
			x.colis = append([]byte(nil), c.Blob...)
		}
	}
	s.salirEntreeLocked()
	s.diffuserLocked(EnrDescription(s.seq, s.rD), genreDescription, nil)
}

// oublierEntreeLocked : fin du salon, tout est oublié. Sous s.mu.
func (s *salon) oublierEntreeLocked() {
	clear(s.desc)
	s.desc, s.rD, s.rotSeq = nil, 0, 0
}

// salirEntreeLocked : le bloc de l'entrée libre est à récrire dans la ligne de reprise.
func (s *salon) salirEntreeLocked() { s.p.entreeSale = true }

// encoderEntreeLocked : bloc genreEntree : rD (8) ‖ rotSeq (8) ‖ description présente (1)
// [‖ description] ‖ 20 × (présent (1) [‖ nonce (16) ‖ plancher des trames (8) ‖ retour présent
// (1) [‖ retour] ‖ colis présent (1) [‖ colis]]). Sous s.mu.
func (s *salon) encoderEntreeLocked() []byte {
	b := binary.BigEndian.AppendUint64(nil, s.rD)
	b = binary.BigEndian.AppendUint64(b, s.rotSeq)
	b = append(b, bit(s.desc != nil))
	b = append(b, s.desc...)
	for _, x := range s.sieges {
		b = append(b, bit(x != nil))
		if x == nil {
			continue
		}
		b = append(b, x.nonce[:]...)
		b = binary.BigEndian.AppendUint64(b, x.trames)
		b = append(b, bit(x.retour != nil))
		b = append(b, x.retour...)
		b = append(b, bit(x.colis != nil))
		b = append(b, x.colis...)
	}
	return b
}

// decoderEntree : bloc relu à la reprise, après les sièges. Illisible : rien n'est repris (les
// membres redéposent ; un membre restant sans colis demandera le nouveau lien). Un siège dont
// le titulaire a changé (autre nonce) ne reprend rien.
func (s *salon) decoderEntree(b []byte) {
	// Par défaut (ligne sans ce bloc : salon v3, ancienne version) : rattrapage depuis
	// l'annonce du titulaire, comme en v3.
	for _, x := range s.sieges {
		if x != nil {
			x.trames = x.borneEffaces()
		}
	}
	if b == nil {
		return
	}
	l := &lecteurEtat{b: b}
	rD, rot := l.u64(), l.u64()
	var desc []byte
	if l.b1() {
		desc = append([]byte(nil), l.octets(TailleDescription)...)
	}
	type parSiege struct {
		nonce         [16]byte
		trames        uint64
		retour, colis []byte
	}
	var lus [nbSieges]*parSiege
	for n := range nbSieges {
		if !l.b1() {
			continue
		}
		p := &parSiege{}
		copy(p.nonce[:], l.octets(16))
		p.trames = l.u64()
		if l.b1() {
			p.retour = append([]byte(nil), l.octets(TailleCleRetour)...)
		}
		if l.b1() {
			p.colis = append([]byte(nil), l.octets(TailleColis)...)
		}
		lus[n] = p
	}
	if l.err || len(l.b) != 0 || rD > s.seq || rot > s.seq {
		return
	}
	s.desc, s.rD, s.rotSeq = desc, rD, rot
	for n, p := range lus {
		if x := s.sieges[n]; x != nil && p != nil && p.nonce == x.nonce && p.trames <= s.seq {
			x.trames, x.retour, x.colis = p.trames, p.retour, p.colis
		}
	}
}
