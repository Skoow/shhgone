package api

import (
	"errors"
	"io"
	"net/http"
	"time"

	"github.com/skoow/shhdrop/server/internal/share"
	"github.com/skoow/shhdrop/server/internal/token"
)

// Gestion par l'expéditeur (spec §32, §33) : le lien de gestion ne porte que S_gestion ; le
// partage est trouvé par V_gestion = SHA-256(S_gestion) (index unique). Toute erreur
// (secret mal formé, faux, partage mort) → 404 uniforme ou 400 de format, jamais un détail.

// manageSecret lit S_gestion (X-Shh-Manage, une seule fois, 43 caractères base64url) et
// exige un corps vide : rien d'autre ne transite par ces routes.
func manageSecret(w http.ResponseWriter, r *http.Request) ([]byte, error) {
	if _, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 0)); err != nil {
		return nil, errBadRequest
	}
	return headerSecret(r, "X-Shh-Manage")
}

// GET /api/manage/status : ouvertures utilisées, maximum, secondes restantes, état.
func (s *server) manageStatus(w http.ResponseWriter, r *http.Request) {
	sg, err := manageSecret(w, r)
	if err != nil {
		fail(w, err)
		return
	}
	st, err := s.svc.Status(sg)
	if errors.Is(err, share.ErrNotFound) {
		// Supprimé avant l'échéance (campagne d'essais, n° 22 et PG-6) : la cause est dite à
		// l'expéditeur seul (S_gestion) : {"error":"not_found","cause":"wrong_password"|
		// "recipient"|"report"|"owner"} ; sans cause gardée, not_found seul.
		if c := share.CauseAPI(s.svc.CauseFin(sg)); c != "" {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "not_found", "cause": c})
			return
		}
	}
	if err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, struct {
		OpensUsed int    `json:"opens_used"`
		MaxOpens  int    `json:"max_opens"`
		ExpiresIn int64  `json:"expires_in_s"`
		State     string `json:"state"`
	}{st.OpensUsed, st.MaxOpens, secs(st.ExpiresIn), st.State})
}

// POST /api/manage/resume : l'expéditeur (S_gestion en en-tête, corps vide) reprend son envoi
// en cours après un redémarrage du serveur (D42-31) : jeton d'envoi neuf, valable jusqu'à
// l'échéance de l'envoi, et palier réservé. Tout ce qui a été acquitté avant est gardé ; le
// client renvoie seulement ce qui ne l'a pas été. Envoi inconnu, fini ou échu : 404, le client
// recommence. L'envoi rejoint les limites du jour sous l'adresse qui le reprend (les limites ne
// sont pas reprises), sans refus : rien n'est créé, rien de plus n'est réservé.
func (s *server) manageResume(w http.ResponseWriter, r *http.Request) {
	sg, err := manageSecret(w, r)
	if err != nil {
		fail(w, err)
		return
	}
	rp, err := s.svc.Resume(sg)
	if err != nil {
		fail(w, err)
		return
	}
	s.lim.ResumeUpload(ipOf(r), rp.ID, share.ContentBytes(rp.Bucket), int(rp.Tier))
	writeJSON(w, http.StatusOK, struct {
		Token    string `json:"upload_token"`
		Bucket   int    `json:"bucket"`
		Segments int    `json:"segments"`
		Payes    int    `json:"payes"` // D42-85 : jetons payés de l'envoi (0 : gratuit)
	}{s.sig.Issue(token.Upload, rp.ID, 0, rp.Deadline), rp.Bucket, share.SegmentCount(rp.Bucket), rp.Payes})
}

// POST /api/manage/destroy : destruction par l'expéditeur (aussi l'abandon d'un envoi,
// en keepalive).
func (s *server) manageDestroy(w http.ResponseWriter, r *http.Request) {
	sg, err := manageSecret(w, r)
	if err != nil {
		fail(w, err)
		return
	}
	if err := s.svc.DestroyManaged(sg); err != nil {
		fail(w, err)
		return
	}
	s.usage.Destruction()
	w.WriteHeader(http.StatusNoContent)
}

// surveillerMax : partages suivis par une même surveillance (« Mes partages »).
const surveillerMax = 40

// suiviEtat : état d'un partage tel que le client le connaît, et tel que le serveur le rend.
// Introuvable (supprimé, échu, épuisé puis effacé) : State « absent », le reste à zéro.
type suiviEtat struct {
	OpensUsed int    `json:"opens_used"`
	MaxOpens  int    `json:"max_opens"`
	ExpiresIn int64  `json:"expires_in_s"`
	State     string `json:"state"`
	// Cause : pour un partage « absent » supprimé avant l'échéance (campagne d'essais, n° 22
	// et PG-6) : wrong_password, recipient, report, owner ; absente sinon.
	Cause string `json:"cause,omitempty"`
}

// relectureMin : écart minimal entre deux relectures d'une même surveillance.
const relectureMin = time.Second

// POST /api/manage/watch (décision du propriétaire, 28 novembre : « Mes partages » en
// direct) : corps {"suivis":[{"gestion":<S_gestion>, "opens_used":n, "state":"…"}]} (40 au plus).
// Répond tout de suite si l'état d'un des partages diffère de celui donné, ou si aucun n'existe
// (tous « absent ») ; sinon attend un changement (ouverture consommée, disparition) jusqu'à
// 25 s, puis répond l'état présent de tous, dans l'ordre (le client compare et relance). Les
// secrets restent dans le corps (jamais dans l'adresse). Seule l'attente prend une place, dans
// une réserve à part de celle des destinataires (manageSlots : 2 par connexion ; revue finale).
// Chaque lecture est UNE requête pour toute la liste (share.Service.Statuts).
//
// Liste sans aucun partage existant : réponse immédiate (tous « absent »), sans place ni
// attente, plutôt qu'un 400 : un partage peut disparaître avant son échéance gardée par le
// site (supprimé par son dernier destinataire, par l'administrateur, épuisé puis effacé) ; le
// site marque alors ses entrées et cesse de surveiller, alors qu'un 400 le ferait relancer la
// même liste toutes les 5 s en affichant une erreur. Une liste inventée n'obtient rien de plus
// qu'une lecture, comptée dans la limite des requêtes par minute.
func (s *server) manageSurveiller(w http.ResponseWriter, r *http.Request) {
	var b struct {
		Suivis []struct {
			Gestion   string `json:"gestion"`
			OpensUsed int    `json:"opens_used"`
			State     string `json:"state"`
		} `json:"suivis"`
	}
	if err := readJSONMax(w, r, &b, 8<<10); err != nil {
		fail(w, err)
		return
	}
	if len(b.Suivis) == 0 || len(b.Suivis) > surveillerMax {
		fail(w, errBadRequest)
		return
	}
	sgs := make([][]byte, len(b.Suivis))
	for i, x := range b.Suivis {
		sg, err := secret(x.Gestion, 32)
		if err != nil {
			fail(w, err)
			return
		}
		sgs[i] = sg
	}
	// lire : états de toute la liste ; existe : au moins un partage trouvé.
	lire := func() (out []suiviEtat, existe bool, err error) {
		sts, err := s.svc.Statuts(sgs)
		if err != nil {
			return nil, false, err
		}
		out = make([]suiviEtat, len(sgs))
		for i, st := range sts {
			if st == nil {
				// Absent, avec la cause de sa fin si le serveur la garde (campagne d'essais, n° 22
				// et PG-6), lue seulement pour un partage introuvable.
				out[i] = suiviEtat{State: "absent", Cause: share.CauseAPI(s.svc.CauseFin(sgs[i]))}
				continue
			}
			out[i] = suiviEtat{OpensUsed: st.OpensUsed, MaxOpens: st.MaxOpens, ExpiresIn: secs(st.ExpiresIn), State: st.State}
			existe = true
		}
		return out, existe, nil
	}
	differe := func(etats []suiviEtat) bool {
		for i, e := range etats {
			if e.OpensUsed != b.Suivis[i].OpensUsed || e.State != b.Suivis[i].State {
				return true
			}
		}
		return false
	}
	repondre := func(etats []suiviEtat) {
		writeJSON(w, http.StatusOK, struct {
			Etats []suiviEtat `json:"etats"`
		}{etats})
	}
	// Canal pris AVANT chaque lecture : un changement entre les deux réveille quand même.
	chg := s.svc.Changement()
	etats, existe, err := lire()
	if err != nil {
		fail(w, err)
		return
	}
	if !existe || differe(etats) {
		repondre(etats)
		return
	}
	release, ok := s.slot(w, r, s.manageSlots)
	if !ok {
		return
	}
	defer release()
	fin, stop := s.wait(watchHold)
	defer stop()
	derniere := time.Now()
	for {
		select {
		case <-chg:
		case <-fin:
			if etats, _, err = lire(); err != nil { // expires_in_s a vieilli pendant l'attente
				fail(w, err)
				return
			}
			repondre(etats)
			return
		case <-r.Context().Done():
			return
		}
		// Une relecture par seconde au plus par surveillance (audit du 29 novembre) : le signal
		// de changement est commun à tous les partages ; sans cela, chaque ouverture n'importe où
		// relirait aussitôt les partages de chacune des surveillances.
		if d := time.Until(derniere.Add(relectureMin)); d > 0 {
			t := time.NewTimer(d)
			select {
			case <-t.C:
			case <-r.Context().Done():
				t.Stop()
				return
			}
		}
		derniere = time.Now()
		chg = s.svc.Changement()
		if etats, _, err = lire(); err != nil {
			fail(w, err)
			return
		}
		if differe(etats) {
			repondre(etats)
			return
		}
	}
}
