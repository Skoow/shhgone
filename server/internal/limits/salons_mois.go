package limits

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
)

// Salons des offres payantes (D42-86, décision du propriétaire du 3 décembre) : un compte dont un
// pass Plus ou Pro est valable (D42-61, rattaché au compte) crée des salons à la limite DU MOIS
// de son offre, de date à date (la remise à neuf de son pass), au lieu de SalonCreatesParCompte
// par jour et des limites par connexion (5 par connexion, 15 par /48), faites pour les comptes
// gratuits : un compte payant est identifié, et ses salons ouverts à la fois restent bornés
// (palier du compte, plafond des salons vivants du serveur).
//
// Compteur EN MÉMOIRE seulement, comme celui du jour (D42-78) : clé HMAC-SHA-256 de h sous une clé
// tirée au démarrage (jamais h en clair), avec le jour de la remise à neuf ; un redémarrage du
// serveur le remet à zéro (au plus une limite du mois de plus ce mois-là, signalé).
const (
	SalonsParMoisPlus = 60
	SalonsParMoisPro  = 200
)

// SalonsParMois : nouveaux salons par mois de l'offre o (1 Plus, 2 Pro) ; 0 sinon.
func SalonsParMois(o int) int {
	switch o {
	case 1:
		return SalonsParMoisPlus
	case 2:
		return SalonsParMoisPro
	}
	return 0
}

// moisSalons : compteurs du mois par compte payant (sous Limiter.mu).
type moisSalons struct {
	cle []byte
	m   map[[32]byte]moisCompte
}

type moisCompte struct {
	recharge int64 // jour UTC de la remise à neuf (secondes Unix) : la période du compteur
	n        int
}

func (l *Limiter) moisLocked() *moisSalons {
	if l.mois == nil {
		l.mois = &moisSalons{cle: make([]byte, 32), m: map[[32]byte]moisCompte{}}
		if _, err := rand.Read(l.mois.cle); err != nil {
			panic(err) // crypto/rand ne renvoie pas d'erreur sous Linux
		}
	}
	return l.mois
}

func (m *moisSalons) k(h [16]byte) [32]byte {
	mac := hmac.New(sha256.New, m.cle)
	mac.Write([]byte("salons-mois|"))
	mac.Write(h[:])
	return [32]byte(mac.Sum(nil))
}

// courant : compteur de la période recharge (remis à zéro si la période a changé) ; purge les
// périodes finies (aujourd'hui ≥ leur remise à neuf).
func (m *moisSalons) courantLocked(k [32]byte, recharge, auj int64) moisCompte {
	for x, c := range m.m {
		if c.recharge <= auj {
			delete(m.m, x)
		}
	}
	c := m.m[k]
	if c.recharge != recharge {
		c = moisCompte{recharge: recharge}
	}
	return c
}

// AllowSalonMois : création d'un salon par le compte h d'offre o, dont la période se termine au
// jour recharge (secondes Unix, UTC) : SalonsParMois(o) au plus par période, compté à l'appel ;
// tout ou rien. Offre inconnue ou période finie : refus.
func (l *Limiter) AllowSalonMois(h [16]byte, o int, recharge int64) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	auj := floorDiv(l.now().Unix(), day) * day
	max := SalonsParMois(o)
	if max == 0 || recharge <= auj {
		return false
	}
	m := l.moisLocked()
	k := m.k(h)
	c := m.courantLocked(k, recharge, auj)
	if c.n >= max {
		return false
	}
	c.n++
	m.m[k] = c
	return true
}

// RefundSalonMois : rend une création comptée par AllowSalonMois (refus du gestionnaire sans
// faute du client), dans la même période seulement.
func (l *Limiter) RefundSalonMois(h [16]byte, recharge int64) {
	l.mu.Lock()
	defer l.mu.Unlock()
	m := l.moisLocked()
	k := m.k(h)
	if c, ok := m.m[k]; ok && c.recharge == recharge && c.n > 0 {
		c.n--
		m.m[k] = c
	}
}

// SalonsMoisLeft : nouveaux salons encore possibles pour le compte h d'offre o pendant la
// période qui finit au jour recharge (lecture seule, D42-86).
func (l *Limiter) SalonsMoisLeft(h [16]byte, o int, recharge int64) int {
	l.mu.Lock()
	defer l.mu.Unlock()
	auj := floorDiv(l.now().Unix(), day) * day
	max := SalonsParMois(o)
	if max == 0 || recharge <= auj {
		return 0
	}
	m := l.moisLocked()
	k := m.k(h)
	c := m.courantLocked(k, recharge, auj)
	return max - min(c.n, max)
}
