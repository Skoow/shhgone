package api

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"time"

	"github.com/skoow/shhdrop/server/internal/attestation"
	"github.com/skoow/shhdrop/server/internal/captcha"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/limits"
	"github.com/skoow/shhdrop/server/internal/paiement"
)

// Routes du compte (conception du compte §8.6, §21.6.2 ; conception du compte par passkey §6.4),
// enregistrées seulement avec SHH_COMPTES=1 (sinon la 404 uniforme des routes inconnues). JSON
// strict, sans `null` dans les requêtes (absent ≠ null, §8.6) ; secrets en base64url sans
// bourrage de longueur exacte ; rien dans l'URL. Le jeton de session n'est lu qu'ici
// (X-Shh-Session, minimize_test.go) ; le serveur n'en garde que SHA-256. Ni sortie PRF, ni clé
// de récupération, ni K_compte ne passent par ces routes ; A_r seulement dans la requête recup.

type compteAPI struct {
	*server
	c *compte.Service
}

// Plafonds des corps : inscription/fin porte les deux coffres (256 Kio + 45 octets au plus
// chacun, 349 586 caractères en base64url) ; PUT d'un coffre, un seul.
const (
	maxInscriptionJSON = 1 << 20
	maxCoffreJSON      = 384 << 10
)

func (a compteAPI) routes(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/account/signup/begin", a.inscriptionDebut)
	mux.HandleFunc("POST /api/account/signup/finish", a.inscriptionFin)
	mux.HandleFunc("POST /api/account/signin/begin", a.connexionDebut)
	mux.HandleFunc("POST /api/account/signin/finish", a.connexionFin)
	mux.HandleFunc("POST /api/account/recovery", a.recup)
	mux.HandleFunc("POST /api/account/device/wait", a.attendre)
	mux.HandleFunc("POST /api/account/device/answer", a.repondre)
	mux.HandleFunc("POST /api/account/attest/begin", a.attestationDebut)
	mux.HandleFunc("POST /api/account/attest/finish", a.attestationFin)
	mux.HandleFunc("POST /api/account/ban/phone", a.marquerTelephone)
	// Passkeys du compte, réauthentification, nouvelle clé de récupération.
	mux.HandleFunc("POST /api/account/reauth/begin", a.reauthDebut)
	mux.HandleFunc("POST /api/account/reauth/finish", a.reauthFin)
	mux.HandleFunc("GET /api/account/passkeys", a.passkeys)
	mux.HandleFunc("POST /api/account/passkeys/begin", a.passkeysDebut)
	mux.HandleFunc("POST /api/account/passkeys/finish", a.passkeysFin)
	mux.HandleFunc("POST /api/account/passkeys/envelope", a.passkeysEnveloppe)
	mux.HandleFunc("POST /api/account/passkeys/rename", a.passkeysNommer)
	mux.HandleFunc("POST /api/account/passkeys/remove", a.passkeysRetirer)
	mux.HandleFunc("POST /api/account/recovery/renew", a.recupRenouveler)
	mux.HandleFunc("GET /api/account/recovery/envelope", a.recupEnveloppe)
	mux.HandleFunc("GET /api/account/sessions", a.sessions)
	mux.HandleFunc("POST /api/account/sessions/close", a.fermer)
	mux.HandleFunc("POST /api/account/sessions/label", a.etiquette)
	mux.HandleFunc("POST /api/account/signout", a.deconnexion)
	mux.HandleFunc("GET /api/account/vault/profile", a.lireCoffre(compte.Profil))
	mux.HandleFunc("PUT /api/account/vault/profile", a.ecrireCoffre(compte.Profil))
	mux.HandleFunc("GET /api/account/vault/private", a.lireCoffre(compte.Prive))
	mux.HandleFunc("PUT /api/account/vault/private", a.ecrireCoffre(compte.Prive))
	mux.HandleFunc("POST /api/account/username/check", a.pseudoVerifier)
	mux.HandleFunc("POST /api/account/username", a.pseudo)
	mux.HandleFunc("POST /api/account/username/available", a.pseudoInvite)
	mux.HandleFunc("POST /api/account/pass", a.lierPass)
	mux.HandleFunc("GET /api/account", a.etat)
	mux.HandleFunc("GET /api/account/export", a.export)
	mux.HandleFunc("POST /api/account/delete", a.supprimer)
}

// routesSalons : salons vivants créés par le compte, désignés par une ref éphémère
// (SHH_SALONS=1 seulement).
func (a compteAPI) routesSalons(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/account/rooms", a.salons)
	mux.HandleFunc("POST /api/account/rooms/destroy", a.salonsDetruire)
}

// failCompte : erreur du service → réponse fixe (§8.6) ; toute autre → 500 sans détail.
func failCompte(w http.ResponseWriter, err error) {
	var lim compte.ErrLimit
	var cl compte.ErrConflit
	var at compte.ErrEnAttente
	var dc compte.ErrDemandeEnCours
	var pa compte.ErrPauseAppareil
	var ban compte.ErrBanni
	type finJSON struct {
		Error string `json:"error"`
		Fin   int64  `json:"fin"`
	}
	switch {
	case errors.As(err, &at):
		// Nouvel appareil (D42-119) : aucune session, demande en attente ; pas une erreur.
		var jeton string
		if at.Jeton != ([32]byte{}) {
			jeton = b64.EncodeToString(at.Jeton[:])
		}
		writeJSON(w, http.StatusAccepted, struct {
			Attente bool   `json:"attente"`
			Jeton   string `json:"jeton,omitempty"`
			Fin     int64  `json:"fin"`
		}{true, jeton, at.Fin})
	case errors.As(err, &dc):
		writeJSON(w, http.StatusConflict, finJSON{"demande_en_cours", dc.Fin})
	case errors.As(err, &pa):
		writeJSON(w, http.StatusForbidden, finJSON{"pause_appareil", pa.Fin})
	case errors.Is(err, compte.ErrAppareilRefuse):
		writeErr(w, http.StatusForbidden, "appareil_refuse")
	case errors.Is(err, compte.ErrAttestationRequise):
		writeErr(w, http.StatusForbidden, "attestation_requise")
	case errors.Is(err, attestation.ErrRefusee):
		writeErr(w, http.StatusForbidden, "attestation_refusee")
	case errors.Is(err, attestation.ErrVersion):
		writeErr(w, http.StatusForbidden, "app_outdated")
	case errors.Is(err, compte.ErrTelephoneBanni):
		writeErr(w, http.StatusForbidden, "telephone_banni")
	case errors.Is(err, compte.ErrTelephoneLie):
		writeErr(w, http.StatusConflict, "telephone_deja_lie")
	case errors.As(err, &lim):
		writeLimit(w, lim.Retry)
	case errors.As(err, &cl):
		writeJSON(w, http.StatusConflict, struct {
			Error string `json:"error"`
			Gen   uint64 `json:"gen"`
		}{"conflict", cl.Gen})
	case errors.Is(err, compte.ErrRequete), errors.Is(err, errBadRequest), errors.Is(err, captcha.ErrInvalid):
		writeErr(w, http.StatusBadRequest, "bad_request")
	case errors.Is(err, compte.ErrSession):
		writeErr(w, http.StatusUnauthorized, "session")
	case errors.Is(err, compte.ErrIdentifiants):
		writeErr(w, http.StatusForbidden, "identifiants")
	case errors.As(err, &ban):
		// Signature ou clé de récupération vérifiée (D42-61) : de quoi contester (D42-167), et le
		// jeton de ban/phone si le bannissement du téléphone est réglé (D42-208).
		var jeton string
		if ban.Jeton != ([32]byte{}) {
			jeton = b64.EncodeToString(ban.Jeton[:])
		}
		writeJSON(w, http.StatusForbidden, struct {
			Error  string `json:"error"`
			ID     string `json:"id"`
			Motif  uint8  `json:"motif"`
			Efface string `json:"efface,omitempty"`
			Jeton  string `json:"jeton,omitempty"`
		}{"banni", ban.ID, ban.Motif, ban.Efface, jeton})
	case errors.Is(err, compte.ErrRecent):
		writeErr(w, http.StatusForbidden, "recent")
	case errors.Is(err, compte.ErrEtape):
		writeErr(w, http.StatusNotFound, "not_found")
	case errors.Is(err, compte.ErrDerniere):
		writeErr(w, http.StatusConflict, "derniere")
	case errors.Is(err, compte.ErrPasskeysMax):
		writeErr(w, http.StatusConflict, "passkeys_max")
	case errors.Is(err, compte.ErrEnveloppesMax):
		writeErr(w, http.StatusConflict, "enveloppes_max")
	case errors.Is(err, compte.ErrSansPasskey):
		writeErr(w, http.StatusForbidden, "sans_passkey")
	case errors.Is(err, compte.ErrPassAutreCompte):
		// Décision du propriétaire du 6 décembre (campagne d'essais, n° 14) : un pass rattaché
		// ne passe jamais à un autre compte.
		writeErr(w, http.StatusConflict, "pass_autre_compte")
	case errors.Is(err, compte.ErrPseudoPris):
		writeErr(w, http.StatusConflict, "pseudo_pris")
	case errors.Is(err, compte.ErrBusy):
		writeRetry(w, http.StatusServiceUnavailable, "busy", slotRetry)
	default:
		writeErr(w, http.StatusInternalServerError, "internal")
	}
}

// lire : corps JSON strict (readJSONMax) et sans aucun `null`. Même échéance de lecture que
// readJSONMax, posée avant la première lecture.
//
// Gros corps (max au-delà de maxJSON : coffres, fin d'inscription, jetons, exclusion) : lus avant
// de pouvoir tout vérifier. Sans borne, quelques centaines de
// connexions tenaient chacune 1 Mio pendant l'échéance de lecture et faisaient tuer le serveur
// par le noyau. Trois garde-fous avant la première lecture :
// longueur annoncée exigée et sous le plafond (pas d'envoi par blocs), et une place de
// grosCorps (64 en tout, 2 par connexion, 8 par bloc /48), sinon 503 busy et connexion fermée :
// lireGros seulement, lire refuse un tel plafond (erreur de programmation).
func lire(w http.ResponseWriter, r *http.Request, v any, max int64) error {
	if max > maxJSON {
		panic("api : gros corps lu sans place (lireGros)")
	}
	return lireCorps(w, r, v, max)
}

// lireGros : lire, avec les garde-fous des gros corps. Places tenues sous la clé HMAC du jour du
// limiteur : jamais le préfixe /64 ou /48 en clair comme clé de table.
func (s *server) lireGros(w http.ResponseWriter, r *http.Request, v any, max int64) error {
	if max > maxJSON {
		if r.ContentLength < 0 || r.ContentLength > max {
			w.Header().Set("Connection", "close")
			return errBadRequest
		}
		k64, k48 := s.lim.Key(ipOf(r))
		rendre, err := grosCorps.Acquire(k64, k48)
		if err != nil {
			w.Header().Set("Connection", "close")
			return compte.ErrBusy
		}
		defer rendre()
	}
	return lireCorps(w, r, v, max)
}

func lireCorps(w http.ResponseWriter, r *http.Request, v any, max int64) error {
	if !jsonType(r) { // avant toute lecture (readJSONMax le revérifie)
		return errBadRequest
	}
	rc := http.NewResponseController(w)
	// Échéance selon le plafond (echeanceLecture) : 74 s pour 1 Mio d'inscription.
	if err := rc.SetReadDeadline(time.Now().Add(echeanceLecture(max))); err != nil && !errors.Is(err, http.ErrNotSupported) {
		return errBadRequest
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, max))
	if err != nil || sansNull(body) != nil {
		return errBadRequest
	}
	r.Body = io.NopCloser(bytes.NewReader(body))
	return readJSONMax(w, r, v, max)
}

// grosCorps : lectures simultanées de gros corps JSON, pour tout le processus (au pire
// 64 × 1 Mio lus, plus leurs copies de décodage : quelques dizaines de Mio). Part équitable et
// réserve des nouveaux venus (NewFairSlots, revue du 1er décembre) : quelques adresses qui
// envoient au goutte-à-goutte ne bloquent plus l'inscription ni les coffres de tout le monde.
var grosCorps = limits.NewFairSlots(64, 2, 8)

// corpsWebhook : lectures simultanées de webhooks de paiement (16 Kio chacun, lus en 3 s au
// plus). Part équitable et réserve des nouveaux venus (revue du 1er décembre) : un seul bloc
// /48 qui tient des corps au goutte-à-goutte ne bloque plus les IPN du prestataire (paiements
// reçus mais non crédités) ; le saturer exige au moins 6 blocs, plus un par place réservée.
var corpsWebhook = limits.NewFairSlots(32, 2, 4)

func sansNull(b []byte) error {
	dec := json.NewDecoder(bytes.NewReader(b))
	for {
		tok, err := dec.Token()
		if err == io.EOF {
			return nil
		}
		if err != nil || tok == nil {
			return errBadRequest
		}
	}
}

// session : la session de X-Shh-Session (absente, mal formée, inconnue, échue : 401).
func (a compteAPI) session(r *http.Request) (compte.Courante, error) {
	tok, err := headerSecret(r, "X-Shh-Session")
	if err != nil {
		return compte.Courante{}, compte.ErrSession
	}
	return a.c.Session([32]byte(tok))
}

// sessionPuis : la session de X-Shh-Session, puis le corps par lire, puis la session de nouveau : un
// corps qui traîne ne survit ni à la fermeture de sa session ni au bannissement du compte.
func (a compteAPI) sessionPuis(r *http.Request, lire func() error) (compte.Courante, error) {
	c, err := a.session(r)
	if err != nil {
		return c, err
	}
	if err := lire(); err != nil {
		return c, err
	}
	return a.session(r)
}

// sessionCreation : la session de X-Shh-Session pour POST /api/rooms (SHH_COMPTES=1), seule
// route hors de /api/account/* où ce jeton part (conception du compte §8.5 ; appelée seulement
// par salonAPI.creer, TestSessionJamaisLueAilleurs).
func sessionCreation(c *compte.Service, r *http.Request) (compte.Courante, error) {
	return compteAPI{c: c}.session(r)
}

// sessionAchat : la session de X-Shh-Session pour POST /api/payment/order (D42-65 : une offre
// s'achète avec un compte), seule autre route hors de /api/account/* où ce jeton part ; appelée
// seulement par paiementAPI.commande (TestSessionJamaisLueAilleurs).
func sessionAchat(c *compte.Service, r *http.Request) (compte.Courante, error) {
	return compteAPI{c: c}.session(r)
}

// sessionAnnuaire : la session de X-Shh-Session pour les routes de l'annuaire écrites par le
// compte (messagerie étape 1), autour de la lecture du corps ; appelée seulement par ecrire, effacer, keyPackages et jetons, dans
// handlers_annuaire.go (TestSessionJamaisLueAilleurs).
func sessionAnnuaire(c *compte.Service, r *http.Request, lire func() error) (compte.Courante, error) {
	return compteAPI{c: c}.sessionPuis(r, lire)
}

func b32(s string) ([32]byte, error) {
	b, err := secret(s, 32)
	if err != nil {
		return [32]byte{}, err
	}
	return [32]byte(b), nil
}

// options : persistante (exigée) et étiquette ("" : aucune ; sinon 64 octets).
func options(pers *bool, etiq *string) (compte.OptionsSession, error) {
	if pers == nil || etiq == nil {
		return compte.OptionsSession{}, errBadRequest
	}
	o := compte.OptionsSession{Persistante: *pers}
	if *etiq != "" {
		var err error
		if o.Etiquette, err = secret(*etiq, 64); err != nil {
			return o, err
		}
	}
	return o, nil
}

// recup : { a_r, persistante, etiquette, altcha, hp, shown_at } → { session, h, env_r,
// blob_profil, gen_profil, blob_prive, gen_prive } (conception du compte par passkey §6.4) ;
// session récente, marquée « ouverte par la clé de récupération ». A_r n'est gardé nulle part
// (tampon effacé). Preuve anti-robot exigée (décision du 26 novembre), vérifiée avant tout essai
// de clé : refusée, 400 bad_request, sans compter d'essai. Clé inconnue : comptée comme une
// création de la connexion (captcha.RecordCreate) ; la difficulté de sa preuve anti-robot double
// à chaque tranche de 10 dans l'heure, en plus des 10 essais par heure.
func (a compteAPI) recup(w http.ResponseWriter, r *http.Request) {
	var b struct {
		AR          string        `json:"a_r"`
		Persistante *bool         `json:"persistante"`
		Etiquette   *string       `json:"etiquette"`
		Altcha      string        `json:"altcha"`
		HP          string        `json:"hp"`
		ShownAt     string        `json:"shown_at"`
		Appareil    *appareilJSON `json:"appareil"`
	}
	if err := lire(w, r, &b, maxJSON); err != nil {
		failCompte(w, err)
		return
	}
	aR, err := b32(b.AR)
	b.AR = ""
	o, err2 := options(b.Persistante, b.Etiquette)
	app, err3 := b.Appareil.lire()
	if err != nil || err2 != nil || err3 != nil {
		clear(aR[:])
		failCompte(w, errBadRequest)
		return
	}
	ip := ipOf(r)
	if err := a.antiRobot(b.Altcha, b.ShownAt, b.HP, ip); err != nil {
		clear(aR[:])
		failCompte(w, err)
		return
	}
	ov, err := a.c.Recup(ip, aR, o, app, compte.DefiRecup(b.Altcha))
	clear(aR[:])
	if errors.Is(err, compte.ErrIdentifiants) {
		a.cap.RecordCreate(ip)
	}
	if err != nil {
		failCompte(w, err)
		return
	}
	ecrireOuverture(w, ov)
}

type sessionJSON struct {
	Sid         string `json:"sid"`
	Ajoutee     string `json:"ajoutee"`
	Etiquette   string `json:"etiquette"`
	Courante    bool   `json:"courante"`
	Persistante bool   `json:"persistante"`
	ParRecup    bool   `json:"par_recup"`
}

func (a compteAPI) sessions(w http.ResponseWriter, r *http.Request) {
	c, err := a.session(r)
	if err != nil {
		failCompte(w, err)
		return
	}
	vs, err := a.c.Sessions(c)
	if err != nil {
		failCompte(w, err)
		return
	}
	out := make([]sessionJSON, 0, len(vs))
	for _, v := range vs {
		out = append(out, sessionJSON{b64.EncodeToString(v.Sid[:]), v.Ajoutee, b64.EncodeToString(v.Etiquette),
			v.Courante, v.Persistante, v.ParRecup})
	}
	writeJSON(w, http.StatusOK, struct {
		Sessions []sessionJSON `json:"sessions"`
	}{out})
}

// fermer : { sid } ou { autres: true }, exactement l'un des deux.
func (a compteAPI) fermer(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Sid    *string `json:"sid"`
		Autres *bool   `json:"autres"`
	}
	c, ok := a.sessionEtCorps(w, r, &b)
	if !ok {
		return
	}
	if (b.Sid == nil) == (b.Autres == nil) || (b.Autres != nil && !*b.Autres) {
		failCompte(w, errBadRequest)
		return
	}
	var err error
	if b.Autres != nil {
		err = a.c.FermerAutres(c)
	} else {
		var sid []byte
		if sid, err = secret(*b.Sid, 16); err == nil {
			err = a.c.FermerSession(c, [16]byte(sid))
		}
	}
	if err != nil {
		failCompte(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct{}{})
}

// etiquette : { etiquette } (64 octets chiffrés par l'appareil) → {} ; nom d'appareil de la
// session courante, posé après la connexion (K_etiquette vient de K_compte, que
// l'appareil n'a qu'après la réponse de connexion).
func (a compteAPI) etiquette(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Etiquette string `json:"etiquette"`
	}
	c, ok := a.sessionEtCorps(w, r, &b)
	if !ok {
		return
	}
	etiq, err := secret(b.Etiquette, 64)
	if err != nil {
		failCompte(w, err)
		return
	}
	if err := a.c.EtiquetterSession(c, etiq); err != nil {
		failCompte(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct{}{})
}

func (a compteAPI) deconnexion(w http.ResponseWriter, r *http.Request) {
	var b struct{}
	c, ok := a.sessionEtCorps(w, r, &b)
	if !ok {
		return
	}
	if err := a.c.Deconnexion(c); err != nil {
		failCompte(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct{}{})
}

// recupEnveloppe : GET /api/account/recovery/envelope (session) → {"env_r"} : vérification de la clé
// de récupération sur l'appareil (rappel des 6 mois), sans rien envoyer de la clé.
func (a compteAPI) recupEnveloppe(w http.ResponseWriter, r *http.Request) {
	c, err := a.session(r)
	if err != nil {
		failCompte(w, err)
		return
	}
	env, err := a.c.EnveloppeRecup(c)
	if err != nil {
		failCompte(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		EnvR string `json:"env_r"`
	}{b64.EncodeToString(env)})
}

func (a compteAPI) lireCoffre(sorte compte.Coffre) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		c, err := a.session(r)
		if err != nil {
			failCompte(w, err)
			return
		}
		blob, gen, err := a.c.LireCoffre(c, sorte)
		if err != nil {
			failCompte(w, err)
			return
		}
		writeJSON(w, http.StatusOK, struct {
			Blob string `json:"blob"`
			Gen  uint64 `json:"gen"`
		}{b64.EncodeToString(blob), gen})
	}
}

func (a compteAPI) ecrireCoffre(sorte compte.Coffre) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var b struct {
			IfGen *uint64 `json:"if_gen"`
			Blob  string  `json:"blob"`
		}
		c, err := a.sessionPuis(r, func() error { return a.lireGros(w, r, &b, maxCoffreJSON) })
		if err != nil {
			failCompte(w, err)
			return
		}
		if b.IfGen == nil {
			failCompte(w, errBadRequest)
			return
		}
		blob, err := b64.DecodeString(b.Blob)
		if err != nil {
			failCompte(w, errBadRequest)
			return
		}
		gen, err := a.c.EcrireCoffre(c, sorte, *b.IfGen, blob)
		if err != nil {
			failCompte(w, err)
			return
		}
		writeJSON(w, http.StatusOK, struct {
			Gen uint64 `json:"gen"`
		}{gen})
	}
}

// pseudoVerifier : { p_canon, pseudo } avec une session, ou { etape, p_canon, pseudo } pendant
// l'inscription. pseudo : le pseudo exact affiché (D42-61), pour refuser le pseudo exact d'un banni.
func (a compteAPI) pseudoVerifier(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Etape  *string `json:"etape"`
		PCanon string  `json:"p_canon"`
		Pseudo string  `json:"pseudo"`
	}
	var c compte.Courante
	var err error
	if len(r.Header.Values("X-Shh-Session")) != 0 {
		if c, err = a.session(r); err != nil {
			failCompte(w, err)
			return
		}
	}
	if err := lire(w, r, &b, maxJSON); err != nil {
		failCompte(w, err)
		return
	}
	var libre bool
	switch {
	case b.Etape != nil:
		var e [32]byte
		if e, err = b32(*b.Etape); err == nil {
			libre, err = a.c.PseudoVerifierEtape(ipOf(r), e, []byte(b.PCanon), []byte(b.Pseudo))
		}
	case c.H != [16]byte{}:
		libre, err = a.c.PseudoVerifier(c, []byte(b.PCanon), []byte(b.Pseudo))
	default:
		err = compte.ErrSession
	}
	if err != nil {
		failCompte(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Libre bool `json:"libre"`
	}{libre})
}

// pseudoInvite : { p_canon, pseudo } → { libre }, pour l'invité d'un salon (sans compte ni salon).
func (a compteAPI) pseudoInvite(w http.ResponseWriter, r *http.Request) {
	var b struct {
		PCanon string `json:"p_canon"`
		Pseudo string `json:"pseudo"`
	}
	if err := lire(w, r, &b, maxJSON); err != nil {
		failCompte(w, err)
		return
	}
	libre, err := a.c.PseudoVerifierInvite(ipOf(r), []byte(b.PCanon), []byte(b.Pseudo))
	if err != nil {
		failCompte(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Libre bool `json:"libre"`
	}{libre})
}

func (a compteAPI) pseudo(w http.ResponseWriter, r *http.Request) {
	var b struct {
		PCanon string `json:"p_canon"`
		Pseudo string `json:"pseudo"`
	}
	c, ok := a.sessionEtCorps(w, r, &b)
	if !ok {
		return
	}
	if err := a.c.ChangerPseudo(c, []byte(b.PCanon), []byte(b.Pseudo)); err != nil {
		failCompte(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct{}{})
}

// lierPass : { pass } (P en base64url, 43 caractères) avec une session : le pass détenu par cet
// appareil est rattaché au compte (D42-61), pour être révoqué si le compte est banni. Pass
// inconnu du paiement : 404 not_found, rien n'est gardé. Seule l'empreinte Q est gardée.
func (a compteAPI) lierPass(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Pass string `json:"pass"`
	}
	c, ok := a.sessionEtCorps(w, r, &b)
	if !ok {
		return
	}
	p, err := paiement.PassDe(b.Pass)
	if err != nil {
		failCompte(w, errBadRequest)
		return
	}
	q := p.Empreinte()
	clear(p[:])
	if err := a.c.LierPass(c, q); err != nil {
		if errors.Is(err, compte.ErrPassInconnu) {
			err = compte.ErrEtape
		}
		failCompte(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct{}{})
}

// etat : GET /api/account (§8.6, §21.6.2).
func (a compteAPI) etat(w http.ResponseWriter, r *http.Request) {
	c, err := a.session(r)
	if err != nil {
		failCompte(w, err)
		return
	}
	et, err := a.c.Etat(c)
	if err != nil {
		failCompte(w, err)
		return
	}
	demande := demandeDe(et.Demande)
	var acceptee *demandeJSON
	if et.Demande != nil && et.Demande.Acceptee {
		demande, acceptee = nil, demande
	}
	type limites struct {
		Salons int `json:"salons"`
		Places int `json:"places"`
		Heures int `json:"heures"`
	}
	writeJSON(w, http.StatusOK, struct {
		H      string `json:"h"`
		CreeLe string `json:"cree_le"`
		// D42-94 : plus de paliers « neuf » et « confirmé » ; champs palier et confirme_le retirés
		// le 4 décembre (décision du propriétaire, aucun site en ligne ne les exige plus).
		Limites      limites `json:"limites"`
		SalonsActifs int     `json:"salons_actifs"`
		// D42-86 : offre Plus (1) ou Pro (2) d'un pass valable rattaché au compte, 0 sinon (la
		// personne la connaît déjà ; rien d'écrit). D42-87 : plus de compteurs de nouveaux salons
		// du jour ni du mois (salons_jour, salons_mois, salons_mois_max, recharge retirés).
		Offre int `json:"offre"`
		// D42-119 : demande d'un nouvel appareil, à accepter ou refuser (null : aucune).
		Demande *demandeJSON `json:"demande"`
		// Demande acceptée, appareil pas encore entré : se refuse encore (à part de demande, qu'un
		// site plus ancien proposerait d'accepter de nouveau).
		DemandeAcceptee *demandeJSON `json:"demande_acceptee,omitempty"`
	}{b64.EncodeToString(et.H[:]), et.CreeLe,
		limites{et.Limites.Salons, et.Limites.Places, et.Limites.Heures}, et.SalonsActifs, et.Limites.Offre, demande, acceptee})
}

// export : GET export (§12.4 ; conception du compte par passkey §3.6) : données du serveur :
// dates, appareils (au mois, « Rester connecté », ouverts par la clé de récupération), passkeys
// (mois, liée ou synchronisable, avec ou sans enveloppe PRF, clé publique COSE en base64url pour
// la portabilité, compteur), jours des changements de pseudo, salons, nombre de pass, demande d'un
// nouvel appareil et pause après un refus. Ni empreinte, ni enveloppe, ni coffre.
func (a compteAPI) export(w http.ResponseWriter, r *http.Request) {
	c, err := a.session(r)
	if err != nil {
		failCompte(w, err)
		return
	}
	x, err := a.c.Export(c)
	if err != nil {
		failCompte(w, err)
		return
	}
	type appareil struct {
		Ajoutee     string `json:"ajoutee"`
		Persistante bool   `json:"persistante"`
		ParRecup    bool   `json:"par_recup"`
		Passkey     bool   `json:"passkey"`
	}
	type passkey struct {
		Ajoutee  string `json:"ajoutee"`
		BE       bool   `json:"be"`
		PRF      bool   `json:"prf"`
		ClePub   string `json:"cle_pub"`
		Compteur int64  `json:"compteur"`
	}
	ss := make([]appareil, 0, len(x.Sessions))
	for _, v := range x.Sessions {
		ss = append(ss, appareil{v.Ajoutee, v.Persistante, v.ParRecup, v.Passkey})
	}
	ps := make([]passkey, 0, len(x.Passkeys))
	for _, v := range x.Passkeys {
		ps = append(ps, passkey{v.Ajoutee, v.BE, v.PRF, b64.EncodeToString(v.ClePub), v.Compteur})
	}
	type connu struct {
		Ajoute string `json:"ajoute"`
		Refuse bool   `json:"refuse"`
		ClePub string `json:"cle_pub"`
		// AttMois : mois de la dernière attestation de l'app.
		AttMois string `json:"att_mois,omitempty"`
	}
	as := make([]connu, 0, len(x.Appareils))
	for _, v := range x.Appareils {
		as = append(as, connu{v.Ajoute, v.Refuse, b64.EncodeToString(v.ClePub), v.Atteste})
	}
	type entree struct {
		Niveau      string `json:"niveau"`
		Pseudo      string `json:"pseudo,omitempty"`
		IK          string `json:"ik"`
		Boite       string `json:"boite"`
		KeyPackages int    `json:"keypackages"`
		Demandes    int    `json:"demandes"`
	}
	var an *entree
	if a := x.Annuaire; a != nil {
		an = &entree{a.Niveau, a.Pseudo, b64.EncodeToString(a.IK), b64.EncodeToString(a.Boite), a.KeyPackages, a.Demandes}
	}
	writeJSON(w, http.StatusOK, struct {
		CreeLe        string       `json:"cree_le"`
		VuMois        string       `json:"vu_mois"`
		PseudoChanges []string     `json:"pseudo_changes"`
		SalonsActifs  int          `json:"salons_actifs"`
		Pass          int          `json:"pass"`
		Sessions      []appareil   `json:"sessions"`
		Passkeys      []passkey    `json:"passkeys"`
		Appareils     []connu      `json:"appareils"`
		Demande       *demandeJSON `json:"demande"`
		PauseAppareil string       `json:"pause_appareil"`
		Annuaire      *entree      `json:"annuaire,omitempty"`
	}{x.CreeLe, x.VuMois, x.PseudoChanges, x.SalonsActifs, x.Pass, ss, ps, as, demandeDe(x.Demande), x.PauseAppareil, an})
}

// supprimer : {} → { salons_fermes } (session récente ; plus d'attente).
func (a compteAPI) supprimer(w http.ResponseWriter, r *http.Request) {
	var b struct{}
	c, ok := a.sessionEtCorps(w, r, &b)
	if !ok {
		return
	}
	n, err := a.c.Supprimer(c)
	if err != nil {
		failCompte(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Salons int `json:"salons_fermes"`
	}{n})
}

// salons : GET /api/account/rooms (session) → { salons: [{ ref, expire_vers, places, sieges }] } :
// salons vivants créés par ce compte (conception §21.6.2) ; ref : 16 octets aléatoires, valables
// 10 min, en mémoire ; expire_vers : échéance au quart d'heure (« 2026-11-14T21:45Z », déjà la
// seule date de la ligne) ; places : max_members ; sieges : sièges occupés. Aucune valeur de la
// ligne du salon ne sort.
func (a compteAPI) salons(w http.ResponseWriter, r *http.Request) {
	c, err := a.session(r)
	if err != nil {
		failCompte(w, err)
		return
	}
	ls, err := a.c.SalonsListe(c)
	if err != nil {
		failCompte(w, err)
		return
	}
	type ligne struct {
		Ref        string `json:"ref"`
		ExpireVers string `json:"expire_vers"`
		Places     int    `json:"places"`
		Sieges     int    `json:"sieges"`
	}
	out := make([]ligne, 0, len(ls))
	for _, l := range ls {
		out = append(out, ligne{b64.EncodeToString(l.Ref[:]), time.Unix(l.ExpireVers, 0).UTC().Format("2006-01-02T15:04Z"),
			l.Places, l.Sieges})
	}
	writeJSON(w, http.StatusOK, struct {
		Salons []ligne `json:"salons"`
	}{out})
}

// salonsDetruire : POST /api/account/rooms/destroy (session) { ref } → {} : même effet que
// « Détruire » du créateur. Ref inconnue, échue, d'un autre compte, salon fini : 404 not_found.
func (a compteAPI) salonsDetruire(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Ref string `json:"ref"`
	}
	c, ok := a.sessionEtCorps(w, r, &b)
	if !ok {
		return
	}
	ref, err := secret(b.Ref, 16)
	if err != nil {
		failCompte(w, errBadRequest)
		return
	}
	if err := a.c.DetruireParRef(c, [16]byte(ref)); err != nil {
		failCompte(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct{}{})
}
