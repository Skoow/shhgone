package salon

import (
	"errors"
	"math"
	"slices"
	"sort"
	"syscall"
	"time"
)

// Relais et stockage des trames (protocole du salon) : chaque trame reçue prend
// le rang suivant du salon, sous son verrou. Une trame non volatile est écrite dans la
// conversation (chiffrée, sans rang, siège, heure ni drapeau en clair), hors du verrou du
// salon, puis indexée en mémoire sous ce verrou (Recevoir) ; une volatile n'est ni écrite ni
// indexée (son rang est consommé : trou normal). La diffusion aux connexions en direct, rangée
// ou non, se fait sous le verrou du salon (connexion.go).

// entree : trame non volatile rangée, 32 octets (TestTailleEntree ; 24 avant les 20 sièges,
// D42-102 : attendus sur 32 bits ; config.salonFrameMem budgète 64 o).
// recuMs : heure de réception du serveur (ms Unix), jamais lue dans la trame ; elle ne décroît
// jamais quand seq croît (ranger) et décide de l'effacement à VieMessageMax (effacement.go).
// emplacement : numéro dans la conversation, ou effaceMarque une fois l'emplacement écrasé
// (retrait, règle, VieMessageMax). attendus : lecteurs attendus d'un message (règles 1 à
// 3, ou pièce liée à la réception : drapeauPiece), un bit par siège (bitSiege ; sièges occupés à
// la réception, moins l'expéditeur), retirés à chaque lecture, départ ou reprise
// (effacement.go) ; 0 pour les autres trames, et pour toute trame effacée (les sièges qui
// n'avaient pas lu un message effacé à VieMessageMax sont comptés dans siege.expires). La pièce
// liée d'une trame est rangée à part (salon.pieces).
type entree struct {
	seq         uint64
	recuMs      int64
	emplacement uint32
	attendus    uint32
	siege       uint8
	drapeaux    uint8
}

// effaceMarque : jamais un numéro d'emplacement (Conversation.Ajouter s'arrête à
// math.MaxUint32 − 1, ErrPleine).
const effaceMarque = math.MaxUint32

func (e entree) efface() bool { return e.emplacement == effaceMarque }

// membreLocked : mb désigne toujours le titulaire actuel de son siège (même rang d'émission,
// unique dans le salon), dans un salon ni fini ni échu. Un jeton remplacé (reprise), oublié
// (départ) ou d'un salon détruit ne vaut plus rien. Appelé sous s.mu.
func (s *salon) membreLocked(mb Membre, now time.Time) bool {
	if s.fini || !now.Before(s.expires) || mb.siege >= nbSieges {
		return false
	}
	x := s.sieges[mb.siege]
	return x != nil && x.emis == mb.emis
}

// perimeLocked : erreur d'un membre qui ne l'est plus (membreLocked faux) : ErrExcluded pour
// un jeton révoqué par une exclusion (son siège est pourtant libéré), ErrNotFound sinon
// (salon fini ou échu, jeton remplacé ou oublié). Appelé sous s.mu.
func (s *salon) perimeLocked(mb Membre, now time.Time) error {
	if !s.fini && now.Before(s.expires) {
		if _, ok := s.revoques[mb.jetonV]; ok {
			return ErrExcluded
		}
	}
	return ErrNotFound
}

// Recevoir range la trame de mb et rend son rang. En-tête invalide (taille, marque, bit
// réservé) : ErrBadRequest, aucun rang consommé. lien (facultatif) : pièce
// « ready » de ce salon et de cet auteur, pas encore liée, pour une trame non volatile
// (pieceLiableLocked) ; elle suit ensuite la vie de la trame (retrait, règle, lectures, fin du
// salon). Trame volatile ou pièce d'un autre auteur : ErrBadRequest sans rang consommé ;
// pièce disparue, pas prête ou déjà liée : trame rangée sans lien. Membre
// périmé : ErrNotFound ; exclu : ErrExcluded (perimeLocked, de même pour Retirer, Quitter et
// Lu). Erreur d'écriture de la conversation (ErrES, fixe) : trame non rangée,
// aucun rang consommé. Règles 1 à 3 (« vu par tous + délai », effacement.go) : lecteurs
// attendus rangés ; expéditeur seul : échéance rangée tout de suite (maintenant + délai).
//
// Trois temps pour une trame non volatile (l'écriture se faisait sous le verrou du salon, où
// elle attendait la borne des appels disque ; une borne saturée figeait l'entretien de tous les
// salons et le tableau de bord) :
//  1. admettre, sous le verrou du salon : membre, pièce, plafonds, seaux ;
//  2. écriture dans la conversation, HORS du verrou du salon, sous la borne des écritures
//     (Manager.ecr) : seule l'expéditrice attend le disque ;
//  3. ranger, sous le verrou du salon : rang, index, lecteurs attendus, diffusion.
//
// Le rang est donné au temps 3 : l'ordre des rangs est celui des verrous du temps 3, pas
// celui des emplacements du fichier (l'index garde l'emplacement de chaque rang). Entre les
// temps 1 et 3 : membre parti, exclu ou remplacé, ou salon fini → la trame n'est pas rangée
// (son emplacement est écrasé, ecraser), erreur de perimeLocked ; salon renouvelé → la trame
// est d'après le renouvellement : récrite dans la nouvelle conversation ; plafond global des
// trames en mémoire dépassé d'au plus une trame par siège qui écrit en même temps
// (accepté, comme pour le disque ci-dessous).
//
// Garde-fous, sans rang consommé ni jeton pris : trame non volatile alors que
// l'usage (partages, pièces, conversations) plus un palier de conversation dépasse StorageMax,
// ou usage illisible, ou plafond global des trames en mémoire atteint (globAtteint ; aucun
// plafond de trames par salon depuis le 7 décembre, décision du propriétaire) → ErrPlein
// (0x0C), avant les seaux ; seaux du siège vides (limites.go) → *Attente (0x0B). Les jetons
// sont pris avant l'écriture et rendus si Ajouter échoue : disque réellement plein (ENOSPC,
// EDQUOT) → ErrPlein ; toute autre erreur → rendue telle quelle (fermeture 1011). Ajouter
// ramène le fichier à sa taille d'avant ; si ce Truncate échoue, la conversation devient
// inutilisable (ErrInutilisable aux trames suivantes, 1011) : ErrPlein est rendu quand même
// pour cette trame, jamais écrite.
func (m *Manager) Recevoir(mb Membre, trame []byte, lien *[16]byte) (uint64, error) {
	s := mb.salon
	if s == nil {
		return 0, ErrNotFound
	}
	h, err := LireEnTete(trame)
	if err != nil || lien != nil && h.Volatile {
		return 0, ErrBadRequest
	}
	// Usage lu avant s.mu (Manager.plein) : des trames rangées en même temps dans d'autres
	// salons, ou des partages créés en même temps, peuvent dépasser StorageMax d'autant : au
	// plus un palier (TaillePalier) par Recevoir simultané. Accepté :
	// la création d'un salon garde 2 Gio de marge.
	plein := !h.Volatile && m.plein(TaillePalier)
	conv, seq, err := m.admettre(s, mb, h, trame, lien, plein)
	for conv != nil {
		var e uint32
		var errE error
		_ = m.ecr.Do(func() error { e, errE = conv.Ajouter(trame); return nil })
		seq, conv, err = m.ranger(s, mb, h, trame, lien, conv, e, errE)
	}
	return seq, err
}

// admettre : premier temps de Recevoir, sous le verrou du salon. Trame volatile : rang
// consommé, relayée, rien d'autre à faire (conv nil). Trame non volatile admise : la
// conversation où l'écrire.
func (m *Manager) admettre(s *salon, mb Membre, h EnTete, trame []byte, lien *[16]byte, plein bool) (*Conversation, uint64, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := m.cfg.Now()
	if !s.membreLocked(mb, now) {
		return nil, 0, s.perimeLocked(mb, now)
	}
	if lien != nil {
		if _, err := s.pieceLiableLocked(mb, *lien); err != nil {
			return nil, 0, err
		}
	}
	// Plafond global des trames rangées en mémoire, tous salons confondus, avec une part
	// réservée à chaque salon (globAtteint) : 0x0C ; les volatiles passent encore. Une trame
	// effacée (lecture par tous puis délai, 24 h, retrait) rend sa place.
	if plein || !h.Volatile && s.globAtteint() {
		return nil, 0, ErrPlein
	}
	if !m.sansLimiteSiege {
		if d := s.limites[mb.siege].prendre(now, !h.Volatile); d > 0 {
			return nil, 0, &Attente{Retry: d}
		}
	}
	if !s.rangLibreLocked() {
		if !m.sansLimiteSiege {
			s.limites[mb.siege].rendre(!h.Volatile)
		}
		return nil, 0, &Attente{Retry: time.Second} // réserve des rangs pas encore écrite (persistance.go)
	}
	if h.Volatile {
		s.seq++
		s.relayerLocked(mb.siege, now.UnixMilli(), trame)
		return nil, s.seq, nil
	}
	return s.conv, 0, nil
}

// ranger : troisième temps de Recevoir, sous le verrou du salon : la trame vient d'être écrite
// à l'emplacement e de conv (ou errE). Rend le rang, ou la conversation où récrire la trame
// (salon renouvelé pendant l'écriture), ou l'erreur.
func (m *Manager) ranger(s *salon, mb Membre, h EnTete, trame []byte, lien *[16]byte, conv *Conversation,
	e uint32, errE error) (uint64, *Conversation, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	// Heure lue sous le verrou : recuMs ne décroît jamais quand seq croît (TestHeureMonotone).
	now := m.cfg.Now()
	if !s.membreLocked(mb, now) {
		// Parti, exclu, remplacé, ou salon fini pendant l'écriture : jamais rangée ni servie.
		if errE == nil && s.conv == conv {
			s.aEcraser = append(s.aEcraser, e)
		}
		return 0, nil, s.perimeLocked(mb, now)
	}
	if s.conv != conv {
		return 0, s.conv, nil // renouvelé pendant l'écriture : conv est détruite avec son fichier
	}
	if errE != nil {
		if !m.sansLimiteSiege {
			s.limites[mb.siege].rendre(true) // trame non rangée : jetons rendus
		}
		if errors.Is(errE, syscall.ENOSPC) || errors.Is(errE, syscall.EDQUOT) {
			return 0, nil, ErrPlein
		}
		return 0, nil, errE
	}
	var p *piece // nil : trame sans lien (aucun, ou pièce disparue, pas prête, déjà liée)
	if lien != nil {
		p, _ = s.pieceLiableLocked(mb, *lien) // auteur déjà vérifié (admettre)
	}
	// Règles 1 à 3, et message de fichier (pièce liée) : lecteurs attendus (sièges occupés, moins
	// l'expéditeur) ; règles 1 à 3, expéditeur seul : personne à attendre, l'échéance part tout
	// de suite (effacement.go). Une pièce liée marque la trame (drapeauPiece) : un message soumis
	// à VieMessageMax même en règle 0, et sans échéance après lecture.
	if !s.rangLibreLocked() {
		s.aEcraser = append(s.aEcraser, e) // écrite, jamais rangée
		if !m.sansLimiteSiege {
			s.limites[mb.siege].rendre(true)
		}
		return 0, nil, &Attente{Retry: time.Second}
	}
	var attendus uint32
	_, avecDelai := delaiApresLecture(h.Regle)
	if avecDelai || p != nil {
		attendus = s.attendusLocked(mb.siege)
	}
	drapeaux := trame[len(marque)]
	if p != nil {
		drapeaux |= drapeauPiece
	}
	// Heure de réception jamais inférieure à celle de la trame précédente (horloge murale qui
	// recule) : l'effacement à VieMessageMax parcourt l'index dans l'ordre (expirerLocked).
	recuMs := now.UnixMilli()
	if k := len(s.index); k > 0 {
		recuMs = max(recuMs, s.index[k-1].recuMs)
	}
	s.seq++
	s.index = append(s.index, entree{seq: s.seq, emplacement: e, recuMs: recuMs, siege: mb.siege,
		drapeaux: drapeaux, attendus: attendus})
	s.vivantes++
	s.globInc()
	if avecDelai && attendus == 0 {
		s.echeanceLocked(h.Regle, s.seq, now.UnixMilli())
	}
	s.relayerLocked(mb.siege, recuMs, trame)
	if p != nil {
		s.lierLocked(p, s.seq)
	}
	return s.seq, nil, nil
}

// Retirer écrase la trame non volatile de rang seq si mb en est l'auteur : même siège et rang
// postérieur à l'arrivée (0x02) de l'occupant actuel, qu'une reprise (0x0A) ne change pas ; au
// siège 0, toujours le créateur, tout depuis la création. Une trame d'un ancien titulaire d'un
// siège invité n'est pas à lui.
// Toute autre trame (autre auteur, volatile, rang inconnu, déjà effacée) : ignorée sans
// erreur. Membre périmé : ErrNotFound. Effacement commun (effacerLocked), sans 0x0E : la
// trame est marquée effacée sous le verrou du salon, puis son emplacement écrasé hors du
// verrou (ecraser) ; échec de cette écriture → ErrES, la trame n'étant quand même plus servie.
func (m *Manager) Retirer(mb Membre, seq uint64) error {
	s := mb.salon
	if s == nil {
		return ErrNotFound
	}
	defer m.purger(s) // pièce liée : fichier et ligne effacés hors du verrou
	if err := m.retirer(s, mb, seq); err != nil {
		return err
	}
	// Effacement rangé d'abord (persistance.go) : l'emplacement n'est écrasé qu'ensuite, et la
	// trame retirée ne revient jamais après un plantage.
	if err := m.persister(s); err != nil {
		return nil // trame déjà plus servie ; écrasée après une passe réussie
	}
	return m.ecraser(s)
}

func (m *Manager) retirer(s *salon, mb Membre, seq uint64) error {
	now := m.cfg.Now()
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.membreLocked(mb, now) {
		return s.perimeLocked(mb, now)
	}
	i := s.chercherLocked(seq)
	if i < 0 {
		return nil
	}
	e := &s.index[i]
	var borne uint64 // siège 0 : depuis la création
	if mb.siege != 0 {
		borne = s.sieges[mb.siege].arrivee // occupé : membreLocked
	}
	if e.efface() || e.siege != mb.siege || e.seq <= borne {
		return nil
	}
	s.effacerLocked(i)
	return nil
}

// ecraser : emplacements marqués effacés du salon (aEcraser) écrasés d'aléa dans sa
// conversation, hors de tout verrou de salon, sous la borne des écritures, puis rendus
// (réutilisables ; fin du fichier raccourcie, Conversation.reduire). Appelée après un
// retrait et par la passe disque de l'entretien (échéances). Conversation détruite entre-temps
// (renouvellement, fin) : rien à écraser, sans erreur. Écriture ratée : ErrES, et les emplacements
// restent à écraser à la passe suivante (leurs trames ne sont déjà plus servies, marquerLocked).
func (m *Manager) ecraser(s *salon) error {
	conv, l := s.prendreAEcraser()
	if len(l) == 0 {
		if conv != nil {
			conv.reduire() // une ligne validée depuis peut permettre de raccourcir (rien sinon)
		}
		return nil
	}
	var rates []uint32
	var err error
	_ = m.ecr.Do(func() error {
		rates, err = conv.EffacerPlusieurs(l)
		conv.reduire() // fin du fichier rendue (emplacements libres), StorageMax compris
		return nil
	})
	if len(rates) != 0 {
		s.mu.Lock()
		if s.conv == conv {
			s.aEcraser = append(rates, s.aEcraser...)
			s.p.aEcraserBase -= uint64(len(rates))
		}
		s.mu.Unlock()
	}
	if errors.Is(err, ErrDetruite) {
		return nil
	}
	return err
}

// prendreAEcraser : emplacements à écraser et leur conversation, pris ensemble sous le verrou.
// Avec la persistance, seulement ceux dont l'effacement est écrit dans une ligne validée
// (persistance.go) : les autres attendent la passe suivante.
func (s *salon) prendreAEcraser() (*Conversation, []uint32) {
	s.mu.Lock()
	defer s.mu.Unlock()
	k := len(s.aEcraser)
	if s.p.actif {
		k = int(min(uint64(k), s.p.aEcraserSurs-min(s.p.aEcraserSurs, s.p.aEcraserBase)))
	}
	l := slices.Clone(s.aEcraser[:k])
	s.aEcraser = s.aEcraser[k:]
	s.p.aEcraserBase += uint64(k)
	return s.conv, l
}

// Quitter : départ de mb (0x03 au journal, diffusé aux connexions), jeton oublié, siège libéré,
// plus attendu par aucune trame des règles 1 à 3 (departLocked), puis son WebSocket, s'il en a
// un, fermé en 1000 (demande 0x03, ou POST /api/rooms/report hors du WebSocket). Membre
// périmé : ErrNotFound ; exclu : ErrExcluded.
func (m *Manager) Quitter(mb Membre) error {
	_, err := m.quitter(mb, false, 0)
	return err
}

// NbCategories : catégories de signalement (conception du compte §21.10.1 : codes 1 à 10, mêmes
// dans le site et les apps) ; CategorieAutre : « Autre », la valeur d'un signalement sans
// catégorie (clients d'avant).
const (
	NbCategories   = 10
	CategorieAutre = 10
)

// EstGrave : catégorie 1 (terrorisme) ou 2 (abus sexuels sur mineurs). Un partage signalé dans
// l'une d'elles est supprimé dès la première voix, et un salon signalé dans l'une d'elles fait
// envoyer un e-mail « URGENT » au propriétaire (décision du propriétaire du 6 décembre,
// campagne d'essais, n° 1).
func EstGrave(categorie uint8) bool { return categorie == 1 || categorie == 2 }

// CategorieGrave : au moins un signalement en catégorie grave (EstGrave) parmi ces comptes par
// catégorie (indice = code − 1).
func CategorieGrave(c [NbCategories]int) bool { return c[0] > 0 || c[1] > 0 }

// QuitterSignaler : « Quitter et signaler » (POST /api/rooms/report, spec §39.5) : départ
// comme Quitter, puis un signalement de la catégorie (1 à NbCategories, sinon ErrBadRequest
// sans départ) compté sur le salon vivant (Signalements). premier : premier signalement de ce
// salon (salon.signale : compté une fois dans l'entier horaire de /healthz).
func (m *Manager) QuitterSignaler(mb Membre, categorie uint8) (premier bool, err error) {
	if categorie < 1 || categorie > NbCategories {
		return false, ErrBadRequest
	}
	return m.quitter(mb, true, categorie)
}

func (m *Manager) quitter(mb Membre, signaler bool, categorie uint8) (premier bool, err error) {
	s := mb.salon
	if s == nil {
		return false, ErrNotFound
	}
	defer func() { _ = m.persister(s) }() // départ rangé avant la réponse (après le verrou)
	defer m.purger(s)
	now := m.cfg.Now()
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.membreLocked(mb, now) {
		return false, s.perimeLocked(mb, now)
	}
	c := s.conns[mb.siege] // membreLocked : connexion de ce titulaire, s'il y en a une
	m.departLocked(s, mb.siege)
	if c != nil {
		c.arreter(CodeFin, nil)
	}
	if signaler {
		s.signalements[categorie-1]++
		if !s.signale {
			s.signale, premier = true, true
		}
	}
	return premier, nil
}

// SalonSignale : un salon vivant signalé au moins une fois : identifiant interne (jamais
// montré : le tableau de bord n'en montre qu'une ref éphémère), signalements par
// catégorie (indice = code − 1), échéance (au quart d'heure ; la page n'en dit que « moins de
// 6 h » ou « plus de 6 h »), places (max_members) et sièges occupés.
type SalonSignale struct {
	ID             string
	Categories     [NbCategories]int
	Expire         time.Time
	Places, Sieges int
}

// Recu : le signalement est remonté au propriétaire (e-mail, /healthz) quand au moins la moitié
// des participants l'ont signalé (décision du propriétaire du 14 décembre) : signalements (chacun
// libère un siège) contre signalements + sièges encore occupés ; 1 sur 2, 2 sur 3, 2 sur 4,
// 3 sur 5. Une personne revenue avec le lien et le mot de passe peut signaler encore : des
// signalements, pas des personnes. Catégorie grave (1 ou 2) : dès le premier
// (décision du 6 décembre, gardée).
func (sg SalonSignale) Recu() bool {
	if CategorieGrave(sg.Categories) {
		return true
	}
	n := 0
	for _, c := range sg.Categories {
		n += c
	}
	return n > 0 && 2*n >= n+sg.Sieges
}

// Dossiers : change à chaque salon dont le signalement est reçu (Recu), et quand il devient grave,
// même si un autre salon signalé a fini entre deux lectures de /healthz. Part de l'heure du
// démarrage (secondes Unix) : croît aussi d'un démarrage à l'autre, sans rien écrire ; les salons
// signalés repris après un redémarrage y sont recomptés. À lire après Signalements.
func (m *Manager) Dossiers() int64 { return m.dossiers.Load() }

// Signalements : salons vivants de ce processus signalés au moins une fois (mémoire seulement) ;
// tient aussi le compte de Dossiers.
func (m *Manager) Signalements() []SalonSignale {
	var out []SalonSignale
	for _, s := range m.copieSalons(nil) {
		s.mu.Lock()
		if !s.fini && s.signalements != ([NbCategories]int{}) {
			sg := SalonSignale{ID: s.id, Categories: s.signalements, Expire: s.expires,
				Places: s.maxMembers, Sieges: s.occupesLocked()}
			out = append(out, sg)
			recu, grave := sg.Recu(), CategorieGrave(sg.Categories)
			if recu && !s.dossier.recu || grave && !s.dossier.grave {
				s.dossier.recu, s.dossier.grave = recu, grave
				m.dossiers.Add(1)
			}
		}
		s.mu.Unlock()
	}
	return out
}

// etatAuLocked : sièges occupés et leurs nonces au rang seq (enregistrement 0x0D), refaits
// depuis le journal (complet depuis le rang 1), par siège croissant ; nil si aucun. Appelé
// sous s.mu.
func (s *salon) etatAuLocked(seq uint64) []Annonce {
	var occupe [nbSieges]bool
	var nonces [nbSieges][16]byte
	for _, ev := range s.journal {
		if ev.seq > seq {
			break
		}
		n := ev.enr[9]
		if n >= nbSieges {
			continue // 0x09 sans exclu (SansExclu)
		}
		switch ev.enr[0] {
		case 0x02, 0x0A:
			occupe[n] = true
			copy(nonces[n][:], ev.enr[10:26])
		case 0x03, 0x09:
			occupe[n] = false
		}
	}
	var l []Annonce
	for n := range occupe {
		if occupe[n] {
			l = append(l, Annonce{Siege: uint8(n), Nonce: nonces[n]})
		}
	}
	return l
}

// ref : enregistrement à servir au rattrapage, copié sous le verrou du salon : annonce du
// journal (enr, jamais modifié une fois rangé) ou trame non volatile (lue ensuite dans la
// conversation, qui a son propre verrou).
type ref struct {
	seq         uint64
	recuMs      int64
	emplacement uint32
	siege       uint8
	enr         []byte // annonce ; nil pour une trame
}

// refsLocked : au plus max enregistrements de rang > apres, dans l'ordre seq : trames non
// volatiles non effacées et annonces du journal, fusionnées. Appelé sous s.mu.
func (s *salon) refsLocked(apres uint64, max int) []ref {
	if max <= 0 {
		return nil
	}
	i := sort.Search(len(s.index), func(k int) bool { return s.index[k].seq > apres })
	j := sort.Search(len(s.journal), func(k int) bool { return s.journal[k].seq > apres })
	var out []ref
	for len(out) < max && (i < len(s.index) || j < len(s.journal)) {
		if j == len(s.journal) || (i < len(s.index) && s.index[i].seq < s.journal[j].seq) {
			e := s.index[i]
			i++
			if !e.efface() {
				out = append(out, ref{seq: e.seq, recuMs: e.recuMs, emplacement: e.emplacement, siege: e.siege})
			}
			continue
		}
		out = append(out, ref{seq: s.journal[j].seq, enr: s.journal[j].enr})
		j++
	}
	return out
}

// lotRefs : refs et la conversation de leurs emplacements, prise sous le verrou du salon avec
// elles (un renouvellement remplace salon.conv ; reglages.go).
type lotRefs struct {
	conv *Conversation
	l    []ref
}

// lireRefs : enregistrements de refs, trames lues et déchiffrées dans conv. Avec
// efface non nil (lecture hors du verrou du salon), une trame qui ne se lit plus parce
// qu'elle a été effacée entre-temps (efface(seq)), ou parce que sa conversation a été
// détruite par un renouvellement ou une fin (ErrDetruite), est sautée ; une trame lue est revérifiée après sa lecture (emplacement rendu puis repris par une
// autre trame : jamais servie sous ce rang). Toute autre trame illisible
// (emplacement qui ne s'authentifie plus, erreur d'entrée-sortie) arrête la lecture : les
// enregistrements d'avant sont rendus avec l'erreur (une trame, peut-être
// un Commit MLS, n'est jamais sautée sans rien dire). Les enregistrements rendus ne doivent
// pas être modifiés.
func (s *salon) lireRefs(conv *Conversation, refs []ref, efface func(seq uint64) bool) ([][]byte, error) {
	if crochetLireRefs != nil {
		crochetLireRefs()
	}
	out := make([][]byte, 0, len(refs))
	for _, r := range refs {
		if r.enr != nil {
			out = append(out, r.enr)
			continue
		}
		trame, err := conv.Lire(r.emplacement)
		if err != nil {
			if efface != nil && (errors.Is(err, ErrEfface) || errors.Is(err, ErrDetruite) || errors.Is(err, ErrEmplacement)) &&
				efface(r.seq) {
				continue
			}
			return out, err
		}
		// Hors du verrou : une trame effacée entre-temps a pu rendre son emplacement, repris
		// aussitôt par une autre trame (Conversation.Ajouter) ; ce qui a été lu n'est alors pas
		// elle. Encore servie après la lecture : elle n'a jamais été effacée avant (un effacement
		// est définitif), donc son emplacement n'a pas été rendu.
		if efface != nil && efface(r.seq) {
			continue
		}
		out = append(out, EnrTrame(r.seq, r.siege, r.recuMs, trame))
	}
	return out, nil
}

// aDesTrames : refs contient au moins une trame (à lire dans la conversation).
func aDesTrames(refs []ref) bool {
	for _, r := range refs {
		if r.enr == nil {
			return true
		}
	}
	return false
}

// crochetLireRefs : tests seulement (panique injectée sous le verrou du salon) ; nil en
// production. Ne pas paralléliser les tests qui le modifient (t.Parallel interdit).
var crochetLireRefs func()

// effaceeDepuis : la trame de rang seq n'est plus servie (effacée, ou salon détruit).
func (s *salon) effaceeDepuis(seq uint64) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	i := sort.Search(len(s.index), func(k int) bool { return s.index[k].seq >= seq })
	return i == len(s.index) || s.index[i].seq != seq || s.index[i].efface()
}
