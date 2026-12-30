package historique

import (
	"database/sql"
	"errors"
	"reflect"
	"strings"
	"time"
)

// Mois : totaux d'un mois UTC, gardés sans limite. Que des entiers ≥ 0 ; le nom JSON est aussi celui
// de la colonne.
type Mois struct {
	Mois int64 `json:"mois"` // premier jour, minuit UTC, en secondes Unix
	// Inscriptions, Suppressions : comptes créés ; comptes effacés, quelle qu'en soit la cause.
	Inscriptions int64 `json:"inscriptions"`
	Suppressions int64 `json:"suppressions"`
	// Depots : envois rangés dans une boîte. Le serveur ne distingue pas un message d'un accusé, d'une
	// réaction ou d'un leurre.
	Depots           int64 `json:"depots"`
	OctetsRecus      int64 `json:"octets_recus"`
	IdentifiantsTurn int64 `json:"identifiants_turn"`
	// Comptes : au dernier relevé du mois.
	Comptes int64 `json:"comptes"`
	// Actifs : comptes dont le dernier usage est de ce mois, au plus haut du mois : le nombre baisse quand
	// un compte est effacé, ou revient le mois d'après. Compté sur vu_mois, rien de plus n'est gardé.
	Actifs int64 `json:"actifs"`
}

// MinActifs : en dessous, ni les actifs ni les dépôts d'un mois ne sont rendus (-1).
const MinActifs = 10

func moisDe(j int64) int64 {
	t := time.Unix(j, 0).UTC()
	return time.Date(t.Year(), t.Month(), 1, 0, 0, 0, 0, time.UTC).Unix()
}

var colonnesMois = func() (out []string) {
	for _, f := range reflect.VisibleFields(reflect.TypeOf(Mois{})) {
		out = append(out, f.Tag.Get("json"))
	}
	return out
}()

func schemaMois() string {
	cols := []string{`mois INTEGER PRIMARY KEY CHECK(typeof(mois)='integer' AND mois >= 0 AND strftime('%d%H%M%S', mois, 'unixepoch')='01000000')`}
	for _, c := range colonnesMois[1:] {
		cols = append(cols, colonne(c))
	}
	return "CREATE TABLE IF NOT EXISTS mois(" + strings.Join(cols, ",\n  ") + ") WITHOUT ROWID"
}

func (m *Mois) champs() []any {
	return []any{&m.Mois, &m.Inscriptions, &m.Suppressions, &m.Depots, &m.OctetsRecus, &m.IdentifiantsTurn, &m.Comptes, &m.Actifs}
}

// ouvrirMois : mois du jour en cours, repris de la base. h.mu tenu (ou Ouvrir).
func (h *Historique) ouvrirMois() error {
	m := Mois{Mois: moisDe(h.jour)}
	h.moisEcrit = Mois{}
	err := h.db.QueryRow(`SELECT `+strings.Join(colonnesMois, ", ")+` FROM mois WHERE mois=?`, m.Mois).Scan(m.champs()...)
	if errors.Is(err, sql.ErrNoRows) {
		err = nil
	} else if err == nil {
		h.moisEcrit = m
	}
	h.mois = m
	return err
}

// ajouterMois : relevé lu ajouté au mois en cours. h.mu tenu.
func (h *Historique) ajouterMois(lu Mois) {
	m, p := &h.mois, h.moisPrecedent
	m.Inscriptions += max(0, lu.Inscriptions-p.Inscriptions)
	m.Suppressions += max(0, lu.Suppressions-p.Suppressions)
	m.Depots += max(0, lu.Depots-p.Depots)
	m.OctetsRecus += max(0, lu.OctetsRecus-p.OctetsRecus)
	m.IdentifiantsTurn += max(0, lu.IdentifiantsTurn-p.IdentifiantsTurn)
	if lu.Comptes >= 0 {
		m.Comptes = lu.Comptes
	}
	m.Actifs = max(m.Actifs, lu.Actifs)
	h.moisPrecedent = lu
}

// ecrireMois : mois en cours en base, s'il a changé. h.mu tenu.
func (h *Historique) ecrireMois() error {
	if h.mois == h.moisEcrit {
		return nil
	}
	_, err := h.db.Exec(`INSERT OR REPLACE INTO mois(`+strings.Join(colonnesMois, ", ")+`) VALUES(?`+
		strings.Repeat(",?", len(colonnesMois)-1)+`)`, h.mois.champs()...)
	if err == nil {
		h.moisEcrit = h.mois
	}
	return err
}

// Mois : tous les mois finis, du plus ancien au dernier, petits nombres masqués.
func (h *Historique) Mois() ([]Mois, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	rows, err := h.db.Query(`SELECT `+strings.Join(colonnesMois, ", ")+` FROM mois WHERE mois < ? ORDER BY mois`, h.mois.Mois)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Mois{}
	for rows.Next() {
		var m Mois
		if err := rows.Scan(m.champs()...); err != nil {
			return nil, err
		}
		out = append(out, masquer(m))
	}
	return out, rows.Err()
}

// masquer : sous MinActifs comptes actifs, ni leur nombre ni les dépôts (un dépôt sans actif connu :
// téléphone resté ouvert depuis le mois d'avant).
func masquer(m Mois) Mois {
	if m.Actifs < MinActifs && (m.Actifs > 0 || m.Depots > 0) {
		m.Actifs, m.Depots = -1, -1
	}
	return m
}
