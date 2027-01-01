package maintenance

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestMessage(t *testing.T) {
	now := time.Unix(1_798_700_000, 0)
	f := filepath.Join(t.TempDir(), Message)
	m := NouveauMessage(f, func() time.Time { return now })
	voir := func(veut string) {
		t.Helper()
		now = now.Add(relectureCourte)
		if v := m.Etat(); v != veut {
			t.Fatalf("%q, attendu %q", v, veut)
		}
	}
	voir("")
	long := strings.Repeat("é", TexteMax)
	for _, s := range []string{"Coupure prévue ce soir\u00a0: 22 h.", long} {
		if err := PoserMessage(f, s); err != nil {
			t.Fatal(err)
		}
		voir(s)
	}
	if fi, _ := os.Stat(f); fi.Mode().Perm() != 0o600 {
		t.Fatal(fi.Mode())
	}
	for _, s := range []string{"", " ", long + "é", "a\nb", "a\u202eb", "\xff"} {
		if err := PoserMessage(f, s); !errors.Is(err, ErrAnnonce) {
			t.Fatalf("%q : %v", s, err)
		}
	}
	voir(long)
	// Fichier abîmé : rien n'est affiché.
	for _, s := range []string{"a\nb", strings.Repeat("a", 5000)} {
		if err := os.WriteFile(f, []byte(s), 0o600); err != nil {
			t.Fatal(err)
		}
		voir("")
	}
}

func TestVersionMin(t *testing.T) {
	now := time.Unix(1_798_700_000, 0)
	f := filepath.Join(t.TempDir(), VersionMin)
	plancher := Version{1, 2, 0}
	m := NouvelleVersionMin(f, plancher, func() time.Time { return now })
	voir := func(veut Version) {
		t.Helper()
		now = now.Add(relectureCourte)
		if v := m.Etat(); v != veut {
			t.Fatalf("%v, attendu %v", v, veut)
		}
	}
	voir(plancher)
	if err := PoserVersion(f, "1.10.3"); err != nil {
		t.Fatal(err)
	}
	voir(Version{1, 10, 3})
	for _, s := range []string{"", "1.4", "v1.4.0", "1.4.0 ", "0.0.0"} {
		if err := PoserVersion(f, s); !errors.Is(err, ErrAnnonce) {
			t.Fatalf("%q : %v", s, err)
		}
	}
	voir(Version{1, 10, 3})
	// Jamais sous le réglage du serveur ; fichier abîmé : ce réglage.
	for _, s := range []string{"1.1.9", "x", ""} {
		if err := os.WriteFile(f, []byte(s), 0o600); err != nil {
			t.Fatal(err)
		}
		voir(plancher)
	}
	if s := (Version{1, 10, 3}).String(); s != "1.10.3" {
		t.Fatal(s)
	}
}

func TestLireVersion(t *testing.T) {
	for _, c := range []struct {
		s  string
		v  Version
		ok bool
	}{
		{"1.4.0", Version{1, 4, 0}, true},
		{"0.0.1", Version{0, 0, 1}, true},
		{"12.345.99999", Version{12, 345, 99999}, true},
		{"", Version{}, false},
		{"1.4", Version{}, false},
		{"1.4.0.1", Version{}, false},
		{"1.4.", Version{}, false},
		{".4.0", Version{}, false},
		{"1..0", Version{}, false},
		{"1.4.0 ", Version{}, false},
		{"v1.4.0", Version{}, false},
		{"1.4.-1", Version{}, false},
		{"1.4.100000", Version{}, false},
		{"1.4.0-beta", Version{}, false},
	} {
		v, ok := LireVersion(c.s)
		if ok != c.ok || (ok && v != c.v) {
			t.Errorf("LireVersion(%q) = %v, %v", c.s, v, ok)
		}
	}
}

func FuzzLireVersion(f *testing.F) {
	for _, s := range []string{"", "1.4.0", "1..", "99999.99999.99999", "1.4.0\n"} {
		f.Add(s)
	}
	f.Fuzz(func(t *testing.T, s string) {
		v, ok := LireVersion(s)
		if ok && (len(s) > 17 || strings.Count(s, ".") != 2 || v[0] > 99999 || v[1] > 99999 || v[2] > 99999) {
			t.Fatalf("%q accepté : %v", s, v)
		}
	})
}
