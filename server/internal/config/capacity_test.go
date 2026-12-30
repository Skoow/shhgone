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
		// Sans GOMEMLIMIT ni limite connue : valeurs fixes.
		{"sans limites", math.MaxInt64, 0, Capacity{64, 256, 64 * mib, 64, 1500, 10000}},
		// compose.yaml : GOMEMLIMIT 900 Mio, nofile 65 536.
		{"production", 900 << 20, 65536, Capacity{67, 360, 90 * mib, 64, 1500, 2880}},
		// 4 Gio de mémoire : 307 envois, 1 638 lectures.
		{"4 Gio", 4 << 30, 1 << 20, Capacity{307, 1638, (4 << 30) / 10, 64, 1500, 13107}},
		// Une seule adresse et un seul port entre Caddy et le serveur : 28 232 connexions au plus, tous usages.
		{"16 Gio", 16 << 30, 262144, Capacity{1228, 6553, (16 << 30) / 10, 64, 1500, 20000}},
		// Descripteurs rares : nofile / 8 par catégorie.
		{"1 024 descripteurs", 4 << 30, 1024, Capacity{128, 128, (4 << 30) / 10, 64, 1500, 192}},
		// Très peu de mémoire : planchers.
		{"64 Mio", 64 << 20, 65536, Capacity{8, 25, (64 << 20) / 10, 64, 1500, 204}},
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
	t.Setenv("SHH_DISK_OPS_MAX", "16")
	t.Setenv("SHH_SEGMENTS_PER_MIN", "600")
	// 4 Gio : 200 envois (800 Mio ≤ 30 %) et 1 000 lectures (250 Mio ≤ 10 %) tiennent.
	c, err := capacityFromEnv(4<<30, 65536)
	if err != nil || c != (Capacity{200, 1000, (4 << 30) / 10, 16, 600, 12288}) {
		t.Fatal(c, err)
	}
	for _, v := range []string{"0", "-1", "012", "1e3", " 5", "x", "1048577"} {
		t.Setenv("SHH_UPLOADS_MAX", v)
		if _, err := capacityFromEnv(900<<20, 65536); err == nil || !strings.Contains(err.Error(), "SHH_UPLOADS_MAX") {
			t.Errorf("%q accepté : %v", v, err)
		}
	}
	// Plus de places que de descripteurs : refus au démarrage.
	t.Setenv("SHH_UPLOADS_MAX", "200")
	t.Setenv("SHH_DOWNLOADS_MAX", "129")
	if _, err := capacityFromEnv(900<<20, 1024); err == nil || !strings.Contains(err.Error(), "descripteurs") {
		t.Fatal("129 lectures pour 1 024 descripteurs acceptées :", err)
	}
}

// Revue finale : SHH_UPLOADS_MAX (4 Mio par envoi, ≤ 30 % de GOMEMLIMIT) et SHH_DOWNLOADS_MAX
// (256 Kio par lecture, ≤ 10 %) sont contrôlés contre la mémoire : une valeur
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
// et pids_limit. Les valeurs par
// défaut tiennent sous le pids_limit de compose.yaml (1 024) ; une valeur réglée trop haut refuse
// le démarrage, avec un message qui dit quoi changer ; limite inconnue : pas de contrôle.
func TestFilsDuDisqueContrePids(t *testing.T) {
	c := computeCapacity(900<<20, 65536)
	if err := checkThreads(c, 1024); err != nil {
		t.Fatal("valeurs par défaut refusées sous pids_limit 1 024 :", err)
	}
	if err := checkThreads(c, 0); err != nil {
		t.Fatal("limite inconnue :", err)
	}
	if err := checkThreads(c, 128); err != nil {
		t.Fatal("64 fils pour 128 (la moitié juste) :", err)
	}
	err := checkThreads(c, 127)
	if err == nil || !strings.Contains(err.Error(), "SHH_DISK_OPS_MAX") || !strings.Contains(err.Error(), "pids_limit (127)") {
		t.Fatal("64 fils pour pids_limit 127 acceptés :", err)
	}
	t.Setenv("SHH_DISK_OPS_MAX", "513")
	c, err = capacityFromEnv(900<<20, 65536)
	if err != nil || c.DiskOps != 513 {
		t.Fatal(c, err)
	}
	if err := checkThreads(c, 1024); err == nil {
		t.Fatal("513 fils du disque acceptés sous pids_limit 1 024")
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
