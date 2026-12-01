package paiement

import "testing"

// TestRemboursementDUnSecondPaiement (revue du 1er décembre) : une commande payée deux fois (le
// second paiement, d'un montant inattendu, ne crédite rien) dont un seul paiement est remboursé
// n'est pas révoquée d'office ; un remboursement d'un paiement inconnu de la commande non plus.
// L'anomalie est comptée, le propriétaire tranche à la main.
func TestRemboursementDUnSecondPaiement(t *testing.T) {
	b := nouveauBanc(t)
	plusMois := Formule{Plus, JoursMois, Crypto}
	c := b.commander(t, passN(1), plusMois)
	if err := b.webhook(t, confirme(c, "pi_1", Prix(Plus, JoursMois))); err != nil {
		t.Fatal(err)
	}
	b.webhook(t, confirme(c, "pi_2", 123)) // second paiement, montant inattendu
	if err := b.webhook(t, Evenement{Sorte: Revoque, Ref: "pi_2", Commande: c, AvecCommande: true}); err != nil {
		t.Fatal(err)
	}
	if e := b.etat(t, passN(1)); e.Etat != "payee" {
		t.Fatal("révoqué par le remboursement du second paiement :", e)
	}
	// Paiement inconnu de la commande : aucun effet.
	c2 := b.commander(t, passN(2), plusMois)
	if err := b.webhook(t, confirme(c2, "pi_3", Prix(Plus, JoursMois))); err != nil {
		t.Fatal(err)
	}
	if err := b.webhook(t, Evenement{Sorte: Revoque, Ref: "pi_autre", Commande: c2, AvecCommande: true}); err != nil {
		t.Fatal(err)
	}
	if e := b.etat(t, passN(2)); e.Etat != "payee" {
		t.Fatal("révoqué par un paiement inconnu :", e)
	}
	// Le paiement de la commande, seul : révoqué.
	if err := b.webhook(t, Evenement{Sorte: Revoque, Ref: "pi_3", Commande: c2, AvecCommande: true}); err != nil {
		t.Fatal(err)
	}
	if e := b.etat(t, passN(2)); e.Etat != "revoquee" {
		t.Fatal("non révoqué :", e)
	}
}
