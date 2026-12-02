package historique

import (
	"reflect"
	"strings"
	"time"
)

// Resume : accueil du tableau de bord, recalculé à chaque relevé (une fois par minute) : la
// page le lit sans toucher à la base, et un événement n'y est jamais daté à mieux que la minute.
// Que des entiers et un booléen.
type Resume struct {
	// Aujourdhui, Hier : totaux du jour UTC en cours (au dernier relevé) et de la veille.
	Aujourdhui Compteurs `json:"aujourdhui"`
	Hier       Compteurs `json:"hier"`
	// Sept, SeptAvant : les 7 derniers jours (aujourd'hui compris) et les 7 d'avant. Pics et
	// expéditeurs : plus haut d'un jour ; disque : 0 (sans objet).
	Sept      Compteurs `json:"sept_jours"`
	SeptAvant Compteurs `json:"sept_jours_avant"`
	// Chiffre d'affaires ESTIMÉ, en centimes d'euro (CAEstime) : aujourd'hui, mois UTC en
	// cours, et tout l'historique gardé (Garde jours au plus).
	CAJour  int64 `json:"ca_estime_jour"`
	CAMois  int64 `json:"ca_estime_mois"`
	CATotal int64 `json:"ca_estime_total"`
	// JoursGardes : jours présents en base (aujourd'hui compris).
	JoursGardes int64 `json:"jours_gardes"`
	// JoursDisque, JoursPlafond : jours avant que le disque, ou le plafond de stockage
	// (SHH_STORAGE_MAX), soit plein au rythme des 7 derniers jours. -1 : moins de 7 jours
	// d'historique ; -2 : rien ne se remplit à ce rythme.
	JoursDisque  int64 `json:"jours_disque_restants"`
	JoursPlafond int64 `json:"jours_plafond_restants"`
	// EcritureRatee : le dernier relevé n'a pas pu écrire ou relire stats.db.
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
	RefusDebit              Erreur `json:"refus_debit"`
	RefusSortie             Erreur `json:"refus_sortie"`
	Erreurs5xxPartages      Erreur `json:"erreurs_5xx_partages"`
	Erreurs5xxSalons        Erreur `json:"erreurs_5xx_salons"`
	Erreurs5xxCompte        Erreur `json:"erreurs_5xx_compte"`
	Erreurs5xxPaiement      Erreur `json:"erreurs_5xx_paiement"`
	Erreurs5xxAutres        Erreur `json:"erreurs_5xx_autres"`
	Paniques                Erreur `json:"paniques"`
	EntretienRate           Erreur `json:"entretien_rate"`
	VidagesWalRates         Erreur `json:"vidages_wal_rates"`
	NettoyagesRates         Erreur `json:"nettoyages_rates"`
	PersistanceRatee        Erreur `json:"persistance_ratee"`
	WebSocketErreurs        Erreur `json:"websocket_erreurs"`
	PaiementWebhooksRefuses Erreur `json:"paiement_webhooks_refuses"`
	PaiementAnomalies       Erreur `json:"paiement_anomalies"`
	PaiementRelectures      Erreur `json:"paiement_relectures_refusees"`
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

// Resume : la valeur du dernier relevé.
func (h *Historique) Resume() Resume {
	h.mu.Lock()
	defer h.mu.Unlock()
	r := h.resume
	r.EcritureRatee = h.rate
	r.Erreurs = h.erreurs()
	return r
}

// periode : cumul des jours [debut, fin) ; le jour en cours vient de la mémoire. h.mu tenu.
func (h *Historique) periode(debut, fin int64) (Compteurs, error) {
	var total Compteurs
	sel := make([]string, len(champs))
	for i, f := range champs {
		switch f.agg {
		case somme:
			sel[i] = "coalesce(sum(" + f.col + "), 0)"
		case maxi, duJour:
			sel[i] = "coalesce(max(" + f.col + "), 0)"
		default:
			sel[i] = "0"
		}
	}
	err := h.db.QueryRow(`SELECT `+strings.Join(sel, ", ")+` FROM jours WHERE jour >= ? AND jour < ? AND jour != ?`,
		debut, fin, h.jour).Scan(cibles(&total)...)
	if err != nil {
		return Compteurs{}, err
	}
	if h.jour >= debut && h.jour < fin {
		cumuler(&total, h.courant)
	}
	return total, nil
}

// calculer : le résumé, au jour en cours. h.mu tenu (ou Ouvrir).
func (h *Historique) calculer() (Resume, error) {
	j := h.jour
	r := Resume{Aujourdhui: h.courant}
	var err error
	if r.Hier, err = h.ligne(j - jourS); err != nil {
		return Resume{}, err
	}
	if r.Sept, err = h.periode(j-6*jourS, j+jourS); err != nil {
		return Resume{}, err
	}
	if r.SeptAvant, err = h.periode(j-13*jourS, j-6*jourS); err != nil {
		return Resume{}, err
	}
	t := time.Unix(j, 0).UTC()
	debutMois := time.Date(t.Year(), t.Month(), 1, 0, 0, 0, 0, time.UTC).Unix()
	mois, err := h.periode(debutMois, j+jourS)
	if err != nil {
		return Resume{}, err
	}
	tout, err := h.periode(0, j+jourS)
	if err != nil {
		return Resume{}, err
	}
	r.CAJour, r.CAMois, r.CATotal = CAEstime(h.courant), CAEstime(mois), CAEstime(tout)
	if err := h.db.QueryRow(`SELECT count(*) FROM jours WHERE jour != ?`, j).Scan(&r.JoursGardes); err != nil {
		return Resume{}, err
	}
	r.JoursGardes++ // aujourd'hui, en mémoire
	r.JoursDisque, r.JoursPlafond = -1, -1
	var libre7, utilise7 int64
	err = h.db.QueryRow(`SELECT disque_libre, octets_utilises FROM jours WHERE jour = ?`, j-7*jourS).Scan(&libre7, &utilise7)
	if err == nil && libre7 > 0 {
		r.JoursDisque = restants(h.courant.DisqueLibre, libre7-h.courant.DisqueLibre)
		r.JoursPlafond = restants(max(0, h.plafond-h.courant.OctetsUtilises), h.courant.OctetsUtilises-utilise7)
	}
	return r, nil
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
	// CAEstime : chiffre d'affaires estimé du jour, en centimes (CAEstime).
	CAEstime int64 `json:"ca_estime"`
}

// MaxJours : jours rendus au plus par Jours (courbes de 7, 30 et 90 jours).
const MaxJours = 90

// Jours : les n derniers jours (aujourd'hui compris, n ≤ MaxJours), du plus ancien au plus
// récent, un par jour : un jour sans ligne vaut zéro. Le jour en cours est celui du dernier
// relevé.
func (h *Historique) Jours(n int) ([]Jour, error) {
	n = min(max(n, 1), MaxJours)
	h.mu.Lock()
	defer h.mu.Unlock()
	debut := h.jour - int64(n-1)*jourS
	out := make([]Jour, n)
	for i := range out {
		out[i].Jour = debut + int64(i)*jourS
	}
	rows, err := h.db.Query(`SELECT jour, `+colonnes()+` FROM jours WHERE jour >= ? AND jour < ? ORDER BY jour`, debut, h.jour)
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
	if err := rows.Err(); err != nil {
		return nil, err
	}
	out[n-1].Compteurs = h.courant
	for i := range out {
		out[i].CAEstime = CAEstime(out[i].Compteurs)
	}
	return out, nil
}
