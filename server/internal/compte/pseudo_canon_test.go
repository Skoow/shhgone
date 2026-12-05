package compte

import (
	"bytes"
	"encoding/hex"
	"encoding/json"
	"os"
	"slices"
	"strings"
	"testing"
)

// Audit R2 (5 décembre) : CanonPseudo (Go) donne exactement pseudo_canon du moteur Rust pour tout
// pseudo que le serveur accepte, prouvé par TOUS les vecteurs pseudo communs : compte-v3.json
// (pseudo, constants.reserves) et salon-v3.json (pseudo, même règle du moteur). Une entrée que le
// moteur refuse n'a jamais la forme acceptée par le serveur (PseudoExactForme).
func TestCanonPseudoVecteurs(t *testing.T) {
	lire := func(nom string, v any) {
		b, err := os.ReadFile("../../../engine/vectors/" + nom)
		if err != nil {
			t.Fatal(err)
		}
		if err := json.Unmarshal(b, v); err != nil {
			t.Fatal(nom, err)
		}
	}
	dehex := func(s string) []byte {
		b, err := hex.DecodeString(s)
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	// verifier : affiche (sortie de pseudo_valide), canon attendu (pseudo_canon) ; entree : saisie.
	acceptes, refuses := 0, 0
	verifier := func(src, label string, entree, affiche, canon []byte) {
		t.Helper()
		got, ok := CanonPseudo(affiche)
		if !ok {
			t.Errorf("%s %s : pseudo affiché %q refusé par le serveur", src, label, affiche)
			return
		}
		if !bytes.Equal(got, canon) {
			t.Errorf("%s %s : CanonPseudo(%q) = %q, moteur %q", src, label, affiche, got, canon)
		}
		if !CanonCorrespond(canon, affiche) || !CanonCorrespond(canon, bytes.ToLower(affiche)) {
			t.Errorf("%s %s : CanonCorrespond", src, label)
		}
		if !FormeCanonique(canon) {
			t.Errorf("%s %s : forme canonique %q", src, label, canon)
		}
		// Une saisie acceptée telle quelle par le serveur est déjà le pseudo affiché.
		if PseudoExactForme(entree) && !bytes.Equal(entree, affiche) {
			t.Errorf("%s %s : saisie %q acceptée, affichée %q", src, label, entree, affiche)
		}
		acceptes++
	}
	refuse := func(src, label string, entree []byte) {
		t.Helper()
		if PseudoExactForme(entree) {
			t.Errorf("%s %s : %q refusé par le moteur, accepté par le serveur", src, label, entree)
		}
		if _, ok := CanonPseudo(entree); ok {
			t.Errorf("%s %s : canon d'un pseudo refusé", src, label)
		}
		refuses++
	}

	var compte struct {
		Constants struct {
			Reserves []struct {
				Mot       string `json:"mot"`
				PCanonHex string `json:"p_canon_hex"`
			} `json:"reserves"`
		} `json:"constants"`
		Pseudo []struct {
			Label      string `json:"label"`
			EntreeHex  string `json:"entree_hex"`
			AfficheHex string `json:"affiche_hex"`
			PCanonHex  string `json:"p_canon_hex"`
			Reserve    bool   `json:"reserve"`
			Error      string `json:"error"`
		} `json:"pseudo"`
	}
	lire("compte-v3.json", &compte)
	for _, p := range compte.Pseudo {
		entree := dehex(p.EntreeHex)
		if p.Error != "" {
			if p.AfficheHex != "" || p.PCanonHex != "" {
				t.Fatalf("compte-v3 %s : vecteur d'erreur avec un résultat", p.Label)
			}
			refuse("compte-v3", p.Label, entree)
			continue
		}
		canon := dehex(p.PCanonHex)
		verifier("compte-v3", p.Label, entree, dehex(p.AfficheHex), canon)
		if slices.Contains(reserves, string(canon)) != p.Reserve {
			t.Errorf("compte-v3 %s : réservé %v", p.Label, p.Reserve)
		}
	}
	// Mots réservés accentués (« modérateur », « équipe »…) : leur canon n'est pas ASCII, aucun
	// pseudo permis (A-Z, a-z, 0-9) ne peut l'avoir ; ils restent dans reserves.txt sans effet.
	inaccessibles := 0
	for _, r := range compte.Constants.Reserves {
		canon := dehex(r.PCanonHex)
		if !slices.Contains(reserves, string(canon)) {
			t.Errorf("réservé %s absent de reserves.txt", r.Mot)
		}
		if !PseudoExactForme([]byte(r.Mot)) {
			if FormeCanonique(canon) {
				t.Errorf("réservé %s : canon ASCII d'un mot hors forme", r.Mot)
			}
			inaccessibles++
			continue
		}
		verifier("compte-v3 réservé", r.Mot, []byte(r.Mot), []byte(r.Mot), canon)
	}

	var salon struct {
		Pseudo []struct {
			Label string `json:"label"`
			In    struct {
				Hex    *string `json:"hex"`
				Repeat *struct {
					N    int    `json:"n"`
					Unit string `json:"unit"`
				} `json:"repeat"`
			} `json:"in"`
			OutHex *string `json:"out_hex"`
			KeyHex *string `json:"key_hex"`
			Error  string  `json:"error"`
		} `json:"pseudo"`
	}
	lire("salon-v3.json", &salon)
	for _, p := range salon.Pseudo {
		var entree []byte
		switch {
		case p.In.Hex != nil:
			entree = dehex(*p.In.Hex)
		case p.In.Repeat != nil:
			entree = bytes.Repeat(dehex(p.In.Repeat.Unit), p.In.Repeat.N)
		default:
			t.Fatalf("salon-v3 %s : entrée inconnue", p.Label)
		}
		if p.Error != "" {
			refuse("salon-v3", p.Label, entree)
			continue
		}
		if p.OutHex == nil || p.KeyHex == nil {
			t.Fatalf("salon-v3 %s : vecteur sans résultat", p.Label)
		}
		verifier("salon-v3", p.Label, entree, dehex(*p.OutHex), dehex(*p.KeyHex))
	}
	// Tous les vecteurs ont été rejoués (77 de compte-v3, 53 de salon-v3, les réservés).
	if acceptes < 40 || refuses < 70 || acceptes+refuses+inaccessibles != len(compte.Pseudo)+len(salon.Pseudo)+len(compte.Constants.Reserves) {
		t.Fatalf("vecteurs rejoués : %d acceptés, %d refusés", acceptes, refuses)
	}
}

// Cas à la main, en plus des vecteurs : chaque correspondance de CanonPseudo, et les refus.
func TestCanonPseudo(t *testing.T) {
	for _, c := range []struct{ in, out string }{
		{"Lea", "lea"}, {"LEA", "lea"}, {"le-a", "lea"}, {"Le_a", "lea"},
		{"B0b1", "bobl"}, {"Iris", "lrls"}, {"emma", "ernrna"}, {"MM", "rnrn"},
		{"x-1-y", "xly"}, {"42", "42"}, {"ab", "ab"}, {strings.Repeat("z", 24), strings.Repeat("z", 24)},
		{strings.Repeat("m", 24), strings.Repeat("rn", 24)},
	} {
		got, ok := CanonPseudo([]byte(c.in))
		if !ok || string(got) != c.out {
			t.Errorf("CanonPseudo(%q) = %q, %v ; attendu %q", c.in, got, ok, c.out)
		}
		if !CanonCorrespond([]byte(c.out), []byte(c.in)) {
			t.Errorf("CanonCorrespond(%q, %q)", c.out, c.in)
		}
	}
	for _, in := range []string{"", "a", "-ab", "ab-", "a--b", "a-_b", "lé", "a b", strings.Repeat("a", 25), "a.b", "Ａb"} {
		if _, ok := CanonPseudo([]byte(in)); ok {
			t.Errorf("CanonPseudo(%q) accepté", in)
		}
	}
	// Canon sans rapport, ou presque : refusé.
	for _, c := range [][2]string{{"libre", "admin"}, {"admin", "admin"}, {"emma", "emma"}, {"Lea", "Lea"}, {"lea ", "lea"}, {"", "lea"}} {
		if CanonCorrespond([]byte(c[0]), []byte(c[1])) {
			t.Errorf("CanonCorrespond(%q, %q) accepté", c[0], c[1])
		}
	}
}
