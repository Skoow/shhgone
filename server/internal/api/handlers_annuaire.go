package api

import (
	"errors"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/skoow/shhdrop/server/internal/annuaire"
	"github.com/skoow/shhdrop/server/internal/boites"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/maintenance"
	"github.com/skoow/shhdrop/server/internal/privacypass"
	"github.com/skoow/shhdrop/server/internal/segments"
)

// Routes de l'annuaire écrites par le compte connecté (conception de la messagerie §6), enregistrées seulement avec
// SHH_COMPTES=1 (sinon la 404 uniforme des routes inconnues). JSON strict, sans `null` ; octets en base64url sans
// bourrage de longueur exacte. Le pseudo affiché est comparé aux empreintes du compte, et gardé seulement au niveau
// « trouvable » ; l'entrée signée est rendue, jamais gardée. Jetons anonymes émis au compte connecté ; recherche et
// suggestions sans session dans une fenêtre ouverte par un jeton, clé par boîte (QR, ou KeyPackage au moment d'envoyer)
// contre un jeton ; boîte de demandes sans session : dépôt contre un jeton, relevé et effacement par s_boite ;
// identités ajoutées sans session (handlers_identites.go). Ces routes ne lisent jamais X-Shh-Session
// (TestRechercheSansSession).

type annuaireAPI struct {
	*server
	c *compte.Service
	a *annuaire.Service
}

// maxKeyPackagesJSON : 20 KeyPackages de 4 Kio au plus en base64url (5 462 caractères chacun),
// plus les clés et la marge.
const maxKeyPackagesJSON = 128 << 10

func (a annuaireAPI) routes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/directory/key", a.cle)
	mux.HandleFunc("PUT /api/directory/entry", a.ecrire)
	mux.HandleFunc("DELETE /api/directory/entry", a.effacer)
	mux.HandleFunc("POST /api/directory/keypackages", a.keyPackages)
	mux.HandleFunc("GET /api/directory/token-keys", a.clesJetons)
	mux.HandleFunc("POST /api/directory/tokens", a.jetons)
	mux.HandleFunc("POST /api/directory/passes", a.passes)
	mux.HandleFunc("POST /api/directory/space", a.espace)
	mux.HandleFunc("POST /api/directory/space/return", a.rendreEspace)
	mux.HandleFunc("POST /api/directory/window", a.ouvrirFenetre)
	mux.HandleFunc("POST /api/directory/search", a.rechercher)
	mux.HandleFunc("POST /api/directory/suggest", a.suggerer)
	mux.HandleFunc("POST /api/identities", a.creerIdentite)
	mux.HandleFunc("PUT /api/identities", a.ecrireIdentite)
	mux.HandleFunc("POST /api/identities/keypackages", a.keyPackagesIdentite)
	mux.HandleFunc("POST /api/identities/extend", a.prolongerIdentite)
	mux.HandleFunc("POST /api/identities/delete", a.supprimerIdentite)
	mux.HandleFunc("GET /api/identities/permits/keys", a.clesPermis)
	mux.HandleFunc("POST /api/identities/permits", a.permis)
	mux.HandleFunc("POST /api/identities/renew", a.payerPermis)
	mux.HandleFunc("POST /api/identities/refund", a.rendrePermis)
	mux.HandleFunc("POST /api/requests/{boite}/key", a.cleParBoite)
	mux.HandleFunc("POST /api/requests/{boite}/qr", a.poserQR)
	mux.HandleFunc("POST /api/requests/{boite}/link", a.poserLien)
	mux.HandleFunc("POST /api/requests/{boite}/links", a.etatLien)
	mux.HandleFunc("POST /api/links", a.ouvrirLien)
	mux.HandleFunc("POST /api/requests/{boite}", a.deposer)
	mux.HandleFunc("POST /api/requests/{boite}/read", a.relever)
	mux.HandleFunc("POST /api/requests/{boite}/ack", a.acquitter)
	if a.a.SignalementsOuverts() {
		mux.HandleFunc("POST /api/reports", a.signaler)
		mux.HandleFunc("PUT /api/reports/photos/{n}", a.envoyerPhoto)
		mux.HandleFunc("/api/reports/photos/{n}", methodNotAllowed)
		mux.HandleFunc("POST /api/limited/read", a.lireLimite)
		mux.HandleFunc("GET /api/support", a.lireDossier)
		mux.HandleFunc("POST /api/support", a.ecrireDossier)
		mux.HandleFunc("POST /api/limited/contest", a.contester)
	}
	if a.a.MomentsOuverts() {
		mux.HandleFunc("POST /api/moments", a.publierMoment)
		mux.HandleFunc("POST /api/moments/list", a.listerMoments)
		mux.HandleFunc("POST /api/moments/mine", a.mesMoments)
		mux.HandleFunc("POST /api/moments/delete", a.supprimerMoment)
		mux.HandleFunc("POST /api/moments/contest", a.contesterMoment)
		mux.HandleFunc("POST /api/moments/report", a.signalerMoment)
		mux.HandleFunc("PUT /api/moments/segments/{n}", a.envoyerMoment)
		mux.HandleFunc("GET /api/moments/segments/{n}", a.lireMoment)
		mux.HandleFunc("/api/moments/segments/{n}", methodNotAllowed)
	}
}

// failAnnuaire : erreurs propres à l'annuaire, puis celles du compte (failCompte).
func failAnnuaire(w http.ResponseWriter, err error) {
	var bloque annuaire.ErrBloque
	var manque boites.EspaceManque
	switch {
	case errors.As(err, &manque):
		writeJSON(w, http.StatusConflict, struct {
			Error  string `json:"error"`
			Manque int    `json:"manque"`
		}{"espace", int(manque)})
	case errors.As(err, &bloque):
		writeJSON(w, http.StatusForbidden, struct {
			Error string `json:"error"`
			Fin   int64  `json:"fin"`
		}{"limited", bloque.Fin})
	case errors.Is(err, annuaire.ErrSignalements):
		writeErr(w, http.StatusTooManyRequests, "signalements")
	case errors.Is(err, annuaire.ErrMomentsPleins):
		writeErr(w, http.StatusConflict, "full")
	case errors.Is(err, annuaire.ErrAttend):
		writeErr(w, http.StatusConflict, "attend")
	case errors.Is(err, annuaire.ErrDejaContestee):
		writeErr(w, http.StatusConflict, "deja_contestee")
	case errors.Is(err, compte.ErrPseudoAutre):
		// Le pseudo envoyé n'est pas (ou plus) celui du compte : l'appareil relit son pseudo.
		writeErr(w, http.StatusConflict, "pseudo")
	case errors.Is(err, annuaire.ErrEndormie):
		writeErr(w, http.StatusConflict, "endormie")
	case errors.Is(err, annuaire.ErrPermisPris):
		writeErr(w, http.StatusConflict, "permis_pris")
	case errors.Is(err, annuaire.ErrBoitePrise):
		writeErr(w, http.StatusConflict, "boite_prise")
	case errors.Is(err, annuaire.ErrClePrise):
		writeErr(w, http.StatusConflict, "cle_prise")
	case errors.Is(err, annuaire.ErrClePerimee):
		// Clé de demandes trop vieille ou de l'avenir : l'appareil en fait une nouvelle.
		writeErr(w, http.StatusBadRequest, "cle_perimee")
	case errors.Is(err, annuaire.ErrSansEntree):
		writeErr(w, http.StatusNotFound, "not_found")
	case errors.Is(err, annuaire.ErrJeton):
		writeErr(w, http.StatusForbidden, "jeton")
	case errors.Is(err, annuaire.ErrFenetre):
		writeErr(w, http.StatusForbidden, "fenetre")
	case errors.Is(err, annuaire.ErrPreuve):
		writeErr(w, http.StatusForbidden, "preuve")
	case errors.Is(err, segments.ErrNotFound), errors.Is(err, segments.ErrBadRequest):
		fail(w, err)
	case errors.Is(err, privacypass.ErrOccupe):
		writeRetry(w, http.StatusServiceUnavailable, "busy", slotRetry)
	default:
		failCompte(w, err)
	}
}

// cle : { cle } : clé publique Ed25519 qui signe les entrées (sans session : publique).
func (a annuaireAPI) cle(w http.ResponseWriter, _ *http.Request) {
	c := a.a.Cle()
	writeJSON(w, http.StatusOK, struct {
		Cle string `json:"cle"`
	}{b64.EncodeToString(c[:])})
}

// niveau : « trouvable » ou « introuvable » (0 : inconnu).
func niveau(s string) annuaire.Niveau {
	switch s {
	case "trouvable":
		return annuaire.Trouvable
	case "introuvable":
		return annuaire.Introuvable
	}
	return 0
}

// corpsEcriture : une entrée d'annuaire à écrire.
type corpsEcriture struct {
	Pseudo      string `json:"pseudo"`
	IK          string `json:"ik"`
	CleDemandes string `json:"cle_demandes"`
	JourCle     uint32 `json:"jour_cle"`
	CertCle     string `json:"cert_cle"`
	SBoite      string `json:"s_boite"`
	Niveau      string `json:"niveau"`
}

func (b corpsEcriture) ecriture() (annuaire.Ecriture, error) {
	n := niveau(b.Niveau)
	ik, err1 := secret(b.IK, 32)
	cle, err2 := secret(b.CleDemandes, annuaire.TailleCleDemandes)
	cert, err3 := secret(b.CertCle, 64)
	sb, err4 := secret(b.SBoite, 32)
	if n == 0 || errors.Join(err1, err2, err3, err4) != nil {
		return annuaire.Ecriture{}, errBadRequest
	}
	return annuaire.Ecriture{Pseudo: []byte(b.Pseudo), IK: [32]byte(ik), CleDemandes: cle, JourCle: b.JourCle, CertCle: [64]byte(cert),
		SBoite: [32]byte(sb), Niveau: n}, nil
}

// ecrire : { pseudo, ik, cle_demandes, jour_cle, cert_cle, s_boite, niveau } → { entree } (entrée signée du jour du
// serveur ; niveau « trouvable » ou « introuvable » ; le serveur garde la boîte dérivée de s_boite, jamais s_boite ;
// boîte d'un autre compte : 409 boite_prise ; ik déjà publiée par une autre entrée : 409 cle_prise ; jour_cle : jour de
// création de la clé de demandes, trop vieux ou de l'avenir : 400 cle_perimee).
func (a annuaireAPI) ecrire(w http.ResponseWriter, r *http.Request) {
	var b corpsEcriture
	c, err := sessionAnnuaire(a.c, r, func() error { return lire(w, r, &b, maxJSON) })
	if err == nil {
		err = a.c.Attestee(c)
	}
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	e, err := b.ecriture()
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	entree, err := a.a.EcrireEntree(c, e)
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	a.rendreEntree(w, e.IK, entree, 0)
}

// rendreEntree : { entree, age?, fin? } ; age : mois de création attesté (annuaire.Age).
func (a annuaireAPI) rendreEntree(w http.ResponseWriter, ik [32]byte, entree []byte, fin int64) {
	age, err := a.a.Age(ik)
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Entree string `json:"entree"`
		Age    string `json:"age,omitempty"`
		Fin    int64  `json:"fin,omitempty"`
	}{b64.EncodeToString(entree), b64.EncodeToString(age), fin})
}

// effacer : {} ; l'entrée du compte et ses KeyPackages (sans entrée : rien, 200).
func (a annuaireAPI) effacer(w http.ResponseWriter, r *http.Request) {
	c, err := sessionAnnuaire(a.c, r, func() error { return nil })
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	if err := a.a.EffacerEntree(c); err != nil {
		failAnnuaire(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct{}{})
}

// keyPackages : { kps: [1 à 20 KeyPackages MLS], dernier_recours: rang } → {} ; remplace les
// KeyPackages publiés du compte (entrée exigée, sinon 404).
func (a annuaireAPI) keyPackages(w http.ResponseWriter, r *http.Request) {
	var b struct {
		KPs     []string `json:"kps"`
		Dernier *int     `json:"dernier_recours"`
	}
	c, err := sessionAnnuaire(a.c, r, func() error { return a.lireGros(w, r, &b, maxKeyPackagesJSON) })
	if err == nil {
		err = a.c.Attestee(c)
	}
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	// Nombre et tailles vérifiés par PoserKeyPackages (le corps est déjà borné).
	kps, err := decoderTous(b.KPs)
	if err != nil || b.Dernier == nil {
		failAnnuaire(w, errBadRequest)
		return
	}
	if err := a.a.PoserKeyPackages(c, kps, *b.Dernier); err != nil {
		failAnnuaire(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct{}{})
}

// clesJetons : clés publiques des jetons de l'annuaire d'aujourd'hui à J+7 (les mêmes pour tous), chacune signée par la
// clé de l'annuaire (annuaire.Signataire.CleJetons) : { v, emetteur, cles: [{ jour, sorte: « recherche » | « demande »
// | « identite » | « signalement », spki, sig }], espace?: [{ jour, spki, sig }] } ; espace : fichiers ouverts, les
// jours dont les jetons d'espace valent encore.
func (a annuaireAPI) clesJetons(w http.ResponseWriter, r *http.Request) {
	cl, err := a.a.Cles(r.Context())
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	ce, err := a.a.ClesEspace(r.Context())
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	type cle struct {
		Jour  string `json:"jour"`
		Sorte string `json:"sorte,omitempty"`
		SPKI  string `json:"spki"`
		Sig   string `json:"sig"`
	}
	ecrire := func(cl []annuaire.CleDuJour) []cle {
		out := make([]cle, len(cl))
		for i, c := range cl {
			out[i] = cle{time.Unix(c.Jour, 0).UTC().Format(time.DateOnly), c.Sorte.String(), b64.EncodeToString(c.SPKI),
				b64.EncodeToString(c.Sig)}
		}
		return out
	}
	writeJSON(w, http.StatusOK, struct {
		V        int    `json:"v"`
		Emetteur string `json:"emetteur"`
		Cles     []cle  `json:"cles"`
		Espace   []cle  `json:"espace,omitempty"`
	}{1, a.a.Emetteur(), ecrire(cl), ecrire(ce)})
}

// maxJetonsJSON : 100 + 150 + 1 + 3 demandes de 259 octets (348 caractères base64url, 351 avec
// guillemets et virgule) et l'enveloppe.
const maxJetonsJSON = 96 << 10

// maxEspaceJSON : 14 demandes de 351 caractères et l'enveloppe.
const maxEspaceJSON = 8 << 10

// maxRenduJSON : boites.JetonsMax jetons de 475 caractères, autant de demandes de 351, et l'enveloppe.
const maxRenduJSON = 40 << 10

// jetons : { recherche?: [TokenRequest], demande?: […], identite?: […], signalement?: […] } → { recherche, demande,
// identite, signalement? } (signatures aveugles, dans le même ordre) ; 100 de recherche, 150 de demande, 1 d'identité
// et 3 de signalement par compte et par jour de Paris (429 jusqu'à minuit au-delà) ; compte bloqué : 403 limited et fin
// si une sorte demandée lui est retirée (recherche et demande ; identité dès le deuxième blocage) ; 503 si les places
// de signature sont prises.
func (a annuaireAPI) jetons(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Recherche []string `json:"recherche"`
		Demande   []string `json:"demande"`
		Identite  []string `json:"identite"`
		// Signalement : refusée si les signalements sont fermés.
		Signalement []string `json:"signalement"`
	}
	c, err := sessionAnnuaire(a.c, r, func() error { return a.lireGros(w, r, &b, maxJetonsJSON) })
	if err == nil {
		err = a.c.Attestee(c)
	}
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	rr, err1 := decoderTous(b.Recherche)
	rd, err2 := decoderTous(b.Demande)
	ri, err3 := decoderTous(b.Identite)
	rs, err4 := decoderTous(b.Signalement)
	if errors.Join(err1, err2, err3, err4) != nil {
		failAnnuaire(w, errBadRequest)
		return
	}
	s, err := a.a.EmettreJetons(r.Context(), c, annuaire.Lots{rr, rd, ri, rs})
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Recherche   []string `json:"recherche"`
		Demande     []string `json:"demande"`
		Identite    []string `json:"identite"`
		Signalement []string `json:"signalement,omitempty"`
	}{encoderTous(s[0]), encoderTous(s[1]), encoderTous(s[2]), encoderTous(s[3])})
}

// espace : { jour, requetes: [annuaire.LotEspace TokenRequest] } → { signatures } ; jetons d'espace de ce jour,
// limits.LotsEspace fois par compte (429 ensuite) ; 400 si les fichiers sont fermés ; 503 si les places de signature
// sont prises.
func (a annuaireAPI) espace(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Jour     string   `json:"jour"`
		Requetes []string `json:"requetes"`
	}
	c, err := sessionAnnuaire(a.c, r, func() error { return a.lireGros(w, r, &b, maxEspaceJSON) })
	if err == nil {
		err = a.c.Attestee(c)
	}
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	jour, err1 := time.Parse(time.DateOnly, b.Jour)
	reqs, err2 := decoderTous(b.Requetes)
	if errors.Join(err1, err2) != nil {
		failAnnuaire(w, errBadRequest)
		return
	}
	sigs, err := a.a.EmettreEspace(r.Context(), c, jour.Unix(), reqs)
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Signatures []string `json:"signatures"`
	}{encoderTous(sigs)})
}

// rendreEspace : { jetons: [jeton d'espace], demandes: [TokenRequest, sous la clé du jour de son jeton] } → { places:
// [{ etat, signature? }] }, dans le même ordre ; etat : « rendue » (signature aveugle du jeton neuf), « prise », « neuf »
// ou « perdu » (boites.SortPlace). Sans session : ni compte ni conversation ne sont dits.
func (a annuaireAPI) rendreEspace(w http.ResponseWriter, r *http.Request) {
	if !a.limiteConnexion(w, r) {
		return
	}
	var b struct {
		Jetons   []string `json:"jetons"`
		Demandes []string `json:"demandes"`
	}
	if err := a.lireGros(w, r, &b, maxRenduJSON); err != nil {
		failAnnuaire(w, err)
		return
	}
	jetons, err1 := decoderTous(b.Jetons)
	demandes, err2 := decoderTous(b.Demandes)
	if errors.Join(err1, err2) != nil {
		failAnnuaire(w, errBadRequest)
		return
	}
	l, err := a.a.RendreEspace(r.Context(), jetons, demandes)
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	type place struct {
		Etat      string `json:"etat"`
		Signature string `json:"signature,omitempty"`
	}
	etats := [...]string{boites.PlacePrise: "prise", boites.PlaceRendue: "rendue", boites.JetonNeuf: "neuf", boites.JetonPerdu: "perdu"}
	out := make([]place, len(l))
	for i, x := range l {
		out[i] = place{etats[x.Sort], b64.EncodeToString(x.Signature)}
	}
	writeJSON(w, http.StatusOK, struct {
		Places []place `json:"places"`
	}{out})
}

// passes : { periode, requetes: [0 ou annuaire.LotPasses TokenRequest] } → { periode, reste_s, cles: [spki de la
// demi-heure, de la suivante], signatures } ; laissez-passer de la connexion des boîtes. Autre demi-heure que celle en
// cours, ou aucune requête : rien n'est signé. 24 lots par compte et par heure (429) ; 503 si les places de signature
// sont prises.
func (a annuaireAPI) passes(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Periode  *int64   `json:"periode"`
		Requetes []string `json:"requetes"`
	}
	c, err := sessionPasses(a.c, r, func() error { return lire(w, r, &b, maxJSON) })
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	reqs, err := decoderTous(b.Requetes)
	if err != nil || b.Periode == nil {
		failAnnuaire(w, errBadRequest)
		return
	}
	p, err := a.a.EmettrePasses(r.Context(), c, *b.Periode, reqs)
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Periode    int64    `json:"periode"`
		Reste      int64    `json:"reste_s"`
		Cles       []string `json:"cles"`
		Signatures []string `json:"signatures"`
	}{p.Periode, int64(p.Reste / time.Second), encoderTous(p.Cles[:]), encoderTous(p.Signatures)})
}

func decoderTous(l []string) ([][]byte, error) {
	out := make([][]byte, len(l))
	for i, s := range l {
		var err error
		if out[i], err = b64.DecodeString(s); err != nil {
			return nil, err
		}
	}
	return out, nil
}

func encoderTous(l [][]byte) []string {
	out := make([]string, len(l))
	for i, x := range l {
		out[i] = b64.EncodeToString(x)
	}
	return out
}

// limiteConnexion : limite par connexion des routes sans session (429 jusqu'à l'heure suivante).
func (a annuaireAPI) limiteConnexion(w http.ResponseWriter, r *http.Request) bool {
	if a.lim.AllowRecherche(ipOf(r)) {
		return true
	}
	writeLimit(w, a.lim.HeureRetry())
	return false
}

// repondreFiche : { trouve: false }, ou { trouve: true, ik, cle_demandes, jour_cle, cert_cle, boite, jetable?, kp? }
// (jetable : true pour une identité jetable, D42-170 ; kp : clé par boîte seulement).
func repondreFiche(w http.ResponseWriter, f *annuaire.Fiche, err error) {
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	if f == nil {
		writeJSON(w, http.StatusOK, struct {
			Trouve bool `json:"trouve"`
		}{false})
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Trouve      bool   `json:"trouve"`
		IK          string `json:"ik"`
		CleDemandes string `json:"cle_demandes"`
		JourCle     uint32 `json:"jour_cle"`
		CertCle     string `json:"cert_cle"`
		Boite       string `json:"boite"`
		Jetable     bool   `json:"jetable,omitempty"`
		KP          string `json:"kp,omitempty"`
		Bloc        string `json:"bloc,omitempty"`
	}{true, b64.EncodeToString(f.IK[:]), b64.EncodeToString(f.CleDemandes), f.JourCle, b64.EncodeToString(f.CertCle[:]),
		b64.EncodeToString(f.Boite[:]), f.Jetable, b64.EncodeToString(f.KP), b64.EncodeToString(f.Bloc)})
}

// ouvrirFenetre (sans session) : { jeton } (jeton de recherche) → { fenetre } (16 octets, pour
// 2 min de recherches et de suggestions) ; seule route de la recherche comptée par connexion.
func (a annuaireAPI) ouvrirFenetre(w http.ResponseWriter, r *http.Request) {
	if !a.limiteConnexion(w, r) {
		return
	}
	var b struct {
		Jeton string `json:"jeton"`
	}
	if err := lire(w, r, &b, maxJSON); err != nil {
		failAnnuaire(w, err)
		return
	}
	j, err := b64.DecodeString(b.Jeton)
	if err != nil {
		failAnnuaire(w, errBadRequest)
		return
	}
	f, err := a.a.OuvrirFenetre(j)
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Fenetre string `json:"fenetre"`
	}{b64.EncodeToString(f[:])})
}

// rechercher (sans session) : { pseudo, fenetre } ; absent et introuvable : la même réponse { trouve: false } ; fenêtre
// échue ou épuisée : 403 fenetre.
func (a annuaireAPI) rechercher(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Pseudo  string `json:"pseudo"`
		Fenetre string `json:"fenetre"`
	}
	if err := lire(w, r, &b, maxJSON); err != nil {
		failAnnuaire(w, err)
		return
	}
	fen, err := secret(b.Fenetre, 16)
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	f, err := a.a.Rechercher([]byte(b.Pseudo), [16]byte(fen))
	repondreFiche(w, f, err)
}

// suggerer (sans session) : { debut, fenetre } → { pseudos } (5 au plus, comptes
// « trouvables ») ; fenêtre échue ou épuisée : 403 fenetre.
func (a annuaireAPI) suggerer(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Debut   string `json:"debut"`
		Fenetre string `json:"fenetre"`
	}
	if err := lire(w, r, &b, maxJSON); err != nil {
		failAnnuaire(w, err)
		return
	}
	fen, err := secret(b.Fenetre, 16)
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	p, err := a.a.Suggerer(b.Debut, [16]byte(fen))
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Pseudos []string `json:"pseudos"`
	}{p})
}

// cleParBoite (sans session ; QR, ou KeyPackage au moment d'envoyer une demande) : { jeton, qr }
// ou { jeton, pseudo } (jeton de demande) → la fiche et son KeyPackage ; boîte inconnue, QR qui n'est
// plus affiché, autre nom : { trouve: false }, comme un pseudo absent.
func (a annuaireAPI) cleParBoite(w http.ResponseWriter, r *http.Request) {
	if !a.limiteConnexion(w, r) {
		return
	}
	var b struct {
		Jeton  string  `json:"jeton"`
		QR     *string `json:"qr"`
		Pseudo *string `json:"pseudo"`
	}
	if err := lire(w, r, &b, maxJSON); err != nil {
		failAnnuaire(w, err)
		return
	}
	boite, err1 := secret(r.PathValue("boite"), 16)
	j, err2 := b64.DecodeString(b.Jeton)
	if errors.Join(err1, err2) != nil || (b.QR == nil) == (b.Pseudo == nil) {
		failAnnuaire(w, errBadRequest)
		return
	}
	var i annuaire.Invitation
	if b.QR == nil {
		i.Pseudo = []byte(*b.Pseudo)
	} else if q, err := secret(*b.QR, 32); err == nil {
		i.QR = (*[32]byte)(q)
	} else {
		failAnnuaire(w, err)
		return
	}
	f, err := a.a.CleParBoite([16]byte(boite), i, j)
	repondreFiche(w, f, err)
}

// ouvrirLien (sans session) : { jeton, lien } (jeton de demande) → la fiche, son KeyPackage et le bloc scellé du lien,
// une seule fois ; déjà ouvert, échu ou inconnu : { trouve: false }.
func (a annuaireAPI) ouvrirLien(w http.ResponseWriter, r *http.Request) {
	if !a.limiteConnexion(w, r) {
		return
	}
	var b struct {
		Jeton string `json:"jeton"`
		Lien  string `json:"lien"`
	}
	if err := lire(w, r, &b, maxJSON); err != nil {
		failAnnuaire(w, err)
		return
	}
	j, err1 := b64.DecodeString(b.Jeton)
	l, err2 := secret(b.Lien, 32)
	if errors.Join(err1, err2) != nil {
		failAnnuaire(w, errBadRequest)
		return
	}
	f, err := a.a.OuvrirLien([32]byte(l), j)
	repondreFiche(w, f, err)
}

// poserQR (sans session) : { s_boite, qr, garde } → {} ; le QR que la personne affiche ; garde : le
// précédent n'a pas servi et vaut encore (annuaire.PoserQR) ; s_boite d'une autre boîte : 403 preuve.
func (a annuaireAPI) poserQR(w http.ResponseWriter, r *http.Request) {
	if !a.limiteConnexion(w, r) {
		return
	}
	var b struct {
		SBoite string `json:"s_boite"`
		QR     string `json:"qr"`
		Garde  bool   `json:"garde"`
	}
	if err := lire(w, r, &b, maxJSON); err != nil {
		failAnnuaire(w, err)
		return
	}
	boite, sb, err1 := preuveBoite(r, b.SBoite)
	q, err2 := secret(b.QR, 32)
	if errors.Join(err1, err2) != nil {
		failAnnuaire(w, errBadRequest)
		return
	}
	if err := a.a.PoserQR(boite, sb, [32]byte(q), b.Garde); err != nil {
		failAnnuaire(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct{}{})
}

// poserLien (sans session) : { s_boite, lien, bloc } → {} ; un lien d'invitation de 24 h et son bloc scellé, de taille
// fixe (annuaire.PoserLien) ; s_boite d'une autre boîte : 403 preuve.
func (a annuaireAPI) poserLien(w http.ResponseWriter, r *http.Request) {
	if !a.limiteConnexion(w, r) {
		return
	}
	var b struct {
		SBoite string `json:"s_boite"`
		Lien   string `json:"lien"`
		Bloc   string `json:"bloc"`
	}
	if err := lire(w, r, &b, maxJSON); err != nil {
		failAnnuaire(w, err)
		return
	}
	boite, sb, err1 := preuveBoite(r, b.SBoite)
	l, err2 := secret(b.Lien, 32)
	bloc, err3 := secret(b.Bloc, annuaire.TailleBloc)
	if errors.Join(err1, err2, err3) != nil {
		failAnnuaire(w, errBadRequest)
		return
	}
	if err := a.a.PoserLien(boite, sb, [32]byte(l), [annuaire.TailleBloc]byte(bloc)); err != nil {
		failAnnuaire(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct{}{})
}

// etatLien (sans session) : { s_boite, couper? } → { fin } : annuaire.EtatLien ; s_boite d'une autre boîte : 403 preuve.
func (a annuaireAPI) etatLien(w http.ResponseWriter, r *http.Request) {
	if !a.limiteConnexion(w, r) {
		return
	}
	var b struct {
		SBoite string `json:"s_boite"`
		Couper bool   `json:"couper"`
	}
	if err := lire(w, r, &b, maxJSON); err != nil {
		failAnnuaire(w, err)
		return
	}
	boite, sb, err := preuveBoite(r, b.SBoite)
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	fin, err := a.a.EtatLien(boite, sb, b.Couper)
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]int64{"fin": fin})
}

// deposer (sans session) : corps de compte.TailleDemande octets pile (la demande scellée),
// « Authorization: PrivateToken token=<jeton de demande> » → {} ; boîte inconnue ou pleine : la
// même réponse, jeton dépensé. Autre taille : 400, jeton non dépensé.
func (a annuaireAPI) deposer(w http.ResponseWriter, r *http.Request) {
	if !a.limiteConnexion(w, r) || a.refusGel(w, maintenance.Contacts) {
		return
	}
	boite, err1 := secret(r.PathValue("boite"), 16)
	j, err2 := privateToken(r)
	if r.ContentLength != compte.TailleDemande || errors.Join(err1, err2) != nil {
		failAnnuaire(w, errBadRequest)
		return
	}
	rc := http.NewResponseController(w)
	if err := rc.SetReadDeadline(time.Now().Add(echeanceLecture(compte.TailleDemande))); err != nil &&
		!errors.Is(err, http.ErrNotSupported) {
		failAnnuaire(w, errBadRequest)
		return
	}
	d := make([]byte, compte.TailleDemande)
	if _, err := io.ReadFull(r.Body, d); err != nil {
		failAnnuaire(w, errBadRequest)
		return
	}
	leverEcheance(rc)
	if err := a.a.Deposer([16]byte(boite), d, j); err != nil {
		failAnnuaire(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct{}{})
}

// preuveBoite : la boîte du chemin et le s_boite du corps.
func preuveBoite(r *http.Request, s string) (boite [16]byte, sb [32]byte, err error) {
	b, err1 := secret(r.PathValue("boite"), 16)
	x, err2 := secret(s, 32)
	if errors.Join(err1, err2) != nil {
		return boite, sb, errBadRequest
	}
	return [16]byte(b), [32]byte(x), nil
}

// relever (sans session) : { s_boite, apres?: { jour, n } } → { demandes: [{ n, demande, jour }] }
// (jour du dépôt, en jours depuis 1970 UTC, déjà gardé dans demandes.jour ; au plus
// annuaire.LotDemandes, du plus ancien jour au plus récent, après le dépôt apres s'il est donné :
// lot plein, relever encore après son dernier) ; s_boite d'une autre boîte : 403 preuve.
func (a annuaireAPI) relever(w http.ResponseWriter, r *http.Request) {
	if !a.limiteConnexion(w, r) {
		return
	}
	var b struct {
		SBoite string            `json:"s_boite"`
		Apres  *annuaire.Curseur `json:"apres"`
	}
	if err := lire(w, r, &b, maxJSON); err != nil {
		failAnnuaire(w, err)
		return
	}
	boite, sb, err := preuveBoite(r, b.SBoite)
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	ds, err := a.a.Relever(boite, sb, b.Apres)
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	type depot struct {
		N       int64  `json:"n"`
		Demande string `json:"demande"`
		Jour    uint32 `json:"jour"`
	}
	out := make([]depot, len(ds))
	for i, d := range ds {
		out[i] = depot{d.N, b64.EncodeToString(d.Blob), d.Jour}
	}
	writeJSON(w, http.StatusOK, struct {
		Demandes []depot `json:"demandes"`
	}{out})
}

// acquitter (sans session) : { s_boite, n: [numéros] } → {} ; efface ces dépôts (1 à
// annuaire.LotDemandes ; inconnus : ignorés) ; s_boite d'une autre boîte : 403 preuve.
func (a annuaireAPI) acquitter(w http.ResponseWriter, r *http.Request) {
	if !a.limiteConnexion(w, r) {
		return
	}
	var b struct {
		SBoite string  `json:"s_boite"`
		N      []int64 `json:"n"`
	}
	if err := lire(w, r, &b, maxJSON); err != nil {
		failAnnuaire(w, err)
		return
	}
	boite, sb, err := preuveBoite(r, b.SBoite)
	if err == nil {
		err = a.a.Acquitter(boite, sb, b.N)
	}
	if err != nil {
		failAnnuaire(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct{}{})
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
