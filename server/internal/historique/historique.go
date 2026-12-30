// Package historique : totaux quotidiens anonymes du service, pour le tableau de bord
// d'administration (décision du propriétaire du 2 décembre 2026, D42-57 ; conception
// docs/conception/specs/2026-11-13-tableau-de-bord-admin-design.md, « Historique quotidien »).
//
// Règles, vérifiées par les tests :
//   - une base à part, stats.db, dans SHH_DATA_DIR, ouverte seulement avec le tableau de bord
//     (SHH_ADMIN_LISTEN) ; deux tables, jours et mois : une ligne par jour ou par mois UTC (son début, en
//     secondes Unix), que des colonnes INTEGER ≥ 0. Aucun identifiant, aucune adresse, aucun pseudo,
//     aucun contenu, aucune heure : rien qui relie une personne ou une conversation ;
//   - les compteurs du processus (internal/usage et les autres, lus par Config.Lire) sont
//     relevés une fois par minute et à minuit UTC ; leur différence avec le relevé précédent
//     s'ajoute au jour en cours. La ligne du jour n'est écrite qu'à ce relevé, et seulement si
//     elle a changé : jamais une écriture par requête, ni parce que la page est ouverte ;
//   - page ouverte : chaque lecture de l'état (Resume) relève aussi, en mémoire seulement ;
//   - au redémarrage, la journée en cours reprend ses totaux depuis la base (les compteurs du
//     processus repartent de zéro : la différence reste juste) ;
//   - jours : gardés Garde jours (aujourd'hui compris), puis effacés (à l'ouverture et à chaque jour) ;
//     mois (mois.go) : gardés sans limite, pour comparer les années ;
//   - dates du fichier effacées par l'entretien (janitor.brouillerDates) ;
//   - le tableau de bord est un plus : une erreur ici ne coupe jamais le service.
//
// Ce que la base dit, et pas plus : l'activité totale de chaque jour (octets,
// inscriptions, erreurs…). Avec très peu d'utilisateurs, un total d'un jour peut correspondre à
// une seule personne ; le jour d'une inscription est déjà dans comptes.db (cree_jour).
package historique

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"reflect"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/skoow/shhdrop/server/internal/store"
)

// Garde : jours gardés, aujourd'hui compris (décision du 2 décembre : 400 jours).
const Garde = 400

// Version : PRAGMA user_version de stats.db (1 : celle de la 1.0.7, jamais reprise, D42-221).
const Version = 2

const jourS = 86400

// Compteurs : totaux d'un jour UTC. Que des entiers ≥ 0. Le nom JSON est aussi le nom de la
// colonne de stats.db. agg : comment un relevé s'ajoute au jour, et comment des jours se
// cumulent sur une période :
//   - somme : différence de deux relevés d'un compteur du processus, ajoutée ; somme sur une
//     période ;
//   - max : plus haut atteint dans la fenêtre du relevé (pics) ; plus haut de la période ;
//   - dernier : valeur à l'instant du relevé (disque) ; sans objet sur une période (0).
type Compteurs struct {
	// Fichiers chiffrés de la messagerie reçus et servis.
	OctetsRecus  int64 `json:"octets_recus" agg:"somme"`
	OctetsServis int64 `json:"octets_servis" agg:"somme"`
	// Inscriptions : comptes créés (SHH_COMPTES=1, sinon 0).
	Inscriptions int64 `json:"inscriptions" agg:"somme"`
	// Erreurs et problèmes (D42-57), catégories fixes, tag erreur : dernière heure d'apparition
	// suivie en mémoire (Erreurs). Refus de la limite de débit (429).
	RefusDebit int64 `json:"refus_debit" agg:"somme" erreur:"oui"`
	// Réponses 5xx de l'API par groupe de routes (usage.Groupe*).
	Erreurs5xxCompte int64 `json:"erreurs_5xx_compte" agg:"somme" erreur:"oui"`
	Erreurs5xxAutres int64 `json:"erreurs_5xx_autres" agg:"somme" erreur:"oui"`
	// Connexions des téléphones coupées par une erreur du serveur (boites.Pannes).
	ErreursDirect int64 `json:"erreurs_direct" agg:"somme" erreur:"oui"`
	// Paniques récupérées : gestionnaires de l'API, entretien.
	Paniques int64 `json:"paniques" agg:"somme" erreur:"oui"`
	// Tours d'entretien ratés (janitor).
	EntretienRate int64 `json:"entretien_rate" agg:"somme" erreur:"oui"`
	// Vidages du WAL ratés (base tenue par un autre programme).
	VidagesWalRates int64 `json:"vidages_wal_rates" agg:"somme" erreur:"oui"`
	// Pics d'envois et de lectures de segments simultanés.
	PicEnvois   int64 `json:"pic_envois" agg:"max"`
	PicLectures int64 `json:"pic_lectures" agg:"max"`
	// Disque libre et octets des fichiers de la messagerie, au dernier relevé du jour : rythme
	// de remplissage, jours restants.
	DisqueLibre    int64 `json:"disque_libre" agg:"dernier"`
	OctetsUtilises int64 `json:"octets_utilises" agg:"dernier"`
}

type agg uint8

const (
	somme agg = iota
	maxi
	dernier
)

type champ struct {
	col    string
	i      int
	agg    agg
	erreur bool // catégorie d'« Erreurs et problèmes » (dernière heure suivie)
}

// champs : colonnes de Compteurs, dans l'ordre de la structure.
var champs = func() []champ {
	ty := reflect.TypeOf(Compteurs{})
	var out []champ
	for i := 0; i < ty.NumField(); i++ {
		f := ty.Field(i)
		if f.Type.Kind() != reflect.Int64 {
			panic("historique : champ non entier " + f.Name)
		}
		c := champ{col: f.Tag.Get("json"), i: i, erreur: f.Tag.Get("erreur") == "oui"}
		if c.erreur && f.Tag.Get("agg") != "somme" {
			panic("historique : erreur non additive " + f.Name)
		}
		switch f.Tag.Get("agg") {
		case "somme":
		case "max":
			c.agg = maxi
		case "dernier":
			c.agg = dernier
		default:
			panic("historique : agrégation inconnue " + f.Name)
		}
		out = append(out, c)
	}
	return out
}()

func (c *Compteurs) champ(i int) *int64 {
	return reflect.ValueOf(c).Elem().Field(i).Addr().Interface().(*int64)
}

// cumuler : b (jour suivant ou même période) ajouté à a, selon l'agrégation sur une période.
func cumuler(a *Compteurs, b Compteurs) {
	for _, f := range champs {
		pa, vb := a.champ(f.i), *b.champ(f.i)
		switch f.agg {
		case somme:
			*pa += vb
		case maxi:
			*pa = max(*pa, vb)
		case dernier:
			*pa = 0
		}
	}
}

// Config de l'historique.
type Config struct {
	// Chemin : stats.db (absolu, sans « ? », « # » ni « % » : SHH_DATA_DIR vérifié par config).
	Chemin string
	Now    func() time.Time
	// Lire : relevé des compteurs du processus. Champs « somme » : totaux depuis le démarrage
	// (monotones) ; « max » : plus haut depuis le relevé précédent ; « dernier » :
	// valeur à l'instant. Mois : totaux depuis le démarrage, comptes et actifs à l'instant (négatifs :
	// illisibles). Appelé une fois par minute, et à chaque lecture de la page.
	Lire func() (Compteurs, Mois)
	// Plafond : SHH_STORAGE_MAX moins la part de la messagerie (jours avant le plafond).
	Plafond int64
}

// Historique : totaux quotidiens en base et jour en cours en mémoire.
type Historique struct {
	db      *sql.DB
	now     func() time.Time
	lire    func() (Compteurs, Mois)
	plafond int64

	mu                             sync.Mutex
	jour                           int64     // jour en cours (minuit UTC)
	courant                        Compteurs // ses totaux (repris de la base à l'ouverture)
	ecrit                          Compteurs // ce que la base a pour ce jour
	precedent                      Compteurs // relevé précédent (zéro : démarrage du processus)
	mois, moisEcrit, moisPrecedent Mois      // mois en cours : en mémoire, en base, relevé précédent
	finis                          finis     // jours finis du résumé
	rate                           bool      // dernière écriture ou lecture ratée
	// dernieres : pour chaque champ « erreur » (indice de champ), début de l'heure UTC (secondes
	// Unix) du dernier relevé qui l'a vu monter, depuis le démarrage ; 0 : jamais. En mémoire
	// seulement, à l'heure près.
	dernieres [64]int64
}

func jourDe(t time.Time) int64 { return t.Unix() / jourS * jourS }

// schema : table jours, colonnes de Compteurs (toutes INTEGER ≥ 0).
func schema() string {
	var b strings.Builder
	b.WriteString(`CREATE TABLE jours(
  jour INTEGER PRIMARY KEY CHECK(typeof(jour)='integer' AND jour >= 0 AND jour % 86400 = 0)`)
	for _, f := range champs {
		b.WriteString(",\n  " + colonne(f.col))
	}
	b.WriteString(") WITHOUT ROWID")
	return b.String()
}

func colonne(c string) string {
	return fmt.Sprintf("%s INTEGER NOT NULL DEFAULT 0 CHECK(typeof(%s)='integer' AND %s >= 0)", c, c, c)
}

// Ouvrir ouvre (ou crée, en 0600) stats.db, ajoute les colonnes qui manquent (compteur ajouté
// par une version plus récente du code : DEFAULT 0 pour les jours d'avant), efface les jours
// trop vieux et reprend la journée en cours.
func Ouvrir(c Config) (*Historique, error) {
	if c.Chemin == "" || c.Now == nil || c.Lire == nil {
		return nil, errors.New("historique : configuration incomplète")
	}
	db, err := store.Ouvrir(c.Chemin, Version, schema())
	if err != nil {
		return nil, err
	}
	h := &Historique{db: db, now: c.Now, lire: c.Lire, plafond: c.Plafond}
	if err := h.completer(); err != nil {
		db.Close()
		return nil, err
	}
	h.jour = jourDe(c.Now())
	if err := h.purger(); err != nil {
		db.Close()
		return nil, err
	}
	if h.courant, err = h.ligne(h.jour); err != nil {
		db.Close()
		return nil, err
	}
	h.ecrit = h.courant
	if err := h.ouvrirMois(); err != nil {
		db.Close()
		return nil, err
	}
	if h.finis, err = h.lireFinis(); err != nil {
		db.Close()
		return nil, err
	}
	return h, nil
}

// completer : colonnes des compteurs ajoutés depuis la création de la base (sans changer Version), et table
// mois.
func (h *Historique) completer() error {
	var connues []string
	rows, err := h.db.Query(`SELECT name FROM pragma_table_info('jours')`)
	if err != nil {
		return err
	}
	for rows.Next() {
		var n string
		if err := rows.Scan(&n); err != nil {
			rows.Close()
			return err
		}
		connues = append(connues, n)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, f := range champs {
		if !slices.Contains(connues, f.col) {
			if _, err := h.db.Exec(`ALTER TABLE jours ADD COLUMN ` + colonne(f.col)); err != nil {
				return err
			}
		}
	}
	_, err = h.db.Exec(schemaMois())
	return err
}

// Close ferme la base (après l'arrêt de Run).
func (h *Historique) Close() error { return h.db.Close() }

func colonnes() string {
	cols := make([]string, len(champs))
	for i, f := range champs {
		cols[i] = f.col
	}
	return strings.Join(cols, ", ")
}

func cibles(c *Compteurs) []any {
	out := make([]any, len(champs))
	for i, f := range champs {
		out[i] = c.champ(f.i)
	}
	return out
}

// ligne : totaux du jour j en base (zéro s'il n'y en a pas).
func (h *Historique) ligne(j int64) (Compteurs, error) {
	var c Compteurs
	err := h.db.QueryRow(`SELECT `+colonnes()+` FROM jours WHERE jour=?`, j).Scan(cibles(&c)...)
	if errors.Is(err, sql.ErrNoRows) {
		return Compteurs{}, nil
	}
	return c, err
}

// ecrire : ligne du jour j (insérée ou remplacée).
func (h *Historique) ecrire(j int64, c Compteurs) error {
	var maj []string
	args := []any{j}
	for _, f := range champs {
		maj = append(maj, f.col+"=excluded."+f.col)
		args = append(args, *c.champ(f.i))
	}
	q := `INSERT INTO jours(jour, ` + colonnes() + `) VALUES(?` + strings.Repeat(",?", len(champs)) +
		`) ON CONFLICT(jour) DO UPDATE SET ` + strings.Join(maj, ", ")
	_, err := h.db.Exec(q, args...)
	return err
}

// purger : jours plus vieux que Garde (aujourd'hui compris) effacés, s'il en reste de plus récents : une
// horloge en avance de plus de Garde ne vide pas l'historique.
func (h *Historique) purger() error {
	_, err := h.db.Exec(`DELETE FROM jours WHERE jour <= ?1 AND EXISTS(SELECT 1 FROM jours WHERE jour > ?1)`, h.jour-Garde*jourS)
	return err
}

// Releve : relevé des compteurs, ajouté au jour en cours ; à minuit UTC, le jour fini est
// écrit une dernière fois et le nouveau commence. Écrit seulement ce qui a changé.
func (h *Historique) Releve() error {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.relever(true)
}

// relever : un relevé ; ecrire faux : en mémoire seulement, sauf au changement de jour. h.mu tenu.
func (h *Historique) relever(ecrire bool) error {
	// Heure prise avant la lecture : les actifs d'un mois ne passent jamais au suivant.
	now := h.now()
	lu, luMois := h.lire()
	j := jourDe(now)
	d := lu
	heure := now.Unix() / 3600 * 3600
	for _, f := range champs {
		if f.agg == somme {
			*d.champ(f.i) = max(0, *lu.champ(f.i)-*h.precedent.champ(f.i))
			if f.erreur && *d.champ(f.i) > 0 {
				h.dernieres[f.i] = heure
			}
		}
	}
	h.precedent = lu
	h.ajouterMois(luMois)
	var errs []error
	if j != h.jour { // ou un jour d'avant : horloge en avance, puis corrigée
		ecrire = true
		// Ce qui a été compté depuis le relevé précédent appartient au jour fini (le relevé
		// est réglé sur minuit).
		ajouter(&h.courant, d)
		if h.courant != h.ecrit {
			if err := h.ecrire(h.jour, h.courant); err != nil {
				h.rate = true
				return err // le jour fini reste en cours : rien de perdu, réessayé au relevé suivant
			}
		}
		if err := h.ecrireMois(); err != nil {
			h.rate = true
			return err
		}
		h.jour = j
		errs = append(errs, h.purger())
		// La ligne du nouveau jour existe seulement si l'horloge a déjà été plus loin : elle
		// est reprise, comme au démarrage.
		deja, err := h.ligne(j)
		errs = append(errs, err)
		h.courant, h.ecrit = deja, deja
		// Pics et disque : la fenêtre du relevé commence au nouveau jour aussi.
		ajouter(&h.courant, Compteurs{PicEnvois: d.PicEnvois, PicLectures: d.PicLectures,
			DisqueLibre: d.DisqueLibre, OctetsUtilises: d.OctetsUtilises})
		if moisDe(j) != h.mois.Mois {
			errs = append(errs, h.ouvrirMois())
			h.ajouterMois(luMois)
		}
	} else {
		ajouter(&h.courant, d)
	}
	if !ecrire {
		return nil
	}
	if h.courant != h.ecrit {
		err := h.ecrire(h.jour, h.courant)
		errs = append(errs, err)
		if err == nil {
			h.ecrit = h.courant
		}
	}
	errs = append(errs, h.ecrireMois())
	f, err := h.lireFinis()
	errs = append(errs, err)
	if err == nil {
		h.finis = f
	}
	e := errors.Join(errs...)
	h.rate = e != nil
	return e
}

// ajouter : différence d d'un relevé ajoutée au jour c.
func ajouter(c *Compteurs, d Compteurs) {
	for _, f := range champs {
		p, v := c.champ(f.i), *d.champ(f.i)
		switch f.agg {
		case somme:
			*p += v
		case maxi:
			*p = max(*p, v)
		case dernier:
			*p = v
		}
	}
}

// Run : relevé chaque minute et à chaque minuit UTC, jusqu'à l'annulation de ctx, puis un
// dernier relevé (arrêt du serveur : rien de compté n'est perdu).
func (h *Historique) Run(ctx context.Context) {
	for {
		now := h.now()
		attente := time.Minute
		if m := time.Unix(jourDe(now)+jourS, 0).Sub(now); m < attente {
			attente = m + 10*time.Millisecond
		}
		t := time.NewTimer(attente)
		select {
		case <-ctx.Done():
			t.Stop()
			h.releveSur(true)
			return
		case <-t.C:
			h.releveSur(true)
		}
	}
}

// releveSur : relever, panique récupérée (une donnée inattendue arrêtait tout le serveur) : le
// relevé compte comme raté (rate), sans la valeur ni la pile ; le suivant a lieu normalement.
func (h *Historique) releveSur(ecrire bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	defer func() {
		if recover() != nil {
			h.rate = true
		}
	}()
	_ = h.relever(ecrire)
}
