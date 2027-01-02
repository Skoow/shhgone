package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/jpeg"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/skoow/shhdrop/server/internal/lecture"
)

const (
	gardeVu   = 5 * time.Minute
	pixelsMax = 25_000_000
	momentMax = 60 << 20
)

// ouvert : photos et Moment de la dernière lecture, chacun sous un nom au hasard ; oubliés après gardeVu, à la lecture suivante, ou
// quand la session se ferme. Jamais la clé de lecture.
type ouvert struct {
	mu   sync.Mutex
	vus  map[string]media
	tour *time.Timer
	un   sync.Mutex // une image redessinée à la fois
}

// media : ses octets, demandés au moment de les montrer.
type media struct {
	video bool
	lire  func(ctx context.Context, jeton string) ([]byte, error)
}

func (o *ouvert) poser(vus map[string]media) {
	o.mu.Lock()
	defer o.mu.Unlock()
	if o.tour != nil {
		o.tour.Stop()
	}
	o.vus, o.tour = vus, time.AfterFunc(gardeVu, o.fermer)
}

func (o *ouvert) fermer() {
	o.mu.Lock()
	defer o.mu.Unlock()
	o.vus = nil
}

// servir : GET /vu/<nom>. Une photo est redessinée : les octets choisis par l'app qui signale n'arrivent jamais au navigateur.
func (o *ouvert) servir(w http.ResponseWriter, r *http.Request) {
	o.mu.Lock()
	m, ok := o.vus[strings.TrimPrefix(r.RequestURI, "/vu/")]
	o.mu.Unlock()
	if !ok || session(r) == "" {
		http.NotFound(w, r)
		return
	}
	b, err := m.lire(r.Context(), session(r))
	if err == nil && !m.video {
		o.un.Lock()
		b, err = redessiner(b)
		o.un.Unlock()
	}
	if err != nil {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", map[bool]string{true: "video/mp4", false: "image/jpeg"}[m.video])
	http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(b))
}

func redessiner(b []byte) ([]byte, error) {
	// Un JPEG de plus de 64 passes est fait pour occuper l'ordinateur, pas pour être vu.
	c, err := jpeg.DecodeConfig(bytes.NewReader(b))
	if err != nil || c.Width*c.Height > pixelsMax || bytes.Count(b, []byte{0xff, 0xda}) > 64 {
		return nil, lecture.ErrIllisible
	}
	var i image.Image
	if i, err = jpeg.Decode(bytes.NewReader(b)); err != nil {
		return nil, err
	}
	var s bytes.Buffer
	err = jpeg.Encode(&s, i, &jpeg.Options{Quality: 92})
	return s.Bytes(), err
}

type texteLu struct {
	Motif     uint8    `json:"motif"`
	Jour      uint32   `json:"jour"`
	Texte     string   `json:"texte"`
	Illisible bool     `json:"illisible"`
	Ecart     bool     `json:"ecart"`           // écrit pour une autre identité ou un autre motif
	Canal     bool     `json:"canal,omitempty"` // publication d'un canal : l'app ne sait pas de qui
	Photos    []string `json:"photos"`          // adresses ; vide : jamais arrivée
	// D'un dossier « Nous contacter » : Nous : notre réponse ; Nom : déclaré par l'app ; Refuse : journal hors de la liste fermée.
	Nous    bool             `json:"nous,omitempty"`
	Nom     string           `json:"nom,omitempty"`
	Journal *lecture.Journal `json:"journal,omitempty"`
	Refuse  bool             `json:"refuse,omitempty"`
}

type lectureFaite struct {
	Textes  []texteLu `json:"textes"`
	Restent int       `json:"restent"`
	// Vu : adresse du Moment ; vide : aucun, ou illisible.
	Vu    string `json:"vu,omitempty"`
	Video bool   `json:"video,omitempty"`
}

// lire : { n, cle, ancienne? } les textes d'une personne, { b, cle, ancienne? } ceux d'un canal suspendu, { m, cle? } un Moment signalé et sa contestation, { d, cle, ancienne? } un dossier. Tout s'ouvre ici ; les
// clés, tapées dans la page, s'arrêtent à ce programme.
func (p *panneau) lire(w http.ResponseWriter, r *http.Request) {
	var q struct {
		N        int64  `json:"n"`
		M        string `json:"m"`
		B        string `json:"b"`
		D        string `json:"d"`
		Cle      string `json:"cle"`
		Ancienne string `json:"ancienne"`
	}
	if json.NewDecoder(io.LimitReader(r.Body, 1<<10)).Decode(&q) != nil {
		ecrire(w, http.StatusBadRequest, []byte(`{"error":"bad_request"}`))
		return
	}
	var cles []lecture.Cle
	for _, s := range []string{q.Cle, q.Ancienne} {
		if s = strings.TrimSpace(s); s == "" {
			continue
		}
		c, err := lecture.Lire([]byte(s))
		if err != nil {
			ecrire(w, http.StatusBadRequest, []byte(`{"error":"cle"}`))
			return
		}
		cles = append(cles, c)
	}
	var faite lectureFaite
	var vus map[string]media
	var err error
	switch {
	case q.M != "":
		faite, vus, err = p.lireMoment(r, q.M, cles)
	case q.D != "":
		faite, vus, err = p.lireDossier(r, q.D, cles)
	case q.B != "":
		corps, _ := json.Marshal(map[string]string{"b": q.B})
		faite, vus, err = p.lireTextes(r, "/api/channels/texts", corps, cles)
	default:
		faite, vus, err = p.lireTextes(r, "/api/limited/texts", fmt.Appendf(nil, `{"n":%d}`, q.N), cles)
	}
	switch {
	case errors.Is(err, errRefus):
		http.NotFound(w, r)
	case errors.Is(err, errEfface):
		ecrire(w, http.StatusOK, []byte(`{"introuvable":true}`))
	case errors.Is(err, lecture.ErrIllisible):
		ecrire(w, http.StatusOK, []byte(`{"illisible":true}`))
	case err != nil:
		ecrire(w, http.StatusBadGateway, []byte(erreurTunnel))
	default:
		p.ouvert.poser(vus)
		b, _ := json.Marshal(faite)
		ecrire(w, http.StatusOK, b)
	}
}

var errEfface = errors.New("déjà effacé")

func (p *panneau) lireTextes(r *http.Request, chemin string, corps []byte, cles []lecture.Cle) (f lectureFaite, vus map[string]media, err error) {
	var d struct {
		lecture.Dossier
		Introuvable bool `json:"introuvable"`
	}
	err = p.demander(r.Context(), session(r), chemin, corps, func(rep *http.Response) error {
		return json.NewDecoder(io.LimitReader(rep.Body, reponseMax)).Decode(&d)
	})
	switch {
	case err != nil:
		return f, nil, err
	case d.Introuvable:
		return f, nil, errEfface
	case d.Version != lecture.VersionDossier:
		return f, nil, lecture.ErrIllisible
	}
	vus, f.Restent = map[string]media{}, d.Restent
	for _, t := range d.Textes {
		c, err := ouvrir(t, cles)
		canal := err == nil && c.IK == [32]byte{}
		lu := texteLu{Motif: t.Motif, Jour: t.Jour, Texte: propre(c.Texte), Illisible: err != nil, Canal: canal,
			Ecart: err == nil && (c.Motif != t.Motif || !canal && len(d.IK) > 0 && !bytes.Equal(c.IK[:], d.IK))}
		if lu.Jour == 0 {
			lu.Jour = c.Jour
		}
		for i, photo := range c.Photos {
			if t.Recues&(1<<i) == 0 {
				lu.Photos = append(lu.Photos, "")
				continue
			}
			lu.Photos = append(lu.Photos, p.photo(vus, photo, t.Photos, i))
		}
		f.Textes = append(f.Textes, lu)
	}
	return f, vus, nil
}

// photo : adresse de la photo n du numéro donné, arrivée au serveur.
func (p *panneau) photo(vus map[string]media, photo lecture.Photo, numero []byte, n int) string {
	corps := fmt.Appendf(nil, `{"p":"%s","n":%d}`, base64.RawURLEncoding.EncodeToString(numero), n)
	return ajouter(vus, media{lire: func(ctx context.Context, jeton string) ([]byte, error) {
		b, err := p.octets(ctx, jeton, "/api/limited/photo", corps, 2<<20)
		if err != nil {
			return nil, err
		}
		return photo.Ouvrir(b)
	}})
}

func (p *panneau) lireMoment(r *http.Request, m string, cles []lecture.Cle) (f lectureFaite, vus map[string]media, err error) {
	corps, _ := json.Marshal(map[string]string{"m": m})
	b, err := p.octets(r.Context(), session(r), "/api/moments/file", corps, momentMax)
	if err != nil {
		return f, nil, err
	}
	x, err := lecture.LireMoment(b)
	if err != nil || base64.RawURLEncoding.EncodeToString(x.M[:]) != m {
		return f, nil, lecture.ErrIllisible
	}
	vus = map[string]media{}
	if len(x.Contestation) > 0 {
		c, err := ouvrir(lecture.Texte{Scelle: x.Contestation}, cles)
		f.Textes = []texteLu{{Jour: c.Jour, Texte: propre(c.Texte), Illisible: err != nil, Ecart: err == nil && (c.Motif != 0 || c.IK != x.IK)}}
		for _, photo := range c.Photos {
			adresse := ""
			if x.Recue {
				adresse = p.photo(vus, photo, x.Capture, 0)
			}
			f.Textes[0].Photos = append(f.Textes[0].Photos, adresse)
		}
	}
	f.Video = x.Video
	if clair, err := x.Ouvrir(); err == nil {
		f.Vu = ajouter(vus, media{video: x.Video, lire: func(context.Context, string) ([]byte, error) { return clair, nil }})
	}
	return f, vus, nil
}

func ajouter(vus map[string]media, m media) string {
	nom := rand.Text()
	vus[nom] = m
	return "/vu/" + nom
}

// octets : réponse binaire, max octets au plus. Une réponse JSON dit qu'il n'y a plus rien.
func (p *panneau) octets(ctx context.Context, jeton, chemin string, corps []byte, max int64) (b []byte, err error) {
	err = p.demander(ctx, jeton, chemin, corps, func(rep *http.Response) error {
		if rep.Header.Get("Content-Type") != "application/octet-stream" {
			return errEfface
		}
		if b, err = io.ReadAll(io.LimitReader(rep.Body, max+1)); err == nil && int64(len(b)) > max {
			return lecture.ErrIllisible
		}
		return err
	})
	return b, err
}

func ouvrir(t lecture.Texte, cles []lecture.Cle) (c lecture.Clair, err error) {
	err = lecture.ErrIllisible
	for _, cle := range cles {
		if c, err = cle.Ouvrir(t); err == nil {
			break
		}
	}
	return c, err
}

// propre : sans caractère de commande ni sens d'écriture forcé, qui montrerait le texte autrement qu'il n'est écrit.
func propre(s string) string {
	return strings.Map(func(r rune) rune {
		if r == '\n' || unicode.IsPrint(r) {
			return r
		}
		return -1
	}, s)
}
