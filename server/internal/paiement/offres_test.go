package paiement

import (
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"testing"
	"time"
)

// TestOffresCommeLeSite : prix du serveur = PAID de web/src/limits.ts (euros entiers TTC).
func TestOffresCommeLeSite(t *testing.T) {
	src, err := os.ReadFile(filepath.Join("..", "..", "..", "web", "src", "limits.ts"))
	if err != nil {
		t.Fatal(err)
	}
	for _, o := range []Offre{Plus, Pro} {
		re := regexp.MustCompile(`(?m)^\s*` + o.String() + `: \{[^}]*goMois: (\d+), month: (\d+), year: (\d+) \}`)
		m := re.FindSubmatch(src)
		if m == nil {
			t.Fatalf("%s introuvable dans PAID (limits.ts)", o)
		}
		// D42-97 : 1 jeton = 10 Mio ; « goMois » Go (Gio) du site = JetonsPeriod × 10 / 1 024.
		if n, _ := strconv.Atoi(string(m[1])); n*1024 != o.Detail().JetonsPeriod*10 {
			t.Errorf("%s : %d jetons (10 Mio) par période au serveur, %d Go sur le site", o, o.Detail().JetonsPeriod, n)
		}
		mois, _ := strconv.ParseInt(string(m[2]), 10, 64)
		an, _ := strconv.ParseInt(string(m[3]), 10, 64)
		if Prix(o, JoursMois) != mois*100 || Prix(o, JoursAn) != an*100 {
			t.Errorf("%s : serveur %d/%d centimes, site %d/%d €", o, Prix(o, JoursMois), Prix(o, JoursAn), mois, an)
		}
	}
	if Prix(Plus, 31) != 0 || Prix(0, JoursMois) != 0 || Prix(3, JoursAn) != 0 {
		t.Error("prix d'une période ou d'une offre inconnue")
	}
}

// TestAnNettementPlusInteressant (D42-80, amende D42-76 ; prix de D42-103, 5 décembre 2026) :
// Plus 10 € le mois ou 100 € l'an (2 mois offerts : 8,33 € par mois, 20 € d'économie) ; Pro
// 25 € le mois ou 250 € l'an (2 mois offerts : 20,83 € par mois, 50 € d'économie). Les mois
// offerts sont exacts (nombre entier de mois au prix du mois), c'est ce que disent les cartes.
func TestAnNettementPlusInteressant(t *testing.T) {
	attendus := map[Offre]struct{ mois, an, offerts int64 }{Plus: {1000, 10000, 2}, Pro: {2500, 25000, 2}}
	for o, p := range attendus {
		m, a := Prix(o, JoursMois), Prix(o, JoursAn)
		if m != p.mois || a != p.an {
			t.Errorf("%s : %d/%d centimes, attendu %d/%d", o, m, a, p.mois, p.an)
		}
		if 12*m-a != p.offerts*m {
			t.Errorf("%s : l'an n'offre pas exactement %d mois", o, p.offerts)
		}
	}
}

// D42-44 : une offre, une période (un mois ou un an), payée une fois, en crypto seulement.
func TestFormulesPermises(t *testing.T) {
	cas := []struct {
		f  Formule
		ok bool
	}{
		{Formule{Plus, JoursMois, Crypto}, true}, // DP-1 ; le mois se paie désormais une fois
		{Formule{Plus, JoursAn, Crypto}, true},
		{Formule{Pro, JoursMois, Crypto}, true},
		{Formule{Pro, JoursAn, Crypto}, true},
		{Formule{Plus, 31, Crypto}, false},
		{Formule{Plus, 0, Crypto}, false},
		{Formule{0, JoursAn, Crypto}, false},
		{Formule{3, JoursAn, Crypto}, false},
		{Formule{Plus, JoursAn, 4}, false},
	}
	for _, c := range cas {
		if c.f.Valide() != c.ok {
			t.Errorf("%+v : Valide = %v", c.f, !c.ok)
		}
	}
	// Tout moyen autre que la crypto est refusé : 1 et 2 retirés le 1er décembre 2026 (D42-44),
	// 0 (absent) et toute autre valeur.
	for m := 0; m < 256; m++ {
		for _, o := range []Offre{Plus, Pro} {
			for _, j := range []int{JoursMois, JoursAn} {
				if f := (Formule{o, j, Moyen(m)}); f.Valide() != (Moyen(m) == Crypto) {
					t.Errorf("%+v : Valide = %v", f, f.Valide())
				}
			}
		}
	}
	if Crypto != 3 {
		t.Error("la valeur de Crypto est celle de la colonne commandes.moyen : jamais changée")
	}
	if d := (Formule{Pro, JoursAn, Crypto}).Description(); d != "Shhgone Pro, 1 an" {
		t.Error(d)
	}
	if d := (Formule{Plus, JoursMois, Crypto}).Description(); d != "Shhgone Plus, 1 mois" {
		t.Error(d)
	}
}

// TestDroitsAppels : Plus et Pro comprennent l'audio et la vidéo, devenus un vrai droit le
// même jour (conception des appels §5.1) : plus rien n'est « bientôt » (liste vide, jamais
// nil, pour que l'API rende [] et non null).
func TestDroitsAppels(t *testing.T) {
	for _, o := range []Offre{Plus, Pro} {
		if !o.A("appel_video") || !o.A("appel_audio") {
			t.Error(o, "droits d'appel")
		}
	}
	if Offre(0).A("appel_audio") || Offre(3).A("appel_audio") || Plus.A("partage_pro") || Pro.A("inconnu") {
		t.Error("droit hors de l'offre")
	}
	if Bientot == nil || len(Bientot) != 0 {
		t.Errorf("bientôt : %#v", Bientot)
	}
	if Plus.Detail().JetonsPeriod != 15360 || Pro.Detail().JetonsPeriod != 30720 || JetonsAcces != 10 {
		t.Error("réserves de jetons de 10 Mio (spec §38.8.1, D42-97, D42-103 : 150 et 300 Go)")
	}
}

// TestEmpreinteVecteurs : Q sur engine/vectors/paiement.json (calculé par un autre outil).
func TestEmpreinteVecteurs(t *testing.T) {
	b, err := os.ReadFile(filepath.Join("..", "..", "..", "engine", "vectors", "paiement.json"))
	if err != nil {
		t.Fatal(err)
	}
	var v struct {
		Pass []struct {
			P string `json:"p_hex"`
			Q string `json:"q_hex"`
		} `json:"pass"`
	}
	if err := json.Unmarshal(b, &v); err != nil || len(v.Pass) < 4 {
		t.Fatal(err, len(v.Pass))
	}
	for _, c := range v.Pass {
		var p Pass
		raw, _ := hex.DecodeString(c.P)
		copy(p[:], raw)
		q := p.Empreinte()
		if hex.EncodeToString(q[:]) != c.Q {
			t.Errorf("P %s : Q %x, attendu %s", c.P, q, c.Q)
		}
		// Aller-retour par l'en-tête.
		p2, err := PassDe(b64.EncodeToString(p[:]))
		if err != nil || p2 != p {
			t.Error("PassDe", err)
		}
	}
}

func TestPassDe(t *testing.T) {
	ok := b64.EncodeToString(make([]byte, 32))
	for _, s := range []string{"", ok[:42], ok + "A", ok[:42] + "=", ok[:42] + "+", ok[:42] + "B" /* bits de fin non nuls */} {
		if _, err := PassDe(s); err != ErrPass {
			t.Errorf("%q accepté", s)
		}
	}
}

func TestCommandeHex(t *testing.T) {
	c, err := nouvelleCommande()
	if err != nil {
		t.Fatal(err)
	}
	s := c.String()
	if len(s) != 32 {
		t.Fatal(s)
	}
	if c2, ok := CommandeDe(s); !ok || c2 != c {
		t.Error("aller-retour")
	}
	for _, s := range []string{"", s[:31], s + "0", "0123456789ABCDEF0123456789abcdef", "0123456789abcdef0123456789abcdeg"} {
		if _, ok := CommandeDe(s); ok {
			t.Errorf("%q accepté", s)
		}
	}
}

// D42-43 : périodes de date à date. Le quantième d'ancrage est gardé : le 31 retombe sur le
// dernier jour des mois plus courts puis revient au 31.
func TestAjouterMois(t *testing.T) {
	j := func(a, m, d int) int64 { return time.Date(a, time.Month(m), d, 0, 0, 0, 0, time.UTC).Unix() }
	for _, c := range []struct {
		de       int64
		n, ancre int
		want     int64
	}{
		{j(2026, 3, 5), 1, 5, j(2026, 4, 5)},
		{j(2027, 1, 31), 1, 31, j(2027, 2, 28)},
		{j(2027, 2, 28), 1, 31, j(2027, 3, 31)},
		{j(2028, 1, 31), 1, 31, j(2028, 2, 29)}, // année bissextile
		{j(2026, 12, 19), 1, 19, j(2027, 1, 19)},
		{j(2026, 11, 19), 12, 19, j(2027, 11, 19)},
		{j(2028, 2, 29), 12, 29, j(2029, 2, 28)},
		{j(2029, 2, 28), 12, 29, j(2030, 2, 28)},
	} {
		if got := ajouterMois(c.de, c.n, c.ancre); got != c.want {
			t.Errorf("ajouterMois(%s, %d, %d) = %s", time.Unix(c.de, 0).UTC().Format("2006-01-02"), c.n, c.ancre, time.Unix(got, 0).UTC().Format("2006-01-02"))
		}
	}
	if moisDe(JoursMois) != 1 || moisDe(JoursAn) != 12 {
		t.Fatal("moisDe")
	}
}

// Tous les jours de départ de 2027 à 2029 (2028 bissextile), 40 périodes mensuelles à
// l'heure puis 4 annuels : chaque échéance tombe au quantième de départ, ou au dernier jour
// du mois s'il est plus court ; jamais de recul, jamais de dérive ; 28 à 31 jours par mois.
func TestAjouterMoisTousLesDeparts(t *testing.T) {
	dernierJour := func(a int, m time.Month) int { return time.Date(a, m+1, 0, 0, 0, 0, 0, time.UTC).Day() }
	for d := time.Date(2027, 1, 1, 0, 0, 0, 0, time.UTC); d.Year() < 2030; d = d.AddDate(0, 0, 1) {
		ancre, fin := d.Day(), d.Unix()
		for k := 1; k <= 40; k++ {
			suite := ajouterMois(fin, 1, ancre)
			s := time.Unix(suite, 0).UTC()
			a, m := d.Year(), int(d.Month())-1+k
			a, m = a+m/12, m%12
			if s.Year() != a || int(s.Month())-1 != m || s.Day() != min(ancre, dernierJour(a, time.Month(m+1))) {
				t.Fatalf("départ %s, mois %d : %s", d.Format("2006-01-02"), k, s.Format("2006-01-02"))
			}
			if j := (suite - fin) / 86400; j < 28 || j > 31 || (suite-fin)%86400 != 0 {
				t.Fatalf("départ %s, mois %d : %d jours", d.Format("2006-01-02"), k, j)
			}
			fin = suite
		}
		fin = d.Unix()
		for k := 1; k <= 4; k++ {
			suite := ajouterMois(fin, 12, ancre)
			s := time.Unix(suite, 0).UTC()
			if s.Year() != d.Year()+k || s.Month() != d.Month() || s.Day() != min(ancre, dernierJour(d.Year()+k, d.Month())) {
				t.Fatalf("départ %s, an %d : %s", d.Format("2006-01-02"), k, s.Format("2006-01-02"))
			}
			if j := (suite - fin) / 86400; j < 365 || j > 366 {
				t.Fatalf("départ %s, an %d : %d jours", d.Format("2006-01-02"), k, j)
			}
			fin = suite
		}
	}
}

// TestDescriptionExecution (D42-56) : exécution immédiate demandée, son heure et la renonciation
// à la rétractation ; plus de « prorata » ; 127 octets au plus pour toutes les formules.
func TestDescriptionExecution(t *testing.T) {
	fin := regexp.MustCompile(` ; exécution immédiate demandée 2026-11-18T11:06:40Z, renonciation à la rétractation$`)
	for _, o := range []Offre{Plus, Pro} {
		for _, j := range []int{JoursMois, JoursAn} {
			d := descriptionAvecExecution(Demande{Formule: Formule{o, j, Crypto}, RenonciationHeure: 1795000000})
			if len(d) > 127 || !regexp.MustCompile(`^Shhgone (Plus|Pro), 1 (mois|an) ;`).MatchString(d) || !fin.MatchString(d) ||
				regexp.MustCompile(`(?i)prorata`).MatchString(d) {
				t.Errorf("%q (%d octets)", d, len(d))
			}
		}
	}
}

// D42-111 (décision du propriétaire du 9 décembre) : « Illimité » est vrai pour les appels de
// Plus et Pro ; AppelsParJour n'est qu'un plafond anti-abus, au moins 10 fois l'usage humain
// (20 salons avec appels par jour, l'ancien plafond Pro), comme D42-106. Gratuit : aucun jeton.
func TestAppelsParJourAntiAbus(t *testing.T) {
	for _, o := range []Offre{Plus, Pro} {
		if n := AppelsParJour(o); n < 200 {
			t.Fatalf("offre %d : %d salons avec appels par jour, moins de 10 fois l'usage humain", o, n)
		}
	}
	if n := AppelsParJour(0); n != 0 {
		t.Fatalf("gratuit : %d", n)
	}
}
