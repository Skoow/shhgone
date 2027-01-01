package adminui

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"time"

	"github.com/skoow/shhdrop/server/internal/annuaire"
	"github.com/skoow/shhdrop/server/internal/compte"
)

// Comptes et bannissements (conception du compte §21.14). Rien qui désigne une personne : ni
// adresse, ni empreinte, ni h, ni pseudo rendu. Tout passe par le corps JSON des requêtes, jamais
// par l'URL.

// Comptes : crochets du compte (SHH_COMPTES=1 ; nil sinon : routes refusées comme inconnues).
// Le tampon du pseudo est effacé au retour : les crochets n'en gardent aucune copie. Bannissement
// (D42-60, D42-167) : le compte est bloqué 7 jours, puis effacé ; l'entrée « B-… » se lève à la main.
type Comptes struct {
	Agregats func() (compte.AgregatsComptes, error)
	Liste    func(page int) ([]compte.BanVue, int, error)
	Trouver  func(id string) (compte.BanVue, error)
	Lever    func(id string) (avant compte.BanVue, err error)
	// Bannir : le compte de ce pseudo principal exact (compte.CompteDe : jamais un pseudo proche).
	Bannir func(pseudo []byte, motif uint8) (compte.BanVue, error)
}

// maxCorps : corps JSON d'une requête des comptes.
const maxCorps = 8 << 10

func (a *admin) now() time.Time {
	if a.c.Now != nil {
		return a.c.Now()
	}
	return time.Now()
}

// lireJSON : corps lu dans UN tampon de taille fixe (effacé par l'appelant via le retour),
// décodé strictement (champ inconnu, valeur de trop, type faux : refus).
func lireJSON(r *http.Request, v any) (tampon []byte, ok bool) {
	tampon = make([]byte, maxCorps+1)
	n, err := io.ReadFull(r.Body, tampon)
	if (err != nil && !errors.Is(err, io.EOF) && !errors.Is(err, io.ErrUnexpectedEOF)) || n > maxCorps {
		return tampon, false
	}
	d := json.NewDecoder(bytes.NewReader(tampon[:n]))
	d.DisallowUnknownFields()
	if d.Decode(v) != nil || d.More() {
		return tampon, false
	}
	return tampon, true
}

// brut : contenu d'une chaîne JSON sans échappement (un pseudo n'en a pas
// besoin) ni caractère de contrôle, en octets (sous-tranche de m, effacée avec lui) ; nil si
// absente ou d'une autre forme.
func brut(m json.RawMessage) ([]byte, bool) {
	if m == nil {
		return nil, true
	}
	if len(m) < 3 || m[0] != '"' || m[len(m)-1] != '"' {
		return nil, false
	}
	s := m[1 : len(m)-1]
	for _, c := range s {
		if c == '\\' || c == '"' || c < 0x20 {
			return nil, false
		}
	}
	return s, true
}

func motifOK(m uint8) bool { return m >= 1 && m <= 10 }

// erreurAction : réponse d'une action refusée ou échouée. « Introuvable » répond 200 : un
// 404 se confondrait avec le refus uniforme, qui fait oublier le jeton à la page.
func erreurAction(w http.ResponseWriter, err error) {
	var lim compte.ErrLimit
	switch {
	case errors.Is(err, compte.ErrRequete):
		write(w, http.StatusBadRequest, []byte(`{"error":"bad_request"}`))
	case errors.Is(err, compte.ErrEtape):
		write(w, http.StatusOK, []byte(`{"introuvable":true}`))
	case errors.As(err, &lim):
		write(w, http.StatusTooManyRequests, []byte(`{"error":"limit"}`))
	default:
		write(w, http.StatusInternalServerError, []byte(`{"error":"internal"}`))
	}
}

func requeteFausse(w http.ResponseWriter) {
	write(w, http.StatusBadRequest, []byte(`{"error":"bad_request"}`))
}

// bannisListe : { page }, ou { id } pour un seul numéro, avec son dossier de signalements s'il y en a un (dans le corps : aucun
// paramètre d'URL n'est accepté).
func (a *admin) bannisListe(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Page int    `json:"page"`
		ID   string `json:"id"`
	}
	tampon, ok := lireJSON(r, &q)
	clear(tampon)
	if !ok {
		requeteFausse(w)
		return
	}
	var l []compte.BanVue
	var tot int
	var dossier *annuaire.Personne
	var err error
	if q.ID != "" {
		l, tot = make([]compte.BanVue, 1), 1
		l[0], err = a.c.Comptes.Trouver(q.ID)
		if err == nil && a.c.Moderation != nil {
			dossier, err = a.c.Moderation.DuBan(q.ID)
		}
	} else {
		l, tot, err = a.c.Comptes.Liste(q.Page)
	}
	if err != nil {
		erreurAction(w, err)
		return
	}
	writeJSON(w, struct {
		Bannis  []compte.BanVue    `json:"bannis"`
		Total   int                `json:"total"`
		Page    int                `json:"page"`
		ParPage int                `json:"par_page"`
		Dossier *annuaire.Personne `json:"dossier,omitempty"`
	}{l, tot, q.Page, 50, dossier})
}

// bannisAction : { id, action: "lever" } (seule action, D42-60) ; rend
// l'état d'avant (la ligne est effacée).
func (a *admin) bannisAction(w http.ResponseWriter, r *http.Request) {
	var q struct {
		ID     string `json:"id"`
		Action string `json:"action"`
	}
	tampon, ok := lireJSON(r, &q)
	clear(tampon)
	if !ok || q.Action != "lever" {
		requeteFausse(w)
		return
	}
	avant, err := a.c.Comptes.Lever(q.ID)
	if err != nil {
		erreurAction(w, err)
		return
	}
	writeJSON(w, struct {
		Avant compte.BanVue `json:"avant"`
	}{avant})
}

// bannir : { pseudo, motif }. Limite : le tampon et q.Pseudo sont effacés, pas la copie que garde
// le décodeur JSON jusqu'au passage du ramasse-miettes.
func (a *admin) bannir(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Pseudo json.RawMessage `json:"pseudo"`
		Motif  uint8           `json:"motif"`
	}
	tampon, ok := lireJSON(r, &q)
	defer clear(tampon)
	defer clear(q.Pseudo)
	p, okP := brut(q.Pseudo)
	if !ok || !okP || p == nil || !motifOK(q.Motif) {
		requeteFausse(w)
		return
	}
	b, err := a.c.Comptes.Bannir(p, q.Motif)
	if err != nil {
		erreurAction(w, err)
		return
	}
	writeJSON(w, struct {
		Ban compte.BanVue `json:"ban"`
	}{b})
}
