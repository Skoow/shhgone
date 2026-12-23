package share

import (
	"errors"
	"maps"
	"slices"
	"sync"
)

// Part du stockage ouverte aux partages gratuits (D42-104, 5 décembre) : ensemble, les partages
// gratuits n'occupent pas plus de GratuitPart pour cent de StorageMax (50 par défaut, réglable
// par SHH_GRATUIT_PART de 10 à 90). Au-delà, une création ou un agrandissement gratuit est
// refusé (ErrGratuitSature, 503 gratuit_sature) ; le payant reste servi par la place restante.
//
// Le serveur ne garde la formule d'un partage nulle part en clair (tier.go, reprise.go) : la
// place des partages gratuits est donc comptée en mémoire seulement, par id interne (tiré par
// le serveur, sans lien avec l'expéditeur ni son adresse), avec une échéance au-delà de laquelle
// le partage a forcément disparu. Après un redémarrage, les partages finalisés qui pourraient être
// gratuits sont comptés comme gratuits (gratuitReprendre) ; les envois repris le sont de nouveau
// (Resume). Les pièces jointes des salons n'en font pas partie (StorageMax seulement).

// ErrGratuitSature : la part gratuite du stockage est pleine.
var ErrGratuitSature = errors.New("part gratuite du stockage pleine")

// GratuitPartDefaut : part par défaut, en pour cent (config.GratuitPartDefaut, même valeur).
const GratuitPartDefaut = 50

// gratuitVieMax : vie la plus longue d'un partage gratuit après sa création : fenêtre d'envoi
// (6 h, arrondie au quart d'heure), durée maximale (24 h, arrondie au quart d'heure) et marge
// de purgeWindow (lectures qui finissent, balayage).
const gratuitVieMax = uploadWindow + 900 + 24*3600 + 900 + purgeWindow

type placeGratuite struct {
	mu sync.Mutex
	p  map[string]gratuitPlace
}

type gratuitPlace struct {
	octets int64 // taille du fichier (réservation, puis taille finale)
	fin    int64 // secondes Unix : au-delà, le partage a disparu
}

// gratuitMax : octets que les partages gratuits peuvent occuper ensemble. La configuration
// borne la part de 10 à 90 (config.FromEnv) ; ici, 0 ou hors de 1 à 100 donne la part par
// défaut (jamais de part gratuite illimitée par oubli) ; 100 (tests) revient à StorageMax seul.
func (s *Service) gratuitMax() int64 {
	part := int64(s.GratuitPart)
	if part < 1 || part > 100 {
		part = GratuitPartDefaut
	}
	return partDe(s.StorageMax, part)
}

// partDe : ⌊max × part / 100⌋ exactement, sans débordement (max jusqu'à 2⁶³ − 1). max / 100 × part
// perdait jusqu'à 99 × part / 100 octets : avec 100 %, la part gratuite était plus petite que
// StorageMax, et un partage gratuit qui tenait juste dans le stockage était refusé par la part
// (gratuit_sature) au lieu d'être accepté.
func partDe(max, part int64) int64 {
	return max/100*part + max%100*part/100
}

// gratuitUtilise : place des partages gratuits encore vivants (les échus sont oubliés).
func (s *Service) gratuitUtilise(now int64) int64 {
	g := &s.gratuit
	g.mu.Lock()
	defer g.mu.Unlock()
	var n int64
	for id, e := range g.p {
		if e.fin <= now {
			delete(g.p, id)
			continue
		}
		n += e.octets
	}
	return n
}

// gratuitPeut : delta octets de plus tiennent dans la part gratuite (sous createMu).
func (s *Service) gratuitPeut(delta int64) error {
	if delta > 0 && s.gratuitUtilise(s.now())+delta > s.gratuitMax() {
		return ErrGratuitSature
	}
	return nil
}

// gratuitNoter : le partage gratuit id occupe octets jusqu'à fin (0 : échéance inchangée).
func (s *Service) gratuitNoter(id string, octets, fin int64) {
	g := &s.gratuit
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.p == nil {
		g.p = map[string]gratuitPlace{}
	}
	e, ok := g.p[id]
	if fin == 0 {
		if !ok {
			return // inconnu (redémarrage) : rien à noter
		}
		fin = e.fin
	}
	g.p[id] = gratuitPlace{octets: octets, fin: fin}
}

// gratuitReprendre (ROBUSTESSE-9, campagne d'essais du 6 décembre) : au démarrage, chaque
// partage finalisé (« ready » ou « draining ») qui POURRAIT être gratuit est compté comme gratuit,
// avec sa taille et son échéance connue plus la même marge : on surestime le gratuit, jamais le
// contraire (avant, un redémarrage rouvrait toute la part gratuite pendant jusqu'à 30 h). Un
// partage dont l'échéance tombe au-delà de la plus longue durée gratuite (24 h, arrondie au quart
// d'heure) est forcément payant : il n'est pas compté, sans quoi des partages payants de 7 jours
// fermeraient la part gratuite pendant une semaine. Rien n'est écrit : ni la formule, ni cette
// estimation (mémoire seulement, comme le reste de gratuit.go).
func (s *Service) gratuitReprendre() error {
	now := s.now()
	rows, err := s.DB.Query(`SELECT id, bucket, expires_at FROM shares
		WHERE state IN ('ready','draining') AND expires_at IS NOT NULL AND expires_at > ? AND expires_at <= ?`,
		now-purgeWindow, now+24*3600+900)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		var bucket int
		var exp int64
		if err := rows.Scan(&id, &bucket, &exp); err != nil {
			return err
		}
		s.gratuitNoter(id, totalSize(bucket), exp+purgeWindow)
	}
	return rows.Err()
}

// gratuitDisparus oublie les partages gratuits dont la ligne a disparu hors de ce processus
// (« shhdrop admin destroy » ou « wipe »). Sous createMu : Create note la place et écrit la ligne
// sous ce verrou.
func (s *Service) gratuitDisparus() error {
	s.createMu.Lock()
	defer s.createMu.Unlock()
	g := &s.gratuit
	g.mu.Lock()
	ids := slices.Collect(maps.Keys(g.p))
	g.mu.Unlock()
	presents, err := s.presents(ids)
	if err != nil {
		return err
	}
	for _, id := range ids {
		if !presents[id] {
			s.gratuitOublier(id)
		}
	}
	return nil
}

// gratuitOublier : le partage id a disparu (destroy).
func (s *Service) gratuitOublier(id string) {
	g := &s.gratuit
	g.mu.Lock()
	defer g.mu.Unlock()
	delete(g.p, id)
}

// GratuitUtilise : place occupée par les partages gratuits, en octets (tableau de bord et tests).
func (s *Service) GratuitUtilise() int64 { return s.gratuitUtilise(s.now()) }

// GratuitMax : part du plafond ouverte aux partages gratuits, en octets (tableau de bord).
func (s *Service) GratuitMax() int64 { return s.gratuitMax() }
