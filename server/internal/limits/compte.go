package limits

import (
	"net/netip"
	"strconv"
	"sync"
	"time"
)

// Limites du compte (conception du compte §8.8, §21.5, §21.11 ; conception du compte par passkey
// §7.2). Mêmes règles que les quotas des partages : mémoire seulement, clés HMAC-SHA-256 sous le
// secret du jour (une adresse IP ou un h n'y est jamais en clair, et la même valeur change de clé
// chaque jour), compteurs du jour vidés à minuit à Paris, de l'heure à l'heure UTC, de la minute à la
// minute (fenêtres fixes). Un refus n'est compté nulle part. Plus aucune limite d'e-mail ni de
// TOTP.
const (
	// Comptes créés (inscription/fin) par jour (relevés le 7 décembre, décision du propriétaire).
	InscriptionsPer64 = 10
	InscriptionsPer48 = 30
	// InscriptionsDebutParHeure : inscription/debut par heure et par connexion (§7.2) ;
	// InscriptionsDebutPer48Heure : par bloc /48 (audit du 5 décembre 2026 : sans lui, un /48
	// découpé en /64 multipliait la limite par 65 536).
	InscriptionsDebutParHeure   = 20
	InscriptionsDebutPer48Heure = 60
	// ConnexionsDebutParMinute : connexion/debut (défi sans preuve) par minute et par connexion ;
	// ConnexionsDebutPer48Minute : par bloc /48 (sans lui, un /48 découpé en /64 multipliait la
	// limite par 65 536).
	ConnexionsDebutParMinute   = 60
	ConnexionsDebutPer48Minute = 180
	// Échecs de connexion par passkey par heure, par connexion et par /48 (puis 429).
	EchecsConnexionPer64 = 20
	EchecsConnexionPer48 = 60
	// Essais de la clé de récupération par heure, par connexion et par /48 (128 bits : la limite
	// protège la machine, pas la clé).
	RecupPer64 = 10
	RecupPer48 = 30
	// AjoutsPasskeyParHeure : passkeys/debut par heure et par compte.
	AjoutsPasskeyParHeure = 10
	// EcrituresCoffreParHeure : écritures des deux coffres ensemble, par heure et par compte
	// (relevées le 7 décembre, décision du propriétaire).
	EcrituresCoffreParHeure = 600
	// EcrituresAnnuaireParHeure : écritures de l'annuaire (entrée, KeyPackages, effacement),
	// ensemble, par heure et par compte (messagerie étape 1) : chaque écriture signe et écrit sur
	// le disque ; un appareil n'en fait que quelques-unes par jour.
	EcrituresAnnuaireParHeure = 60
	// PseudoVerifierParHeure : vérifications de pseudo par heure, par étape ou par compte.
	PseudoVerifierParHeure = 30
	// AppelsParHeure : demandes d'identifiants du relais des appels, par heure et par membre
	// (relevées le 7 décembre, décision du propriétaire).
	AppelsParHeure = 60
	// VocauxParHeure : notes vocales de salon commencées par heure et par connexion, VocauxPer48Heure
	// par bloc /48 (audit du 12 décembre, point 12 ; décision du propriétaire : chaque vocal réserve
	// sa taille maximale, 10 Mo, sur le disque, sans budget d'octets).
	VocauxParHeure   = 60
	VocauxPer48Heure = 180
	// JetonsRechercheParJour, JetonsDemandeParJour : jetons anonymes de l'annuaire émis par compte
	// et par jour de Paris (lot du 16 décembre, décision 17) : une fenêtre de recherche par jeton
	// de recherche ; une demande de contact en dépense 3 de demande (KeyPackage, boîte, dépôt),
	// donc 50 demandes par jour, QR compris.
	JetonsRechercheParJour = 100
	JetonsDemandeParJour   = 150
	// CodesFauxParPseudoJour : recherches avec un code qui ne trouvent rien, par pseudo canonique
	// et par jour de Paris (décision 18) ; au-delà, « absent » jusqu'à minuit, même avec le bon
	// code (QR et lien restent).
	CodesFauxParPseudoJour = 20
	// RecherchesPer64, RecherchesPer48 : fenêtres de recherche ouvertes, clés par boîte et boîtes
	// de demandes (dépôt, relevé, effacement ; routes sans session) par heure, par connexion et
	// par /48, en plus des jetons : bornent le coût des vérifications de jetons et des lectures
	// de l'annuaire. Une recherche complète compte une fois (sa fenêtre) ; 1 000 par heure pour
	// les 500 connexions qu'une adresse peut porter (bureaux, écoles, décision 24).
	RecherchesPer64 = 1000
	RecherchesPer48 = 3000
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

// AllowInscriptionDebut : inscription/debut, 20 par heure par connexion et 60 par /48, comptée à
// l'appel.
func (l *Limiter) AllowInscriptionDebut(ip netip.Addr) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return l.allowPairLocked(ip, l.inscD64, l.inscD48, InscriptionsDebutParHeure, InscriptionsDebutPer48Heure)
}

// ComptesCreesDuJour : comptes créés aujourd'hui par la connexion ip (difficulté de la preuve de
// travail de l'inscription, doublée par compte, conception §7.2). Ne compte rien.
func (l *Limiter) ComptesCreesDuJour(ip netip.Addr) int {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	k64, _ := l.keyLocked(ip)
	return l.insc64[k64]
}

// PeutCreerCompte : la connexion ip (et son /48) a encore droit à un compte aujourd'hui (3 par
// connexion, 10 par /48). Ne compte rien : NoterCompte compte un compte créé.
func (l *Limiter) PeutCreerCompte(ip netip.Addr) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	k64, k48 := l.keyLocked(ip)
	return l.insc64[k64] < InscriptionsPer64 && l.insc48[k48] < InscriptionsPer48
}

// NoterCompte : un compte créé depuis ip.
func (l *Limiter) NoterCompte(ip netip.Addr) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	k64, k48 := l.keyLocked(ip)
	l.insc64[k64]++
	l.insc48[k48]++
}

// AllowConnexionDebut : connexion/debut, 60 par minute par connexion et 180 par /48, comptée à
// l'appel.
func (l *Limiter) AllowConnexionDebut(ip netip.Addr) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return l.allowPairLocked(ip, l.cnx64, l.cnx48, ConnexionsDebutParMinute, ConnexionsDebutPer48Minute)
}

// AllowEchecConnexion : la connexion ip (et son /48) n'a pas encore 20 (60) échecs de
// connexion dans l'heure. Ne compte rien : NoterEchecConnexion compte les échecs.
func (l *Limiter) AllowEchecConnexion(ip netip.Addr) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	k64, k48 := l.keyLocked(ip)
	return l.echec64[k64] < EchecsConnexionPer64 && l.echec48[k48] < EchecsConnexionPer48
}

// ReserverEchecConnexion : comme AllowEchecConnexion, mais l'essai compte tout de suite comme un
// échec, sous le même verrou (audit du 12 décembre : plus de requêtes simultanées qui passent
// toutes entre la vérification et le compte). rendre() le retire (connexion réussie ou erreur qui
// n'est pas un échec d'identifiants), une seule fois ; après le changement d'heure, il ne touche
// que les compteurs de l'heure passée, déjà oubliés.
func (l *Limiter) ReserverEchecConnexion(ip netip.Addr) (rendre func(), ok bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	k64, k48 := l.keyLocked(ip)
	m64, m48 := l.echec64, l.echec48
	if m64[k64] >= EchecsConnexionPer64 || m48[k48] >= EchecsConnexionPer48 {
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

// NoterEchecConnexion : un échec de connexion (ou de réauthentification) par passkey depuis ip.
func (l *Limiter) NoterEchecConnexion(ip netip.Addr) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	k64, k48 := l.keyLocked(ip)
	l.echec64[k64]++
	l.echec48[k48]++
}

// AllowRecup : un essai de clé de récupération depuis ip (10 par heure par connexion, 30 par
// /48), compté à l'appel, juste ou faux.
func (l *Limiter) AllowRecup(ip netip.Addr) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return l.allowPairLocked(ip, l.recup64, l.recup48, RecupPer64, RecupPer48)
}

// AllowAjoutPasskey : passkeys/debut pour le compte h, 10 par heure, compté à l'appel. Même
// table que les écritures des coffres : les clés sont séparées par sorte (cleLocked).
func (l *Limiter) AllowAjoutPasskey(h [16]byte) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return allowUnLocked(l.coffreCpt, l.cleLocked("passkey", h[:]), AjoutsPasskeyParHeure)
}

// AllowEcritureCoffre : une écriture d'un des deux coffres du compte h (EcrituresCoffreParHeure
// par heure pour les deux ensemble), comptée à l'appel.
func (l *Limiter) AllowEcritureCoffre(h [16]byte) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return allowUnLocked(l.coffreCpt, l.cleLocked("coffre", h[:]), EcrituresCoffreParHeure)
}

// AllowEcritureAnnuaire : une écriture de l'annuaire du compte h (EcrituresAnnuaireParHeure par
// heure), comptée à l'appel. Même table que les écritures des coffres, sorte « annuaire ».
func (l *Limiter) AllowEcritureAnnuaire(h [16]byte) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return allowUnLocked(l.coffreCpt, l.cleLocked("annuaire", h[:]), EcrituresAnnuaireParHeure)
}

// AllowJetonsAnnuaire : nr jetons de recherche et nd jetons de demande émis pour le compte h,
// tout ou rien, dans les bornes du jour de Paris (JetonsRechercheParJour, JetonsDemandeParJour) ;
// un refus ne compte rien. Clés HMAC du jour de h (cleLocked), jamais h en clair.
func (l *Limiter) AllowJetonsAnnuaire(h [16]byte, nr, nd int) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	kr, kd := l.cleLocked("jetons-recherche", h[:]), l.cleLocked("jetons-demande", h[:])
	if l.jetonsJour[kr]+nr > JetonsRechercheParJour || l.jetonsJour[kd]+nd > JetonsDemandeParJour {
		return false
	}
	if nr > 0 {
		l.jetonsJour[kr] += nr
	}
	if nd > 0 {
		l.jetonsJour[kd] += nd
	}
	return true
}

// ReserverCodeFaux : un essai de code pour le pseudo canonique canon, compté tout de suite comme
// faux s'il en reste sous CodesFauxParPseudoJour aujourd'hui ; rendre() le retire (code juste),
// une seule fois, et après minuit ne touche que le jour passé. Même table que les jetons, sorte
// « codes-faux », clé HMAC du jour : le pseudo n'y est jamais en clair.
func (l *Limiter) ReserverCodeFaux(canon []byte) (rendre func(), ok bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	m, k := l.jetonsJour, l.cleLocked("codes-faux", canon)
	if !allowUnLocked(m, k, CodesFauxParPseudoJour) {
		return func() {}, false
	}
	var une sync.Once
	return func() {
		une.Do(func() {
			l.mu.Lock()
			defer l.mu.Unlock()
			m[k]--
		})
	}, true
}

// JourRetry : délai jusqu'au prochain minuit de Paris (refus des limites du jour).
func (l *Limiter) JourRetry() time.Duration {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	l.rotateLocked(now)
	return l.minuit.Sub(now)
}

// AllowRecherche : une requête sans session de l'annuaire (fenêtre de recherche, clé par boîte,
// boîte de demandes) depuis ip, RecherchesPer64 par heure par connexion et
// RecherchesPer48 par /48, comptée à l'appel ; refus : JoinRetry donne le délai jusqu'à l'heure
// suivante.
func (l *Limiter) AllowRecherche(ip netip.Addr) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return l.allowPairLocked(ip, l.rech64, l.rech48, RecherchesPer64, RecherchesPer48)
}

// AllowPseudoVerifier : une vérification de pseudo pour id (h du compte, 16 octets, ou
// empreinte de l'étape d'inscription, 32 octets), 30 par heure, comptée à l'appel.
func (l *Limiter) AllowPseudoVerifier(id []byte) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return allowUnLocked(l.pseudoCpt, l.cleLocked("pseudo", id), PseudoVerifierParHeure)
}

// AllowAppel : une demande d'identifiants du relais des appels pour le membre id (empreinte de
// son jeton), AppelsParHeure par heure, comptée à l'appel. Même table que les vérifications de pseudo : les
// clés sont séparées par sorte (cleLocked).
func (l *Limiter) AllowAppel(id []byte) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return allowUnLocked(l.pseudoCpt, l.cleLocked("appel", id), AppelsParHeure)
}

// AllowVocal : une note vocale de salon commencée depuis ip, VocauxParHeure par connexion et
// VocauxPer48Heure par /48, comptée à l'appel.
func (l *Limiter) AllowVocal(ip netip.Addr) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.rotateLocked(l.now())
	return l.allowPairLocked(ip, l.vocal64, l.vocal48, VocauxParHeure, VocauxPer48Heure)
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

// Boîtes de conversation (plan de l'étape 2 de la messagerie, décisions 15 et 26 ; lot de
// corrections du 16 décembre, décision 24) : seaux à jetons (rafale, puis tant par seconde) en
// mémoire seulement, par connexion (/64 ou IPv4) et par /48 sous la clé HMAC du jour, ou par
// WebSocket sans aucune clé.
const (
	// POST /api/boxes (création ou remplacement des lecteurs, qui ne coûte pas de jeton).
	CreerBoiteSeconde, CreerBoiteRafale = 1, 30
	// Point de reprise posé ou lu (WebSocket des boîtes ; un point par Commit, au plus un Commit
	// horaire par conversation active), par connexion ; trois fois plus par /48.
	PointSeconde, PointRafale = 2, 120
	// Dépôts, trames volatiles et créations par WebSocket de boîtes.
	DepotSeconde, DepotRafale = 10, 30
	// LuSeconde, LuRafale : acquittements par WebSocket de boîtes ; chacun est une transaction de
	// messagerie.db (une seule connexion SQLite pour tous).
	LuSeconde, LuRafale = 20, 600
	// ConnexionsAnonymes : WebSocket anonymes ouverts (boîtes, annuaire) sur le serveur, à part
	// des places du salon ; ConnexionsAnonymesPer64, ConnexionsAnonymesPer48 : par connexion et par
	// /48 (décision du propriétaire : 500 par adresse, bureaux, écoles). Places de
	// NewFairSlots : par /48, ramené à la part équitable (ConnexionsAnonymes / FairShare = 1 250).
	ConnexionsAnonymes      = 10000
	ConnexionsAnonymesPer64 = 500
	ConnexionsAnonymesPer48 = 1500
	// DepotOctetsPer64Jour, DepotOctetsPer48Jour : octets de trames déposés dans les boîtes par jour
	// de Paris, par connexion et par /48 (bureaux, écoles : jusqu'à 500 connexions derrière une
	// adresse), sous le budget de la messagerie (boites.PartMessagerie).
	DepotOctetsPer64Jour = 256 << 20
	DepotOctetsPer48Jour = 768 << 20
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

func (l *Limiter) allowSeauLocked(m map[string]*seau, ip netip.Addr, parSeconde, rafale float64) bool {
	now := l.now()
	l.rotateLocked(now)
	k64, _ := l.keyLocked(ip)
	return prendreSeau(m, k64).prendre(now, parSeconde, rafale)
}

// AllowCreerBoite : un POST /api/boxes depuis ip, compté à l'appel ; refus : réessayer dans 1 s.
func (l *Limiter) AllowCreerBoite(ip netip.Addr) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.allowSeauLocked(l.creerBoite, ip, CreerBoiteSeconde, CreerBoiteRafale)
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
	if !b64.prendre(now, PointSeconde, PointRafale) {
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

// AllowLu : autorisation des acquittements d'un WebSocket de boîtes (seauConnexion).
func (l *Limiter) AllowLu() func() bool { return l.seauConnexion(LuSeconde, LuRafale) }

// AllowDepotOctets : octets déposés du jour pour la connexion de ip (WebSocket de boîtes). La
// fonction rendue prend n octets s'ils tiennent sous DepotOctetsPer64Jour et DepotOctetsPer48Jour
// (un refus ne compte rien) ; rendre() les rend (dépôt refusé ensuite). Clés HMAC du jour de
// l'appel : ip reste en mémoire, le temps du WebSocket.
func (l *Limiter) AllowDepotOctets(ip netip.Addr) func(n int) (rendre func(), ok bool) {
	return func(n int) (func(), bool) {
		l.mu.Lock()
		defer l.mu.Unlock()
		l.rotateLocked(l.now())
		k64, k48 := l.keyLocked(ip)
		m64, m48, x := l.depot64, l.depot48, int64(n)
		if m64[k64]+x > DepotOctetsPer64Jour || m48[k48]+x > DepotOctetsPer48Jour {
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
}
