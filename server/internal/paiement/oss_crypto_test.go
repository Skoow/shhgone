package paiement

import (
	"context"
	"path/filepath"
	"testing"
	"time"
)

// TestCryptoRefuseEnOSS : sous le régime OSS, la crypto n'est ni proposée ni acceptée (conception
// §9.1, S3 : une seule preuve de localisation). Depuis D42-44 c'est le seul moyen : sous OSS plus
// rien n'est vendable (la configuration refuse ce cas au démarrage, config/paiement.go ; depuis
// D42-45 le pays n'est plus demandé et Ventiler refuse aussi ce régime), mais les
// webhooks restent lus (paiement tardif ou remboursement d'une commande d'avant le changement).
func TestCryptoRefuseEnOSS(t *testing.T) {
	for _, r := range []Regime{Franchise, France, OSS} {
		db, err := OuvrirBase(filepath.Join(t.TempDir(), "paiements.db"))
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { db.Close() })
		now := func() time.Time { return time.Date(2026, 11, 24, 10, 0, 0, 0, time.UTC) }
		crypto := &faux{moyen: Crypto, url: "https://paie.example/x/1"}
		s, err := NewService(Config{DB: db, Now: now, Origine: "https://shhgone.test", Regime: r,
			Prestataires: []Prestataire{crypto}})
		if err != nil {
			t.Fatal(err)
		}
		m := s.Moyens()
		_, cerr := s.Commander(context.Background(), passN(byte(r)), Formule{Plus, JoursAn, Crypto}, true)
		if r == OSS {
			if len(m) != 0 || cerr != ErrMoyen || len(crypto.vu) != 0 {
				t.Errorf("oss : moyens %v, commande %v, appels %d", m, cerr, len(crypto.vu))
			}
			var n int
			db.QueryRow(`SELECT count(*) FROM commandes`).Scan(&n)
			if n != 0 {
				t.Error("oss : commande créée", n)
			}
		} else if len(m) != 1 || m[0] != Crypto || cerr != nil || len(crypto.vu) != 1 {
			t.Errorf("%v : moyens %v, commande %v", r, m, cerr)
		}
		// Webhooks de la crypto toujours reconnus.
		if s.PrestataireDe("faux") != Prestataire(crypto) {
			t.Error(r, "webhooks de la crypto plus lus")
		}
		if s.PrestataireDe("stripe") != nil || s.PrestataireDe("paypal") != nil || s.PrestataireDe("") != nil {
			t.Error(r, "prestataire retiré encore reconnu")
		}
	}
}

// Commande passée sous « france », serveur redémarré sous « oss » : le paiement tardif est
// crédité, le remboursement révoque (les webhooks ne dépendent pas du régime).
func TestWebhookApresPassageEnOSS(t *testing.T) {
	b := nouveauBanc(t)
	c := b.commander(t, passN(1), plusMois)
	var err error
	b.s, err = NewService(Config{DB: b.db, Now: func() time.Time { return b.now }, Origine: "https://shhgone.test", Regime: OSS,
		Prestataires: []Prestataire{b.f}})
	if err != nil {
		t.Fatal(err)
	}
	if err := b.webhook(t, confirme(c, "np_1", 700)); err != nil {
		t.Fatal(err)
	}
	if e := b.etat(t, passN(1)); e.Etat != "payee" || e.Fin != jourDe(b.now)+30*jourS {
		t.Fatal("paiement tardif non crédité", e)
	}
	if err := b.webhook(t, Evenement{Sorte: Revoque, Ref: "np_1"}); err != nil {
		t.Fatal(err)
	}
	if e := b.etat(t, passN(1)); e.Etat != "revoquee" {
		t.Fatal(e)
	}
}
