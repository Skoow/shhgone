package config

import (
	"fmt"
	"math"
	"os"
	"runtime/debug"
	"strconv"
	"strings"
)

// Capacité du serveur (aucune limite de capacité fixée en dur). Chaque valeur est réglable
// par une variable SHH_* ; sans elle, elle est calculée au démarrage d'après la machine :
// GOMEMLIMIT pour la mémoire, la limite de descripteurs de fichiers (RLIMIT_NOFILE, que Go
// relève à son plafond au démarrage) pour les connexions. Les limites anti-abus PAR PERSONNE
// (limits.go) ne sont pas ici.
type Capacity struct {
	// Uploads (SHH_UPLOADS_MAX) : PUT de segments simultanés.
	// Chacun garde son corps entier en mémoire (4 Mio) jusqu'à l'écriture.
	Uploads int
	// Downloads (SHH_DOWNLOADS_MAX) : GET de segments simultanés, servis en flux (tampon de
	// 256 Kio), 2 descripteurs chacun (connexion et fichier).
	Downloads int
	// BoitesMem : octets en attente d'écriture vers les WebSocket des boîtes au plus, toutes
	// connexions confondues (boites.NewService). Calculé seulement.
	BoitesMem int64
	// DiskOps (SHH_DISK_OPS_MAX) : appels système de fichiers simultanés dans les dossiers de
	// données (blob.Gate) : chacun tient un fil du système.
	DiskOps int
	// SegmentsPerMin (SHH_SEGMENTS_PER_MIN) : requêtes de segments par minute et par connexion
	// (limite anti-abus par personne, réglable : 1 500 par défaut, limits.SegmentsPerMin).
	SegmentsPerMin int
	// Telephones : WebSocket des boîtes ouverts, un par app ouverte.
	// Calculé seulement.
	Telephones int
}

const (
	mib = 1 << 20
	// uploadCost : mémoire d'un PUT en cours (corps de 4 Mio, en-tête compris).
	uploadCost = 4 * mib
	// downloadCost : tampon d'un GET en flux.
	downloadCost = 256 << 10
	// telephoneCost : mémoire budgétée par WebSocket des boîtes (≈ 50 Kio mesurés au repos avec
	// 7 502 connexions, 26 décembre 2026), files d'écriture à part (BoitesMem).
	telephoneCost     = 64 << 10
	defaultTelephones = 10000
	// telephonesMax : Caddy joint le serveur depuis une seule adresse, donc 28 232 connexions au plus,
	// et sa mémoire en dépend (ressources_machine, deploy/commun.sh).
	telephonesMax = 20000
	// Valeurs sans GOMEMLIMIT (aucune base de calcul : valeurs fixes).
	defaultUploads, defaultDownloads = 64, 256
	defaultBoitesMem                 = 64 * mib
	// defaultDiskOps : 64 fils au plus bloqués dans des appels de fichiers, quel que soit le
	// disque : bien sous pids_limit (1 024, compose.yaml), qui compte aussi les fils de Go.
	defaultDiskOps = 64
	// defaultSegmentsPerMin : limits.SegmentsPerMin (≈ 840 Mbit/s par expéditeur).
	defaultSegmentsPerMin = 1500
	// capMax : plafond de toute valeur réglable (borne de bon sens, pas de capacité).
	capMax = 1 << 20
)

// memLimit : GOMEMLIMIT en octets ; math.MaxInt64 sans limite.
func memLimit() int64 { return debug.SetMemoryLimit(-1) }

// pidsFile : limite de processus et de fils du conteneur (cgroup v2 ; pids_limit de
// compose.yaml), vue de l'intérieur.
const pidsFile = "/sys/fs/cgroup/pids.max"

// pidsMax : limite lue dans le fichier f ; 0 si elle est inconnue ou absente (« max », hors
// conteneur, cgroup v1, autre système) : aucun contrôle alors.
func pidsMax(f string) int {
	b, err := os.ReadFile(f)
	if err != nil {
		return 0
	}
	s := strings.TrimSpace(string(b))
	n, err := strconv.Atoi(s)
	if err != nil || !digits(s) || n < 1 {
		return 0
	}
	return n
}

// checkThreads refuse une configuration où les appels de fichiers pourraient, à eux seuls,
// tenir plus de la moitié des fils permis au conteneur (pids, 0 : inconnu) : sous un disque
// lent, le runtime Go s'arrêterait net (« failed to create new OS thread »). L'autre moitié reste
// au runtime Go, au réseau et à SQLite.
func checkThreads(c Capacity, pids int) error {
	if pids > 0 && c.DiskOps > pids/2 {
		return fmt.Errorf("SHH_DISK_OPS_MAX=%d : fils du système bloqués sur le disque, plus de la moitié de pids_limit (%d) : "+
			"baisser SHH_DISK_OPS_MAX ou relever pids_limit (compose.yaml)", c.DiskOps, pids)
	}
	return nil
}

// computeCapacity : valeurs par défaut pour une limite de mémoire mem (math.MaxInt64 : aucune)
// et nofile descripteurs (0 : inconnu).
//
// Budgets mémoire, tirés d'un seul GOMEMLIMIT et pensés pour ne pas se recouvrir :
//
//   - Envois : 30 % de GOMEMLIMIT, à 4 Mio par envoi. Le ramasse-miettes peut doubler le tas
//     vivant (GOGC=100) : 60 % au pire. 900 Mio → 67 places (64 avant).
//   - Lectures : 10 % de GOMEMLIMIT à 256 Kio par lecture (900 Mio → 360).
//   - Files des WebSocket des boîtes : 10 % (BoitesMem ; 900 Mio → 90 Mio).
//   - Téléphones connectés (WebSocket des boîtes) : 20 % à 64 Kio, 20 000 au plus (900 Mio → 2 880 ; 3 686 Mio
//     → 11 795 ; 10 000 fixes avant le 29 décembre 2026, que 900 Mio ne portaient pas).
//   - Ces parts sont des maxima, jamais atteints ensemble : SQLite vit sur
//     ce qu'elles laissent. Avec GOMEMLIMIT, le
//     ramasse-miettes passe plus souvent quand le tas vivant approche de la limite, au lieu de
//     le laisser doubler.
//   - Descripteurs : chaque catégorie a au plus nofile / 8 places (lectures et envois : 2
//     descripteurs chacun), et les téléphones 3/16 de la limite ; le reste pour la base et la marge.
//   - Une valeur réglée (SHH_UPLOADS_MAX, SHH_DOWNLOADS_MAX) au-delà de son budget de mémoire refuse
//     le démarrage (checkTransferts).
func computeCapacity(mem int64, nofile uint64) Capacity {
	c := Capacity{Uploads: defaultUploads, Downloads: defaultDownloads, DiskOps: defaultDiskOps,
		SegmentsPerMin: defaultSegmentsPerMin, BoitesMem: defaultBoitesMem,
		Telephones: defaultTelephones}
	if mem > 0 && mem < math.MaxInt64 {
		c.Uploads = clamp(mem*3/10/uploadCost, 8, capMax)
		c.Downloads = clamp(mem/10/downloadCost, 16, capMax)
		c.BoitesMem = mem / 10
		c.Telephones = clamp(mem/5/telephoneCost, 16, telephonesMax)
	}
	if fd := fdShare(nofile); fd > 0 {
		c.Uploads = min(c.Uploads, max(fd, 1))
		c.Downloads = min(c.Downloads, max(fd, 1))
		c.Telephones = min(c.Telephones, max(fd*3/2, 1))
	}
	return c
}

// fdShare : places d'une catégorie permises par nofile (nofile / 8) ; 0 : sans borne connue.
func fdShare(nofile uint64) int {
	if nofile == 0 || nofile >= capMax*8 {
		return 0
	}
	return int(nofile / 8)
}

func clamp(v, lo, hi int64) int { return int(max(lo, min(v, hi))) }

// capacityFromEnv : valeurs calculées, puis remplacées par les variables posées. Une valeur
// donnée doit tenir dans les descripteurs (nofile / 8) : sinon le serveur refuse de démarrer
// au lieu de tomber sous la charge (accept: too many open files).
func capacityFromEnv(mem int64, nofile uint64) (Capacity, error) {
	c := computeCapacity(mem, nofile)
	fd := fdShare(nofile)
	for _, v := range []struct {
		name  string
		dst   *int
		fdCap bool
	}{
		{"SHH_UPLOADS_MAX", &c.Uploads, true},
		{"SHH_DOWNLOADS_MAX", &c.Downloads, true},
		{"SHH_DISK_OPS_MAX", &c.DiskOps, false},
		{"SHH_SEGMENTS_PER_MIN", &c.SegmentsPerMin, false},
	} {
		s := os.Getenv(v.name)
		if s == "" {
			continue
		}
		n, err := strconv.Atoi(s)
		if err != nil || !digits(s) || s[0] == '0' || n < 1 || n > capMax {
			return Capacity{}, fmt.Errorf("%s invalide (entier de 1 à %d): %q", v.name, capMax, s)
		}
		if v.fdCap && fd > 0 && n > fd {
			return Capacity{}, fmt.Errorf("%s=%d dépasse la limite de descripteurs (%d / 8 = %d) : relever ulimits.nofile",
				v.name, n, nofile, fd)
		}
		*v.dst = n
	}
	if err := checkTransferts(c, mem); err != nil {
		return Capacity{}, err
	}
	return c, nil
}

// checkTransferts refuse un SHH_UPLOADS_MAX ou un SHH_DOWNLOADS_MAX que la mémoire ne porte pas
// (revue finale ; aucun contrôle avant, seulement la règle de sûreté du README) : envois à
// uploadCost dans 30 % de GOMEMLIMIT, lectures à downloadCost dans 10 %, les budgets des
// valeurs calculées (sans limite connue : pas de contrôle). Les planchers calculés (8 envois,
// 16 lectures) restent permis. Au-delà, des envois simultanés feraient tuer le processus faute
// de mémoire (le ramasse-miettes peut doubler le tas vivant), envois en cours et conversations avec lui.
func checkTransferts(c Capacity, mem int64) error {
	if mem <= 0 || mem == math.MaxInt64 {
		return nil
	}
	for _, v := range []struct {
		nom       string
		n         int
		cout      int64
		part, min int64 // budget : mem × part / 10, au moins min places
		pct       string
	}{
		{"SHH_UPLOADS_MAX", c.Uploads, uploadCost, 3, 8, "30"},
		{"SHH_DOWNLOADS_MAX", c.Downloads, downloadCost, 1, 16, "10"},
	} {
		budget := max(mem*v.part/10, v.min*v.cout)
		if int64(v.n)*v.cout > budget {
			return fmt.Errorf("%s=%d : jusqu'à %d Mio en mémoire (%d Kio chacun), plus de %s %% de GOMEMLIMIT (%d Mio) : "+
				"au plus %d avec cette mémoire ; baisser %s (ou le laisser vide : il est alors calculé) ou relever "+
				"mem_limit et GOMEMLIMIT", v.nom, v.n, int64(v.n)*v.cout/mib, v.cout>>10, v.pct, mem/mib, budget/v.cout, v.nom)
		}
	}
	return nil
}
