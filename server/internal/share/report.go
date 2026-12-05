package share

import (
	"database/sql"
	"errors"
	"strings"
	"sync"
)

// Signalement d'un partage : un signalement n'efface plus le partage à lui seul. Chaque
// ouverture vaut une voix, prouvée par son octroi signé (grant.go) et par K_preuve (le mot de
// passe) ; le partage est effacé pour tous, sans grâce (flux coupés, spec §41.8), quand les voix
// atteignent la moitié des ouvertures permises (max_opens), arrondie au-dessus, et au moins 2
// dès que 2 ouvertures sont permises : 1 sur 1, 2 sur 2, 2 sur 3, 3 sur 5, 5 sur 10, 10 sur 20
// (« 1 sur 2 » laissait un seul destinataire effacer le partage de
// l'autre). Un seul signalement ne suffit donc jamais pour un partage destiné à plusieurs, sauf
// en catégorie 1 (terrorisme) ou 2 (abus sexuels sur mineurs) : une seule voix l'efface alors
// (ReportCat ; décision du propriétaire du 6 décembre, campagne d'essais, n° 1).
// Une voix par connexion (décision du propriétaire, 1er décembre, D42-43) : la même connexion
// qui signale avec une autre de ses ouvertures ne compte pas une voix de plus, avec ou sans
// compte. La connexion est la clé pseudonymisée du jour (limits.Connexion : jamais l'adresse),
// gardée en mémoire seulement, oubliée avec le partage. Limites assumées : un redémarrage du
// serveur oublie ces clés (les voix, elles, restent) ; qui change de réseau (VPN, 4G) compte
// comme une autre connexion ; plusieurs personnes derrière la même connexion n'ont qu'une voix.
//
// Les voix vivent en mémoire, et dans shares_ouvertures.voix (D42-31 : un redémarrage ne les
// efface plus) : ni adresse, ni catégorie, ni identité ; seulement le numéro d'ouverture,
// oublié quand le partage est effacé (destroy, ON DELETE CASCADE) ou, au plus tard, par le
// balayage après son échéance (Sweep).

// ErrStillOpen : destruction par un destinataire alors que d'autres ouvertures restent
// possibles, ou par un autre que le dernier (409 still_open) ; seul le dernier destinataire
// (son octroi porte n = opens_issued, partage « draining »), ou l'expéditeur, peut détruire.
var ErrStillOpen = errors.New("d'autres ouvertures restent possibles")

// ReportsNeeded : voix qui effacent un partage de maxOpens ouvertures permises.
func ReportsNeeded(maxOpens int) int {
	return max(min(2, maxOpens), (maxOpens+1)/2, 1)
}

type reportBox struct {
	mu sync.Mutex
	m  map[string]*reportEntry
}

type reportEntry struct {
	exp   int64
	votes map[int]struct{}
	// Connexions qui ont déjà une voix (clés pseudonymisées, en mémoire seulement) → leur ouverture.
	qui map[string]int
}

// partsDe : les clés d'une connexion (« aujourd'hui|hier », limits.Connexion) ; vide : aucune.
func partsDe(qui string) []string {
	if qui == "" {
		return nil
	}
	return strings.Split(qui, "|")
}

// vote inscrit la voix de l'ouverture n ; rend le nombre de voix et si elle est nouvelle (la
// même ouverture qui signale de nouveau, ou la même connexion avec une autre ouverture, ne
// compte ni une voix ni un signalement de plus). qui vide : pas de contrôle de connexion.
func (b *reportBox) vote(id string, n int, exp int64, qui string) (int, bool) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.m == nil {
		b.m = map[string]*reportEntry{}
	}
	e := b.m[id]
	if e == nil {
		e = &reportEntry{votes: map[int]struct{}{}, qui: map[string]int{}}
		b.m[id] = e
	}
	e.exp = max(e.exp, exp)
	if _, deja := e.votes[n]; deja {
		return len(e.votes), false
	}
	parts := partsDe(qui)
	for _, p := range parts {
		if _, vu := e.qui[p]; vu {
			return len(e.votes), false
		}
	}
	e.votes[n] = struct{}{}
	for _, p := range parts {
		e.qui[p] = n
	}
	return len(e.votes), true
}

// purge oublie les voix des partages échus (appelée par Sweep).
func (b *reportBox) purge(now int64) {
	b.mu.Lock()
	defer b.mu.Unlock()
	for k, e := range b.m {
		if e.exp <= now {
			delete(b.m, k)
		}
	}
}

// unvote retire la voix de l'ouverture n (rangement en base échoué).
func (b *reportBox) unvote(id string, n int) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if e := b.m[id]; e != nil {
		delete(e.votes, n)
		for p, m := range e.qui {
			if m == n {
				delete(e.qui, p)
			}
		}
	}
}

func (b *reportBox) forget(id string) {
	b.mu.Lock()
	defer b.mu.Unlock()
	delete(b.m, id)
}

// Report : signalement par un destinataire (K_accès, K_preuve et l'octroi de son ouverture).
// K_preuve faux : un essai de mot de passe, comme Unlock. Octroi faux, d'un autre partage ou
// échu : ErrGrantInvalid, sans essai. Rend si cette voix a effacé le partage, et si elle est
// nouvelle (les compteurs ne comptent qu'une voix nouvelle). Un partage déjà fermé aux
// ouvertures (échu, essais épuisés, détruit) ou encore en envoi : ErrNotFound, rien n'est coupé.
func (s *Service) Report(kAcces, kPreuve []byte, grant string) (gone, nouvelle bool, err error) {
	return s.ReportDe(kAcces, kPreuve, grant, "")
}

// ReportDe : Report, avec la clé pseudonymisée de la connexion (limits.Connexion) : une voix
// par connexion et par partage.
func (s *Service) ReportDe(kAcces, kPreuve []byte, grant, qui string) (gone, nouvelle bool, err error) {
	return s.ReportCat(kAcces, kPreuve, grant, qui, false)
}

// ReportCat : ReportDe ; grave (catégorie 1, terrorisme, ou 2, abus sexuels sur mineurs) : une
// seule voix efface le partage pour tous, quel que soit le nombre d'ouvertures permises
// (décision du propriétaire du 6 décembre, campagne d'essais, n° 1). Mêmes vérifications
// (mot de passe, octroi) avant : seul un destinataire qui a ouvert le partage peut le faire.
func (s *Service) ReportCat(kAcces, kPreuve []byte, grant, qui string, grave bool) (gone, nouvelle bool, err error) {
	v := Verifier(kAcces)
	if v == nil {
		return false, false, ErrNotFound
	}
	now := s.now()
	var id, state string
	var proofV []byte
	var maxOpens, exp sql.NullInt64 // NULL pendant l'envoi : introuvable, comme partout (pas de 500)
	err = s.DB.QueryRow(`SELECT id, proof_v, state, max_opens, expires_at FROM shares WHERE access_v=?2 AND `+alive, now, v).
		Scan(&id, &proofV, &state, &maxOpens, &exp)
	if err != nil {
		return false, false, notFound(err)
	}
	if state == "uploading" || !maxOpens.Valid || !exp.Valid {
		return false, false, ErrNotFound
	}
	mu := s.attemptLock(id)
	mu.Lock()
	defer mu.Unlock()
	var failed int
	if err := s.DB.QueryRow(`SELECT failed_attempts FROM shares WHERE id=?`, id).Scan(&failed); err != nil {
		return false, false, notFound(err)
	}
	if failed >= maxAttempts {
		return false, false, ErrNotFound
	}
	if err := s.bloque(id, qui); err != nil {
		return false, false, err
	}
	if !match(kPreuve, proofV) {
		if _, err := s.countFailure(id, qui); err != nil && !errors.Is(err, ErrNotFound) {
			return false, false, err
		}
		return false, false, ErrNotFound
	}
	n, ok := s.verifyGrant(id, grant)
	if !ok {
		return false, false, ErrGrantInvalid
	}
	voix, nouvelle := s.reports.vote(id, int(n), exp.Int64, qui)
	if nouvelle {
		// Rangée avant la réponse (D42-31) : un redémarrage ne remet pas les voix à zéro.
		if err := s.rangerVoix(id, int(n)); err != nil {
			s.reports.unvote(id, int(n))
			return false, false, err
		}
	}
	if !grave && voix < ReportsNeeded(int(maxOpens.Int64)) {
		return false, nouvelle, nil
	}
	s.reports.forget(id)
	if err := s.retirerAvecCause(id, false, FinSignalement); err != nil {
		return false, nouvelle, err
	}
	return true, nouvelle, nil
}
