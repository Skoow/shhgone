package paiement

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha512"
	"encoding/hex"
	"encoding/json"
	"io"
	"math/big"
	"net/http"
	"strings"
)

// OxaPay (cryptomonnaie, D42-54), conception du paiement §4.3 : facture hébergée, redirection
// vers sa page de paiement (jamais de script OxaPay dans nos pages), webhook signé, puis
// RELECTURE du paiement chez OxaPay avant tout crédit (le webhook ne sert qu'à dire « regarde
// cette facture »). Le code reprend le modèle de l'ancien prestataire NOWPayments (retiré le
// 1er décembre, D42-52).
//
// Sources lues le 1er décembre 2026 (docs.oxapay.com n'était pas joignable depuis la machine de
// développement : pages lues par recherche, et code des deux bibliothèques officielles
// d'OxaPay, oxapay-python 1.1.0 (PyPI, github.com/OxaPay/oxapay-python) et n8n-nodes-oxapay
// 1.0.x (npm, github.com/OxaPay/n8n-nodes-oxapay)) :
//   - https://docs.oxapay.com/api-reference/payment/generate-invoice : POST
//     https://api.oxapay.com/v1/payment/invoice, en-tête merchant_api_key ; champs amount,
//     currency (une monnaie fiat est permise : « EUR »), lifetime (15 à 2 880 min), order_id,
//     callback_url, return_url, fee_paid_by_payer, under_paid_coverage (0 à 60 %),
//     mixed_payment, description, sandbox ; réponse { data: { track_id, payment_url,
//     expired_at, date }, message, error, status: 200, version }. payment_url est sur
//     https://pay.oxapay.com/.
//   - https://docs.oxapay.com/api-reference/payment/payment-information : GET
//     https://api.oxapay.com/v1/payment/{track_id}, même en-tête ; data porte track_id, type,
//     amount, currency, status, order_id…
//   - https://docs.oxapay.com/webhook : POST JSON vers callback_url ; en-tête HMAC =
//     HMAC-SHA-512 du corps brut en hexadécimal, clé : la clé marchand (MERCHANT_API_KEY ; les
//     deux bibliothèques officielles signent les webhooks de paiement avec la clé marchand et ceux
//     des retraits avec la clé « payout », que nous n'avons pas) ; réponse attendue : 200 et
//     « ok », sinon jusqu'à 5 nouveaux essais.
//   - Statuts (filtre officiel de l'historique des paiements) : waiting, paying, paid,
//     manual_accept, underpaid, refunding, refunded, expired ; la casse varie dans les
//     webhooks (« Paid ») : ramenée en minuscules.
//
// Rien de personnel n'est envoyé : ni e-mail, ni nom, seulement l'identifiant de commande, le
// prix en euros et la description de l'offre (avec l'heure de la demande d'exécution immédiate,
// §9.4, D42-55).

// OxaPay : prestataire crypto.
type OxaPay struct {
	cle   string // clé marchand (merchant_api_key ; aussi clé HMAC des webhooks)
	essai bool   // factures en bac à sable (SHH_PAIEMENT_ESSAI=1)
	base  string // https://api.oxapay.com (remplacée par les tests)
	http  *Client
}

const (
	oxapayBase    = "https://api.oxapay.com"
	oxapayOrigine = "https://pay.oxapay.com/"
	// oxapayDuree : durée de la facture en minutes (1 h) ; une commande reste « récente » 3 à
	// 4 h (heuresRecentes) et gardée 7 jours en attente.
	oxapayDuree = 60
	// maxTrackID : longueur d'un identifiant de paiement OxaPay accepté (chiffres ou lettres).
	maxTrackID = 64
)

// NouvelOxaPay : clé déjà lue et vérifiée (LireSecret).
func NouvelOxaPay(cle string, essai bool, c *Client) *OxaPay {
	return &OxaPay{cle: cle, essai: essai, base: oxapayBase, http: c}
}

func (*OxaPay) Moyen() Moyen { return Crypto }
func (*OxaPay) Nom() string  { return "oxapay" }

// Origines : la page de paiement d'OxaPay (production et bac à sable).
func (*OxaPay) Origines() []string { return []string{oxapayOrigine} }

func (o *OxaPay) entetes() [][2]string {
	return [][2]string{{"merchant_api_key", o.cle}, {"Content-Type", "application/json"}}
}

// enveloppe : réponse de l'API v1 d'OxaPay ({ data, message, error, status, version }).
type enveloppe struct {
	Data   json.RawMessage `json:"data"`
	Status json.Number     `json:"status"`
}

// lireEnveloppe : HTTP 200 et status 200, sinon ErrPrestataire.
func lireEnveloppe(r reponse, v any) error {
	var e enveloppe
	dec := json.NewDecoder(bytes.NewReader(r.corps))
	dec.UseNumber()
	if r.statut != http.StatusOK || dec.Decode(&e) != nil || e.Status != "200" || len(e.Data) == 0 {
		return ErrPrestataire
	}
	dec = json.NewDecoder(bytes.NewReader(e.Data))
	dec.UseNumber()
	if dec.Decode(v) != nil {
		return ErrPrestataire
	}
	return nil
}

// Creer : facture hébergée au prix du catalogue, en euros ; aucune couverture de paiement
// insuffisant (under_paid_coverage 0), aucun paiement mélangé, frais à notre charge (le prix
// payé est le prix affiché).
func (o *OxaPay) Creer(ctx context.Context, d Demande) (Session, error) {
	corps, _ := json.Marshal(struct {
		Amount            json.Number `json:"amount"`
		Currency          string      `json:"currency"`
		Lifetime          int         `json:"lifetime"`
		FeePaidByPayer    int         `json:"fee_paid_by_payer"`
		UnderPaidCoverage int         `json:"under_paid_coverage"`
		MixedPayment      bool        `json:"mixed_payment"`
		OrderID           string      `json:"order_id"`
		CallbackURL       string      `json:"callback_url"`
		ReturnURL         string      `json:"return_url"`
		Description       string      `json:"description"`
		Sandbox           bool        `json:"sandbox"`
	}{json.Number(euros(d.Montant)), "EUR", oxapayDuree, 0, 0, false, d.Commande.String(), d.Webhook, d.Retour,
		descriptionAvecExecution(d), o.essai})
	r, err := o.http.faire(ctx, requete{methode: http.MethodPost, url: o.base + "/v1/payment/invoice",
		entetes: o.entetes(), corps: corps})
	if err != nil {
		return Session{}, err
	}
	var f struct {
		PaymentURL string `json:"payment_url"`
	}
	if err := lireEnveloppe(r, &f); err != nil {
		return Session{}, err
	}
	return Session{URL: f.PaymentURL}, nil
}

// verifier : un seul en-tête HMAC, 128 chiffres hexadécimaux, égal à HMAC-SHA-512(clé marchand,
// corps brut), comparé en temps constant (hmac.Equal).
func (o *OxaPay) verifier(h http.Header, corps []byte) error {
	vals := h.Values("Hmac")
	if len(vals) != 1 || len(vals[0]) != 2*sha512.Size {
		return ErrSignature
	}
	sig, err := hex.DecodeString(vals[0])
	if err != nil {
		return ErrSignature
	}
	m := hmac.New(sha512.New, []byte(o.cle))
	m.Write(corps)
	if !hmac.Equal(m.Sum(nil), sig) {
		return ErrSignature
	}
	return nil
}

// objet : un seul objet JSON, nombres gardés tels quels.
func objet(b []byte) (map[string]any, bool) {
	dec := json.NewDecoder(bytes.NewReader(b))
	dec.UseNumber()
	var m map[string]any
	if dec.Decode(&m) != nil || m == nil {
		return nil, false
	}
	if _, err := dec.Token(); err != io.EOF {
		return nil, false
	}
	return m, true
}

// trackIDValide : 1 à 64 chiffres ou lettres ASCII (mis dans le chemin de la relecture).
func trackIDValide(s string) bool {
	if s == "" || len(s) > maxTrackID {
		return false
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		if !(c >= '0' && c <= '9' || c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z') {
			return false
		}
	}
	return true
}

// statutDe : statut en minuscules, espaces et tirets changés en « _ » (« Manual Accept »).
func statutDe(s string) string {
	return strings.NewReplacer(" ", "_", "-", "_").Replace(strings.ToLower(strings.TrimSpace(s)))
}

// centimesExacts : montant décimal (« 7 », « 7.0 », « 7.00 », 7) en centimes, -1 s'il n'est pas
// un nombre de centimes exact et positif.
func centimesExacts(s string) int64 {
	r, ok := new(big.Rat).SetString(s)
	if !ok || r.Sign() <= 0 {
		return -1
	}
	r.Mul(r, big.NewRat(100, 1))
	if !r.IsInt() || !r.Num().IsInt64() {
		return -1
	}
	return r.Num().Int64()
}

// Lire : webhook vérifié, puis relu chez OxaPay (relire) ; seule la relecture décide.
func (o *OxaPay) Lire(ctx context.Context, h http.Header, corps []byte) ([]Evenement, error) {
	if err := o.verifier(h, corps); err != nil {
		return nil, err
	}
	m, ok := objet(corps)
	if !ok {
		return nil, nil // signé mais illisible : rien (OxaPay ne le renverrait pas autrement)
	}
	// Webhook d'un autre type (retrait « payout », lien de paiement…) : rien.
	if t := statutDe(texte(m, "type")); t != "" && t != "invoice" {
		return nil, nil
	}
	id := texte(m, "track_id")
	if !trackIDValide(id) {
		return nil, nil
	}
	return o.relire(ctx, id)
}

// relire : GET /v1/payment/{track_id} ; le statut, le montant, la devise et la commande viennent
// de la réponse d'OxaPay, jamais du webhook. Erreur réseau ou réponse refusée : erreur (500,
// OxaPay renvoie le webhook plus tard).
func (o *OxaPay) relire(ctx context.Context, id string) ([]Evenement, error) {
	r, err := o.http.faire(ctx, requete{methode: http.MethodGet, url: o.base + "/v1/payment/" + id, entetes: o.entetes()})
	if err != nil {
		return nil, err
	}
	var d map[string]any
	if err := lireEnveloppe(r, &d); err != nil {
		return nil, err
	}
	if texte(d, "track_id") != id {
		return nil, ErrPrestataire
	}
	if t := statutDe(texte(d, "type")); t != "" && t != "invoice" {
		return nil, nil
	}
	// Bac à sable (défense en profondeur, audit du 12 décembre) : une facture d'essai ne crédite
	// jamais un service réel, ni l'inverse ; le champ absent ne décide rien (deploy/commun.sh
	// refuse déjà SHH_PAIEMENT_ESSAI=1 hors préproduction).
	if b, ok := d["sandbox"].(bool); ok && b != o.essai {
		return nil, nil
	}
	ev := Evenement{Ref: id}
	avecCommande(&ev, texte(d, "order_id"))
	if !ev.AvecCommande {
		return nil, nil // facture d'une autre application du même marchand
	}
	switch statutDe(texte(d, "status")) {
	case "paid":
		ev.Sorte, ev.Montant, ev.Devise = Confirme, centimesExacts(texte(d, "amount")), strings.ToLower(texte(d, "currency"))
		// Couverture d'un paiement insuffisant : 0 demandé à la création ; si la relecture dit
		// autre chose, la facture a pu être réglée en dessous du prix : anomalie, jamais crédité.
		if c, ok := new(big.Rat).SetString(texte(d, "under_paid_coverage")); ok && c.Sign() != 0 {
			ev.Montant = 0
		}
	case "underpaid", "manual_accept":
		// Payé moins que le prix (ou accepté à la main dans le tableau de bord d'OxaPay) :
		// anomalie comptée (montant 0), jamais crédité ; le propriétaire règle à la main.
		ev.Sorte, ev.Montant, ev.Devise = Confirme, 0, strings.ToLower(texte(d, "currency"))
	case "expired":
		ev.Sorte = NonAbouti
	default:
		// waiting, paying : en attente. refunding, refunded : sans effet (D42-50 : le
		// propriétaire rembourse et révoque à la main, README §13). Statut inconnu : rien.
		return nil, nil
	}
	return []Evenement{ev}, nil
}

// texte : valeur d'une clé en chaîne (chaîne ou nombre JSON), "" sinon.
func texte(m map[string]any, k string) string {
	switch x := m[k].(type) {
	case string:
		return x
	case json.Number:
		return string(x)
	}
	return ""
}
