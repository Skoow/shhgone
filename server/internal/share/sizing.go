package share

import "github.com/skoow/shhdrop/server/internal/segments"

// Paliers gratuits (spec §24, §29.3, §41.2) : le dernier morceau de chaque palier est réservé
// au manifeste, donc le palier 1 sert au texte seul et le plus grand (32 769 morceaux, 513
// segments dont le dernier d'un seul morceau) contient exactement 2 Gio de données.
var Buckets = []int{1, 16, 80, 160, 400, 800, 1600, 4000, 8000, 16385, 32769}

// Découpage en segments (segments/segments.go), sous les noms qu'emploient les partages et les salons.
const (
	ChunkCT   = segments.ChunkCT
	Header    = segments.Header
	SegChunks = segments.SegChunks
)

func SegmentCount(bucket int) int   { return segments.SegmentCount(bucket) }
func SegmentSize(bucket, n int) int { return segments.SegmentSize(bucket, n) }
func ReadBudget(bucket int) int64   { return segments.ReadBudget(bucket) }
func segOffset(bucket, n int) int64 { return segments.SegOffset(bucket, n) }
func totalSize(bucket int) int64    { return segments.TotalSize(bucket) }

func validBucket(b int) bool {
	for _, v := range Buckets {
		if v == b {
			return true
		}
	}
	return false
}

// ContentBytes : données utiles d'un palier (le dernier morceau est celui du manifeste),
// unité des quotas d'octets (spec §4, §24) : 0 pour le palier 1, 2 Gio pour le plus grand.
func ContentBytes(bucket int) int64 { return int64(bucket-1) * 65536 }

// ValidBucket : b est un palier gratuit (spec §41.2).
func ValidBucket(b int) bool { return validBucket(b) }

// PayloadBytes : données utiles portées par n octets chiffrés reçus (unité des quotas) :
// 64 Kio par morceau chiffré entier, l'en-tête de 48 octets du segment 0 ne compte pas.
// Un reste plus long que l'en-tête (corps mal formé, refusé ensuite) compte pour un morceau :
// un corps refusé n'est jamais gratuit.
func PayloadBytes(n int64) int64 {
	if n <= 0 {
		return 0
	}
	k := n / ChunkCT
	if n%ChunkCT > Header {
		k++
	}
	return k * 65536
}

// TotalSize : taille réservée pour un palier (pièces du salon).
func TotalSize(bucket int) int64 { return totalSize(bucket) }

// SegOffset : position du segment n dans le fichier (pièces du salon).
func SegOffset(bucket, n int) int64 { return segOffset(bucket, n) }

// ValidFill : bourrage [from, to) permis pour segs segments des pièces du salon : vide [k, k)
// avec 0 ≤ k ≤ segs − 1, ou [from, to) avec 1 ≤ from < to ≤ segs − 1, jamais le segment 0
// (en-tête) ni le dernier (manifeste).
func ValidFill(from, to, segs int) bool { return validFill(from, to, segs) }

func validFill(from, to, segs int) bool {
	return from >= 0 && from <= to && to <= segs-1 && (from == to || from >= 1)
}
