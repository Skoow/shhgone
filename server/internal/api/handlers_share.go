package api

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/netip"
	"strconv"
	"sync"
	"time"

	"github.com/skoow/shhdrop/server/internal/captcha"
	"github.com/skoow/shhdrop/server/internal/limits"
	"github.com/skoow/shhdrop/server/internal/salon"
	"github.com/skoow/shhdrop/server/internal/share"
	"github.com/skoow/shhdrop/server/internal/token"
)

func secs(d time.Duration) int64 { return int64(d / time.Second) }

// saltID lie un jeton shown_at à un seul défi : 128 bits de SHA-256 du sel ALTCHA.
func saltID(salt string) string {
	h := sha256.Sum256([]byte(salt))
	return hex.EncodeToString(h[:16])
}

// altchaSalt extrait le sel d'une solution ALTCHA (vérifiée ensuite par captcha.Verify).
func altchaSalt(payload string) (string, error) {
	raw, err := base64.StdEncoding.DecodeString(payload)
	var p struct {
		Salt string `json:"salt"`
	}
	if err != nil || json.Unmarshal(raw, &p) != nil || p.Salt == "" {
		return "", errBadRequest
	}
	return p.Salt, nil
}

// GET /api/captcha : défi ALTCHA + jeton signé de l'heure d'affichage (valable 2 min),
// lié à ce défi : un shown_at ne sert qu'une fois, puisque le défi est à usage unique.
func (s *server) captcha(w http.ResponseWriter, r *http.Request) {
	ch, err := s.cap.Challenge(ipOf(r))
	if err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		captcha.Challenge
		ShownAt string `json:"shown_at"`
	}{ch, s.sig.Issue(token.CaptchaShown, saltID(ch.Salt), 0, s.svc.Now().Add(captchaTTL))})
}

// dayLeft : GET /api/shares/day-left → {"day_left": n} : octets utiles que la connexion de
// l'appelant peut encore réserver aujourd'hui (jour de Paris) en gratuit (D42-37, dit avant
// l'ajout des fichiers ; D42-104 : le seul quota gratuit du jour, « Go du jour » de « Mes
// capacités »). Un nombre sur sa propre connexion, rien de personnel ; aucune écriture.
// creations_left (D42-82) est retiré avec le nombre de partages par jour (D42-104).
func (s *server) dayLeft(w http.ResponseWriter, r *http.Request) {
	// day_max (campagne d'essais, ENVOI-1, ROBUSTESSE-8, COMPTE-4) : plafond réel du jour de la
	// connexion (4 Gio, ou moins sur un petit serveur : SetStorage) ; un nombre public.
	left, dayMax := s.lim.DayLeftMax(ipOf(r), 0)
	writeJSON(w, http.StatusOK, struct {
		DayLeft int64 `json:"day_left"`
		DayMax  int64 `json:"day_max"`
	}{left, dayMax})
}

// antiRobot vérifie la preuve anti-robot d'une création (partage ou salon) et consomme le
// défi. shown_at ne vient que d'un jeton signé, lié au sel du défi résolu ; absent, invalide,
// expiré ou d'un autre défi → errBadRequest ; solution fausse, trop rapide ou champ piège
// rempli → captcha.ErrInvalid.
func (s *server) antiRobot(alt, shownAt, hp string, ip netip.Addr) error {
	salt, err := altchaSalt(alt)
	if err != nil {
		return err
	}
	_, exp, err := s.sig.CheckExp(shownAt, token.CaptchaShown, saltID(salt))
	if err != nil || exp.IsZero() {
		return errBadRequest
	}
	return s.cap.Verify(alt, ip, hp, exp.Add(-captchaTTL))
}

// createBody : création v2 (spec §29.8). Ni id, ni durée, ni ouvertures, ni sel, ni
// V_preuve ; K_accès et S_gestion passent en en-tête (X-Shh-Access, X-Shh-Manage).
type createBody struct {
	Bucket  int    `json:"bucket"`
	Altcha  string `json:"altcha"`
	HP      string `json:"hp"`
	ShownAt string `json:"shown_at"`
}

// POST /api/shares : format et gel → anti-robot → quotas (réservation) → création →
// difficulté suivante. Une requête invalide ou un serveur gelé ne consomme ni le défi ni
// le quota ; le défi est en revanche consommé si le quota ou la création échoue ensuite.
//
// Le partage est indexé par V_accès et V_gestion, que le serveur calcule lui-même depuis
// K_accès et S_gestion (spec §29.8) : une création ne peut heurter un partage existant que
// si son auteur connaît l'un de ces secrets. Qui ne connaît qu'un id (ou un vérificateur
// lu dans la base) ne peut donc pas savoir si un partage existe. L'id
// interne est tiré ici (share.NewID), jamais choisi par le client.
func (s *server) create(w http.ResponseWriter, r *http.Request) {
	if s.refusMaintenance(w) { // nouvelle création : refusée avant un redémarrage annoncé
		return
	}
	var b createBody
	if err := readJSON(w, r, &b); err != nil {
		fail(w, err)
		return
	}
	ka, err1 := headerSecret(r, "X-Shh-Access")
	sg, err2 := headerSecret(r, "X-Shh-Manage")
	req := share.CreateReq{ID: share.NewID(), Bucket: b.Bucket, AccessV: share.Verifier(ka), ManageV: share.Verifier(sg), Manage: sg}
	if err1 != nil || err2 != nil || share.Validate(req) != nil {
		fail(w, errBadRequest)
		return
	}
	if s.svc.Frozen() {
		fail(w, share.ErrFrozen)
		return
	}
	ip := ipOf(r)
	if err := s.antiRobot(b.Altcha, b.ShownAt, b.HP, ip); err != nil {
		fail(w, err)
		return
	}
	// Partage payant (conception du paiement §7, §11) : jeton anonyme dépensé ici, formule lue
	// dans sa clé ; rien ne relie le partage au jeton ni au pass. Rendu si la création échoue.
	tier, jeton, err := s.jetonDeCreation(r)
	if err != nil {
		fail(w, errBadRequest)
		return
	}
	req.Tier = tier
	if share.Validate(req) != nil {
		s.rendreJeton(jeton)
		fail(w, errBadRequest)
		return
	}
	ok := false
	defer func() {
		if !ok {
			s.rendreJeton(jeton)
		}
	}()
	// Quotas en capacité utile (données du palier, sans le morceau du manifeste ; au moins limits.PartageMin
	// pour un partage gratuit, D42-104), réservés ici et débités à la
	// finalisation ; limits.PendingPer64 envois non finalisés à la fois ; octets abandonnés (spec §29.5).
	//
	// V_accès ou V_gestion déjà pris : seul un détenteur du secret peut le provoquer (deux
	// créations avec le même lien). Réponse identique à une création invalide (400
	// bad_request), création comptée au quota et dans la difficulté anti-robot.
	// Envoi dès l'ajout (spec §41.14) : la réservation (création, puis chaque grow) est
	// débitée d'avance ; les octets reçus au-delà (segments effacés et renvoyés) aussi.
	// Réserve de stockage des nouveaux venus : lu avant que BeginUpload ne compte
	// cette création.
	req.Returning = !s.lim.Newcomer(ip)
	begin := func() (time.Duration, error) { return s.lim.BeginUpload(ip, req.ID, share.ContentBytes(b.Bucket)) }
	if tier != share.Gratuit {
		begin = func() (time.Duration, error) {
			return s.lim.BeginPaidUpload(ip, req.ID, share.ContentBytes(b.Bucket), int(tier))
		}
	}
	switch retry, err := begin(); {
	case errors.Is(err, limits.ErrDuplicate): // id interne de 128 bits déjà en cours : impossible
		fail(w, errors.New("id interne en double"))
		return
	case err != nil:
		writeLimit(w, retry)
		return
	}
	id, segs, err := s.svc.Create(req)
	if errors.Is(err, share.ErrConflict) {
		s.lim.FinishUpload(req.ID, ip) // le quota reste débité
		s.cap.RecordCreate(ip)
		fail(w, errBadRequest)
		return
	}
	if err != nil {
		s.lim.CancelUpload(req.ID)
		fail(w, err)
		return
	}
	ok = true
	s.cap.RecordCreate(ip)
	s.usage.PartageCree()
	if tier != share.Gratuit {
		s.usage.PartagePayant(uint8(tier)) // 1 Plus, 2 Pro : jamais lequel ni par qui
	}
	// Jeton d'envoi : 6 h, 24 h pour un partage payant (fenêtre d'envoi de la formule).
	ttl := time.Duration(tier.UploadWindow()) * time.Second
	// day_left : octets utiles que cette connexion peut encore réserver aujourd'hui, en plus de
	// cette réservation (le composeur prévient avant d'aller au-delà).
	writeJSON(w, http.StatusCreated, struct {
		Token    string `json:"upload_token"`
		Segments int    `json:"segments"`
		DayLeft  int64  `json:"day_left"`
	}{s.sig.Issue(token.Upload, id, 0, s.svc.Now().Add(ttl)), segs, s.lim.DayLeft(ip, int(tier))})
}

// checkToken : jeton Bearer du type attendu ; rend l'id interne qu'il désigne (signé par le
// serveur : aucun id dans le chemin, spec §32) et le n° d'ouverture.
func (s *server) checkToken(r *http.Request, kind byte) (string, int, error) {
	tok, err := bearer(r)
	if err != nil {
		return "", 0, err
	}
	return s.sig.Subject(tok, kind)
}

func (s *server) putSegment(w http.ResponseWriter, r *http.Request) {
	id, _, err := s.checkToken(r, token.Upload) // jeton vérifié avant de lire le corps
	if err != nil {
		fail(w, err)
		return
	}
	n, err := segNum(r.PathValue("n"))
	if err != nil {
		fail(w, err)
		return
	}
	// Plafond = plus grand segment possible ; la taille exacte du palier est vérifiée
	// par PutSegment avant toute écriture.
	if r.ContentLength > maxSegmentLen {
		fail(w, errBadRequest)
		return
	}
	// Envoi fini, abandonné ou inconnu : refusé avant toute place et toute lecture. La
	// connexion est fermée : le corps n'est jamais lu.
	if !s.svc.UploadOpen(id) {
		refuseUnread(w)
		return
	}
	release, ok := s.xferSlot(w, r, s.xfer.perUp, id, s.xfer.ul)
	if !ok {
		return
	}
	defer release()
	// Débit minimal mesuré par tranche : un client trop lent est coupé et rend sa place.
	rc := http.NewResponseController(w)
	p := newPacer(rc.SetReadDeadline, s.xfer)
	if err := p.arm(); err != nil {
		fail(w, err)
		return
	}
	buf := segBufs.Get().(*[]byte)
	defer segBufs.Put(buf)
	k, err := readBody(paceReader{http.MaxBytesReader(w, r.Body, maxSegmentLen), p}, r.ContentLength, *buf)
	// Octets reçus comptés au quota du jour, en données utiles, même si le segment
	// est effacé ensuite (§41.14) ou si le corps est incomplet (coupé, trop lent) : sinon un
	// client pourrait tenir des places sans jamais rien payer.
	retry, qerr := s.lim.Receive(id, share.PayloadBytes(int64(k)))
	if err != nil {
		fail(w, errBadRequest)
		return
	}
	if qerr != nil {
		writeLimit(w, retry)
		return
	}
	body := (*buf)[:k]
	// ?from=c : plage de morceaux d'un segment de brouillon (éléments bout à bout,
	// segment partagé) ; sans : segment entier.
	if f := r.URL.Query(); f.Has("from") {
		c, err := segNum(f.Get("from"))
		if err == nil {
			err = s.svc.PutChunks(id, n, c, body)
		}
		if err != nil {
			fail(w, err)
			return
		}
		s.usage.Recu(int64(len(body)))
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if err := s.svc.PutSegment(id, n, body); err != nil {
		fail(w, err)
		return
	}
	s.usage.Recu(int64(len(body)))
	w.WriteHeader(http.StatusNoContent)
}

// refuseUnread : 404 uniforme sans lire le corps, connexion fermée ensuite (net/http lirait
// sinon jusqu'à 256 Kio du corps restant pour réutiliser la connexion).
func refuseUnread(w http.ResponseWriter) {
	w.Header().Set("Connection", "close")
	writeErr(w, http.StatusNotFound, "not_found")
}

// readBody lit le corps d'un segment dans buf (maxSegmentLen octets, repris de segBufs : pas
// de tampon de 4 Mio alloué par envoi) et rend sa longueur. Longueur annoncée
// (Content-Length, déjà plafonnée par l'appelant) : un corps plus court est une erreur, et
// net/http ne livre jamais plus que l'annonce. Longueur inconnue (envoi par blocs) : borné
// par le lecteur reçu (MaxBytesReader), un octet de plus est une erreur. En cas d'erreur, la
// longueur rendue est celle des octets déjà lus.
func readBody(r io.Reader, announced int64, buf []byte) (int, error) {
	if announced >= 0 {
		return io.ReadFull(r, buf[:announced])
	}
	n, err := io.ReadFull(r, buf)
	switch {
	case errors.Is(err, io.EOF), errors.Is(err, io.ErrUnexpectedEOF):
		return n, nil
	case err != nil:
		return n, err
	}
	var one [1]byte
	if _, err := io.ReadFull(r, one[:]); !errors.Is(err, io.EOF) {
		return n, errBadRequest
	}
	return n, nil
}

// segBufs : tampons des segments reçus (un par envoi en cours, ulTotal au plus). Le contenu
// est du chiffré, écrit tel quel : un tampon repris n'a pas à être effacé ; seuls les octets
// lus pour la requête en cours sont utilisés.
var segBufs = sync.Pool{New: func() any { b := make([]byte, maxSegmentLen); return &b }}

func (s *server) finalize(w http.ResponseWriter, r *http.Request) {
	id, _, err := s.checkToken(r, token.Upload)
	if err != nil {
		fail(w, err)
		return
	}
	var b struct {
		Salt     string `json:"salt"`
		KdfOps   int    `json:"kdf_ops"`
		KdfMem   int    `json:"kdf_mem"`
		ProofV   string `json:"proof_v"`
		Envelope string `json:"envelope"`
		TTLHours int    `json:"ttl_hours"`
		MaxOpens int    `json:"max_opens"`
		// Brouillon (spec §41.14), seule finalisation (spec H-5) : palier final, en-tête et
		// manifeste chiffré.
		Bucket *int    `json:"bucket"`
		Header *string `json:"header"`
		Tail   *string `json:"tail"`
		// Plages de morceaux d'éléments retirés dans des segments partagés, remplies d'aléa.
		Void [][2]int `json:"void"`
	}
	if err := readJSONMax(w, r, &b, maxFinalizeJSON); err != nil {
		fail(w, err)
		return
	}
	req := share.FinalizeReq{TTLHours: b.TTLHours, MaxOpens: b.MaxOpens, KdfOps: b.KdfOps, KdfMem: b.KdfMem}
	var errs [5]error
	req.Salt, errs[0] = secret(b.Salt, 16)
	req.ProofV, errs[1] = secret(b.ProofV, 32)
	req.Envelope, errs[2] = secret(b.Envelope, share.EnvelopeLen)
	if b.Bucket == nil || b.Header == nil || b.Tail == nil {
		fail(w, errBadRequest)
		return
	}
	req.Bucket = *b.Bucket
	req.Void = b.Void
	req.Header, errs[3] = secret(*b.Header, share.Header)
	req.Tail, errs[4] = secret(*b.Tail, share.ChunkCT)
	if errs != [5]error{} || req.Bucket == 0 {
		fail(w, errBadRequest)
		return
	}
	// La taille finale ne dépasse pas la réservation débitée (finalizeDraft).
	left, err := s.svc.Finalize(id, req)
	if err != nil {
		fail(w, err)
		return
	}
	// D42-99 : réservation ramenée aux données de la taille finale (taille réelle sans bourrage) ;
	// les octets reçus restent comptés (limits : max(réservation, reçus)), et un partage gratuit
	// au moins limits.PartageMin (10 Mio, D42-104). Ne fait que rendre.
	s.lim.Reserve(id, share.ContentBytes(req.Bucket))
	// Un envoi commencé la veille compte dans les quotas du jour où il finit.
	s.lim.FinishUpload(id, ipOf(r))
	s.usage.EnvoiTermine()
	writeJSON(w, http.StatusOK, map[string]int64{"expires_in_s": secs(left)})
}

type kdfJSON struct {
	Ops int `json:"ops"`
	Mem int `json:"mem"`
}

// failLecture : fail, sauf pour un partage introuvable que l'administration a détruit (pierre
// tombale, D42-77) : 404 {"error":"moderated"}, de la même longueur que not_found. Seul qui a
// le lien (K_accès) peut le demander ; tout autre lien inconnu garde la réponse uniforme.
func (s *server) failLecture(w http.ResponseWriter, err error, ka []byte) {
	if errors.Is(err, share.ErrNotFound) && s.svc.Modere(ka) {
		writeErr(w, http.StatusNotFound, "moderated")
		return
	}
	fail(w, err)
}

func (s *server) meta(w http.ResponseWriter, r *http.Request) {
	ka, err := headerSecret(r, "X-Shh-Access")
	if err != nil {
		fail(w, err)
		return
	}
	g, err := grantHeader(r)
	if err != nil {
		fail(w, err)
		return
	}
	sg, err := gestionFacultative(r, g)
	if err != nil {
		fail(w, err)
		return
	}
	var m share.Meta
	if sg != nil {
		m, err = s.svc.MetaCreateur(ka, sg)
	} else {
		m, err = s.svc.MetaGrant(ka, g)
	}
	if err != nil {
		s.failLecture(w, err, ka)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		ExpiresIn int64   `json:"expires_in_s"`
		Salt      string  `json:"salt"`
		Kdf       kdfJSON `json:"kdf"`
		Bucket    int     `json:"bucket"`
		Segments  int     `json:"segments"`
		OpensLeft int     `json:"opens_left"`
	}{secs(m.ExpiresIn), b64.EncodeToString(m.Salt), kdfJSON{m.KdfOps, m.KdfMem}, m.Bucket, m.Segments, m.OpensLeft})
}

func (s *server) unlock(w http.ResponseWriter, r *http.Request) {
	ka, err := headerSecret(r, "X-Shh-Access")
	if err != nil {
		fail(w, err)
		return
	}
	var b struct {
		Proof string `json:"proof"`
	}
	if err := readJSON(w, r, &b); err != nil {
		fail(w, err)
		return
	}
	kp, err := secret(b.Proof, 32)
	if err != nil {
		fail(w, err)
		return
	}
	// Octroi d'ouverture (facultatif, spec §41.4) : rouvre la même ouverture sans en consommer.
	g, err := grantHeader(r)
	if err != nil {
		fail(w, err)
		return
	}
	// Ouverture du créateur (X-Shh-Manage, share/createur.go) : rien n'est consommé.
	sg, err := gestionFacultative(r, g)
	if err != nil {
		fail(w, err)
		return
	}
	// Meta d'abord : il trouve le partage par V_accès (un « draining » seulement avec un octroi
	// valable, ou pour le créateur). Une clé d'accès fausse échoue ici sans compter d'essai.
	var m share.Meta
	if sg != nil {
		m, err = s.svc.MetaCreateur(ka, sg)
	} else {
		m, err = s.svc.MetaGrant(ka, g)
	}
	if err != nil {
		s.failLecture(w, err, ka)
		return
	}
	id := m.ID
	// Clé pseudonymisée de la connexion (jamais l'adresse) : share.EssaisParConnexion essais faux par connexion et par
	// partage, puis blocage (share/essais.go, campagne d'essais, n° 22).
	qui := s.lim.Connexion(ipOf(r))
	var o share.Opened
	if sg != nil {
		o, err = s.svc.UnlockCreateurDe(id, ka, sg, kp, qui)
	} else {
		o, err = s.svc.UnlockGrantDe(id, ka, kp, g, qui)
	}
	if err != nil {
		fail(w, err)
		return
	}
	if sg == nil {
		s.usage.Deverrouillage() // l'ouverture du créateur n'en est pas une
	}
	openN, envelope := o.N, o.Envelope
	// Jeton de dlTTL (6 h), non plafonné à expires_at : il borne la grâce d'une ouverture
	// active après l'échéance ; le partage reste revérifié à chaque requête (spec §41.8).
	exp := s.svc.Now().Add(s.dlTTL).Unix()
	writeJSON(w, http.StatusOK, struct {
		Token     string `json:"download_token"`
		Segments  int    `json:"segments"`
		Envelope  string `json:"envelope"`
		Grant     string `json:"grant"`
		OpensLeft int    `json:"opens_left"`
		// last_open : dernière ouverture permise (n = opens_issued, plus aucune) ; seule
		// celle-ci se voit proposer « Détruire » (revue D42-22). Entier 0 ou 1, pas un
		// booléen : true et false n'ont pas la même longueur, que verrait un observateur du
		// trafic chiffré (spec §29.8).
		LastOpen int `json:"last_open"`
	}{s.sig.Issue(token.Download, id, openN, time.Unix(exp, 0)), m.Segments, b64.EncodeToString(envelope), o.Grant, o.OpensLeft, b2i(o.LastOpen)})
}

// gestionFacultative : S_gestion (X-Shh-Manage) s'il est donné, pour l'ouverture du créateur
// (share/createur.go) ; nil sinon. Jamais avec un octroi : les deux chemins ne se mêlent pas.
func gestionFacultative(r *http.Request, g string) ([]byte, error) {
	if len(r.Header.Values("X-Shh-Manage")) == 0 {
		return nil, nil
	}
	if g != "" {
		return nil, errBadRequest
	}
	return headerSecret(r, "X-Shh-Manage")
}

// b2i : 1 pour vrai, 0 pour faux.
func b2i(b bool) int {
	if b {
		return 1
	}
	return 0
}

func (s *server) getSegment(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet { // HEAD
		methodNotAllowed(w, r)
		return
	}
	// openN vient du jeton signé : une ouverture terminée (done) ne lit plus rien.
	id, openN, err := s.checkToken(r, token.Download)
	if err != nil {
		fail(w, err)
		return
	}
	n, err := segNum(r.PathValue("n"))
	if err != nil {
		fail(w, err)
		return
	}
	release, ok := s.xferSlot(w, r, s.xfer.perOpen, id+"|"+strconv.Itoa(openN), s.xfer.dl)
	if !ok {
		return
	}
	defer release()
	sec, err := s.svc.OpenSegmentCtx(r.Context(), id, n, openN)
	if err != nil {
		fail(w, err)
		return
	}
	defer sec.Close()
	// Débit minimal mesuré par tranche (au lieu d'un WriteTimeout de 300 s) : un
	// client trop lent est coupé et rend sa place. Absent des tests en mémoire (ErrNotSupported).
	rc := http.NewResponseController(w)
	p := newPacer(rc.SetWriteDeadline, s.xfer)
	// Révocation (signalement, administrateur, exclusion ; spec §41.8) : la connexion est
	// coupée tout de suite, même si l'écriture attend un client lent (échéance dans le passé,
	// que le débit minimal ne repousse plus). La lecture du segment s'arrête aussi à la tranche
	// suivante (share.ctxReader).
	stop := context.AfterFunc(sec.Context(), func() {
		if errors.Is(context.Cause(sec.Context()), share.ErrRevoked) {
			p.stop(time.Unix(1, 0))
		}
	})
	defer stop()
	if err := p.arm(); err != nil {
		fail(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Length", strconv.FormatInt(sec.Size(), 10))
	w.WriteHeader(http.StatusOK)
	// En flux depuis le fichier. Une copie incomplète (client coupé, échéance,
	// erreur de lecture) coupe la connexion : une réponse tronquée ne passe pas pour complète.
	// Tampon de 256 Kio repris d'une réserve ; paceWriter masque le ReadFrom de la
	// réponse, qui recopierait sinon par tranches de 32 Kio.
	buf := copyBufs.Get().(*[]byte)
	k, err := io.CopyBuffer(paceWriter{w, p}, sec, *buf)
	copyBufs.Put(buf)
	if err != nil || k != sec.Size() {
		panic(http.ErrAbortHandler)
	}
	s.usage.Servi(k)
}

// copyBufs : tampons de copie des segments servis (un par téléchargement en cours).
var copyBufs = sync.Pool{New: func() any { b := make([]byte, 256<<10); return &b }}

func (s *server) done(w http.ResponseWriter, r *http.Request) {
	// openN ne vient que du jeton signé : impossible de marquer l'ouverture d'un autre.
	id, openN, err := s.checkToken(r, token.Download)
	if err != nil {
		fail(w, err)
		return
	}
	if err := s.svc.Done(id, openN); err != nil {
		fail(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// POST /api/shares/destroy : destruction ou signalement par le destinataire (K_accès en
// en-tête, K_preuve dans le corps). L'expéditeur passe par /api/manage/destroy.
// grant (octroi de l'ouverture) : toujours obligatoire.
// reason : absent (destruction, seulement par le dernier destinataire : sinon 409 still_open ;
// les ouvertures actives finissent ; 204) ou exactement "report"
// (signalement : une voix par ouverture, prouvée par `grant`, l'octroi de l'ouverture ; le
// partage est effacé, flux coupés, quand les voix atteignent la moitié des ouvertures
// permises : share.Report ; catégorie 1 ou 2 : dès la première voix, décision du propriétaire
// du 6 décembre, campagne d'essais, n° 1 ; réponse 200 {"detruit": 1|0}). Toute autre valeur → 400,
// jamais de texte libre (spec §36 S14, §41.8). categorie (conception du compte §21.10.2) :
// entier 1 à 10, seulement avec "report" (sinon 400) ; absente : 10 « Autre » ; comptée en
// mémoire (usage), jamais écrite.
func (s *server) destroy(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Proof     string          `json:"proof"`
		Reason    json.RawMessage `json:"reason"`    // valeur brute : null, "" ou "REPORT" refusés
		Categorie json.RawMessage `json:"categorie"` // seulement avec reason "report"
		Grant     *string         `json:"grant"`     // seulement avec reason "report"
	}
	if err := readJSON(w, r, &b); err != nil {
		fail(w, err)
		return
	}
	report := b.Reason != nil
	if b.Grant == nil || report && string(b.Reason) != `"report"` || !report && b.Categorie != nil {
		fail(w, errBadRequest)
		return
	}
	cat, err := categorieDe(b.Categorie)
	if err != nil {
		fail(w, err)
		return
	}
	ka, err := headerSecret(r, "X-Shh-Access")
	if err != nil {
		fail(w, err)
		return
	}
	kp, err := secret(b.Proof, 32)
	if err != nil {
		fail(w, err)
		return
	}
	if !report {
		if err := s.svc.DestroyWithProofDe(ka, kp, *b.Grant, s.lim.Connexion(ipOf(r))); err != nil {
			fail(w, err)
			return
		}
		s.usage.Destruction()
		w.WriteHeader(http.StatusNoContent)
		return
	}
	qui := s.lim.Connexion(ipOf(r))
	gone, nouvelle, err := s.svc.ReportCat(ka, kp, *b.Grant, qui, salon.EstGrave(cat))
	if err != nil {
		fail(w, err)
		return
	}
	// Une même ouverture, ou une même connexion, qui signale de nouveau ne compte pas deux fois.
	if nouvelle {
		s.reports.add(s.svc.Now(), qui)
		s.usage.SignalementPartage(cat) // en mémoire seulement : la base n'apprend aucune catégorie
	}
	if gone {
		s.usage.Destruction() // signalement compris, sans le distinguer (§15.2)
	}
	// Entier 0 ou 1 : même longueur de réponse dans les deux cas (S62, comme last_open).
	d := 0
	if gone {
		d = 1
	}
	writeJSON(w, http.StatusOK, struct {
		Detruit int `json:"detruit"`
	}{d})
}

// POST /api/shares/grow {"bucket": b} : agrandit la réservation d'un brouillon (spec §41.14).
// D42-85 : gratuit pour tout envoi (un envoi payant paie ses segments, POST /api/shares/pay) ;
// plus aucun champ « jetons » (corps strict : 400).
func (s *server) grow(w http.ResponseWriter, r *http.Request) {
	id, _, err := s.checkToken(r, token.Upload)
	if err != nil {
		fail(w, err)
		return
	}
	var b struct {
		Bucket *int `json:"bucket"`
	}
	if err := readJSON(w, r, &b); err != nil || b.Bucket == nil {
		fail(w, errBadRequest)
		return
	}
	// Place débitée d'avance au quota du jour, par Grow lui-même, sous la réservation de
	// l'envoi, et rendue par lui si l'agrandissement échoue : un grow refusé ou « busy » en
	// parallèle ne touche plus au quota.
	var retry time.Duration
	quota := false
	err = s.svc.GrowCharged(id, *b.Bucket, func(bucket int) error {
		d, err := s.lim.Reserve(id, share.ContentBytes(bucket))
		if err != nil {
			retry, quota = d, true
		}
		return err
	})
	switch {
	case quota:
		writeLimit(w, retry)
	case err != nil:
		fail(w, err)
	default:
		w.WriteHeader(http.StatusNoContent)
	}
}

// POST /api/shares/pay {"jetons": [...]} (D42-85, D42-97) : un envoi Plus ou Pro paie 1 à 100
// tranches de 10 Mio de plus (1 jeton anonyme de la formule de l'envoi par tranche), avant d'envoyer les
// segments qu'elles couvrent (sinon 402 {"error":"jetons","manque":n} sur le segment). Tous les
// jetons sont dépensés dans cette requête, ou aucun : jeton invalide, déjà dépensé, d'une autre
// formule ou en double → 400 et ceux déjà dépensés sont rendus. Envoi gratuit, nombre hors
// bornes ou total au-delà de la plus grande taille de la formule : 400, rien n'est dépensé.
// Réponse {"payes": total}. Rien ne relie ces jetons à un pass : le serveur voit leur nombre,
// c'est-à-dire la taille envoyée, qu'il voit déjà par les segments reçus.
func (s *server) pay(w http.ResponseWriter, r *http.Request) {
	id, _, err := s.checkToken(r, token.Upload)
	if err != nil {
		fail(w, err)
		return
	}
	var b struct {
		Jetons []string `json:"jetons"`
	}
	if err := readJSONMax(w, r, &b, maxPayJSON); err != nil || len(b.Jetons) < 1 || len(b.Jetons) > share.JetonsParPaiement {
		fail(w, errBadRequest)
		return
	}
	jetons := make([][]byte, len(b.Jetons))
	for i, x := range b.Jetons {
		if jetons[i], err = b64.DecodeString(x); err != nil {
			fail(w, errBadRequest)
			return
		}
	}
	total, err := s.svc.Payer(id, len(jetons), func(t share.Tier) (func(), error) {
		if s.jetons == nil {
			return nil, errBadRequest
		}
		spent := make([][]byte, 0, len(jetons))
		undo := func() {
			for _, j := range spent {
				s.jetons.Rendre(j)
			}
		}
		for _, j := range jetons {
			o, err := s.jetons.Depenser(j)
			if err != nil {
				undo()
				return nil, errBadRequest
			}
			spent = append(spent, j)
			if share.Tier(o) != t {
				undo()
				return nil, errBadRequest
			}
		}
		return undo, nil
	})
	if err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		Payes int `json:"payes"`
	}{total})
}

// POST /api/shares/erase {"from": a, "to": b} : efface tout de suite, sur le disque, les
// segments [a, b) d'un élément retiré du brouillon (spec §41.14).
func (s *server) erase(w http.ResponseWriter, r *http.Request) {
	id, _, err := s.checkToken(r, token.Upload)
	if err != nil {
		fail(w, err)
		return
	}
	var b struct {
		From *int `json:"from"`
		To   *int `json:"to"`
	}
	if err := readJSON(w, r, &b); err != nil || b.From == nil || b.To == nil {
		fail(w, errBadRequest)
		return
	}
	if err := s.svc.Erase(id, *b.From, *b.To); err != nil {
		fail(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// POST /api/shares/keep : signe de vie de la page qui compose, corps vide (spec §41.14).
func (s *server) keep(w http.ResponseWriter, r *http.Request) {
	id, _, err := s.checkToken(r, token.Upload)
	if err != nil {
		fail(w, err)
		return
	}
	if r.ContentLength > 0 {
		fail(w, errBadRequest)
		return
	}
	if err := s.svc.Keep(id); err != nil {
		fail(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// maxPayJSON : corps de POST /api/shares/pay (100 jetons de 472 caractères, 475 avec guillemets
// et virgule, D42-97).
const maxPayJSON = 50 << 10
