package paiement

import (
	"strconv"
	"strings"
)

// Montants et identifiants lus chez un prestataire (repris de l'ancien paypal.go et stripe.go,
// retirés le 1er décembre 2026, D42-44).

// euros : centimes → « 70.00 ».
func euros(c int64) string {
	return strconv.FormatInt(c/100, 10) + "." + string([]byte{byte('0' + c%100/10), byte('0' + c%10)})
}

// centimes : « 70.00 » (ou « 70 », « 70.5 ») → 7000 ; -1 si illisible.
func centimes(s string) int64 {
	ent, dec, avec := strings.Cut(s, ".")
	if !chiffres(ent) && ent != "0" || avec && (len(dec) < 1 || len(dec) > 2) {
		return -1
	}
	for i := 0; i < len(dec); i++ {
		if dec[i] < '0' || dec[i] > '9' {
			return -1
		}
	}
	n, err := strconv.ParseInt(ent, 10, 64)
	if err != nil {
		return -1
	}
	if len(dec) == 1 {
		dec += "0"
	}
	d := int64(0)
	if dec != "" {
		d, _ = strconv.ParseInt(dec, 10, 64)
	}
	return n*100 + d
}

// chiffres : entier décimal canonique (sans signe ni zéro initial), 1 à 12 chiffres.
func chiffres(s string) bool {
	if s == "" || len(s) > 12 || (len(s) > 1 && s[0] == '0') {
		return false
	}
	for i := 0; i < len(s); i++ {
		if s[i] < '0' || s[i] > '9' {
			return false
		}
	}
	return true
}

// avecCommande : commande lue dans une métadonnée (32 hexadécimaux), sinon rien.
func avecCommande(ev *Evenement, s string) {
	if c, ok := CommandeDe(s); ok {
		ev.Commande, ev.AvecCommande = c, true
	}
}
