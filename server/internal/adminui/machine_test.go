package adminui

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"testing/synctest"
	"time"
)

// fausseMachine : 8 cœurs, 32 Gio, dont 4 cœurs et 8 Gio au plus pour le service.
type fausseMachine struct {
	t      *testing.T
	racine string
	// En centièmes de seconde, depuis le démarrage : tous les cœurs ensemble.
	occupe, libre int64
	servicePuS    int64
}

func (f *fausseMachine) ecrire(nom, texte string) {
	f.t.Helper()
	p := filepath.Join(f.racine, nom)
	if err := os.MkdirAll(filepath.Dir(p), 0o700); err != nil {
		f.t.Fatal(err)
	}
	if err := os.WriteFile(p, []byte(texte), 0o600); err != nil {
		f.t.Fatal(err)
	}
}

// passer : une seconde, avec part (sur 100) de tous les cœurs occupés et dispo Gio de mémoire disponibles.
func (f *fausseMachine) passer(part, dispo int64) {
	f.occupe += 8 * part
	f.libre += 8 * (100 - part)
	f.servicePuS += 500_000
	// user nice system idle iowait irq softirq steal guest guest_nice : l'attente du disque n'occupe pas un
	// cœur ; guest est déjà dans user.
	s := fmt.Sprintf("cpu  %d 0 0 %d %d 0 0 0 77 0\n", f.occupe, f.libre-f.libre/4, f.libre/4)
	for i := range 8 {
		s += fmt.Sprintf("cpu%d 1 0 0 1 0 0 0 0 0 0\n", i)
	}
	f.ecrire("proc/stat", s+"intr 12 3\nctxt 5\n")
	f.ecrire("proc/meminfo", fmt.Sprintf("MemTotal:       %d kB\nMemFree:  1 kB\nMemAvailable:   %d kB\n", 32<<20, dispo<<20))
	f.ecrire("sys/fs/cgroup/cpu.stat", fmt.Sprintf("usage_usec %d\nuser_usec 1\n", f.servicePuS))
	time.Sleep(time.Second)
}

func nouvelleMachine(t *testing.T) (*fausseMachine, *Mesures) {
	f := &fausseMachine{t: t, racine: t.TempDir()}
	f.ecrire("sys/fs/cgroup/cpu.max", "400000 100000\n")
	f.ecrire("sys/fs/cgroup/memory.max", fmt.Sprintln(8<<30))
	f.ecrire("sys/fs/cgroup/memory.current", fmt.Sprintln(3<<30))
	f.ecrire("sys/fs/cgroup/memory.stat", fmt.Sprintf("anon 5\ninactive_file %d\nactive_file 7\n", 1<<30))
	return f, &Mesures{Racine: f.racine}
}

func TestMachineEntiereEtPartDuService(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f, m := nouvelleMachine(t)
		f.passer(50, 24)
		v := m.Lire()
		if v.Processeur != (Part{Utilise: -1, Total: 8000, Service: -1, ServiceMax: 4000}) {
			t.Errorf("première lecture, processeur : %+v", v.Processeur)
		}
		for range 4 {
			f.passer(50, 24)
			v = m.Lire()
		}
		if v.Processeur != (Part{Utilise: 4000, Total: 8000, Service: 500, ServiceMax: 4000}) {
			t.Errorf("processeur : %+v", v.Processeur)
		}
		if v.Memoire != (Part{Utilise: 8 << 30, Total: 32 << 30, Service: 2 << 30, ServiceMax: 8 << 30}) {
			t.Errorf("mémoire : %+v", v.Memoire)
		}
	})
}

// Une pointe d'une seconde ne fait pas une alerte ; une charge qui dure, si. Une page rouverte ne
// moyenne pas ce qui s'est passé pendant qu'elle était fermée.
func TestMachineLissee(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f, m := nouvelleMachine(t)
		part := func() int64 { return 100 * m.Lire().Processeur.Utilise / 8000 }
		for range 20 {
			f.passer(10, 24)
			part()
		}
		f.passer(100, 1)
		if p := part(); p < 10 || p > 20 {
			t.Errorf("pointe : %d %%", p)
		}
		if v := m.Lire().Memoire; v.Utilise > 12<<30 {
			t.Errorf("pointe de mémoire : %d", v.Utilise)
		}
		for range 16 {
			f.passer(100, 24)
			part()
		}
		if p := part(); p != 100 {
			t.Errorf("charge qui dure : %d %%", p)
		}
		time.Sleep(time.Hour)
		f.passer(0, 24)
		if v := m.Lire().Processeur; v.Utilise != -1 {
			t.Errorf("page rouverte : %+v", v)
		}
	})
}

// Entre deux relevés, rien n'est relu, quel que soit le nombre de demandes.
func TestMachineRelueUneFoisParSeconde(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f, m := nouvelleMachine(t)
		f.passer(50, 24)
		v := m.Lire()
		f.ecrire("proc/meminfo", "MemTotal: 1 kB\nMemAvailable: 1 kB\n")
		time.Sleep(pasMesures - time.Millisecond)
		if w := m.Lire(); w != v {
			t.Errorf("relu trop tôt : %+v", w)
		}
		time.Sleep(time.Millisecond)
		if w := m.Lire(); w == v {
			t.Error("jamais relu")
		}
	})
}

// Service sans limite, ou limite plus haute que la machine : pas de part à dire. Fichiers absents
// ou abîmés : Total 0, que la page dit illisible.
func TestMachineSansLimiteOuIllisible(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f, m := nouvelleMachine(t)
		f.ecrire("sys/fs/cgroup/cpu.max", "max 100000\n")
		f.ecrire("sys/fs/cgroup/memory.max", fmt.Sprintln(64<<30))
		f.passer(50, 24)
		if v := m.Lire(); v.Processeur.ServiceMax != 0 || v.Memoire.ServiceMax != 0 || v.Memoire.Total != 32<<30 {
			t.Errorf("sans limite : %+v", v)
		}
		if v := (&Mesures{Racine: t.TempDir()}).Lire(); v.Processeur.Total != 0 || v.Memoire.Total != 0 {
			t.Errorf("rien de lisible : %+v", v)
		}
		f, m = nouvelleMachine(t)
		for _, n := range []string{"proc/stat", "proc/meminfo", "sys/fs/cgroup/cpu.max", "sys/fs/cgroup/memory.max"} {
			f.ecrire(n, "cpu x\nMemTotal: -3 kB\nMemTotal:\n")
		}
		if v := m.Lire(); v.Processeur.Total != 0 || v.Memoire.Total != 0 || v.Memoire.ServiceMax != 0 {
			t.Errorf("abîmés : %+v", v)
		}
	})
}

func BenchmarkMachine(b *testing.B) {
	for b.Loop() {
		new(Mesures).Lire()
	}
}
