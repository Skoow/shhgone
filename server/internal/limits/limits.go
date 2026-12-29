// Package limits applique les quotas de création et la limite de débit (spec §4, §9.3).
//
// Tout est en mémoire. Les compteurs sont indexés par HMAC-SHA-256(secret du jour, préfixe IP) :
// données pseudonymisées, jamais écrites sur disque. À minuit à Paris (Europe/Paris, heure
// d'été comprise ; jour civil de Paris, paquet paris, point 14 du 4 décembre), un nouveau secret
// aléatoire est tiré et tous les compteurs sont effacés, sauf ceux des envois encore en
// cours (rotateLocked) : ils restent comptés sous leur clé de la veille, et le secret de la
// veille reste en mémoire tant qu'un de ces envois vit (UploadLife au plus). Un tel envoi
// finalisé passe dans les quotas du jour, sous la clé du jour de l'adresse qui le finalise
// (FinishUpload). La clé de Connexion a son propre secret, gardé un jour de plus.
package limits

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"net/netip"
	"sync"
	"time"

	"github.com/skoow/shhdrop/server/internal/paris"
)

const (
	// Partages gratuits (D42-104, 5 décembre : un volume par jour au lieu de 3 partages par
	// jour) : octets utiles par jour de Paris, par connexion (IPv4 ou /64) et par /48, sans
	// nombre de partages. Réservés à la création et à chaque agrandissement, ramenés à la taille
	// finale à la finalisation (D42-99) ; les octets reçus restent comptés. Le /48 garde à peu
	// près le rapport d'avant (10 partages contre 3, soit 13,3 Gio), arrondi à 12 Gio : trois
	// connexions pleines. Les pièces jointes des salons comptent aussi ici (BeginPiece).
	BytesPer64 = 4 << 30
	BytesPer48 = 12 << 30
	// PartageMin (D42-104, 5 décembre) : chaque partage gratuit compte au moins 10 Mio dans le
	// volume du jour, à la création comme à la finalisation (max(taille, PartageMin)) : une note
	// ne coûte plus presque rien, au plus 409 partages gratuits par jour et par connexion
	// (4 Gio / 10 Mio). Ni les partages payants (comptés en jetons de 10 Mio) ni les pièces
	// jointes des salons (BeginPiece, bornées par le salon) ne sont concernés.
	PartageMin = 10 << 20
	// Partages payants (spec §38.6, conception du paiement §11) : octets utiles par jour, à part
	// des quotas gratuits (un jeton par partage borne déjà leur nombre) : Plus 40 Gio par
	// connexion et 80 par /48, Pro 100 et 200. Ils ne comptent pas dans les créations du jour.
	PaidBytesPlus64 = 40 << 30
	PaidBytesPlus48 = 80 << 30
	PaidBytesPro64  = 100 << 30
	PaidBytesPro48  = 200 << 30
	// PaidUploadLife : vie d'un envoi payant non finalisé (24 h au-delà de 2 Gio, spec §41.2),
	// arrondie au quart d'heure comme UploadLife.
	PaidUploadLife = 24*time.Hour + 15*time.Minute
	// RequestsPerMin : requêtes par minute et par connexion (décision du propriétaire du
	// 7 décembre : une limite anti-abus est au moins 10 fois au-dessus de l'usage le plus
	// intense d'un humain ; 60 était atteint par une personne qui naviguait vite). Refus :
	// 429 {"error":"rate"}.
	RequestsPerMin = 600
	// RequestsPer48Min : requêtes par minute et par bloc /48 (un /56 résidentiel donne 256
	// /64 ; sans ce plafond la limite par connexion ne bornait rien), 10 fois la connexion.
	RequestsPer48Min = 6000
	// PagesPerMin, PagesPer48Min : pages et fichiers du site (hors /api) par minute, par
	// connexion et par /48 ou IPv4 (AllowPage), à part des requêtes de l'API : une ouverture du
	// site à froid demande quelques dizaines de fichiers, gardés ensuite par le navigateur.
	PagesPerMin   = 1500
	PagesPer48Min = 15000
	// WebhooksPerMin, WebhooksPer48Min : webhooks de paiement par minute, par connexion et par
	// /48 (AllowWebhook), à part des requêtes ordinaires.
	WebhooksPerMin   = 600
	WebhooksPer48Min = 6000
	// SegmentsPerMin : requêtes de segments à jeton valide par minute et par connexion,
	// compteur à part ; valeur par défaut, réglable (SetSegmentsPerMin, SHH_SEGMENTS_PER_MIN).
	// 1 500 segments de 4 Mio par minute ≈ 840 Mbit/s par expéditeur (600 plafonnait un envoi
	// sur la fibre à ≈ 335 Mbit/s).
	SegmentsPerMin = 1500
	// SegmentsPer48Min : même compteur par bloc /48 (10 × la connexion), pour qu'un /48
	// découpé en /64 ne multiplie pas le débit par 65 536.
	SegmentsPer48Min = 10 * SegmentsPerMin
	// Envois non finalisés à la fois (spec §29.5 ; relevés le 7 décembre, décision du
	// propriétaire).
	PendingPer64 = 5
	PendingPer48 = 15
	// Octets abandonnés (envois effacés sans finalize) par jour (spec §29.5).
	AbandonedPer64 = 12 << 30
	AbandonedPer48 = 24 << 30
	// pendingRetry : Retry-After quand la connexion a déjà ses envois en cours.
	pendingRetry = 60 * time.Second
	hour         = 3600
)

// Salon (spec §39.3.6) : compteurs à part de ceux des partages, sous les
// mêmes clés HMAC du jour.
const (
	// Entrées (POST /api/rooms/join) par heure (fenêtre fixe UTC ; relevées le 7 décembre,
	// décision du propriétaire). Les créations de salons n'ont plus de plafond par jour (retiré
	// le 7 décembre) : preuve anti-robot à chaque création, salons vivants par bloc
	// (VivantsParBloc), palier du compte et SHH_SALONS_MAX.
	JoinsPer64 = 120
	JoinsPer48 = 1200
	// Vérifications du pseudo d'un invité du salon (POST /api/account/username/available, sans compte ni
	// salon) par heure (fenêtre fixe UTC) : par connexion et par /48. Borne l'énumération des
	// pseudos des comptes.
	PseudoInvitePer64 = 300
	PseudoInvitePer48 = 1000
	// Commandes de paiement par heure (conception du paiement §8) : par connexion et par /48.
	CommandesPer64 = 10
	CommandesPer48 = 30
	// Trames montantes par minute (fenêtre fixe), toutes connexions WebSocket confondues.
	// 2 400 par connexion (/64) et 24 000 par /48 ou par IPv4 (relevées le 7 décembre, décision du
	// propriétaire) : une famille ou un bureau derrière un même NAT partage une adresse IPv4,
	// et un membre actif envoie environ 48 trames par minute (accusés, « en train d'écrire »,
	// messages ; exigence C-3 17). Le seau de cadence par siège (rafale de 60, puis 1 par
	// seconde, salon/limites.go) borne déjà chaque membre.
	FramesPer64 = 2400
	FramesPer48 = 24000
)

// UploadLife : vie maximale d'un envoi non finalisé, 6 h arrondies au quart d'heure supérieur
// (share.uploadWindow et ceil15, spec §24, §41.2). Un envoi en cours à minuit à Paris reste
// compté le lendemain au plus ce temps après sa création.
const UploadLife = 6*time.Hour + 15*time.Minute

// Prefixes rend la connexion et le bloc d'une adresse : IPv4 (y compris ::ffff:a.b.c.d)
// → l'adresse elle-même pour les deux ; IPv6 → préfixes /64 et /48. Une adresse invalide
// tombe dans un seau commun.
func Prefixes(ip netip.Addr) (p64, p48 string) {
	ip = ip.Unmap().WithZone("")
	switch {
	case ip.Is4():
		return ip.String(), ip.String()
	case ip.Is6():
		a, _ := ip.Prefix(64)
		b, _ := ip.Prefix(48)
		return a.String(), b.String()
	}
	return "invalid", "invalid"
}

type Limiter struct {
	now func() time.Time

	mu  sync.Mutex
	day int64 // jour de Paris courant (paris.Jour : jours depuis 1970)
	// minuit : prochain minuit de Paris (fin du jour courant), pour les délais des refus du jour.
	minuit  time.Time
	secret  []byte
	count64 map[string]int
	count48 map[string]int
	bytes64 map[string]int64
	bytes48 map[string]int64
	// Octets utiles du jour des partages payants (Plus et Pro, comptés ensemble ; plafonds selon
	// la formule de l'envoi).
	paid64 map[string]int64
	paid48 map[string]int64
	minute int64 // minute courante (minutes depuis 1970)
	req    map[string]int
	req48  map[string]int
	// Pages et fichiers du site de la minute (AllowPage).
	page64, page48 map[string]int
	seg            map[string]int
	seg48          map[string]int
	// Salon : entrées de l'heure, trames de la minute.
	hour   int64 // heure courante (heures depuis 1970)
	join64 map[string]int
	join48 map[string]int
	inv64  map[string]int
	inv48  map[string]int
	// Paiement (conception du paiement §8) : commandes de l'heure.
	paie64  map[string]int
	paie48  map[string]int
	frame64 map[string]int
	frame48 map[string]int
	// Demandes des WebSocket de boîtes de la minute (GardeBoites).
	boite64, boite48 map[string]int
	// Envois en cours (BeginUpload → FinishUpload / CancelUpload / AbandonUpload) : id →
	// clés pseudonymisées du jour de la création, en mémoire seulement (spec §29.5).
	uploads map[string]upload
	pend64  map[string]int
	pend48  map[string]int
	aband64 map[string]int64
	aband48 map[string]int64
	// Envois de la veille encore en cours (rotateLocked ; upload.old). prev : secret de la
	// veille, nil dès qu'il n'en reste aucun ; prevUntil : heure à laquelle le dernier est
	// oublié d'office.
	prev      []byte
	prevUntil int64
	// voix, voixHier : secrets de Connexion, du jour et de la veille (nil au premier jour), à part
	// de ceux des quotas : la clé de la veille y reste toujours connue un jour de plus.
	voix, voixHier []byte
	// bloc : clé de CleBloc (crypto/rand), jamais écrite, remplacée à minuit à Paris.
	bloc []byte
	// seg64Max, seg48Max : requêtes de segments par minute (SegmentsPerMin, SegmentsPer48Min,
	// SetSegmentsPerMin).
	seg64Max, seg48Max int
	// Compte (conception du compte par passkey §7.2 ; compte.go) : comptes créés du jour ;
	// échecs de connexion, essais de la clé de récupération, écritures,
	// ajouts de passkey et vérifications de l'heure ; connexions commencées de la minute. Clés :
	// HMAC du secret du jour sur le préfixe IP ou sur h (jamais en clair) ; vidées à la minute, à
	// l'heure ou à minuit à Paris.
	insc64, insc48       map[string]int
	echec64, echec48     map[string]int
	recup64, recup48     map[string]int
	coffreCpt, pseudoCpt map[string]int
	cnx64, cnx48         map[string]int
	// jetonsJour : jetons anonymes de l'annuaire émis du jour, par compte et par sorte
	// (AllowJetonsAnnuaire, HMAC du jour de h), ajouts de passkey ; rech64, rech48 : requêtes sans session de
	// l'annuaire de l'heure (AllowRecherche).
	jetonsJour     map[string]int
	rech64, rech48 map[string]int
	// wh64, wh48 : webhooks de paiement de la minute (AllowWebhook), à part des requêtes.
	wh64, wh48  map[string]int
	bannirHeure int // global, aucune clé
	// pointBoite, pointBoite48 : seaux du point de reprise (compte.go), vidés à minuit à Paris ;
	// messages : seaux des dépôts par boîte (AllowMessage). Pleins oubliés à chaque minute.
	pointBoite, pointBoite48 map[string]*seau
	messages                 map[string]*seau
	// depot64, depot48 : octets déposés dans les boîtes du jour (AllowDepotOctets).
	depot64, depot48 map[string]int64
	// bytes64Max, bytes48Max : octets utiles par jour (BytesPer64, BytesPer48), ramenés à
	// StorageMax / FairShare par SetStorage (part équitable du stockage).
	bytes64Max, bytes48Max int64
}

// SetSegmentsPerMin : n requêtes de segments par minute et par connexion, 10 × n par bloc
// /48 ; n ≤ 0 garde SegmentsPerMin. À appeler avant de servir.
func (l *Limiter) SetSegmentsPerMin(n int) {
	if n <= 0 {
		return
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	l.seg64Max, l.seg48Max = n, 10*n
}

// SetStorage : part équitable du stockage : une connexion ou un bloc /48 ne réserve pas plus
// de storageMax / FairShare octets utiles par jour (les partages vivent 24 h au plus : c'est
// aussi sa part du disque), en plus de BytesPer64 et BytesPer48.
// À appeler avant de servir.
func (l *Limiter) SetStorage(storageMax int64) {
	if storageMax <= 0 {
		return
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	share := max(1, storageMax/FairShare)
	l.bytes64Max, l.bytes48Max = min(BytesPer64, share), min(BytesPer48, share)
}

// Newcomer : la connexion de ip et son bloc /48 n'ont rien créé aujourd'hui (jour de Paris) et n'ont
// aucun envoi en cours. Seul un nouveau venu peut prendre la réserve de stockage (share,
// CreateReq.Newcomer). À lire avant BeginUpload.
func (l *Limiter) Newcomer(ip netip.Addr) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	k64, k48 := l.keyLocked(ip)
	var o64, o48 string
	if l.prev != nil {
		o64, o48 = keys(l.prev, ip)
	}
	return l.count64[k64]+l.count64[o64]+l.count48[k48]+l.count48[o48] == 0 &&
		l.pend64[k64]+l.pend64[o64]+l.pend48[k48]+l.pend48[o48] == 0 &&
		l.bytes64[k64]+l.bytes64[o64]+l.bytes48[k48]+l.bytes48[o48] == 0
}

type upload struct {
	k64, k48 string
	bytes    int64 // réservés à la création (rendus si l'envoi n'aboutit pas)
	recv     int64 // reçus (Receive) : jamais rendus
	born     int64 // création (secondes Unix), en mémoire seulement : borne le report à minuit
	old      bool  // créé la veille : ses clés sont celles du secret de la veille
	repris   bool  // repris au démarrage (resume) : sa création n'est pas comptée ici
	piece    bool  // pièce jointe du salon (BeginPiece) : jamais comptée comme création
	tier     int   // 0 gratuit, 1 Plus, 2 Pro (BeginPaidUpload)
}

// life : vie maximale de l'envoi (secondes).
func (u upload) life() int64 {
	if u.tier > 0 {
		return int64(PaidUploadLife / time.Second)
	}
	return int64(UploadLife / time.Second)
}

// octets : compteurs d'octets du jour de l'envoi et leurs plafonds (gratuits, ou payants selon la
// formule).
func (l *Limiter) octets(u upload) (m64, m48 map[string]int64, max64, max48 int64) {
	switch u.tier {
	case 1:
		return l.paid64, l.paid48, PaidBytesPlus64, PaidBytesPlus48
	case 2:
		return l.paid64, l.paid48, PaidBytesPro64, PaidBytesPro48
	}
	return l.bytes64, l.bytes48, l.bytes64Max, l.bytes48Max
}

func New(now func() time.Time) *Limiter {
	l := &Limiter{now: now, day: -1, minute: -1, hour: -1, bloc: make([]byte, 32),
		bytes64Max: BytesPer64, bytes48Max: BytesPer48, seg64Max: SegmentsPerMin, seg48Max: SegmentsPer48Min,
		messages: map[string]*seau{}}
	if _, err := rand.Read(l.bloc); err != nil {
		panic(err) // crypto/rand ne renvoie pas d'erreur sous Linux
	}
	l.mu.Lock()
	l.rotateLocked(now())
	l.mu.Unlock()
	return l
}

// DistinctCreators : nombre de connexions distinctes (/64 ou IPv4, sous leur clé du jour) qui
// ont créé au moins un partage depuis minuit à Paris. Un seul entier, lu dans les compteurs de
// quotas déjà tenus (aucune donnée de plus n'est gardée) ; les clés elles-mêmes ne sortent
// jamais. Tableau de bord d'administration seulement.
func (l *Limiter) DistinctCreators() int {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return len(l.count64)
}

func (l *Limiter) rotateLocked(now time.Time) {
	t := now.Unix()
	// Horloge ramenée juste avant minuit (NTP) : le jour ouvert continue.
	if d := paris.Jour(now); d != l.day && d != l.day-1 {
		// Envois en cours créés depuis moins d'UploadLife : gardés.
		// Sans cela, un envoi à cheval sur minuit n'était plus compté (4 Gio par connexion
		// et par jour hors quota) et les places d'envoi en cours repartaient de zéro. Un
		// envoi n'est jamais reporté deux fois : au second minuit, il a dépassé sa vie (sauf un
		// envoi payant commencé après 23 h la veille du passage à l'heure d'été : oublié).
		keep := map[string]upload{}
		for id, u := range l.uploads {
			if !u.old && u.born+u.life() > t {
				keep[id] = u
			}
		}
		l.dropPrevLocked()
		if len(keep) > 0 {
			l.prev = l.secret
		}
		l.day = d
		l.minuit = paris.ProchainMinuit(now)
		l.secret = make([]byte, 32)
		if _, err := rand.Read(l.secret); err != nil {
			panic(err) // crypto/rand ne renvoie pas d'erreur sous Linux
		}
		clear(l.voixHier)
		l.voixHier, l.voix = l.voix, make([]byte, 32)
		if _, err := rand.Read(l.voix); err != nil {
			panic(err)
		}
		// Clé du plafond des salons par bloc (CleBloc) : remplacée aussi.
		clear(l.bloc)
		if _, err := rand.Read(l.bloc); err != nil {
			panic(err)
		}
		l.count64 = map[string]int{}
		l.count48 = map[string]int{}
		l.bytes64 = map[string]int64{}
		l.bytes48 = map[string]int64{}
		l.paid64, l.paid48 = map[string]int64{}, map[string]int64{}
		l.req = map[string]int{}
		l.req48 = map[string]int{}
		l.page64, l.page48 = map[string]int{}, map[string]int{}
		l.seg = map[string]int{}
		l.seg48 = map[string]int{}
		l.uploads = map[string]upload{}
		l.pend64 = map[string]int{}
		l.pend48 = map[string]int{}
		l.aband64 = map[string]int64{}
		l.aband48 = map[string]int64{}
		l.join64 = map[string]int{}
		l.join48 = map[string]int{}
		l.inv64, l.inv48 = map[string]int{}, map[string]int{}
		l.frame64 = map[string]int{}
		l.frame48 = map[string]int{}
		l.boite64, l.boite48 = map[string]int{}, map[string]int{}
		l.insc64, l.insc48 = map[string]int{}, map[string]int{}
		l.jetonsJour = map[string]int{}
		l.pointBoite, l.pointBoite48 = map[string]*seau{}, map[string]*seau{}
		l.depot64, l.depot48 = map[string]int64{}, map[string]int64{}
		// Les envois gardés repartent dans les compteurs du jour sous leurs clés de la veille
		// (aucune adresse n'est gardée : BeginUpload recalcule ces clés avec l.prev). Les
		// envois terminés la veille, eux, sont oubliés avec leurs compteurs.
		l.prevUntil = 0
		for id, u := range keep {
			u.old = true
			l.uploads[id] = u
			if !u.piece && u.tier == 0 {
				l.count64[u.k64]++
				l.count48[u.k48]++
			}
			m64, m48, _, _ := l.octets(u)
			m64[u.k64] += u.counted()
			m48[u.k48] += u.counted()
			l.pend64[u.k64]++
			l.pend48[u.k48]++
			l.prevUntil = max(l.prevUntil, u.born+u.life())
		}
	}
	// Envois de la veille jamais terminés (fin non signalée) : oubliés d'office, et le secret
	// de la veille avec eux.
	if l.prev != nil && t >= l.prevUntil {
		l.dropPrevLocked()
	}
	if h := floorDiv(t, hour); h != l.hour {
		l.hour = h
		l.join64 = map[string]int{}
		l.join48 = map[string]int{}
		l.inv64, l.inv48 = map[string]int{}, map[string]int{}
		l.paie64, l.paie48 = map[string]int{}, map[string]int{}
		l.echec64, l.echec48 = map[string]int{}, map[string]int{}
		l.recup64, l.recup48 = map[string]int{}, map[string]int{}
		l.rech64, l.rech48 = map[string]int{}, map[string]int{}
		l.coffreCpt, l.pseudoCpt = map[string]int{}, map[string]int{}
		l.bannirHeure = 0
	}
	if m := floorDiv(t, 60); m != l.minute {
		l.minute = m
		l.req = map[string]int{}
		l.req48 = map[string]int{}
		l.page64, l.page48 = map[string]int{}, map[string]int{}
		l.seg = map[string]int{}
		l.seg48 = map[string]int{}
		l.frame64 = map[string]int{}
		l.frame48 = map[string]int{}
		l.boite64, l.boite48 = map[string]int{}, map[string]int{}
		l.cnx64, l.cnx48 = map[string]int{}, map[string]int{}
		l.wh64, l.wh48 = map[string]int{}, map[string]int{}
		oublierPleins(l.messages, now, MessagesSeconde, MessagesRafale)
		oublierPleins(l.pointBoite, now, PointSeconde, PointRafale)
		oublierPleins(l.pointBoite48, now, 3*PointSeconde, 3*PointRafale)
	}
}

// dropPrevLocked oublie les envois de la veille encore en cours, leurs compteurs et le secret
// de la veille (mis à zéro).
func (l *Limiter) dropPrevLocked() {
	for id, u := range l.uploads {
		if u.old {
			delete(l.uploads, id)
			l.forgetKeyLocked(u.k64)
			l.forgetKeyLocked(u.k48)
		}
	}
	clear(l.prev)
	l.prev, l.prevUntil = nil, 0
}

// forgetKeyLocked efface tous les compteurs du jour de la clé k (clé de la veille sans envoi).
func (l *Limiter) forgetKeyLocked(k string) {
	delete(l.count64, k)
	delete(l.count48, k)
	delete(l.bytes64, k)
	delete(l.bytes48, k)
	delete(l.paid64, k)
	delete(l.paid48, k)
	delete(l.pend64, k)
	delete(l.pend48, k)
	delete(l.aband64, k)
	delete(l.aband48, k)
}

// releaseCarriedLocked : l'envoi de la veille u (déjà retiré de uploads) finit. Une clé de la
// veille que plus aucun envoi en cours ne porte est effacée avec ses compteurs ; le secret
// de la veille est jeté dès le dernier.
func (l *Limiter) releaseCarriedLocked(u upload) {
	var any, has64, has48 bool
	for _, o := range l.uploads {
		if o.old {
			any = true
			has64 = has64 || o.k64 == u.k64
			has48 = has48 || o.k48 == u.k48
		}
	}
	if !has64 {
		l.forgetKeyLocked(u.k64)
	}
	if !has48 {
		l.forgetKeyLocked(u.k48)
	}
	if !any {
		l.dropPrevLocked()
	}
}

func floorDiv(a, b int64) int64 {
	q := a / b
	if a%b != 0 && a < 0 {
		q--
	}
	return q
}

func (l *Limiter) keyLocked(ip netip.Addr) (k64, k48 string) {
	return keys(l.secret, ip)
}

// keys : clés pseudonymisées de la connexion et du bloc sous secret.
func keys(secret []byte, ip netip.Addr) (k64, k48 string) {
	p64, p48 := Prefixes(ip)
	k64 = mac(secret, "64|"+p64)
	if p64 == p48 {
		return k64, k64
	}
	return k64, mac(secret, "48|"+p48)
}

// atteint : la connexion ou son bloc est à son plafond. Une adresse IPv4 (k64 == k48) est souvent
// partagée par toute une famille, une école ou un opérateur mobile : seul le plafond du bloc vaut
// pour elle (décision du propriétaire, 22 décembre 2026).
func atteint(c64, c48 map[string]int, k64, k48 string, max64, max48 int) bool {
	return c48[k48] >= max48 || k64 != k48 && c64[k64] >= max64
}

func mac(secret []byte, s string) string {
	h := hmac.New(sha256.New, secret)
	h.Write([]byte(s))
	return hex.EncodeToString(h.Sum(nil))
}

// Key rend les clés pseudonymisées de la connexion (/64) et du bloc (/48) pour le jour courant.
func (l *Limiter) Key(ip netip.Addr) (k64, k48 string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return l.keyLocked(ip)
}

// Erreurs de BeginUpload.
var (
	// ErrQuota : quota journalier (octets, octets abandonnés) atteint, ou trop
	// d'envois en cours ; réponse 429 avec le délai rendu.
	ErrQuota = errors.New("limits : quota atteint")
	// ErrQuotaJour : cas d'ErrQuota (errors.Is) où c'est le volume du jour de la connexion
	// (octets utiles ou abandonnés, partages et pièces de salon confondus) qui manque, et non
	// une place d'envoi en cours : le délai rendu est l'attente jusqu'à minuit (heure de Paris).
	// Le salon le dit autrement que « Doucement » (décision du propriétaire du 6 décembre,
	// campagne d'essais, SM-5 : 429 quota).
	ErrQuotaJour = fmt.Errorf("%w (volume du jour)", ErrQuota)
	// ErrDuplicate : un envoi en cours porte déjà cet id (sonde) : compté comme une
	// création, réponse identique à une création invalide (400).
	ErrDuplicate = errors.New("limits : envoi déjà en cours sous cet id")
)

// BeginUpload réserve un envoi (spec §29.5) : refusé si la connexion ou son /48 a déjà
// atteint ses octets du jour (partages finalisés et envois en cours
// confondus), ses envois en cours (PendingPer64, PendingPer48) ou ses octets abandonnés
// du jour. Accepté : la création et ses octets sont réservés ; FinishUpload les garde
// (débit à la finalisation), CancelUpload et AbandonUpload les rendent. retryAfter : délai
// jusqu'à minuit à Paris (quotas du jour) ou 60 s (envois en cours). Les envois de la veille
// encore en cours de la même adresse comptent aussi (clés de la veille, o64 et o48).
func (l *Limiter) BeginUpload(ip netip.Addr, id string, bytes int64) (retryAfter time.Duration, err error) {
	return l.begin(ip, id, bytes, false, 0)
}

// BeginPaidUpload : BeginUpload d'un partage payant (tier 1 Plus, 2 Pro ; jeton déjà vérifié) :
// octets comptés aux quotas payants du jour, pas aux créations gratuites ; envois en cours et
// octets abandonnés comme un partage gratuit ; vie de PaidUploadLife.
func (l *Limiter) BeginPaidUpload(ip netip.Addr, id string, bytes int64, tier int) (retryAfter time.Duration, err error) {
	if tier != 1 && tier != 2 {
		return 0, ErrQuota
	}
	return l.begin(ip, id, bytes, false, tier)
}

// BeginPiece : BeginUpload pour une pièce jointe du salon : ce n'est pas une création de
// partage, le quota des créations n'est ni consulté ni débité ; octets utiles du jour,
// envois en cours et octets abandonnés comptent comme pour un partage. Le nombre de pièces
// n'a pas d'autre borne (plafond par heure et par siège retiré le 7 décembre) : budget de
// fichiers du salon et du compte, envois en cours, octets du jour.
func (l *Limiter) BeginPiece(ip netip.Addr, id string, bytes int64) (retryAfter time.Duration, err error) {
	return l.begin(ip, id, bytes, true, 0)
}

func (l *Limiter) begin(ip netip.Addr, id string, bytes int64, piece bool, tier int) (retryAfter time.Duration, err error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	l.rotateLocked(now)
	k64, k48 := l.keyLocked(ip)
	// Clés de la veille de cette adresse : absentes des compteurs (zéro) sans envoi reporté.
	var o64, o48 string
	if l.prev != nil {
		o64, o48 = keys(l.prev, ip)
	}
	untilMidnight := l.minuit.Sub(now)
	// Création gratuite (un partage payant a son jeton) : comptée (Newcomer, DistinctCreators),
	// jamais bornée en nombre depuis D42-104 : seuls ses octets le sont.
	creee := !piece && tier == 0
	m64, m48, max64, max48 := l.octets(upload{tier: tier})
	// cout : octets comptés, au moins PartageMin pour un partage gratuit (D42-104).
	cout := upload{bytes: bytes, piece: piece, tier: tier}.counted()
	switch {
	case bytes < 0 ||
		cout > max64-m64[k64]-m64[o64] || cout > max48-m48[k48]-m48[o48] ||
		l.aband64[k64]+l.aband64[o64] >= AbandonedPer64 || l.aband48[k48]+l.aband48[o48] >= AbandonedPer48:
		return untilMidnight, ErrQuotaJour
	}
	// Id d'un envoi déjà en cours : une sonde (les id dérivent d'une K_lien aléatoire de
	// 256 bits, une vraie collision est impossible). Elle coûte ses octets au quota,
	// comme une création réussie, et ne touche pas l'envoi existant.
	if _, dup := l.uploads[id]; dup {
		if creee {
			l.count64[k64]++
			l.count48[k48]++
		}
		m64[k64] += cout
		m48[k48] += cout
		return 0, ErrDuplicate
	}
	if k64 != k48 && l.pend64[k64]+l.pend64[o64] >= PendingPer64 || l.pend48[k48]+l.pend48[o48] >= PendingPer48 {
		return min(pendingRetry, untilMidnight), ErrQuota
	}
	if creee {
		l.count64[k64]++
		l.count48[k48]++
	}
	m64[k64] += cout
	m48[k48] += cout
	l.pend64[k64]++
	l.pend48[k48]++
	l.uploads[id] = upload{k64: k64, k48: k48, bytes: bytes, born: now.Unix(), piece: piece, tier: tier}
	return 0, nil
}

// endLocked retire l'envoi id des envois en cours ; refund rend sa réservation ; abandoned
// compte ses octets comme abandonnés. finisher (FinishUpload d'un envoi de la veille) :
// adresse qui le finalise, dont la clé du jour reçoit sa création et ses octets.
func (l *Limiter) endLocked(id string, refund, abandoned bool, finisher *netip.Addr) {
	l.rotateLocked(l.now())
	u, ok := l.uploads[id]
	if !ok {
		return
	}
	delete(l.uploads, id)
	decr(l.pend64, u.k64)
	decr(l.pend48, u.k48)
	m64, m48, _, _ := l.octets(u)
	creee := !u.piece && !u.repris && u.tier == 0
	if refund {
		// La création et la réservation non remplie sont rendues ; les octets reçus, jamais.
		if creee {
			decr(l.count64, u.k64)
			decr(l.count48, u.k48)
		}
		m64[u.k64] -= u.counted() - u.paid()
		m48[u.k48] -= u.counted() - u.paid()
	}
	if u.old && finisher != nil {
		// Envoi de la veille finalisé aujourd'hui : sa création et ses octets passent de la
		// clé de la veille, bientôt oubliée, à la clé du jour de l'adresse qui le finalise.
		// Sans cela, il sortait de tout quota à minuit (plus que BytesPer64 dans la
		// journée). Aucune adresse gardée :
		// la clé du jour est recalculée ici, comme à chaque requête.
		if creee {
			decr(l.count64, u.k64)
			decr(l.count48, u.k48)
		}
		m64[u.k64] -= u.counted()
		m48[u.k48] -= u.counted()
		k64, k48 := l.keyLocked(*finisher)
		if creee {
			l.count64[k64]++
			l.count48[k48]++
		}
		m64[k64] += u.counted()
		m48[k48] += u.counted()
	}
	if abandoned {
		l.aband64[u.k64] += u.counted()
		l.aband48[u.k48] += u.counted()
	}
	if u.old {
		l.releaseCarriedLocked(u)
	}
}

// ManifestChunk : données utiles du morceau du manifeste (64 Kio). Les quotas comptent les
// données utiles d'un palier sans ce morceau (share.ContentBytes) ; un envoi classique le
// transmet pourtant avec le dernier segment. Il n'est pas compté dans les octets reçus
// (sinon un partage plein coûtait plus que sa réservation, et le 3ᵉ partage
// plein de la journée était refusé).
const ManifestChunk = 65536

// paid : octets reçus comptés au quota (le morceau du manifeste en moins).
func (u upload) paid() int64 { return max(0, u.recv-ManifestChunk) }

// counted : octets comptés au quota pour un envoi : sa réservation (création, grow), ou
// ses octets reçus s'ils la dépassent (segments effacés et renvoyés compris), et au moins
// PartageMin pour un partage gratuit (D42-104).
func (u upload) counted() int64 { return max(u.bytes, u.paid(), u.plancher()) }

// plancher : PartageMin pour un partage gratuit, 0 pour un partage payant ou une pièce jointe.
func (u upload) plancher() int64 {
	if !u.piece && u.tier == 0 {
		return PartageMin
	}
	return 0
}

// debitLocked ajoute d au compte de u (d ≤ 0 : rend) ; refuse un débit au-delà du jour.
func (l *Limiter) debitLocked(id string, u upload, next upload, now time.Time) (time.Duration, error) {
	d := next.counted() - u.counted()
	m64, m48, max64, max48 := l.octets(u)
	if d > 0 && (d > max64-m64[u.k64] || d > max48-m48[u.k48]) {
		return l.minuit.Sub(now), ErrQuotaJour
	}
	m64[u.k64] += d
	m48[u.k48] += d
	l.uploads[id] = next
	return 0, nil
}

// Receive compte n octets reçus (données utiles, share.PayloadBytes) pour l'envoi id (spec
// §41.14) ; le morceau du manifeste n'est pas compté (ManifestChunk). Au-delà de sa réservation,
// débités au quota du jour (refus ErrQuota, délai jusqu'à minuit à Paris). Un segment effacé
// reste compté. Un envoi de la veille reste compté sous sa clé de la veille. Un id inconnu
// (envoi fini, abandonné, plus vieux qu'UploadLife) est refusé (ErrQuota, délai jusqu'à
// minuit) : jamais gratuit (un jeton finalisé lisait des Gio hors quota). Un redémarrage change
// la clé des jetons : aucun envoi d'avant n'arrive ici.
func (l *Limiter) Receive(id string, n int64) (time.Duration, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	l.rotateLocked(now)
	u, ok := l.uploads[id]
	if !ok {
		return l.minuit.Sub(now), ErrQuotaJour
	}
	if n < 0 {
		return 0, ErrQuota
	}
	next := u
	next.recv += n
	return l.debitLocked(id, u, next, now)
}

// DayLeft : octets utiles que la connexion de ip peut encore réserver aujourd'hui (jour de Paris) au
// barème tier (0 gratuit, 1 Plus, 2 Pro), au plus serré de sa clé /64 (ou IPv4) et de son
// bloc /48, veille comprise. Rendu à l'envoyeur seul, à la création de son brouillon : le
// composeur prévient avant l'envoi au lieu de s'arrêter en route (essais du 28 novembre).
func (l *Limiter) DayLeft(ip netip.Addr, tier int) int64 {
	left, _ := l.DayLeftMax(ip, tier)
	return left
}

// DayLeftMax : DayLeft, et le plafond du jour de cette connexion (le plus bas de celui de la
// connexion et de celui de son réseau /48, réduits par SetStorage sur un petit serveur ; campagne
// d'essais, ENVOI-1) : le site affiche « reste sur plafond » sans supposer 4 Go.
func (l *Limiter) DayLeftMax(ip netip.Addr, tier int) (left, dayMax int64) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	k64, k48 := l.keyLocked(ip)
	var o64, o48 string
	if l.prev != nil {
		o64, o48 = keys(l.prev, ip)
	}
	m64, m48, max64, max48 := l.octets(upload{tier: tier})
	return max(0, min(max64-m64[k64]-m64[o64], max48-m48[k48]-m48[o48])), min(max64, max48)
}

// Reserve porte la réservation de l'envoi id à bytes (grow d'un brouillon, spec §41.14) :
// le supplément est débité d'avance (refus ErrQuota) ; plus bas, la différence est rendue
// (annulation d'un grow échoué). Un id inconnu (redémarrage) est ignoré : la place reste bornée par les segments reçus (share.Grow).
func (l *Limiter) Reserve(id string, bytes int64) (time.Duration, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	l.rotateLocked(now)
	u, ok := l.uploads[id]
	if !ok {
		return 0, nil
	}
	if bytes < 0 {
		return 0, ErrQuota
	}
	next := u
	next.bytes = bytes
	return l.debitLocked(id, u, next, now)
}

// ResumeUpload : l'envoi id, repris après un redémarrage (D42-31, les limites en mémoire
// repartent à neuf), rejoint les envois en cours sous la clé du jour de ip, avec sa réservation
// (bytes, données utiles du palier ; au moins PartageMin pour un partage gratuit) comptée aux
// octets du jour, sans refus : ce n'est ni une création ni une nouvelle réservation. Déjà connu
// (aucun redémarrage) : rien.
func (l *Limiter) ResumeUpload(ip netip.Addr, id string, bytes int64, tier int) {
	l.resume(ip, id, bytes, tier, false)
}

// ResumePiece : ResumeUpload d'une pièce jointe du salon (gratuite, sans plancher PartageMin).
func (l *Limiter) ResumePiece(ip netip.Addr, id string, bytes int64) {
	l.resume(ip, id, bytes, 0, true)
}

func (l *Limiter) resume(ip netip.Addr, id string, bytes int64, tier int, piece bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	l.rotateLocked(now)
	if _, ok := l.uploads[id]; ok || bytes < 0 {
		return
	}
	if tier != 1 && tier != 2 {
		tier = 0
	}
	k64, k48 := l.keyLocked(ip)
	u := upload{k64: k64, k48: k48, bytes: bytes, born: now.Unix(), repris: true, piece: piece, tier: tier}
	m64, m48, _, _ := l.octets(u)
	m64[k64] += u.counted()
	m48[k48] += u.counted()
	l.pend64[k64]++
	l.pend48[k48]++
	l.uploads[id] = u
}

// FinishUpload : l'envoi id est finalisé par ip ; sa création et ses octets restent comptés.
// Un envoi de la veille passe dans les quotas du jour, sous la clé du jour de ip.
func (l *Limiter) FinishUpload(id string, ip netip.Addr) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.endLocked(id, false, false, &ip)
}

// CancelUpload : la création a échoué (place pleine, conflit…) ; rien n'est compté.
func (l *Limiter) CancelUpload(id string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.endLocked(id, true, false, nil)
}

// AbandonUpload : l'envoi id a été effacé sans finalize (abandon, échéance) ; sa création et
// sa réservation sont rendues, ses octets reçus restent comptés (spec §41.14), et tous
// comptent comme abandonnés. Un id inconnu (serveur redémarré) est ignoré. Limite : un envoi
// de la veille abandonné aujourd'hui n'a pas d'adresse (balayage) ; ses octets restent sous
// la clé de la veille, oubliée avec lui.
func (l *Limiter) AbandonUpload(id string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.endLocked(id, true, true, nil)
}

// AllowRequest : RequestsPerMin requêtes par minute (fenêtre fixe) et par connexion,
// RequestsPer48Min par bloc /48. Une requête refusée n'est comptée nulle part.
func (l *Limiter) AllowRequest(ip netip.Addr) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return l.allowPairLocked(ip, l.req, l.req48, RequestsPerMin, RequestsPer48Min)
}

// AllowPage : une page ou un fichier du site (hors /api), PagesPerMin par minute et par
// connexion, PagesPer48Min par /48. Un refus n'est compté nulle part.
func (l *Limiter) AllowPage(ip netip.Addr) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return l.allowPairLocked(ip, l.page64, l.page48, PagesPerMin, PagesPer48Min)
}

// AllowWebhook : webhook de paiement (POST /api/payment/webhook/*), WebhooksPerMin par minute
// et par connexion, WebhooksPer48Min par /48, à la place de AllowRequest : une rafale d'un
// prestataire (qui envoie depuis peu d'adresses) ne reçoit plus de 429 de la limite des
// requêtes. Le corps reste borné (corpsWebhook) et la signature vérifiée. Un refus n'est
// compté nulle part.
func (l *Limiter) AllowWebhook(ip netip.Addr) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return l.allowPairLocked(ip, l.wh64, l.wh48, WebhooksPerMin, WebhooksPer48Min)
}

// AllowSegment : SegmentsPerMin requêtes de segments par minute (fenêtre fixe, réglable) et
// par connexion, et 10 fois plus par bloc /48, pour les seules requêtes de segments dont le jeton est valide
// (vérifié avant l'appel). Une requête refusée n'est comptée nulle part.
func (l *Limiter) AllowSegment(ip netip.Addr) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return l.allowPairLocked(ip, l.seg, l.seg48, l.seg64Max, l.seg48Max)
}

// allowPairLocked : un de plus pour la connexion et pour son bloc, si aucun des deux n'a
// atteint son plafond ; un refus n'est compté nulle part. Appelé après rotateLocked : les
// maps reçues sont celles de la fenêtre en cours (rotateLocked les remplace).
func (l *Limiter) allowPairLocked(ip netip.Addr, c64, c48 map[string]int, max64, max48 int) bool {
	k64, k48 := l.keyLocked(ip)
	if atteint(c64, c48, k64, k48, max64, max48) {
		return false
	}
	c64[k64]++
	c48[k48]++
	return true
}

// CleBloc : clé du bloc /48 de ip (l'adresse elle-même en IPv4), pour le plafond des salons
// vivants par bloc (spec §39.3.6). HMAC-SHA-256 sous une clé tirée au hasard, gardée en
// mémoire seulement, jamais écrite, et remplacée à minuit à Paris (sinon, une lecture de la
// mémoire relierait chaque salon vivant à l'adresse IPv4 de son créateur en essayant toutes
// les adresses). Contrepartie : un salon créé la veille compte sous l'ancienne clé, le plafond
// par bloc repart donc à zéro à minuit (chaque création reste soumise à la preuve anti-robot).
func (l *Limiter) CleBloc(ip netip.Addr) [32]byte {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	_, p48 := Prefixes(ip)
	h := hmac.New(sha256.New, l.bloc)
	h.Write([]byte("salons-vivants|48|" + p48))
	return [32]byte(h.Sum(nil))
}

// Connexion : clé pseudonymisée (HMAC du jour) de la connexion /64 ou IPv4 de ip, jamais
// l'adresse, suivie de celle de la veille (« aujourd'hui|hier ») : un blocage de 24 h et « une
// voix par connexion » survivent à minuit (salon/essais.go, share/essais.go, share/report.go).
func (l *Limiter) Connexion(ip netip.Addr) string {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	k64, _ := keys(l.voix, ip)
	if l.voixHier == nil {
		return k64
	}
	o64, _ := keys(l.voixHier, ip)
	return k64 + "|" + o64
}

// AllowJoin : entrée dans un salon (rejoindre), JoinsPer64 par heure (fenêtre fixe UTC) par
// connexion et JoinsPer48 par /48 (spec §39.3.6), mot de passe juste ou faux.
func (l *Limiter) AllowJoin(ip netip.Addr) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return l.allowPairLocked(ip, l.join64, l.join48, JoinsPer64, JoinsPer48)
}

// AllowPseudoInvite : vérification du pseudo d'un invité du salon, PseudoInvitePer64 par heure
// (fenêtre fixe UTC) par connexion et PseudoInvitePer48 par /48, comptée à l'appel. Refus :
// JoinRetry donne le délai jusqu'à l'heure suivante.
func (l *Limiter) AllowPseudoInvite(ip netip.Addr) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return l.allowPairLocked(ip, l.inv64, l.inv48, PseudoInvitePer64, PseudoInvitePer48)
}

// AllowCommande : création d'une commande de paiement, CommandesPer64 par heure (fenêtre
// fixe UTC) par connexion et CommandesPer48 par /48 (conception du paiement §8). Refus :
// JoinRetry donne le délai jusqu'à l'heure suivante.
func (l *Limiter) AllowCommande(ip netip.Addr) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return l.allowPairLocked(ip, l.paie64, l.paie48, CommandesPer64, CommandesPer48)
}

// MinuteRetry : délai jusqu'à la minute suivante (limites à fenêtre d'une minute).
func (l *Limiter) MinuteRetry() time.Duration {
	t := l.now().Unix()
	return time.Duration(60-(t-floorDiv(t, 60)*60)) * time.Second
}

// FrameGuard rend l'autorisation des trames montantes d'une connexion de salon : FramesPer64 par
// minute (fenêtre fixe) par connexion et FramesPer48 par /48 (spec §39.3.6). L'adresse n'est lue qu'ici, à l'ouverture : les compteurs ne tiennent qu'à deux
// empreintes, HMAC-SHA-256 de sa connexion et de son bloc sous le secret du jour (jamais
// écrit, remplacé à minuit). L'adresse elle-même reste en mémoire dans la requête d'ouverture
// tant que le WebSocket vit (salon et boîtes, AllowDepotOctets) ; jamais sur le disque. Une connexion qui passe minuit garde ses empreintes de la
// veille : ses trames restent comptées à part, sous la même minute.
func (l *Limiter) FrameGuard(ip netip.Addr) func() bool {
	g := l.gardeMinute(ip, func() (m64, m48 map[string]int) { return l.frame64, l.frame48 }, FramesPer64, FramesPer48)
	return func() bool { return g(1) }
}

// GardeBoites rend l'autorisation des demandes d'un WebSocket de boîtes ouvert depuis ip : n de
// plus (un message lu, ou les boîtes d'un lot d'abonnements) s'ils tiennent sous BoitesPer64 et
// BoitesPer48 pour la minute. Mêmes empreintes et même fenêtre que FrameGuard, compteurs à part.
func (l *Limiter) GardeBoites(ip netip.Addr) func(n int) bool {
	return l.gardeMinute(ip, func() (m64, m48 map[string]int) { return l.boite64, l.boite48 }, BoitesPer64, BoitesPer48)
}

// gardeMinute : compteur de la minute sous les empreintes de ip, calculées une fois ; cartes rend
// les compteurs en cours (remplacés à chaque minute), sous le verrou. Un refus ne compte rien ;
// une IPv4 n'a que le plafond du bloc (atteint).
func (l *Limiter) gardeMinute(ip netip.Addr, cartes func() (m64, m48 map[string]int), max64, max48 int) func(n int) bool {
	l.mu.Lock()
	l.rotateLocked(l.now())
	k64, k48 := keys(l.secret, ip)
	l.mu.Unlock()
	return func(n int) bool {
		l.mu.Lock()
		defer l.mu.Unlock()
		l.rotateLocked(l.now())
		m64, m48 := cartes()
		if m48[k48]+n > max48 || k64 != k48 && m64[k64]+n > max64 {
			return false
		}
		m64[k64] += n
		m48[k48] += n
		return true
	}
}

// JoinRetry : délai jusqu'à l'heure UTC suivante (refus d'AllowJoin).
func (l *Limiter) JoinRetry() time.Duration {
	t := l.now().Unix()
	return time.Duration(hour-(t-floorDiv(t, hour)*hour)) * time.Second
}

func decr(m map[string]int, k string) {
	if m[k]--; m[k] <= 0 {
		delete(m, k)
	}
}
