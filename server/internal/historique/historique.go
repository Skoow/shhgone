// Package historique : totaux quotidiens anonymes du service, pour le tableau de bord
// d'administration (décision du propriétaire du 2 décembre 2026, D42-57 ; conception
// docs/conception/specs/2026-11-13-tableau-de-bord-admin-design.md, « Historique quotidien »).
//
// Règles, vérifiées par les tests :
//   - une base à part, stats.db, dans SHH_DATA_DIR, ouverte seulement avec le tableau de bord
//     (SHH_ADMIN_LISTEN) ; une seule table, jours : une ligne par jour UTC (minuit, en secondes
//     Unix), que des colonnes INTEGER ≥ 0. Aucun identifiant, aucune adresse, aucun pseudo,
//     aucun pass, aucune commande, aucun montant reçu, aucun contenu, aucune heure : rien qui
//     relie une personne, un partage ou un salon ;
//   - les compteurs du processus (internal/usage et les autres, lus par Config.Lire) sont
//     relevés une fois par minute et à minuit UTC ; leur différence avec le relevé précédent
//     s'ajoute au jour en cours. La ligne du jour n'est écrite qu'à ce relevé, et seulement si
//     elle a changé : jamais une écriture par requête ;
//   - au redémarrage, la journée en cours reprend ses totaux depuis la base (les compteurs du
//     processus repartent de zéro : la différence reste juste) ;
//   - gardé Garde jours (aujourd'hui compris), puis effacé (à l'ouverture et à chaque jour) ;
//   - dates du fichier effacées par l'entretien (janitor.brouillerDates) ;
//   - le tableau de bord est un plus : une erreur ici ne coupe jamais le service.
//
// Ce que la base dit, et pas plus : l'activité totale de chaque jour (combien de partages,
// d'ouvertures, d'octets, de salons, de ventes par offre…). Avec très peu d'utilisateurs, un
// total d'un jour peut correspondre à une seule personne ; le jour d'un achat est déjà dans
// paiements.db (début du pass), celui d'une inscription dans comptes.db (cree_jour).
package historique

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"reflect"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/skoow/shhdrop/server/internal/paiement"
	"github.com/skoow/shhdrop/server/internal/store"
)

// Garde : jours gardés, aujourd'hui compris (décision du 2 décembre : 400 jours).
const Garde = 400

// Version : PRAGMA user_version de stats.db.
const Version = 1

const jourS = 86400

// ErrPlusRecente : stats.db écrite par une version plus récente ; l'historique reste fermé
// (le service, lui, démarre).
var ErrPlusRecente = errors.New("stats.db créée par une version plus récente de Shhgone")

// Compteurs : totaux d'un jour UTC. Que des entiers ≥ 0. Le nom JSON est aussi le nom de la
// colonne de stats.db. agg : comment un relevé s'ajoute au jour, et comment des jours se
// cumulent sur une période :
//   - somme : différence de deux relevés d'un compteur du processus, ajoutée ; somme sur une
//     période ;
//   - max : plus haut atteint dans la fenêtre du relevé (pics) ; plus haut de la période ;
//   - jour : valeur du jour au moment du relevé (expéditeurs distincts, lus dans les quotas du
//     jour, qui repartent de zéro à minuit à Paris, 22 h ou 23 h UTC) : le plus haut relevé du
//     jour UTC ; plus haut d'un jour sur une période (jamais une somme : une même
//     connexion compterait deux fois) ;
//   - dernier : valeur à l'instant du relevé (disque) ; sans objet sur une période (0).
type Compteurs struct {
	PartagesCrees  int64 `json:"partages_crees" agg:"somme"`
	EnvoisTermines int64 `json:"envois_termines" agg:"somme"`
	// Ouvertures : mots de passe justes (déverrouillages), comme usage.Deverrouillages.
	Ouvertures   int64 `json:"ouvertures" agg:"somme"`
	OctetsRecus  int64 `json:"octets_recus" agg:"somme"`
	OctetsServis int64 `json:"octets_servis" agg:"somme"`
	Destructions int64 `json:"destructions" agg:"somme"`
	SalonsCrees  int64 `json:"salons_crees" agg:"somme"`
	EntreesSalon int64 `json:"entrees_salon" agg:"somme"`
	// AppelsOuverts : droits d'appel payants pris (un jeton dépensé pour un siège) ;
	// AppelsGratuits : appels gratuits lancés (D42-66).
	AppelsOuverts  int64 `json:"appels_ouverts" agg:"somme"`
	AppelsGratuits int64 `json:"appels_gratuits" agg:"somme"`
	// Inscriptions : comptes créés (SHH_COMPTES=1, sinon 0).
	Inscriptions int64 `json:"inscriptions" agg:"somme"`
	// Partages payants par offre (jetons dépensés).
	PartagesPlus int64 `json:"partages_plus" agg:"somme"`
	PartagesPro  int64 `json:"partages_pro" agg:"somme"`
	// Pass vendus (paiements crédités) par offre et période ; jamais un montant.
	VentesPlusMois int64 `json:"ventes_plus_mois" agg:"somme"`
	VentesPlusAn   int64 `json:"ventes_plus_an" agg:"somme"`
	VentesProMois  int64 `json:"ventes_pro_mois" agg:"somme"`
	VentesProAn    int64 `json:"ventes_pro_an" agg:"somme"`
	// Signalements reçus (toutes catégories), partages et salons.
	SignalementsPartage int64 `json:"signalements_partage" agg:"somme"`
	SignalementsSalon   int64 `json:"signalements_salon" agg:"somme"`
	// Erreurs et problèmes (D42-57), catégories fixes, tag erreur : dernière heure d'apparition
	// suivie en mémoire (Erreurs). Refus pour limites : limite de débit (429), plafond de sortie
	// d'un partage.
	RefusDebit  int64 `json:"refus_debit" agg:"somme" erreur:"oui"`
	RefusSortie int64 `json:"refus_sortie" agg:"somme" erreur:"oui"`
	// Réponses 5xx de l'API par groupe de routes (usage.Groupe*).
	Erreurs5xxPartages int64 `json:"erreurs_5xx_partages" agg:"somme" erreur:"oui"`
	Erreurs5xxSalons   int64 `json:"erreurs_5xx_salons" agg:"somme" erreur:"oui"`
	Erreurs5xxCompte   int64 `json:"erreurs_5xx_compte" agg:"somme" erreur:"oui"`
	Erreurs5xxPaiement int64 `json:"erreurs_5xx_paiement" agg:"somme" erreur:"oui"`
	Erreurs5xxAutres   int64 `json:"erreurs_5xx_autres" agg:"somme" erreur:"oui"`
	// Paniques récupérées : gestionnaires de l'API, entretien (partages, comptes, paiement),
	// entretien du salon.
	Paniques int64 `json:"paniques" agg:"somme" erreur:"oui"`
	// Tours d'entretien ratés (janitor : partages, surveillance, comptes, paiement).
	EntretienRate int64 `json:"entretien_rate" agg:"somme" erreur:"oui"`
	// Vidages du WAL de shares.db ratés (base tenue par un autre programme).
	VidagesWalRates int64 `json:"vidages_wal_rates" agg:"somme" erreur:"oui"`
	// Salon : suppressions de lignes ratées par l'entretien ; passes de persistance qui n'ont
	// pas pu tout écrire sur disque ; WebSocket fermés par le serveur sur une erreur (1011).
	NettoyagesRates  int64 `json:"nettoyages_rates" agg:"somme" erreur:"oui"`
	PersistanceRatee int64 `json:"persistance_ratee" agg:"somme" erreur:"oui"`
	WebSocketErreurs int64 `json:"websocket_erreurs" agg:"somme" erreur:"oui"`
	// Paiement : webhooks refusés (signature fausse ou commande inconnue), anomalies (montant
	// ou devise inattendus), relectures chez le prestataire refusées.
	PaiementWebhooksRefuses int64 `json:"paiement_webhooks_refuses" agg:"somme" erreur:"oui"`
	PaiementAnomalies       int64 `json:"paiement_anomalies" agg:"somme" erreur:"oui"`
	PaiementRelectures      int64 `json:"paiement_relectures_refusees" agg:"somme" erreur:"oui"`
	// Expediteurs : connexions distinctes ayant créé un partage ce jour de Paris (nombre seulement).
	Expediteurs int64 `json:"expediteurs" agg:"jour"`
	// Pics d'envois et de lectures de segments simultanés.
	PicEnvois   int64 `json:"pic_envois" agg:"max"`
	PicLectures int64 `json:"pic_lectures" agg:"max"`
	// Disque libre et octets occupés (partages et salon), au dernier relevé du jour : rythme
	// de remplissage, jours restants.
	DisqueLibre    int64 `json:"disque_libre" agg:"dernier"`
	OctetsUtilises int64 `json:"octets_utilises" agg:"dernier"`
}

type agg uint8

const (
	somme agg = iota
	maxi
	duJour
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
		case "jour":
			c.agg = duJour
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
		case maxi, duJour:
			*pa = max(*pa, vb)
		case dernier:
			*pa = 0
		}
	}
}

// CAEstime : chiffre d'affaires estimé, en centimes d'euro : pass vendus × prix public de
// l'offre (paiement.Prix, offres.go). Jamais un montant reçu (le serveur n'en garde aucun) :
// ni remboursement, ni rétractation.
func CAEstime(c Compteurs) int64 {
	return c.VentesPlusMois*paiement.Prix(paiement.Plus, paiement.JoursMois) +
		c.VentesPlusAn*paiement.Prix(paiement.Plus, paiement.JoursAn) +
		c.VentesProMois*paiement.Prix(paiement.Pro, paiement.JoursMois) +
		c.VentesProAn*paiement.Prix(paiement.Pro, paiement.JoursAn)
}

// Config de l'historique.
type Config struct {
	// Chemin : stats.db (absolu, sans « ? », « # » ni « % » : SHH_DATA_DIR vérifié par config).
	Chemin string
	Now    func() time.Time
	// Lire : relevé des compteurs du processus. Champs « somme » : totaux depuis le démarrage
	// (monotones) ; « max » : plus haut depuis le relevé précédent ; « jour » et « dernier » :
	// valeur à l'instant. Appelé seulement par le relevé (une fois par minute).
	Lire func() Compteurs
	// Plafond : SHH_STORAGE_MAX moins la part de la messagerie (jours avant le plafond).
	Plafond int64
}

// Historique : totaux quotidiens en base et jour en cours en mémoire.
type Historique struct {
	db      *sql.DB
	now     func() time.Time
	lire    func() Compteurs
	plafond int64

	mu        sync.Mutex
	jour      int64     // jour en cours (minuit UTC)
	courant   Compteurs // ses totaux (repris de la base à l'ouverture)
	ecrit     Compteurs // ce que la base a pour ce jour
	precedent Compteurs // relevé précédent (zéro : démarrage du processus)
	resume    Resume
	rate      bool // dernière écriture ou lecture ratée
	// dernieres : pour chaque champ « erreur » (indice de champ), début de l'heure UTC (secondes
	// Unix) du dernier relevé qui l'a vu monter, depuis le démarrage ; 0 : jamais. En mémoire
	// seulement, à l'heure près (relevé à la minute, arrondi à l'heure).
	dernieres [64]int64
}

func jourDe(t time.Time) int64 { return t.Unix() / jourS * jourS }

// schema : table jours, colonnes de Compteurs (toutes INTEGER ≥ 0).
func schema() string {
	var b strings.Builder
	b.WriteString(`CREATE TABLE IF NOT EXISTS jours(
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
	f, err := os.OpenFile(c.Chemin, os.O_RDWR|os.O_CREATE, 0o600)
	if err != nil {
		return nil, err
	}
	f.Close()
	if err := serrer(c.Chemin); err != nil {
		return nil, err
	}
	db, err := sql.Open("sqlite", "file:"+c.Chemin+"?"+store.Pragmas)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	h := &Historique{db: db, now: c.Now, lire: c.Lire, plafond: c.Plafond}
	if err := h.preparer(); err != nil {
		db.Close()
		return nil, err
	}
	if err := serrer(c.Chemin); err != nil {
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
	h.resume, err = h.calculer()
	if err != nil {
		db.Close()
		return nil, err
	}
	return h, nil
}

func (h *Historique) preparer() error {
	var v int
	if err := h.db.QueryRow(`PRAGMA user_version`).Scan(&v); err != nil {
		return err
	}
	if v > Version {
		return ErrPlusRecente
	}
	if _, err := h.db.Exec(schema()); err != nil {
		return err
	}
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
	_, err = h.db.Exec(fmt.Sprintf(`PRAGMA user_version=%d`, Version))
	return err
}

func serrer(chemin string) error {
	for _, f := range []string{chemin, chemin + "-wal", chemin + "-shm"} {
		if err := os.Chmod(f, 0o600); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
	}
	return nil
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
	lu := h.lire()
	j := jourDe(h.now())
	h.mu.Lock()
	defer h.mu.Unlock()
	d := lu
	heure := h.now().Unix() / 3600 * 3600
	for _, f := range champs {
		if f.agg == somme {
			*d.champ(f.i) = max(0, *lu.champ(f.i)-*h.precedent.champ(f.i))
			if f.erreur && *d.champ(f.i) > 0 {
				h.dernieres[f.i] = heure
			}
		}
	}
	h.precedent = lu
	var errs []error
	if j != h.jour { // ou un jour d'avant : horloge en avance, puis corrigée
		// Ce qui a été compté depuis le relevé précédent appartient au jour fini (le relevé
		// est réglé sur minuit) ; les expéditeurs distincts lus maintenant, au nouveau jour.
		ajouter(&h.courant, d)
		if h.courant != h.ecrit {
			if err := h.ecrire(h.jour, h.courant); err != nil {
				h.rate = true
				return err // le jour fini reste en cours : rien de perdu, réessayé au relevé suivant
			}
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
	} else {
		ajouter(&h.courant, d)
	}
	h.courant.Expediteurs = max(h.courant.Expediteurs, lu.Expediteurs)
	if h.courant != h.ecrit {
		err := h.ecrire(h.jour, h.courant)
		errs = append(errs, err)
		if err == nil {
			h.ecrit = h.courant
		}
	}
	r, err := h.calculer()
	errs = append(errs, err)
	if err == nil {
		h.resume = r
	}
	e := errors.Join(errs...)
	h.rate = e != nil
	return e
}

// ajouter : différence d d'un relevé ajoutée au jour c. Expéditeurs (« jour ») : pris par
// l'appelant, pour le seul jour du relevé.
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
			h.releveSur()
			return
		case <-t.C:
			h.releveSur()
		}
	}
}

// releveSur : Releve, panique récupérée (une donnée inattendue arrêtait tout le serveur) : le
// relevé compte comme raté (rate), sans la valeur ni la pile ; le suivant a lieu normalement.
func (h *Historique) releveSur() {
	defer func() {
		if recover() != nil {
			h.mu.Lock()
			h.rate = true
			h.mu.Unlock()
		}
	}()
	_ = h.Releve()
}
