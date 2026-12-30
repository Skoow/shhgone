// Package segments : découpage des fichiers chiffrés de bout en bout en segments de transport, et
// lectures en cours qu'on peut couper. Format commun à la messagerie, aux partages et aux salons.
package segments

import "errors"

// Refus communs (traduits en codes par l'API).
var (
	ErrNotFound   = errors.New("introuvable")
	ErrBadRequest = errors.New("requête invalide")
	// ErrBudget : budget d'octets du fichier épuisé (ReadBudget pour une lecture).
	ErrBudget = errors.New("budget d'octets épuisé")
)

// Dimensions du paquet chiffré, miroir exact du code TypeScript (spec §7.3).
const (
	ChunkCT   = 65552 // morceau chiffré : 64 Kio + tag GCM
	Header    = 48    // en-tête en clair, dans le segment 0
	SegChunks = 64    // morceaux par segment de transport
)

// SegmentCount = ceil(bucket / 64).
func SegmentCount(bucket int) int { return (bucket + SegChunks - 1) / SegChunks }

// SegmentSize : taille exacte du segment n (l'en-tête est dans le segment 0).
func SegmentSize(bucket, n int) int {
	chunks := min(SegChunks, bucket-n*SegChunks)
	size := chunks * ChunkCT
	if n == 0 {
		size += Header
	}
	return size
}

// SegOffset : position du segment n dans le fichier (somme des segments précédents).
func SegOffset(bucket, n int) int64 {
	if n == 0 {
		return 0
	}
	return Header + int64(n)*SegChunks*ChunkCT
}

// TotalSize : taille du fichier chiffré.
// int64 : 2 148 073 536 octets pour le palier de 2 Gio dépassent un int de 32 bits.
func TotalSize(bucket int) int64 { return Header + int64(bucket)*ChunkCT }

// ReadBudget : octets qu'une ouverture (un jeton de téléchargement, ou un
// lecteur d'un fichier de la messagerie) peut lire au total.
// Paquet v2 (spec §29.3) : une ouverture complète lit le segment 0 (en-tête, avant
// l'enveloppe), le dernier segment (manifeste), puis les segments des éléments, dont à
// nouveau le segment 0 ; le bourrage n'est jamais lu. Budget = une ouverture complète
// (fichier + segment 0 + dernier segment) plus un nouvel essai de chaque segment
// (fichier), soit 2 × fichier chiffré + segment 0 + dernier segment.
// Sans borne, un jeton relirait le partage pendant 6 h.
func ReadBudget(bucket int) int64 {
	return 2*TotalSize(bucket) + int64(SegmentSize(bucket, 0)) + int64(SegmentSize(bucket, SegmentCount(bucket)-1))
}
