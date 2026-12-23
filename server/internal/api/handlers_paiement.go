package api

import (
	"errors"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/skoow/shhdrop/server/internal/captcha"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/paiement"
	"github.com/skoow/shhdrop/server/internal/share"
)

// Routes du paiement (conception du paiement §2, §4, §5.6), enregistrées seulement avec
// SHH_PAIEMENT=1 (sinon la 404 uniforme des routes inconnues). Le pass n'est lu qu'ici
// (X-Shh-Pass, minimize_test.go), comme les en-têtes de signature des prestataires, copiés dans
// un en-tête neuf qui ne contient qu'eux avant d'être donnés au prestataire. Rien de la requête
// n'est gardé ni écrit (aucun journal).

type paiementAPI struct {
	*server
	p *paiement.Service
	// comptes : service du compte (SHH_COMPTES=1) ; une commande l'exige (D42-65). nil : aucune
	// commande possible (401 compte_requis).
	comptes *compte.Service
}

// maxWebhook : corps d'un webhook (conception §4.4). Un webhook d'OxaPay fait moins de 2 Kio
// (une facture, ses quelques transactions) : 16 Kio, comme pour l'ancien prestataire
// NOWPayments depuis la revue du 1er décembre. webhookReadTimeout : un corps aussi
// petit arrive en entier en bien moins de 3 s ; au-delà, la place est rendue (contre les
// lectures au goutte-à-goutte qui tenaient les places 10 s).
const maxWebhook = 16 << 10

var webhookReadTimeout = 3 * time.Second

func (a paiementAPI) routes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/payment", a.offre)
	mux.HandleFunc("POST /api/payment/order", a.commande)
	mux.HandleFunc("POST /api/payment/status", a.etat)
	mux.HandleFunc("POST /api/payment/revoke", a.revoquer)
	mux.HandleFunc("POST /api/payment/webhook/{nom}", a.webhook)
	if a.p.Jetons() != nil {
		mux.HandleFunc("GET /api/payment/tokens/keys", a.cles)
		mux.HandleFunc("POST /api/payment/tokens", a.emettre)
	}
}

// cles : clés publiques des jetons d'aujourd'hui à J+7 (conception du paiement §7) ; les
// mêmes pour tous, sans aucun en-tête lu. Les clés des formules (« plus », « pro ») d'abord,
// puis celles des jetons d'appel (« appel », campagne d'essais n° 30 ; paiement/appels.go).
func (a paiementAPI) cles(w http.ResponseWriter, _ *http.Request) {
	cl, err := a.p.Jetons().Cles()
	if err != nil {
		failPaiement(w, errInterne)
		return
	}
	ca, err := a.p.Jetons().ClesAppel()
	if err != nil {
		failPaiement(w, errInterne)
		return
	}
	cl = append(cl, ca...)
	type cle struct {
		Jour  string `json:"jour"`
		Offre string `json:"offre"`
		SPKI  string `json:"spki"`
	}
	out := make([]cle, len(cl))
	for i, c := range cl {
		out[i] = cle{time.Unix(c.Jour, 0).UTC().Format("2006-01-02"), c.Offre.String(), b64.EncodeToString(c.SPKI)}
	}
	writeJSON(w, http.StatusOK, struct {
		V        int    `json:"v"`
		Emetteur string `json:"emetteur"`
		Cles     []cle  `json:"cles"`
	}{1, a.p.Jetons().Emetteur(), out})
}

// maxEmettreJSON : 100 demandes (paiement.MaxRequetes, D42-97) de 259 octets (348 caractères
// base64url, 351 avec guillemets et virgule) et l'enveloppe.
const maxEmettreJSON = 40 << 10

// emettre : jusqu'à paiement.MaxRequetes (100) demandes de jetons (TokenRequest, base64url) signées en aveugle avec la clé
// du jour de la formule du pass ; réserve du pass décomptée. 409 aucun_jeton : pass inconnu,
// révoqué, échu ou réserve épuisée (du mois ou du jour).
//
// {"usage":"appel","requetes":[une seule]} (campagne d'essais, n° 30) : un jeton d'appel, signé
// par la clé d'appel du jour, sans rien décompter du volume ; réponse {"offre":"appel", …}.
// 409 limite_appels avec retry_after_s (jusqu'à minuit à Paris) : le pass a déjà ouvert les
// appels de paiement.AppelsParJour salons aujourd'hui ; 409 aucun_jeton : pass non valable ou
// sans appels.
func (a paiementAPI) emettre(w http.ResponseWriter, r *http.Request) {
	p, err := lirePass(r)
	if err != nil {
		failPaiement(w, err)
		return
	}
	var b struct {
		Requetes []string `json:"requetes"`
		Usage    *string  `json:"usage"`
	}
	if err := a.lireGros(w, r, &b, maxEmettreJSON); errors.Is(err, compte.ErrBusy) {
		failPaiement(w, paiement.ErrOccupe)
		return
	} else if err != nil || len(b.Requetes) == 0 || len(b.Requetes) > paiement.MaxRequetes ||
		b.Usage != nil && (*b.Usage != "appel" || len(b.Requetes) != 1) {
		failPaiement(w, errBadRequest)
		return
	}
	if b.Usage != nil {
		a.emettreAppel(w, p, b.Requetes[0])
		return
	}
	reqs := make([][]byte, len(b.Requetes))
	for i, x := range b.Requetes {
		if reqs[i], err = b64.DecodeString(x); err != nil {
			failPaiement(w, errBadRequest)
			return
		}
	}
	sigs, offre, err := a.p.Jetons().Emettre(a.p, p, reqs)
	switch {
	case errors.Is(err, paiement.ErrPasDeJetons):
		writeErr(w, http.StatusConflict, "aucun_jeton")
		return
	case errors.Is(err, paiement.ErrLimiteJour):
		// Décision du propriétaire du 6 décembre (campagne d'essais, n° 3) : limite du jour
		// atteinte, de nouveau à minuit (heure de Paris) ; distincte de « aucun_jeton ».
		writeErr(w, http.StatusConflict, "limite_jour")
		return
	case errors.Is(err, paiement.ErrTrop):
		// OFFRES-4 : plus de paiement.LotsParMinute demandes par pass dans la minute.
		writeLimit(w, time.Minute)
		return
	case errors.Is(err, paiement.ErrOccupe):
		writeRetry(w, http.StatusServiceUnavailable, "busy", slotRetry)
		return
	case errors.Is(err, paiement.ErrJeton):
		failPaiement(w, errBadRequest)
		return
	case err != nil:
		failPaiement(w, errInterne)
		return
	}
	reps := make([]string, len(sigs))
	for i, s := range sigs {
		reps[i] = b64.EncodeToString(s)
	}
	writeJSON(w, http.StatusOK, struct {
		Offre    string   `json:"offre"`
		Reponses []string `json:"reponses"`
	}{offre.String(), reps})
}

// emettreAppel : un jeton d'appel (paiement.Jetons.EmettreAppel).
func (a paiementAPI) emettreAppel(w http.ResponseWriter, p paiement.Pass, req string) {
	rq, err := b64.DecodeString(req)
	if err != nil {
		failPaiement(w, errBadRequest)
		return
	}
	sig, err := a.p.Jetons().EmettreAppel(a.p, p, rq)
	switch {
	case errors.Is(err, paiement.ErrLimiteAppels):
		writeRetry(w, http.StatusConflict, "limite_appels", a.p.Jetons().JusquaMinuit())
		return
	case errors.Is(err, paiement.ErrPasDeJetons):
		writeErr(w, http.StatusConflict, "aucun_jeton")
		return
	case errors.Is(err, paiement.ErrOccupe):
		writeRetry(w, http.StatusServiceUnavailable, "busy", slotRetry)
		return
	case errors.Is(err, paiement.ErrJeton):
		failPaiement(w, errBadRequest)
		return
	case err != nil:
		failPaiement(w, errInterne)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Offre    string   `json:"offre"`
		Reponses []string `json:"reponses"`
	}{"appel", []string{b64.EncodeToString(sig)}})
}

// privateToken : « Authorization: PrivateToken token=<base64url> » (RFC 9577), présent au plus
// une fois ; absent : nil, nil ; mal formé : errBadRequest.
func privateToken(r *http.Request) ([]byte, error) {
	v := r.Header.Values("Authorization")
	if len(v) == 0 {
		return nil, nil
	}
	t, ok := strings.CutPrefix(v[0], "PrivateToken token=")
	if len(v) != 1 || !ok {
		return nil, errBadRequest
	}
	j, err := b64.DecodeString(strings.TrimSuffix(strings.TrimPrefix(t, `"`), `"`))
	if err != nil {
		return nil, errBadRequest
	}
	return j, nil
}

// jetonAppelDe : « Authorization: PrivateToken token=<base64url> » (RFC 9577) sur
// POST /api/rooms/call : un jeton d'appel (campagne d'essais, n° 30), vérifié puis dépensé.
// Sans en-tête : nil, nil. Paiement désactivé, jeton invalide, déjà dépensé ou d'une autre clé
// (jeton de partage, clé d'hier) : 400 uniforme.
func (s *server) jetonAppelDe(r *http.Request) ([]byte, error) {
	jeton, err := privateToken(r)
	if err != nil || jeton == nil {
		return nil, err
	}
	if s.jetons == nil || s.jetons.DepenserAppel(jeton) != nil {
		return nil, errBadRequest
	}
	return jeton, nil
}

// jetonDeCreation : « Authorization: PrivateToken token=<base64url> » (RFC 9577) sur
// POST /api/shares : formule du partage (jeton vérifié puis dépensé). Sans en-tête : gratuit.
// Paiement désactivé, jeton invalide ou déjà dépensé : erreur (400 uniforme).
func (s *server) jetonDeCreation(r *http.Request) (share.Tier, []byte, error) {
	jeton, err := privateToken(r)
	if err != nil {
		return 0, nil, err
	}
	if jeton == nil {
		return share.Gratuit, nil, nil
	}
	if s.jetons == nil {
		return 0, nil, errBadRequest
	}
	o, err := s.jetons.Depenser(jeton)
	if err != nil {
		return 0, nil, errBadRequest
	}
	return share.Tier(o), jeton, nil
}

// rendreJeton : création refusée après la dépense (quota, place, conflit) : le jeton resert.
func (s *server) rendreJeton(jeton []byte) {
	if jeton != nil && s.jetons != nil {
		s.jetons.Rendre(jeton)
	}
}

// rendreJetons : rendreJeton pour chacun (jetonsAcces).
func (s *server) rendreJetons(jetons [][]byte) {
	for _, j := range jetons {
		s.rendreJeton(j)
	}
}

// maxJetonsAccesJSON : corps d'une route qui porte JetonsAcces − 1 jetons (472 caractères
// base64url, 475 avec guillemets et virgule) en plus de ses champs ordinaires (maxJSON).
const maxJetonsAccesJSON = maxJSON + 5<<10

// jetonsAcces (D42-97) : paiement.JetonsAcces jetons anonymes d'une même formule, pour ouvrir les
// appels payants d'un siège ou renouveler un salon : le premier dans « Authorization:
// PrivateToken » (jetonDeCreation, RFC 9577), les autres (base64url) dans le champ « jetons » du
// corps (extra). Tous sont dépensés, ou aucun : nombre faux (un site d'avant D42-97 n'en envoie
// qu'un), jeton invalide, déjà dépensé, en double ou d'une autre formule que le premier → 400 et
// ceux déjà dépensés sont rendus. Sans en-tête : (Gratuit, nil, nil), et un champ « jetons » non
// vide est refusé (400). Le nombre est vérifié avant toute dépense.
func (s *server) jetonsAcces(r *http.Request, extra []string) (share.Tier, [][]byte, error) {
	if len(r.Header.Values("Authorization")) == 0 {
		if len(extra) != 0 {
			return 0, nil, errBadRequest
		}
		return share.Gratuit, nil, nil
	}
	if len(extra) != paiement.JetonsAcces-1 {
		return 0, nil, errBadRequest
	}
	autres := make([][]byte, len(extra))
	for i, x := range extra {
		var err error
		if autres[i], err = b64.DecodeString(x); err != nil {
			return 0, nil, errBadRequest
		}
	}
	tier, premier, err := s.jetonDeCreation(r)
	if err != nil {
		return 0, nil, err
	}
	spent := [][]byte{premier}
	for _, j := range autres {
		o, err := s.jetons.Depenser(j)
		if err != nil {
			s.rendreJetons(spent)
			return 0, nil, errBadRequest
		}
		spent = append(spent, j)
		if share.Tier(o) != tier {
			s.rendreJetons(spent)
			return 0, nil, errBadRequest
		}
	}
	return tier, spent, nil
}

// Moyens de paiement de l'API : la crypto seule (D42-44 ; « carte » et « paypal » retirés).
var nomsMoyens = [...]string{"", "", "", "crypto"}

func moyenDe(s string) (paiement.Moyen, bool) {
	for i, n := range nomsMoyens {
		if n != "" && n == s {
			return paiement.Moyen(i), true
		}
	}
	return 0, false
}

// offre : moyens proposés par ce serveur, état de la vente (venteDe) et droits « bientôt »
// (aucun secret). Plus de régime ni de taux de TVA (D42-53 : franchise en base, la note de
// vente, faite sur l'appareil, porte des prix sans TVA). Sans prestataire, aucun
// moyen et vente « bientot » tant que la clé OxaPay n'est pas posée (D42-54).
func (a paiementAPI) offre(w http.ResponseWriter, _ *http.Request) {
	moyens := []string{} // jamais null en JSON
	for _, m := range a.p.Moyens() {
		moyens = append(moyens, nomsMoyens[m])
	}
	writeJSON(w, http.StatusOK, struct {
		V       int      `json:"v"`
		Moyens  []string `json:"moyens"`
		Vente   string   `json:"vente"`
		Bientot []string `json:"bientot"`
	}{1, moyens, venteDe(moyens), paiement.Bientot})
}

// venteDe : « ouverte » si au moins un moyen est proposé, sinon « bientot » (aucun paiement
// possible tant que la clé marchand d'OxaPay n'est pas posée, D42-54 ; le site et les apps
// affichent alors les offres payantes avec « Bientôt », sans bouton de paiement actif).
func venteDe(moyens []string) string {
	if len(moyens) == 0 {
		return "bientot"
	}
	return "ouverte"
}

// lirePass : X-Shh-Pass présent exactement une fois, 32 octets en base64url.
func lirePass(r *http.Request) (paiement.Pass, error) {
	v := r.Header.Values("X-Shh-Pass")
	if len(v) != 1 {
		return paiement.Pass{}, paiement.ErrPass
	}
	return paiement.PassDe(v[0])
}

// failPaiement : erreur → réponse fixe ; toute autre → 502 (prestataire injoignable) ou 500.
func failPaiement(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, paiement.ErrPass), errors.Is(err, paiement.ErrFormule),
		errors.Is(err, paiement.ErrRenonciation), errors.Is(err, paiement.ErrMoyen), errors.Is(err, errBadRequest),
		errors.Is(err, captcha.ErrInvalid):
		writeErr(w, http.StatusBadRequest, "bad_request")
	case errors.Is(err, paiement.ErrConflit):
		writeErr(w, http.StatusConflict, "conflit")
	case errors.Is(err, paiement.ErrOccupe), errors.Is(err, paiement.ErrSuspendu):
		// Ventes suspendues par l'exploitant (tableau de bord) : la même réponse qu'un serveur
		// occupé, que le site sait déjà dire (« réessayer plus tard »).
		writeRetry(w, http.StatusServiceUnavailable, "busy", slotRetry)
	case errors.Is(err, errInterne):
		writeErr(w, http.StatusInternalServerError, "internal")
	default:
		// Prestataire injoignable ou réponse refusée : rien n'a été payé.
		writeErr(w, http.StatusBadGateway, "prestataire")
	}
}

func (a paiementAPI) commande(w http.ResponseWriter, r *http.Request) {
	if a.refusMaintenance(w) { // nouvelle création : refusée avant un redémarrage annoncé
		return
	}
	p, err := lirePass(r)
	if err != nil {
		failPaiement(w, err)
		return
	}
	var b struct {
		Offre        string `json:"offre"`
		Jours        int    `json:"jours"`
		Moyen        string `json:"moyen"`
		Renonciation bool   `json:"renonciation"`
		Altcha       string `json:"altcha"`
		HP           string `json:"hp"`
		ShownAt      string `json:"shown_at"`
	}
	if err := readJSON(w, r, &b); err != nil {
		failPaiement(w, err)
		return
	}
	o, ok1 := paiement.OffreDe(b.Offre)
	m, ok2 := moyenDe(b.Moyen)
	if !ok1 || !ok2 {
		failPaiement(w, errBadRequest)
		return
	}
	// Compte exigé (D42-65, décision du propriétaire du 2 décembre) : session du compte valide,
	// vérifiée avant la preuve anti-robot (une requête sans session ne consomme pas le défi).
	if a.comptes == nil {
		writeErr(w, http.StatusUnauthorized, "compte_requis")
		return
	}
	c, err := sessionAchat(a.comptes, r)
	if err != nil {
		writeErr(w, http.StatusUnauthorized, "compte_requis")
		return
	}
	// Preuve anti-robot (conception du paiement §8), comme une création de partage ou de
	// salon : défi consommé, puis la limite par connexion et par /48.
	ip := ipOf(r)
	if err := a.antiRobot(b.Altcha, b.ShownAt, b.HP, ip); err != nil {
		failPaiement(w, err)
		return
	}
	if !a.lim.AllowCommande(ip) {
		writeLimit(w, a.lim.JoinRetry())
		return
	}
	url, err := a.p.Commander(r.Context(), p, paiement.Formule{Offre: o, Jours: b.Jours, Moyen: m},
		b.Renonciation)
	if err != nil {
		failPaiement(w, err)
		return
	}
	// Pass rattaché au compte dès la commande (D42-61, D42-65) : seule son empreinte Q est gardée.
	// Échec (base des comptes, compte supprimé entre-temps) : la page de paiement n'est pas
	// donnée ; la commande reste en attente, jamais payée, effacée après 7 jours.
	if err := a.comptes.LierCommande(c, p.Empreinte()); err != nil {
		if errors.Is(err, compte.ErrSession) {
			writeErr(w, http.StatusUnauthorized, "compte_requis")
			return
		}
		if errors.Is(err, compte.ErrPassAutreCompte) {
			// Pass déjà rattaché à un autre compte (accès offert présenté comme pass de commande,
			// n° 14 du 6 décembre) : aucune page de paiement, comme un pass déjà utilisé.
			failPaiement(w, paiement.ErrConflit)
			return
		}
		failPaiement(w, errInterne)
		return
	}
	a.cap.RecordCreate(ip) // difficulté qui double pour l'heure suivante (§22 D4)
	writeJSON(w, http.StatusOK, struct {
		URL string `json:"url"`
	}{url})
}

// sansCorps : corps vide ou « {} » seulement.
func sansCorps(w http.ResponseWriter, r *http.Request) error {
	b, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxJSON))
	if err != nil || (len(b) != 0 && string(b) != "{}") {
		return errBadRequest
	}
	return nil
}

func (a paiementAPI) etat(w http.ResponseWriter, r *http.Request) {
	p, err := lirePass(r)
	if err == nil {
		err = sansCorps(w, r)
	}
	if err != nil {
		failPaiement(w, err)
		return
	}
	e, err := a.p.EtatDe(p)
	if err != nil {
		failPaiement(w, errInterne)
		return
	}
	var offre *string
	var fin *string
	droits := []string{}
	if e.Offre.Valide() {
		s := e.Offre.String()
		offre = &s
		if e.Etat == "payee" {
			droits = e.Offre.Detail().Droits
		}
	}
	if e.Fin > 0 {
		s := time.Unix(e.Fin, 0).UTC().Format("2006-01-02")
		fin = &s
	}
	// D42-81, D42-85 : jetons (100 Mio) encore à obtenir ce mois-ci et jour de remise à neuf
	// (pass payé valable seulement ; absents sinon). Le porteur du pass les connaît déjà ; rien de plus n'est gardé.
	var reste, jour *int
	var recharge *string
	if e.Etat == "payee" && e.Recharge > 0 {
		n, nj := e.Reste, e.JourReste
		reste, jour = &n, &nj
		s := time.Unix(e.Recharge, 0).UTC().Format("2006-01-02")
		recharge = &s
	}
	// Campagne d'essais du 6 décembre : « debut » (OFFRES-12, premier jour du pass, jour de Paris,
	// imprimé tel quel par la note de vente), « jetons_jour_restants » (n° 3), « offert »
	// (OFFRES-16, accès offert par l'exploitant). Le porteur du pass les connaît déjà.
	var debut *string
	if e.Debut > 0 {
		s := time.Unix(e.Debut, 0).UTC().Format("2006-01-02")
		debut = &s
	}
	writeJSON(w, http.StatusOK, struct {
		V        int      `json:"v"`
		Etat     string   `json:"etat"`
		Offre    *string  `json:"offre"`
		Debut    *string  `json:"debut,omitempty"`
		Fin      *string  `json:"fin"`
		Droits   []string `json:"droits"`
		Offert   bool     `json:"offert,omitempty"`
		Jetons   *int     `json:"jetons_restants,omitempty"`
		Jour     *int     `json:"jetons_jour_restants,omitempty"`
		Recharge *string  `json:"recharge,omitempty"`
	}{1, e.Etat, offre, debut, fin, droits, e.Offert, reste, jour, recharge})
}

// revoquer : le porteur révoque son pass (suppression du compte ; conception du paiement §5.6).
// 204 dans tous les cas où rien ne s'y oppose (pass révoqué maintenant, déjà révoqué ou inconnu :
// réponse neutre, qui ne dit pas si le pass existait). Limite : celle des commandes (même compteur, par connexion et par
// /48), en plus de la limite générale.
func (a paiementAPI) revoquer(w http.ResponseWriter, r *http.Request) {
	p, err := lirePass(r)
	if err == nil {
		err = sansCorps(w, r)
	}
	if err != nil {
		failPaiement(w, err)
		return
	}
	if !a.lim.AllowCommande(ipOf(r)) {
		writeLimit(w, a.lim.JoinRetry())
		return
	}
	// OFFRES-11 et décision du propriétaire du 6 décembre (campagne d'essais, n° 14) : un pass
	// rattaché à un compte n'est révoqué que par le bannissement ou la suppression de CE compte
	// (sur le serveur) ; ici, même réponse neutre, sans effet. Sans quoi quiconque connaît P
	// (pass partagé, lien d'accès offert) arrêtait l'offre d'un autre.
	if a.comptes != nil {
		lie, err := a.comptes.PassRattache(p.Empreinte())
		if err != nil {
			failPaiement(w, errInterne)
			return
		}
		if lie {
			w.WriteHeader(http.StatusNoContent)
			return
		}
	}
	if err := a.p.RevoquerPorteur(p); err != nil {
		failPaiement(w, errInterne)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// webhook : corps brut (≤ 16 Kio, lu en 3 s), seul l'en-tête de signature d'OxaPay (HMAC),
// puis le service, qui relit le paiement chez OxaPay avant tout crédit. 200 « ok » (réponse
// exigée par OxaPay) : traité ou ignoré ; 400 : signature fausse ; 500 : à réessayer (relecture
// impossible : OxaPay renvoie le webhook) ; 503 : occupé.
func (a paiementAPI) webhook(w http.ResponseWriter, r *http.Request) {
	pr := a.p.PrestataireDe(r.PathValue("nom"))
	if pr == nil {
		writeErr(w, http.StatusNotFound, "not_found")
		return
	}
	// Place prise avant toute lecture (comme lire) : sans elle, des
	// centaines de corps envoyés au ralenti tenaient la mémoire. Occupé : 503, le
	// prestataire réessaie.
	if r.ContentLength > maxWebhook {
		w.Header().Set("Connection", "close")
		writeErr(w, http.StatusBadRequest, "bad_request")
		return
	}
	ip := ipOf(r)
	k64, k48 := a.lim.Key(ip) // clé HMAC du jour, jamais le préfixe en clair
	rendre, errPlace := corpsWebhook.Acquire(k64, k48)
	if errPlace != nil {
		w.Header().Set("Connection", "close")
		writeRetry(w, http.StatusServiceUnavailable, "busy", slotRetry)
		return
	}
	defer rendre()
	rc := http.NewResponseController(w)
	if err := rc.SetReadDeadline(time.Now().Add(webhookReadTimeout)); err != nil && !errors.Is(err, http.ErrNotSupported) {
		writeErr(w, http.StatusBadRequest, "bad_request")
		return
	}
	corps, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxWebhook))
	if err != nil {
		writeErr(w, http.StatusBadRequest, "bad_request")
		return
	}
	// Noms écrits un à un (minimize_test.go : seuls des littéraux de la liste paiementHeaders).
	h := http.Header{}
	ajout := func(nom string, vals []string) {
		for _, v := range vals {
			h.Add(nom, v)
		}
	}
	ajout("Hmac", r.Header.Values("Hmac"))
	switch err := a.p.Webhook(r.Context(), pr, h, corps); {
	case err == nil:
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		w.WriteHeader(http.StatusOK)
		io.WriteString(w, "ok")
	case errors.Is(err, paiement.ErrSignature):
		writeErr(w, http.StatusBadRequest, "bad_request")
	case errors.Is(err, paiement.ErrOccupe):
		writeRetry(w, http.StatusServiceUnavailable, "busy", slotRetry)
	default:
		writeErr(w, http.StatusInternalServerError, "internal")
	}
}
