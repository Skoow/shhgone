package adminui

import (
	"runtime"
	"runtime/debug"

	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/historique"
	"github.com/skoow/shhdrop/server/internal/usage"
)

// State : tout ce que la page affiche (inventaire A à G de la conception, phase 1). Que des
// nombres, des booléens et deux chaînes (origine publique du site, état de la
// maintenance). Un test parcourt le JSON et refuse toute autre chaîne.
// Les dates de jour de l'historique sont des entiers (minuit UTC, secondes Unix), jamais du texte.
type State struct {
	Sante    Sante    `json:"sante"`
	Stockage Stockage `json:"stockage"`
	Memoire  Memoire  `json:"memoire"`
	Capacite Capacite `json:"capacite"`
	// Usage : compteurs d'usage depuis le démarrage.
	Usage Usage `json:"usage"`
	// Comptes : agrégats des comptes (SHH_COMPTES=1) ; nil : comptes éteints, ou base illisible.
	Comptes *compte.AgregatsComptes `json:"comptes"`
	// API : temps de réponse de l'API sur la dernière heure, en mémoire (D42-57).
	API usage.Latence `json:"api"`
	// Historique : aujourd'hui et le mois en cours à l'instant, hier, 7 jours, jours de disque
	// restants (D42-57) ; nil : historique indisponible (stats.db illisible ou d'une version plus
	// récente).
	Historique *historique.Resume `json:"historique"`
	// Alertes : bandeau en haut de la page (D42-57). Le gel est dans Sante.
	Alertes Alertes `json:"alertes"`
}

// Alertes : ce qui demande l'exploitant.
type Alertes struct {
	// DisqueBas : moins de 10 % de disque libre, ou de place pour les messages ou pour les fichiers, ou
	// moins de SeuilJoursDisque jours avant la fin au rythme des 7 derniers jours.
	DisqueBas bool `json:"disque_bas"`
}

// SeuilJoursDisque : en dessous, l'alerte « disque bas » s'allume.
const SeuilJoursDisque = 14

// DisqueBas : règle de Alertes.DisqueBas (h peut être nil).
func DisqueBas(st Stockage, h *historique.Resume) bool {
	if st.DisqueTotal > 0 && st.DisqueLibre*10 < st.DisqueTotal {
		return true
	}
	for _, p := range [][2]int64{{st.Messages, st.MessagesMax}, {st.Fichiers, st.FichiersMax}} {
		if p[1] > 0 && (p[1]-p[0])*10 < p[1] {
			return true
		}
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
	// Envois et lectures de segments en cours, et le plus haut atteint depuis le démarrage.
	EnvoisEnCours   int `json:"envois_en_cours"`
	EnvoisPic       int `json:"envois_pic"`
	LecturesEnCours int `json:"lectures_en_cours"`
	LecturesPic     int `json:"lectures_pic"`
	// Telephones : connexions des téléphones ouvertes ; -1 : moins de MinTelephones.
	Telephones int `json:"telephones"`
}

// Sante : état général (A, G).
type Sante struct {
	// DepuisS : secondes depuis le démarrage du processus (heure gardée en mémoire seulement), à la
	// minute après la première.
	DepuisS       int64 `json:"en_marche_depuis_s"`
	ComptesGeles  bool  `json:"comptes_geles"`
	FichiersGeles bool  `json:"fichiers_geles"`
	// ComptesActif : SHH_COMPTES=1 (la page montre alors bannissements et comptes).
	ComptesActif bool `json:"comptes_actif"`
	// FichiersActif : SHH_FICHIERS=1 (sans lui, la page ne parle pas de fichiers).
	FichiersActif bool `json:"fichiers_actif"`
	// RelaisTurn : relais des appels configuré (SHH_TURN_URLS) ; AppelsOfferts : relais et comptes.
	// Le serveur ne parle jamais au relais : son état réel se lit sur la machine (deploy/deploy.sh status).
	RelaisTurn    bool   `json:"relais_turn"`
	AppelsOfferts bool   `json:"appels_offerts"`
	Origine       string `json:"origine"`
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

// Stockage : octets gardés, chacun face à sa place ; jamais un détail par boîte ni par personne. Au-delà,
// le serveur refuse : les messages repartent plus tard, les fichiers sont refusés.
type Stockage struct {
	DisqueLibre uint64 `json:"disque_libre"`
	DisqueTotal uint64 `json:"disque_total"`
	Messages    int64  `json:"messages"`
	MessagesMax int64  `json:"messages_max"`
	Fichiers    int64  `json:"fichiers"`
	FichiersMax int64  `json:"fichiers_max"`
}

// Memoire : mémoire du processus (C), au Mio : le reste bouge à chaque lecture.
type Memoire struct {
	// Utilisee : mémoire comptée par GOMEMLIMIT (prise au système, moins ce qui lui est rendu).
	Utilisee uint64 `json:"utilisee"`
	// Limite : GOMEMLIMIT en octets ; 0 = aucune.
	Limite int64 `json:"limite"`
}

// Capacite : places (D).
type Capacite struct {
	EnvoisMax     int `json:"envois_max"`
	LecturesMax   int `json:"lectures_max"`
	TelephonesMax int `json:"telephones_max"`
}

// AuMio : n sans ce qui est sous le Mio.
func AuMio(n uint64) uint64 { return n &^ (1<<20 - 1) }

// Runtime lit la mémoire à l'instant.
func Runtime() Memoire {
	var ms runtime.MemStats
	runtime.ReadMemStats(&ms)
	m := Memoire{Utilisee: AuMio(ms.Sys - ms.HeapReleased)}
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
