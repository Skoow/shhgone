package paiement

import (
	"testing"
	"time"
)

// TestRevoquerPorteur : le porteur révoque son pass (suppression du compte, conception §5.6) :
// jamais refusé (plus aucun renouvellement à arrêter d'abord, D42-44) ; révoqué, plus de jetons,
// paiement arrivé après non crédité ; déjà révoqué ou inconnu : aucune erreur (réponse neutre),
// aucune ligne créée ; un accès offert se révoque de même.
func TestRevoquerPorteur(t *testing.T) {
	b := nouveauBanc(t)
	c := b.commander(t, passN(1), plusMois)
	if err := b.webhook(t, confirme(c, "pi_1", Prix(Plus, JoursMois))); err != nil {
		t.Fatal(err)
	}
	// Commande seulement en attente (pass d'un autre porteur) : rien à révoquer, rien de changé.
	b.commander(t, passN(2), plusMois)
	if err := b.s.RevoquerPorteur(passN(2)); err != nil {
		t.Fatal(err)
	}
	if e := b.etat(t, passN(2)); e.Etat != "attente" {
		t.Fatal("commande en attente touchée", e)
	}
	if e := b.etat(t, passN(1)); e.Etat != "payee" {
		t.Fatal("pass d'un autre porteur touché", e)
	}
	b.now = b.now.Add(3 * 24 * time.Hour)
	if err := b.s.RevoquerPorteur(passN(1)); err != nil {
		t.Fatal(err)
	}
	if e := b.etat(t, passN(1)); e.Etat != "revoquee" || e.Fin != jourDe(b.now) {
		t.Fatal(e)
	}
	if n, _, _ := prendre(b.s, passN(1), 1); n != 0 {
		t.Fatal("jeton après révocation", n)
	}
	// Déjà révoqué, puis pass inconnu : rien, sans erreur.
	if err := b.s.RevoquerPorteur(passN(1)); err != nil {
		t.Fatal(err)
	}
	if err := b.s.RevoquerPorteur(passN(9)); err != nil {
		t.Fatal(err)
	}
	var n int
	if err := b.db.QueryRow(`SELECT count(*) FROM passes`).Scan(&n); err != nil || n != 1 {
		t.Fatal("ligne créée pour un pass inconnu", n, err)
	}
	// Une période arrivée après la révocation n'est pas créditée.
	if err := b.webhook(t, confirme(c, "pi_2", Prix(Plus, JoursMois))); err != nil {
		t.Fatal(err)
	}
	if e := b.etat(t, passN(1)); e.Etat != "revoquee" || e.Fin != jourDe(b.now) {
		t.Fatal("recrédité", e)
	}
	// Accès offert : révoqué par son porteur.
	p, _, err := b.s.Offrir(JoursOffertMois, "")
	if err != nil {
		t.Fatal(err)
	}
	if err := b.s.RevoquerPorteur(p); err != nil {
		t.Fatal(err)
	}
	if e := b.etat(t, p); e.Etat != "revoquee" {
		t.Fatal(e)
	}
}

// TestRevoquerBaseSansPrestataire : la révocation à la main hors du serveur (shhdrop admin
// paiement revoquer, base ouverte sans prestataire) n'est plus jamais refusée (D42-44 : aucun
// renouvellement à arrêter chez un prestataire) ; commande inconnue : false, sans erreur ;
// rejouée : sans effet.
func TestRevoquerBaseSansPrestataire(t *testing.T) {
	b := nouveauBanc(t)
	c := b.commander(t, passN(1), plusMois)
	if err := b.webhook(t, confirme(c, "pi_1", Prix(Plus, JoursMois))); err != nil {
		t.Fatal(err)
	}
	now := func() time.Time { return b.now }
	for i := 0; i < 2; i++ {
		if ok, err := RevoquerBase(b.db, now, c); !ok || err != nil {
			t.Fatal(i, ok, err)
		}
		if e := b.etat(t, passN(1)); e.Etat != "revoquee" || e.Fin != jourDe(b.now) {
			t.Fatal(i, e)
		}
	}
	if n, _, _ := prendre(b.s, passN(1), 1); n != 0 {
		t.Fatal("jeton après révocation", n)
	}
	var inconnue Commande
	inconnue[0] = 9
	if ok, err := RevoquerBase(b.db, now, inconnue); ok || err != nil {
		t.Fatal(ok, err)
	}
}
