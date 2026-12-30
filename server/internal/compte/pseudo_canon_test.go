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
// (pseudo, constants.reserves) et salon-v4.json (pseudo du salon). Une entrée que le moteur
// refuse n'a jamais la forme acceptée par le serveur (PseudoExactForme).
// Depuis la décision du propriétaire du 6 décembre (campagne d'essais, n° 27), un pseudo de SALON
// peut porter des accents (pseudo_salon_valide : « Léa », « Chloé ») ; celui du COMPTE reste
// A-Z, a-z, 0-9 et « _ » (D42-159). Un vecteur du salon accentué est donc refusé comme
// pseudo de compte, et sa clé d'unicité (pseudo_salon_canon : sans les accents) a la forme
// canonique ASCII ; un vecteur du salon sans accent suit exactement la règle du compte. Les pseudos à
// tiret ou de 2 caractères, encore lus par le moteur (« nouveau » faux), sont refusés ici (D42-221).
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
	acceptes, refuses, salonSeul, anciens := 0, 0, 0, 0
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
			Nouveau    bool   `json:"nouveau"`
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
		if !p.Nouveau {
			refuse("compte-v3 ancien", p.Label, dehex(p.AfficheHex))
			refuses, anciens = refuses-1, anciens+1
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
	lire("salon-v4.json", &salon)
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
		affiche, cle := dehex(*p.OutHex), dehex(*p.KeyHex)
		if !utf8Ascii(affiche) {
			// Accents permis dans le salon seulement (n° 27) : refusé comme pseudo de compte.
			if PseudoExactForme(entree) || PseudoExactForme(affiche) {
				t.Errorf("salon-v3 %s : pseudo accentué %q accepté comme pseudo de compte", p.Label, affiche)
			}
			if _, ok := CanonPseudo(affiche); ok {
				t.Errorf("salon-v3 %s : canon de compte d'un pseudo accentué", p.Label)
			}
			if !FormeCanonique(cle) {
				t.Errorf("salon-v3 %s : clé du salon %q hors de la forme canonique", p.Label, cle)
			}
			salonSeul++
			continue
		}
		if len(affiche) < 3 || bytes.Contains(affiche, []byte("-")) {
			refuse("salon-v3 ancien", p.Label, affiche)
			refuses, anciens = refuses-1, anciens+1
			continue
		}
		verifier("salon-v3", p.Label, entree, affiche, cle)
	}
	// Tous les vecteurs ont été rejoués (compte-v3, salon-v3, les réservés), dont au moins un
	// pseudo accentué du salon.
	if acceptes < 40 || refuses < 70 || salonSeul < 1 || anciens < 1 ||
		acceptes+refuses+inaccessibles+salonSeul+anciens != len(compte.Pseudo)+len(salon.Pseudo)+len(compte.Constants.Reserves) {
		t.Fatalf("vecteurs rejoués : %d acceptés, %d refusés, %d du salon seulement", acceptes, refuses, salonSeul)
	}
}

// Cas à la main, en plus des vecteurs : chaque correspondance de CanonPseudo, et les refus.
func TestCanonPseudo(t *testing.T) {
	for _, c := range []struct{ in, out string }{
		{"Lea", "lea"}, {"LEA", "lea"}, {"Le_a", "lea"}, {"lea__", "lea"},
		{"B0b1", "bobl"}, {"Iris", "lrls"}, {"emma", "ernrna"}, {"MMM", "rnrnrn"},
		{"x_1_y", "xly"}, {"ab_", "ab"}, {"a_b", "ab"}, {"420", "42o"}, {strings.Repeat("z", 24), strings.Repeat("z", 24)},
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
	for _, in := range []string{"", "a", "ab", "42", "-ab", "_ab", "a__", "le-a", "ab-", "lé", "a b", strings.Repeat("a", 25), "a.b", "Ａb"} {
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

// utf8Ascii : b n'a que des octets ASCII.
func utf8Ascii(b []byte) bool {
	for _, c := range b {
		if c >= 0x80 {
			return false
		}
	}
	return true
}
