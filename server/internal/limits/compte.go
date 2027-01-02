package limits

import (
	"net/netip"
	"strconv"
	"sync"
	"time"
)

// Limites du compte (conception du compte §8.8, §21.5, §21.11 ; conception du compte par passkey §7.2). Mémoire
// seulement, clés HMAC-SHA-256 sous le secret du jour (une adresse IP ou un h n'y est jamais en clair, et la même
// valeur change de clé chaque jour), compteurs du jour vidés à minuit à Paris, de l'heure à l'heure UTC, de la minute à
// la minute (fenêtres fixes). Un refus n'est compté nulle part.
const (
	// Comptes créés (inscription/fin) par jour.
	InscriptionsPer64 = 10
	InscriptionsPer48 = 100
	// ConnexionsDebutParMinute : connexion/debut (défi sans preuve) par minute et par connexion ;
	// ConnexionsDebutPer48Minute : par bloc /48 (sans lui, un /48 découpé en /64 multiplierait la
	// limite par 65 536).
	ConnexionsDebutParMinute   = 60
	ConnexionsDebutPer48Minute = 600
	// Échecs de connexion par passkey par heure, par connexion et par /48 (puis 429).
	EchecsConnexionPer64 = 20
	EchecsConnexionPer48 = 200
	// Essais de la clé de récupération par heure, par connexion et par /48 (128 bits : la limite
	// protège la machine, pas la clé).
	RecupPer64 = 10
	RecupPer48 = 100
	// AjoutsPasskeyParJour : passkeys ajoutées par jour de Paris et par compte ; une cérémonie annulée
	// ne compte pas.
	AjoutsPasskeyParJour = 5
	// AttestationsParJour : attestations de l'app commencées par compte et par jour (D42-155).
	AttestationsParJour = 10
	// CodesParJour : codes pour connecter un téléphone donnés par compte et par jour ; avec 5 essais par
	// code, 100 essais par jour sur 10^8.
	CodesParJour = 20
	// DemandesParJour : gestes graves demandés depuis le site par jour et par preuve d'un compte (D42-225).
	DemandesParJour = 3
	// EcrituresCoffreParHeure : écritures des deux coffres ensemble, par heure et par compte.
	EcrituresCoffreParHeure = 600
	// PassesParHeure : lots de laissez-passer des boîtes par heure et par compte ; l'app en demande 2.
	PassesParHeure = 24
	// PermisParHeure : lots de permis d'identité par heure et par compte ; l'app en demande un par exercice manqué (17
	// au plus).
	PermisParHeure = 40
	// PseudoVerifierParHeure : vérifications de pseudo par heure, par étape ou par compte.
	PseudoVerifierParHeure = 300
	// JetonsRechercheParJour, JetonsDemandeParJour : jetons anonymes de l'annuaire émis par compte et par jour de Paris :
	// une fenêtre de recherche par jeton de recherche ; une demande de contact en dépense 3 de demande (KeyPackage,
	// boîte, dépôt), donc 50 demandes par jour, QR compris.
	JetonsRechercheParJour = 100
	JetonsDemandeParJour   = 150
	// JetonsIdentiteParJour : une identité ajoutée par compte et par jour (D42-140).
	JetonsIdentiteParJour = 1
	// JetonsSignalementParJour : signalements par compte et par jour (D42-208).
	JetonsSignalementParJour = 3
	// MomentsParJour : Moments publics par identité, par sorte et par jour (D42-273).
	MomentsParJour = 10
	// RecherchesPer64, RecherchesPer48 : fenêtres de recherche ouvertes, clés par boîte et boîtes
	// de demandes (dépôt, relevé, effacement ; routes sans session) par heure, par connexion et
	// par /48, en plus des jetons : bornent le coût des vérifications de jetons et des lectures
	// de l'annuaire. Une recherche complète compte une fois (sa fenêtre) ; 1 000 par heure pour
	// les 500 connexions qu'une adresse peut porter (bureaux, écoles).
	RecherchesPer64 = 1000
	RecherchesPer48 = 10000
	// BannissementsParHeure : garde-fou global contre un jeton d'administration volé (§21.11).
	BannissementsParHeure = 20
)

// cleLocked : clé pseudonymisée du jour d'un identifiant de compte (h ou étape), séparée par
// sorte et par longueur.
func (l *Limiter) cleLocked(sorte string, id []byte) string {
	return mac(l.secret, sorte+"|"+strconv.Itoa(len(id))+"|"+string(id))
}

// allowUnLocked : un de plus sous k si m[k] < max.
func allowUnLocked(m map[string]int, k string, max int) bool {
	if m[k] >= max {
		return false
	}
	m[k]++
	return true
}

// PeutCreerCompte : la connexion ip (et son /48) a encore droit à un compte aujourd'hui. Ne compte rien : NoterCompte
// compte un compte créé.
func (l *Limiter) PeutCreerCompte(ip netip.Addr) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	k64, k48 := l.keyLocked(ip)
	return !atteint(l.insc64, l.insc48, k64, k48, InscriptionsPer64, InscriptionsPer48)
}

// BlocACreeCompte : le bloc de ip (/48 ou IPv4) a déjà créé un compte aujourd'hui (réserve du
// plafond du jour du serveur, compte.plafondJourLocked). Ne compte rien.
func (l *Limiter) BlocACreeCompte(ip netip.Addr) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	_, k48 := l.keyLocked(ip)
	return l.insc48[k48] > 0
}

// NoterCompte : un compte créé depuis ip ; rendre() le retire (création ratée ensuite), une seule fois.
func (l *Limiter) NoterCompte(ip netip.Addr) (rendre func()) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	k64, k48 := l.keyLocked(ip)
	m64, m48 := l.insc64, l.insc48
	m64[k64]++
	m48[k48]++
	return func() {
		l.mu.Lock()
		defer l.mu.Unlock()
		m64[k64]--
		m48[k48]--
	}
}

// AllowConnexionDebut : connexion/debut, comptée à l'appel.
func (l *Limiter) AllowConnexionDebut(ip netip.Addr) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return l.allowPairLocked(ip, l.cnx64, l.cnx48, ConnexionsDebutParMinute, ConnexionsDebutPer48Minute)
}

// ReserverEchecConnexion : un essai de connexion par passkey depuis ip, sous les plafonds d'échecs de l'heure de sa
// connexion et de son /48 ; compté tout de suite comme un échec, sous le même verrou : des essais simultanés ne passent
// pas tous ensemble. rendre() le retire (connexion réussie ou erreur qui n'est pas un échec d'identifiants), une seule
// fois ; après le changement d'heure, il ne touche que les compteurs de l'heure passée, déjà oubliés.
func (l *Limiter) ReserverEchecConnexion(ip netip.Addr) (rendre func(), ok bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	k64, k48 := l.keyLocked(ip)
	m64, m48 := l.echec64, l.echec48
	if atteint(m64, m48, k64, k48, EchecsConnexionPer64, EchecsConnexionPer48) {
		return func() {}, false
	}
	m64[k64]++
	m48[k48]++
	var une sync.Once
	return func() {
		une.Do(func() {
			l.mu.Lock()
			defer l.mu.Unlock()
			m64[k64]--
			m48[k48]--
		})
	}, true
}

// AllowRecup : un essai de clé de récupération depuis ip, compté à l'appel, juste ou faux.
func (l *Limiter) AllowRecup(ip netip.Addr) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return l.allowPairLocked(ip, l.recup64, l.recup48, RecupPer64, RecupPer48)
}

// AjoutPasskeyPossible : le compte h n'a pas encore ajouté AjoutsPasskeyParJour passkeys
// aujourd'hui (passkeys/debut, rien n'est compté).
func (l *Limiter) AjoutPasskeyPossible(h [16]byte) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return l.jetonsJour[l.cleLocked("passkey", h[:])] < AjoutsPasskeyParJour
}

// AllowAjoutPasskey : un ajout de passkey du compte h, AjoutsPasskeyParJour par jour de Paris,
// compté à l'appel (passkeys/fin, juste avant l'insertion) ; refus : JourRetry. Même table que
// les jetons de l'annuaire, sorte « passkey ».
func (l *Limiter) AllowAjoutPasskey(h [16]byte) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return allowUnLocked(l.jetonsJour, l.cleLocked("passkey", h[:]), AjoutsPasskeyParJour)
}

// AllowAttestation : une attestation de l'app commencée par le compte h, comptée à l'appel ; même
// table, sorte « attestation » ; refus : JourRetry.
func (l *Limiter) AllowAttestation(h [16]byte) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return allowUnLocked(l.jetonsJour, l.cleLocked("attestation", h[:]), AttestationsParJour)
}

// AllowCode : un code pour connecter un téléphone donné au compte h, compté à l'appel ; même table,
// sorte « code » ; refus : JourRetry.
func (l *Limiter) AllowCode(h [16]byte) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return allowUnLocked(l.jetonsJour, l.cleLocked("code", h[:]), CodesParJour)
}

// AllowDemande : un geste grave demandé depuis le site avec la passkey cred (nil : la clé de récupération) du compte
// h ; même table, sorte « demande » ; refus : JourRetry.
func (l *Limiter) AllowDemande(h [16]byte, cred []byte) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return allowUnLocked(l.jetonsJour, l.cleLocked("demande", append(h[:], cred...)), DemandesParJour)
}

// AllowMoment : un Moment public de l'identité id, compté à l'appel ; même table, sorte « moment » et la sienne ; refus :
// JourRetry.
func (l *Limiter) AllowMoment(id [16]byte, sorte uint8) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return allowUnLocked(l.jetonsJour, l.cleLocked("moment", append(id[:], sorte)), MomentsParJour)
}

// AllowEcritureCoffre : une écriture d'un des deux coffres du compte h (EcrituresCoffreParHeure
// par heure pour les deux ensemble), comptée à l'appel.
func (l *Limiter) AllowEcritureCoffre(h [16]byte) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return allowUnLocked(l.coffreCpt, l.cleLocked("coffre", h[:]), EcrituresCoffreParHeure)
}

// AllowPasses : un lot de laissez-passer des boîtes du compte h, compté à l'appel ; refus : HeureRetry.
func (l *Limiter) AllowPasses(h [16]byte) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return allowUnLocked(l.coffreCpt, l.cleLocked("passe", h[:]), PassesParHeure)
}

// AllowPermis : un lot de permis d'identité du compte h, compté à l'appel ; refus : HeureRetry.
func (l *Limiter) AllowPermis(h [16]byte) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return allowUnLocked(l.coffreCpt, l.cleLocked("permis", h[:]), PermisParHeure)
}

// AllowJetonsAnnuaire : nr jetons de recherche, nd de demande, ni d'identité et ns de signalement émis pour le compte
// h, tout ou rien, dans les bornes du jour de Paris (JetonsRechercheParJour, JetonsDemandeParJour,
// JetonsIdentiteParJour, JetonsSignalementParJour) ; un refus ne compte rien. Clés HMAC du jour de h (cleLocked),
// jamais h en clair.
func (l *Limiter) AllowJetonsAnnuaire(h [16]byte, nr, nd, ni, ns int) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	kr, kd, ki := l.cleLocked("jetons-recherche", h[:]), l.cleLocked("jetons-demande", h[:]), l.cleLocked("jetons-identite", h[:])
	ks := l.cleLocked("jetons-signalement", h[:])
	if l.jetonsJour[kr]+nr > JetonsRechercheParJour || l.jetonsJour[kd]+nd > JetonsDemandeParJour ||
		l.jetonsJour[ki]+ni > JetonsIdentiteParJour || l.jetonsJour[ks]+ns > JetonsSignalementParJour {
		return false
	}
	if nr > 0 {
		l.jetonsJour[kr] += nr
	}
	if nd > 0 {
		l.jetonsJour[kd] += nd
	}
	if ni > 0 {
		l.jetonsJour[ki] += ni
	}
	if ns > 0 {
		l.jetonsJour[ks] += ns
	}
	return true
}

// JourRetry : délai jusqu'au prochain minuit de Paris (refus des limites du jour).
func (l *Limiter) JourRetry() time.Duration {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	l.rotateLocked(now)
	return l.minuit.Sub(now)
}

// joursEspace : boites.JoursEspace ; un jour d'avant est refusé par l'annuaire.
const joursEspace = 7

// LotsEspace : lots de jetons d'espace d'un même jour donnés à un compte. Le second sert après une déconnexion ou une
// réponse perdue.
const LotsEspace = 2

// AllowEspace : un lot de jetons d'espace du jour (numéro de paris.Jour) pour le compte h, compté à l'appel ; qui a
// pris un jour ne reprend plus ceux d'avant avec le même rang. En mémoire seulement ; refus : JourRetry.
func (l *Limiter) AllowEspace(h [16]byte, jour int64) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	for rang := range LotsEspace {
		k := mac(l.connexions, "espace"+strconv.Itoa(rang)+"|"+string(h[:]))
		if jour > l.espace[k] {
			l.espace[k] = jour
			return true
		}
	}
	return false
}

// AllowRecherche : une requête sans session de l'annuaire (fenêtre de recherche, clé par boîte,
// boîte de demandes) depuis ip, RecherchesPer64 par heure par connexion et
// RecherchesPer48 par /48, comptée à l'appel ; refus : HeureRetry donne le délai jusqu'à l'heure
// suivante.
func (l *Limiter) AllowRecherche(ip netip.Addr) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return l.allowPairLocked(ip, l.rech64, l.rech48, RecherchesPer64, RecherchesPer48)
}

// AllowPseudoVerifier : une vérification de pseudo pour id (h du compte, 16 octets, ou
// empreinte de l'étape d'inscription, 32 octets), comptée à l'appel.
func (l *Limiter) AllowPseudoVerifier(id []byte) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return allowUnLocked(l.pseudoCpt, l.cleLocked("pseudo", id), PseudoVerifierParHeure)
}

// AllowBannir : un bannissement, 20 par heure au plus pour tout le serveur, compté à l'appel.
func (l *Limiter) AllowBannir() bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	if l.bannirHeure >= BannissementsParHeure {
		return false
	}
	l.bannirHeure++
	return true
}

// Boîtes de conversation : seaux à jetons (rafale, puis tant par seconde) en
// mémoire seulement, par connexion (/64 ou IPv4) et par /48 sous la clé HMAC du jour, par
// boîte, ou par WebSocket sans aucune clé.
const (
	// Point de reprise posé ou lu (WebSocket des boîtes ; un point par Commit, au plus un Commit
	// horaire par conversation active), par connexion ; trois fois plus par /48.
	PointSeconde, PointRafale = 2, 120
	// Dépôts, trames volatiles et créations par WebSocket de boîtes.
	DepotSeconde, DepotRafale = 10, 30
	// MessagesSeconde, MessagesRafale : dépôts par boîte, donc par conversation (anti-spam) :
	// 60 messages par minute.
	MessagesSeconde, MessagesRafale = 1, 60
	// BoitesPer64, BoitesPer48 : demandes lues sur les WebSocket de boîtes par minute (fenêtre fixe), par connexion
	// (/64) et par /48 ou IPv4, toutes connexions confondues ; un lot d'abonnements compte pour son nombre de boîtes
	// (GardeBoites). messagerie.db n'a qu'une connexion : sans ce plafond, une adresse multiplierait les seaux par ses
	// 1 250 WebSocket. Par /64 : cinq reconnexions complètes (boites.MaxAbonnements = 1 024) dans la minute. Par /48 ou
	// IPv4 : 1 250 connexions actives à 48 demandes par minute (accusés, « en train d'écrire », messages), ou autant de
	// reconnexions à 48 conversations ; au-delà, la reconnexion s'étale sur la minute suivante.
	BoitesPer64 = 6000
	BoitesPer48 = 60000
	// DepotOctetsPer64Jour, DepotOctetsPer48Jour : octets de trames et de points ajoutés dans les boîtes par jour
	// de Paris, par connexion et par /48 ou IPv4 (bureaux, écoles), sous le budget de la messagerie
	// (boites.PartMessagerie) : sans eux, une quinzaine de comptes le
	// remplirait en un jour.
	DepotOctetsPer64Jour = 256 << 20
	DepotOctetsPer48Jour = 768 << 20
	// PlaceFichiersPer64Jour, PlaceFichiersPer48Jour : octets de fichiers et de Moments créés par jour de Paris, par
	// connexion et par /48 ou IPv4. Créer réserve la place sans rien envoyer : sans ce plafond, une adresse remplirait
	// le disque.
	PlaceFichiersPer64Jour = 30 << 30
	PlaceFichiersPer48Jour = 100 << 30
	// ConnexionsAnonymesPer64, ConnexionsAnonymesPer48 : WebSocket des boîtes ouverts par connexion et par /48
	// (bureaux, écoles), ramenés par NewFairSlots à la part équitable des places du serveur
	// (config.Capacity.Telephones).
	ConnexionsAnonymesPer64 = 500
	ConnexionsAnonymesPer48 = 1500
)

// seau : jetons restants à l'instant dernier ; zéro : plein.
type seau struct {
	jetons  float64
	dernier time.Time
}

// prendre : un jeton s'il en reste, après le remplissage depuis dernier (horloge qui recule :
// rien de gagné).
func (b *seau) prendre(now time.Time, parSeconde, rafale float64) bool {
	switch d := now.Sub(b.dernier); {
	case b.dernier.IsZero():
		b.jetons = rafale
	case d > 0:
		b.jetons = min(rafale, b.jetons+d.Seconds()*parSeconde)
	}
	b.dernier = now
	if b.jetons < 1 {
		return false
	}
	b.jetons--
	return true
}

func (b *seau) plein(now time.Time, parSeconde, rafale float64) bool {
	return b.jetons+now.Sub(b.dernier).Seconds()*parSeconde >= rafale
}

// oublierPleins : seaux redevenus pleins retirés (rotateLocked, à chaque minute) : la table ne
// garde que les connexions actives.
func oublierPleins(m map[string]*seau, now time.Time, parSeconde, rafale float64) {
	for k, b := range m {
		if b.plein(now, parSeconde, rafale) {
			delete(m, k)
		}
	}
}

// AllowPoint : un point de reprise posé ou lu depuis ip, compté à l'appel sous les seaux de sa
// connexion et de son /48 ; un refus ne prend rien.
func (l *Limiter) AllowPoint(ip netip.Addr) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	l.rotateLocked(now)
	k64, k48 := l.keyLocked(ip)
	b64, b48 := prendreSeau(l.pointBoite, k64), prendreSeau(l.pointBoite48, k48)
	if !b48.prendre(now, 3*PointSeconde, 3*PointRafale) {
		return false
	}
	if k64 != k48 && !b64.prendre(now, PointSeconde, PointRafale) {
		b48.jetons++
		return false
	}
	return true
}

// prendreSeau : seau de la clé k, créé plein.
func prendreSeau(m map[string]*seau, k string) *seau {
	b := m[k]
	if b == nil {
		b = &seau{}
		m[k] = b
	}
	return b
}

// seauConnexion : seau propre à un WebSocket, sans clé ni verrou : à n'appeler que depuis la
// goroutine qui lit ce WebSocket.
func (l *Limiter) seauConnexion(parSeconde, rafale float64) func() bool {
	var b seau
	return func() bool { return b.prendre(l.now(), parSeconde, rafale) }
}

// AllowDepot : autorisation des dépôts (et trames volatiles) d'un WebSocket de boîtes, un seau
// par WebSocket (seauConnexion).
func (l *Limiter) AllowDepot() func() bool { return l.seauConnexion(DepotSeconde, DepotRafale) }

// AllowDepotOctets : octets déposés du jour pour la connexion de ip (WebSocket de boîtes). La
// fonction rendue prend n octets s'ils tiennent sous DepotOctetsPer64Jour et DepotOctetsPer48Jour
// (un refus ne compte rien) ; rendre() les rend (dépôt refusé ensuite). Clés HMAC du jour de
// l'appel : ip reste en mémoire, le temps du WebSocket.
func (l *Limiter) AllowDepotOctets(ip netip.Addr) func(n int) (rendre func(), ok bool) {
	return func(n int) (func(), bool) {
		return l.octetsJour(ip, int64(n), func() (m64, m48 map[string]int64) { return l.depot64, l.depot48 }, DepotOctetsPer64Jour, DepotOctetsPer48Jour)
	}
}

// AllowPlaceFichiers : comme AllowDepotOctets, pour la taille des fichiers créés (place réservée avant le premier octet).
func (l *Limiter) AllowPlaceFichiers(ip netip.Addr) func(n int64) (rendre func(), ok bool) {
	return func(n int64) (func(), bool) {
		return l.octetsJour(ip, n, func() (m64, m48 map[string]int64) { return l.place64, l.place48 }, PlaceFichiersPer64Jour, PlaceFichiersPer48Jour)
	}
}

// octetsJour : x octets de plus sous les clés de ip ; cartes rend les compteurs du jour, sous le verrou.
func (l *Limiter) octetsJour(ip netip.Addr, x int64, cartes func() (m64, m48 map[string]int64), max64, max48 int64) (func(), bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	k64, k48 := l.keyLocked(ip)
	m64, m48 := cartes()
	if k64 != k48 && m64[k64]+x > max64 || m48[k48]+x > max48 {
		return func() {}, false
	}
	m64[k64] += x
	m48[k48] += x
	return func() {
		l.mu.Lock()
		defer l.mu.Unlock()
		m64[k64] -= x
		m48[k48] -= x
	}, true
}

// SuivreMessages : le seau de avant devient celui de apres (membre d'un groupe qui change de jeton) : il ne
// repart pas d'un seau plein.
func (l *Limiter) SuivreMessages(avant, apres [16]byte) {
	l.mu.Lock()
	defer l.mu.Unlock()
	a, n := string(avant[:]), string(apres[:])
	b := l.messages[a]
	delete(l.messages, a)
	if b != nil && l.messages[n] == nil {
		l.messages[n] = b
	}
}

// AllowMessage : un dépôt dans la boîte id, compté à l'appel sous son seau (MessagesSeconde,
// MessagesRafale), quelle que soit la connexion ; rendre() le rend (dépôt refusé ensuite) et
// oublie un seau redevenu plein (boîte inconnue : rien ne reste). Clé : l'identifiant de la
// boîte, jamais une adresse.
func (l *Limiter) AllowMessage(id [16]byte) (rendre func(), ok bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	l.rotateLocked(now)
	k := string(id[:])
	b := prendreSeau(l.messages, k)
	if !b.prendre(now, MessagesSeconde, MessagesRafale) {
		return nil, false
	}
	return func() {
		l.mu.Lock()
		defer l.mu.Unlock()
		if l.messages[k] != b {
			return
		}
		b.jetons++
		if b.plein(l.now(), MessagesSeconde, MessagesRafale) {
			delete(l.messages, k)
		}
	}, true
}
