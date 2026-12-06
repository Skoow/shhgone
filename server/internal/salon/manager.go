package salon

import (
	"database/sql"
	"errors"
	"hash/fnv"
	"math"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"
	"time"

	"github.com/skoow/shhdrop/server/internal/blob"
	"github.com/skoow/shhdrop/server/internal/limits"
	"github.com/skoow/shhdrop/server/internal/share"
	"github.com/skoow/shhdrop/server/internal/store"
)

// Gestionnaire des salons : création, meta, entrée, sièges et jetons de
// membre. La base ne garde que les colonnes de §39.3.5 ; sièges, jetons (par SHA-256),
// nonces et rangs vivent en mémoire.
//
// Ordre des verrous : createMu → Manager.mu → salon.mu (fin.go, lignes) ; essais (rayé par id) → Manager.mu → salon.mu →
// Manager.idxMu ; Conversation a son propre verrou, pris en dernier. Bornes des appels disque
// des conversations (ecr, lec) : une place ne s'attend JAMAIS sous Manager.mu, sous salon.mu
// ni sous le verrou d'une conversation ; elle se prend avant, et sous elle seul le verrou de la
// conversation est pris ; connexion.cmu (connexion.go) est un verrou feuille, pris sous salon.mu
// (diffusion) ou seul, sous lequel aucun autre verrou n'est pris ; le verrou de Manager.flux
// (share.Streams) aussi. placeMu (pieces.go) n'est jamais pris sous salon.mu ; sous lui, seuls
// les verrous internes des blob.Store (usage) sont pris. Aucune sortie (journal, stderr) : les
// erreurs remontent à l'appelant, messages fixes.

const (
	// maxEssais : valeur de failed_attempts qui marque une ligne morte (salon détruit par le
	// créateur, un membre, le compte ou l'administration ; fin.go). Ce n'est plus un nombre
	// d'essais : depuis D42-38, les K_preuve_s fausses sont comptées en mémoire seulement
	// (essais.go) et ne détruisent jamais le salon ; rien n'incrémente plus la colonne.
	maxEssais = 10
	// reserveCreation : place disque libre exigée pour créer un salon : le budget
	// de pièces d'un salon (Budget, 2 Gio). Ce n'est pas une réservation : chaque pièce et chaque
	// trame revérifient SHH_STORAGE_MAX (placer, plein), qui reste le vrai garde-fou du disque.
	reserveCreation int64 = Budget
	kdfOps                = 3
	kdfMem                = 67108864
	// VivantsParBloc : salons vivants au plus par bloc /48 (par adresse en IPv4), pour que
	// 14 blocs à 15 créations par jour ne prennent pas les SHH_SALONS_MAX places (spec
	// §39.3.6, réglable).
	VivantsParBloc = 5
	// TramesParJourDefaut : trames non volatiles rangées au plus par salon et par jour de durée
	// du salon (tramesMaxLocked ; décision du propriétaire du 6 décembre, après la campagne
	// d'essais : 100 000 pour 24 h, 300 000 pour 3 jours, 700 000 pour 7 jours ; un seul plafond
	// de 100 000 arrêtait un salon de 7 jours très actif, les entrées effacées restant comptées
	// dans l'index). Sans plafond par salon, seul celui du disque arrêtait une conversation, qui
	// pouvait remplir le disque de tous, puis faire tuer le processus faute de mémoire (32 o
	// d'index par trame).
	// Effet sur le disque (TailleEmplacement = 4 168 o ; un emplacement n'est rendu qu'à la fin
	// ou au renouvellement du salon, même effacé à 24 h) : 100 000 trames ≈ 417 Mo et 3,1 Mio
	// d'index ; 7 jours ≈ 2,92 Go de conversation par salon (plus 2 Gio de pièces, Budget), soit
	// au pire ≈ 50 Go pour un compte Pro (10 salons de 7 jours) et ≈ 17 Go pour un compte Plus
	// (5 salons de 3 jours), au lieu de ≈ 26 Go et 13 Go avec 100 000 par salon. Le disque ne
	// peut pas être saturé pour autant : chaque emplacement compte dans StorageMax (octetsConv,
	// Manager.plein : 0x0C au-delà ; ENOSPC aussi), et la mémoire reste bornée par
	// SalonFramesTotal. 100 000 par jour, c'est plus que les 1 200 trames par heure d'un siège
	// actif (28 800 par jour), sans couvrir le pire cas de 20 sièges au plafond (576 000 par
	// jour). Réglable (Config.TramesMax).
	TramesParJourDefaut = 100000
	// videMax : un salon où personne n'est entré est effacé ce délai après sa création (40
	// adresses prenaient les SHH_SALONS_MAX places pour 24 h sans jamais y entrer).
	// « Entré » : un Rejoindre réussi (créateur ou invité) ; le siège 0,
	// gardé au créateur, ne compte pas tant qu'il n'est pas entré.
	videMax = 15 * time.Minute
	// quart : arrondi des échéances (plancher15) : toujours un multiple de quart.
	quart = 900
)

// Config : dépendances du gestionnaire, toutes obligatoires (NewManager).
type Config struct {
	DB                   *sql.DB
	Pieces               *blob.Store
	DossierConversations string
	Now                  func() time.Time
	Max                  int   // SHH_SALONS_MAX
	StorageMax           int64 // SHH_STORAGE_MAX
	// UsedPartages : octets des partages (blob.Store des partages).
	UsedPartages func() (int64, error)
	// TramesMax (facultatif, SHH_SALON_FRAMES_MAX) : trames non volatiles rangées au plus par
	// salon et par jour de sa durée (0 : TramesParJourDefaut ; tramesMaxLocked). Au-delà : 0x0C
	// pour ce salon seulement.
	TramesMax int
	// SalonFramesTotal (facultatif, SHH_SALON_FRAMES_TOTAL) : trames non volatiles rangées au
	// plus EN MÉMOIRE, tous salons confondus (0 : sans plafond, tests seulement ; en production
	// toujours posé, calé sur GOMEMLIMIT, config.Capacity). Au-delà : 0x0C, quel que soit le
	// salon. Vrai garde-fou de la mémoire.
	SalonFramesTotal int
	// OnAbandon (facultatif) : pièce effacée sans avoir été finalisée (limits.AbandonUpload :
	// sa place d'envoi en cours est rendue, ses octets comptent comme abandonnés).
	OnAbandon func(id string)
	// ConvDiskOps (facultatif, config.Capacity.ConvDiskOps) : appels disque simultanés au plus
	// sur les fichiers de conversation, pour les écritures d'une part et pour les lectures de
	// l'autre (deux bornes de cette taille ; 0 : ConvDiskOpsDefaut).
	ConvDiskOps int
	// Vidage (facultatif) : vidages regroupés du WAL (store.Vidage, partagé avec les partages),
	// demandés après chaque effacement ou réécriture sensible d'une ligne de salon ou de
	// pièce ; le serveur en fait tourner la boucle. Absent : un Vidage propre, sans boucle.
	Vidage *store.Vidage
	// Palier (facultatif, SHH_COMPTES=1) : limites du compte h, lues à
	// chaque création qui porte un compte et à chaque réglage d'un salon créé par un compte. Son
	// erreur (compte banni, supprimé, base illisible) est rendue telle quelle. nil : une création
	// avec compte est refusée (ErrBase) et les réglages d'un salon de compte ne sont pas bornés
	// par le palier (salon créé avant que SHH_COMPTES passe à 0 : sa ligne survit au
	// redémarrage).
	Palier func(h [16]byte) (Palier, error)
	// CleReprise (facultatif, SHH_SALONS_CLE_FILE, LireCleMaitresse) : clé maîtresse des salons,
	// qui enveloppe la clé de chaque conversation rangée en continu (persistance.go). nil :
	// aucun salon n'est repris après un redémarrage (conversations et pièces purgées, comme avant
	// le 25 novembre).
	CleReprise *[32]byte
}

// Palier : ce que le compte créateur permet (conception du compte §11) : salons vivants à la
// fois, places (max_members, créateur compris), durée en heures au plus. Offre (D42-86) : 0
// gratuit, 1 Plus, 2 Pro (pass valable rattaché au compte) ; Recharge : jour UTC de sa remise à
// neuf mensuelle (0 en gratuit).
type Palier struct {
	Salons, Places, Heures int
	Offre                  int
	Recharge               int64
}

// PalierDepasse : création ou réglage au-delà du palier du compte (409 palier, avec les
// limites).
type PalierDepasse struct{ Palier }

func (e *PalierDepasse) Error() string { return "salon: palier du compte dépassé" }

// palierSansCompte : limites rendues (409 palier) à une création ou un renouvellement sans
// compte (SHH_COMPTES=0, ou salon créé sans compte) qui demande plus de
// DureeSalonGratuitHeures (décision du propriétaire du 6 décembre : sans compte, Gratuit).
var palierSansCompte = Palier{Salons: VivantsParBloc, Places: nbSieges, Heures: DureeSalonGratuitHeures}

// ConvDiskOpsDefaut : taille par défaut de chacune des deux bornes des conversations.
const ConvDiskOpsDefaut = 16

// Manager : salons vivants du processus. Sûr pour un usage concurrent.
type Manager struct {
	cfg      Config
	faux     essais     // mots de passe faux à l'entrée (essais.go), en mémoire seulement
	createMu sync.Mutex // vérification du plafond et insertion d'une création, atomiques
	// ecr, lec : bornes des appels disque des fichiers de conversation (chacun tient un fil du
	// système tant que le disque ne répond pas), écritures et lectures. Séparées de la borne des
	// partages et des pièces (blob.Store.Gate), et l'une de l'autre : des transferts de partages
	// sur un disque lent ne retardent ni les messages ni leurs effacements, et des lecteurs lents
	// (rattrapage) n'affament pas les écritures. Prises hors de tout verrou (voir l'ordre des
	// verrous).
	ecr, lec *blob.Gate
	// vidage : Config.Vidage, jamais nil après NewManager (nil pour un Manager bâti à la main,
	// commandes hors du serveur : Demander ne fait alors rien).
	vidage *store.Vidage
	essais [64]sync.Mutex

	mu     sync.Mutex
	salons map[string]*salon // id interne → état (créé au premier Rejoindre)
	// vivants : salons créés par ce processus et pas encore finis (id interne → bloc et
	// échéance) ; parBloc : leur nombre par bloc (clé opaque, CreerReq.Bloc). En mémoire
	// seulement : un redémarrage les oublie (les salons d'avant ne comptent plus).
	vivants map[string]vivant
	parBloc map[[32]byte]int
	// curseurEchues : dernier id du dernier lot plein lu par echuesSansEtat (fin.go), "" pour
	// repartir du début.
	curseurEchues string

	idxMu sync.Mutex
	// index : SHA-256 d'un jeton (valide ou révoqué) → salon ; la vérité est dans salon.jetons
	// et salon.revoques (une entrée ici sans eux vaut « inconnu »).
	index map[[32]byte]*salon

	// arrete : FermerTout appelée (arrêt du serveur) ; plus aucune connexion inscrite.
	arrete atomic.Bool
	// servis : appels de Servir en cours (AttendreConnexions).
	servis atomic.Int64
	// paniquesTick : paniques récupérées dans Tick (Run, PaniquesTick), sans identifiant.
	paniquesTick atomic.Int64
	// nettoyagesRates : suppressions de lignes ratées par l'entretien (lignes), sans
	// identifiant ; la ligne reste et la passe suivante la reprend.
	nettoyagesRates atomic.Int64
	// octetsConv : somme des tailles des conversations ouvertes (Conversation.compterDans) :
	// usage lu sans verrou ni parcours des salons (UsedBytes, plein).
	octetsConv atomic.Int64
	// tramesGlob : trames non volatiles rangées en mémoire, tous salons confondus (somme des
	// len(s.index) des salons vivants). Incrémenté à chaque trame rangée (relais.go), diminué
	// quand un index est vidé (fin, renouvellement). Comparé à tramesTotalMax (plafond global)
	// sous le verrou du salon : un léger dépassement (une trame par Recevoir simultané, comme
	// pour m.plein) est accepté.
	tramesGlob atomic.Int64
	// passesDisque, passesPieces : passes de entretienDisque et de entretienPieces (brouillage
	// des dates une fois sur passesParBrouillage).
	passesDisque, passesPieces atomic.Int64
	// resyncPieces : des fichiers de pièces ont été supprimés par un autre processus (lignes
	// disparues) : usage du blob.Store à relire par entretienPieces.
	resyncPieces atomic.Bool
	// tramesPot : trames rangées au-delà de la part réservée de leur salon, tous salons
	// confondus (salon.globInc, globDec) : le pot commun, plafonné par potTramesMax.
	tramesPot atomic.Int64
	// placeMu, reserves : place des pièces en cours de réservation (placer, pieces.go).
	placeMu  sync.Mutex
	reserves atomic.Int64
	// pieceIdx : identifiant de pièce → salon (sous idxMu), pour les routes à jeton d'envoi.
	pieceIdx map[string]*salon
	// flux : lectures de segments de pièces en cours (pieces.go).
	flux share.Streams

	// sansLimiteSiege : tests seulement (limites par siège coupées, limites.go) ; jamais posé
	// en production (NewManager le laisse à false : limites actives).
	sansLimiteSiege bool

	// persMu : une passe de persistance à la fois (persistance.go) ; jamais pris sous le verrou
	// d'un salon. persistRatees : passes qui n'ont pas pu tout écrire (sans identifiant).
	persMu        sync.Mutex
	persistRatees atomic.Int64
	// wsErreurs : WebSocket fermés par le serveur sur une erreur interne (code 1011), depuis le
	// démarrage ; un entier, sans salon ni siège (tableau de bord, D42-57).
	wsErreurs atomic.Int64
}

var errConfig = errors.New("salon: configuration incomplète")

// NewManager vérifie que chaque champ est posé.
func NewManager(c Config) (*Manager, error) {
	if c.DB == nil || c.Pieces == nil || c.DossierConversations == "" || c.Now == nil || c.Max <= 0 ||
		c.StorageMax <= 0 || c.UsedPartages == nil {
		return nil, errConfig
	}
	// Dossier des pièces créé ici (0700) : absent, UsedBytes échouerait fermé et bloquerait
	// aussi les partages.
	if c.Pieces.Dir == "" {
		return nil, errConfig
	}
	if err := os.MkdirAll(c.Pieces.Dir, 0o700); err != nil {
		return nil, es(err)
	}
	// Dates du dossier à l'epoch dès sa création (blob.Store les y remet ensuite).
	if err := os.Chtimes(c.Pieces.Dir, time.Unix(0, 0), time.Unix(0, 0)); err != nil {
		return nil, es(err)
	}
	ops := c.ConvDiskOps
	if ops <= 0 {
		ops = ConvDiskOpsDefaut
	}
	v := c.Vidage
	if v == nil {
		v = store.NewVidage(c.DB)
	}
	return &Manager{cfg: c, salons: map[string]*salon{}, index: map[[32]byte]*salon{},
		vivants: map[string]vivant{}, parBloc: map[[32]byte]int{}, pieceIdx: map[string]*salon{},
		ecr: blob.NewGate(ops), lec: blob.NewGate(ops), vidage: v}, nil
}

// vivant : bloc et échéance d'un salon compté dans parBloc ; ne : création (secondes Unix) ;
// entre : un Rejoindre a réussi (videMax).
type vivant struct {
	bloc  [32]byte
	exp   int64
	ne    int64
	entre bool
}

// tramesParJour : Config.TramesMax ou TramesParJourDefaut.
func (m *Manager) tramesParJour() int {
	if m.cfg.TramesMax > 0 {
		return m.cfg.TramesMax
	}
	return TramesParJourDefaut
}

// tramesMaxLocked : trames non volatiles rangées au plus dans la conversation de s :
// tramesParJour par jour entamé de la durée du salon (1, 6, 12 ou 24 h : 1 jour ; 3 jours :
// 3 ; 7 jours : 7). La durée est comptée de la première trame de l'index (création ou dernier
// renouvellement : l'index est vidé à chacun, et une entrée effacée y reste avec son heure de
// réception, recuMs, gardée par la reprise après un redémarrage) jusqu'à l'échéance ; sans
// trame rangée, le plafond d'un jour suffit (index vide). Bornée de 1 à DureeSalonMaxHeures / 24
// jours (horloge qui recule, échéance changée). Appelé sous s.mu.
func (m *Manager) tramesMaxLocked(s *salon) int {
	if len(s.index) == 0 {
		return m.tramesParJour()
	}
	return tramesPourDuree(m.tramesParJour(), s.expires.UnixMilli()-s.index[0].recuMs)
}

// tramesPourDuree : parJour × jours entamés de dureeMs (1 à DureeSalonMaxHeures / 24).
func tramesPourDuree(parJour int, dureeMs int64) int {
	const jourMs = int64(24 * time.Hour / time.Millisecond)
	jours := min(max((dureeMs+jourMs-1)/jourMs, 1), DureeSalonMaxHeures/24)
	return parJour * int(jours)
}

// tramesTotalMax : plafond global des trames en mémoire (Config.SalonFramesTotal) ;
// math.MaxInt32 si non posé (tests : sans plafond global).
func (m *Manager) tramesTotalMax() int {
	if m.cfg.SalonFramesTotal > 0 {
		return m.cfg.SalonFramesTotal
	}
	return math.MaxInt32
}

// PartTrames : part de trames en mémoire réservée à chaque salon, pour un plafond global total
// et max salons au plus (le plafond global était un pot commun, qu'un groupe de salons pouvait
// vider pour tous les autres). La moitié du plafond global est réservée, à parts égales entre
// les max salons possibles (jamais plus que le plafond par salon) ; le reste (pot) est commun.
// max × part + pot = total : le garde-fou de la mémoire ne bouge pas. Exportée pour le
// contrôle de démarrage (config : une part trop petite refuse le démarrage).
func PartTrames(total, max, parSalon int) (part, pot int) {
	if total <= 0 || max <= 0 {
		return 0, total
	}
	part = min(total/2/max, parSalon)
	return part, total - max*part
}

// partTrames : part réservée et pot commun de ce gestionnaire (0, 0 sans plafond global).
func (m *Manager) partTrames() (part, pot int) {
	if m.cfg.SalonFramesTotal <= 0 {
		return 0, 0
	}
	return PartTrames(m.cfg.SalonFramesTotal, m.cfg.Max, m.tramesParJour())
}

// parBlocMax : salons vivants au plus par bloc : VivantsParBloc, et au plus 1/8 de Max (part
// équitable ; limits.FairShare).
func (m *Manager) parBlocMax() int { return max(1, min(VivantsParBloc, m.cfg.Max/limits.FairShare)) }

// reserveSalons : dernières places de Max, ouvertes seulement à un bloc sans salon vivant
// (nouveau venu ; limits.FairReserve).
func (m *Manager) reserveSalons() int { return m.cfg.Max / limits.FairReserve }

// vides : salons où personne n'est entré, créés depuis videMax au moins. Sous m.mu.
func (m *Manager) videsLocked(now int64) []string {
	var ids []string
	for id, v := range m.vivants {
		if !v.entre && v.ne+int64(videMax/time.Second) <= now {
			ids = append(ids, id)
		}
	}
	return ids
}

// effacerVides : chaque salon vide depuis videMax est détruit (comme une destruction : ligne,
// fichier de conversation et pièces effacés, place du bloc rendue). Sous essaiLock, revérifié :
// un Rejoindre en cours, qui tient ce verrou jusqu'à marquer l'entrée, n'est jamais pris de
// vitesse.
func (m *Manager) effacerVides(now int64) {
	ids := func() []string { m.mu.Lock(); defer m.mu.Unlock(); return m.videsLocked(now) }()
	for _, id := range ids {
		m.effacerVide(id)
	}
}

// effacerVide : le salon id, s'il est toujours vide, est détruit sous son verrou d'entrée,
// rendu par defer : une panique dans la fin (récupérée par l'entretien, passeSure) ne garde pas
// la raie (sinon le verrou restait pris pour toujours, et avec lui
// toute entrée d'un salon sur 64, puis la passe disque).
func (m *Manager) effacerVide(id string) {
	mu := m.essaiLock(id)
	mu.Lock()
	defer mu.Unlock()
	if m.encoreVide(id) {
		_ = m.detruire(id) // partie disque ratée : reprise par l'entretien (reprendreFin)
	}
}

// encoreVide : personne n'est entré dans le salon id, toujours compté.
func (m *Manager) encoreVide(id string) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	v, ok := m.vivants[id]
	return ok && !v.entre
}

// marquerEntre : un Rejoindre a réussi dans le salon id.
func (m *Manager) marquerEntre(id string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if v, ok := m.vivants[id]; ok && !v.entre {
		v.entre = true
		m.vivants[id] = v
	}
}

// finirLocked retire le salon id du compte de son bloc ; sans effet s'il n'y est pas (déjà
// fini, ou créé avant un redémarrage). Appelé sous m.mu.
func (m *Manager) finirLocked(id string) {
	v, ok := m.vivants[id]
	if !ok {
		return
	}
	delete(m.vivants, id)
	if m.parBloc[v.bloc]--; m.parBloc[v.bloc] <= 0 {
		delete(m.parBloc, v.bloc)
	}
}

// avecMu : f sous Manager.mu, rendu par defer : une panique de f, récupérée par l'entretien
// (passeSure) ou par net/http, ne garde pas le verrou.
func (m *Manager) avecMu(f func()) {
	m.mu.Lock()
	defer m.mu.Unlock()
	f()
}

// echusLocked retire du compte les salons échus à now. Appelé sous m.mu.
func (m *Manager) echusLocked(now int64) {
	for id, v := range m.vivants {
		if v.exp <= now {
			m.finirLocked(id)
		}
	}
}

// essaiLock : verrou des entrées du salon id (rayé, comme share.attemptLock) : vérification
// de K_preuve_s, décompte des essais et attribution du siège sont atomiques.
func (m *Manager) essaiLock(id string) *sync.Mutex {
	h := fnv.New32a()
	h.Write([]byte(id))
	return &m.essais[h.Sum32()%uint32(len(m.essais))]
}

func secs(n int64) time.Duration { return time.Duration(n) * time.Second }

// notFound : ErrNotFound pour une ligne absente, ErrBase (fixe) pour toute autre erreur.
func notFound(err error) error {
	if errors.Is(err, sql.ErrNoRows) {
		return ErrNotFound
	}
	return base(err)
}

// base : ErrBase à la place d'une erreur SQL (le texte du pilote peut citer la requête ou le
// chemin de la base) ; nil reste nil.
func base(err error) error {
	if err == nil {
		return nil
	}
	return ErrBase
}

// CreerReq : POST /api/rooms. AccessV, ManageV, ProofV : SHA-256 de K_accès_s, S_gestion
// et K_preuve_s (les deux premiers calculés par le serveur depuis les secrets reçus). Bloc :
// clé opaque du bloc du client (limits.CleBloc), non nulle, gardée en mémoire seulement.
// Compte (SHH_COMPTES=1) : h du compte créateur, rangé dans salons.compte (seul lien compte ↔
// salons, effacé avec la ligne) ; nil : salon sans compte (colonne NULL).
type CreerReq struct {
	AccessV, ManageV, ProofV, Salt       []byte
	TTLHours, MaxMembers, KdfOps, KdfMem int
	Bloc                                 [32]byte
	Compte                               *[16]byte
}

// Valide : valeurs de la spécification (durée, membres, Argon2id, longueurs, vérificateurs
// distincts et non vides). Vérifiée par la couche HTTP avant l'anti-robot et le quota.
func (r CreerReq) Valide() bool {
	return dureeSalonValide(r.TTLHours) &&
		r.MaxMembers >= 2 && r.MaxMembers <= nbSieges && r.KdfOps == kdfOps && r.KdfMem == kdfMem &&
		len(r.Salt) == 16 && len(r.AccessV) == 32 && len(r.ManageV) == 32 && len(r.ProofV) == 32 &&
		share.NotEmptyHash(r.AccessV, r.ManageV, r.ProofV) && string(r.AccessV) != string(r.ManageV) &&
		string(r.ProofV) != string(r.AccessV) && string(r.ProofV) != string(r.ManageV) && r.Bloc != [32]byte{}
}

// Creer range un salon et rend le délai jusqu'à son échéance (ceil15(now + ttl), seule date
// stockée). ErrConflict si access_v ou manage_v est déjà pris ; ErrBusy si Max salons vivants
// existent déjà ou si l'usage total plus 2 Gio dépasse StorageMax ; *Attente (jusqu'au
// quart d'heure suivant, où une échéance peut libérer une place) si le bloc a déjà
// VivantsParBloc salons vivants. Un refus ne prend aucune place du bloc.
//
// Avec un compte : palier lu (Config.Palier) puis salons vivants du compte comptés sous
// createMu, comme l'insertion : deux créations simultanées du même compte ne dépassent pas le
// palier, et une création qui lit le palier après l'effacement du compte est refusée (la
// seconde passe de fermeture de compte.Supprimer prend ce verrou après l'effacement).
// *PalierDepasse au-delà (places, durée, salons vivants).
// plancher15 : échéance arrondie au quart d'heure inférieur (D42-63, 2 décembre) : un salon ne
// vit jamais plus que la durée choisie (au plus 15 min de moins) ; l'heure de création reste
// masquée au quart d'heure sur le disque. Avant : quart d'heure supérieur (share.Ceil15), qui
// faisait afficher « 24 h 03 » à un salon de 24 h.
func plancher15(t int64) int64 { return t - t%quart }

func (m *Manager) Creer(r CreerReq) (time.Duration, error) {
	if !r.Valide() {
		return 0, ErrBadRequest
	}
	now := m.cfg.Now().Unix()
	exp := plancher15(now + int64(r.TTLHours)*3600)
	m.createMu.Lock()
	defer m.createMu.Unlock()
	var un int
	switch err := m.cfg.DB.QueryRow(`SELECT 1 FROM salons WHERE access_v=? OR manage_v=?`, r.AccessV, r.ManageV).Scan(&un); {
	case err == nil:
		return 0, ErrConflict
	case !errors.Is(err, sql.ErrNoRows):
		return 0, base(err)
	}
	parBloc := m.parBlocMax()
	if r.Compte == nil && r.TTLHours > DureeSalonGratuitHeures {
		return 0, &PalierDepasse{palierSansCompte} // sans compte : durées de Gratuit
	}
	if r.Compte != nil {
		p, err := m.palierCreationLocked(r)
		if err != nil {
			return 0, err
		}
		// D42-86 : un compte Plus ou Pro garde ses salons ouverts à la fois (5, 10) même
		// derrière une seule adresse, sans dépasser la part équitable de Max (1/FairShare).
		if p.Offre != 0 {
			parBloc = max(parBloc, min(p.Salons, max(1, m.cfg.Max/limits.FairShare)))
		}
	}
	var vivants int
	if err := m.cfg.DB.QueryRow(`SELECT count(*) FROM salons WHERE expires_at>? AND failed_attempts<?`,
		now, maxEssais).Scan(&vivants); err != nil {
		return 0, base(err)
	}
	if vivants >= m.cfg.Max {
		return 0, ErrBusy
	}
	var nouveau bool
	m.avecMu(func() { m.echusLocked(now); nouveau = m.parBloc[r.Bloc] == 0 })
	// Réserve des nouveaux venus : les dernières places de Max et le dernier
	// huitième du stockage ne vont qu'à un bloc sans salon vivant.
	if !nouveau && vivants >= m.cfg.Max-m.reserveSalons() {
		return 0, ErrBusy
	}
	partages, err := m.cfg.UsedPartages()
	if err != nil {
		return 0, es(err)
	}
	salons, err := m.usedBytes()
	if err != nil {
		return 0, err
	}
	if partages+salons+reserveCreation > share.StorageLimit(m.cfg.StorageMax, true) {
		return 0, ErrSansPlace // même un nouveau venu n'aurait pas la place : rien ne passera
	}
	if partages+salons+reserveCreation > share.StorageLimit(m.cfg.StorageMax, nouveau) {
		return 0, ErrBusy
	}
	// Place du bloc prise avant l'insertion (une destruction de ce salon, même immédiate,
	// la retrouve), rendue si l'insertion échoue.
	id := share.NewID()
	var pris bool
	m.avecMu(func() {
		m.echusLocked(now)
		if pris = m.parBloc[r.Bloc] < parBloc; pris {
			m.vivants[id] = vivant{bloc: r.Bloc, exp: exp, ne: now}
			m.parBloc[r.Bloc]++
		}
	})
	if !pris {
		return 0, &Attente{Retry: secs(quart - (now%quart+quart)%quart)}
	}
	var compte any // NULL sans compte
	if r.Compte != nil {
		compte = r.Compte[:]
	}
	if _, err := m.cfg.DB.Exec(`INSERT INTO salons(id,access_v,manage_v,proof_v,salt,kdf_ops,kdf_mem,expires_at,
		max_members,members_can_destroy,compte) VALUES(?,?,?,?,?,?,?,?,?,0,?)`, id, r.AccessV, r.ManageV, r.ProofV,
		r.Salt, r.KdfOps, r.KdfMem, exp, r.MaxMembers, compte); err != nil {
		m.avecMu(func() { m.finirLocked(id) })
		return 0, base(err)
	}
	return secs(exp - now), nil
}

// palierCreationLocked : palier du compte de r (Config.Palier) : places, durée, puis salons
// vivants du compte. Sous createMu.
func (m *Manager) palierCreationLocked(r CreerReq) (Palier, error) {
	if m.cfg.Palier == nil {
		return Palier{}, ErrBase // compte sans crochet : refus fermé
	}
	p, err := m.cfg.Palier(*r.Compte)
	if err != nil {
		return Palier{}, err
	}
	if r.MaxMembers > p.Places || r.TTLHours > p.Heures {
		return Palier{}, &PalierDepasse{p}
	}
	n, err := m.SalonsDuCompte(*r.Compte)
	if err != nil {
		return Palier{}, err
	}
	if n >= p.Salons {
		return Palier{}, &PalierDepasse{p}
	}
	return p, nil
}

// VerifierPalier : contrôle du palier du compte AVANT la preuve anti-robot (ROBUSTESSE-3,
// 6 décembre) : une création que le palier refusera (salons ouverts à la fois, places, durée)
// est refusée tout de suite (*PalierDepasse, 409), sans faire calculer ni consommer la preuve.
// Creer refait le même contrôle sous createMu (deux créations simultanées) : celui-ci n'est
// qu'un refus précoce. Sans compte (r.Compte nil) : seulement la durée, celles de Gratuit
// (décision du propriétaire du 6 décembre).
func (m *Manager) VerifierPalier(r CreerReq) error {
	if r.Compte == nil {
		if r.TTLHours > DureeSalonGratuitHeures {
			return &PalierDepasse{palierSansCompte}
		}
		return nil
	}
	_, err := m.palierCreationLocked(r)
	return err
}

// SalonsDuCompte : salons vivants (ni échus, ni détruits) créés par le compte h.
func (m *Manager) SalonsDuCompte(h [16]byte) (int, error) {
	var n int
	err := m.cfg.DB.QueryRow(`SELECT count(*) FROM salons WHERE compte=? AND expires_at>? AND failed_attempts<?`,
		h[:], m.cfg.Now().Unix(), maxEssais).Scan(&n)
	return n, base(err)
}

// SalonVue : un salon vivant du compte (GET /api/account/rooms). ID : identifiant interne, qui
// ne sort jamais du serveur (le compte n'en montre qu'une ref éphémère) ; ExpireVers :
// échéance (secondes Unix, multiple de 15 min, seule date gardée) ; Places : max_members ;
// Sieges : sièges occupés (0 si personne n'est encore entré).
type SalonVue struct {
	ID             string
	ExpireVers     int64
	Places, Sieges int
}

// SalonsVivantsDuCompte : salons vivants créés par le compte h, par échéance croissante.
func (m *Manager) SalonsVivantsDuCompte(h [16]byte) ([]SalonVue, error) {
	rows, err := m.cfg.DB.Query(`SELECT id, expires_at, max_members FROM salons WHERE compte=? AND expires_at>?
		AND failed_attempts<? ORDER BY expires_at, id`, h[:], m.cfg.Now().Unix(), maxEssais)
	if err != nil {
		return nil, base(err)
	}
	defer rows.Close()
	var out []SalonVue
	for rows.Next() {
		var v SalonVue
		if err := rows.Scan(&v.ID, &v.ExpireVers, &v.Places); err != nil {
			return nil, base(err)
		}
		out = append(out, v)
	}
	if err := rows.Err(); err != nil {
		return nil, base(err)
	}
	for i := range out {
		m.mu.Lock()
		s := m.salons[out[i].ID]
		m.mu.Unlock()
		if s != nil {
			out[i].Sieges = s.occupes()
		}
	}
	return out, nil
}

// CompteDuSalon : compte créateur du salon de K_accès_s, vivant ou non (bannissement par
// lien) ; nil pour un salon sans compte ; ErrNotFound si aucune ligne.
func (m *Manager) CompteDuSalon(kAcces []byte) (*[16]byte, error) {
	v := share.Verifier(kAcces)
	if v == nil {
		return nil, ErrNotFound
	}
	var c []byte
	if err := m.cfg.DB.QueryRow(`SELECT compte FROM salons WHERE access_v=?`, v).Scan(&c); err != nil {
		return nil, notFound(err)
	}
	return compteDe(c), nil
}

// CompteDuSalonID : compte créateur du salon d'identifiant interne id (salon signalé désigné
// par le tableau de bord), vivant ou non ; nil sans compte ; ErrNotFound si aucune ligne.
func (m *Manager) CompteDuSalonID(id string) (*[16]byte, error) {
	var c []byte
	if err := m.cfg.DB.QueryRow(`SELECT compte FROM salons WHERE id=?`, id).Scan(&c); err != nil {
		return nil, notFound(err)
	}
	return compteDe(c), nil
}

// SalonsAvecCompte : salons vivants créés par un compte, tous comptes confondus (agrégat du
// tableau de bord, conception du compte §21.14.2).
func (m *Manager) SalonsAvecCompte() (int, error) {
	var n int
	err := m.cfg.DB.QueryRow(`SELECT count(*) FROM salons WHERE compte IS NOT NULL AND expires_at>? AND failed_attempts<?`,
		m.cfg.Now().Unix(), maxEssais).Scan(&n)
	return n, base(err)
}

// compteDe : colonne salons.compte lue (nil, ou 16 octets par la contrainte du schéma).
func compteDe(c []byte) *[16]byte {
	if len(c) != 16 {
		return nil
	}
	h := [16]byte(c)
	return &h
}

// Meta : GET /api/rooms/meta. Salon inconnu, échu ou détruit : ErrNotFound.
//
// Campagne d'essais du 6 décembre (SALON-ACCES-4, 24, 25) : aussi le nombre de places
// (MaxMembers, déjà rendu par rejoindre), Full (aucune place d'invité libre : « complet » dit dès
// l'ouverture du lien, sans attendre Argon2id) et AntiRobot (une entrée d'invité devra joindre une
// preuve anti-robot : le site la calcule d'emblée, sans requête refusée). Rien de plus que ce que
// rejoindre dit déjà à qui a le lien.
type Meta struct {
	ExpiresIn      time.Duration
	Salt           []byte
	KdfOps, KdfMem int
	MaxMembers     int
	Full           bool
	AntiRobot      bool
}

func (m *Manager) Meta(kAcces []byte) (Meta, error) {
	v := share.Verifier(kAcces)
	if v == nil {
		return Meta{}, ErrNotFound
	}
	now := m.cfg.Now().Unix()
	var r Meta
	var exp int64
	var id string
	if err := m.cfg.DB.QueryRow(`SELECT id, expires_at, salt, kdf_ops, kdf_mem, max_members FROM salons
		WHERE access_v=? AND expires_at>? AND failed_attempts<?`, v, now, maxEssais).
		Scan(&id, &exp, &r.Salt, &r.KdfOps, &r.KdfMem, &r.MaxMembers); err != nil {
		return Meta{}, notFound(err)
	}
	r.ExpiresIn = secs(exp - now)
	r.Full = m.complet(id)
	r.AntiRobot = m.faux.exige(id, false)
	return r, nil
}

// complet : aucune place d'invité libre dans le salon id (état en mémoire ; un salon où personne
// n'est encore entré n'est jamais complet).
func (m *Manager) complet(id string) bool {
	m.mu.Lock()
	s := m.salons[id]
	m.mu.Unlock()
	if s == nil {
		return false
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	_, err := s.choisirLocked(false)
	return err != nil
}

// Entree : réponse de rejoindre (§39.3.3). Seq : rang de l'annonce (0x02, ou
// 0x0A quand le créateur reprend le siège 0) ; Nonce : nonce_arrivée de cette annonce.
type Entree struct {
	Jeton      [32]byte
	Siege      uint8
	Seq        uint64
	Nonce      [16]byte
	ExpiresIn  time.Duration
	MaxMembers int
	BudgetLeft int64
}

// Rejoindre : POST /api/rooms/join. sGestion (nil si absent) juste : siège 0, repris
// s'il est occupé (ancien jeton oublié, ses lectures de pièces en cours coupées, 0x0A).
// Invité : plus petit siège libre de 1 à 9, tant que les invités sont moins de
// max_members − 1 et les arrivées d'invités moins de 5 × max_members (sinon ErrFull). Reprise
// du siège 0 : plafond de repriseMax par heure (sinon *Attente), et l'ancienne connexion du
// siège est fermée (4005). K_preuve_s fausse : *BadPassword ; au 3ᵉ essai faux de la même
// connexion, *Attente (1 min, puis 5 min, 30 min, 24 h : essais.go) ; jamais de destruction (D42-38, essais.go). Après SeuilSalon
// essais faux au total : ErrAntiRobot sans preuve anti-robot. sGestion faux : ErrBadRequest,
// sans essai compté.
// qui : clé pseudonymisée de la connexion (limiteur), pour les essais faux ; jamais l'adresse.
// antirobot : une preuve anti-robot valable accompagne la requête (vérifiée par l'API).
func (m *Manager) Rejoindre(kAcces, kPreuve, sGestion []byte, qui string, antirobot bool) (Entree, error) {
	return m.rejoindre(kAcces, kPreuve, sGestion, qui, antirobot, false)
}

// Verifier : POST /api/rooms/join avec « check » (décision du propriétaire du 6 décembre,
// campagne d'essais, n° 6 : la place n'est prise qu'au clic « Entrer », plus au mot de passe).
// Mêmes contrôles et mêmes essais faux comptés que Rejoindre (blocage, preuve anti-robot,
// S_gestion), plus ErrFull si aucune place n'est libre ; mais aucune place n'est prise et aucun
// jeton n'est donné : qui ouvre le lien et tape le mot de passe sans entrer ne laisse plus de
// « place fantôme » (SALON-ACCES-17). Une vérification réussie oublie les essais faux de la
// connexion, comme une entrée.
func (m *Manager) Verifier(kAcces, kPreuve, sGestion []byte, qui string, antirobot bool) error {
	_, err := m.rejoindre(kAcces, kPreuve, sGestion, qui, antirobot, true)
	return err
}

func (m *Manager) rejoindre(kAcces, kPreuve, sGestion []byte, qui string, antirobot, verifier bool) (Entree, error) {
	v := share.Verifier(kAcces)
	if v == nil {
		return Entree{}, ErrNotFound
	}
	if len(kPreuve) != 32 || (sGestion != nil && len(sGestion) != 32) {
		return Entree{}, ErrBadRequest
	}
	now := m.cfg.Now()
	var id string
	if err := m.cfg.DB.QueryRow(`SELECT id FROM salons WHERE access_v=? AND expires_at>? AND failed_attempts<?`,
		v, now.Unix(), maxEssais).Scan(&id); err != nil {
		return Entree{}, notFound(err)
	}
	mu := m.essaiLock(id)
	mu.Lock()
	defer mu.Unlock()
	// Relu sous le verrou : un essai concurrent a pu détruire le salon.
	var proofV, manageV []byte
	var exp, piecesBytes int64
	var maxMembers int
	if err := m.cfg.DB.QueryRow(`SELECT proof_v, manage_v, expires_at, max_members, pieces_bytes
		FROM salons WHERE id=? AND access_v=? AND expires_at>? AND failed_attempts<?`, id, v, now.Unix(), maxEssais).
		Scan(&proofV, &manageV, &exp, &maxMembers, &piecesBytes); err != nil {
		return Entree{}, notFound(err)
	}
	// Connexion bloquée pour ce salon ; après trop d'essais faux au total, preuve anti-robot
	// exigée (essais.go). Le créateur (S_gestion juste) n'est jamais bloqué par les essais des
	// autres : ses propres essais faux sont comptés sous une clé à part.
	createurOK := sGestion != nil && share.Match(sGestion, manageV)
	if createurOK {
		qui = cleCreateur(qui)
	}
	if d := m.faux.attente(id, qui, now); d > 0 {
		return Entree{}, &Attente{Retry: d}
	}
	if !antirobot && m.faux.exige(id, createurOK) {
		return Entree{}, ErrAntiRobot
	}
	if !share.Match(kPreuve, proofV) {
		return Entree{}, m.echec(id, qui, now)
	}
	createur := sGestion != nil
	if createur && !share.Match(sGestion, manageV) {
		return Entree{}, ErrBadRequest
	}
	if verifier {
		if !createur && m.complet(id) {
			return Entree{}, ErrFull
		}
		m.faux.reussi(id, qui)
		return Entree{}, nil
	}
	s, err := m.etat(id, exp, maxMembers)
	if err != nil {
		return Entree{}, err
	}
	e, err := m.entrer(s, id, createur, now, exp, maxMembers, piecesBytes)
	if err == nil {
		m.faux.reussi(id, qui)
		// Jeton rangé avant d'être rendu (persistance.go) : jamais un jeton qu'un plantage
		// juste après ferait oublier. Échec d'écriture : l'entrée reste (passe suivante).
		_ = m.persister(s)
	}
	return e, err
}

// entrer : partie mémoire de Rejoindre, sous le verrou du salon.
func (m *Manager) entrer(s *salon, id string, createur bool, now time.Time, exp int64, maxMembers int,
	piecesBytes int64) (Entree, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.fini {
		return Entree{}, ErrNotFound
	}
	n, err := s.choisirLocked(createur)
	if err != nil {
		return Entree{}, err
	}
	ancien := s.sieges[n] // créateur qui reprend le siège 0
	jeton, x, err := s.installerLocked(n, ancien != nil, now)
	if err != nil {
		return Entree{}, err
	}
	if !createur {
		s.arrivees++
	}
	if c := s.conns[n]; ancien != nil && c != nil {
		// Ancien jeton remplacé (appareil perdu ou volé) : sa connexion ne reçoit plus rien,
		// 0x05 raison 4 puis 4005 (une seule connexion par siège ; 4004 pousserait un client
		// à refaire rejoindre, et deux appareils du créateur se délogeraient en boucle).
		c.arreter(CodeRemplace, EnrFin(s.seq, RaisonRemplace))
	}
	if ancien != nil {
		delete(s.jetons, ancien.jetonV)
		// Lectures de pièces en cours de l'ancien jeton coupées (Streams.mu : feuille).
		m.flux.Revoke(cleFluxMembre(ancien.jetonV))
	}
	m.indexer(func(index map[[32]byte]*salon) {
		if ancien != nil {
			delete(index, ancien.jetonV)
		}
		index[x.jetonV] = s
	})
	m.marquerEntre(id) // sous essaiLock : effacerVides ne peut plus le prendre pour vide
	return Entree{
		Jeton: jeton, Siege: n, Seq: x.emis, Nonce: x.nonce, ExpiresIn: secs(exp - now.Unix()),
		MaxMembers: maxMembers, BudgetLeft: Budget - piecesBytes,
	}, nil
}

// choisirLocked : siège donné à une entrée. Le créateur n'est soumis ni au
// plafond des sièges invités ni à celui des arrivées : sa place lui est gardée.
func (s *salon) choisirLocked(createur bool) (uint8, error) {
	if createur {
		return 0, nil
	}
	if s.arrivees >= arriveesParMembre*s.maxMembers {
		return 0, ErrFull
	}
	invites, libre := 0, -1
	for n := 1; n < nbSieges; n++ {
		if s.sieges[n] != nil {
			invites++
		} else if libre < 0 {
			libre = n
		}
	}
	if invites >= s.maxMembers-1 || libre < 0 {
		return 0, ErrFull
	}
	return uint8(libre), nil
}

// etat : état mémoire du salon id, créé (fichier de conversation compris) s'il n'existe pas ;
// ErrNotFound si le salon a été détruit (tombe), même par un appel sans essaiLock.
func (m *Manager) etat(id string, exp int64, maxMembers int) (*salon, error) {
	m.mu.Lock()
	s := m.salons[id]
	m.mu.Unlock()
	if s == nil {
		conv, err := OuvrirConversation(m.cfg.DossierConversations, id)
		if err != nil {
			return nil, err
		}
		conv.lec = m.lec // lectures bornées, hors de tout verrou (Conversation.Lire)
		conv.compterDans(&m.octetsConv)
		neuf := nouveauSalon(id, time.Unix(exp, 0), maxMembers, conv, m.now)
		if m.cfg.CleReprise != nil {
			neuf.p.actif = true
			neuf.poserConvLocked(conv, conv.cleCopie()) // pas encore partagé : sans verrou
		}
		neuf.flux = &m.flux
		neuf.glob = &m.tramesGlob
		if m.cfg.SalonFramesTotal > 0 {
			neuf.pot = &m.tramesPot
			neuf.part, neuf.potMax = m.partTrames()
		}
		m.mu.Lock()
		if s = m.salons[id]; s == nil {
			m.salons[id], s = neuf, neuf
		}
		m.mu.Unlock()
		if s != neuf {
			conv.Detruire() // une destruction (tombe) ou une autre création est passée entre-temps
		}
	}
	if s.estFini() {
		return nil, ErrNotFound
	}
	return s, nil
}

// echec compte une K_preuve_s fausse (sous essaiLock(id)). Le salon n'est jamais détruit
// (29 novembre) : dès le 3ᵉ essai faux d'une même connexion, elle seule est bloquée (Attente),
// de plus en plus longtemps (essais.go, delaiBlocage).
func (m *Manager) echec(id, qui string, now time.Time) error {
	left, d := m.faux.echec(id, qui, now)
	if left > 0 {
		return &BadPassword{AttemptsLeft: left}
	}
	if d <= 0 {
		d = delaiBlocage(EssaisParConnexion)
	}
	return &Attente{Retry: d}
}

// Gestion : GET /api/rooms/manage ; present = sièges occupés.
func (m *Manager) Gestion(sGestion []byte) (expiresIn time.Duration, present int, err error) {
	v := share.Verifier(sGestion)
	if v == nil {
		return 0, 0, ErrNotFound
	}
	now := m.cfg.Now().Unix()
	var id string
	var exp int64
	if err := m.cfg.DB.QueryRow(`SELECT id, expires_at FROM salons WHERE manage_v=? AND expires_at>? AND failed_attempts<?`,
		v, now, maxEssais).Scan(&id, &exp); err != nil {
		return 0, 0, notFound(err)
	}
	m.mu.Lock()
	s := m.salons[id]
	m.mu.Unlock()
	if s != nil {
		present = s.occupes()
	}
	return secs(exp - now), present, nil
}

// Membre : membre désigné par un jeton (accueil du WebSocket, routes des pièces). jetonV :
// SHA-256 du jeton (jamais le jeton), pour reconnaître un jeton révoqué depuis (perimeLocked).
type Membre struct {
	salon          *salon
	siege          uint8
	emis, plancher uint64
	jetonV         [32]byte
}

// Cle : identité du siège dans son salon (identifiant interne du salon puis numéro du siège),
// pour l'étiquette de siège des identifiants du relais (api, etiquetteSiege). Jamais envoyée
// telle quelle : seulement sous HMAC.
func (mb Membre) Cle() []byte {
	return append([]byte(mb.salon.id), 0, mb.siege)
}

// Membre : ErrExcluded pour un jeton révoqué ; ErrNotFound pour un jeton inconnu (jamais
// donné, oublié, remplacé), de mauvaise longueur, ou d'un salon échu. La recherche se fait
// par SHA-256 du jeton (32 octets aléatoires) : le temps de recherche ne renseigne pas sur
// un jeton valide.
func (m *Manager) Membre(jeton []byte) (Membre, error) {
	v := share.Verifier(jeton)
	if v == nil {
		return Membre{}, ErrNotFound
	}
	h := [32]byte(v)
	m.idxMu.Lock()
	s := m.index[h]
	m.idxMu.Unlock()
	if s == nil {
		return Membre{}, ErrNotFound
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.fini || !m.cfg.Now().Before(s.expires) {
		return Membre{}, ErrNotFound
	}
	if _, ok := s.revoques[h]; ok {
		return Membre{}, ErrExcluded
	}
	n, ok := s.jetons[h]
	if !ok || n >= nbSieges || s.sieges[n] == nil || s.sieges[n].jetonV != h {
		return Membre{}, ErrNotFound
	}
	x := s.sieges[n]
	return Membre{salon: s, siege: n, emis: x.emis, plancher: x.plancher, jetonV: h}, nil
}

// departLocked : départ du siège n (Quitter, « Quitter et signaler », siège jamais connecté
// après jamaisConnecteMax) : 0x03 au
// journal (sortirLocked) ; sans effet s'il est libre. Appelé sous s.mu.
func (m *Manager) departLocked(s *salon, n uint8) {
	m.sortirLocked(s, n, func(seq uint64) []byte { return EnrDepart(seq, n) }, false)
}

// sortirLocked : le siège n est libéré, annoncé par enr (0x03 départ, ou 0x09 exclusion,
// exclusion.go) : annonce au journal, siège retiré des lecteurs attendus de toutes les trames
// (effacements en chaîne, 0x0E après l'annonce), jeton oublié et ses lectures de pièces en
// cours coupées. revoquer (exclusion) : l'empreinte du jeton est gardée parmi les révoqués et
// dans l'index jusqu'à la fin du salon (Membre rend alors ErrExcluded) ; sinon elle est
// retirée de l'index. Sans effet si le siège est libre. Ne peut pas échouer (invariant du
// journal, annoncerLocked : un siège occupé peut toujours être annoncé libéré). Appelé sous
// s.mu.
func (m *Manager) sortirLocked(s *salon, n uint8, enr func(seq uint64) []byte, revoquer bool) {
	if s.sieges[n] == nil {
		return
	}
	s.annoncerLocked(enr, true)
	s.plusAttenduLocked(n, true)
	jv, _ := s.oublierLocked(n)
	if revoquer {
		s.revoques[jv] = struct{}{}
	} else {
		m.indexer(func(index map[[32]byte]*salon) { delete(index, jv) })
	}
	m.flux.Revoke(cleFluxMembre(jv)) // lectures de pièces en cours de ce jeton coupées
}

// Tick : une passe d'entretien complète, mémoire, disque puis pièces (tests, et tout appelant
// qui veut l'entretien fait au retour). En marche (Run), les trois passes tournent chacune dans
// sa goroutine : la passe mémoire n'attend jamais le disque (une borne des appels disque
// saturée, ou un disque lent, figeait l'entretien de tous les salons, donc les effacements à
// échéance et les fins de vie), et la passe disque n'attend jamais la borne des partages et des
// pièces.
func (m *Manager) Tick() {
	m.faux.purger(m.cfg.Now()) // essais faux : salons sans essai depuis BlocageEssais (essais.go)
	m.entretienMemoire()
	m.entretienDisque()
	m.entretienPieces()
}

// copieSalons : salons en mémoire, copiés sous Manager.mu (defer : une panique, récupérée par
// Run, ne garde pas le verrou).
func (m *Manager) copieSalons(avant func()) []*salon {
	m.mu.Lock()
	defer m.mu.Unlock()
	if avant != nil {
		avant()
	}
	salons := make([]*salon, 0, len(m.salons))
	for _, s := range m.salons {
		salons = append(salons, s)
	}
	return salons
}

// entretienMemoire : passe d'entretien sans aucun appel disque ni requête SQL, et sans
// attendre aucune borne (chaque seconde, Run) : trames des règles 1 à 3 échues (délai après
// lecture par tous) marquées effacées, donc plus jamais servies, et 0x0E diffusé ; pièces
// échues marquées effacées, flux coupés ; sièges jamais connectés libérés ;
// salons arrivés à échéance finis en raison 1 pour tout ce qui est en mémoire (oublier : 0x05
// aux connectés, jetons, journal et index oubliés) ; places de bloc des salons échus rendues.
// Tout ce qui reste à faire sur le disque est laissé à entretienDisque.
func (m *Manager) entretienMemoire() {
	now := m.cfg.Now()
	for _, s := range m.copieSalons(func() { m.echusLocked(now.Unix()) }) {
		if m.entretenir(s, now) {
			m.avecMu(func() { m.finirLocked(s.id) })
			m.oublier(s, RaisonExpire, false) // partie disque : entretienDisque (reprendreFin)
		}
	}
}

// entretienDisque : passe d'entretien sur les fichiers de conversation et la base (chaque
// seconde, Run, dans sa propre goroutine ; elle peut attendre un disque lent sans retarder
// entretienMemoire). Elle ne prend JAMAIS la borne des partages et des pièces
// (blob.Store.Gate, que des transferts de partages sur un disque lent saturent) : tout ce qui
// la prend est dans entretienPieces (sinon une pièce à purger
// faisait attendre, derrière cette borne, l'écrasement des trames effacées et les fins de tous
// les salons). Dans l'ordre, chaque étape pour tous les salons avant la suivante : salons où
// personne n'est entré effacés (jamais de pièce : personne n'y a de jeton) ; emplacements des
// trames effacées écrasés (ecraser, borne des écritures de conversation) ; fins restées à
// faire : conversation détruite, clé oubliée et ligne rendue morte (finHorsPieces ; pièces et
// suppression de la ligne : entretienPieces) ; salons dont la ligne vivante a disparu (admin
// destroy, wipe) finis de même.
func (m *Manager) entretienDisque() {
	now := m.cfg.Now()
	m.effacerVides(now.Unix())
	salons := m.copieSalons(nil)
	for _, s := range salons {
		_ = m.ecraser(s) // erreur : trames déjà plus servies (marquerLocked)
	}
	for _, s := range salons {
		if s.finIncomplete() {
			m.finHorsPieces(s)
		}
	}
	if partis := m.disparus(); len(partis) > 0 {
		for _, s := range partis {
			m.oublier(s, RaisonDetruit, false) // place du bloc déjà rendue (disparus)
			m.finHorsPieces(s)
		}
		// Fichiers de pièces supprimés par un autre processus : usage à relire (entretienPieces).
		m.resyncPieces.Store(true)
	}
	// Une fois par minute : dates d'inode des conversations brouillées.
	if m.passesDisque.Add(1)%passesParBrouillage == 0 {
		_ = m.brouillerConversations()
	}
}

// entretienPieces : passe d'entretien de tout ce qui passe par la borne des partages et des
// pièces (chaque seconde, Run, dans sa propre goroutine : elle peut attendre cette borne sans
// retarder ni entretienMemoire ni entretienDisque) : pièces effacées (fichier puis ligne) ;
// fins restées à faire achevées (achever : pièces, puis ligne du salon) ; tombes échues
// oubliées une fois leur fin complète et leurs pièces purgées (un effacement raté est retenté
// au passage suivant) ; puis passe sur la base (lignes, fin.go : lignes mortes, lignes
// échues sans état).
func (m *Manager) entretienPieces() {
	now := m.cfg.Now()
	for _, s := range m.copieSalons(nil) {
		m.purger(s) // hors du verrou du salon
		m.reprendreFin(s)
		if s.tombeEchue(now) && !s.resteAPurger() && !s.finIncomplete() {
			m.oublierTombe(s)
		}
	}
	m.lignes(now)
	if m.resyncPieces.Swap(false) {
		if m.cfg.Pieces.Resync() != nil {
			m.resyncPieces.Store(true) // relu au passage suivant
		}
	}
	// Une fois par minute : dates d'inode des pièces brouillées.
	if m.passesPieces.Add(1)%passesParBrouillage == 0 {
		_ = es(m.cfg.Pieces.ScrubTimes())
	}
}

// passesParBrouillage : passes disque de l'entretien (une par seconde) entre deux brouillages
// des dates d'inode.
const passesParBrouillage = 60

// BrouillerDates remet à l'epoch les dates de chaque fichier de conversation et de pièce, et
// de leurs dossiers : leur date de changement d'inode (ctime) devient l'heure de ce passage, la
// même pour tous, et non plus celle du dernier message, du dernier retrait ou de la dernière
// suppression (blob.Store.ScrubTimes). Entre deux passages (une minute), le ctime d'une
// conversation qui vient de recevoir un message donne encore l'heure de ce message ; la date de
// création (btime) ne peut pas être changée. Hors de tout verrou ; écritures sous la borne des
// écritures de conversation.
func (m *Manager) BrouillerDates() error {
	return errors.Join(m.brouillerConversations(), es(m.cfg.Pieces.ScrubTimes()))
}

// brouillerConversations : BrouillerDates pour les fichiers de conversation et leur dossier
// (sans la borne des partages et des pièces : passe disque de l'entretien).
func (m *Manager) brouillerConversations() error {
	es0, err := os.ReadDir(m.cfg.DossierConversations)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return es(err)
	}
	var premiere error
	noter := func(err error) {
		if err != nil && !errors.Is(err, os.ErrNotExist) && premiere == nil {
			premiere = err
		}
	}
	for _, e := range es0 {
		if !e.IsDir() && idValide(e.Name()) {
			noter(m.ecr.Do(func() error { return sansDate(filepath.Join(m.cfg.DossierConversations, e.Name())) }))
		}
	}
	if err == nil {
		noter(m.ecr.Do(func() error { return sansDate(m.cfg.DossierConversations) }))
	}
	return premiere
}

// oublierTombe : tombe s retirée de Manager.salons (si c'est toujours elle).
func (m *Manager) oublierTombe(s *salon) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.salons[s.id] == s {
		delete(m.salons, s.id)
		m.faux.oublier(s.id) // essais faux effacés avec le salon
	}
}

// margeTombe : une tombe est gardée jusqu'à l'échéance plus cette marge : un
// Rejoindre qui a lu la ligne juste avant l'échéance ne recrée ni état ni fichier.
const margeTombe = time.Minute

// entretenir : passe mémoire de l'entretien sur un salon, sous son verrou (defer : une panique
// ne le garde jamais) ; rend vrai pour un salon vivant arrivé à son échéance (à finir).
func (m *Manager) entretenir(s *salon, now time.Time) (echu bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.fini {
		return false
	}
	if !now.Before(s.expires) {
		return true
	}
	s.effacerEchuesLocked(now.UnixMilli())
	s.expirerLocked(now.UnixMilli()) // messages reçus depuis VieMessageMax, lus ou non
	// Un siège connecté au moins une fois n'est jamais libéré ici : un absent reste réservé et
	// attendu par les trames des règles 1 à 3 jusqu'à son retour, son départ, son exclusion ou la
	// fin du salon. Seul un siège invité qui n'a jamais ouvert de WebSocket dans les
	// jamaisConnecteMax après son entrée part (0x03 : réponse de rejoindre
	// perdue, remplissage) ; son arrivée reste comptée (s.arrivees).
	for n, x := range s.sieges {
		if x != nil && x.jamaisConnecte && now.Sub(x.entre) >= jamaisConnecteMax {
			m.departLocked(s, uint8(n))
		}
	}
	s.echuesPiecesLocked(now) // pièces échues marquées (aPurger) : effacées par entretienDisque
	return false
}

// tombeEchue : tombe (salon fini) dont l'échéance plus margeTombe est passée.
func (s *salon) tombeEchue(now time.Time) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.fini && !now.Before(s.expires.Add(margeTombe))
}

// resteAPurger : des pièces du salon attendent encore leur effacement (purger en échec).
func (s *salon) resteAPurger() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return len(s.aPurger) > 0
}

// now : Config.Now lue à chaque appel (un test peut la remplacer après la création d'un salon).
func (m *Manager) now() time.Time { return m.cfg.Now() }

// usedBytes : octets des pièces (blob.Store, usage en cache, et réservations en cours) et des
// fichiers de conversation (octetsConv, atomique) : O(1), sans Manager.mu ni parcours des
// salons.
func (m *Manager) usedBytes() (int64, error) {
	// Réservations lues avant l'usage des fichiers : une réservation n'est rendue qu'une fois
	// son fichier compté par le blob.Store, elle est donc vue d'un côté ou de l'autre (au pire
	// deux fois), jamais d'aucun.
	r := m.reserves.Load()
	u, err := m.cfg.Pieces.UsedBytes()
	if err != nil {
		return 0, es(err)
	}
	return r + u + m.octetsConv.Load(), nil
}

// plein : n octets de plus dépasseraient StorageMax (partages, pièces et conversations) ;
// échec fermé : usage illisible → plein. Sans Manager.mu ; pas sous salon.mu quand même :
// UsedPartages et l'usage des pièces prennent leurs propres verrous et peuvent relire un
// dossier (premier appel, Resync).
func (m *Manager) plein(n int64) bool {
	partages, err := m.cfg.UsedPartages()
	if err != nil {
		return true
	}
	return partages+m.UsedBytes()+n > m.cfg.StorageMax
}

// Usage : octets des pièces et des conversations (usedBytes), avec l'erreur de lecture
// (démarrage : checkStorage).
func (m *Manager) Usage() (int64, error) { return m.usedBytes() }

// UsedBytes : usedBytes pour le décompte des partages ; échec fermé : usage illisible des
// pièces → StorageMax (aucune création tant qu'il ne se relit pas).
func (m *Manager) UsedBytes() int64 {
	u, err := m.usedBytes()
	if err != nil {
		return m.cfg.StorageMax
	}
	return u
}

// occupes : sièges occupés, sous le verrou du salon.
func (s *salon) occupes() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.occupesLocked()
}

// indexer : f sur Manager.index, sous idxMu (souvent pris sous salon.mu : defer, jamais
// d'Unlock explicite sous ce verrou).
func (m *Manager) indexer(f func(index map[[32]byte]*salon)) {
	m.idxMu.Lock()
	defer m.idxMu.Unlock()
	f(m.index)
}
