package boites

// TailleTrame : une trame SHC4, « SHC4 » ‖ drapeaux ‖ nonce (24) ‖ chiffré (conception de la
// messagerie §8 ; engine/salon/src/trame4.rs).
const TailleTrame = 4140

// LireEnTete4 : seule la partie en clair d'une trame SHC4, le bit volatil (bit 0 des drapeaux,
// bits 1 à 7 à zéro) ; le minuteur est scellé (décision 7 du plan de l'étape 2). Mêmes refus que
// lire_en_tete4 du moteur : taille, marque, bit réservé (ErrRequete).
func LireEnTete4(t []byte) (volatil bool, err error) {
	if len(t) != TailleTrame || string(t[:4]) != "SHC4" || t[4]&^1 != 0 {
		return false, ErrRequete
	}
	return t[4] == 1, nil
}
