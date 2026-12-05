package api

import (
	"encoding/base64"
	"testing"

	"github.com/skoow/shhdrop/server/internal/paiement"
)

// TestPaiementRevoquer : POST /api/payment/revoke (conception du paiement §5.6) : un pass
// rattaché à aucun compte (accès offert jamais rangé) est révoqué tout de suite ; état
// « revoquee » ; déjà révoqué ou pass inconnu : 204 sans corps (réponse neutre) ; pass mal formé
// ou corps : 400.
func TestPaiementRevoquer(t *testing.T) {
	e := newEnvPaiement(t)
	pass, _, err := e.p.svc.Offrir(paiement.JoursOffertMois, "")
	if err != nil {
		t.Fatal(err)
	}
	hp := map[string]string{"X-Shh-Pass": base64.RawURLEncoding.EncodeToString(pass[:])}
	for range 2 { // révoqué, puis déjà révoqué : même réponse
		w := e.do(req{method: "POST", path: "/api/payment/revoke", hdr: hp})
		if w.Code != 204 || w.Body.Len() != 0 {
			t.Fatal(w.Code, w.Body.String())
		}
	}
	if e, err := e.p.svc.EtatDe(pass); err != nil || e.Etat != "revoquee" {
		t.Fatal(e, err)
	}
	// Pass inconnu : même réponse qu'un pass révoqué.
	if w := e.do(req{method: "POST", path: "/api/payment/revoke", hdr: map[string]string{"X-Shh-Pass": passB64(9)}}); w.Code != 204 || w.Body.Len() != 0 {
		t.Fatal(w.Code, w.Body.String())
	}
	expect(t, e.do(req{method: "POST", path: "/api/payment/revoke"}), 400, badRequest)
	expect(t, e.do(req{method: "POST", path: "/api/payment/revoke", hdr: map[string]string{"X-Shh-Pass": passB64(1)[:42]}}), 400, badRequest)
	expect(t, e.do(req{method: "POST", path: "/api/payment/revoke", hdr: hp, body: []byte(`{"x":1}`)}), 400, badRequest)
}

// OFFRES-11 et décision du propriétaire du 6 décembre (campagne d'essais, n° 14) : un pass payé
// est rattaché au compte qui l'a commandé ; quiconque connaît P reçoit la même réponse neutre
// (204), mais le pass n'est PAS révoqué : seuls le bannissement ou la suppression de ce compte
// l'arrêtent (sur le serveur).
func TestPaiementRevoquerPassRattache(t *testing.T) {
	e := newEnvPaiement(t)
	hp := map[string]string{"X-Shh-Pass": passB64(1)}
	if w := e.do(req{method: "POST", path: "/api/payment/order", hdr: hp, body: e.preuve(t, corpsCommande, "")}); w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	c := e.p.vu[0].Commande
	e.p.evs = []paiement.Evenement{{Sorte: paiement.Confirme, Commande: c, AvecCommande: true, Ref: "pi_1", Montant: 1000, Devise: "eur"}}
	e.crediter(t, []byte(`{"id":"evt"}`))
	w := e.do(req{method: "POST", path: "/api/payment/revoke", hdr: hp})
	if w.Code != 204 || w.Body.Len() != 0 {
		t.Fatal(w.Code, w.Body.String())
	}
	var p paiement.Pass
	b, _ := base64.RawURLEncoding.DecodeString(passB64(1))
	copy(p[:], b)
	if et, err := e.p.svc.EtatDe(p); err != nil || et.Etat != "payee" {
		t.Fatal("pass rattaché révoqué par un porteur :", et, err)
	}
}
