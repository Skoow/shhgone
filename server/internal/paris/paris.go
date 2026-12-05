// Package paris : le jour du service est le jour civil de Paris (Europe/Paris, heure d'été
// comprise ; point 14 des demandes du propriétaire du 4 décembre). Les compteurs « du jour »
// (partages, octets, créations de salons, jetons émis, comptes créés…) se remettent à zéro à
// minuit à Paris, pas à minuit UTC.
//
// La base des fuseaux est embarquée dans le binaire (time/tzdata) : l'image Docker minimale
// n'a pas de /usr/share/zoneinfo. Minuit à Paris ne tombe jamais dans un changement d'heure
// (ils ont lieu à 2 h et 3 h), mais un jour de Paris dure 23 h (dernier dimanche de mars) ou
// 25 h (dernier dimanche d'octobre) : jamais 86 400 s fixes.
package paris

import (
	"time"
	_ "time/tzdata" // base des fuseaux embarquée (image sans zoneinfo)
)

// Lieu : fuseau Europe/Paris.
var Lieu = charger()

func charger() *time.Location {
	l, err := time.LoadLocation("Europe/Paris")
	if err != nil {
		panic("paris : fuseau Europe/Paris introuvable : " + err.Error()) // impossible avec time/tzdata
	}
	return l
}

const jourS = 86400

// Jour : numéro du jour civil de Paris de t (jours depuis le 1er janvier 1970).
func Jour(t time.Time) int64 { return Etiquette(t) / jourS }

// Etiquette : le jour civil de Paris de t, écrit comme minuit UTC de la même date (secondes
// Unix, multiple de 86 400). Deux jours consécutifs diffèrent de 86 400, et
// time.Unix(e, 0).UTC().Format("2006-01-02") donne la date de Paris. Ce n'est PAS l'instant du
// minuit de Paris (Minuit le donne) : ne jamais comparer une étiquette à un instant.
func Etiquette(t time.Time) int64 {
	y, m, d := t.In(Lieu).Date()
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC).Unix()
}

// Minuit : instant du minuit de Paris qui ouvre le jour d'étiquette e.
func Minuit(e int64) time.Time {
	y, m, d := time.Unix(e, 0).UTC().Date()
	return time.Date(y, m, d, 0, 0, 0, 0, Lieu)
}

// ProchainMinuit : instant du prochain minuit de Paris, strictement après t.
func ProchainMinuit(t time.Time) time.Time {
	y, m, d := t.In(Lieu).Date()
	return time.Date(y, m, d+1, 0, 0, 0, 0, Lieu)
}

// JusquaMinuit : délai de t au prochain minuit de Paris (> 0).
func JusquaMinuit(t time.Time) time.Duration { return ProchainMinuit(t).Sub(t) }
