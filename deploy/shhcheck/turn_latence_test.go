package main

import (
	"encoding/binary"
	"net"
	"slices"
	"sync"
	"testing"
	"time"
)

// Ce que le relais ajoute à un appel : des paquets de son (180 octets, 50 par seconde) et d'image
// (1 100 octets, 100 par seconde) aller simple, sans relais puis par le relais, sur la boucle locale.
// Le trajet sur Internet n'y est pas.
func TestLatenceRelais(t *testing.T) {
	for _, appels := range []int{1, 20} {
		direct := mesurer(t, appels, false)
		relais := mesurer(t, appels, true)
		ajout := func(p int) time.Duration { return centile(relais, p) - centile(direct, p) }
		t.Logf("%d appel(s) : médiane +%v, 99 %% +%v", appels, ajout(50), ajout(99))
		if ajout(50) > 5*time.Millisecond {
			t.Errorf("relais trop lent : +%v", ajout(50))
		}
	}
}

func centile(d []time.Duration, p int) time.Duration { return d[(len(d)-1)*p/100] }

func mesurer(t *testing.T, appels int, relais bool) []time.Duration {
	t.Helper()
	var mu sync.Mutex
	var durees []time.Duration
	var wg sync.WaitGroup
	envoyes := 0
	depart := time.Now()
	prises := make([][2]net.PacketConn, appels)
	if relais {
		_, adresse := demarrer(t, 3*appels)
		nom, mdp := identifiants(secretTest, time.Now().Add(time.Hour))
		for i := range prises {
			for k := range prises[i] {
				c, err := client(t, adresse, nom, mdp).Allocate()
				if err != nil {
					t.Fatal(err)
				}
				prises[i][k] = c
			}
		}
	} else {
		for i := range prises {
			for k := range prises[i] {
				c, err := net.ListenPacket("udp4", "127.0.0.1:0")
				if err != nil {
					t.Fatal(err)
				}
				prises[i][k] = c
			}
		}
	}
	for _, p := range prises {
		for k := range p {
			de, vers := p[k], p[1-k]
			// Ouvre la permission de l'autre sens.
			_, _ = vers.WriteTo([]byte{0}, de.LocalAddr())
		}
	}
	time.Sleep(200 * time.Millisecond)
	for _, p := range prises {
		for k := range p {
			de, vers := p[k], p[1-k]
			for _, f := range []struct{ taille, n, pause int }{{180, 100, 20}, {1100, 200, 10}} {
				envoyes += f.n
				wg.Add(1)
				go func() {
					defer wg.Done()
					b := make([]byte, f.taille)
					top := time.NewTicker(time.Duration(f.pause) * time.Millisecond)
					defer top.Stop()
					for range f.n {
						<-top.C
						binary.BigEndian.PutUint64(b, uint64(time.Since(depart)))
						_, _ = de.WriteTo(b, vers.LocalAddr())
					}
				}()
			}
			go func() {
				b := make([]byte, 1500)
				for {
					n, _, err := vers.ReadFrom(b)
					if err != nil {
						return
					}
					if n > 8 {
						d := time.Since(depart) - time.Duration(binary.BigEndian.Uint64(b))
						mu.Lock()
						durees = append(durees, d)
						mu.Unlock()
					}
				}
			}()
		}
	}
	wg.Wait()
	time.Sleep(200 * time.Millisecond)
	for _, p := range prises {
		p[0].Close()
		p[1].Close()
	}
	mu.Lock()
	defer mu.Unlock()
	if perdus := envoyes - len(durees); perdus > envoyes/100 {
		t.Fatalf("%d paquets perdus sur %d (relais : %v)", perdus, envoyes, relais)
	}
	slices.Sort(durees)
	return durees
}
