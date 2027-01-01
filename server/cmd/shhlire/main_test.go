package main

import (
	"encoding/base64"
	"errors"
	"os"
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
