package compte

// Temps des routes de compte les plus appelées (mesure de départ du 14 décembre 2026,
// docs/suivi/2026-12-14-mesure-rapidite.md) : la vérification d'une session (chaque requête du
// compte la fait) et la lecture d'un coffre (ouverture du compte sur un appareil). Base SQLite
// sur le disque du dossier temporaire, comme en service.
//
//	go test -run '^$' -bench 'Session|LireCoffre|Supprimer' -benchmem ./internal/compte/

import (
	"database/sql"
	"errors"
	"strconv"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/attestation"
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

// Suppression du compte (POST /api/account/delete) : une inscription par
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
		if err := bc.s.Supprimer(c); err != nil {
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
	if _, err := bc.recupConnu(b, h, aR, a); err != nil {
		b.Fatal(err)
	}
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
	if _, err := bc.recupConnu(b, h, aR, nouvelAppareil()); err != nil {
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

// Attestation de l'app : contrôle fait par l'entrée d'annuaire, les KeyPackages et les jetons, puis
// attest/begin et attest/finish hors vérification (attestation.BenchmarkApple).
func BenchmarkAttestation(b *testing.B) {
	bc := nouveauBanc(b)
	bc.s.att = &Attestation{Exigee: true, Verifier: func(attestation.Preuve, [32]byte, time.Time) (bool, error) { return false, nil }}
	h, _, _ := bc.inscrire(b, "banc")
	a := nouvelAppareil()
	var tok [32]byte
	err := bc.s.tx(func(tx *sql.Tx) error {
		v, err := a.signer([32]byte{}).vu([32]byte{})
		if err != nil {
			return err
		}
		if err := ajouterConnuTx(tx, h, v, bc.clk.Now()); err != nil {
			return err
		}
		tok, err = bc.s.creerSessionTx(tx, h, OptionsSession{appareil: v.e[:]}, false, bc.clk.Now())
		return err
	})
	if err != nil {
		b.Fatal(err)
	}
	c, err := bc.s.Session(tok)
	if err != nil {
		b.Fatal(err)
	}
	b.Run("finish", func(b *testing.B) {
		for range b.N {
			b.StopTimer()
			bc.s.mu.Lock()
			j, err := bc.s.nouvelleEtapeLocked(&etape{sorte: etapeAttestation, h: h, bloc: blocCompte(h)}, bc.clk.Now())
			bc.s.mu.Unlock()
			if err != nil {
				b.Fatal(err)
			}
			app := a.signer(j)
			b.StartTimer()
			if err := bc.s.AttestationFin(c, j, app, attestation.Preuve{}); err != nil {
				b.Fatal(err)
			}
		}
	})
	b.Run("controle", func(b *testing.B) {
		for range b.N {
			if err := bc.s.Attestee(c); err != nil {
				b.Fatal(err)
			}
		}
	})
}
