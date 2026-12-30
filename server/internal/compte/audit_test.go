package compte

import (
	"context"
	"database/sql"
	"errors"
	"testing"
	"time"
)

// Une panique dans une transaction rend la seule connexion d'écriture : la suivante n'attend pas.
func TestPaniqueRendLaConnexion(t *testing.T) {
	b := nouveauBanc(t)
	func() {
		defer func() { recover() }()
		b.s.tx(func(*sql.Tx) error { panic("essai") })
	}()
	ctx, fin := context.WithTimeout(context.Background(), 2*time.Second)
	defer fin()
	if err := b.db.PingContext(ctx); err != nil {
		t.Fatal(err)
	}
}

// Les lectures n'attendent pas la connexion d'écriture, prise ici par une transaction.
func TestLecturesSansAttendreLEcriture(t *testing.T) {
	b := nouveauBanc(t)
	s := b.scene(t, "lea")
	app, site := b.session(t, s.app), b.session(t, s.site)
	b.demander(t, s.site, GesteSupprimer)
	banni, _, _ := b.inscrire(t, "tom")
	ban := b.ban(t, banni, 1)
	tx, err := b.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	for nom, lire := range map[string]func() error{
		"état":         func() error { x, err := b.s.Etat(site); return vu(err, x.Attente != nil && x.Attend) },
		"export":       func() error { x, err := b.s.Export(app); return vu(err, x.Attente != nil) },
		"coffre privé": func() error { _, _, err := b.s.LireCoffre(site, Prive); return vu(nil, errors.Is(err, ErrRecent)) },
		"bannissement": func() error { x, err := b.s.Ban(ban.ID); return vu(err, x == ban) },
		"pseudo":       func() error { l, err := b.s.PseudoVerifier(app, []byte("lea"), []byte("lea")); return vu(err, !l) },
	} {
		fini := make(chan error, 1)
		go func() { fini <- lire() }()
		select {
		case err := <-fini:
			if err != nil {
				t.Error(nom, err)
			}
		case <-time.After(2 * time.Second):
			t.Error(nom, ": attend l'écriture")
		}
	}
}

func vu(err error, ok bool) error {
	if err == nil && !ok {
		err = errors.New("réponse fausse")
	}
	return err
}
