package main

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"github.com/skoow/shhdrop/server/internal/lecture"
)

// vers : clés publiques de la dernière lecture d'un dossier, pour y répondre : la personne, et nous. Jamais la clé de
// lecture.
type vers struct {
	d         string
	elle, moi []byte
}

// lireDossier : « Nous contacter », du plus ancien au plus récent.
func (p *panneau) lireDossier(r *http.Request, d string, cles []lecture.Cle) (f lectureFaite, vus map[string]media, err error) {
	numero, ok := lecture.LireNumero(d)
	if !ok {
		return f, nil, lecture.ErrIllisible
	}
	var c struct {
		lecture.Correspondance
		Introuvable bool `json:"introuvable"`
	}
	corps, _ := json.Marshal(map[string]string{"d": d})
	err = p.demander(r.Context(), session(r), "/api/support/texts", corps, func(rep *http.Response) error {
		return json.NewDecoder(io.LimitReader(rep.Body, reponseMax)).Decode(&c)
	})
	switch {
	case err != nil:
		return f, nil, err
	case c.Introuvable:
		return f, nil, errEfface
	case c.Version != lecture.VersionDossier:
		return f, nil, lecture.ErrIllisible
	}
	vus = map[string]media{}
	p.vers.Store(nil)
	for _, m := range c.Messages {
		lu := texteLu{Jour: m.Jour, Nous: m.Nous, Illisible: true}
		for _, cle := range cles {
			if m.Nous {
				if t, err := cle.OuvrirReponse(numero, m.Scelle); err == nil {
					lu.Texte, lu.Illisible = propre(t), false
				}
				continue
			}
			x, err := cle.OuvrirDemande(m.Scelle)
			if err != nil {
				continue
			}
			lu.Motif, lu.Nom, lu.Texte, lu.Journal, lu.Refuse, lu.Illisible = x.Motif, propre(x.Nom), propre(x.Texte), x.Journal, x.JournalRefuse, false
			if x.Capture != nil {
				adresse := ""
				if m.Recue {
					adresse = p.photo(vus, *x.Capture, m.Capture, 0)
				}
				lu.Photos = []string{adresse}
			}
			p.vers.Store(&vers{d, x.Cle, cle.Publique()})
		}
		f.Textes = append(f.Textes, lu)
	}
	return f, vus, nil
}

// repondre : { d, texte, fermer } au dossier qui vient d'être lu. Scellé ici : le serveur ne reçoit que du chiffré.
func (p *panneau) repondre(w http.ResponseWriter, r *http.Request) {
	var q struct {
		D      string `json:"d"`
		Texte  string `json:"texte"`
		Fermer bool   `json:"fermer"`
	}
	v := p.vers.Load()
	if json.NewDecoder(io.LimitReader(r.Body, 64<<10)).Decode(&q) != nil || v == nil || v.d != q.D {
		ecrire(w, http.StatusBadRequest, []byte(`{"error":"bad_request"}`))
		return
	}
	numero, _ := lecture.LireNumero(q.D)
	elle, err1 := lecture.ScellerReponse(v.elle, numero, q.Texte)
	moi, err2 := lecture.ScellerReponse(v.moi, numero, q.Texte)
	if errors.Join(err1, err2) != nil {
		ecrire(w, http.StatusBadRequest, []byte(`{"error":"texte"}`))
		return
	}
	var rep struct {
		OK          bool `json:"ok"`
		Introuvable bool `json:"introuvable"`
	}
	err := p.demander(r.Context(), session(r), "/api/support/reply", lecture.EcrireEnvoi(numero, elle, moi, q.Fermer), func(h *http.Response) error {
		return json.NewDecoder(io.LimitReader(h.Body, 1<<10)).Decode(&rep)
	})
	switch {
	case errors.Is(err, errRefus):
		http.NotFound(w, r)
	case err != nil:
		ecrire(w, http.StatusBadGateway, []byte(erreurTunnel))
	default:
		p.vers.Store(nil)
		b, _ := json.Marshal(rep)
		ecrire(w, http.StatusOK, b)
	}
}
