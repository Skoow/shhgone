package salon

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"sync"
	"time"

	"github.com/skoow/shhdrop/server/internal/paris"
)

// Salons créés par jour et par compte (décision du propriétaire du 8 décembre, D42-109 ; reprend
// D42-78, retiré par D42-101 et D42-106) : un compte gratuit crée 1 salon par jour de Paris ;
// rejoindre reste sans limite ; Plus et Pro n'ont aucune limite d'offre (Palier.Salons = 0).
// Compté en mémoire seulement, sous une clé HMAC-SHA-256 du compte tirée chaque jour
// (crypto/rand, jamais écrite) : ni h en clair, ni lien d'un jour à l'autre ; tout est oublié à
// minuit à Paris (et au redémarrage : au plus une création de plus ce jour-là, comme toutes les
// limites en mémoire). Seule une création réussie compte : un refus (palier, service occupé,
// conflit) ne prend rien. Un salon détruit le jour même reste compté (c'est une création).

// JourAtteint : salons créés du jour déjà atteints pour ce compte (429 salon_jour) ; Retry :
// jusqu'au prochain minuit à Paris.
type JourAtteint struct{ Retry time.Duration }

func (e *JourAtteint) Error() string { return "salon: salons créés du jour atteints" }

// creesDuJour : compteur des créations du jour par compte.
type creesDuJour struct {
	mu   sync.Mutex
	jour int64
	cle  [32]byte
	n    map[[32]byte]int
}

// tourner change de jour si besoin (nouvelle clé, compteurs vidés) ; sous c.mu.
func (c *creesDuJour) tourner(now time.Time) {
	if d := paris.Jour(now); d != c.jour || c.n == nil {
		c.jour = d
		if _, err := rand.Read(c.cle[:]); err != nil {
			panic(err) // crypto/rand ne renvoie pas d'erreur sous Linux
		}
		c.n = map[[32]byte]int{}
	}
}

func (c *creesDuJour) cleDe(h [16]byte) [32]byte {
	m := hmac.New(sha256.New, c.cle[:])
	m.Write(h[:])
	return [32]byte(m.Sum(nil))
}

// verifier : nil si le compte h peut encore créer un salon aujourd'hui (max par jour, 0 : sans
// limite), *JourAtteint sinon.
func (c *creesDuJour) verifier(h [16]byte, max int, now time.Time) error {
	if max <= 0 {
		return nil
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	c.tourner(now)
	if c.n[c.cleDe(h)] >= max {
		return &JourAtteint{Retry: paris.JusquaMinuit(now)}
	}
	return nil
}

// compter : une création réussie du compte h (seulement si sa limite du jour existe).
func (c *creesDuJour) compter(h [16]byte, max int, now time.Time) {
	if max <= 0 {
		return
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	c.tourner(now)
	c.n[c.cleDe(h)]++
}
