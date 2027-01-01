// Package limits applique les limites de débit (spec §4, §9.3).
//
// Tout est en mémoire. Les compteurs sont indexés par HMAC-SHA-256(secret du jour, préfixe IP) :
// données pseudonymisées, jamais écrites sur disque. À minuit à Paris (Europe/Paris, heure
// d'été comprise ; jour civil de Paris, paquet paris, point 14 du 4 décembre), un nouveau secret
// aléatoire est tiré et tous les compteurs sont effacés. Seules les places des connexions ouvertes gardent leur clé
// (KeyConnexion).
package limits

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"net/netip"
	"sync"
	"time"

	"github.com/skoow/shhdrop/server/internal/paris"
)

const (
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
	// SegmentsPerMin : requêtes de segments à jeton valide par minute et par connexion,
	// compteur à part ; valeur par défaut, réglable (SetSegmentsPerMin, SHH_SEGMENTS_PER_MIN).
	// 1 500 segments de 4 Mio par minute ≈ 840 Mbit/s par expéditeur (600 plafonnait un envoi
	// sur la fibre à ≈ 335 Mbit/s).
	SegmentsPerMin = 1500
	// SegmentsPer48Min : même compteur par bloc /48 (10 × la connexion), pour qu'un /48
	// découpé en /64 ne multiplie pas le débit par 65 536.
	SegmentsPer48Min = 10 * SegmentsPerMin
	// SegmentsPer64Jour, SegmentsPer48Jour : segments envoyés ou lus par jour de Paris, par connexion et par /48 ou
	// IPv4 (≈ 100 et 800 Go, sur ≈ 6 To que passe la ligne) : un envoi lu par 200 comptes de la même personne
	// la remplirait sinon toute la journée.
	SegmentsPer64Jour = 25000
	SegmentsPer48Jour = 200000
	// PseudoAdressePer64, PseudoAdressePer48 : vérifications de pseudo pendant une inscription par
	// heure (fenêtre fixe UTC), par connexion et par /48 : borne l'énumération des pseudos des
	// comptes (300 par étape seulement, sinon : une nouvelle étape en donnait 300 de plus).
	PseudoAdressePer64 = 300
	PseudoAdressePer48 = 1000
	hour               = 3600
)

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
	minuit time.Time
	secret []byte
	// connexions : secret des places de WebSocket, tiré au démarrage (KeyConnexion).
	connexions []byte
	minute     int64 // minute courante (minutes depuis 1970)
	req        map[string]int
	req48      map[string]int
	// Pages et fichiers du site de la minute (AllowPage).
	page64, page48 map[string]int
	seg            map[string]int
	seg48          map[string]int
	// Segments du jour (SegmentsPer64Jour, SegmentsPer48Jour).
	segJour64, segJour48 map[string]int
	hour                 int64 // heure courante (heures depuis 1970)
	// Vérifications de pseudo de l'heure, par adresse (AllowPseudoAdresse).
	pseudo64, pseudo48 map[string]int
	// Demandes des WebSocket de boîtes de la minute (GardeBoites).
	boite64, boite48 map[string]int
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
	bannirHeure    int // global, aucune clé
	// pointBoite, pointBoite48 : seaux du point de reprise (compte.go), vidés à minuit à Paris ;
	// messages : seaux des dépôts par boîte (AllowMessage). Pleins oubliés à chaque minute.
	pointBoite, pointBoite48 map[string]*seau
	messages                 map[string]*seau
	// depot64, depot48 : octets déposés dans les boîtes du jour (AllowDepotOctets).
	depot64, depot48 map[string]int64
	// place64, place48 : octets de fichiers réservés du jour (AllowPlaceFichiers).
	place64, place48 map[string]int64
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

func New(now func() time.Time) *Limiter {
	l := &Limiter{now: now, day: -1, minute: -1, hour: -1, seg64Max: SegmentsPerMin, seg48Max: SegmentsPer48Min,
		messages: map[string]*seau{}, connexions: make([]byte, 32)}
	if _, err := rand.Read(l.connexions); err != nil {
		panic(err) // crypto/rand ne renvoie pas d'erreur sous Linux
	}
	l.mu.Lock()
	l.rotateLocked(now())
	l.mu.Unlock()
	return l
}

func (l *Limiter) rotateLocked(now time.Time) {
	t := now.Unix()
	// Horloge ramenée juste avant minuit (NTP) : le jour ouvert continue.
	if d := paris.Jour(now); d != l.day && d != l.day-1 {
		l.day = d
		l.minuit = paris.ProchainMinuit(now)
		l.secret = make([]byte, 32)
		if _, err := rand.Read(l.secret); err != nil {
			panic(err) // crypto/rand ne renvoie pas d'erreur sous Linux
		}
		l.req = map[string]int{}
		l.req48 = map[string]int{}
		l.page64, l.page48 = map[string]int{}, map[string]int{}
		l.seg = map[string]int{}
		l.seg48 = map[string]int{}
		l.boite64, l.boite48 = map[string]int{}, map[string]int{}
		l.insc64, l.insc48 = map[string]int{}, map[string]int{}
		l.jetonsJour = map[string]int{}
		l.pointBoite, l.pointBoite48 = map[string]*seau{}, map[string]*seau{}
		l.depot64, l.depot48 = map[string]int64{}, map[string]int64{}
		l.place64, l.place48 = map[string]int64{}, map[string]int64{}
		l.segJour64, l.segJour48 = map[string]int{}, map[string]int{}
	}
	if h := floorDiv(t, hour); h != l.hour {
		l.hour = h
		l.pseudo64, l.pseudo48 = map[string]int{}, map[string]int{}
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
		l.boite64, l.boite48 = map[string]int{}, map[string]int{}
		l.cnx64, l.cnx48 = map[string]int{}, map[string]int{}
		oublierPleins(l.messages, now, MessagesSeconde, MessagesRafale)
		oublierPleins(l.pointBoite, now, PointSeconde, PointRafale)
		oublierPleins(l.pointBoite48, now, 3*PointSeconde, 3*PointRafale)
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

// KeyConnexion : clés d'une connexion qui peut rester ouverte des jours. Sous le secret du jour, son adresse
// repartirait de zéro chaque nuit en gardant ses places. Rien de plus n'est retenu : l'adresse est déjà en mémoire tant
// que la connexion vit, et Slots oublie la clé avec la dernière.
func (l *Limiter) KeyConnexion(ip netip.Addr) (k64, k48 string) { return keys(l.connexions, ip) }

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

// AllowSegment : SegmentsPerMin requêtes de segments par minute (fenêtre fixe, réglable) et
// par connexion, et 10 fois plus par bloc /48, pour les seules requêtes de segments dont le jeton est valide
// (vérifié avant l'appel), et sous les plafonds du jour.
func (l *Limiter) AllowSegment(ip netip.Addr) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return l.allowPairLocked(ip, l.seg, l.seg48, l.seg64Max, l.seg48Max) &&
		l.allowPairLocked(ip, l.segJour64, l.segJour48, SegmentsPer64Jour, SegmentsPer48Jour)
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

// AllowPseudoAdresse : vérification d'un pseudo pendant une inscription, PseudoAdressePer64 par heure
// par connexion et PseudoAdressePer48 par /48, comptée à l'appel ; refus : HeureRetry.
func (l *Limiter) AllowPseudoAdresse(ip netip.Addr) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return l.allowPairLocked(ip, l.pseudo64, l.pseudo48, PseudoAdressePer64, PseudoAdressePer48)
}

// MinuteRetry : délai jusqu'à la minute suivante (limites à fenêtre d'une minute).
func (l *Limiter) MinuteRetry() time.Duration {
	t := l.now().Unix()
	return time.Duration(60-(t-floorDiv(t, 60)*60)) * time.Second
}

// GardeBoites rend l'autorisation des demandes d'un WebSocket de boîtes ouvert depuis ip : n de
// plus (un message lu, ou les boîtes d'un lot d'abonnements) s'ils tiennent sous BoitesPer64 et
// BoitesPer48 pour la minute (fenêtre fixe). Les compteurs ne tiennent qu'à deux empreintes, HMAC-SHA-256 de
// la connexion et du bloc sous le secret du jour, calculées à l'ouverture ; un WebSocket qui passe
// minuit garde celles de la veille, comptées à part. L'adresse reste en mémoire dans la requête
// d'ouverture tant qu'il vit (AllowDepotOctets) ; jamais sur le disque.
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

// HeureRetry : délai jusqu'à l'heure UTC suivante.
func (l *Limiter) HeureRetry() time.Duration {
	t := l.now().Unix()
	return time.Duration(hour-(t-floorDiv(t, hour)*hour)) * time.Second
}
