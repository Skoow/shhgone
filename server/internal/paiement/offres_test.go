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
		re := regexp.MustCompile(`(?m)^\s*` + o.String() + `: \{[^}]*shares: (\d+), month: (\d+), year: (\d+) \}`)
		m := re.FindSubmatch(src)
		if m == nil {
			t.Fatalf("%s introuvable dans PAID (limits.ts)", o)
		}
		if n, _ := strconv.Atoi(string(m[1])); n != o.Detail().JetonsPeriod {
			t.Errorf("%s : %d jetons par période au serveur, %d partages sur le site", o, o.Detail().JetonsPeriod, n)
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
	// Tout moyen autre que la crypto est refusé : 1 (carte, Stripe) et 2 (PayPal) retirés le
	// 1er décembre 2026, 0 (absent) et toute autre valeur.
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
	if Plus.Detail().JetonsPeriod != 30 || Pro.Detail().JetonsPeriod != 100 {
		t.Error("réserves de jetons (spec §38.8.1)")
	}
}

func TestVentiler(t *testing.T) {
	cas := []struct {
		r      Regime
		pays   string
		ttc    int64
		ht, tv int64
	}{
		{OSS, "FR", 700, 583, 117},      // 7 / 1,2 = 5,8333
		{OSS, "DE", 700, 588, 112},      // 7 / 1,19 = 5,882
		{OSS, "HU", 20000, 15748, 4252}, // 200 / 1,27 = 157,48
		{OSS, "FI", 7000, 5578, 1422},   // 70 / 1,255 = 55,777
		{OSS, "LU", 2000, 1709, 291},    // 20 / 1,17 = 17,094
		{France, "DE", 700, 583, 117},
		{Franchise, "DE", 700, 700, 0},
	}
	for _, c := range cas {
		v, err := Ventiler(c.r, c.pays, c.ttc)
		if err != nil || v.HT != c.ht || v.TVA != c.tv || v.HT+v.TVA != c.ttc {
			t.Errorf("%v %s %d : %+v %v", c.r, c.pays, c.ttc, v, err)
		}
	}
	for _, p := range []string{"GB", "CH", "fr", "", "EL", "XX"} {
		if _, err := Ventiler(OSS, p, 700); err != ErrPays {
			t.Errorf("%q accepté", p)
		}
	}
	if _, err := Ventiler(0, "FR", 700); err == nil {
		t.Error("régime inconnu accepté")
	}
	// Taux publiés pour la note de vente du site : ceux de Ventiler, pour les 27 pays.
	for _, r := range []Regime{Franchise, France, OSS} {
		ta := TauxAppliques(r)
		if len(ta) != 27 {
			t.Fatalf("%v : %d pays", r, len(ta))
		}
		for _, p := range Pays() {
			v, _ := Ventiler(r, p, 700)
			if ta[p] != v.Taux {
				t.Errorf("%v %s : %d, %d attendu", r, p, ta[p], v.Taux)
			}
		}
	}
	if TauxAppliques(Franchise)["DE"] != 0 || TauxAppliques(France)["DE"] != 2000 || TauxAppliques(OSS)["DE"] != 1900 {
		t.Error("taux appliqués")
	}
	if Franchise.String() != "franchise" || France.String() != "france" || OSS.String() != "oss" || Regime(0).String() != "" {
		t.Error("noms des régimes")
	}
	// Chaque pays, chaque prix : HT + TVA = TTC, TVA ≥ 0, et l'arrondi est le plus proche.
	for _, p := range Pays() {
		for _, ttc := range []int64{700, 2000, 7000, 20000} {
			v, err := Ventiler(OSS, p, ttc)
			if err != nil || v.HT+v.TVA != ttc || v.TVA < 0 {
				t.Fatal(p, ttc, v, err)
			}
			exact := float64(ttc) * 10000 / float64(10000+v.Taux)
			if d := float64(v.HT) - exact; d > 0.5 || d < -0.5 {
				t.Errorf("%s %d : HT %d, exact %f", p, ttc, v.HT, exact)
			}
		}
	}
	if len(Pays()) != 27 {
		t.Error("27 États membres attendus", len(Pays()))
	}
	for i := 1; i < len(tauxUE); i++ {
		if tauxUE[i-1].pays >= tauxUE[i].pays {
			t.Error("table non triée", tauxUE[i].pays)
		}
	}
}

func TestRegimeDe(t *testing.T) {
	for s, r := range map[string]Regime{"franchise": Franchise, "france": France, "oss": OSS} {
		if g, ok := RegimeDe(s); !ok || g != r {
			t.Error(s)
		}
	}
	if _, ok := RegimeDe("OSS"); ok {
		t.Error("casse")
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
