package paiement

import "strconv"

// Montants et identifiants échangés avec le prestataire (repris de l'ancien prestataire
// NOWPayments, retiré le 1er décembre 2026, D42-52 ; montants lus : centimesExacts, oxapay.go).

// euros : centimes → « 70.00 ».
func euros(c int64) string {
	return strconv.FormatInt(c/100, 10) + "." + string([]byte{byte('0' + c%100/10), byte('0' + c%10)})
}

// avecCommande : commande lue dans une métadonnée (32 hexadécimaux), sinon rien.
func avecCommande(ev *Evenement, s string) {
	if c, ok := CommandeDe(s); ok {
		ev.Commande, ev.AvecCommande = c, true
	}
}
