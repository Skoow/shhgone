package lecture

import (
	"bytes"
	"crypto/hpke"
	"encoding/base32"
	"encoding/binary"
	"encoding/json"
	"regexp"
	"slices"
	"strings"
	"unicode/utf8"
)

// « Nous contacter » : un dossier, ses messages scellés vers la clé du propriétaire, ses réponses scellées vers la
// personne et vers lui (conception docs/conception/specs/2027-01-02-nous-contacter-design.md).

const (
	infoDossier = "shhgone/v1/texte/dossier"
	infoReponse = "shhgone/v1/reponse"
	// TailleReponse : réponse scellée, toujours cette taille.
	TailleReponse = 8192
	tailleReponse = 7056 // en clair
	texteMax      = 6000
	journalMax    = 6144
	lignesMax     = 100
	nomMax        = 64
	motifsDossier = 6
	tailleCle     = 1216
)

// Correspondance : le dossier tel que le serveur le garde, du plus ancien au plus récent.
type Correspondance struct {
	Version  int              `json:"version"` // VersionDossier
	Messages []MessageDossier `json:"messages"`
}

// MessageDossier : Nous : une réponse. Capture : son numéro ; Recue : elle est arrivée.
type MessageDossier struct {
	Nous    bool   `json:"nous"`
	Jour    uint32 `json:"jour"`
	Scelle  []byte `json:"scelle"`
	Capture []byte `json:"capture,omitempty"`
	Recue   bool   `json:"recue,omitempty"`
}

var base = base32.NewEncoding("0123456789ABCDEFGHJKMNPQRSTVWXYZ").WithPadding(base32.NoPadding)

// EcrireNumero : « D-XXXX-XXXX ».
func EcrireNumero(n [5]byte) string {
	s := base.EncodeToString(n[:])
	return "D-" + s[:4] + "-" + s[4:]
}

// LireNumero : l'inverse d'EcrireNumero, cette forme seulement.
func LireNumero(s string) (n [5]byte, ok bool) {
	b, err := base.DecodeString(strings.ReplaceAll(strings.TrimPrefix(s, "D-"), "-", ""))
	if err != nil || len(b) != 5 {
		return n, false
	}
	n = [5]byte(b)
	return n, EcrireNumero(n) == s
}

// Journal : liste fermée de ce que l'app peut joindre.
type Journal struct {
	V       int     `json:"v"`
	App     string  `json:"app"`
	Systeme string  `json:"systeme"`
	Version string  `json:"version"`
	Modele  string  `json:"modele"`
	Lignes  []Ligne `json:"lignes"`
}

// Ligne : T : heure, en secondes, à la minute ; C : code écrit dans le programme ; E : état.
type Ligne struct {
	T int64  `json:"t"`
	C string `json:"c"`
	E int    `json:"e"`
}

var (
	formeApp     = regexp.MustCompile(`^[0-9.+]{1,24}$`)
	formeVersion = regexp.MustCompile(`^[0-9.]{1,16}$`)
	formeModele  = regexp.MustCompile(`^[A-Za-z0-9 ,._()-]{1,40}$`)
	formeCode    = regexp.MustCompile(`^[a-z0-9_]{1,32}$`)
)

// lireJournal : une seule écriture est bonne, celle que Go donne des mêmes champs : ni champ en plus, ni espace, ni doublon.
func lireJournal(o []byte) (*Journal, bool) {
	var j Journal
	if len(o) > journalMax || json.Unmarshal(o, &j) != nil {
		return nil, false
	}
	if r, err := json.Marshal(j); err != nil || !bytes.Equal(r, o) {
		return nil, false
	}
	ok := j.V == 1 && formeApp.MatchString(j.App) && (j.Systeme == "ios" || j.Systeme == "android") && formeVersion.MatchString(j.Version) &&
		formeModele.MatchString(j.Modele) && j.Lignes != nil && len(j.Lignes) <= lignesMax &&
		!slices.ContainsFunc(j.Lignes, func(l Ligne) bool {
			return l.T < 0 || l.T%60 != 0 || l.E < 0 || l.E > 999 || !formeCode.MatchString(l.C)
		})
	return &j, ok
}

// Demande : un message ouvert. Nom : déclaré par l'app, jamais vérifié.
type Demande struct {
	Motif         uint8
	Cle           []byte // pour lui répondre
	Nom, Texte    string
	Journal       *Journal
	JournalRefuse bool // joint, mais hors de la liste fermée
	Capture       *Photo
}

// OuvrirDemande : refus : ErrIllisible.
func (c Cle) OuvrirDemande(scelle []byte) (d Demande, err error) {
	o, err := c.OuvrirBloc([]byte(infoDossier), scelle)
	if err != nil || len(o) != tailleClair || o[0] != 1 || o[1] < 1 || o[1] > motifsDossier {
		return d, ErrIllisible
	}
	d.Motif, d.Cle, o = o[1], o[2:2+tailleCle], o[2+tailleCle:]
	nom, o, ok1 := champ(o[1:], int(o[0]), nomMax)
	texte, o, ok2 := champ16(o, texteMax)
	journal, o, ok3 := champ16(o, journalMax)
	photos, ok4 := lirePhotos(o)
	if !ok1 || !ok2 || !ok3 || !ok4 || len(texte) == 0 || len(photos) > 1 || !utf8.Valid(nom) || !utf8.Valid(texte) {
		return Demande{}, ErrIllisible
	}
	d.Nom, d.Texte = string(nom), string(texte)
	if len(journal) > 0 {
		var ok bool
		if d.Journal, ok = lireJournal(journal); !ok {
			d.Journal, d.JournalRefuse = nil, true
		}
	}
	if len(photos) == 1 {
		d.Capture = &photos[0]
	}
	return d, nil
}

func champ(o []byte, n, max int) (v, reste []byte, ok bool) {
	if n > max || n > len(o) {
		return nil, nil, false
	}
	return o[:n], o[n:], true
}

func champ16(o []byte, max int) (v, reste []byte, ok bool) {
	if len(o) < 2 {
		return nil, nil, false
	}
	return champ(o[2:], int(binary.BigEndian.Uint16(o)), max)
}

// ScellerReponse : texte du dossier numero vers la clé publique donnée. Refus : ErrIllisible (clé ou longueur).
func ScellerReponse(publique []byte, numero [5]byte, texte string) ([]byte, error) {
	p, err := kem().NewPublicKey(publique)
	if err != nil || texte == "" || len(texte) > texteMax || !utf8.ValidString(texte) {
		return nil, ErrIllisible
	}
	o := binary.BigEndian.AppendUint16(append([]byte{1}, numero[:]...), uint16(len(texte)))
	clair := make([]byte, tailleReponse)
	copy(clair, append(o, texte...))
	return hpke.Seal(p, hpke.HKDFSHA384(), hpke.AES256GCM(), []byte(infoReponse), clair)
}

// OuvrirReponse : réponse scellée vers cette clé pour le dossier numero. Refus : ErrIllisible.
func (c Cle) OuvrirReponse(numero [5]byte, scelle []byte) (string, error) {
	o, err := c.OuvrirBloc([]byte(infoReponse), scelle)
	if err != nil || len(o) != tailleReponse || o[0] != 1 || [5]byte(o[1:6]) != numero {
		return "", ErrIllisible
	}
	t, reste, ok := champ16(o[6:], texteMax)
	if !ok || !utf8.Valid(t) || len(bytes.Trim(reste, "\x00")) > 0 {
		return "", ErrIllisible
	}
	return string(t), nil
}

// TailleEnvoi : numéro, fermer (0 ou 1), réponse scellée vers la personne, puis vers le propriétaire.
const TailleEnvoi = 5 + 1 + 2*TailleReponse

// EcrireEnvoi : la réponse, du programme du propriétaire au panneau du serveur.
func EcrireEnvoi(numero [5]byte, scelle, copie []byte, fermer bool) []byte {
	o := append(numero[:], 0)
	if fermer {
		o[5] = 1
	}
	return slices.Concat(o, scelle, copie)
}

// LireEnvoi : l'inverse d'EcrireEnvoi.
func LireEnvoi(o []byte) (numero [5]byte, scelle, copie []byte, fermer, ok bool) {
	if len(o) != TailleEnvoi || o[5] > 1 {
		return numero, nil, nil, false, false
	}
	return [5]byte(o), o[6 : 6+TailleReponse], o[6+TailleReponse:], o[5] == 1, true
}
