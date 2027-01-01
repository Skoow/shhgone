package boites

import (
	"context"
	"crypto/sha256"
	"errors"
	"math"
	"slices"
	"sync"
	"sync/atomic"
	"time"

	"github.com/skoow/shhdrop/server/internal/segments"
)

// Connexion unique des boîtes (un WebSocket par appareil, sans session ; conception de la
// messagerie §13). Un abonnement déjà à jour (le cas courant d'une reconnexion) part en direct, 0x85
// donné. Sinon une goroutine écrit, par abonnement :
//   - rattrapage : lots de lotRattrapage trames de rang > curseur lus dans messagerie.db hors de
//     tout verrou ; le dernier lot (moins de lotRattrapage) est relu sous le verrou de la tranche
//     de la boîte et l'abonnement passe au direct dans la même section (relais.go), suivi de 0x85
//     la première fois ;
//   - direct : chaque trame déposée est mise dans la file de la connexion sous ce verrou (tenuMax
//     octets au plus) ; file pleine : retour au rattrapage depuis le dernier rang mis dans la file, sans
//     jamais attendre (les autres abonnés ne sont pas ralentis).
//
// Les octets en attente d'écriture de toutes les connexions tiennent dans un budget commun
// (Service.memoireMax, part de GOMEMLIMIT). Budget atteint : une volatile est perdue, un
// abonnement repasse au rattrapage, un point est refusé (0x83 code 4), une autre réponse ferme en
// 4006 ; sous franchise, une connexion garde toujours sa place. Le lot de rattrapage est compté
// sans être refusé : lotRattrapage trames par connexion au plus.
//
// Laissez-passer (0x0E) : premier message, delaiPasse au plus après l'ouverture ; la connexion se ferme en 4008 à la fin
// du dernier présenté. Un même laissez-passer ne tient qu'une connexion : la nouvelle ferme l'ancienne (1001).
//
// Fermetures (code, une seule fois) : message invalide ou abonnement en double → 4003 ; plus de MaxAbonnements
// abonnements demandés → 4007 ; Ecrire bloqué depuis ecritureMax, plus de priveMax réponses en attente, ou abonnement
// au-delà du plafond de demandes de l'adresse → 4006 ; aucun message ni pong depuis silenceMax → 1001 ; panique ou
// erreur de messagerie.db → 1011. Aucune adresse n'est gardée ici : les limites de la connexion (Limites) sont tenues
// par le limiteur.

const (
	// tenuMax : octets en attente d'une connexion au-delà desquels elle n'a plus ni trame directe ni
	// point : lente, elle ne prend qu'une petite part du budget commun.
	tenuMax       = 256 << 10
	lotRattrapage = 8
	// priveMax : réponses en attente au plus (une par abonnement demandé, plus les accusés).
	priveMax = 2 * MaxAbonnements
	// franchise : octets en attente qu'une connexion a toujours, budget commun atteint ou non.
	franchise = 8 << 10
	// surcout : mémoire d'un message en attente en plus de ses octets (tranche, arrondi).
	surcout       = 64
	ecritureMax   = 10 * time.Second
	periodePing   = 20 * time.Second
	delaiPing     = 25 * time.Second
	silenceMax    = 45 * time.Second
	periodeVeille = 5 * time.Second
	delaiPasse    = 10 * time.Second
)

var errPanique = errors.New("boites: panique récupérée dans une connexion")

// Lien : WebSocket d'un appareil (adaptateur coder/websocket dans le paquet api).
//   - Lire rend le message binaire suivant ; un message texte rend ErrProtocole.
//   - Ecrire envoie b en un message binaire ; b ne doit pas être modifié ni gardé.
//   - Ping envoie un ping et attend le pong (ou l'échéance de ctx).
//   - Fermer envoie le code de fermeture et ferme ; elle débloque un Lire, un Ecrire ou un Ping
//     en cours.
//
// Lire n'est appelée que par une goroutine à la fois, Ecrire de même.
type Lien interface {
	Lire(ctx context.Context) ([]byte, error)
	Ecrire(ctx context.Context, b []byte) error
	Ping(ctx context.Context) error
	Fermer(code int, raison string) error
}

// abonnement d'une connexion à une boîte. direct et curseur : posés à l'inscription puis changés
// sous le verrou de la tranche de la boîte (hors du direct, par l'écrivain seulement), lus aussi
// par le lecteur sous ce verrou. lecteur et lu : lecteur seulement ; lu = MaxUint64 : lecteurs
// remplacés, plus aucun acquittement.
type abonnement struct {
	c       *connexion
	boite   [16]byte
	direct  bool
	curseur uint64   // dernier rang remis à l'écrivain (lu ou mis dans la file)
	aJour   bool     // 0x85 donné (à l'inscription, puis écrivain seulement)
	lecteur [32]byte // empreinte du jeton de lecture (lecteur)
	lu      uint64   // curseur de ce lecteur gardé en base, connu de la connexion
}

type connexion struct {
	s   *Service
	l   Lien
	ctx context.Context // annulé seulement après Fermer
	t0  time.Time
	// abos, demandes : lecteur seulement (puis Servir, après sa fin).
	abos     map[[16]byte]*abonnement
	demandes int      // abonnements demandés, refusés compris (MaxAbonnements)
	admise   bool     // un laissez-passer accepté (lecteur seulement)
	passe    [32]byte // son empreinte dans Service.passes (sous cmu)

	mu     sync.Mutex
	prive  [][]byte      // accusés, refus, 0x84, 0x86 ; écrits avant la file
	file   [][]byte      // trames du direct
	retard []*abonnement // abonnements en rattrapage
	tenu   int64         // octets en attente, lot en cours d'écriture compris

	reveil      chan struct{} // capacité 1
	stop        chan struct{} // fermé par arreter
	arrete      atomic.Bool
	code        atomic.Int32
	vu          atomic.Int64 // dernier message ou pong, ns depuis t0
	fin         atomic.Int64 // fin du laissez-passer, ns depuis t0
	ecritDepuis atomic.Int64 // début de l'Ecrire en cours, ns depuis t0 + 1 ; 0 sinon
}

// Limites d'une connexion, consultées par son lecteur seul :
//   - Demande (limits.GardeBoites) : avant toute demande, plafond de la minute de l'adresse, toutes
//     ses connexions confondues ; n : 1, ou le nombre de boîtes d'un lot d'abonnements (refus :
//     abonnement → 4006, le client se reconnecte après son attente ; acquittement → ignoré, le
//     suivant le couvre ; autre demande → 0x83 code 4) ;
//   - Depot (limits.AllowDepot) : avant chaque dépôt, trame volatile ou création (refus : 0x83
//     code 4) ;
//   - Octets (limits.AllowDepotOctets) : prend les octets d'un dépôt ou d'un point avant son écriture (refus :
//     0x83 code 2, renvoyé plus tard comme une boîte pleine ; refusé ensuite, ou point qui n'ajoute rien : rendus) ;
//   - Message (limits.AllowMessage) : seau de la boîte, ou du membre d'un groupe, pris avant l'écriture d'un dépôt (refus :
//     0x83 code 4 ; dépôt refusé ensuite : rendu) ;
//   - Place (limits.AllowPlaceFichiers), avec Fichier : taille d'un fichier, avant sa création (refus : 0x83 code 2 ; création
//     refusée ensuite : rendue) ;
//   - Point (limits.AllowPoint) : avant chaque pose ou lecture du point, chaque demande de relais
//     et chaque fermeture, et chaque demande sur un fichier (refus : 0x83 code 4).
//   - Jeton (limits.AllowRecherche de l'adresse) : avant la vérification d'un jeton « demande »
//     (création, signature RSA), comme les routes de l'annuaire sans session (refus : 0x83 code 4).
//
// Passes : laissez-passer (annuaire.Service) ; obligatoire.
//
// Relais : identifiants du relais d'appel (JSON) pour le lecteur d'une boîte ; nil, ou réponse nil : appels fermés.
//
// Fichier : jeton signé des segments du fichier id, d'envoi (lecteur zéro) ou de lecture par le
// lecteur attendu d'empreinte l ; nil : fichiers fermés.
//
// Suivre (limits.SuivreMessages) : le seau Message d'un membre suit sa place (0x11) ; nil : aucun.
//
// Canaux : canaux ouverts (SHH_CANAUX=1).
//
// Humain : preuve anti-robot d'une demande d'entrée par le lien d'un groupe, consommée ; nil : toutes refusées.
//
// Fermee : tout est fermé (maintenance.Porte) : la connexion se ferme en 1001 à la veille suivante ; nil :
// jamais.
//
// Aucune limite d'acquittements : seul un acquittement qui avance le curseur connu de
// l'abonnement touche messagerie.db.
type Limites struct {
	Demande func(n int) bool
	Depot   func() bool
	Octets  func(n int) (rendre func(), ok bool)
	Message func(seau [16]byte) (rendre func(), ok bool)
	Suivre  func(avant, apres [16]byte)
	Point   func() bool
	Jeton   func() bool
	Relais  func(lecteur []byte) ([]byte, error)
	Fichier func(id [16]byte, l [32]byte) string
	Place   func(n int64) (rendre func(), ok bool)
	Passes  Passes
	Canaux  bool
	Humain  func(preuve []byte) bool
	Fermee  func() bool
}

// Passes : VerifierPasse rend le temps que vaut encore le jeton, ou ErrJeton.
type Passes interface {
	AnnoncePasses() (AnnoncePasses, error)
	VerifierPasse(jeton []byte) (time.Duration, error)
}

// AnnoncePasses : demi-heure en cours et empreintes des clés d'avant (zéro si elle manque), en cours et suivante.
type AnnoncePasses struct {
	Periode int64
	Kids    [3][32]byte
}

// Servir sert le WebSocket l jusqu'à sa fermeture, sous les limites lim. ctx annulé : 1001. Rend
// nil, ou errPanique si une panique a été récupérée.
func (s *Service) Servir(ctx context.Context, l Lien, lim Limites) (err error) {
	cctx, cancel := context.WithCancel(context.WithoutCancel(ctx))
	defer cancel()
	c := &connexion{s: s, l: l, ctx: cctx, t0: time.Now(), abos: map[[16]byte]*abonnement{},
		reveil: make(chan struct{}, 1), stop: make(chan struct{})}
	if !s.ajouterConnexion(c) {
		_ = l.Fermer(CodeArret, "")
		return nil
	}
	c.fin.Store(int64(delaiPasse))
	c.mettre(enrBoite(EnrBase, s.base)) // jamais refusé : la connexion est vide
	var wg sync.WaitGroup
	defer func() {
		if r := recover(); r != nil {
			c.arreter(CodeInterne)
			err = errPanique
		}
		_ = l.Fermer(int(c.code.Load()), "")
		cancel()
		wg.Wait()
		for _, a := range c.abos {
			s.desinscrire(a)
		}
		s.memoire.Add(-c.tenu)
		s.retirerConnexion(c)
	}()
	if code := c.annoncer(lim.Passes); code != 0 {
		c.arreter(code)
		return nil
	}
	wg.Go(c.ecrivain)
	wg.Go(func() { c.lecteur(lim) })
	c.veiller(ctx, &wg, lim.Fermee)
	return nil
}

func (s *Service) ajouterConnexion(c *connexion) bool {
	s.cmu.Lock()
	defer s.cmu.Unlock()
	if s.ferme {
		return false
	}
	s.conns[c] = struct{}{}
	return true
}

func (s *Service) retirerConnexion(c *connexion) {
	s.cmu.Lock()
	defer s.cmu.Unlock()
	delete(s.conns, c)
	if s.passes[c.passe] == c {
		delete(s.passes, c.passe)
	}
}

// FermerTout (arrêt du serveur, srv.RegisterOnShutdown) ferme toutes les connexions en 1001 sans
// attendre leur fin ; une connexion ouverte ensuite est fermée aussitôt. Définitif.
func (s *Service) FermerTout() {
	s.cmu.Lock()
	defer s.cmu.Unlock()
	s.ferme = true
	for c := range s.conns {
		c.arreter(CodeArret)
	}
}

// AttendreConnexions : attend au plus d que tous les Servir aient rendu (après FermerTout, avant
// la fermeture de messagerie.db) ; faux si le délai passe d'abord.
func (s *Service) AttendreConnexions(d time.Duration) bool {
	fin := time.Now().Add(d)
	for {
		s.cmu.Lock()
		n := len(s.conns)
		s.cmu.Unlock()
		if n == 0 {
			return true
		}
		if !time.Now().Before(fin) {
			return false
		}
		time.Sleep(10 * time.Millisecond)
	}
}

// arreter décide la fermeture (la première décision gagne). Ne bloque pas.
func (c *connexion) arreter(code int) {
	if c.code.CompareAndSwap(0, int32(code)) {
		if code == CodeInterne {
			c.s.pannes.Add(1)
		}
		c.arrete.Store(true)
		close(c.stop)
	}
}

func (c *connexion) recuperer() {
	if r := recover(); r != nil {
		c.arreter(CodeInterne)
	}
}

func (c *connexion) depuisT0() int64 { return int64(time.Since(c.t0)) }

func (c *connexion) signaler() {
	select {
	case c.reveil <- struct{}{}:
	default:
	}
}

// veiller : silence, écriture bloquée, tout fermé, ctx annulé, et un ping toutes les periodePing ; rend quand la
// fermeture est décidée.
func (c *connexion) veiller(ctx context.Context, wg *sync.WaitGroup, fermee func() bool) {
	t := time.NewTicker(periodeVeille)
	defer t.Stop()
	for i := 1; ; i++ {
		select {
		case <-c.stop:
			return
		case <-ctx.Done():
			c.arreter(CodeArret)
			return
		case <-t.C:
		}
		now := c.depuisT0()
		if time.Duration(now-c.vu.Load()) >= silenceMax || fermee != nil && fermee() {
			c.arreter(CodeArret)
			return
		}
		if now >= c.fin.Load() {
			c.arreter(CodePasse)
			return
		}
		if d := c.ecritDepuis.Load(); d != 0 && time.Duration(now-(d-1)) >= ecritureMax {
			c.arreter(CodeTropLent)
			return
		}
		if i%int(periodePing/periodeVeille) == 0 {
			wg.Go(c.pinguer) // sa pile n'est prise que le temps du ping
		}
	}
}

// pinguer : un ping ; son pong compte comme activité.
func (c *connexion) pinguer() {
	defer c.recuperer()
	ctx, fin := context.WithTimeout(c.ctx, delaiPing)
	defer fin()
	if c.l.Ping(ctx) == nil {
		c.vu.Store(c.depuisT0())
	}
}

// lecteur : demandes du client jusqu'à la fermeture.
func (c *connexion) lecteur(lim Limites) {
	defer c.recuperer()
	for {
		b, err := c.l.Lire(c.ctx)
		if err != nil {
			if errors.Is(err, ErrProtocole) {
				c.arreter(CodeInvalide)
			} else {
				c.arreter(CodeFin)
			}
			return
		}
		c.vu.Store(c.depuisT0())
		d, err := LireDemande(b)
		if err != nil {
			c.arreter(CodeInvalide)
			return
		}
		if code := c.traiter(d, lim); code != 0 {
			c.arreter(code)
			return
		}
	}
}

// traiter : une demande ; rend le code de fermeture, ou 0.
func (c *connexion) traiter(d Demande, lim Limites) int {
	if !c.admise && d.Type != DemPasse {
		return CodePasse
	}
	if !lim.Demande(max(1, len(d.Abonnements))) {
		switch d.Type {
		case DemAbonner, DemPasse:
			return CodeTropLent
		case DemLu:
			return 0
		}
		return c.repondre(EnrRefusDe(d.Id, RefusLimite))
	}
	switch d.Type {
	case DemPasse:
		return c.presenter(d.Jeton, lim.Passes)
	case DemAbonner:
		return c.abonner(d.Abonnements)
	case DemDeposer, DemDeposerRetirer:
		if !lim.Depot() {
			return c.repondre(EnrRefusDe(d.Id, RefusLimite))
		}
		rendre, ok := lim.Octets(int(poids(d.Trames)))
		if !ok {
			return c.repondre(EnrRefusDe(d.Id, RefusPleine))
		}
		premier, err := c.s.deposerRelayer(d.acces(), d.Id, d.Trames, d.Retire, lim.Message)
		if err != nil {
			rendre()
			return c.refuser(d.Id, err, RefusTrame)
		}
		return c.repondre(EnrAccuseDe(d.Id, premier))
	case DemVolatil:
		if !lim.Depot() {
			return c.repondre(EnrRefusDe([16]byte{}, RefusLimite))
		}
		if err := c.s.relayerVolatil(d.acces(), d.Trames[0], c); err != nil {
			return c.refuser([16]byte{}, err, RefusTrame)
		}
	case DemLu:
		return c.acquitter(d.Boite, d.Lecture, d.Rang)
	case DemCreer, DemLister, DemPrendrePlace:
		permis := lim.Jeton
		if len(d.Jeton) == 0 { // changement
			permis = lim.Point // jusqu'à MaxLecteurs lignes réécrites
		}
		if !lim.Depot() || !permis() {
			return c.repondre(EnrRefusDe(d.Id, RefusLimite))
		}
		id, err := c.changer(d)
		if err != nil {
			return c.refuser(d.Id, err, RefusRequete)
		}
		if d.Type == DemPrendrePlace && lim.Suivre != nil {
			lim.Suivre(seauMembre(lecteur(*d.Membre)), seauMembre(d.Place))
		}
		return c.repondre(EnrResultatDe(d.Id, id[:]))
	case DemPoserPoint:
		if !lim.Point() {
			return c.repondre(EnrRefusDe(d.Id, RefusLimite))
		}
		rendre, ok := lim.Octets(TaillePoint)
		if !ok {
			return c.repondre(EnrRefusDe(d.Id, RefusPleine))
		}
		ajoute, err := c.s.poserPoint(d.acces(), d.Point)
		if !ajoute {
			rendre()
		}
		if err != nil {
			return c.refuser(d.Id, err, RefusRequete)
		}
		return c.repondre(EnrResultatDe(d.Id, nil))
	case DemLirePoint:
		if !lim.Point() {
			return c.repondre(EnrRefusDe(d.Id, RefusLimite))
		}
		_, p, err := c.s.LirePoint(d.acces(), d.Morceau)
		if err != nil {
			return c.refuser(d.Id, err, RefusRequete)
		}
		if !c.mettre(EnrResultatDe(d.Id, p)) {
			return c.repondre(EnrRefusDe(d.Id, RefusLimite))
		}
	case DemRelais:
		a := c.abos[d.Boite]
		if a == nil || a.lecteur != lecteur(d.Lecture) {
			return c.repondre(EnrRefusDe(d.Id, RefusBoite))
		}
		if lim.Relais == nil {
			return c.repondre(EnrRefusDe(d.Id, RefusRequete))
		}
		if !lim.Point() {
			return c.repondre(EnrRefusDe(d.Id, RefusLimite))
		}
		r, err := lim.Relais(a.lecteur[:])
		if err != nil {
			return CodeInterne
		}
		if r == nil {
			return c.repondre(EnrRefusDe(d.Id, RefusRequete))
		}
		return c.repondre(EnrResultatDe(d.Id, r))
	case DemFermer:
		if !lim.Point() {
			return c.repondre(EnrRefusDe(d.Id, RefusLimite))
		}
		if err := c.s.fermerPrevenir(d.Boite, lecteur(d.Lecture)); err != nil {
			return c.refuser(d.Id, err, RefusRequete)
		}
		return c.repondre(EnrResultatDe(d.Id, nil))
	case DemCreerFic, DemOuvrirFic, DemFinirFic:
		return c.fichier(d, lim)
	default:
		return c.canal(d, lim)
	}
	return 0
}

// changer : 0x05, 0x10 et 0x11 ; rend la boîte.
func (c *connexion) changer(d Demande) ([16]byte, error) {
	s := c.s
	switch d.Type {
	case DemLister:
		return s.changerPrevenir(d.Ecriture, func() error {
			_, err := s.Lister(d.acces(), d.Epoque, d.Membres, d.Jeton)
			return err
		}, func(l [32]byte) bool { return slices.ContainsFunc(d.Membres, func(m Membre) bool { return m.L == l }) })
	case DemPrendrePlace:
		return s.changerPrevenir(d.Ecriture, func() error { return s.PrendrePlace(d.acces(), d.Place) },
			func(l [32]byte) bool { return l != lecteur(*d.Membre) || l == d.Place })
	default:
		return s.changerPrevenir(d.Ecriture, func() error {
			_, err := s.Creer(d.Ecriture, d.Lecteurs, d.Jeton)
			return err
		}, func(l [32]byte) bool {
			return slices.ContainsFunc(d.Lecteurs, func(j [32]byte) bool { return lecteur(j) == l })
		})
	}
}

// presenter : 0x0E ; la connexion vaut jusqu'à la fin de ce laissez-passer, et celle qui le tenait se ferme.
func (c *connexion) presenter(jeton []byte, p Passes) int {
	reste, err := p.VerifierPasse(jeton)
	if errors.Is(err, ErrJeton) {
		return CodePasse
	}
	if err != nil {
		return CodeInterne
	}
	c.admise = true
	c.fin.Store(c.depuisT0() + int64(reste))
	h := sha256.Sum256(jeton)
	s := c.s
	s.cmu.Lock()
	autre := s.passes[h]
	if s.passes[c.passe] == c {
		delete(s.passes, c.passe)
	}
	s.passes[h], c.passe = c, h
	s.cmu.Unlock()
	if autre != nil && autre != c {
		autre.arreter(CodeArret)
	}
	return c.annoncer(p)
}

// annoncer : 0x8A.
func (c *connexion) annoncer(p Passes) int {
	a, err := p.AnnoncePasses()
	if err != nil {
		return CodeInterne
	}
	return c.repondre(enrPasses(a))
}

// fichier : 0x0A à 0x0C.
func (c *connexion) fichier(d Demande, lim Limites) int {
	if !lim.Point() {
		return c.repondre(EnrRefusDe(d.Id, RefusLimite))
	}
	if d.Type == DemFinirFic {
		if err := c.s.FinirFichier(d.Boite, d.Lecture, d.Fichier); err != nil {
			return c.refuser(d.Id, err, RefusRequete)
		}
		return c.repondre(EnrResultatDe(d.Id, nil))
	}
	if lim.Fichier == nil {
		return c.repondre(EnrRefusDe(d.Id, RefusRequete))
	}
	var x EtatFichier
	var err error
	if d.Type == DemCreerFic {
		rendre, ok := lim.Place(segments.TotalSize(int(min(d.Morceaux, MorceauxMax))))
		if !ok {
			return c.repondre(EnrRefusDe(d.Id, RefusPleine))
		}
		d.Fichier = d.Id
		x, err = c.s.CreerFichier(d.Ecriture, d.Lecture, d.Id, int(d.Morceaux), int(d.Jours), d.Jetons...)
		if err != nil {
			rendre()
		}
		var manque EspaceManque
		if errors.As(err, &manque) {
			return c.repondre(EnrResultatDe(d.Id, []byte{2, byte(manque)}))
		}
	} else {
		x, err = c.s.OuvrirFichier(d.Boite, d.Lecture, d.Fichier)
	}
	if err != nil {
		return c.refuser(d.Id, err, RefusRequete)
	}
	jeton := ""
	if !x.Pret || x.Lecteur != [32]byte{} {
		jeton = lim.Fichier(d.Fichier, x.Lecteur)
	}
	return c.repondre(EnrFichierDe(d.Id, x, jeton))
}

// acquitter : rang acquitté pour l'abonnement de la connexion à la boîte id, de jeton de lecture
// j, borné au dernier rang remis à cet abonnement ; sans un tel abonnement, ou rang déjà couvert
// par le curseur connu : rien, sans transaction. Lecteurs remplacés entre-temps : rien, et plus
// rien pour cet abonnement.
func (c *connexion) acquitter(id [16]byte, j [32]byte, rang uint64) int {
	a := c.abos[id]
	if a == nil || rang <= a.lu || a.lecteur != lecteur(j) {
		return 0
	}
	t := c.s.tranche(id)
	t.mu.Lock()
	rang = min(rang, a.curseur)
	t.mu.Unlock()
	if rang <= a.lu {
		return 0
	}
	lu, err := c.s.Acquitter(id, j, rang)
	switch {
	case err == nil:
		a.lu = max(lu, rang)
	case errors.Is(err, ErrBoite):
		a.lu = math.MaxUint64
	default:
		return CodeInterne
	}
	return 0
}

// refuser : 0x83 pour une erreur du service (ErrRequete : code requete, propre à la demande) ;
// toute autre erreur ferme en 1011.
func (c *connexion) refuser(id [16]byte, err error, requete byte) int {
	var code byte
	switch {
	case errors.Is(err, ErrBoite):
		code = RefusBoite
	case errors.Is(err, ErrFermee):
		code = RefusFermee
	case errors.Is(err, ErrPleine):
		code = RefusPleine
	case errors.Is(err, ErrRequete):
		code = requete
	case errors.Is(err, ErrReessayer):
		code = RefusLimite
	case errors.Is(err, ErrJeton):
		code = RefusJeton
	case errors.Is(err, ErrPerime):
		code = RefusPerime
	case errors.Is(err, ErrPasDePoint):
		code = RefusNoPoint
	case errors.Is(err, ErrFichier):
		code = RefusFichier
	case errors.Is(err, ErrDemandes):
		code = RefusDemandes
	default:
		return CodeInterne
	}
	return c.repondre(EnrRefusDe(id, code))
}

// abonner : chaque abonnement vérifié par Service.abonner, puis rattrapé par l'écrivain depuis
// max(curseur du lecteur, depuis), depuis borné au dernier rang de la boîte (boîte effacée puis
// recréée : rangs repartis de 1) ; boîte inconnue ou jeton faux : 0x84 ; boîte fermée : 0x88, sans
// abonnement ; trames effacées par l'âge au-delà de ce point : 0x86 d'abord, et le rattrapage part
// du trou. Lire n'est jamais appelée pour une boîte sans cette vérification réussie sur la
// connexion. État lu et abonnement inscrit sous le verrou de la tranche : une fermeture passe
// avant (0x88 ici) ou après (0x88 par fermerPrevenir), jamais entre les deux.
func (c *connexion) abonner(l []Abonnement) int {
	if c.demandes += len(l); c.demandes > MaxAbonnements {
		return CodeAbonnements
	}
	for _, x := range l {
		if c.abos[x.Boite] != nil {
			return CodeInvalide
		}
		t := c.s.tranche(x.Boite)
		t.mu.Lock()
		curseur, rang, trou, fermee, err := c.s.abonner(x.Boite, x.Lecture)
		depuis := max(curseur, min(x.Depuis, rang))
		var a *abonnement
		var direct bool
		if err == nil && !fermee {
			a = &abonnement{c: c, boite: x.Boite, curseur: max(depuis, trou), lecteur: lecteur(x.Lecture), lu: curseur}
			t.inscrire(a)
			// Rien à rattraper : en direct dès maintenant, sans autre lecture.
			direct = depuis >= trou && a.curseur == rang && c.mettre(enrAJour(x.Boite, rang))
			a.direct, a.aJour = direct, direct
		}
		t.mu.Unlock()
		if errors.Is(err, ErrBoite) || fermee {
			enr := byte(EnrAbonnementRefuse)
			if fermee {
				enr = EnrFermee
			}
			if code := c.repondre(enrBoite(enr, x.Boite)); code != 0 {
				return code
			}
			continue
		}
		if err != nil {
			return CodeInterne
		}
		c.abos[x.Boite] = a
		if direct {
			continue
		}
		if depuis < trou {
			if code := c.repondre(enrBoite(EnrTrou, x.Boite)); code != 0 {
				return code
			}
		}
		c.mu.Lock()
		c.retard = append(c.retard, a)
		c.mu.Unlock()
		c.signaler()
	}
	return 0
}

// repondre : réponse propre à la connexion, écrite avant la file ; aucune place : le client ne
// lit plus, 4006.
func (c *connexion) repondre(enr []byte) int {
	if !c.mettre(enr) {
		return CodeTropLent
	}
	return 0
}

// mettre : enr en attente parmi les réponses, sauf priveMax, tenuMax (point) ou budget atteint.
func (c *connexion) mettre(enr []byte) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	if len(c.prive) >= priveMax || len(enr) > franchise && c.pleine(enr) || !c.retenir(enr) {
		return false
	}
	c.prive = append(c.prive, enr)
	c.signaler()
	return true
}

func cout(enrs ...[]byte) (n int64) {
	for _, r := range enrs {
		n += int64(len(r)) + surcout
	}
	return n
}

// tenir : n octets de plus (ou de moins) en attente. Sous c.mu.
func (c *connexion) tenir(n int64) {
	c.tenu += n
	c.s.memoire.Add(n)
}

// retenir : enrs comptés en attente s'ils tiennent sous la franchise ou dans le budget. Sous c.mu.
func (c *connexion) retenir(enrs ...[]byte) bool {
	n := cout(enrs...)
	if c.tenu+n > franchise && c.s.memoire.Load()+n > c.s.memoireMax {
		return false
	}
	c.tenir(n)
	return true
}

// pleine : enrs feraient dépasser tenuMax. Sous c.mu.
func (c *connexion) pleine(enrs ...[]byte) bool { return c.tenu+cout(enrs...) > tenuMax }

// ajouter : trame volatile mise dans la file si elle a de la place. Sous le verrou de la tranche.
func (c *connexion) ajouter(enr []byte) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if !c.arrete.Load() && !c.pleine(enr) && c.retenir(enr) {
		c.file = append(c.file, enr)
		c.signaler()
	}
}

// remettre : trames déposées (enregistrements 0x81, rangs premier, premier+1…) mises dans la
// file d'un abonnement en direct, précédées de 0x86 si des rangs manquent depuis le curseur
// (effacés par l'âge pendant le rattrapage) ; file pleine : retour au rattrapage. Un renvoi d'un
// dépôt gardé (premier ≤ curseur) n'est jamais remis deux fois. Sous le verrou de la tranche.
func (a *abonnement) remettre(premier uint64, enrs [][]byte) {
	if !a.direct || premier <= a.curseur {
		return
	}
	c := a.c
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.arrete.Load() {
		return
	}
	dernier := premier + uint64(len(enrs)) - 1
	if premier > a.curseur+1 {
		enrs = append([][]byte{enrBoite(EnrTrou, a.boite)}, enrs...)
	}
	if c.pleine(enrs...) || !c.retenir(enrs...) {
		a.direct = false
		c.retard = append(c.retard, a)
	} else {
		c.file = append(c.file, enrs...)
		a.curseur = dernier
	}
	c.signaler()
}

// ecrivain : seule goroutine qui appelle Ecrire.
func (c *connexion) ecrivain() {
	defer c.recuperer()
	for {
		lot, a := c.prochain()
		if lot == nil && a == nil {
			return
		}
		if a != nil {
			var err error
			if lot, err = c.rattraper(a); err != nil {
				c.arreter(CodeInterne)
				return
			}
		}
		for i, r := range lot {
			c.ecritDepuis.Store(c.depuisT0() + 1)
			err := c.l.Ecrire(c.ctx, r)
			c.ecritDepuis.Store(0)
			if err != nil {
				c.arreter(CodeFin)
				return
			}
			lot[i] = nil
			c.mu.Lock()
			c.tenir(-cout(r))
			c.mu.Unlock()
		}
	}
}

// prochain : réponses puis file à écrire ; sinon le premier abonnement à rattraper ; sinon
// attente. Rien (nil, nil) : fermeture décidée.
func (c *connexion) prochain() ([][]byte, *abonnement) {
	for {
		c.mu.Lock()
		if c.arrete.Load() {
			c.prive, c.file = nil, nil
			c.mu.Unlock()
			return nil, nil
		}
		lot := append(c.prive, c.file...)
		c.prive, c.file = nil, nil
		var a *abonnement
		if len(lot) == 0 && len(c.retard) > 0 {
			a = c.retard[0]
		}
		c.mu.Unlock()
		if len(lot) > 0 || a != nil {
			return lot, a
		}
		select {
		case <-c.reveil:
		case <-c.stop:
		}
	}
}

// rattraper : lot suivant de l'abonnement a (en rattrapage, premier de c.retard), précédé de
// 0x86 si sa première trame n'est pas celle qui suit le curseur, ou, lot vide, si le trou de la
// boîte dépasse le curseur (trames effacées par l'âge depuis le lot précédent). Lot complet : a
// passe en fin de c.retard (chaque boîte à son tour) ; sinon le lot est relu sous le verrou de
// la tranche et, s'il n'est toujours pas complet, a passe au direct dans la même section, suivi
// de 0x85 la première fois. Le curseur change sous ce verrou.
func (c *connexion) rattraper(a *abonnement) ([][]byte, error) {
	ts, err := c.s.Lire(a.boite, a.curseur, lotRattrapage)
	if err != nil {
		return nil, err
	}
	t := c.s.tranche(a.boite)
	t.mu.Lock()
	defer t.mu.Unlock()
	direct := false
	if len(ts) < lotRattrapage {
		if ts, err = c.s.Lire(a.boite, a.curseur, lotRattrapage); err != nil {
			return nil, err
		}
		direct = len(ts) < lotRattrapage
	}
	lot := make([][]byte, 0, len(ts)+2)
	if len(ts) > 0 && ts[0].Rang != a.curseur+1 {
		lot = append(lot, enrBoite(EnrTrou, a.boite))
	} else if len(ts) == 0 && direct {
		trou, err := c.s.trou(a.boite)
		if err != nil {
			return nil, err
		}
		if a.curseur < trou {
			a.curseur = trou
			lot = append(lot, enrBoite(EnrTrou, a.boite))
		}
	}
	for _, x := range ts {
		lot = append(lot, EnrTrameDe(a.boite, x.Rang, x.Trame))
	}
	if len(ts) > 0 {
		a.curseur = ts[len(ts)-1].Rang
	}
	if direct {
		a.direct = true
		if !a.aJour {
			a.aJour = true
			lot = append(lot, enrAJour(a.boite, a.curseur))
		}
	}
	c.mu.Lock()
	c.retard = c.retard[1:]
	if !direct {
		c.retard = append(c.retard, a)
	}
	c.tenir(cout(lot...))
	c.mu.Unlock()
	return lot, nil
}
