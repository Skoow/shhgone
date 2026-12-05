package compte

import (
	"bytes"
	_ "embed"
	"errors"
	"fmt"
	"strings"
	"unicode/utf8"
)

// PseudoCanonMax : longueur au plus de p_canon, en octets. Un p_canon valide peut atteindre
// 336 octets (24 graphèmes de plusieurs points de code) ; 96 aurait refusé des pseudos
// valides. 512 laisse de la marge et borne le calcul.
const PseudoCanonMax = 512

var (
	// ErrPseudoCanon : p_canon vide, trop long ou en UTF-8 invalide (400 bad_request).
	ErrPseudoCanon = errors.New("p_canon invalide")
	// ErrPseudoReserve : p_canon d'un pseudo réservé (conception §21.5).
	ErrPseudoReserve = errors.New("pseudo_reserve")
)

// reserves.txt : formes canoniques (pseudo_canon du moteur Rust, squelette UTS #39 compris)
// des pseudos réservés, exactement constants.reserves de engine/vectors/compte-v3.json. Le
// serveur recalcule le canon d'un pseudo ASCII (CanonPseudo, audit R2 du 5 décembre) et exige
// qu'il soit le p_canon reçu ; aucune bibliothèque Unicode côté Go : un pseudo n'admet que
// A-Z, a-z, 0-9, « - » et « _ » (D42-47).
//
//go:embed reserves.txt
var reservesTxt string

var reserves = lireReserves(reservesTxt)

func lireReserves(s string) []string {
	var out []string
	for _, l := range strings.Split(s, "\n") {
		if l != "" && !strings.HasPrefix(l, "#") {
			out = append(out, l)
		}
	}
	return out
}

// interdits.txt : pseudos interdits côté serveur seulement (rôles, autorités, marques,
// insultes), lus une fois au démarrage.
//
//go:embed interdits.txt
var interditsTxt string

var interditsExacts, interditsContient, interditsBord = doitInterdits(interditsTxt)

func doitInterdits(s string) ([]string, []string, []string) {
	l, err := lireInterdits(s)
	if err != nil {
		panic(err)
	}
	return l[0], l[1], l[2]
}

// lireInterdits : lignes « exact <forme> », « contient <forme> » et « bord <forme> » (au début ou
// à la fin : campagne d'essais du 6 décembre, COMPTE-11 : « admin1 », « Support-Team ») ; la
// suite de la ligne, après la forme, est un commentaire ; vides et « # » ignorées ; toute autre
// ligne refusée.
func lireInterdits(s string) ([3][]string, error) {
	var out [3][]string
	for i, l := range strings.Split(s, "\n") {
		if l == "" || strings.HasPrefix(l, "#") {
			continue
		}
		f := strings.Fields(l)
		k := map[string]int{"exact": 0, "contient": 1, "bord": 2}
		n, ok := k[f[0]]
		if !ok || len(f) < 2 {
			return out, fmt.Errorf("interdits.txt, ligne %d : %q", i+1, l)
		}
		out[n] = append(out[n], f[1])
	}
	return out, nil
}

// interdit : p_canon réservé (reserves.txt, commun au moteur) ou interdit (interdits.txt).
func interdit(p string) bool {
	for _, l := range [2][]string{reserves, interditsExacts} {
		for _, r := range l {
			if p == r {
				return true
			}
		}
	}
	for _, r := range interditsContient {
		if strings.Contains(p, r) {
			return true
		}
	}
	for _, r := range interditsBord {
		if strings.HasPrefix(p, r) || strings.HasSuffix(p, r) {
			return true
		}
	}
	return false
}

// Pseudo : 2 à 24 caractères A-Z, a-z, 0-9 ; sa clé (pseudo_canon du moteur) n'a donc que
// des minuscules et des chiffres, sans « i » ni « 1 » (devenus « l »), sans « 0 » (« o »)
// ni « m » (« rn ») : de 2 à 48 octets.
const (
	pseudoCanonMin      = 2
	pseudoCanonMaxForme = 48
)

// FormeCanonique : p_canon a la forme que pseudo_canon donne à un pseudo valable (sans ce
// contrôle, « Lea » ou « adm1n » envoyés par un client modifié ou ancien auraient une autre
// empreinte que « lea » ou « adrnln » et passeraient l'unicité).
func FormeCanonique(p []byte) bool {
	if len(p) < pseudoCanonMin || len(p) > pseudoCanonMaxForme {
		return false
	}
	for _, b := range p {
		ok := (b >= 'a' && b <= 'z' && b != 'i' && b != 'm') || (b >= '2' && b <= '9')
		if !ok {
			return false
		}
	}
	return true
}

// EmpreintePseudo : p_empreinte = HMAC-SHA-256(K_pseudo, « pseudo » ‖ 0x00 ‖ p_canon)
// (conception §21.2.2). Refus : p_canon vide, de plus de PseudoCanonMax octets ou en UTF-8
// invalide, ou hors de la forme canonique (FormeCanonique) (ErrPseudoCanon) ; pseudo réservé ou
// interdit (ErrPseudoReserve). Ne vérifie pas que p_canon est celui du pseudo affiché : le
// service le fait avant (CanonCorrespond, audit R2).
func (c Cles) EmpreintePseudo(pCanon []byte) ([32]byte, error) {
	if len(pCanon) == 0 || len(pCanon) > PseudoCanonMax || !utf8.Valid(pCanon) {
		return [32]byte{}, ErrPseudoCanon
	}
	// Réservé ou interdit d'abord (même réponse qu'un pseudo pris), puis la forme.
	if interdit(string(pCanon)) {
		return [32]byte{}, ErrPseudoReserve
	}
	if !FormeCanonique(pCanon) {
		return [32]byte{}, ErrPseudoCanon
	}
	return empreinte(c.Pseudo[:], "pseudo", pCanon), nil
}

// PseudoExactForme : p a la forme d'un pseudo affiché valable (pseudo_valide du moteur, D42-47) :
// 2 à 24 caractères A-Z, a-z, 0-9, « - » et « _ », un séparateur ni au début, ni à la fin, ni
// deux à la suite. Pour un tel pseudo, la règle Unicode du moteur (NFC, invisibles, écritures,
// émojis) n'a rien à retirer ni à refuser : le pseudo affiché est le pseudo reçu.
func PseudoExactForme(p []byte) bool {
	if len(p) < pseudoCanonMin || len(p) > 24 {
		return false
	}
	sep := func(b byte) bool { return b == '-' || b == '_' }
	for i, b := range p {
		alnum := (b >= 'a' && b <= 'z') || (b >= 'A' && b <= 'Z') || (b >= '0' && b <= '9')
		if !alnum && !sep(b) {
			return false
		}
		if sep(b) && (i == 0 || i == len(p)-1 || sep(p[i-1])) {
			return false
		}
	}
	return true
}

// CanonPseudo : forme canonique (pseudo_canon du moteur, engine/core/src/texte.rs) d'un pseudo
// affiché de forme PseudoExactForme, sinon false. Pour l'ASCII permis, le calcul du moteur (NFKC,
// minuscules, squelette UTS #39, minuscules, NFKC, « i » → « l », seules les lettres et les
// chiffres restent) se réduit à : minuscules ; « - » et « _ » retirés ; « 0 » → « o » ;
// « 1 » et « i » → « l » ; « m » → « rn ». Les seuls caractères ASCII de la table des sosies
// d'UTS #39 (unicode-security 0.1.3) parmi A-Z, a-z, 0-9 sont « 0 » (→ « O »), « 1 » et « I »
// (→ « l ») et « m » (→ « rn ») ; NFKC et NFD laissent l'ASCII tel quel. Prouvé par les vecteurs
// pseudo de compte-v3.json et de salon-v3.json (pseudo_canon_test.go).
func CanonPseudo(p []byte) ([]byte, bool) {
	if !PseudoExactForme(p) {
		return nil, false
	}
	out := make([]byte, 0, 2*len(p))
	for _, b := range p {
		if b >= 'A' && b <= 'Z' {
			b += 'a' - 'A'
		}
		switch b {
		case '-', '_':
		case '0':
			out = append(out, 'o')
		case '1', 'i':
			out = append(out, 'l')
		case 'm':
			out = append(out, 'r', 'n')
		default:
			out = append(out, b)
		}
	}
	return out, true
}

// CanonCorrespond : p_canon est exactement la forme canonique du pseudo affiché exact (audit R2,
// 5 décembre) : sans ce contrôle, un client modifié inscrivait le pseudo affiché « admin » sous un
// p_canon libre sans rapport (réservés, interdits et unicité ne valaient que pour les clients
// honnêtes). Le pseudo affiché est déjà reçu en clair (D42-61, pour p_exact) : rien de plus
// n'est envoyé au serveur. Pas un secret : comparaison ordinaire.
func CanonCorrespond(pCanon, exact []byte) bool {
	c, ok := CanonPseudo(exact)
	return ok && bytes.Equal(c, pCanon)
}

// EmpreinteExacte : p_exact = HMAC-SHA-256(K_pseudo, « pseudo-exact » ‖ 0x00 ‖ pseudo affiché
// en minuscules) : le pseudo d'un compte banni reste indisponible quelle que soit la casse
// (« Lea » banni : « lea » et « LEA » aussi, décision du propriétaire du 2 décembre), mais pas
// ses autres sosies (« le-a », « Le_a » restent possibles). Forme fausse : ErrPseudoCanon.
// Jamais le pseudo en clair sur le disque.
func (c Cles) EmpreinteExacte(p []byte) ([32]byte, error) {
	if !PseudoExactForme(p) {
		return [32]byte{}, ErrPseudoCanon
	}
	return empreinte(c.Pseudo[:], "pseudo-exact", bytes.ToLower(p)), nil
}
