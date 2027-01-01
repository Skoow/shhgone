package api

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"github.com/skoow/shhdrop/server/internal/attestation"
	"github.com/skoow/shhdrop/server/internal/captcha"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/limits"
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
	mux.HandleFunc("POST /api/account/signin/code", a.ouvrirParCode)
	mux.HandleFunc("POST /api/account/phone/code", a.codeTelephone)
	mux.HandleFunc("POST /api/account/phone/close", a.fermerTelephone)
	mux.HandleFunc("POST /api/account/site/close", a.fermerSite)
	mux.HandleFunc("POST /api/account/request", a.demander)
	mux.HandleFunc("POST /api/account/request/cancel", a.annuler)
	mux.HandleFunc("POST /api/account/request/answer", a.repondre)
	mux.HandleFunc("POST /api/account/attest/begin", a.attestationDebut)
	mux.HandleFunc("POST /api/account/attest/finish", a.attestationFin)
	mux.HandleFunc("POST /api/account/ban/phone", a.marquerTelephone)
	// Passkeys du compte, réauthentification, nouvelle clé de récupération.
	mux.HandleFunc("POST /api/account/reauth/begin", a.reauthDebut)
	mux.HandleFunc("POST /api/account/reauth/finish", a.reauthFin)
	mux.HandleFunc("POST /api/account/reauth/key", a.reauthCle)
	mux.HandleFunc("GET /api/account/passkeys", a.passkeys)
	mux.HandleFunc("POST /api/account/passkeys/begin", a.passkeysDebut)
	mux.HandleFunc("POST /api/account/passkeys/finish", a.passkeysFin)
	mux.HandleFunc("POST /api/account/passkeys/envelope", a.passkeysEnveloppe)
	mux.HandleFunc("POST /api/account/passkeys/rename", a.passkeysNommer)
	mux.HandleFunc("POST /api/account/passkeys/remove", a.passkeysRetirer)
	mux.HandleFunc("POST /api/account/recovery/renew", a.recupRenouveler)
	mux.HandleFunc("GET /api/account/recovery/envelope", a.recupEnveloppe)
	mux.HandleFunc("POST /api/account/signout", a.deconnexion)
	mux.HandleFunc("GET /api/account/vault/profile", a.lireCoffre(compte.Profil))
	mux.HandleFunc("PUT /api/account/vault/profile", a.ecrireCoffre(compte.Profil))
	mux.HandleFunc("GET /api/account/vault/private", a.lireCoffre(compte.Prive))
	mux.HandleFunc("PUT /api/account/vault/private", a.ecrireCoffre(compte.Prive))
	mux.HandleFunc("POST /api/account/username/check", a.pseudoVerifier)
	mux.HandleFunc("POST /api/account/username", a.pseudo)
	mux.HandleFunc("GET /api/account", a.etat)
	mux.HandleFunc("GET /api/account/export", a.export)
	mux.HandleFunc("POST /api/account/delete", a.supprimer)
}

// failCompte : erreur du service → réponse fixe (§8.6) ; toute autre → 500 sans détail.
func failCompte(w http.ResponseWriter, err error) {
	var lim compte.ErrLimit
	var cl compte.ErrConflit
	var cd compte.ErrCodeDemande
	var ban compte.ErrBanni
	switch {
	case errors.As(err, &cd):
		// Autre téléphone : aucune session, un code est demandé (signin/code) ; pas une erreur.
		writeJSON(w, http.StatusAccepted, struct {
			CodeDemande bool   `json:"code_demande"`
			Jeton       string `json:"jeton"`
			Fin         int64  `json:"fin"`
		}{true, b64.EncodeToString(cd.Jeton[:]), cd.Fin})
	case errors.Is(err, compte.ErrCode):
		writeErr(w, http.StatusForbidden, "code")
	case errors.Is(err, compte.ErrAttente):
		writeErr(w, http.StatusForbidden, "attente")
	case errors.Is(err, compte.ErrDemande):
		writeErr(w, http.StatusConflict, "demande")
	case errors.Is(err, compte.ErrEffacer):
		// Téléphone déconnecté : il efface tout, puis appelle signout.
		writeErr(w, http.StatusUnauthorized, "effacer")
	case errors.Is(err, compte.ErrRefus):
		writeErr(w, http.StatusUnauthorized, "refus")
	case errors.Is(err, compte.ErrSupprime):
		writeErr(w, http.StatusUnauthorized, "supprime")
	case errors.Is(err, compte.ErrSorte):
		writeErr(w, http.StatusForbidden, "sorte")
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
		// Signature ou clé de récupération vérifiée (D42-61) : de quoi contester (D42-167), le jeton de ban/phone si le
		// bannissement du téléphone est réglé (D42-208), et pour l'app de quoi lire le nom du compte (ErrBanni).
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
			*coffreJSON
		}{"banni", ban.ID, ban.Motif, ban.Efface, jeton, coffreDe(ban.Coffre)})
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
	case errors.Is(err, compte.ErrPseudoPris):
		writeErr(w, http.StatusConflict, "pseudo_pris")
	case errors.Is(err, compte.ErrBusy):
		writeRetry(w, http.StatusServiceUnavailable, "busy", slotRetry)
	default:
		writeErr(w, http.StatusInternalServerError, "internal")
	}
}

// lire : corps JSON strict (readJSONMax) et sans aucun `null`.
//
// Gros corps (max au-delà de maxPasskey : coffres, fin d'inscription) : lus avant
// de pouvoir tout vérifier. Sans borne, quelques centaines de
// connexions tenaient chacune 1 Mio pendant l'échéance de lecture et faisaient tuer le serveur
// par le noyau. Trois garde-fous avant la première lecture :
// longueur annoncée exigée et sous le plafond (pas d'envoi par blocs), et une place de
// grosCorps (64 en tout, 2 par connexion, 8 par bloc /48), sinon 503 busy et connexion fermée :
// lireGros seulement, lire refuse un tel plafond (erreur de programmation).
func lire(w http.ResponseWriter, r *http.Request, v any, max int64) error {
	if max > maxPasskey {
		panic("api : gros corps lu sans place (lireGros)")
	}
	return lireCorps(w, r, v, max)
}

// lireGros : lire, avec les garde-fous des gros corps. Places tenues sous la clé HMAC du jour du
// limiteur : jamais le préfixe /64 ou /48 en clair comme clé de table.
func (s *server) lireGros(w http.ResponseWriter, r *http.Request, v any, max int64) error {
	if max > maxPasskey {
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
	body, err := lireOctets(w, r, max)
	if err != nil {
		return err
	}
	if err := sansNull(body); err != nil {
		return err
	}
	return decoderJSON(body, v)
}

// grosCorps : lectures simultanées de gros corps JSON, pour tout le processus. Un corps de 1 Mio alloue
// ≈ 11 Mio, décodage compris (BenchmarkGrosCorps) : ≈ 0,7 Gio pour 64 au même instant, au pire. Part équitable et
// réserve des nouveaux venus (NewFairSlots, revue du 1er décembre) : quelques adresses qui
// envoient au goutte-à-goutte ne bloquent plus l'inscription ni les coffres de tout le monde.
var grosCorps = limits.NewFairSlots(64, 2, 8)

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

// sessionAnnuaire : la session de X-Shh-Session pour les routes de l'annuaire écrites par le
// compte (messagerie étape 1), autour de la lecture du corps ; session du site refusée (la messagerie est dans l'app) ; appelée seulement par ecrire, effacer, keyPackages, jetons et passes, dans
// handlers_annuaire.go (TestSessionJamaisLueAilleurs).
func sessionAnnuaire(c *compte.Service, r *http.Request, lire func() error) (compte.Courante, error) {
	x, err := compteAPI{c: c}.sessionPuis(r, lire)
	if err == nil && x.Site {
		err = compte.ErrSorte
	}
	return x, err
}

// sessionPasses : sessionAnnuaire attestée, ou le téléphone d'un compte supprimé (compte.LotsSupprime), pour les laissez-passer
// des boîtes seulement.
func sessionPasses(c *compte.Service, r *http.Request, lire func() error) (compte.Courante, error) {
	x, err := sessionAnnuaire(c, r, lire)
	if errors.Is(err, compte.ErrSupprime) {
		tok, _ := headerSecret(r, "X-Shh-Session")
		return c.Partie([32]byte(tok)), lire()
	}
	if err == nil {
		err = c.Attestee(x)
	}
	return x, err
}

func b32(s string) ([32]byte, error) {
	b, err := secret(s, 32)
	if err != nil {
		return [32]byte{}, err
	}
	return [32]byte(b), nil
}

// options : persistante, exigée ; sorte de la session d'après la requête (duSite).
func options(r *http.Request, pers *bool) (compte.OptionsSession, error) {
	if pers == nil {
		return compte.OptionsSession{}, errBadRequest
	}
	return compte.OptionsSession{Persistante: *pers, Site: duSite(r)}, nil
}

// recup : { a_r, persistante, altcha, hp, shown_at } → { session, h, env_r,
// blob_profil, gen_profil, blob_prive, gen_prive } (conception du compte par passkey §6.4) ;
// session récente. A_r n'est gardé nulle part
// (tampon effacé). Preuve anti-robot exigée (décision du 26 novembre), vérifiée avant tout essai
// de clé : refusée, 400 bad_request, sans compter d'essai. Clé inconnue : comptée comme une
// création de la connexion (captcha.RecordCreate) ; la difficulté de sa preuve anti-robot double
// à chaque tranche de 10 dans l'heure, en plus des 10 essais par heure.
func (a compteAPI) recup(w http.ResponseWriter, r *http.Request) {
	var b struct {
		AR          string        `json:"a_r"`
		Persistante *bool         `json:"persistante"`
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
	o, err2 := options(r, b.Persistante)
	app, err3 := b.Appareil.pour(o)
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

// deconnexion : signout {} → {} ; aussi la réponse d'un téléphone qui a reçu l'ordre d'effacer (401 effacer ou supprime) et
// l'a fait.
func (a compteAPI) deconnexion(w http.ResponseWriter, r *http.Request) {
	var b struct{}
	c, err := a.sessionPuis(r, func() error { return lire(w, r, &b, maxJSON) })
	if err == nil {
		err = a.c.Deconnexion(c)
	} else if errors.Is(err, compte.ErrEffacer) || errors.Is(err, compte.ErrSupprime) {
		tok, _ := headerSecret(r, "X-Shh-Session")
		err = a.c.EffacementFait([32]byte(tok))
	}
	if err != nil {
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

func (a compteAPI) pseudo(w http.ResponseWriter, r *http.Request) {
	var b struct {
		PCanon string `json:"p_canon"`
		Pseudo string `json:"pseudo"`
	}
	c, ok := a.sessionEtCorps(w, r, &b, maxJSON)
	if !ok {
		return
	}
	if err := a.c.ChangerPseudo(c, []byte(b.PCanon), []byte(b.Pseudo)); err != nil {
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
	type telephone struct {
		Depuis  *string `json:"depuis"`
		Passkey string  `json:"passkey"`
	}
	type site struct {
		Depuis string `json:"depuis"`
	}
	out := struct {
		H      string `json:"h"`
		CreeLe string `json:"cree_le"`
		// Telephone : null, aucun ; depuis : mois d'ouverture de sa session (null : fermée, il revient sans code) ;
		// passkey : cred_id de la sienne, retirable en le déconnectant (vide : aucune). PasskeyRestante : cred_id de celle d'un téléphone
		// déconnecté, encore au compte (vide : aucune). Site : session du site (null : fermée).
		Telephone       *telephone `json:"telephone"`
		PasskeyRestante string     `json:"passkey_restante"`
		Site            *site      `json:"site"`
		// Demande : le geste grave en cours (null : aucun) ; Attend : un nouveau attendrait 24 h.
		Demande     *demandeJSON `json:"demande"`
		Attend      bool         `json:"attend"`
		CleAChanger bool         `json:"cle_a_changer"`
		GenProfil   int64        `json:"gen_profil"`
	}{H: b64.EncodeToString(et.H[:]), CreeLe: et.CreeLe, Demande: demandeDe(et.Attente), Attend: et.Attend, CleAChanger: et.CleAChanger, GenProfil: et.GenProfil,
		PasskeyRestante: b64.EncodeToString([]byte(et.PasskeyRestante))}
	if et.Connu || et.Telephone != "" {
		out.Telephone = &telephone{Passkey: b64.EncodeToString([]byte(et.PasskeyTelephone))}
		if et.Telephone != "" {
			out.Telephone.Depuis = &et.Telephone
		}
	}
	if et.Site != "" {
		out.Site = &site{et.Site}
	}
	writeJSON(w, http.StatusOK, out)
}

// export : GET export (§12.4 ; conception du compte par passkey §3.6) : données du serveur :
// dates, mois d'ouverture de la session, passkeys
// (mois, liée ou synchronisable, avec ou sans enveloppe PRF, clé publique COSE en base64url pour
// la portabilité, compteur), jours des changements de pseudo, téléphone. Ni empreinte, ni enveloppe, ni coffre.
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
	type passkey struct {
		Ajoutee  string `json:"ajoutee"`
		BE       bool   `json:"be"`
		PRF      bool   `json:"prf"`
		ClePub   string `json:"cle_pub"`
		Compteur int64  `json:"compteur"`
		// UnePreuve : ajoutée depuis le site avec une seule preuve.
		UnePreuve bool `json:"une_preuve"`
	}
	ps := make([]passkey, 0, len(x.Passkeys))
	for _, v := range x.Passkeys {
		ps = append(ps, passkey{v.Ajoutee, v.BE, v.PRF, b64.EncodeToString(v.ClePub), v.Compteur, v.Seule})
	}
	type telephone struct {
		Ajoute     string `json:"ajoute"`
		Deconnecte bool   `json:"deconnecte"`
		// AttMois : mois de la dernière attestation de l'app.
		AttMois string `json:"att_mois,omitempty"`
	}
	var tel *telephone
	if t := x.Telephone; t != nil {
		tel = &telephone{t.Ajoute, t.Coupe, t.Atteste}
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
		CreeLe        string     `json:"cree_le"`
		VuMois        string     `json:"vu_mois"`
		PseudoChanges []string   `json:"pseudo_changes"`
		SessionMois   string     `json:"session_mois"`
		Passkeys      []passkey  `json:"passkeys"`
		Telephone     *telephone `json:"telephone"`
		Annuaire      *entree    `json:"annuaire,omitempty"`
		// Cle : la clé de récupération (« ordinaire », « a_changer », « une_preuve »).
		Cle     string       `json:"cle"`
		Demande *demandeJSON `json:"demande,omitempty"`
	}{x.CreeLe, x.VuMois, x.PseudoChanges, x.SessionMois, ps, tel, an, [...]string{"ordinaire", "a_changer", "une_preuve"}[x.Cle], demandeDe(x.Attente)})
}

// supprimer : {} → {} (session récente ; plus d'attente).
func (a compteAPI) supprimer(w http.ResponseWriter, r *http.Request) {
	var b struct{}
	c, ok := a.sessionEtCorps(w, r, &b, maxJSON)
	if !ok {
		return
	}
	if err := a.c.Supprimer(c); err != nil {
		failCompte(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct{}{})
}
