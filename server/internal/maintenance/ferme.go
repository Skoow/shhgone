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
	// relectureFerme : le fichier est relu au plus une fois par seconde, quel que soit le trafic.
	relectureFerme = time.Second
	tailleFermeMax = 1024
)

// ErrFermeture : message ou heure de retour refusés.
var ErrFermeture = errors.New("maintenance : message ou heure de retour refusés")

// Fermeture : ce qui est dit à tous pendant la fermeture. Texte vide : message par défaut de l'app et
// du site ; Retour : secondes Unix, 0 sans heure annoncée (rien ne rouvre tout seul).
type Fermeture struct {
	Texte  string `json:"texte"`
	Retour int64  `json:"retour"`
}

func (f Fermeture) texteOK() bool {
	if !utf8.ValidString(f.Texte) || utf8.RuneCountInString(f.Texte) > TexteMax {
		return false
	}
	for _, c := range f.Texte {
		if !unicode.IsPrint(c) && c != '\u00a0' && c != '\u202f' {
			return false
		}
	}
	return true
}

// Fermer écrit le fichier de fermeture ; une nouvelle fermeture remplace l'ancienne.
func Fermer(fichier string, f Fermeture, now time.Time) error {
	if !f.texteOK() || f.Retour != 0 && (f.Retour <= now.Unix() || f.Retour > now.Add(retourMax).Unix()) {
		return ErrFermeture
	}
	b, err := json.Marshal(f)
	if err != nil {
		return err
	}
	return os.WriteFile(fichier, b, 0o600)
}

// Porte : état du fichier de fermeture, lu par toutes les requêtes. Nil : toujours ouverte.
type Porte struct {
	fichier string
	now     func() time.Time

	mu  sync.Mutex
	lu  time.Time
	vue *Fermeture
}

// NouvellePorte : now nil : time.Now.
func NouvellePorte(fichier string, now func() time.Time) *Porte {
	if now == nil {
		now = time.Now
	}
	return &Porte{fichier: fichier, now: now}
}

// Etat : nil si tout est ouvert. Échec fermé : un fichier présent mais illisible ferme, sans message.
func (p *Porte) Etat() *Fermeture {
	if p == nil {
		return nil
	}
	now := p.now()
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.lu.IsZero() || now.Sub(p.lu) >= relectureFerme || now.Before(p.lu) {
		p.lu, p.vue = now, lireFermeture(p.fichier)
	}
	return p.vue
}

func lireFermeture(fichier string) *Fermeture {
	b, err := lireBorne(fichier, tailleFermeMax)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	var f Fermeture
	if err != nil || json.Unmarshal(b, &f) != nil || !f.texteOK() || f.Retour < 0 {
		return &Fermeture{}
	}
	return &f
}
