package paiement

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestLireSecret(t *testing.T) {
	dir := t.TempDir()
	ecrire := func(nom, contenu string, mode os.FileMode) string {
		p := filepath.Join(dir, nom)
		os.WriteFile(p, []byte(contenu), mode)
		os.Chmod(p, mode)
		return p
	}
	if s, err := LireSecret("X", ecrire("ok", "valeur-essai-abc\n", 0o400)); err != nil || s != "valeur-essai-abc" {
		t.Fatal(s, err)
	}
	if s, err := LireSecret("X", ecrire("crlf", "whsec_1\r\n", 0o600)); err != nil || s != "whsec_1" {
		t.Fatal(s, err)
	}
	for nom, p := range map[string]string{
		"droits larges": ecrire("large", "valeur-essai-abc", 0o644),
		"vide":          ecrire("vide", "\n", 0o400),
		"espace":        ecrire("espace", "sk test", 0o400),
		"trop long":     ecrire("long", strings.Repeat("a", 1025), 0o400),
		"absent":        filepath.Join(dir, "absent"),
		"dossier":       dir,
	} {
		_, err := LireSecret("SHH_X_FILE", p)
		if err == nil {
			t.Errorf("%s accepté", nom)
			continue
		}
		if strings.Contains(err.Error(), "valeur-essai-abc") || strings.Contains(err.Error(), "aaaa") {
			t.Errorf("%s : valeur dans le message", nom)
		}
	}
}
