package main

import (
	"bufio"
	"context"
	"database/sql"
	"io"
	"net/http"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/annuaire"
	"github.com/skoow/shhdrop/server/internal/compte"
)

// Clés des jetons tirées dès le démarrage, écoute déjà ouverte : la première requête les trouve prêtes.
// Arrêté au milieu, le serveur n'attend que la clé en cours.
func TestClesJetonsAuDemarrage(t *testing.T) {
	cfg := adminSetup(t)
	cfg.Listen, cfg.StorageMaxBytes = "127.0.0.1:0", 1<<30
	demarrer := func() (addr string, arreter func() time.Duration) {
		t.Helper()
		ctx, cancel := context.WithCancel(context.Background())
		pr, pw := io.Pipe()
		errc := make(chan error, 1)
		debut := time.Now()
		go func() { errc <- serve(ctx, cfg, pw); pw.Close() }()
		sc := bufio.NewScanner(pr)
		sc.Scan()
		t.Log("écoute après", time.Since(debut))
		go io.Copy(io.Discard, pr)
		return strings.TrimPrefix(sc.Text(), "SHH_LISTENING "), func() time.Duration {
			t.Helper()
			debut := time.Now()
			cancel()
			if err := <-errc; err != nil {
				t.Fatal(err)
			}
			return time.Since(debut)
		}
	}
	db, err := sql.Open("sqlite", "file:"+filepath.Join(cfg.DataDir, "comptes.db")+"?mode=ro&_pragma=busy_timeout(5000)")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	tirees := func() (n int) {
		t.Helper()
		if err := db.QueryRow(`SELECT count(*) FROM annuaire_cles`).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	_, arreter := demarrer()
	d := arreter()
	t.Log("arrêt aussitôt :", d, "; clés :", tirees())
	addr, arreter := demarrer()
	// Laissez-passer des deux heures qui viennent ; permis de l'exercice en cours, et du suivant à son approche.
	toutes := 3*(annuaire.JoursAvance+1) + 4 + 2
	if compte.Exercice(time.Now().AddDate(0, 0, 7)) != compte.Exercice(time.Now()) {
		toutes += 2
	}
	debut := time.Now()
	for tirees() < toutes {
		if time.Since(debut) > time.Minute {
			t.Fatal("clés tirées sans requête :", tirees())
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Log("toutes tirées après", time.Since(debut))
	debut = time.Now()
	res, err := http.Get("http://" + addr + "/api/directory/token-keys")
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	t.Log("première demande :", res.StatusCode, time.Since(debut))
	if res.StatusCode != http.StatusOK || tirees() != toutes {
		t.Fatal(res.StatusCode, tirees())
	}
	arreter()
}
