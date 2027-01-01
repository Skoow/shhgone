// Programme shhlire : lit les signalements et les contestations sur l'ordinateur du propriétaire, seul à en avoir la clé (conception
// docs/conception/specs/2026-12-31-blocages-design.md §9).
//
//	shhlire cle               crée la clé de lecture
//	shhlire fichier.json …    affiche les textes téléchargés du panneau
//
// Aucune connexion ; rien n'est écrit, sauf la clé publique.
package main

import (
	"bufio"
	"bytes"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"
	"time"
	"unicode"

	"github.com/skoow/shhdrop/server/internal/lecture"
)

const fichierPublic = "shhgone-cle-publique.txt"

var motifs = [...]string{"Contestation", "Harcèlement ou menaces", "Arnaque", "Se fait passer pour quelqu'un", "Contenu sexuel non voulu",
	"Danger pour un enfant", "Autre"}

// poste : l'écran et le clavier ; lireCache lit une ligne sans l'afficher.
type poste struct {
	out       io.Writer
	lireCache func(question string) ([]byte, error)
}

func main() {
	p := poste{os.Stdout, masque}
	var err error
	switch {
	case len(os.Args) < 2:
		err = errors.New("usage : shhlire cle, ou shhlire fichier.json")
	case os.Args[1] == "cle":
		err = p.creer(fichierPublic)
	default:
		err = p.montrer(os.Args[1:])
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "Erreur :", err)
	}
	// Fichier glissé sur le programme : la fenêtre se fermerait avant la lecture.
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
		"Perdue, les textes ne se lisent plus. Ne la donne à personne.\n", lecture.Ecrire(graine))
	defer fmt.Fprint(p.out, "\x1b[H\x1b[2J\x1b[3J")
	for range 3 {
		s, err := p.lireCache("Recopie-la depuis le gestionnaire pour vérifier : ")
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

// montrer : les textes de chaque fichier. Une ancienne clé est demandée si la première n'ouvre pas tout.
func (p poste) montrer(fichiers []string) error {
	var ds []lecture.Dossier
	for _, f := range fichiers {
		b, err := os.ReadFile(f)
		if err != nil {
			return err
		}
		var d lecture.Dossier
		if err := json.Unmarshal(b, &d); err != nil || d.Version != lecture.VersionDossier {
			return fmt.Errorf("%s n'est pas un fichier de signalements de cette version", f)
		}
		ds = append(ds, d)
	}
	cle, err := p.demander("Clé de lecture (rien ne s'affiche) : ", false)
	if err != nil {
		return err
	}
	cles := []lecture.Cle{*cle}
	if fermes(ds, cles) {
		if cle, err = p.demander("Certains textes ne s'ouvrent pas. Ancienne clé (Entrée : aucune) : ", true); err != nil {
			return err
		}
		if cle != nil {
			cles = append(cles, *cle)
		}
	}
	for _, d := range ds {
		p.dossier(d, cles)
	}
	fmt.Fprintln(p.out, "\nChaque texte dit la version de qui l'écrit : il ne prouve pas ce que l'autre a fait.")
	return nil
}

// demander : clé tapée ; nil : ligne vide, si permise.
func (p poste) demander(question string, vide bool) (*lecture.Cle, error) {
	s, err := p.lireCache(question)
	if err != nil {
		return nil, err
	}
	defer clear(s)
	if s = bytes.TrimSpace(s); len(s) == 0 && vide {
		return nil, nil
	}
	c, err := lecture.Lire(s)
	return &c, err
}

func ouvrir(t lecture.Texte, cles []lecture.Cle) (c lecture.Clair, err error) {
	for _, cle := range cles {
		if c, err = cle.Ouvrir(t); err == nil {
			break
		}
	}
	return c, err
}

func fermes(ds []lecture.Dossier, cles []lecture.Cle) bool {
	for _, d := range ds {
		for _, t := range d.Textes {
			if _, err := ouvrir(t, cles); err != nil {
				return true
			}
		}
	}
	return false
}

func (p poste) dossier(d lecture.Dossier, cles []lecture.Cle) {
	nom := propre(d.Nom)
	if nom == "" {
		nom = "Nom non public"
	}
	fmt.Fprintf(p.out, "\n=== %s : %d texte(s)", nom, len(d.Textes))
	if d.Restent > 0 {
		fmt.Fprintf(p.out, ", %d plus anciens pas montrés", d.Restent)
	}
	fmt.Fprintln(p.out, " ===")
	for _, t := range d.Textes {
		titre := "Motif inconnu"
		if int(t.Motif) < len(motifs) {
			titre = motifs[t.Motif]
		}
		c, err := ouvrir(t, cles)
		jour := t.Jour
		if jour == 0 {
			jour = c.Jour
		}
		if jour > 0 {
			titre += ", " + time.Unix(int64(jour)*86400, 0).UTC().Format("02/01/2006")
		}
		fmt.Fprintf(p.out, "\n%s\n", titre)
		switch {
		case err != nil:
			fmt.Fprintln(p.out, "  Illisible : scellé pour une autre clé, ou envoyé par une app modifiée.")
			continue
		case c.Motif != t.Motif || len(d.IK) > 0 && !bytes.Equal(c.IK[:], d.IK):
			fmt.Fprintln(p.out, "  Attention : écrit pour une autre identité ou un autre motif (clé changée depuis, ou texte déplacé).")
		}
		if c.Texte == "" {
			fmt.Fprintln(p.out, "  Aucun texte.")
			continue
		}
		for l := range strings.SplitSeq(c.Texte, "\n") {
			fmt.Fprintln(p.out, "  | "+propre(l))
		}
	}
}

// propre : sans caractère de commande du terminal ni sens d'écriture forcé ; un texte ne peut pas imiter le programme.
func propre(s string) string {
	return strings.Map(func(r rune) rune {
		if unicode.IsPrint(r) {
			return r
		}
		return -1
	}, s)
}
