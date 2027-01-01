package maintenance

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestPorte(t *testing.T) {
	now := time.Unix(1_798_700_000, 0)
	f := filepath.Join(t.TempDir(), Ferme)
	p := NouvellePorte(f, func() time.Time { return now })
	voir := func(veut *Fermeture) {
		t.Helper()
		now = now.Add(relectureCourte)
		if e := p.Etat(); (e == nil) != (veut == nil) || e != nil && *e != *veut {
			t.Fatalf("%+v, attendu %+v", e, veut)
		}
	}
	voir(nil)
	dit := Fermeture{Texte: "Nous revenons vite.", Retour: now.Add(time.Hour).Unix()}
	if err := Fermer(f, dit, now); err != nil {
		t.Fatal(err)
	}
	if fi, _ := os.Stat(f); fi.Mode().Perm() != 0o600 {
		t.Fatal(fi.Mode())
	}
	voir(&dit)
	// Entre deux relectures, l'état connu sert.
	os.Remove(f)
	if p.Etat() == nil {
		t.Fatal("relu trop tôt")
	}
	voir(nil)
	// Échec fermé, sans message : fichier vide, abîmé, trop gros, ou illisible.
	for _, b := range []string{"", "x", `{"texte":"a\nb"}`, `{"texte":"` + strings.Repeat("a", 5000) + `"}`} {
		if err := os.WriteFile(f, []byte(b), 0o600); err != nil {
			t.Fatal(err)
		}
		voir(&Fermeture{})
	}
	os.Remove(f)
	if err := os.Mkdir(f, 0o700); err != nil {
		t.Fatal(err)
	}
	voir(&Fermeture{})
	if (*Porte)(nil).Etat() != nil {
		t.Fatal("sans porte : ouvert")
	}
}

func TestFermerRefuse(t *testing.T) {
	now := time.Unix(1_798_700_000, 0)
	f := filepath.Join(t.TempDir(), Ferme)
	for _, x := range []Fermeture{
		{Texte: strings.Repeat("é", TexteMax+1)}, {Texte: "a\nb"}, {Texte: "a\u202eb"}, {Texte: "\xff"},
		{Retour: now.Unix()}, {Retour: -1}, {Retour: now.Add(24*time.Hour + time.Second).Unix()},
	} {
		if err := Fermer(f, x, now); !errors.Is(err, ErrFermeture) {
			t.Fatalf("%+v : %v", x, err)
		}
	}
	if _, err := os.Stat(f); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("écrit malgré le refus")
	}
	if err := Fermer(f, Fermeture{Texte: strings.Repeat("é", TexteMax)}, now); err != nil {
		t.Fatal(err)
	}
}
