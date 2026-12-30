package compte

import (
	"context"
	"database/sql"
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
