package adminui

import (
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Machine : charge de la machine entière. Docker ne cache pas /proc/stat ni /proc/meminfo au conteneur :
// ils disent la machine, et /sys/fs/cgroup la part que compose.yaml laisse au service.
type Machine struct {
	Processeur Part `json:"processeur"` // millièmes de cœur
	Memoire    Part `json:"memoire"`    // octets
}

// Part : ce que prend la machine, et le service face à sa limite.
type Part struct {
	Utilise int64 `json:"utilise"` // -1 : pas encore assez de relevés
	Total   int64 `json:"total"`   // 0 : illisible
	Service int64 `json:"service"`
	// ServiceMax : 0, aucune limite plus basse que la machine.
	ServiceMax int64 `json:"service_max"`
}

// Moyenne des relevés de fenetreMesures, un par pasMesures au plus : une pointe d'une seconde ne fait pas
// une alerte. En dessous de minMesures, le processeur n'est pas dit.
const (
	pasMesures     = time.Second
	fenetreMesures = 15 * time.Second
	minMesures     = 3
)

type mesure struct {
	quand                  time.Time
	coeurs, occupe, ecoule int64 // tics de /proc/stat, tous cœurs ensemble
	pris, total            int64 // mémoire
	cpuUs, cpuMax          int64 // service
	memoire, memoireMax    int64
}

// Mesures : derniers relevés, en mémoire, pris seulement quand la page demande l'état.
type Mesures struct {
	Racine string // devant /proc et /sys, pour les tests

	mu    sync.Mutex
	m     []mesure
	rendu Machine
}

func (s *Mesures) Lire() Machine {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	n := len(s.m)
	if n > 0 && now.Sub(s.m[n-1].quand) < pasMesures {
		return s.rendu
	}
	for len(s.m) > 0 && now.Sub(s.m[0].quand) > fenetreMesures {
		s.m = s.m[1:]
	}
	s.m = append(s.m, s.relever(now))
	s.rendu = resumer(s.m)
	return s.rendu
}

func resumer(m []mesure) Machine {
	a, z := m[0], m[len(m)-1]
	cpu := Part{Utilise: -1, Total: z.coeurs * 1000, Service: -1, ServiceMax: z.cpuMax}
	if len(m) >= minMesures && z.ecoule > a.ecoule {
		cpu.Utilise = max(0, cpu.Total*(z.occupe-a.occupe)/(z.ecoule-a.ecoule))
		cpu.Service = (z.cpuUs - a.cpuUs) / z.quand.Sub(a.quand).Milliseconds()
	}
	mem := Part{Total: z.total, ServiceMax: z.memoireMax}
	for _, x := range m {
		mem.Utilise += x.pris
		mem.Service += x.memoire
	}
	n := uint64(len(m))
	mem.Utilise, mem.Service = int64(AuMio(uint64(mem.Utilise)/n)), int64(AuMio(uint64(mem.Service)/n))
	for _, p := range []*Part{&cpu, &mem} {
		if p.ServiceMax >= p.Total {
			p.ServiceMax = 0
		}
	}
	return Machine{Processeur: cpu, Memoire: mem}
}

func (s *Mesures) relever(now time.Time) mesure {
	x := mesure{quand: now}
	for _, l := range s.lignes("/proc/stat") {
		if !strings.HasPrefix(l[0], "cpu") {
			break
		}
		if l[0] != "cpu" {
			x.coeurs++
			continue
		}
		// user nice system idle iowait irq softirq steal ; guest est déjà dans user.
		for i, v := range l[1:min(len(l), 9)] {
			t := entier(v)
			x.ecoule += t
			if i != 3 && i != 4 {
				x.occupe += t
			}
		}
	}
	x.total = 1024 * s.champ("/proc/meminfo", "MemTotal:")
	x.pris = max(0, x.total-1024*s.champ("/proc/meminfo", "MemAvailable:"))

	const cgroup = "/sys/fs/cgroup/"
	x.cpuUs = s.champ(cgroup+"cpu.stat", "usage_usec")
	if l := s.lignes(cgroup + "cpu.max"); len(l) == 1 && len(l[0]) == 2 { // « quota période »
		x.cpuMax = 1000 * entier(l[0][0]) / max(1, entier(l[0][1]))
	}
	// Le cache de fichiers inactif est rendu avant que la limite ne tue le service.
	x.memoire = max(0, s.seul(cgroup+"memory.current")-s.champ(cgroup+"memory.stat", "inactive_file"))
	x.memoireMax = s.seul(cgroup + "memory.max")
	return x
}

// lignes : mots de chaque ligne ; fichier absent : aucune.
func (s *Mesures) lignes(chemin string) (l [][]string) {
	b, _ := os.ReadFile(s.Racine + chemin)
	for t := range strings.Lines(string(b)) {
		if m := strings.Fields(t); len(m) > 0 {
			l = append(l, m)
		}
	}
	return l
}

func (s *Mesures) champ(chemin, nom string) int64 {
	for _, l := range s.lignes(chemin) {
		if l[0] == nom && len(l) > 1 {
			return entier(l[1])
		}
	}
	return 0
}

func (s *Mesures) seul(chemin string) int64 {
	if l := s.lignes(chemin); len(l) == 1 {
		return entier(l[0][0])
	}
	return 0
}

// entier : 0 pour « max » (aucune limite) et pour tout ce qui n'est pas un nombre positif.
func entier(s string) int64 {
	n, err := strconv.ParseInt(s, 10, 64)
	if err != nil || n < 0 {
		return 0
	}
	return n
}
