// Programme shhlire : le panneau d'administration, sur l'ordinateur du propriétaire (conceptions
// docs/conception/specs/2027-01-01-panneau-local-design.md et 2026-12-31-blocages-design.md §9).
//
//	shhlire        ouvre le panneau dans le navigateur, par SSH
//	shhlire cle    crée la clé de lecture des signalements
//
// Rien n'est écrit sur cet ordinateur, sauf la clé publique.
package main

import (
	"bufio"
	"bytes"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"

	"github.com/skoow/shhdrop/server/internal/lecture"
)

const fichierPublic = "shhgone-cle-publique.txt"

// poste : l'écran et le clavier ; lireCache lit une ligne sans l'afficher.
type poste struct {
	out       io.Writer
	lireCache func(question string) ([]byte, error)
}

func main() {
	// Cette adresse seulement : les liens y mènent. Un autre port ne sert qu'aux essais.
	port := flag.Int("port", portPanneau, "")
	flag.Parse()
	var err error
	switch {
	case flag.NArg() == 0:
		err = ouvrirPanneau(os.Stdout, *port)
	case flag.NArg() == 1 && flag.Arg(0) == "cle":
		err = poste{os.Stdout, masque}.creer(fichierPublic)
	default:
		err = errors.New("usage : shhlire, ou shhlire cle")
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "Erreur :", err)
	} else if flag.NArg() == 0 {
		return // déjà ouvert ailleurs
	}
	// Ouvert d'un double-clic : la fenêtre se fermerait avant la lecture.
	fmt.Fprint(os.Stderr, "\nEntrée pour fermer.")
	bufio.NewReader(os.Stdin).ReadString('\n')
	if err != nil {
		os.Exit(1)
	}
}

// creer : clé neuve, montrée une fois, redemandée, puis effacée de l'écran ; seule la clé publique va dans le fichier public.
func (p poste) creer(public string) error {
	f, err := os.OpenFile(public, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if errors.Is(err, os.ErrExist) {
		return fmt.Errorf("%s existe déjà : une clé a été créée ici", public)
	}
	if err != nil {
		return err
	}
	cle, err := p.confier()
	if err == nil {
		_, err = fmt.Fprintln(f, base64.RawURLEncoding.EncodeToString(cle.Publique()))
	}
	if err = errors.Join(err, f.Close()); err != nil {
		os.Remove(public)
		return err
	}
	fmt.Fprintf(p.out, "Clé créée. À transmettre pour l'app : %s. Il n'est pas secret.\n", public)
	return nil
}

func (p poste) confier() (lecture.Cle, error) {
	var graine [32]byte
	rand.Read(graine[:])
	defer clear(graine[:])
	fmt.Fprintf(p.out, "Clé de lecture, à ranger maintenant dans le gestionnaire de mots de passe, avec une copie hors ligne :\n\n  %s\n\n"+
		"Perdue, les textes ne se lisent plus. À ne donner à personne.\n", lecture.Ecrire(graine))
	defer fmt.Fprint(p.out, "\x1b[H\x1b[2J\x1b[3J")
	for range 3 {
		s, err := p.lireCache("La recopier depuis le gestionnaire pour vérifier : ")
		if err != nil {
			return lecture.Cle{}, err
		}
		bonne := bytes.Equal(bytes.TrimSpace(s), []byte(lecture.Ecrire(graine)))
		clear(s)
		if bonne {
			return lecture.NouvelleCle(graine)
		}
		fmt.Fprintln(p.out, "Ce n'est pas elle.")
	}
	return lecture.Cle{}, errors.New("clé non confirmée, rien n'est gardé : à recommencer")
}
