package historique

import (
	"database/sql"
	"errors"
	"reflect"
	"strings"
)

// Resume : état du jour et du mois en cours, à l'instant, et périodes de la page. Que des entiers et
// un booléen.
type Resume struct {
	// Jour : jour UTC en cours (minuit, en secondes Unix).
	Jour int64 `json:"jour"`
	// Mois : mois en cours, petits nombres masqués (MinActifs).
	Mois Mois `json:"mois"`
	// Aujourdhui, Hier : totaux du jour UTC en cours et de la veille.
	Aujourdhui Compteurs `json:"aujourdhui"`
	Hier       Compteurs `json:"hier"`
	// Sept, SeptAvant : les 7 derniers jours (aujourd'hui compris) et les 7 d'avant. Pics :
	// plus haut d'un jour ; disque : 0 (sans objet).
	Sept      Compteurs `json:"sept_jours"`
	SeptAvant Compteurs `json:"sept_jours_avant"`
	// JoursDisque, JoursPlafond : jours avant que le disque, ou le plafond de stockage
	// (SHH_STORAGE_MAX), soit plein au rythme des 7 derniers jours. -1 : moins de 7 jours
	// d'historique ; -2 : rien ne se remplit à ce rythme.
	JoursDisque  int64 `json:"jours_disque_restants"`
	JoursPlafond int64 `json:"jours_plafond_restants"`
	// EcritureRatee : la dernière écriture ou relecture de stats.db a échoué.
	EcritureRatee bool `json:"ecriture_ratee"`
	// Erreurs : « Erreurs et problèmes », par catégorie fixe (D42-57).
	Erreurs Erreurs `json:"erreurs"`
}

// Erreur : une catégorie d'« Erreurs et problèmes ». Que des entiers : depuis le démarrage du
// processus, aujourd'hui (jour UTC, repris après un redémarrage), et début de l'heure UTC
// (secondes Unix) du relevé où elle a été vue la dernière fois depuis le démarrage (0 : jamais).
type Erreur struct {
	DepuisDemarrage int64 `json:"depuis_demarrage"`
	Aujourdhui      int64 `json:"aujourdhui"`
	DerniereHeure   int64 `json:"derniere_heure"`
}

// Erreurs : une Erreur par champ « erreur » de Compteurs, même nom JSON (vérifié par
// TestErreursCommeCompteurs).
type Erreurs struct {
	RefusDebit       Erreur `json:"refus_debit"`
	Erreurs5xxCompte Erreur `json:"erreurs_5xx_compte"`
	Erreurs5xxAutres Erreur `json:"erreurs_5xx_autres"`
	ErreursDirect    Erreur `json:"erreurs_direct"`
	Paniques         Erreur `json:"paniques"`
	EntretienRate    Erreur `json:"entretien_rate"`
	VidagesWalRates  Erreur `json:"vidages_wal_rates"`
}

// erreurs : Erreurs au dernier relevé. h.mu tenu.
func (h *Historique) erreurs() Erreurs {
	var e Erreurs
	v := reflect.ValueOf(&e).Elem()
	ty := v.Type()
	for _, f := range champs {
		if !f.erreur {
			continue
		}
		for i := 0; i < ty.NumField(); i++ {
			if ty.Field(i).Tag.Get("json") == f.col {
				v.Field(i).Set(reflect.ValueOf(Erreur{DepuisDemarrage: *h.precedent.champ(f.i),
					Aujourdhui: *h.courant.champ(f.i), DerniereHeure: h.dernieres[f.i]}))
			}
		}
	}
	return e
}

// Resume : relevé en mémoire, puis l'état à cet instant.
func (h *Historique) Resume() Resume {
	h.releveSur(false)
	h.mu.Lock()
	defer h.mu.Unlock()
	f := h.finis
	r := Resume{Jour: h.jour, Mois: masquer(h.mois), Aujourdhui: h.courant, Hier: f.hier, Sept: f.six, SeptAvant: f.septAvant,
		JoursDisque: -1, JoursPlafond: -1, EcritureRatee: h.rate, Erreurs: h.erreurs()}
	cumuler(&r.Sept, h.courant)
	if f.libre7 > 0 {
		r.JoursDisque = restants(h.courant.DisqueLibre, f.libre7-h.courant.DisqueLibre)
		r.JoursPlafond = restants(max(0, h.plafond-h.courant.OctetsUtilises), h.courant.OctetsUtilises-f.utilise7)
	}
	return r
}

// finis : ce que Resume prend des jours finis, relu dans la base au relevé de la minute.
type finis struct {
	hier, six, septAvant Compteurs // la veille ; les 6 jours avant aujourd'hui ; les 7 d'avant
	libre7, utilise7     int64     // disque libre et fichiers il y a 7 jours
}

// periode : cumul des jours finis [debut, fin). h.mu tenu.
func (h *Historique) periode(debut, fin int64) (Compteurs, error) {
	var total Compteurs
	sel := make([]string, len(champs))
	for i, f := range champs {
		switch f.agg {
		case somme:
			sel[i] = "coalesce(sum(" + f.col + "), 0)"
		case maxi:
			sel[i] = "coalesce(max(" + f.col + "), 0)"
		default:
			sel[i] = "0"
		}
	}
	err := h.db.QueryRow(`SELECT `+strings.Join(sel, ", ")+` FROM jours WHERE jour >= ? AND jour < ?`, debut, fin).Scan(cibles(&total)...)
	return total, err
}

// lireFinis : au jour en cours. h.mu tenu (ou Ouvrir).
func (h *Historique) lireFinis() (f finis, err error) {
	j := h.jour
	if f.hier, err = h.ligne(j - jourS); err != nil {
		return f, err
	}
	if f.six, err = h.periode(j-6*jourS, j); err != nil {
		return f, err
	}
	if f.septAvant, err = h.periode(j-13*jourS, j-6*jourS); err != nil {
		return f, err
	}
	err = h.db.QueryRow(`SELECT disque_libre, octets_utilises FROM jours WHERE jour = ?`, j-7*jourS).Scan(&f.libre7, &f.utilise7)
	if errors.Is(err, sql.ErrNoRows) {
		err = nil
	}
	return f, err
}

// restants : jours pour consommer reste au rythme de pris7 octets en 7 jours ; -2 si rien
// n'est pris.
func restants(reste, pris7 int64) int64 {
	if pris7 <= 0 {
		return -2
	}
	return reste * 7 / pris7
}

// Jour : une ligne de l'historique pour la page (jour : minuit UTC en secondes Unix).
type Jour struct {
	Jour int64 `json:"jour"`
	Compteurs
}

// MaxJours : jours finis rendus par Jours ; avec aujourd'hui (Resume), courbes de 7, 30 et 90 jours.
const MaxJours = 89

// Jours : les MaxJours derniers jours finis, du plus ancien à la veille, un par jour : un jour sans
// ligne vaut zéro.
func (h *Historique) Jours() ([]Jour, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	debut := h.jour - MaxJours*jourS
	out := make([]Jour, MaxJours)
	for i := range out {
		out[i].Jour = debut + int64(i)*jourS
	}
	rows, err := h.db.Query(`SELECT jour, `+colonnes()+` FROM jours WHERE jour >= ? AND jour < ?`, debut, h.jour)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var j int64
		var c Compteurs
		if err := rows.Scan(append([]any{&j}, cibles(&c)...)...); err != nil {
			return nil, err
		}
		out[(j-debut)/jourS].Compteurs = c
	}
	return out, rows.Err()
}
