package adminui

import (
	"bytes"
	"os"
	"runtime"
	"runtime/debug"
	"strconv"

	"github.com/skoow/shhdrop/server/internal/historique"
	"github.com/skoow/shhdrop/server/internal/salon"
	"github.com/skoow/shhdrop/server/internal/share"
	"github.com/skoow/shhdrop/server/internal/usage"
)

// State : tout ce que la page affiche (inventaire A à G de la conception, phase 1). Que des
// nombres, des booléens et trois chaînes de configuration (version de Go, empreinte de
// compilation, origine publique du site). Un test parcourt le JSON et refuse toute autre chaîne.
// Les dates de jour de l'historique sont des entiers (minuit UTC, secondes Unix), jamais du texte.
type State struct {
	Sante    Sante         `json:"sante"`
	Stockage Stockage      `json:"stockage"`
	Memoire  Memoire       `json:"memoire"`
	Capacite Capacite      `json:"capacite"`
	Partages share.ByState `json:"partages"`
	// Salon : nil si le salon est désactivé (SHH_SALONS).
	Salon *salon.Stats `json:"salon"`
	// Usage : compteurs d'usage depuis le démarrage.
	Usage Usage `json:"usage"`
	// API : temps de réponse de l'API sur la dernière heure, en mémoire (D42-57).
	API usage.Latence `json:"api"`
	// Historique : accueil (aujourd'hui, hier, 7 jours, chiffre d'affaires estimé, jours de
	// disque restants), recalculé une fois par minute depuis stats.db (D42-57) ; nil :
	// historique indisponible (stats.db illisible ou d'une version plus récente).
	Historique *historique.Resume `json:"historique"`
	// Alertes : bandeau en haut de la page (D42-57). Le gel et l'alerte des signalements sont
	// dans Sante.
	Alertes Alertes `json:"alertes"`
}

// Alertes : ce qui demande l'exploitant. Les salons signalés en attente ne sont pas lus ici :
// leur liste prend le verrou de chaque salon, que /api/state (lu toutes les 5 s) ne prend
// jamais (salon.Manager.Stats) ; la page compte la liste de GET /api/reports, relue chaque
// minute.
type Alertes struct {
	// DisqueBas : moins de 10 % de disque libre ou de plafond de stockage restant, ou moins de
	// SeuilJoursDisque jours avant l'un ou l'autre au rythme des 7 derniers jours.
	DisqueBas bool `json:"disque_bas"`
	// VentesSuspendues : ventes suspendues depuis la page (écrit sur disque, gardé au redémarrage : n° 35 du 6 décembre).
	VentesSuspendues bool `json:"ventes_suspendues"`
}

// SeuilJoursDisque : en dessous, l'alerte « disque bas » s'allume.
const SeuilJoursDisque = 14

// DisqueBas : règle de Alertes.DisqueBas (h peut être nil).
func DisqueBas(st Stockage, h *historique.Resume) bool {
	if st.DisqueTotal > 0 && st.DisqueLibre*10 < st.DisqueTotal {
		return true
	}
	if st.Plafond > 0 && st.Restant*10 < st.Plafond {
		return true
	}
	if h != nil {
		for _, j := range []int64{h.JoursDisque, h.JoursPlafond} {
			if j >= 0 && j < SeuilJoursDisque {
				return true
			}
		}
	}
	return false
}

// Usage : ce que le service a fait depuis le démarrage du processus, en nombres seulement.
// En mémoire, jamais sur disque : tout repart de zéro au redémarrage.
type Usage struct {
	usage.Snapshot
	// EffacesEntretien : partages effacés par l'entretien (échéance, envoi abandonné, essais
	// de mot de passe épuisés), confondus.
	EffacesEntretien int64 `json:"effaces_par_entretien"`
	// ExpediteursDuJour : connexions distinctes (/64 ou IPv4) ayant créé un partage depuis
	// minuit UTC, lu dans les compteurs de quotas (limits.DistinctCreators).
	ExpediteursDuJour int `json:"expediteurs_du_jour"`
	// Envois et lectures de segments en cours, et le plus haut atteint depuis le démarrage.
	// RefusSortie : demandes refusées par le plafond de sortie d'un partage
	// (SHH_SHARE_EGRESS_MAX), sans dire lequel.
	RefusSortie     int64 `json:"refus_plafond_sortie"`
	EnvoisEnCours   int   `json:"envois_en_cours"`
	EnvoisPic       int   `json:"envois_pic"`
	LecturesEnCours int   `json:"lectures_en_cours"`
	LecturesPic     int   `json:"lectures_pic"`
}

// Sante : état général (A, G).
type Sante struct {
	// DepuisS : secondes depuis le démarrage du processus (heure gardée en mémoire seulement).
	DepuisS    int64  `json:"en_marche_depuis_s"`
	Go         string `json:"go"`
	Revision   string `json:"revision"`
	Gele       bool   `json:"creations_gelees"`
	SalonActif bool   `json:"salon_actif"`
	// ComptesActif : SHH_COMPTES=1 (la page montre alors bannissements et comptes).
	ComptesActif bool `json:"comptes_actif"`
	// PaiementActif : SHH_PAIEMENT=1 (la page montre alors l'onglet Paiement).
	PaiementActif bool `json:"paiement_actif"`
	// RelaisTurn : relais des appels configuré (SHH_TURN_URLS) ; AppelsOfferts : relais ET jetons
	// anonymes (les appels sont réservés aux offres payantes). Le serveur ne parle jamais au
	// relais : son état réel se lit sur la machine (deploy/deploy.sh status).
	RelaisTurn    bool   `json:"relais_turn"`
	AppelsOfferts bool   `json:"appels_offerts"`
	Origine       string `json:"origine"`
	// AlerteSignalements : au moins 5 signalements dans l'heure (le booléen de /healthz) ;
	// jamais le nombre (spec §15.2, §36 S21).
	AlerteSignalements bool `json:"alerte_signalements"`
	// Maintenance : « aucune », « annoncee » ou « imminente » (créations refusées), et les
	// heures annoncées (secondes Unix) : comme /api/status (ADMIN-4).
	Maintenance      string `json:"maintenance"`
	MaintenanceDebut int64  `json:"maintenance_debut"`
	MaintenanceFin   int64  `json:"maintenance_fin"`
	// VidagesRates : vidages du WAL ratés depuis le démarrage (store.Vidage.Rates) : base tenue
	// par un autre processus (outil de sauvegarde, sqlite3). Tant qu'il monte, le WAL garde les
	// lignes effacées. Un entier, rien d'autre.
	VidagesRates int64 `json:"vidages_wal_rates"`
}

// Stockage : disque et plafond (B), en octets.
type Stockage struct {
	DisqueLibre uint64 `json:"disque_libre"`
	DisqueTotal uint64 `json:"disque_total"`
	Plafond     int64  `json:"plafond"`
	Partages    int64  `json:"octets_partages"`
	Salon       int64  `json:"octets_salon"`
	Utilise     int64  `json:"utilise"`
	Restant     int64  `json:"restant"`
	// Reserve : dernier huitième du plafond, ouvert aux seuls nouveaux venus (share.StorageLimit).
	Reserve int64 `json:"reserve_nouveaux_venus"`
	// GratuitUtilise, GratuitMax : place des partages gratuits vivants et part du plafond qui
	// leur est ouverte (share.GratuitMax) ; au-delà, refus gratuit_sature (ROBUSTESSE-5).
	GratuitUtilise int64 `json:"gratuit_utilise"`
	GratuitMax     int64 `json:"gratuit_max"`
}

// Memoire : mémoire et moteur d'exécution (C).
type Memoire struct {
	// Utilisee : mémoire comptée par GOMEMLIMIT (prise au système, moins ce qui lui est rendu).
	Utilisee uint64 `json:"utilisee"`
	// Limite : GOMEMLIMIT en octets ; 0 = aucune.
	Limite     int64 `json:"limite"`
	Goroutines int   `json:"goroutines"`
	// Fils : fils du système du processus (à comparer à pids_limit) ; 0 si illisible.
	Fils            int    `json:"fils_systeme"`
	PassesGC        uint32 `json:"passes_gc"`
	DernierePauseNs uint64 `json:"derniere_pause_gc_ns"`
}

// Capacite : places et charge (D).
type Capacite struct {
	EnvoisMax        int   `json:"envois_max"`
	LecturesMax      int   `json:"lectures_max"`
	SurveillancesMax int   `json:"surveillances_max"`
	WebSocketMax     int   `json:"websocket_max"`
	AppelsDisqueMax  int   `json:"appels_disque_max"`
	Surveillances    int   `json:"surveillances"`
	Octrois          int   `json:"octrois_lecture"`
	Budgets          int   `json:"budgets_lecture"`
	AppelsDisque     int64 `json:"appels_disque"`
	// PlafondSortie : octets servis au plus PAR PARTAGE, toutes ouvertures confondues
	// (SHH_SHARE_EGRESS_MAX) ; il n'y a pas de plafond global de trafic sortant.
	PlafondSortie int64 `json:"plafond_sortie_partage"`
}

// Runtime lit la mémoire et le moteur d'exécution à l'instant.
func Runtime() Memoire {
	var ms runtime.MemStats
	runtime.ReadMemStats(&ms)
	m := Memoire{Utilisee: ms.Sys - ms.HeapReleased, Goroutines: runtime.NumGoroutine(), Fils: threads(),
		PassesGC: ms.NumGC}
	if ms.NumGC > 0 {
		m.DernierePauseNs = ms.PauseNs[(ms.NumGC+255)%256]
	}
	// SetMemoryLimit(-1) lit la limite sans la changer ; MaxInt64 = aucune.
	if l := debug.SetMemoryLimit(-1); l > 0 && l < 1<<62 {
		m.Limite = l
	}
	return m
}

// Build : version de Go et empreinte de compilation : id (posée à la compilation par
// -ldflags -X, cmd/shhdrop) si elle est donnée, sinon l'empreinte vcs du binaire
// (debug.ReadBuildInfo), si présente. Abrégée à 12 caractères ; seuls les caractères d'une
// empreinte ou d'une étiquette sont gardés (lettres, chiffres, « . », « - », « _ ») : rien
// d'autre ne peut arriver dans l'état par cette chaîne.
func Build(id string) (goVersion, revision string) {
	goVersion = runtime.Version()
	revision = id
	if revision == "" {
		if bi, ok := debug.ReadBuildInfo(); ok {
			for _, s := range bi.Settings {
				if s.Key == "vcs.revision" {
					revision = s.Value
				}
			}
		}
	}
	propre := make([]byte, 0, 12)
	for i := 0; i < len(revision) && len(propre) < 12; i++ {
		c := revision[i]
		if c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '.' || c == '-' || c == '_' {
			propre = append(propre, c)
		}
	}
	return goVersion, string(propre)
}

// threads : ligne « Threads: » de /proc/self/status (Linux) ; 0 ailleurs ou si illisible.
func threads() int {
	b, err := os.ReadFile("/proc/self/status")
	if err != nil {
		return 0
	}
	for _, l := range bytes.Split(b, []byte{'\n'}) {
		if v, ok := bytes.CutPrefix(l, []byte("Threads:")); ok {
			n, _ := strconv.Atoi(string(bytes.TrimSpace(v)))
			return n
		}
	}
	return 0
}
