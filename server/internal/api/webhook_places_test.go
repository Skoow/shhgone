package api

import (
	"net/netip"
	"testing"
)

// Les places de lecture des webhooks sont tenues
// sous la clé HMAC du jour du limiteur, jamais sous le préfixe /64 ou /48 en clair. Places de la
// connexion prises sous cette clé : le webhook suivant est refusé (503) sans lecture ; rendues,
// il passe. Avec le préfixe en clair, ces places ne compteraient pas et le premier passerait.
func TestPaiementWebhookPlacesSousCle(t *testing.T) {
	e := newEnvPaiement(t)
	corps := []byte(`{"id":"evt_1","object":"event"}`)
	k64, k48 := e.srv.lim.Key(netip.MustParseAddr("203.0.113.7")) // adresse de e.do par défaut
	var rendre []func()
	for i := 0; i < 2; i++ { // 2 places par connexion (NewFairSlots(32, 2, 4))
		f, err := corpsWebhook.Acquire(k64, k48)
		if err != nil {
			t.Fatal(err)
		}
		rendre = append(rendre, f)
	}
	if w := e.do(req{method: "POST", path: "/api/payment/webhook/nowpayments", body: corps}); w.Code != 503 || e.p.vuCorps != nil {
		t.Fatal(w.Code, w.Body.String())
	}
	for _, f := range rendre {
		f()
	}
	expect(t, e.do(req{method: "POST", path: "/api/payment/webhook/nowpayments", body: corps}), 200, `{}`)
}

// Revue du 1er décembre : des corps au goutte-à-goutte d'un seul bloc /48 (plusieurs /64) ne
// prennent que sa part (4 places) ; le webhook signé du prestataire, depuis un autre bloc, passe.
func TestPaiementWebhookUnBlocNeBloquePas(t *testing.T) {
	e := newEnvPaiement(t)
	var rendre []func()
	defer func() {
		for _, f := range rendre {
			f()
		}
	}()
	pris := 0
	for i := 0; i < 16; i++ {
		ip := netip.AddrFrom16([16]byte{0x20, 0x01, 0x0d, 0xb8, 0, 1, 0, byte(i), 0, 0, 0, 0, 0, 0, 0, 1})
		k64, k48 := e.srv.lim.Key(ip)
		for j := 0; j < 2; j++ {
			if f, err := corpsWebhook.Acquire(k64, k48); err == nil {
				rendre = append(rendre, f)
				pris++
			}
		}
	}
	if pris != 4 {
		t.Fatal("places prises par un seul /48 :", pris)
	}
	expect(t, e.do(req{method: "POST", path: "/api/payment/webhook/nowpayments", body: []byte(`{"id":"evt_1","object":"event"}`)}), 200, `{}`)
}
