// Package paiement : offres Plus et Pro en paiement unique, en cryptomonnaie seulement (D42-44),
// par redirection vers la page hébergée du prestataire (conception du paiement,
// docs/conception/specs/2026-11-19-paiement-design.md). D42-54 : le prestataire est OxaPay
// (oxapay.go), branché seulement quand sa clé marchand est posée ; sans elle rien n'est vendu
// et les pass viennent des accès offerts. Le droit est donné à un pass au porteur
// P (32 octets tirés par l'appareil) ; le serveur n'en garde que l'empreinte Q, dans une base à
// part (paiements.db) qui ne contient rien qui désigne une personne, un partage, un salon ou un
// compte. Les webhooks signés des prestataires sont la seule source de vérité d'un paiement.
package paiement

import "time"

import "fmt"

// Offre : formule payante (1 Plus, 2 Pro), comme le `tier` des partages (spec §38.9.0).
type Offre uint8

const (
	Plus Offre = 1
	Pro  Offre = 2
)

// Moyen de paiement (colonne commandes.moyen).
type Moyen uint8

const (
	// Crypto : seul moyen (D42-44, 1er décembre 2026 : les valeurs 1 et 2 sont retirées ; la
	// valeur 3 est gardée, c'est celle de la colonne `moyen` de la base).
	Crypto Moyen = 3 // OxaPay (D42-54)
)

// Périodes vendues (conception §1, D42-43) : de date à date, un mois ou un an du calendrier (le
// 5 mars → le 5 avril ; le 31 janvier → le 28 ou 29 février, puis le 31 mars). 30 et 365 ne
// sont plus que les identifiants des deux périodes (API, base, prestataires), plus des durées.
const (
	JoursMois = 30
	JoursAn   = 365
)

// Détail d'une offre (conception §1, §11). Prix TTC en centimes d'euro ; mêmes valeurs que PAID
// dans web/src/limits.ts (TestOffresCommeLeSite).
type Detail struct {
	Nom          string // « plus », « pro » (API, métadonnées du prestataire)
	Libelle      string // nom montré par le prestataire
	Mois, An     int64  // prix TTC en centimes
	JetonsPeriod int    // jetons par mois, de date à date (§5.4) ; 1 jeton = 10 Mio (D42-97)
	Droits       []string
}

// details : par offre (tableau indexé, pas de table : rien qui ressemble à un compteur).
// D42-81 (3 décembre 2026) : les jetons se comptent en volume, sans nombre de partages ; D42-85 :
// 1 jeton = 100 Mio réellement envoyés ; D42-97 (4 décembre) : 1 jeton = 10 Mio
// (share.OctetsParJeton), pour décompter à 10 Mo près. D42-103 (5 décembre) : Plus 10 € le mois,
// 100 € l'an, 15 360 jetons (150 Gio, « 150 Go ») ; Pro 25 € le mois, 250 € l'an, 30 720 jetons
// (300 Gio) par mois, de date à date, sans report (avant : Plus 15 € et 150 €, 100 Go ; Pro
// 225 € l'an). Le renouvellement d'un salon payé par jetons anonymes dépense JetonsAcces
// (10 jetons, 100 Mio : la même valeur en octets qu'avant D42-97) ; créer ou renouveler un salon
// d'un compte Plus ou Pro n'en dépense aucun (D42-86 : offre du compte). Les appels ne
// décomptent plus rien du volume depuis le 6 décembre (campagne d'essais, n° 30 : jeton d'appel
// à part, plafonné à AppelsParJour salons par jour, appels.go).
// salon_nouvelle_duree : renouveler un salon (POST /api/rooms/settings, D42-64).
// Droits : seulement ceux qui marchent aujourd'hui (rendus par POST /api/payment/status, lus
// par le site et plus tard par les apps). `premiere_ouverture`, `salon_plus` et `salon_pro`
// (conception §11) ne sont pas encore codés : ils seront ajoutés ici le jour où ils le seront,
// jamais annoncés avant (avant, l'état les rendait déjà).
var details = [3]Detail{
	{},
	{Nom: "plus", Libelle: "Shhgone Plus", Mois: 1000, An: 10000, JetonsPeriod: 15360,
		Droits: []string{"partage_plus", "appel_audio", "appel_video", "salon_nouvelle_duree"}},
	{Nom: "pro", Libelle: "Shhgone Pro", Mois: 2500, An: 25000, JetonsPeriod: 30720,
		Droits: []string{"partage_pro", "appel_audio", "appel_video", "salon_nouvelle_duree"}},
}

// Accès offerts par l'exploitant (offerts.go) : formule Pro, sans commande, avec exactement les
// droits d'un pass Pro payé depuis le 3 décembre (D42-92) : même réserve de jetons (30 720 de
// 10 Mio par période depuis D42-97, 300 Go), mêmes émissions du jour (3 072, D42-103). Les
// jetons sont signés par la même clé du jour que ceux des pass Pro payés : rien ne distingue, au
// partage ou au salon, un jeton d'accès offert d'un jeton payé.

// reserve : jetons d'une période pour un pass de l'offre o (payé ou offert, D42-92).
func reserve(o Offre) int {
	return details[o].JetonsPeriod
}

// JetonsAcces (D42-97) : jetons anonymes dépensés pour renouveler un salon sans offre du compte
// (plus pour les appels depuis la campagne d'essais, n° 30) : 10 jetons de 10 Mio, la valeur en octets d'un
// seul jeton de 100 Mio d'avant D42-97. Le premier part dans « Authorization: PrivateToken »
// (RFC 9577), les autres dans le corps (champ « jetons »).
const JetonsAcces = 10

// Bientot : droits prévus dans le format mais pas encore disponibles (conception §11) : jamais
// vendus ni promis ; rendus à part par l'API pour que l'écran dise « bientôt ». Vide : les
// appels (appel_audio, appel_video) sont un vrai droit, vérifié par
// POST /api/rooms/call (conception des appels §5.1). Toujours une liste (jamais null en JSON).
var Bientot = []string{}

// Valide : offre connue.
func (o Offre) Valide() bool { return o == Plus || o == Pro }

// A : l'offre comprend le droit d.
func (o Offre) A(d string) bool {
	if !o.Valide() {
		return false
	}
	for _, x := range details[o].Droits {
		if x == d {
			return true
		}
	}
	return false
}

// Detail de l'offre (o valide).
func (o Offre) Detail() Detail { return details[o] }

func (o Offre) String() string {
	if o == offreAppel {
		return "appel"
	}
	if !o.Valide() {
		return fmt.Sprintf("offre(%d)", uint8(o))
	}
	return details[o].Nom
}

// OffreDe : « plus » ou « pro ».
func OffreDe(s string) (Offre, bool) {
	switch s {
	case "plus":
		return Plus, true
	case "pro":
		return Pro, true
	}
	return 0, false
}

// Prix TTC en centimes de l'offre o pour la période d'identifiant jours (30 : un mois ; 365 :
// un an) ; 0 sinon.
func Prix(o Offre, jours int) int64 {
	if !o.Valide() {
		return 0
	}
	switch jours {
	case JoursMois:
		return details[o].Mois
	case JoursAn:
		return details[o].An
	}
	return 0
}

// Formule : ce que la personne choisit (conception §1, D42-44) : une offre et une période,
// payées une fois, en crypto. Aucun abonnement ni renouvellement.
type Formule struct {
	Offre Offre
	Jours int // 30 (un mois) ou 365 (un an) : identifiant de la période, pas une durée
	Moyen Moyen
}

// Valide : offre et période connues, moyen crypto.
func (f Formule) Valide() bool {
	return f.Offre.Valide() && (f.Jours == JoursMois || f.Jours == JoursAn) && f.Moyen == Crypto
}

// Description : texte montré par le prestataire (aucune donnée personnelle).
func (f Formule) Description() string {
	p := "1 mois"
	if f.Jours == JoursAn {
		p = "1 an"
	}
	return f.Offre.Detail().Libelle + ", " + p
}

// descriptionAvecExecution : description d'une vente chez le prestataire, qui n'a pas de
// métadonnées : l'offre, puis la demande expresse d'exécution immédiate, son heure et la
// renonciation au droit de rétractation cochées par l'acheteur (D42-56 ; conception §3, §9.4 :
// preuve gardée par le prestataire avec la transaction). 127 octets au plus.
func descriptionAvecExecution(d Demande) string {
	return d.Formule.Description() + " ; exécution immédiate demandée " +
		time.Unix(d.RenonciationHeure, 0).UTC().Format(time.RFC3339) + ", renonciation à la rétractation"
}

// moisDe : nombre de mois du calendrier de la période d'identifiant jours (30 → 1, 365 → 12).
func moisDe(jours int) int {
	if jours == JoursAn {
		return 12
	}
	return 1
}

// ajouterMois : le jour (minuit UTC, en secondes Unix) situé n mois du calendrier après jour, au
// quantième ancre (1 à 31), ramené au dernier jour du mois quand le mois est plus court : avec
// l'ancre 31, janvier → 28 ou 29 février → 31 mars. Le pass va de date à
// date, sans dérive.
func ajouterMois(jour int64, n, ancre int) int64 {
	t := time.Unix(jour, 0).UTC()
	premier := time.Date(t.Year(), t.Month()+time.Month(n), 1, 0, 0, 0, 0, time.UTC)
	dernier := premier.AddDate(0, 1, -1).Day()
	return time.Date(premier.Year(), premier.Month(), min(ancre, dernier), 0, 0, 0, 0, time.UTC).Unix()
}

// quantieme : le jour du mois (1 à 31) de jour (minuit UTC).
func quantieme(jour int64) int { return time.Unix(jour, 0).UTC().Day() }
