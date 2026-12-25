package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"strings"
	"testing"

	"github.com/skoow/shhdrop/server/internal/config"
	"github.com/skoow/shhdrop/server/internal/store"
)

// Une erreur système (chemin d'un fichier de partage, donc son identifiant
// interne) n'est jamais recopiée sur la sortie d'erreur ; seuls les messages écrits pour
// l'exploitant le sont.
func TestPublicMessage(t *testing.T) {
	const id = "AAAAAAAAAAAAAAAAAAAAAA"
	sys := &fs.PathError{Op: "unlinkat", Path: "/data/blobs/" + id, Err: errors.New("input/output error")}
	tests := []struct {
		name string
		err  error
		want string // contenu attendu ; vide : message fixe seulement
		deny string
	}{
		{name: "erreur système", err: sys, deny: id},
		{name: "erreur système enveloppée", err: fmt.Errorf("purge : %w", sys), deny: id},
		{name: "message pour l'exploitant", err: shown("SHH_DATA_DIR /srv n'est pas vide"), want: "SHH_DATA_DIR /srv"},
		{name: "message enveloppé", err: fmt.Errorf("x : %w", shown("index.html absent")), want: "index.html absent"},
		{name: "base plus récente", err: store.ErrNewerSchema, want: "plus récente"},
		{name: "base antérieure", err: store.ErrOldSchema, want: "version antérieure"},
		{name: "salon périmé", err: store.ErrSalonsPerimes, want: "rotation_r"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := publicMessage(tt.err)
			if got == "" || (tt.want != "" && !strings.Contains(got, tt.want)) || (tt.deny != "" && strings.Contains(got, tt.deny)) {
				t.Fatalf("publicMessage = %q", got)
			}
		})
	}
}

// Une commande inconnue n'est jamais recopiée (elle peut contenir un secret
// collé par erreur, comme un lien).
func TestUnknownCommandNotEchoed(t *testing.T) {
	var out, errOut bytes.Buffer
	const secret = "https://shhdrop.example/#cle-secrete"
	if code := runCmd([]string{"shhdrop", secret}, &out, &errOut); code != 2 {
		t.Fatal(code)
	}
	if strings.Contains(errOut.String(), "cle-secrete") || out.Len() != 0 {
		t.Fatalf("argument recopié : %q", errOut.String())
	}
}

// SHH_SALONS_CLE_FILE posée sans salon (salons coupés) : le serveur démarre et le dit, une fois ;
// avec les salons, rien n'est dit.
func TestCleDesSalonsSansSalon(t *testing.T) {
	serveFn = func(context.Context, config.Config, io.Writer) error { return nil }
	t.Cleanup(func() { serveFn = serve })
	t.Setenv("SHH_DATA_DIR", t.TempDir())
	t.Setenv("SHH_ORIGIN", origineTest)
	t.Setenv("SHH_SALONS_CLE_FILE", "/run/secrets/shh_salons_cle")
	for salons, dit := range map[string]int{"0": 1, "1": 0} {
		t.Setenv("SHH_SALONS", salons)
		var out, errOut bytes.Buffer
		if code := runCmd([]string{"shhdrop", "serve"}, &out, &errOut); code != 0 {
			t.Fatalf("SHH_SALONS=%s : code %d, %q", salons, code, errOut.String())
		}
		if n := strings.Count(errOut.String(), "SHH_SALONS_CLE_FILE ignorée"); n != dit || dit == 0 && errOut.Len() != 0 {
			t.Fatalf("SHH_SALONS=%s : %q", salons, errOut.String())
		}
	}
}

// Une erreur de démarrage système n'est pas recopiée par run.
func TestServeErrorNotEchoed(t *testing.T) {
	var out, errOut bytes.Buffer
	t.Setenv("SHH_DATA_DIR", t.TempDir())
	appele := false
	serveFn = func(context.Context, config.Config, io.Writer) error {
		appele = true
		return &fs.PathError{Op: "open", Path: "/x/blobs/AAAAAAAAAAAAAAAAAAAAAA", Err: fs.ErrPermission}
	}
	t.Cleanup(func() { serveFn = serve })
	if code := runCmd([]string{"shhdrop", "serve"}, &out, &errOut); code != 1 || !appele {
		t.Fatal(code, appele)
	}
	if strings.Contains(errOut.String(), "AAAAAAAAAAAAAAAAAAAAAA") {
		t.Fatalf("erreur système recopiée : %q", errOut.String())
	}
}
