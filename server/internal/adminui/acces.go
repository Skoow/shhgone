package adminui

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"time"
)

// Acces : qui entre dans le panneau (conception docs/conception/specs/2027-01-01-panneau-local-design.md §2). Un lien à usage unique, tiré par SSH
// (shhdrop admin panneau 7), s'échange contre une session de 7, 15 ou 30 jours. Deux fichiers du dossier de données n'en gardent que
// l'empreinte et la fin ; relus à chaque demande, ils valent tout de suite, et les effacer coupe tout.
type Acces struct {
	Dir string
}

// Local : adresse du panneau sur l'ordinateur du propriétaire (cmd/shhlire) ; les liens y mènent.
const Local = "127.0.0.1:9191"

const (
	fichierLien     = "panneau-lien"
	fichierSessions = "panneau-sessions"
	dureeLien       = 10 * time.Minute
	// sessionsMax : ouvertes en même temps ; la plus ancienne est fermée.
	sessionsMax = 5
)

// DureesSession : en jours, au choix.
var DureesSession = [...]int{7, 15, 30}

func secretNeuf() (secret, empreinte string) {
	var o [32]byte
	rand.Read(o[:])
	secret = base64.RawURLEncoding.EncodeToString(o[:])
	return secret, empreinteDe(secret)
}

func empreinteDe(secret string) string {
	h := sha256.Sum256([]byte(secret))
	return hex.EncodeToString(h[:])
}

// seul : une écriture à la fois, entre le serveur et la ligne de commande ; rend le déverrouillage.
func (a *Acces) seul() (func(), error) {
	d, err := os.Open(a.Dir)
	if err != nil {
		return nil, err
	}
	if err := syscall.Flock(int(d.Fd()), syscall.LOCK_EX); err != nil {
		d.Close()
		return nil, err
	}
	return func() { d.Close() }, nil
}

// Lien : nouveau lien, valable 10 minutes, pour une session de jours jours ; le précédent ne vaut plus.
func (a *Acces) Lien(jours int, now time.Time) (string, error) {
	libre, err := a.seul()
	if err != nil {
		return "", err
	}
	defer libre()
	secret, h := secretNeuf()
	return secret, a.ecrire(fichierLien, fmt.Sprintln(h, now.Add(dureeLien).Unix(), jours))
}

// Couper : plus aucune session, plus aucun lien.
func (a *Acces) Couper() error {
	libre, err := a.seul()
	if err != nil {
		return err
	}
	defer libre()
	var errs []error
	for _, nom := range []string{fichierLien, fichierSessions} {
		if err := os.Remove(filepath.Join(a.Dir, nom)); !errors.Is(err, fs.ErrNotExist) {
			errs = append(errs, err)
		}
	}
	return errors.Join(errs...)
}

// entrer échange un lien contre une session, une seule fois.
func (a *Acces) entrer(lien string, now time.Time) (session string, fin int64, ok bool) {
	libre, err := a.seul()
	if err != nil {
		return "", 0, false
	}
	defer libre()
	var h string
	var echeance int64
	var jours int
	chemin := filepath.Join(a.Dir, fichierLien)
	b, err := os.ReadFile(chemin)
	if err != nil {
		return "", 0, false
	}
	if _, err := fmt.Sscan(string(b), &h, &echeance, &jours); err != nil || !egal(h, lien) || now.Unix() >= echeance {
		return "", 0, false
	}
	if os.Remove(chemin) != nil {
		return "", 0, false
	}
	session, h = secretNeuf()
	fin = now.AddDate(0, 0, jours).Unix()
	l := append(a.sessions(now), uneSession{h, fin})
	if len(l) > sessionsMax {
		l = l[len(l)-sessionsMax:]
	}
	return session, fin, a.garder(l) == nil
}

// fermer : cette session seule.
func (a *Acces) fermer(session string, now time.Time) error {
	libre, err := a.seul()
	if err != nil {
		return err
	}
	defer libre()
	var l []uneSession
	for _, s := range a.sessions(now) {
		if !egal(s.h, session) {
			l = append(l, s)
		}
	}
	return a.garder(l)
}

func (a *Acces) vaut(session string, now time.Time) bool {
	ok := false
	for _, s := range a.sessions(now) {
		ok = egal(s.h, session) || ok
	}
	return ok
}

type uneSession struct {
	h   string
	fin int64
}

// sessions : pas échues, de la plus ancienne à la plus récente ; fichier absent ou illisible : aucune.
func (a *Acces) sessions(now time.Time) (l []uneSession) {
	b, _ := os.ReadFile(filepath.Join(a.Dir, fichierSessions))
	for ligne := range strings.Lines(string(b)) {
		var s uneSession
		if _, err := fmt.Sscan(ligne, &s.h, &s.fin); err == nil && now.Unix() < s.fin {
			l = append(l, s)
		}
	}
	return l
}

func (a *Acces) garder(l []uneSession) error {
	var b strings.Builder
	for _, s := range l {
		fmt.Fprintln(&b, s.h, s.fin)
	}
	return a.ecrire(fichierSessions, b.String())
}

// ecrire : d'un coup, lisible du serveur seul.
func (a *Acces) ecrire(nom, texte string) error {
	f, err := os.CreateTemp(a.Dir, nom+"-")
	if err != nil {
		return err
	}
	_, err = f.WriteString(texte)
	if err = errors.Join(err, f.Close()); err == nil {
		err = os.Rename(f.Name(), filepath.Join(a.Dir, nom))
	}
	if err != nil {
		os.Remove(f.Name())
	}
	return err
}

// egal : secret a l'empreinte h ; durée qui ne dépend ni de l'un ni de l'autre.
func egal(h, secret string) bool {
	return subtle.ConstantTimeCompare([]byte(h), []byte(empreinteDe(secret))) == 1
}
