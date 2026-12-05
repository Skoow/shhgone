package salon

import "time"

// Appels du salon (conception des appels §5.1, D42-66) : deux droits, comptés par le serveur
// avec son horloge (rien ne dépend de l'heure de l'appareil).
//
//   - Payant : un membre qui a Plus ou Pro dépense un jeton anonyme ; SON siège appelle alors
//     sans limite jusqu'à la fin du salon. En mémoire seulement (empreinte du jeton de membre et
//     heure de fin) : ni le jeton anonyme, ni l'offre ; perdu au redémarrage (un nouveau jeton
//     est alors présenté au prochain appel).
//   - Gratuit : une fenêtre de AppelGratuitDuree par salon, ouverte par la première demande
//     gratuite ; tout membre sans droit payant y entre jusqu'à sa fin ; puis AttenteGratuite
//     sans appel gratuit dans ce salon. En mémoire seulement (une heure par salon).
//
// La coupure ne dépend pas du site : les identifiants du relais donnés pour la fenêtre gratuite
// échoient à sa fin, et le relais ferme alors l'allocation (deploy/shhcheck/turn.go).

const (
	// AppelGratuitDuree : durée d'un appel gratuit (décision du propriétaire, 2 décembre).
	AppelGratuitDuree = 2 * time.Minute
	// AttenteGratuite : attente après un appel gratuit avant le suivant, dans le même salon.
	AttenteGratuite = 30 * time.Minute
	// gratuitMin : en deçà, la fenêtre est trop près de sa fin pour y entrer (attente).
	gratuitMin = 10 * time.Second
)

// membreActuelLocked : mb occupe encore son siège (ni parti, ni exclu, ni remplacé) dans un
// salon vivant à now. Appelé sous s.mu.
func membreActuelLocked(s *salon, mb Membre, now time.Time) error {
	if s.fini || !now.Before(s.expires) {
		return ErrNotFound
	}
	if _, ok := s.revoques[mb.jetonV]; ok {
		return ErrExcluded
	}
	if mb.siege >= nbSieges || s.sieges[mb.siege] == nil || s.sieges[mb.siege].jetonV != mb.jetonV {
		return ErrNotFound
	}
	return nil
}

// avant : la plus proche de deux heures.
func avant(a, b time.Time) time.Time {
	if b.Before(a) {
		return b
	}
	return a
}

// noterFinAppelLocked : tableau de bord (Stats lit appelsFin sans verrou). Sous s.mu.
func noterFinAppelLocked(s *salon, fin time.Time) {
	if fin.Unix() > s.appelsFin.Load() {
		s.appelsFin.Store(fin.Unix())
	}
}

// AppelPaye : temps restant du droit payant du siège de mb (jamais au-delà de la fin du salon,
// qu'un renouvellement peut rapprocher), ou faux s'il n'en a pas. Erreur si mb n'est plus membre.
func (m *Manager) AppelPaye(mb Membre) (time.Duration, bool, error) {
	s := mb.salon
	if s == nil {
		return 0, false, ErrNotFound
	}
	now := m.cfg.Now()
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := membreActuelLocked(s, mb, now); err != nil {
		return 0, false, err
	}
	fin, ok := s.appelsPayes[mb.jetonV]
	if !ok {
		return 0, false, nil
	}
	reste := avant(fin, s.expires).Sub(now)
	if reste < time.Second {
		return 0, false, nil
	}
	return reste, true, nil
}

// OuvrirAppelPaye : droit payant pour le siège de mb jusqu'à la fin du salon (après la
// vérification d'un jeton payant par l'appelant). deja : le siège l'avait déjà (deux demandes en
// même temps : le second jeton est à rendre). Un renouvellement ne le prolonge pas.
func (m *Manager) OuvrirAppelPaye(mb Membre) (reste time.Duration, deja bool, err error) {
	s := mb.salon
	if s == nil {
		return 0, false, ErrNotFound
	}
	now := m.cfg.Now()
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := membreActuelLocked(s, mb, now); err != nil {
		return 0, false, err
	}
	if fin, ok := s.appelsPayes[mb.jetonV]; ok && avant(fin, s.expires).Sub(now) >= time.Second {
		return avant(fin, s.expires).Sub(now), true, nil
	}
	if s.appelsPayes == nil {
		s.appelsPayes = map[[32]byte]time.Time{}
	}
	s.appelsPayes[mb.jetonV] = s.expires
	noterFinAppelLocked(s, s.expires)
	return s.expires.Sub(now), false, nil
}

// AppelGratuit : entrée dans la fenêtre gratuite du salon de mb. ttl > 0 : durée des
// identifiants (jusqu'à la fin de la fenêtre, jamais au-delà de la fin du salon) et attente,
// délai avant le prochain appel gratuit compté depuis maintenant ; ttl = 0 : refus, attente
// dit quand réessayer et finit dit si c'est parce qu'une fenêtre ouverte se termine dans moins
// de gratuitMin (sinon : attente après une fenêtre). nouveau : cette demande a ouvert la fenêtre.
//
// Décision du propriétaire du 6 décembre (campagne d'essais, n° 8) : la fenêtre part au premier
// décroché. Le site de l'appelant gratuit ne demande donc pas d'identifiants pour faire sonner
// (il sonde seulement, AppelGratuitSonde) ; la première demande d'identifiants gratuits vient
// de celui qui décroche (ou rejoint), et c'est elle qui ouvre la fenêtre. Sans personne pour
// décrocher, rien n'est ouvert ni compté.
func (m *Manager) AppelGratuit(mb Membre) (ttl, attente time.Duration, nouveau, finit bool, err error) {
	return m.appelGratuit(mb, true)
}

// AppelGratuitSonde : comme AppelGratuit, sans rien ouvrir ni donner (ttl > 0 : un appel gratuit
// est possible maintenant, pour ttl au plus ; une fenêtre pas encore ouverte compte pour
// AppelGratuitDuree).
func (m *Manager) AppelGratuitSonde(mb Membre) (ttl, attente time.Duration, finit bool, err error) {
	ttl, attente, _, finit, err = m.appelGratuit(mb, false)
	return ttl, attente, finit, err
}

func (m *Manager) appelGratuit(mb Membre, ouvrir bool) (ttl, attente time.Duration, nouveau, finit bool, err error) {
	s := mb.salon
	if s == nil {
		return 0, 0, false, false, ErrNotFound
	}
	now := m.cfg.Now()
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := membreActuelLocked(s, mb, now); err != nil {
		return 0, 0, false, false, err
	}
	debut := s.appelLibre
	fin := debut.Add(AppelGratuitDuree)
	rappel := fin.Add(AttenteGratuite)
	switch {
	case debut.IsZero() || !now.Before(rappel):
		debut, nouveau = now, true
		fin, rappel = now.Add(AppelGratuitDuree), now.Add(AppelGratuitDuree+AttenteGratuite)
	case !now.Before(fin):
		return 0, rappel.Sub(now), false, false, nil
	case fin.Sub(now) < gratuitMin:
		return 0, rappel.Sub(now), false, true, nil
	}
	ttl = avant(fin, s.expires).Sub(now)
	if ttl < time.Second {
		return 0, rappel.Sub(now), false, false, nil
	}
	if !ouvrir {
		return ttl, 0, false, false, nil
	}
	s.appelLibre = debut
	noterFinAppelLocked(s, now.Add(ttl))
	return ttl, rappel.Sub(now), nouveau, false, nil
}
