package adminui

import (
	"bufio"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"io/fs"
	"net/http"
	"os"
	"time"
)

// Sauvegarde envoyée depuis la page pour une restauration (D42-210) : gardée chiffrée, telle quelle, dans un seul fichier
// (Config.RecueFile). Le serveur n'a pas la clé et n'installe rien : le propriétaire lance « restaurer.sh recue » par SSH avec
// l'empreinte calculée par son navigateur sur son propre fichier, et y tape sa clé. Un jeton volé peut donc remplacer la
// copie, jamais la faire installer.

// RecueMax : taille maximale d'une sauvegarde envoyée par la page ; une plus grande se copie par SSH (deploy/README.md §12.5).
const RecueMax = 1 << 30

const (
	recueGarde   = 24 * time.Hour   // au-delà, effacée (EffacerRecue)
	recueInactif = 30 * time.Second // rien reçu depuis : envoi coupé
	recueMarge   = 1 << 30          // place laissée libre au service
	debutAge     = "age-encryption.org/v1\n"
)

// EntRecue : sauvegarde reçue. Possible : l'envoi est branché ; Octets et Date à 0 : aucune.
type EntRecue struct {
	Possible bool  `json:"possible"`
	Octets   int64 `json:"octets"`
	Date     int64 `json:"date"`
}

func (a *admin) recue() (e EntRecue) {
	if a.c.RecueFile == "" {
		return e
	}
	e.Possible = true
	if i, err := os.Lstat(a.c.RecueFile); err == nil && i.Mode().IsRegular() {
		e.Octets, e.Date = i.Size(), i.ModTime().Unix()
	}
	return e
}

// recevoir : POST /api/restauration, corps = le fichier. 200 { empreinte } : reçue, à la place de la précédente.
func (a *admin) recevoir(w http.ResponseWriter, r *http.Request) {
	n := r.ContentLength
	switch {
	case a.c.RecueFile == "":
		refuse(w)
		return
	case n <= int64(len(debutAge)):
		requeteFausse(w)
		return
	case n > RecueMax:
		write(w, http.StatusRequestEntityTooLarge, []byte(`{"error":"trop_grande"}`))
		return
	}
	if !a.reception.TryLock() {
		write(w, http.StatusConflict, []byte(`{"error":"en_cours"}`))
		return
	}
	defer a.reception.Unlock()
	// La copie, puis la base déchiffrée par restaurer.sh.
	if st, err := a.c.State(); err != nil || st.Stockage.DisqueLibre < uint64(2*n)+recueMarge {
		write(w, http.StatusInsufficientStorage, []byte(`{"error":"place"}`))
		return
	}
	rc := http.NewResponseController(w)
	rc.SetWriteDeadline(time.Now().Add(time.Hour))
	corps := bufio.NewReaderSize(io.LimitReader(lecteurSuivi{r.Body, rc}, n+1), 64<<10)
	if debut, err := corps.Peek(len(debutAge)); err != nil || string(debut) != debutAge {
		requeteFausse(w)
		return
	}
	empreinte, err := ecrireRecue(a.c.RecueFile, corps, n)
	switch {
	case errors.Is(err, errTaille):
		requeteFausse(w)
	case err != nil:
		write(w, http.StatusInternalServerError, []byte(`{"error":"internal"}`))
	default:
		writeJSON(w, map[string]string{"empreinte": empreinte})
	}
}

// lecteurSuivi repousse l'échéance de lecture à chaque morceau : un gros envoi passe, un envoi arrêté est coupé.
type lecteurSuivi struct {
	r  io.Reader
	rc *http.ResponseController
}

func (l lecteurSuivi) Read(p []byte) (int, error) {
	l.rc.SetReadDeadline(time.Now().Add(recueInactif))
	return l.r.Read(p)
}

var errTaille = errors.New("adminui : envoi coupé ou plus long qu'annoncé")

// ecrireRecue écrit à côté, puis remplace d'un coup : une copie incomplète ne prend jamais la place.
func ecrireRecue(chemin string, corps io.Reader, n int64) (empreinte string, err error) {
	tmp := chemin + ".envoi"
	if err := os.Remove(tmp); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return "", err
	}
	f, err := os.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return "", err
	}
	defer func() {
		if err != nil {
			f.Close()
			os.Remove(tmp)
		}
	}()
	h := sha256.New()
	ecrits, err := io.Copy(io.MultiWriter(f, h), corps)
	var disque *fs.PathError
	if err != nil && errors.As(err, &disque) {
		return "", err
	}
	if err != nil || ecrits != n {
		return "", errTaille
	}
	if err = errors.Join(f.Sync(), f.Close()); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), os.Rename(tmp, chemin)
}

// EffacerRecue efface la sauvegarde reçue depuis plus d'un jour, ou le reste d'un envoi coupé par un arrêt du serveur.
func EffacerRecue(chemin string, now time.Time) error {
	var errs []error
	for _, p := range []string{chemin, chemin + ".envoi"} {
		if i, err := os.Lstat(p); err == nil && now.Sub(i.ModTime()) > recueGarde {
			errs = append(errs, os.Remove(p))
		}
	}
	return errors.Join(errs...)
}
