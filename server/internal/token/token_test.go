package token

import (
	"bytes"
	"strings"
	"testing"
	"time"
)

var t0 = time.Date(2026, 11, 4, 12, 0, 0, 0, time.UTC)

func newSigner(now *time.Time) *Signer {
	return New(bytes.Repeat([]byte{7}, 32), func() time.Time { return *now })
}

func TestValid(t *testing.T) {
	now := t0
	s := newSigner(&now)
	tok := s.Issue('d', "abc_-123", now.Add(time.Hour))
	if err := s.Check(tok, 'd', "abc_-123"); err != nil {
		t.Fatal(err)
	}
}

func TestExpired(t *testing.T) {
	now := t0
	s := newSigner(&now)
	tok := s.Issue('u', "id1", now.Add(time.Minute))
	now = t0.Add(time.Minute) // exp == now : refusé
	if err := s.Check(tok, 'u', "id1"); err == nil {
		t.Fatal("jeton expiré accepté")
	}
}

func TestWrongIDKind(t *testing.T) {
	now := t0
	s := newSigner(&now)
	tok := s.Issue('u', "id1", now.Add(time.Hour))
	if err := s.Check(tok, 'u', "id2"); err == nil {
		t.Fatal("autre id accepté")
	}
	if err := s.Check(tok, 'd', "id1"); err == nil {
		t.Fatal("autre type accepté")
	}
}

func TestOtherKey(t *testing.T) {
	now := t0
	s := newSigner(&now)
	other := New(bytes.Repeat([]byte{8}, 32), func() time.Time { return now })
	tok := other.Issue('d', "id1", now.Add(time.Hour))
	if err := s.Check(tok, 'd', "id1"); err == nil {
		t.Fatal("jeton d'une autre clé accepté")
	}
}

func TestTampered(t *testing.T) {
	now := t0
	s := newSigner(&now)
	tok := s.Issue('d', "id1", now.Add(time.Hour))
	p, m, _ := strings.Cut(tok, ".")
	flip := func(x string) string {
		b := []byte(x)
		if b[0] == 'A' {
			b[0] = 'B'
		} else {
			b[0] = 'A'
		}
		return string(b)
	}
	// Expiration modifiée dans la partie signée : elle est couverte par le MAC.
	forged := s.Issue('d', "id1", now.Add(2*time.Hour))
	fp, _, _ := strings.Cut(forged, ".")
	for _, bad := range []string{p + "." + flip(m), flip(p) + "." + m, fp + "." + m} {
		if err := s.Check(bad, 'd', "id1"); err == nil {
			t.Fatalf("jeton modifié accepté : %q", bad)
		}
	}
}

func TestMalformed(t *testing.T) {
	now := t0
	s := newSigner(&now)
	for _, bad := range []string{"", ".", "abc", "abc.", ".abc", "!!!.###", "a.b.c",
		strings.Repeat("A", 5000) + ".x", "AA.AA"} {
		if err := s.Check(bad, 'd', "id1"); err == nil {
			t.Fatalf("jeton malformé accepté : %q", bad)
		}
	}
}

// Une charge valide mais de longueur incohérente (signée avec la bonne clé) est refusée sans panique.
func TestBadLayoutSigned(t *testing.T) {
	now := t0
	s := newSigner(&now)
	for _, raw := range [][]byte{{}, {'d'}, {'d', 5, 'a'}, {'d', 0, 1, 2, 3}} {
		tok := s.encode(raw)
		if err := s.Check(tok, 'd', ""); err == nil {
			t.Fatalf("charge %v acceptée", raw)
		}
	}
}

func FuzzCheck(f *testing.F) {
	now := t0
	s := newSigner(&now)
	bon := s.Issue('d', "id1", now.Add(time.Hour))
	f.Add(bon)
	f.Add("x.y")
	f.Fuzz(func(t *testing.T, tok string) {
		if err := s.Check(tok, 'd', "id1"); (err == nil) != (tok == bon) {
			t.Fatalf("%q : %v", tok, err)
		}
	})
}

func TestCheckExp(t *testing.T) {
	now := t0
	s := newSigner(&now)
	exp := t0.Add(2 * time.Minute)
	tok := s.Issue(CaptchaShown, "captcha", exp)
	got, err := s.CheckExp(tok, CaptchaShown, "captcha")
	if err != nil || !got.Equal(exp) {
		t.Fatalf("CheckExp = %v %v", got, err)
	}
	if got, err := s.CheckExp(tok, FichierEnvoi, "captcha"); err == nil || !got.IsZero() {
		t.Fatal("type faux accepté")
	}
}

// La comparaison à math.MaxUint32 ne compilait pas en 32 bits ; le jeton
// contenant \n (ignoré par le base64 de Go) est refusé.
func TestTokenRejectsNewline(t *testing.T) {
	now := t0
	s := newSigner(&now)
	tok := s.Issue('d', "id", now.Add(time.Hour))
	for _, bad := range []string{tok[:5] + "\n" + tok[5:], tok + "\n", tok[:5] + "\r" + tok[5:]} {
		if err := s.Check(bad, 'd', "id"); err == nil {
			t.Fatalf("%q accepté", bad)
		}
	}
}

// Subject (spec §32 : aucun id dans le chemin) : rend l'id signé ; refuse un autre type, une autre clé, un jeton expiré ou modifié.
func TestSubject(t *testing.T) {
	now := t0
	s := newSigner(&now)
	tok := s.Issue('d', "AAECAwQFBgcICQoLDA0ODw", now.Add(time.Hour))
	id, err := s.Subject(tok, 'd')
	if err != nil || id != "AAECAwQFBgcICQoLDA0ODw" {
		t.Fatalf("Subject = %q, %v", id, err)
	}
	other := New(bytes.Repeat([]byte{8}, 32), func() time.Time { return now })
	for name, bad := range map[string]string{
		"autre type": s.Issue('u', "x", now.Add(time.Hour)),
		"autre clé":  other.Issue('d', "x", now.Add(time.Hour)),
		"modifié":    tok[:len(tok)-1] + string("AB"[(strings.IndexByte("AB", tok[len(tok)-1])+1)&1]),
		"vide":       "",
	} {
		if id, err := s.Subject(bad, 'd'); err == nil || id != "" {
			t.Fatalf("%s accepté (%q)", name, id)
		}
	}
	now = t0.Add(time.Hour)
	if _, err := s.Subject(tok, 'd'); err == nil {
		t.Fatal("jeton expiré accepté")
	}
}

// Jetons des fichiers de la messagerie : sujet binaire rendu tel quel, jamais acceptés l'un pour
// l'autre ni comme défi de l'anti-robot.
func TestFichierTypes(t *testing.T) {
	now := t0
	s := newSigner(&now)
	id := string([]byte{0, 255, '.', '\n'}) + strings.Repeat("\x80", 44)
	tous := []byte{CaptchaShown, FichierEnvoi, FichierLecture}
	for _, k := range tous {
		tok := s.Issue(k, id, now.Add(time.Hour))
		for _, l := range tous {
			if got, err := s.Subject(tok, l); (err == nil) != (k == l) || err == nil && got != id {
				t.Errorf("jeton %q lu comme %q : %v", k, l, err)
			}
		}
	}
}
