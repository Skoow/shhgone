package compte

// Temps des routes de compte les plus appelées (mesure de départ du 14 décembre 2026,
// docs/suivi/2026-12-14-mesure-rapidite.md) : la vérification d'une session (chaque requête du
// compte la fait) et la lecture d'un coffre (ouverture du compte sur un appareil). Base SQLite
// sur le disque du dossier temporaire, comme en service.
//
//	go test -run '^$' -bench 'Session|LireCoffre|Supprimer' -benchmem ./internal/compte/

import (
	"database/sql"
	"net/netip"
	"strconv"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/attestation"
	"github.com/skoow/shhdrop/server/internal/limits"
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

// Vérification de la signature du téléphone (inscription/fin, connexion/fin et recup) et récupération depuis le
// téléphone du compte.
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

// signin/code et phone/code : un code donné par le site, tapé sur un autre téléphone (la connexion qui le demande est
// hors du temps mesuré).
func BenchmarkCodeTelephone(b *testing.B) {
	bc := nouveauBanc(b)
	h, _, _ := bc.inscrire(b, "banc")
	cred := bc.credsDe(b, h)[0]
	site, err := bc.s.ouvrir(h, entree{cred: cred, o: OptionsSession{Site: true}}, bc.clk.Now())
	if err != nil {
		b.Fatal(err)
	}
	if _, err := bc.s.ouvrir(h, entree{cred: cred, e: [32]byte{1}}, bc.clk.Now()); err != nil {
		b.Fatal(err)
	}
	for i := range b.N {
		b.StopTimer()
		if i%10 == 9 {
			bc.s.lim = limits.New(bc.clk.Now)
		}
		e := [32]byte{2, byte(i), byte(i >> 8), byte(i >> 16)}
		_, err := bc.s.ouvrir(h, entree{cred: cred, e: e}, bc.clk.Now())
		j := codeDemande(b, err)
		c := bc.deux(b, site.Jeton, cred)
		b.StartTimer()
		code, _, err := bc.s.CodeTelephone(c)
		if err != nil {
			b.Fatal(err)
		}
		if _, err := bc.s.OuvrirParCode(j, code); err != nil {
			b.Fatal(err)
		}
	}
}

// phone/close et site/close, deux preuves : la session à fermer est ouverte hors du temps mesuré.
func BenchmarkFermerLAutre(b *testing.B) {
	bc := nouveauBanc(b)
	h, _, _ := bc.inscrire(b, "banc")
	cred := bc.credsDe(b, h)[0]
	ouvrir := func(site bool) Courante {
		bc.db.Exec(`UPDATE appareils SET coupe=0`)
		o, err := bc.s.ouvrir(h, entree{cred: cred, o: OptionsSession{Site: site}}, bc.clk.Now())
		if err != nil {
			b.Fatal(err)
		}
		return bc.deux(b, o.Jeton, cred)
	}
	for _, site := range []bool{true, false} {
		b.Run(map[bool]string{true: "telephone", false: "site"}[site], func(b *testing.B) {
			c := ouvrir(site)
			for range b.N {
				b.StopTimer()
				ouvrir(!site)
				b.StartTimer()
				var err error
				if site {
					err = bc.s.FermerTelephone(c, false)
				} else {
					err = bc.s.FermerSite(c)
				}
				if err != nil {
					b.Fatal(err)
				}
			}
		})
	}
}

// request, request/cancel, puis request et request/answer (refus : le site rouvre une session, hors du temps mesuré).
func BenchmarkDemande(b *testing.B) {
	bc := nouveauBanc(b)
	h, _, _ := bc.inscrire(b, "banc")
	cred := bc.credsDe(b, h)[0]
	ouvrir := func(site bool) Courante {
		o, err := bc.s.ouvrir(h, entree{cred: cred, o: OptionsSession{Site: site, Persistante: true}}, bc.clk.Now())
		if err != nil {
			b.Fatal(err)
		}
		return bc.session(b, o.Jeton)
	}
	app := ouvrir(false)
	app.Geste = true
	b.Run("demander-annuler", func(b *testing.B) {
		site := ouvrir(true)
		for i := range b.N {
			if i%3 == 0 {
				b.StopTimer()
				bc.s.lim = limits.New(bc.clk.Now)
				b.StartTimer()
			}
			if a, err := bc.s.Demander(site, GesteTelephone, nil); err != nil || a == nil {
				b.Fatal(a, err)
			}
			if err := bc.s.Annuler(site); err != nil {
				b.Fatal(err)
			}
		}
	})
	b.Run("refuser", func(b *testing.B) {
		for i := range b.N {
			b.StopTimer()
			if i%3 == 0 {
				bc.s.lim = limits.New(bc.clk.Now)
			}
			a, err := bc.s.Demander(ouvrir(true), GesteTelephone, nil)
			if err != nil {
				b.Fatal(err)
			}
			b.StartTimer()
			if err := bc.s.Repondre(app, *a, false); err != nil {
				b.Fatal(err)
			}
		}
	})
}

// reauth/key.
func BenchmarkReauthCle(b *testing.B) {
	bc := nouveauBanc(b)
	h, _, _ := bc.inscrire(b, "banc")
	aR := alea32()
	o, err := bc.recupSite(b, h, aR)
	if err != nil {
		b.Fatal(err)
	}
	c := bc.session(b, o.Jeton)
	for i := range b.N {
		ip := netip.AddrFrom16([16]byte{0x20, 1, byte(i >> 24), byte(i >> 16), byte(i >> 8), byte(i)})
		if err := bc.s.ReauthCle(ip, c, aR); err != nil {
			b.Fatal(err)
		}
	}
}

// GET /api/account : lu toutes les 20 s par le site ouvert.
func BenchmarkEtat(b *testing.B) {
	bc := nouveauBanc(b)
	h, _, _ := bc.inscrire(b, "banc")
	o, err := bc.recupSite(b, h, alea32())
	if err != nil {
		b.Fatal(err)
	}
	c := bc.session(b, o.Jeton)
	for b.Loop() {
		if _, err := bc.s.Etat(c); err != nil {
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
		if err := entrerTx(tx, h, a.e(), bc.clk.Now()); err != nil {
			return err
		}
		var err error
		tok, err = bc.s.creerSessionTx(tx, h, OptionsSession{}, bc.clk.Now())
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
