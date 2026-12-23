package paiement

import (
	"context"
	"crypto/hmac"
	"crypto/sha512"
	"encoding/hex"
	"net/http"
	"strings"
	"testing"
)

const cleOxaPay = "OXA-CLE-MARCHAND-TEST"

func nouvelOxaTest(t *testing.T, essai bool) (*OxaPay, *fauxServeur) {
	f := nouveauFauxServeur(t)
	o := NouvelOxaPay(cleOxaPay, essai, clientTest(f.srv.Client()))
	o.base = f.srv.URL
	return o, f
}

func signeOxa(corps string) string {
	m := hmac.New(sha512.New, []byte(cleOxaPay))
	m.Write([]byte(corps))
	return hex.EncodeToString(m.Sum(nil))
}

// webhookOxa : corps d'un webhook de paiement (forme de la documentation, docs.oxapay.com/webhook).
func webhookOxa(statut string) string {
	return `{"track_id":"151811887","status":"` + statut + `","type":"invoice","module_name":"OxaPay","amount":7,"value":7.42,` +
		`"sent_value":7.42,"currency":"EUR","order_id":"` + cmdTest.String() + `","email":"","note":"","fee_paid_by_payer":0,` +
		`"under_paid_coverage":0,"description":"","date":1795000000,"txs":[]}`
}

// infoOxa : réponse de la relecture (GET /v1/payment/{track_id}).
func infoOxa(statut, montant, devise, commande string) string {
	return `{"data":{"track_id":"151811887","type":"invoice","amount":` + montant + `,"currency":"` + devise + `","status":"` + statut +
		`","mixed_payment":false,"fee_paid_by_payer":0,"under_paid_coverage":0,"lifetime":60,` +
		`"callback_url":"https://shhgone.test/api/payment/webhook/oxapay","return_url":"https://shhgone.test/pricing/return",` +
		`"email":"","order_id":"` + commande + `","description":"Shhgone Plus, 1 mois","thanks_message":"",` +
		`"expired_at":1795003600,"date":1795000000,"txs":[]},"message":"Operation completed successfully!","error":{},"status":200,"version":"1.0.0"}`
}

func TestOxaPayCreer(t *testing.T) {
	for _, essai := range []bool{true, false} {
		o, f := nouvelOxaTest(t, essai)
		f.rep = `{"data":{"track_id":"193139644","payment_url":"https://pay.oxapay.com/13355044/193139644","expired_at":1795003600,"date":1795000000},` +
			`"message":"Operation completed successfully!","error":{},"status":200,"version":"1.0.0"}`
		d := Demande{Commande: cmdTest, Formule: Formule{Plus, JoursMois, Crypto}, Montant: 700,
			Retour: "https://shhgone.test/pricing/return", Webhook: "https://shhgone.test/api/payment/webhook/oxapay", RenonciationHeure: 1795000000}
		ses, err := o.Creer(context.Background(), d)
		if err != nil || ses.URL != "https://pay.oxapay.com/13355044/193139644" || !adressePermise(ses.URL, o.Origines()) {
			t.Fatal(ses, err)
		}
		if f.req.Method != "POST" || f.req.URL.Path != "/v1/payment/invoice" || f.req.Header.Get("merchant_api_key") != cleOxaPay ||
			f.req.Header.Get("Content-Type") != "application/json" || f.req.Header.Get("User-Agent") != "Shhgone" {
			t.Fatal(f.req.URL, f.req.Header)
		}
		sb := "false"
		if essai {
			sb = "true"
		}
		// Rien de personnel : ni e-mail, ni nom ; le prix en euros, la commande, nos deux adresses.
		want := `{"amount":7.00,"currency":"EUR","lifetime":60,"fee_paid_by_payer":0,"under_paid_coverage":0,"mixed_payment":false,` +
			`"order_id":"` + cmdTest.String() + `","callback_url":"https://shhgone.test/api/payment/webhook/oxapay",` +
			`"return_url":"https://shhgone.test/pricing/return","description":"Shhgone Plus, 1 mois ; exécution immédiate demandée 2026-11-18T11:06:40Z, renonciation à la rétractation",` +
			`"sandbox":` + sb + `}`
		if string(f.corps) != want {
			t.Fatalf("%s", f.corps)
		}
		if strings.Contains(string(f.corps), "email") {
			t.Fatal("e-mail envoyé")
		}
	}
	o, f := nouvelOxaTest(t, false)
	refus := map[string]struct {
		statut int
		rep    string
	}{
		"HTTP 401":           {401, `{"data":{"payment_url":"https://pay.oxapay.com/10/1"},"message":"Invalid merchant API key","status":401}`},
		"status 400":         {200, `{"data":{"payment_url":"https://pay.oxapay.com/10/1"},"message":"Validation","error":{"message":"x"},"status":400}`},
		"sans data":          {200, `{"status":200}`},
		"json cassé":         {200, `{"data":`},
		"adresse d'ailleurs": {200, `{"data":{"payment_url":"https://evil.example/pay"},"status":200}`},
		"adresse vide":       {200, `{"data":{"payment_url":""},"status":200}`},
	}
	for nom, c := range refus {
		f.statut, f.rep = c.statut, c.rep
		ses, err := o.Creer(context.Background(), Demande{Commande: cmdTest, Formule: Formule{Plus, JoursMois, Crypto}, Montant: 700})
		if err == nil && adressePermise(ses.URL, o.Origines()) {
			t.Errorf("%s accepté : %v", nom, ses)
		}
	}
}

func TestOxaPaySignature(t *testing.T) {
	o, f := nouvelOxaTest(t, false)
	f.rep = infoOxa("paid", "7", "EUR", cmdTest.String())
	corps := webhookOxa("Paid")
	sig := signeOxa(corps)
	e := un(must(t)(o.Lire(context.Background(), entete("HMAC", sig), []byte(corps))))
	if e.Sorte != Confirme || e.Ref != "151811887" || e.Montant != 700 || e.Devise != "eur" || e.Commande != cmdTest || !e.AvecCommande {
		t.Fatalf("%+v", e)
	}
	// Relecture : GET /v1/payment/151811887 avec la clé marchand.
	if f.req.Method != "GET" || f.req.URL.Path != "/v1/payment/151811887" || f.req.Header.Get("merchant_api_key") != cleOxaPay {
		t.Fatal(f.req.Method, f.req.URL, f.req.Header)
	}
	// Majuscules dans l'hexadécimal : même valeur, acceptée.
	if _, err := o.Lire(context.Background(), entete("HMAC", strings.ToUpper(sig)), []byte(corps)); err != nil {
		t.Fatal(err)
	}
	f.n = 0
	autre := hmac.New(sha512.New, []byte("x"))
	autre.Write([]byte(corps))
	refus := map[string]struct{ sig, corps string }{
		"autre clé":       {hex.EncodeToString(autre.Sum(nil)), corps},
		"corps modifié":   {sig, strings.Replace(corps, `"amount":7`, `"amount":70`, 1)},
		"espace ajouté":   {sig, corps + " "},
		"sans signature":  {"", corps},
		"hex court":       {sig[:64], corps},
		"hex invalide":    {strings.Repeat("zz", 64), corps},
		"préfixe sha512=": {"sha512=" + sig[:121], corps},
	}
	for nom, c := range refus {
		h := http.Header{}
		if c.sig != "" {
			h.Set("HMAC", c.sig)
		}
		if _, err := o.Lire(context.Background(), h, []byte(c.corps)); err != ErrSignature {
			t.Errorf("%s : %v", nom, err)
		}
	}
	if _, err := o.Lire(context.Background(), http.Header{"Hmac": {sig, sig}}, []byte(corps)); err != ErrSignature {
		t.Error("en-tête double accepté")
	}
	if f.n != 0 {
		t.Fatal("relecture faite pour un webhook mal signé :", f.n)
	}
}

func must(t *testing.T) func([]Evenement, error) []Evenement {
	return func(evs []Evenement, err error) []Evenement {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
		return evs
	}
}

// Seule la relecture décide : un webhook « Paid » d'une facture que la relecture dit autre
// (en attente, montant, devise, commande) ne crédite rien.
func TestOxaPayRelecture(t *testing.T) {
	o, f := nouvelOxaTest(t, false)
	lire := func(rep string) ([]Evenement, error) {
		f.rep = rep
		corps := webhookOxa("Paid")
		return o.Lire(context.Background(), entete("HMAC", signeOxa(corps)), []byte(corps))
	}
	cas := map[string]struct {
		rep     string
		sorte   Sorte
		montant int64
		devise  string
	}{
		"payé 7.00":             {infoOxa("paid", "7.00", "EUR", cmdTest.String()), Confirme, 700, "eur"},
		"payé 70 (Pro an...)":   {infoOxa("Paid", "70", "eur", cmdTest.String()), Confirme, 7000, "eur"},
		"montant fractionnel":   {infoOxa("paid", "6.999", "EUR", cmdTest.String()), Confirme, -1, "eur"},
		"montant en chaîne":     {infoOxa("paid", `"7"`, "EUR", cmdTest.String()), Confirme, 700, "eur"},
		"autre devise":          {infoOxa("paid", "7", "USD", cmdTest.String()), Confirme, 700, "usd"},
		"sous-paiement":         {infoOxa("Underpaid", "7", "EUR", cmdTest.String()), Confirme, 0, "eur"},
		"accepté à la main":     {infoOxa("Manual Accept", "7", "EUR", cmdTest.String()), Confirme, 0, "eur"},
		"accepté à la main (_)": {infoOxa("manual_accept", "7", "EUR", cmdTest.String()), Confirme, 0, "eur"},
		"expiré":                {infoOxa("Expired", "7", "EUR", cmdTest.String()), NonAbouti, 0, ""},
		"couverture permise":    {strings.Replace(infoOxa("paid", "7", "EUR", cmdTest.String()), `"under_paid_coverage":0`, `"under_paid_coverage":2.5`, 1), Confirme, 0, "eur"},
		"hors bac à sable":      {strings.Replace(infoOxa("paid", "7", "EUR", cmdTest.String()), `"mixed_payment":false`, `"mixed_payment":false,"sandbox":false`, 1), Confirme, 700, "eur"},
	}
	for nom, c := range cas {
		evs, err := lire(c.rep)
		if err != nil || len(evs) != 1 {
			t.Errorf("%s : %v %v", nom, evs, err)
			continue
		}
		if e := evs[0]; e.Sorte != c.sorte || (c.sorte == Confirme && (e.Montant != c.montant || e.Devise != c.devise)) || e.Commande != cmdTest {
			t.Errorf("%s : %+v", nom, e)
		}
	}
	// Rien : en attente, remboursement (à la main, D42-50), statut inconnu, autre application,
	// autre type de facture.
	for nom, rep := range map[string]string{
		"en attente":       infoOxa("Waiting", "7", "EUR", cmdTest.String()),
		"en cours":         infoOxa("Paying", "7", "EUR", cmdTest.String()),
		"remboursement":    infoOxa("Refunding", "7", "EUR", cmdTest.String()),
		"remboursé":        infoOxa("Refunded", "7", "EUR", cmdTest.String()),
		"statut inconnu":   infoOxa("Confirming", "7", "EUR", cmdTest.String()),
		"autre commande":   infoOxa("paid", "7", "EUR", "ORD-12345"),
		"adresse statique": strings.Replace(infoOxa("paid", "7", "EUR", cmdTest.String()), `"type":"invoice"`, `"type":"static_address"`, 1),
		"bac à sable":      strings.Replace(infoOxa("paid", "7", "EUR", cmdTest.String()), `"mixed_payment":false`, `"mixed_payment":false,"sandbox":true`, 1),
	} {
		if evs, err := lire(rep); err != nil || len(evs) != 0 {
			t.Errorf("%s : %v %v", nom, evs, err)
		}
	}
	// Relecture refusée ou incohérente : erreur (500, OxaPay renvoie le webhook).
	for nom, rep := range map[string]string{
		"autre track_id": strings.Replace(infoOxa("paid", "7", "EUR", cmdTest.String()), `"track_id":"151811887"`, `"track_id":"1"`, 1),
		"status 404":     `{"data":{},"message":"Not found","status":404}`,
		"json cassé":     `{"data":`,
	} {
		if evs, err := lire(rep); err == nil {
			t.Errorf("%s accepté : %v", nom, evs)
		}
	}
	f.statut = 500
	if _, err := lire(infoOxa("paid", "7", "EUR", cmdTest.String())); err == nil {
		t.Error("HTTP 500 accepté")
	}
}

// Webhook signé mais sans facture à relire (retrait, identifiant absent ou suspect) : rien, et
// aucune relecture (l'identifiant n'entre jamais dans une adresse sans être vérifié).
func TestOxaPaySansRelecture(t *testing.T) {
	o, f := nouvelOxaTest(t, false)
	for nom, corps := range map[string]string{
		"retrait":          strings.Replace(webhookOxa("Confirmed"), `"type":"invoice"`, `"type":"payout"`, 1),
		"sans track_id":    strings.Replace(webhookOxa("Paid"), `"track_id":"151811887",`, ``, 1),
		"track_id chemin":  strings.Replace(webhookOxa("Paid"), `"151811887"`, `"../../v1/payout"`, 1),
		"track_id requête": strings.Replace(webhookOxa("Paid"), `"151811887"`, `"1?x=1"`, 1),
		"track_id long":    strings.Replace(webhookOxa("Paid"), `"151811887"`, `"`+strings.Repeat("9", 65)+`"`, 1),
		"pas un objet":     `[1]`,
		"deux objets":      webhookOxa("Paid") + webhookOxa("Paid"),
	} {
		evs, err := o.Lire(context.Background(), entete("HMAC", signeOxa(corps)), []byte(corps))
		if err != nil || len(evs) != 0 {
			t.Errorf("%s : %v %v", nom, evs, err)
		}
	}
	if f.n != 0 {
		t.Fatal("relecture faite :", f.n)
	}
	// Un identifiant numérique (nombre JSON) est relu.
	f.rep = infoOxa("paid", "7", "EUR", cmdTest.String())
	corps := strings.Replace(webhookOxa("Paid"), `"151811887"`, `151811887`, 1)
	if evs, err := o.Lire(context.Background(), entete("HMAC", signeOxa(corps)), []byte(corps)); err != nil || len(evs) != 1 {
		t.Fatal(evs, err)
	}
}

func TestOxaPayNom(t *testing.T) {
	o := NouvelOxaPay("k", false, nil)
	if o.Nom() != "oxapay" || o.Moyen() != Crypto || len(o.Origines()) != 1 || o.Origines()[0] != "https://pay.oxapay.com/" || o.base != "https://api.oxapay.com" {
		t.Fatal(o.Nom(), o.Origines(), o.base)
	}
	for _, u := range []string{"https://pay.oxapay.com.evil.example/x", "https://pay.oxapay.com/", "http://pay.oxapay.com/x", "https://pay.oxapay.com/a b"} {
		if adressePermise(u, o.Origines()) {
			t.Error(u, "permise")
		}
	}
}
