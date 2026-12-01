package config

import (
	"maps"
	"strings"
	"testing"
)

// paiementOK : configuration complète et valide (NOWPayments, seul prestataire depuis D42-44).
func paiementOK() map[string]string {
	return map[string]string{
		"SHH_DATA_DIR": "/d", "SHH_ORIGIN": "https://shhgone.com", "SHH_PAIEMENT": "1", "SHH_TVA": "france",
		"SHH_NOWPAYMENTS_CLE_FILE": "/run/secrets/np_cle", "SHH_NOWPAYMENTS_IPN_FILE": "/run/secrets/np_ipn",
	}
}

func sans(kv map[string]string, ks ...string) map[string]string {
	m := maps.Clone(kv)
	for _, k := range ks {
		delete(m, k)
	}
	return m
}

func TestPaiementDefautDesactive(t *testing.T) {
	env(t, map[string]string{"SHH_DATA_DIR": "/d"})
	c, err := FromEnv()
	if err != nil || c.Paiement || c.Pay != (Paiement{}) {
		t.Fatalf("%v %+v %v", c.Paiement, c.Pay, err)
	}
}

func TestPaiementValide(t *testing.T) {
	env(t, paiementOK())
	c, err := FromEnv()
	if err != nil {
		t.Fatal(err)
	}
	want := Paiement{TVA: "france", NOWPaymentsCleFile: "/run/secrets/np_cle", NOWPaymentsIPNFile: "/run/secrets/np_ipn"}
	if p := c.Pay; !c.Paiement || p != want || !p.AvecNOWPayments() {
		t.Fatalf("%+v", p)
	}
	// Franchise ; bac à sable.
	for _, kv := range []map[string]string{
		avec(paiementOK(), "SHH_TVA", "franchise"),
		avec(paiementOK(), "SHH_PAIEMENT_ESSAI", "1"),
	} {
		env(t, kv)
		c, err := FromEnv()
		if err != nil || !c.Paiement || c.Pay.Essai != (kv["SHH_PAIEMENT_ESSAI"] == "1") {
			t.Errorf("%v : %+v %v", kv, c.Pay, err)
		}
	}
}

func TestPaiementRefus(t *testing.T) {
	cas := map[string]map[string]string{
		"sans origine":            sans(paiementOK(), "SHH_ORIGIN"),
		"sans TVA":                sans(paiementOK(), "SHH_TVA"),
		"TVA inconnue":            avec(paiementOK(), "SHH_TVA", "OSS"),
		"aucun prestataire":       {"SHH_DATA_DIR": "/d", "SHH_ORIGIN": "https://shhgone.com", "SHH_PAIEMENT": "1", "SHH_TVA": "france"},
		"NOWPayments sans IPN":    sans(paiementOK(), "SHH_NOWPAYMENTS_IPN_FILE"),
		"NOWPayments sans clé":    sans(paiementOK(), "SHH_NOWPAYMENTS_CLE_FILE"),
		"secret dans les données": avec(paiementOK(), "SHH_NOWPAYMENTS_IPN_FILE", "/d/np_ipn"),
		"secret relatif":          avec(paiementOK(), "SHH_NOWPAYMENTS_CLE_FILE", "np_cle"),
		"SHH_PAIEMENT=oui":        avec(paiementOK(), "SHH_PAIEMENT", "oui"),
		"essai=2":                 avec(paiementOK(), "SHH_PAIEMENT_ESSAI", "2"),
	}
	for nom, kv := range cas {
		env(t, kv)
		if _, err := FromEnv(); err == nil {
			t.Errorf("%s accepté", nom)
		}
	}
	// Prestataire à moitié configuré : refusé même paiement désactivé.
	env(t, sans(avec(paiementOK(), "SHH_PAIEMENT", "0"), "SHH_NOWPAYMENTS_IPN_FILE"))
	if _, err := FromEnv(); err == nil {
		t.Error("NOWPayments à moitié accepté, paiement désactivé")
	}
	// Désactivé mais complet : accepté, rien d'actif.
	env(t, avec(paiementOK(), "SHH_PAIEMENT", "0"))
	if c, err := FromEnv(); err != nil || c.Paiement {
		t.Error(c.Paiement, err)
	}
}

// D42-44 : la crypto, seul moyen, n'est pas vendue sous le régime OSS (une seule preuve de
// localisation) : SHH_PAIEMENT=1 avec SHH_TVA=oss est refusé au démarrage, avec un message qui
// nomme la cause, plutôt qu'un paiement « activé » qui ne vend rien. Paiement désactivé : « oss »
// reste une valeur connue, acceptée.
func TestPaiementOSSRefuse(t *testing.T) {
	env(t, avec(paiementOK(), "SHH_TVA", "oss"))
	_, err := FromEnv()
	if err == nil || !strings.Contains(err.Error(), "SHH_TVA=oss") {
		t.Fatal("SHH_PAIEMENT=1 avec SHH_TVA=oss :", err)
	}
	env(t, avec(avec(paiementOK(), "SHH_TVA", "oss"), "SHH_PAIEMENT_ESSAI", "1"))
	if _, err := FromEnv(); err == nil {
		t.Fatal("oss accepté en essai")
	}
	env(t, avec(avec(paiementOK(), "SHH_TVA", "oss"), "SHH_PAIEMENT", "0"))
	if c, err := FromEnv(); err != nil || c.Paiement || c.Pay.TVA != "oss" {
		t.Fatal("oss, paiement désactivé :", c.Pay, err)
	}
}

// Les variables de Stripe et de PayPal ne sont plus lues (D42-44) : un serveur déjà installé peut
// encore les porter, même fausses, à moitié posées ou dans SHH_DATA_DIR, sans erreur et sans
// effet ; elles ne remplacent pas NOWPayments ; leur valeur n'apparaît dans aucun message.
func TestPaiementAnciennesVariablesIgnorees(t *testing.T) {
	anciennes := map[string]string{
		"SHH_STRIPE_CLE_FILE": "/run/secrets/stripe_cle", "SHH_STRIPE_WEBHOOK_FILE": "/run/secrets/stripe_webhook", "SHH_STRIPE_TAXE": "1",
		"SHH_PAYPAL_CLIENT_ID": "AbC-123_x", "SHH_PAYPAL_SECRET_FILE": "/run/secrets/paypal", "SHH_PAYPAL_WEBHOOK_ID": "8PT597110X687430LKGECATA",
		"SHH_PAYPAL_PLANS": "plus-mois=P-1PM,plus-an=P-1PA,pro-mois=P-1RM,pro-an=P-1RA",
	}
	fausses := map[string]string{
		"SHH_STRIPE_CLE_FILE": "/d/stripe", "SHH_STRIPE_WEBHOOK_FILE": "relatif", "SHH_STRIPE_TAXE": "true",
		"SHH_PAYPAL_CLIENT_ID": "secret valeur", "SHH_PAYPAL_SECRET_FILE": "", "SHH_PAYPAL_WEBHOOK_ID": strings.Repeat("A", 65),
		"SHH_PAYPAL_PLANS": "plus-jour=X-1",
	}
	sansRien, err := func() (Config, error) { env(t, paiementOK()); return FromEnv() }()
	if err != nil {
		t.Fatal(err)
	}
	for nom, jeu := range map[string]map[string]string{"valides": anciennes, "fausses": fausses} {
		for _, base := range []map[string]string{paiementOK(), avec(paiementOK(), "SHH_PAIEMENT", "0"), {"SHH_DATA_DIR": "/d"}} {
			kv := maps.Clone(base)
			maps.Copy(kv, jeu)
			env(t, kv)
			c, err := FromEnv()
			if err != nil {
				t.Errorf("%s, SHH_PAIEMENT=%q : %v", nom, base["SHH_PAIEMENT"], err)
				continue
			}
			if base["SHH_PAIEMENT"] == "1" && (!c.Paiement || c.Pay != sansRien.Pay) {
				t.Errorf("%s : configuration changée par une ancienne variable : %+v", nom, c.Pay)
			}
		}
		// Une seule, chacune à son tour (les tests demandés : SHH_STRIPE_CLE_FILE, SHH_PAYPAL_CLIENT_ID).
		for k, v := range jeu {
			env(t, avec(paiementOK(), k, v))
			if _, err := FromEnv(); err != nil {
				t.Errorf("%s=%q : %v", k, v, err)
			}
		}
		// Elles ne remplacent pas le prestataire exigé, et le refus ne les cite pas.
		kv := sans(paiementOK(), "SHH_NOWPAYMENTS_CLE_FILE", "SHH_NOWPAYMENTS_IPN_FILE")
		maps.Copy(kv, jeu)
		env(t, kv)
		_, err := FromEnv()
		if err == nil {
			t.Errorf("%s : paiement activé sans NOWPayments", nom)
			continue
		}
		for _, v := range jeu {
			if len(v) > 3 && strings.Contains(err.Error(), v) {
				t.Errorf("%s : valeur d'une ancienne variable dans le message : %v", nom, err)
			}
		}
	}
}
