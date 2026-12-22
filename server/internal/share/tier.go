package share

// Formules payantes (spec §38.8.1 ; conception du paiement §11) :
// le niveau (`tier`) d'un partage est fixé à sa création par un jeton anonyme dépensé (couche
// HTTP) et gardé EN MÉMOIRE avec l'envoi, jusqu'à la finalisation : il ne change que le plus
// grand palier, les durées et les ouvertures permises, et la fenêtre d'envoi. Aucune colonne ne
// le garde en clair (pendant l'envoi seulement, chiffré sous une clé tirée de S_gestion pour la
// reprise après un redémarrage, D42-31, reprise.go) : la ligne d'un partage payant n'a rien de
// plus qu'un partage gratuit, sinon un palier
// plus grand, une durée ou des ouvertures que seule une formule permet (déjà visibles, §36 S30).
// Aucune sécurité de plus ni de moins (§38.9.0).

// Tier : 0 gratuit, 1 Plus, 2 Pro.
type Tier int

const (
	Gratuit Tier = 0
	Plus    Tier = 1
	Pro     Tier = 2
)

// PaidBuckets : paliers payants (5, 10, 20 et 30 Gio de données, plus le morceau du manifeste),
// mêmes valeurs que le moteur (format::PAID_BUCKETS ; engine/vectors/v5-paliers.json). 30 Gio
// n'est plus permis à aucune formule depuis D42-81 (Pro : 20 Gio au plus) ; il reste un palier
// connu, pour qu'un partage déjà créé à cette taille se lise encore.
var PaidBuckets = []int{81921, 163841, 327681, 491521}

// Valid : niveau connu.
func (t Tier) Valid() bool { return t == Gratuit || t == Plus || t == Pro }

// MaxBucket : plus grand palier de la formule (2, 10 ou 20 Gio de données ; Pro 30 Gio avant
// D42-81).
func (t Tier) MaxBucket() int {
	switch t {
	case Plus:
		return PaidBuckets[1]
	case Pro:
		return PaidBuckets[2]
	}
	return Buckets[len(Buckets)-1]
}

// MaxOpensOf : ouvertures au plus, les mêmes pour toutes les formules depuis le 3 décembre
// (D42-90 : 10 ; avant : gratuit 5, Plus 10, Pro 20). Gardée pour que la borne reste dite par
// formule si elle changeait un jour.
func (t Tier) MaxOpensOf() int {
	return MaxOpens
}

// TTLAllowed : durées permises en heures (gratuit 1, 6, 12, 24 ; Plus aussi 2 et 3 jours ; Pro
// aussi 7 jours, PAID.ttlDays).
func (t Tier) TTLAllowed(h int) bool {
	switch {
	case validTTL(h):
		return true
	case t == Plus:
		return h == 48 || h == 72
	case t == Pro:
		return h == 48 || h == 72 || h == 168
	}
	return false
}

// UploadWindow : fenêtre d'envoi en secondes (6 h ; 24 h pour un partage payant, spec §41.2).
func (t Tier) UploadWindow() int64 {
	if t == Plus || t == Pro {
		return paidUploadWindow
	}
	return uploadWindow
}

const paidUploadWindow = 24 * 3600

// bucketAllowed : palier connu (gratuit ou payant) permis par la formule.
func bucketAllowed(b int, t Tier) bool {
	if b > t.MaxBucket() {
		return false
	}
	if validBucket(b) {
		return true
	}
	for _, p := range PaidBuckets {
		if p == b {
			return true
		}
	}
	return false
}

// finalAllowed (D42-99) : nombre de morceaux final permis à la formule : de 1 (texte seul) à son
// plus grand palier (2, 10 ou 20 Gio de données plus le morceau du manifeste), palier ou non.
// Un nouveau partage finit à sa taille réelle (⌈fin des données / 64 Kio⌉ + 1, calculée par le
// client, que le serveur ne peut pas vérifier : le manifeste est chiffré) ; un client d'avant
// finit encore à un palier. Le serveur borne le reste : réservation (finalizeDraft), segments
// reçus (growLimit), aléa des trous (padAllowed), formule (MaxBucket). Un client qui
// annoncerait plus que sa taille réelle ne grossit que son propre partage, illisible (le
// lecteur exige le palier canonique ou la taille réelle, engine/core/src/format.rs).
// Les réservations pendant l'envoi (création, Grow, reprise) restent aux paliers
// (bucketAllowed) : le fichier est ramené à la taille finale à finalize.
func finalAllowed(b int, t Tier) bool { return b >= 1 && b <= t.MaxBucket() }

// allBuckets : paliers gratuits puis payants, croissants.
func allBuckets() []int { return append(append([]int(nil), Buckets...), PaidBuckets...) }

// OctetsParJeton (D42-97, amende D42-85 et D42-81) : un jeton des offres payantes paie 10 Mio de
// données envoyées (102,4 jetons par Gio, « Go » à l'écran : Plus 15 360 jetons = 150 Go par
// mois, Pro 30 720 = 300 Go, D42-103 ; 100 Mio par jeton avant D42-97). Un partage payant coûte ses
// octets réellement envoyés, comptés au segment de 4 Mio près (le serveur ne voit que des
// segments) puis arrondis aux 10 Mio supérieurs (au moins 1 jeton, celui de la création), et
// plus son palier : le bourrage jusqu'au palier, rempli par le serveur à finalize, n'est jamais
// payé. Le serveur ne l'apprend pas : il voit déjà les segments reçus (quotas, growLimit).
// 10 Mio n'est pas un multiple du segment (4 Mio) : tout se compte en octets (JetonsPour,
// Couvert), jamais en « segments par jeton ».
const OctetsParJeton = int64(10) << 20

// octetsParSegment : données d'un segment de transport (64 morceaux de 64 Kio, 4 Mio).
const octetsParSegment = int64(SegChunks) * 65536

// JetonsPour : jetons que coûtent des données qui s'étendent sur top segments (au moins 1) :
// top × 4 Mio arrondis aux 10 Mio supérieurs.
func JetonsPour(top int) int {
	return max(1, int((int64(top)*octetsParSegment+OctetsParJeton-1)/OctetsParJeton))
}

// Couvert (D42-85, D42-97) : le segment n (0, 1, …) d'un envoi payant est couvert par payes
// jetons payés : ses 4 Mio tiennent entiers dans payes × 10 Mio. Envoyer au segment n demande
// Couvert(n, payes) (PutChunks, PutSegment) : le serveur paie le plus haut segment reçu (top).
// Un élément retiré pendant son envoi garde ce qu'il a envoyé (comme growLimit) : ses jetons
// ne sont pas rendus.
func Couvert(n, payes int) bool {
	return n >= 0 && JetonsPour(n+1) <= payes
}

// MaxJetons : jetons qu'un envoi de la formule t peut payer au plus : sa plus grande capacité en
// données (MaxBucket) en tranches de 10 Mio (Plus 1 024, Pro 2 048) ; 0 en gratuit.
func (t Tier) MaxJetons() int {
	if t != Plus && t != Pro {
		return 0
	}
	return int((ContentBytes(t.MaxBucket()) + OctetsParJeton - 1) / OctetsParJeton)
}
