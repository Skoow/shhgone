package boites

import (
	"encoding/binary"
	"sync"
)

// Relais des trames aux WebSocket abonnés. Les abonnements d'une boîte sont rangés dans une des
// nbTranches tranches (deux premiers octets de la boîte : 1 Mio en tout), sous le verrou de la tranche, qui
// couvre aussi le dépôt (transaction et attente du disque, puis remise aux abonnés en direct) : les trames
// sont remises dans l'ordre des rangs, et un abonnement passe du rattrapage au direct sous ce verrou, après une
// dernière lecture (connexion.go) : aucune trame ne tombe entre les deux.

const nbTranches = 1 << 16

type tranche struct {
	mu      sync.Mutex
	abonnes map[[16]byte]map[*abonnement]struct{}
}

func (s *Service) tranche(id [16]byte) *tranche { return &s.tranches[binary.BigEndian.Uint16(id[:])] }

// inscrire : sous le verrou de la tranche.
func (t *tranche) inscrire(a *abonnement) {
	if t.abonnes == nil {
		t.abonnes = map[[16]byte]map[*abonnement]struct{}{}
	}
	m := t.abonnes[a.boite]
	if m == nil {
		m = map[*abonnement]struct{}{}
		t.abonnes[a.boite] = m
	}
	m[a] = struct{}{}
}

func (s *Service) desinscrire(a *abonnement) {
	t := s.tranche(a.boite)
	t.mu.Lock()
	defer t.mu.Unlock()
	m := t.abonnes[a.boite]
	delete(m, a)
	if len(m) == 0 {
		delete(t.abonnes, a.boite)
	}
}

// deposerRelayer : Deposer sous le verrou de la tranche de la boîte, puis les trames remises aux
// abonnés en direct ; les enregistrements 0x81 sont construits une fois pour tous. message :
// seau de la boîte (Limites.Message), refus ErrReessayer ; rendu si le dépôt est refusé.
func (s *Service) deposerRelayer(e [32]byte, depot [16]byte, ts [][]byte, retire *[16]byte, message func([16]byte) (func(), bool)) (uint64, error) {
	_, id := deriver(e)
	rendre, ok := message(id)
	if !ok {
		return 0, ErrReessayer
	}
	t := s.tranche(id)
	t.mu.Lock()
	defer t.mu.Unlock()
	premier, err := s.deposer(e, depot, ts, retire)
	if err != nil {
		rendre()
		return 0, err
	}
	var enrs [][]byte
	for a := range t.abonnes[id] {
		if enrs == nil {
			enrs = make([][]byte, len(ts))
			for i, x := range ts {
				enrs[i] = EnrTrameDe(id, premier+uint64(i), x)
			}
		}
		a.remettre(premier, enrs)
	}
	return premier, nil
}

// relayerVolatil : trame volatile de la boîte du jeton e remise aux abonnés en direct, sauf à
// la connexion qui l'envoie ; jamais rangée. File pleine : perdue (normal pour une volatile).
// Refus : ErrBoite ; en-tête invalide ou non volatil (ErrRequete).
func (s *Service) relayerVolatil(e [32]byte, trame []byte, sauf *connexion) error {
	if vol, err := LireEnTete4(trame); err != nil || !vol {
		return ErrRequete
	}
	_, id := deriver(e)
	t := s.tranche(id)
	t.mu.Lock()
	defer t.mu.Unlock()
	if _, err := s.Verifier(e); err != nil { // sous le verrou : rien après l'annonce de fermeture
		return err
	}
	var enr []byte
	for a := range t.abonnes[id] {
		if a.c == sauf || !a.direct {
			continue
		}
		if enr == nil {
			enr = EnrTrameDe(id, 0, trame)
		}
		a.c.ajouter(enr)
	}
	return nil
}

// creerPrevenir : Creer sous le verrou de la tranche de la boîte, puis les connexions des lecteurs
// retirés fermées en 4006 : elles l'apprennent en se réabonnant (0x84).
func (s *Service) creerPrevenir(e [32]byte, ls [][32]byte, jeton []byte) ([16]byte, error) {
	_, id := deriver(e)
	t := s.tranche(id)
	t.mu.Lock()
	defer t.mu.Unlock()
	if _, err := s.Creer(e, ls, jeton); err != nil {
		return id, err
	}
	gardes := make(map[[32]byte]bool, len(ls))
	for _, l := range ls {
		gardes[lecteur(l)] = true
	}
	for a := range t.abonnes[id] {
		if !gardes[a.lecteur] {
			a.c.arreter(CodeTropLent)
		}
	}
	return id, nil
}

// fermerPrevenir : Fermer sous le verrou de la tranche de la boîte, puis 0x88 à chacun de ses
// abonnés, en direct ou non (aucun abonnement ne s'inscrit entre les deux : connexion.abonner
// lit l'état sous ce verrou). Abonné sans place pour le recevoir : fermé en 4006, il l'apprendra
// en se réabonnant.
func (s *Service) fermerPrevenir(id [16]byte, j [32]byte) error {
	t := s.tranche(id)
	t.mu.Lock()
	defer t.mu.Unlock()
	if err := s.Fermer(id, j); err != nil {
		return err
	}
	enr := enrBoite(EnrFermee, id)
	for a := range t.abonnes[id] {
		if !a.c.mettre(enr) {
			a.c.arreter(CodeTropLent)
		}
	}
	return nil
}
