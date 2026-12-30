package compte

import (
	"errors"
	"net/netip"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/compte/webauthntest"
	"github.com/skoow/shhdrop/server/internal/limits"
)

// Décision du propriétaire du 16 décembre : la préparation (inscription/debut) ne compte dans
// aucune limite, la page peut se recharger sans fin ; seuls les comptes créés sont comptés (10 par
// jour par connexion). Avant, chaque préparation usait une limite de l'heure, dont le délai plus
// court remplaçait celui de minuit (audit visuel du 15 décembre : 2 h 21 sur un appareil, 21 min
// sur l'autre).
func TestInscriptionDebutSansLimite(t *testing.T) {
	b := nouveauBanc(t)
	s, err := NewService(Config{DB: b.db, Cles: b.cles, Ceremonies: ceremoniesTest(t), Limites: b.lim, Now: b.clk.Now})
	if err != nil {
		t.Fatal(err)
	}
	ip := netip.MustParseAddr("2001:db8:1:1::1")
	for i := range 100 {
		if _, _, err := s.InscriptionDebut(ip); err != nil {
			t.Fatalf("préparation %d refusée : %v", i+1, err)
		}
	}
}

// Une connexion qui a créé ses comptes du jour reçoit le délai jusqu'à minuit, au début comme à
// la fin (étape commencée avant), quel que soit le nombre d'essais.
func TestInscriptionMemeDelaiTelephoneEtOrdinateur(t *testing.T) {
	b := nouveauBanc(t)
	b.clk.Add(11*time.Hour + 39*time.Minute) // 22 h 39 à Paris
	s, err := NewService(Config{DB: b.db, Cles: b.cles, Ceremonies: ceremoniesTest(t), Limites: b.lim, Now: b.clk.Now})
	if err != nil {
		t.Fatal(err)
	}
	ip := netip.MustParseAddr("2001:db8:1:1::1")
	jeton, _, err := s.InscriptionDebut(ip)
	if err != nil {
		t.Fatal(err)
	}
	for range limits.InscriptionsPer64 {
		b.lim.NoterCompte(ip)
	}
	minuit := jourSuivant(b.clk.Now())
	for i := range 40 {
		_, _, err := s.InscriptionDebut(ip)
		var lim ErrLimit
		if !errors.As(err, &lim) || lim.Retry != minuit {
			t.Fatalf("essai %d : %v, attendu un délai de %v", i+1, err, minuit)
		}
	}
	_, _, err = s.InscriptionFin(ip, jeton, nouveauCompteTest("lea"), FinInscription{}, OptionsSession{}, nouvelAppareil().signer(jeton))
	var lim ErrLimit
	if !errors.As(err, &lim) || lim.Retry != minuit {
		t.Fatalf("11e création : %v, attendu un délai de %v", err, minuit)
	}
}

// Dernier quart du plafond du jour (SHH_COMPTES_JOUR / limits.FairReserve) : réservé aux blocs
// qui n'ont créé aucun compte aujourd'hui ; un bloc qui en a déjà créé un est refusé (ErrBusy), au
// début comme à la fin d'une inscription commencée avant.
func TestReserveDuJourAuxNouveauxBlocs(t *testing.T) {
	b := nouveauBanc(t)
	s, err := NewService(Config{DB: b.db, Cles: b.cles, Ceremonies: ceremoniesTest(t), Limites: b.lim, Now: b.clk.Now, Jour: 8})
	if err != nil {
		t.Fatal(err)
	}
	ancien, neuf := netip.MustParseAddr("198.51.100.1"), netip.MustParseAddr("198.51.100.2")
	debut := func(ip netip.Addr) ([32]byte, []byte) {
		t.Helper()
		jeton, opts, err := s.InscriptionDebut(ip)
		if err != nil {
			t.Fatal(err)
		}
		cred, _, err := webauthntest.Nouveau(-7).Creer(opts, origineTest, "")
		if err != nil {
			t.Fatal(err)
		}
		return jeton, cred
	}
	fin := func(ip netip.Addr, jeton [32]byte, cred []byte, pseudo string) error {
		_, _, err := s.InscriptionFin(ip, jeton, nouveauCompteTest(pseudo), FinInscription{Credential: cred}, OptionsSession{},
			nouvelAppareil().signer(jeton))
		return err
	}
	b.lim.NoterCompte(ancien)
	s.mu.Lock()
	s.plafondJourLocked(b.clk.Now(), ancien)
	s.creesJour = 5
	s.mu.Unlock()
	jeton, cred := debut(ancien) // 5 créés sur 8 : hors de la réserve
	s.mu.Lock()
	s.creesJour = 6
	s.mu.Unlock()
	if _, _, err := s.InscriptionDebut(ancien); !errors.Is(err, ErrBusy) {
		t.Fatal("début d'un bloc déjà servi :", err)
	}
	if err := fin(ancien, jeton, cred, "lea"); !errors.Is(err, ErrBusy) {
		t.Fatal("fin d'un bloc déjà servi :", err)
	}
	jeton, cred = debut(neuf)
	if err := fin(neuf, jeton, cred, "leo"); err != nil {
		t.Fatal("bloc neuf refusé :", err)
	}
	if _, _, err := s.InscriptionDebut(neuf); !errors.Is(err, ErrBusy) {
		t.Fatal("second compte du bloc dans la réserve :", err)
	}
	if _, _, err := s.InscriptionDebut(netip.MustParseAddr("2001:db8:1:1::1")); err != nil {
		t.Fatal("autre bloc neuf refusé :", err)
	}
}

// BenchmarkInscriptionDebut : inscription/debut permis (options WebAuthn, étape en mémoire).
//
//	go test -run '^$' -bench 'InscriptionDebut' -benchmem ./internal/compte/
func BenchmarkInscriptionDebut(b *testing.B) {
	bc := nouveauBanc(b)
	s, err := NewService(Config{DB: bc.db, Cles: bc.cles, Ceremonies: ceremoniesTest(b), Limites: bc.lim, Now: bc.clk.Now})
	if err != nil {
		b.Fatal(err)
	}
	b.ReportAllocs()
	b.ResetTimer()
	for i := range b.N {
		ip := netip.AddrFrom4([4]byte{198, 51, byte(i >> 8), byte(i)})
		if _, _, err := s.InscriptionDebut(ip); err != nil {
			b.Fatal(err)
		}
		if i%1000 == 999 {
			bc.clk.Add(16 * time.Minute)
		}
	}
}

// BenchmarkInscriptionDebutRefusJour : inscription/debut d'une connexion qui a créé ses comptes
// du jour (refus jusqu'à minuit).
//
//	go test -run '^$' -bench 'InscriptionDebutRefusJour' -benchmem ./internal/compte/
func BenchmarkInscriptionDebutRefusJour(b *testing.B) {
	bc := nouveauBanc(b)
	s, err := NewService(Config{DB: bc.db, Cles: bc.cles, Ceremonies: ceremoniesTest(b), Limites: bc.lim, Now: bc.clk.Now})
	if err != nil {
		b.Fatal(err)
	}
	ip := netip.MustParseAddr("2001:db8:1:1::1")
	for range limits.InscriptionsPer64 {
		bc.lim.NoterCompte(ip)
	}
	b.ReportAllocs()
	b.ResetTimer()
	for range b.N {
		if _, _, err := s.InscriptionDebut(ip); err == nil {
			b.Fatal("permis")
		}
	}
}

// Des inscriptions finies en même temps ne dépassent pas le plafond du jour de leur connexion.
func TestInscriptionsSimultanees(t *testing.T) {
	b := nouveauBanc(t)
	s, err := NewService(Config{DB: b.db, Cles: b.cles, Ceremonies: ceremoniesTest(t), Limites: b.lim, Now: b.clk.Now, Jour: 1000})
	if err != nil {
		t.Fatal(err)
	}
	ip := netip.MustParseAddr("2001:db8:1:1::1")
	const n = 4 * limits.InscriptionsPer64
	var crees, refus atomic.Int64
	var wg sync.WaitGroup
	depart := make(chan struct{})
	for i := range n {
		jeton, opts, err := s.InscriptionDebut(ip)
		if err != nil {
			t.Fatal(err)
		}
		cred, _, err := webauthntest.Nouveau(-7).Creer(opts, origineTest, "")
		if err != nil {
			t.Fatal(err)
		}
		app := nouvelAppareil().signer(jeton)
		wg.Go(func() {
			<-depart
			_, _, err := s.InscriptionFin(ip, jeton, nouveauCompteTest(lettres(i)), FinInscription{Credential: cred}, OptionsSession{}, app)
			var l ErrLimit
			switch {
			case err == nil:
				crees.Add(1)
			case errors.As(err, &l):
				refus.Add(1)
			default:
				t.Error(err)
			}
		})
	}
	close(depart)
	wg.Wait()
	if crees.Load() != limits.InscriptionsPer64 || refus.Load() != n-limits.InscriptionsPer64 {
		t.Fatalf("%d comptes créés, %d refus", crees.Load(), refus.Load())
	}
}

// finInscription : une inscription prête à finir (passkey créée), à finir avec le pseudo donné.
func finInscription(t testing.TB, s *Service, ip netip.Addr) func(pseudo string) error {
	t.Helper()
	jeton, opts, err := s.InscriptionDebut(ip)
	if err != nil {
		t.Fatal(err)
	}
	cred, _, err := webauthntest.Nouveau(-7).Creer(opts, origineTest, "")
	if err != nil {
		t.Fatal(err)
	}
	app := nouvelAppareil().signer(jeton)
	return func(pseudo string) error {
		_, _, err := s.InscriptionFin(ip, jeton, nouveauCompteTest(pseudo), FinInscription{Credential: cred}, OptionsSession{}, app)
		return err
	}
}

// Une inscription qui attend le disque ne bloque aucune autre étape ; la même, renvoyée pendant ce temps, est
// refusée et ne crée rien de plus ; la dernière place du jour est déjà prise.
func TestInscriptionEcritHorsDuVerrou(t *testing.T) {
	b := nouveauBanc(t)
	s, err := NewService(Config{DB: b.db, Cles: b.cles, Ceremonies: ceremoniesTest(t), Limites: b.lim, Now: b.clk.Now, Jour: 1})
	if err != nil {
		t.Fatal(err)
	}
	ip := netip.MustParseAddr("2001:db8:1:1::1")
	autre := netip.MustParseAddr("2001:db8:2:1::1")
	fin, seconde := finInscription(t, s, ip), finInscription(t, s, autre)
	tx, err := b.db.Begin() // l'écriture attend
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	premiere := make(chan error, 1)
	go func() { premiere <- fin("lea") }()
	for fin := time.Now().Add(5 * time.Second); b.db.Stats().WaitCount == 0; time.Sleep(time.Millisecond) {
		if time.Now().After(fin) {
			t.Fatal("inscription pas arrivée à l'écriture")
		}
	}
	libre := make(chan struct{})
	go func() {
		defer close(libre)
		if _, _, err := s.ConnexionDebut(ip); err != nil {
			t.Error("connexion :", err)
		}
		if err := fin("lea"); !errors.Is(err, ErrBusy) {
			t.Error("même étape :", err)
		}
		if err := seconde("leo"); !errors.Is(err, ErrBusy) {
			t.Error("plafond du jour :", err)
		}
	}()
	select {
	case <-libre:
	case <-time.After(3 * time.Second):
		t.Error("les autres étapes attendent l'écriture")
	}
	tx.Rollback()
	if err := <-premiere; err != nil {
		t.Fatal(err)
	}
	<-libre
	if err := fin("lea"); !errors.Is(err, ErrEtape) {
		t.Fatal("étape finie :", err)
	}
	if n := b.nComptes(t); n != 1 {
		t.Fatal(n)
	}
}

// Inscription refusée à l'écriture : l'étape sert encore, et ni la connexion ni le jour ne sont comptés.
func TestInscriptionRateeRend(t *testing.T) {
	b := nouveauBanc(t)
	b.inscrire(t, "lea")
	s, err := NewService(Config{DB: b.db, Cles: b.cles, Ceremonies: ceremoniesTest(t), Limites: b.lim, Now: b.clk.Now, Jour: 1})
	if err != nil {
		t.Fatal(err)
	}
	ip := netip.MustParseAddr("2001:db8:1:1::1")
	fin := finInscription(t, s, ip)
	for range limits.InscriptionsPer64 + 1 {
		if err := fin("lea"); !errors.Is(err, ErrPseudoPris) {
			t.Fatal(err)
		}
	}
	if b.lim.BlocACreeCompte(ip) {
		t.Fatal("compte jamais créé, compté")
	}
	if err := fin("leo"); err != nil {
		t.Fatal(err)
	}
	if !b.lim.BlocACreeCompte(ip) || s.creesJour != 1 {
		t.Fatal("compte créé, pas compté", s.creesJour)
	}
}
