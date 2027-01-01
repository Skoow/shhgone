package main

import (
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/skoow/shhdrop/server/internal/lecture"
)

// tapes : un poste dont le clavier donne ces lignes, dans l'ordre.
func tapes(out *strings.Builder, lignes ...string) poste {
	return poste{out, func(string) ([]byte, error) {
		if len(lignes) == 0 {
			return nil, errors.New("plus rien à taper")
		}
		l := lignes[0]
		lignes = lignes[1:]
		return []byte(l + "\n"), nil
	}}
}

func TestCreer(t *testing.T) {
	public := filepath.Join(t.TempDir(), "cle.txt")
	var out strings.Builder
	p := poste{&out, nil}
	p.lireCache = func(string) ([]byte, error) {
		_, apres, _ := strings.Cut(out.String(), "hors ligne :\n\n  ")
		return []byte(apres[:48] + "\r\n"), nil
	}
	if err := p.creer(public); err != nil {
		t.Fatal(err)
	}
	prive, _ := p.lireCache("")
	cle, err := lecture.Lire(prive[:48])
	if err != nil {
		t.Fatal(err)
	}
	b, _ := os.ReadFile(public)
	if strings.TrimSpace(string(b)) != base64.RawURLEncoding.EncodeToString(cle.Publique()) {
		t.Fatal("clé publique")
	}
	if !strings.Contains(out.String(), "\x1b[3J") {
		t.Fatal("clé laissée à l'écran")
	}
	if err := p.creer(public); err == nil {
		t.Fatal("clé remplacée")
	}
	// Jamais confirmée : aucun fichier.
	autre := filepath.Join(t.TempDir(), "cle.txt")
	if err := tapes(&out, "a", "b", "c").creer(autre); err == nil {
		t.Fatal("clé non confirmée gardée")
	}
	if _, err := os.Stat(autre); !os.IsNotExist(err) {
		t.Fatal(err)
	}
}

func TestMontrer(t *testing.T) {
	var v map[string]any
	b, err := os.ReadFile("../../../engine/vectors/texte-scelle-v1.json")
	if err != nil || json.Unmarshal(b, &v) != nil {
		t.Fatal(err)
	}
	o := func(nom string) []byte { x, _ := hex.DecodeString(v[nom].(string)); return x }
	ecrire := func(d lecture.Dossier) string {
		d.Version = lecture.VersionDossier
		f := filepath.Join(t.TempDir(), "d.json")
		j, _ := json.Marshal(d)
		if err := os.WriteFile(f, j, 0o600); err != nil {
			t.Fatal(err)
		}
		return f
	}
	bonne, autre := lecture.Ecrire([32]byte(o("graine"))), lecture.Ecrire([32]byte{1})
	textes := []lecture.Texte{{Scelle: o("contestation")}, {Motif: 2, Jour: 20820, Scelle: o("signalement")}}
	f := ecrire(lecture.Dossier{Nom: "lea\x1b[2J\u202e", IK: o("ik"), Textes: textes, Restent: 3})

	var out strings.Builder
	if err := tapes(&out, bonne).montrer([]string{f}); err != nil {
		t.Fatal(err)
	}
	s := out.String()
	for _, x := range []string{"=== lea[2J : 2 texte(s), 3 plus anciens pas montrés ===", "Contestation, 01/01/2027\n  Aucun texte.", "Arnaque, 02/01/2027\n  | Il me menace.\n  | Tous les soirs"} {
		if !strings.Contains(s, x) {
			t.Errorf("%q absent de %s", x, s)
		}
	}
	if strings.ContainsAny(s, "\x1b\u202e") || strings.Contains(s, "Illisible") || strings.Contains(s, "Attention") || strings.Contains(s, bonne) {
		t.Fatal(s)
	}
	// Nouvelle clé d'abord, puis l'ancienne.
	out.Reset()
	if err := tapes(&out, autre, bonne).montrer([]string{f}); err != nil || strings.Contains(out.String(), "Illisible") {
		t.Fatal(err, out.String())
	}
	out.Reset()
	if err := tapes(&out, autre, "").montrer([]string{f}); err != nil || strings.Count(out.String(), "Illisible") != 2 {
		t.Fatal(err, out.String())
	}
	// Serveur menteur : un texte montré sous une autre personne ou un autre motif.
	textes[1].Motif = 5
	for _, d := range []lecture.Dossier{{IK: o("ik"), Textes: textes[1:]}, {IK: make([]byte, 32), Textes: textes[:1]}} {
		out.Reset()
		if err := tapes(&out, bonne).montrer([]string{ecrire(d)}); err != nil || strings.Count(out.String(), "Attention") != 1 {
			t.Fatal(err, out.String())
		}
	}
	if err := tapes(&out, "fausse").montrer([]string{f}); !errors.Is(err, lecture.ErrCle) {
		t.Fatal(err)
	}
}

// Aucune connexion possible : rien du programme n'importe « net ».
func TestSansReseau(t *testing.T) {
	for _, systeme := range []string{"linux", "darwin", "windows"} {
		c := exec.Command("go", "list", "-deps", ".")
		c.Env = append(os.Environ(), "GOOS="+systeme)
		l, err := c.Output()
		if err != nil {
			t.Fatal(err)
		}
		for p := range strings.FieldsSeq(string(l)) {
			if p == "net" || strings.HasPrefix(p, "net/") {
				t.Error(systeme, p)
			}
		}
	}
}
