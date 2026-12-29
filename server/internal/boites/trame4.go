package boites

// TailleTrame : la plus grande trame SHC4, « SHC4 » ‖ drapeaux ‖ nonce (24) ‖ chiffré (conception de
// la messagerie §8 ; engine/salon/src/trame4.rs).
const TailleTrame = 4140

// tailles : par palier (bits 1-2 des drapeaux).
var tailles = [4]int{TailleTrame, 512, 1024, 2048}

// couper : première trame de p, d'après la taille qu'elle annonce, et le reste ; faux si p est trop
// court.
func couper(p []byte) (trame, reste []byte, ok bool) {
	if len(p) < 5 {
		return nil, nil, false
	}
	n := tailles[p[4]>>1&3]
	if len(p) < n {
		return nil, nil, false
	}
	return p[:n:n], p[n:], true
}

// poids : octets de ts.
func poids(ts [][]byte) (n int64) {
	for _, t := range ts {
		n += int64(len(t))
	}
	return n
}

// LireEnTete4 : seule la partie en clair d'une trame SHC4, le bit volatil (bit 0 des drapeaux),
// et son palier (bits 1 et 2 ; bits 3 à 7 à zéro) ; le minuteur est scellé (décision 7 du plan de l'étape 2). Mêmes refus que
// lire_en_tete4 du moteur : taille, marque, bit réservé (ErrRequete).
func LireEnTete4(t []byte) (volatil bool, err error) {
	if len(t) < 5 || string(t[:4]) != "SHC4" || t[4] > 7 || len(t) != tailles[t[4]>>1&3] {
		return false, ErrRequete
	}
	return t[4]&1 == 1, nil
}
