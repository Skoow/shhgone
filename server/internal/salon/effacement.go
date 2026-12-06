package salon

import (
	"container/heap"
	"slices"
	"sort"
	"time"
)

// Effacement des trames par lectures puis délai (v3 §5 ; règle « vu par tous + délai ») :
//   - règle 0 « désactivé » : rien avant la fin ou le renouvellement du salon (sauf retrait) ;
//     trames de protocole (Commit, Welcome, KeyPackage, profil) et messages de fichier ;
//   - règles 1, 2, 3 (1 min, 5 min, 1 h) : lecteurs attendus = sièges occupés à la réception,
//     moins l'expéditeur (bits de entree.attendus) ; chacun envoie 0x05 lu ; un siège qui part
//     (Quitter, exclusion ; jamais pour une absence : un absent la lit à son retour) ou
//     reprend (0x0A) n'est plus attendu nulle part. Quand plus personne n'est attendu
//     (dernière lecture, dernier départ, ou expéditeur seul à la réception), la trame entre
//     dans le tas d'échéances à maintenant + son délai ; à l'échéance (Tick, ou avant tout
//     rattrapage), elle est effacée et 0x0E est diffusé à tous (renvoyé à la reconnexion :
//     drapeauLu). Le délai est compté depuis l'heure du serveur à la dernière lecture, jamais
//     depuis heure_ms (chiffrée, illisible).
// Le tas a au plus une échéance par entrée de l'index (posée une fois, au passage à zéro des
// attendus) ; la fin et le renouvellement du salon le vident.

// Vie maximale d'un message (décision du propriétaire du 6 décembre, confidentialité du salon) :
// un message (trame des règles 1 à 3, ou message de fichier : trame à laquelle une pièce a été
// liée à la réception, drapeauPiece) et sa pièce sont effacés au plus tard VieMessageMax après
// leur réception par le serveur, lus ou non (expirerLocked) ; l'échéance après lecture reste, la
// plus proche des deux l'emporte. Les trames de protocole (Commit, Welcome, KeyPackage, profil,
// carnet, règle ; règle 0 sans pièce) restent jusqu'à la fin ou au renouvellement : sans elles,
// un membre qui revient avec son état MLS ne rattraperait plus les époques, donc plus rien. Le
// site n'envoie aucun contenu en règle 0 sans pièce : une réaction à un message de fichier part
// en règle 3 (salon.svelte.ts, reagir), jamais lue (0x05), donc effacée à VieMessageMax.
// Lecteurs qui ne l'ont pas lu : leurs bits restent dans entree.attendus de l'entrée effacée,
// comptés et retirés à leur prochain accueil (expiresNonLusLocked, 0x11), retirés à leur départ
// ou exclusion ; ni heure ni contenu, rien d'autre n'est gardé.
// Depuis le même jour, un salon vit jusqu'à 3 jours (Plus) ou 7 jours (Pro) : la durée du salon
// ne tient plus seule cette règle, d'où ce balayage.

// VieMessageMax : durée au plus pendant laquelle le serveur garde un message du salon et sa
// pièce, comptée depuis leur réception (décision du propriétaire du 6 décembre).
const VieMessageMax = 24 * time.Hour

// Durées d'un salon, en heures, à la création comme au renouvellement (décision du
// propriétaire du 6 décembre, campagne d'essais) : 1, 6, 12 ou 24 h pour toutes les offres
// (DureeSalonGratuitHeures, et pour un salon sans compte) ; en plus 3 jours (Plus) ; en plus
// 7 jours (Pro). L'offre du compte créateur est vérifiée par le palier (Config.Palier, Heures).
const (
	DureeSalonGratuitHeures = 24
	DureeSalonMaxHeures     = 7 * 24
)

// dureeSalonValide : durée proposée d'un salon, en heures (1, 6, 12, 24, 72 ou 168), avant le
// contrôle de l'offre (palier).
func dureeSalonValide(h int) bool {
	return h == 1 || h == 6 || h == 12 || h == DureeSalonGratuitHeures || h == 3*24 || h == DureeSalonMaxHeures
}

// delais : délai en ms entre la dernière lecture attendue et l'effacement, par règle.
var delais = [4]int64{UneMinute: 60_000, CinqMinutes: 300_000, UneHeure: 3_600_000}

// delaiApresLecture : délai de la règle r ; ok = false pour la règle 0 (pas d'effacement).
func delaiApresLecture(r Regle) (ms int64, ok bool) {
	if r == Desactive || int(r) >= len(delais) {
		return 0, false
	}
	return delais[r], true
}

// regle : règle de la trame rangée (bits 1–2 de drapeaux).
func (e entree) regle() Regle { return Regle(e.drapeaux >> 1 & 0b11) }

// echeance : trame de rang seq à effacer quand l'heure du serveur atteint ms.
type echeance struct {
	ms  int64
	seq uint64
}

// echeances : tas (la plus proche en tête), sous s.mu. Un tas et non une file : recuMs suit
// l'horloge murale, qui peut reculer (le rang, lui, croît toujours).
type echeances []echeance

func (h echeances) Len() int           { return len(h) }
func (h echeances) Less(i, j int) bool { return h[i].ms < h[j].ms }
func (h echeances) Swap(i, j int)      { h[i], h[j] = h[j], h[i] }
func (h *echeances) Push(x any)        { *h = append(*h, x.(echeance)) }
func (h *echeances) Pop() any {
	old := *h
	x := old[len(old)-1]
	*h = old[:len(old)-1]
	return x
}

// bitSiege : bit du siège n dans entree.attendus (nbSieges ≤ 32).
func bitSiege(n uint8) uint32 { return 1 << n }

// Garde de compilation : attendus a un bit par siège (constante négative, refusée, au-delà de 32).
const _ = uint(32 - nbSieges)

// attendusLocked : sièges occupés sauf l'expéditeur. Appelé sous s.mu.
func (s *salon) attendusLocked(expediteur uint8) uint32 {
	var a uint32
	for n, x := range s.sieges {
		if x != nil && uint8(n) != expediteur {
			a |= bitSiege(uint8(n))
		}
	}
	return a
}

// chercherLocked : position de la trame de rang seq dans l'index, ou -1.
func (s *salon) chercherLocked(seq uint64) int {
	i := sort.Search(len(s.index), func(k int) bool { return s.index[k].seq >= seq })
	if i == len(s.index) || s.index[i].seq != seq {
		return -1
	}
	return i
}

// drapeauLu : bit 7 de entree.drapeaux, interne au serveur (les bits 3 à 7 d'une trame
// reçue sont nuls, LireEnTete) : trame effacée à son échéance après lecture par tous (règles 1
// à 3) ou à VieMessageMax (expirerLocked), dont le 0x0E est renvoyé à l'accueil d'une
// reconnexion (inscrire). Jamais posé pour un retrait.
const drapeauLu uint8 = 0x80

// drapeauPiece : bit 6 de entree.drapeaux, interne au serveur : une pièce a été liée à la trame
// à sa réception (message de fichier ou vocal) ; la trame est un message (estMessage) même en
// règle 0, et ses lecteurs attendus sont tenus comme pour les règles 1 à 3 (sans échéance).
const drapeauPiece uint8 = 0x40

// estMessage : trame soumise à VieMessageMax (règles 1 à 3, ou pièce liée à la réception).
func (e entree) estMessage() bool { return e.regle() != Desactive || e.drapeaux&drapeauPiece != 0 }

// marquerLocked : entrée i marquée effacée (plus jamais servie, plus aucun lecteur attendu),
// sa pièce liée aussi (flux coupés, fichier et ligne effacés ensuite par purger) ; rend son
// ancien emplacement à écraser (ok = false si déjà effacée). Appelé sous s.mu.
func (s *salon) marquerLocked(i int) (emplacement uint32, ok bool) {
	e := &s.index[i]
	s.salirIndexLocked(i)
	e.attendus = 0
	if e.efface() {
		return 0, false
	}
	emplacement, e.emplacement = e.emplacement, effaceMarque
	s.pieceDeTrameLocked(e.seq) // la pièce liée suit sa trame (pieces.go)
	return emplacement, true
}

// effacerLocked : effacement d'un retrait de l'entrée i : entrée marquée effacée (sa pièce
// liée aussi, marquerLocked), emplacement à écraser hors du verrou (aEcraser, Manager.ecraser).
// La trame n'est plus jamais servie dès maintenant, que l'écrasement réussisse ou non. Sans
// effet sur une entrée déjà effacée. Appelé sous s.mu.
func (s *salon) effacerLocked(i int) {
	if emplacement, ok := s.marquerLocked(i); ok {
		s.aEcraser = append(s.aEcraser, emplacement)
	}
}

// plusAttenduLocked : le siège n n'est plus attendu par aucune trame (départ, exclusion,
// reprise : au moment de l'appel, toutes les trames rangées sont d'un rang inférieur à
// l'annonce) ; celles qui n'attendaient plus que lui entrent dans le tas d'échéances (délai
// de leur règle à partir de maintenant). parti (départ, exclusion) : ses bits des messages
// effacés à VieMessageMax sans qu'il les ait lus sont retirés aussi (un prochain occupant du
// siège n'en hérite jamais) ; une reprise (même personne, nouvelle identité) les garde pour son
// accueil (0x11). Ne peut pas échouer. Appelé sous s.mu.
func (s *salon) plusAttenduLocked(n uint8, parti bool) {
	b := bitSiege(n)
	nowMs := s.now().UnixMilli()
	for i := range s.index {
		e := &s.index[i]
		if e.attendus&b == 0 {
			continue
		}
		if e.efface() {
			if parti { // effacée à VieMessageMax sans sa lecture
				s.salirIndexLocked(i)
				e.attendus &^= b
			}
			continue
		}
		s.salirIndexLocked(i)
		if e.attendus &^= b; e.attendus == 0 {
			s.echeanceLocked(e.regle(), e.seq, nowMs)
		}
	}
}

// effacesLusLocked : cibles des 0x0E des trames effacées après lecture par tous (drapeauLu)
// de rang dans (borne, point] : celles qu'une connexion qui se reconnecte a pu recevoir avant
// sa coupure (le rattrapage commence après point). borne : siege.borneEffaces (jamais
// plancher, borne des pièces). Appelé sous s.mu.
func (s *salon) effacesLusLocked(borne, point uint64) []uint64 {
	var out []uint64
	i := sort.Search(len(s.index), func(k int) bool { return s.index[k].seq > borne })
	for ; i < len(s.index) && s.index[i].seq <= point; i++ {
		if e := s.index[i]; e.efface() && e.drapeaux&drapeauLu != 0 {
			out = append(out, e.seq)
		}
	}
	return out
}

// Lu : 0x05 du siège de mb pour la trame de rang seq. Seulement un message (règles 1 à 3, ou
// pièce liée : drapeauPiece) rangé, non effacé, dont ce siège est attendu : le siège est retiré
// des attendus ; s'il était le dernier, la trame entre dans le tas d'échéances (maintenant +
// délai de sa règle ; aucune pour la règle 0). Tout autre cas (expéditeur, siège arrivé ou
// repris après l'envoi, deuxième lecture, règle 0 sans pièce, volatile, rang inconnu) : ignoré
// sans erreur. Membre périmé : ErrNotFound.
func (m *Manager) Lu(mb Membre, seq uint64) error {
	s := mb.salon
	if s == nil {
		return ErrNotFound
	}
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
	b := bitSiege(mb.siege)
	if e.efface() || e.attendus&b == 0 {
		return nil // attendus n'est non nul que pour un message (estMessage)
	}
	s.salirIndexLocked(i)
	if e.attendus &^= b; e.attendus == 0 {
		s.echeanceLocked(e.regle(), e.seq, now.UnixMilli())
	}
	return nil
}

// echeanceLocked : la trame de rang seq, de règle r, n'attend plus personne depuis nowMs :
// échéance rangée à nowMs + délai de r (rien pour la règle 0). Appelé sous s.mu.
func (s *salon) echeanceLocked(r Regle, seq uint64, nowMs int64) {
	if d, ok := delaiApresLecture(r); ok {
		heap.Push(&s.echeances, echeance{ms: nowMs + d, seq: seq})
	}
}

// effacerEchuesLocked : efface en un lot les trames dont l'échéance est atteinte à nowMs
// (drapeauLu : 0x0E renvoyé à une reconnexion), puis diffuse un 0x0E par trame. Appelé par
// Tick, et avant tout rattrapage (etapeLocked, suite) : une trame échue n'est jamais servie,
// même entre deux Tick. Les emplacements sont écrasés ensuite, hors du verrou, par la passe
// disque de l'entretien (aEcraser, Manager.ecraser : erreurs d'écriture ignorées, les trames
// n'étant de toute façon plus servies). Appelé sous s.mu.
func (s *salon) effacerEchuesLocked(nowMs int64) {
	var emplacements []uint32
	var cibles []uint64
	for len(s.echeances) > 0 && s.echeances[0].ms <= nowMs {
		ech := heap.Pop(&s.echeances).(echeance)
		i := s.chercherLocked(ech.seq)
		if i < 0 {
			continue
		}
		if emplacement, ok := s.marquerLocked(i); ok { // déjà effacée (retrait) : aucun 0x0E
			s.index[i].drapeaux |= drapeauLu
			emplacements = append(emplacements, emplacement)
			cibles = append(cibles, ech.seq)
		}
	}
	if len(cibles) == 0 {
		return
	}
	s.aEcraser = append(s.aEcraser, emplacements...)
	slices.Sort(cibles) // même échéance : le tas ne garde pas l'ordre ; 0x0E dans l'ordre des rangs
	for _, cible := range cibles {
		s.diffuserLocked(EnrEfface(s.seq, cible), genreEfface, nil)
	}
}

// expirerLocked : messages (estMessage) reçus depuis VieMessageMax ou plus, lus ou non,
// effacés en un lot comme à une échéance (pièce liée comprise, emplacement à écraser hors du
// verrou, drapeauLu : 0x0E diffusé et renvoyé à une reconnexion), en gardant dans attendus les
// sièges qui ne les ont pas lus (expiresNonLusLocked). L'index est rangé par rang, et recuMs ne
// décroît jamais quand le rang croît (ranger) : le parcours s'arrête à la première entrée trop
// jeune et reprend après les entrées déjà vues (vieVue). Appelé par Tick et avant tout
// rattrapage (etapeLocked), avec les échéances : un message trop vieux n'est jamais servi.
// Appelé sous s.mu.
func (s *salon) expirerLocked(nowMs int64) {
	limite := nowMs - VieMessageMax.Milliseconds()
	if s.vieVue > len(s.index) {
		s.vieVue = 0 // index remplacé sans remise à zéro : tout revoir (sans effet sur l'effacé)
	}
	var emplacements []uint32
	var cibles []uint64
	for ; s.vieVue < len(s.index) && s.index[s.vieVue].recuMs <= limite; s.vieVue++ {
		i := s.vieVue
		if e := s.index[i]; e.efface() || !e.estMessage() {
			continue
		}
		attendus := s.index[i].attendus
		if emplacement, ok := s.marquerLocked(i); ok {
			s.index[i].attendus = attendus // lecteurs qui ne l'ont pas lu (marquerLocked les a remis à 0)
			s.index[i].drapeaux |= drapeauLu
			emplacements = append(emplacements, emplacement)
			cibles = append(cibles, s.index[i].seq)
		}
	}
	if len(cibles) == 0 {
		return
	}
	s.aEcraser = append(s.aEcraser, emplacements...)
	for _, cible := range cibles { // dans l'ordre des rangs
		s.diffuserLocked(EnrEfface(s.seq, cible), genreEfface, nil)
	}
}

// expiresNonLusLocked : nombre de messages effacés à VieMessageMax (expirerLocked) sans que le
// siège n les ait lus, depuis son dernier accueil ; son bit est retiré de chacun (remise à zéro).
// Seules les entrées effacées gardent des attendus non nuls après expirerLocked (marquerLocked les
// remet à 0 pour un retrait ou une échéance). Appelé sous s.mu, à l'accueil (inscrire).
func (s *salon) expiresNonLusLocked(n uint8) uint32 {
	b := bitSiege(n)
	var k uint32
	for i := range s.index[:min(s.vieVue, len(s.index))] {
		if e := &s.index[i]; e.efface() && e.attendus&b != 0 {
			s.salirIndexLocked(i)
			e.attendus &^= b
			k++
		}
	}
	return k
}
