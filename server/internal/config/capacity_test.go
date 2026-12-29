package config

import (
	"math"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestCapaciteCalculee(t *testing.T) {
	cas := []struct {
		nom    string
		mem    int64
		nofile uint64
		want   Capacity
	}{
		// Sans GOMEMLIMIT ni limite connue : valeurs fixes (plafond global des
		// trames : defaultSalonFramesTotal).
		{"sans limites", math.MaxInt64, 0, Capacity{64, 256, 256, 2000, 64 * mib, 64, 1500, 1000000, 16, 10000}},
		// compose.yaml : GOMEMLIMIT 900 Mio, nofile 65 536 (plafond global = 10 % / 64 o ;
		// WebSocket = 10 % / 64 Kio, 2 000 au plus).
		{"production", 900 << 20, 65536, Capacity{67, 360, 360, 1440, 90 * mib, 64, 1500, 1474560, 16, 2880}},
		// 4 Gio de mémoire : 307 envois, 1 638 lectures, le plafond global monte avec la mémoire.
		{"4 Gio", 4 << 30, 1 << 20, Capacity{307, 1638, 1638, 2000, (4 << 30) / 10, 64, 1500, 6710886, 16, 13107}},
		// Une seule adresse et un seul port entre Caddy et le serveur : 28 232 connexions au plus, tous usages.
		{"16 Gio", 16 << 30, 262144, Capacity{1228, 6553, 6553, 2000, (16 << 30) / 10, 64, 1500, 26843545, 16, 20000}},
		// Descripteurs rares : nofile / 8 par catégorie (sans effet sur le plafond global).
		{"1 024 descripteurs", 4 << 30, 1024, Capacity{128, 128, 128, 128, (4 << 30) / 10, 64, 1500, 6710886, 16, 192}},
		// Très peu de mémoire : planchers.
		{"64 Mio", 64 << 20, 65536, Capacity{8, 25, 25, 102, (64 << 20) / 10, 64, 1500, 104857, 16, 204}},
	}
	for _, c := range cas {
		if got := computeCapacity(c.mem, c.nofile); got != c.want {
			t.Errorf("%s : %+v, attendu %+v", c.nom, got, c.want)
		}
	}
}

func TestCapaciteReglee(t *testing.T) {
	t.Setenv("SHH_UPLOADS_MAX", "200")
	t.Setenv("SHH_DOWNLOADS_MAX", "1000")
	t.Setenv("SHH_WATCH_MAX", "50")
	t.Setenv("SHH_WS_MAX", "1200")
	t.Setenv("SHH_DISK_OPS_MAX", "16")
	t.Setenv("SHH_SEGMENTS_PER_MIN", "600")
	// Plafond global réglé au-dessus de capMax (il monte avec la mémoire : borne framesTotalMax).
	t.Setenv("SHH_SALON_FRAMES_TOTAL", "3000000")
	// 4 Gio : 200 envois (800 Mio ≤ 30 %) et 1 000 lectures (250 Mio ≤ 10 %) tiennent.
	c, err := capacityFromEnv(4<<30, 65536)
	if err != nil || c != (Capacity{200, 1000, 50, 1200, (4 << 30) / 10, 16, 600, 3000000, 4, 12288}) {
		t.Fatal(c, err)
	}
	for _, v := range []string{"0", "-1", "012", "1e3", " 5", "x", "1048577"} {
		t.Setenv("SHH_UPLOADS_MAX", v)
		if _, err := capacityFromEnv(900<<20, 65536); err == nil || !strings.Contains(err.Error(), "SHH_UPLOADS_MAX") {
			t.Errorf("%q accepté : %v", v, err)
		}
	}
	t.Setenv("SHH_UPLOADS_MAX", "200")
	// Plafond global hors bornes (au-delà de framesTotalMax) : refus.
	t.Setenv("SHH_SALON_FRAMES_TOTAL", "134217729")
	if _, err := capacityFromEnv(900<<20, 65536); err == nil || !strings.Contains(err.Error(), "SHH_SALON_FRAMES_TOTAL") {
		t.Errorf("plafond global hors bornes accepté : %v", err)
	}
	t.Setenv("SHH_SALON_FRAMES_TOTAL", "3000000")
	// Plus de places que de descripteurs : refus au démarrage.
	t.Setenv("SHH_UPLOADS_MAX", "200")
	t.Setenv("SHH_DOWNLOADS_MAX", "129")
	if _, err := capacityFromEnv(900<<20, 1024); err == nil || !strings.Contains(err.Error(), "descripteurs") {
		t.Fatal("129 lectures pour 1 024 descripteurs acceptées :", err)
	}
}

// Les WebSocket du salon sont dans le budget mémoire (10 % de GOMEMLIMIT, au coût d'un lot de
// rattrapage par connexion), et un SHH_WS_MAX réglé au-delà refuse le démarrage, avec un message
// qui dit quoi changer. Sans limite de mémoire connue : pas de contrôle.
func TestWebSocketContreMemoire(t *testing.T) {
	const mem = 900 << 20
	c := computeCapacity(mem, 65536)
	if int64(c.WebSockets)*wsCost > mem/10 {
		t.Fatalf("valeur calculée hors budget : %d WebSocket × %d o > 10 %% de %d", c.WebSockets, wsCost, mem)
	}
	if err := checkWebSockets(c, mem); err != nil {
		t.Fatal("valeur calculée refusée :", err)
	}
	t.Setenv("SHH_WS_MAX", "1440")
	if _, err := capacityFromEnv(mem, 65536); err != nil {
		t.Fatal("1 440 WebSocket (10 % de 900 Mio juste) :", err)
	}
	t.Setenv("SHH_WS_MAX", "2000")
	_, err := capacityFromEnv(mem, 65536)
	if err == nil || !strings.Contains(err.Error(), "SHH_WS_MAX=2000") || !strings.Contains(err.Error(), "au plus 1440") {
		t.Fatal("2 000 WebSocket pour 900 Mio acceptés :", err)
	}
	if c, err := capacityFromEnv(math.MaxInt64, 65536); err != nil || c.WebSockets != 2000 {
		t.Fatal("sans GOMEMLIMIT :", c, err)
	}
	// Très peu de mémoire : le plancher calculé (16) n'est pas refusé.
	if c, err := capacityFromEnv(8<<20, 0); err == nil || c.WebSockets != 0 {
		t.Fatal("2 000 WebSocket pour 8 Mio acceptés :", c, err)
	}
	t.Setenv("SHH_WS_MAX", "")
	if c, err := capacityFromEnv(8<<20, 0); err != nil || c.WebSockets != 16 {
		t.Fatal("plancher :", c, err)
	}
}

// Revue finale : SHH_UPLOADS_MAX (4 Mio par envoi, ≤ 30 % de GOMEMLIMIT) et SHH_DOWNLOADS_MAX
// (256 Kio par lecture, ≤ 10 %) sont contrôlés contre la mémoire comme SHH_WS_MAX : une valeur
// réglée au-delà refuse le démarrage, avec un message qui dit quoi changer. Les valeurs
// calculées passent toujours, y compris au plancher de D42-51 (GOMEMLIMIT = 90 % du quart de
// la RAM, au moins 1 Gio) et sur une très petite mémoire (planchers de 8 et 16 places).
func TestEnvoisEtLecturesContreMemoire(t *testing.T) {
	for _, mem := range []int64{8 << 20, 100 << 20, 900 << 20, 1 << 30, 3600 << 20, 14 << 30, 64 << 30, math.MaxInt64} {
		for _, nofile := range []uint64{0, 1024, 65536} {
			if c, err := capacityFromEnv(mem, nofile); err != nil {
				t.Fatalf("valeurs calculées refusées (mem %d, nofile %d) : %+v %v", mem, nofile, c, err)
			}
		}
	}
	const mem = 900 << 20 // 30 % : 270 Mio, soit 67 envois ; 10 % : 90 Mio, soit 360 lectures
	t.Setenv("SHH_UPLOADS_MAX", "67")
	t.Setenv("SHH_DOWNLOADS_MAX", "360")
	if _, err := capacityFromEnv(mem, 65536); err != nil {
		t.Fatal("au budget juste :", err)
	}
	t.Setenv("SHH_UPLOADS_MAX", "68")
	_, err := capacityFromEnv(mem, 65536)
	if err == nil || !strings.Contains(err.Error(), "SHH_UPLOADS_MAX=68") || !strings.Contains(err.Error(), "au plus 67") {
		t.Fatal("68 envois pour 900 Mio acceptés :", err)
	}
	t.Setenv("SHH_UPLOADS_MAX", "67")
	t.Setenv("SHH_DOWNLOADS_MAX", "361")
	_, err = capacityFromEnv(mem, 65536)
	if err == nil || !strings.Contains(err.Error(), "SHH_DOWNLOADS_MAX=361") || !strings.Contains(err.Error(), "au plus 360") {
		t.Fatal("361 lectures pour 900 Mio acceptées :", err)
	}
	// Sans GOMEMLIMIT : pas de contrôle.
	t.Setenv("SHH_UPLOADS_MAX", "5000")
	t.Setenv("SHH_DOWNLOADS_MAX", "5000")
	if _, err := capacityFromEnv(math.MaxInt64, 65536); err != nil {
		t.Fatal("sans GOMEMLIMIT :", err)
	}
	// Très peu de mémoire : les planchers calculés (8 envois, 16 lectures) restent permis.
	t.Setenv("SHH_UPLOADS_MAX", "8")
	t.Setenv("SHH_DOWNLOADS_MAX", "16")
	if _, err := capacityFromEnv(8<<20, 0); err != nil {
		t.Fatal("planchers :", err)
	}
}

// Contrôle croisé au démarrage entre les fils du système que les appels de fichiers peuvent tenir
// (partages et pièces, écritures et lectures des conversations) et pids_limit. Les valeurs par
// défaut tiennent sous le pids_limit de compose.yaml (1 024) ; une valeur réglée trop haut refuse
// le démarrage, avec un message qui dit quoi changer ; limite inconnue : pas de contrôle.
func TestFilsDuDisqueContrePids(t *testing.T) {
	c := computeCapacity(900<<20, 65536)
	if c.ConvDiskOps != 16 || c.DiskThreads() != 96 {
		t.Fatal("fils par défaut :", c.ConvDiskOps, c.DiskThreads())
	}
	if err := checkThreads(c, 1024); err != nil {
		t.Fatal("valeurs par défaut refusées sous pids_limit 1 024 :", err)
	}
	if err := checkThreads(c, 0); err != nil {
		t.Fatal("limite inconnue :", err)
	}
	if err := checkThreads(c, 192); err != nil {
		t.Fatal("96 fils pour 192 (la moitié juste) :", err)
	}
	err := checkThreads(c, 191)
	if err == nil || !strings.Contains(err.Error(), "SHH_DISK_OPS_MAX") || !strings.Contains(err.Error(), "pids_limit (191)") {
		t.Fatal("96 fils pour pids_limit 191 acceptés :", err)
	}
	t.Setenv("SHH_DISK_OPS_MAX", "512")
	c, err = capacityFromEnv(900<<20, 65536)
	if err != nil || c.ConvDiskOps != 128 || c.DiskThreads() != 768 {
		t.Fatal(c, err)
	}
	if err := checkThreads(c, 1024); err == nil {
		t.Fatal("768 fils du disque acceptés sous pids_limit 1 024")
	}
	t.Setenv("SHH_DISK_OPS_MAX", "1")
	if c, err = capacityFromEnv(900<<20, 65536); err != nil || c.ConvDiskOps != 1 {
		t.Fatal(c, err)
	}
}

// pidsMax : entier du fichier du cgroup ; « max », fichier absent ou contenu inattendu : 0.
func TestPidsMaxLu(t *testing.T) {
	dir := t.TempDir()
	for contenu, attendu := range map[string]int{"1024\n": 1024, "max\n": 0, "": 0, "-5": 0, "12x": 0, "256": 256} {
		f := filepath.Join(dir, "pids.max")
		if err := os.WriteFile(f, []byte(contenu), 0o600); err != nil {
			t.Fatal(err)
		}
		if got := pidsMax(f); got != attendu {
			t.Errorf("%q : %d, attendu %d", contenu, got, attendu)
		}
	}
	if got := pidsMax(filepath.Join(dir, "absent")); got != 0 {
		t.Error("fichier absent :", got)
	}
}

// Garde-fou de démarrage :
// SHH_SALONS_MAX croisé avec la mémoire. La configuration livrée (900 Mio, 200 salons) passe ;
// 10 000 salons avec 900 Mio sont refusés (journaux : ≈ 2,4 Gio) ; un plafond global trop
// petit pour garantir une part à chaque salon est refusé.
func TestSalonsContreMemoire(t *testing.T) {
	c := computeCapacity(900<<20, 65536)
	if err := checkSalons(200, c, 900<<20); err != nil {
		t.Fatal("configuration livrée refusée :", err)
	}
	if part := SalonFramesShare(c.SalonFramesTotal, 200); part != 3686 {
		t.Fatal("part par salon :", part)
	}
	if err := checkSalons(360, c, 900<<20); err != nil {
		t.Fatal("360 salons (journaux : 90 Mio, 10 % de 900 Mio) :", err)
	}
	if err := checkSalons(361, c, 900<<20); err == nil || !strings.Contains(err.Error(), "au plus 360 salons") {
		t.Fatal("361 salons pour 900 Mio acceptés :", err)
	}
	err := checkSalons(10000, c, 900<<20)
	if err == nil || !strings.Contains(err.Error(), "SHH_SALONS_MAX=10000") || !strings.Contains(err.Error(), "GOMEMLIMIT") {
		t.Fatal("10 000 salons pour 900 Mio acceptés :", err)
	}
	// Sans GOMEMLIMIT : seul le contrôle de la part reste (1 000 000 de trames : 500 salons au plus).
	sans := computeCapacity(math.MaxInt64, 0)
	if err := checkSalons(500, sans, math.MaxInt64); err != nil {
		t.Fatal(err)
	}
	if err := checkSalons(501, sans, math.MaxInt64); err == nil || !strings.Contains(err.Error(), "trames garanties") {
		t.Fatal("part sous le minimum acceptée :", err)
	}
}

// D42-90 : 1 000 salons par défaut. SalonsPossibles est exactement la borne de checkSalons ; la
// valeur par défaut (min(1 000, SalonsPossibles)) passe donc toujours. 1 000 tiennent avec la
// mémoire de compose.yaml (3 686 Mio) et sur une machine de 32 Gio (serveur : un quart, 8 Gio ;
// GOMEMLIMIT 90 %) ; pas avec 922 Mio (machine de 4 Gio : 368) ni sans GOMEMLIMIT (500).
func TestSalonsParDefaut(t *testing.T) {
	if SalonsMaxDefaut != 1000 {
		t.Fatal(SalonsMaxDefaut)
	}
	for _, c := range []struct {
		nom   string
		mem   int64
		max   int
		mille bool
	}{
		{"4 Gio (serveur 1 Gio)", 1 << 30 * 9 / 10, 368, false},
		{"compose.yaml", 3686 << 20, 1474, true},
		{"32 Gio (serveur 8 Gio)", 8 << 30 * 9 / 10, 2949, true},
		{"sans GOMEMLIMIT", math.MaxInt64, 500, false},
	} {
		cap := computeCapacity(c.mem, 65536)
		n := SalonsPossibles(cap, c.mem)
		if n != c.max {
			t.Errorf("%s : %d salons possibles, attendu %d", c.nom, n, c.max)
		}
		if err := checkSalons(n, cap, c.mem); err != nil {
			t.Errorf("%s : %d refusé : %v", c.nom, n, err)
		}
		if err := checkSalons(n+1, cap, c.mem); err == nil {
			t.Errorf("%s : %d accepté", c.nom, n+1)
		}
		if err := checkSalons(SalonsMaxDefaut, cap, c.mem); (err == nil) != c.mille {
			t.Errorf("%s : 1 000 salons : %v", c.nom, err)
		}
		if d := min(SalonsMaxDefaut, n); checkSalons(d, cap, c.mem) != nil {
			t.Errorf("%s : défaut %d refusé", c.nom, d)
		}
		if c.mille {
			if part := SalonFramesShare(cap.SalonFramesTotal, SalonsMaxDefaut); part < salonPartMin {
				t.Errorf("%s : part de trames %d", c.nom, part)
			}
		}
	}
}
