package maintenance

import (
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"
)

// Ferme : fichier du dossier de données qui ferme tout, app et site (D42-267), posé et retiré par la
// page d'administration ou « shhdrop admin fermer|ouvrir ». Il survit à un redémarrage.
const Ferme = "ferme"

const (
	// TexteMax : caractères du message au plus.
	TexteMax = 120
	// retourMax : heure de retour annoncée au plus tard.
	retourMax = 24 * time.Hour
	// relectureCourte : un fichier est relu au plus une fois par seconde, quel que soit le trafic.
	relectureCourte = time.Second
	tailleFermeMax  = 1024
)

// ErrFermeture : message ou heure de retour refusés.
var ErrFermeture = errors.New("maintenance : message ou heure de retour refusés")

// Fermeture : ce qui est dit à tous pendant la fermeture. Texte vide : message par défaut de l'app et
// du site ; Retour : secondes Unix, 0 sans heure annoncée (rien ne rouvre tout seul).
type Fermeture struct {
	Texte  string `json:"texte"`
	Retour int64  `json:"retour"`
}

func texteOK(s string) bool {
	if !utf8.ValidString(s) || utf8.RuneCountInString(s) > TexteMax {
		return false
	}
	for _, c := range s {
		if !unicode.IsPrint(c) && c != '\u00a0' && c != '\u202f' {
			return false
		}
	}
	return true
}

// Fermer écrit le fichier de fermeture ; une nouvelle fermeture remplace l'ancienne.
func Fermer(fichier string, f Fermeture, now time.Time) error {
	if !texteOK(f.Texte) || f.Retour != 0 && (f.Retour <= now.Unix() || f.Retour > now.Add(retourMax).Unix()) {
		return ErrFermeture
	}
	b, err := json.Marshal(f)
	if err != nil {
		return err
	}
	return os.WriteFile(fichier, b, 0o600)
}

// Lecture : valeur d'un fichier du dossier de données, lue par toutes les requêtes. Nil : valeur nulle.
type Lecture[T any] struct {
	lire func() T
	now  func() time.Time

	mu  sync.Mutex
	lu  time.Time
	vue T
}

func nouvelleLecture[T any](now func() time.Time, lire func() T) *Lecture[T] {
	if now == nil {
		now = time.Now
	}
	return &Lecture[T]{lire: lire, now: now}
}

func (l *Lecture[T]) Etat() (vue T) {
	if l == nil {
		return vue
	}
	now := l.now()
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.lu.IsZero() || now.Sub(l.lu) >= relectureCourte || now.Before(l.lu) {
		l.lu, l.vue = now, l.lire()
	}
	return l.vue
}

// Porte : état du fichier de fermeture ; nil si tout est ouvert. Échec fermé : un fichier présent mais illisible
// ferme, sans message.
type Porte = Lecture[*Fermeture]

// NouvellePorte : now nil : time.Now.
func NouvellePorte(fichier string, now func() time.Time) *Porte {
	return nouvelleLecture(now, func() *Fermeture { return lireFermeture(fichier) })
}

func lireFermeture(fichier string) *Fermeture {
	b, err := lireBorne(fichier, tailleFermeMax)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	var f Fermeture
	if err != nil || json.Unmarshal(b, &f) != nil || !texteOK(f.Texte) || f.Retour < 0 {
		return &Fermeture{}
	}
	return &f
}
