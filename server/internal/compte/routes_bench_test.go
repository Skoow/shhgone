package compte

// Temps des routes de compte les plus appelées (mesure de départ du 14 décembre 2026,
// docs/suivi/2026-12-14-mesure-rapidite.md) : la vérification d'une session (chaque requête du
// compte la fait) et la lecture d'un coffre (ouverture du compte sur un appareil). Base SQLite
// sur le disque du dossier temporaire, comme en service.
//
//	go test -run '^$' -bench 'Session|LireCoffre' -benchmem ./internal/compte/

import "testing"

func BenchmarkSession(b *testing.B) {
	bc := nouveauBanc(b)
	_, tok, _ := bc.inscrire(b, "banc")
	b.ReportAllocs()
	b.ResetTimer()
	for range b.N {
		if _, err := bc.s.Session(tok); err != nil {
			b.Fatal(err)
		}
	}
}

func BenchmarkLireCoffre(b *testing.B) {
	bc := nouveauBanc(b)
	_, tok, _ := bc.inscrire(b, "banc")
	c, err := bc.s.Session(tok)
	if err != nil {
		b.Fatal(err)
	}
	for _, sorte := range []Coffre{Profil, Prive} {
		b.Run(map[Coffre]string{Profil: "profil", Prive: "prive"}[sorte], func(b *testing.B) {
			b.ReportAllocs()
			for range b.N {
				if _, _, err := bc.s.LireCoffre(c, sorte); err != nil {
					b.Fatal(err)
				}
			}
		})
	}
}
