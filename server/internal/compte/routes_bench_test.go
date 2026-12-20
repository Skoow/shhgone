package compte

// Temps des routes de compte les plus appelées (mesure de départ du 14 décembre 2026,
// docs/suivi/2026-12-14-mesure-rapidite.md) : la vérification d'une session (chaque requête du
// compte la fait) et la lecture d'un coffre (ouverture du compte sur un appareil). Base SQLite
// sur le disque du dossier temporaire, comme en service.
//
//	go test -run '^$' -bench 'Session|LireCoffre|Supprimer' -benchmem ./internal/compte/

import (
	"errors"
	"strconv"
	"testing"
)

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

// Suppression du compte (POST /api/account/delete), sans salon ni pass : une inscription par
// tour, hors du temps mesuré.
func BenchmarkSupprimer(b *testing.B) {
	bc := nouveauBanc(b)
	b.ReportAllocs()
	for i := range b.N {
		b.StopTimer()
		_, tok, _ := bc.inscrire(b, "banc"+strconv.Itoa(i))
		c, err := bc.s.Session(tok)
		if err != nil {
			b.Fatal(err)
		}
		b.StartTimer()
		if _, err := bc.s.Supprimer(c); err != nil {
			b.Fatal(err)
		}
	}
}

// Appareil connu (D42-119) : vérification de la signature d'appareil (ajoutée à inscription/fin,
// connexion/fin et recup), récupération depuis un appareil connu, et POST device/wait d'une
// demande en attente (appelée toutes les 5 s par le nouvel appareil).
func BenchmarkVerifierAppareil(b *testing.B) {
	var defi [32]byte
	a := nouvelAppareil().signer(defi)
	b.ReportAllocs()
	for range b.N {
		if _, err := a.verifier(defi); err != nil {
			b.Fatal(err)
		}
	}
}

func BenchmarkRecupAppareilConnu(b *testing.B) {
	bc := nouveauBanc(b)
	h, _, _ := bc.inscrire(b, "banc")
	aR, a := alea32(), nouvelAppareil()
	b.ReportAllocs()
	for range b.N {
		if _, err := bc.recupAvec(b, h, aR, a); err != nil {
			b.Fatal(err)
		}
	}
}

func BenchmarkAttendreDemande(b *testing.B) {
	bc := nouveauBanc(b)
	h, _, _ := bc.inscrire(b, "banc")
	aR := alea32()
	if _, err := bc.recupAvec(b, h, aR, nouvelAppareil()); err != nil {
		b.Fatal(err)
	}
	var at ErrEnAttente
	if _, err := bc.recupAvec(b, h, aR, nouvelAppareil()); !errors.As(err, &at) {
		b.Fatal(err)
	}
	j := at.Jeton
	b.ReportAllocs()
	for range b.N {
		if _, err := bc.s.Attendre(j); !errors.As(err, &at) {
			b.Fatal(err)
		}
	}
}
