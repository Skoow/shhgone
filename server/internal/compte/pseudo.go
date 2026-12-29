package compte

import (
	"bytes"
	"crypto/subtle"
	"database/sql"
	_ "embed"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
	"unicode/utf8"
)

// PseudoCanonMax : longueur au plus de p_canon, en octets. Un p_canon valide en a
// 48 au plus (24 caractères, D42-47) ; 512 borne seulement le calcul.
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

// chiffresLettres : chiffres lus comme des lettres (« 5upp0r7 ») ; « 0 » et « 1 » le sont déjà dans p_canon.
var chiffresLettres = strings.NewReplacer("3", "e", "4", "a", "5", "s", "7", "t", "8", "b", "9", "g")

// interdit : p_canon réservé (reserves.txt, commun au moteur) ou interdit (interdits.txt), même
// déguisé (décision du propriétaire, 28 décembre 2026) : chiffres pour des lettres ; pour les noms du
// service et les rôles, lettres doublées ou oubliées ; une lettre d'écart avec Shhgone ou Shhdrop.
func interdit(p string) bool {
	q := chiffresLettres.Replace(p)
	if enListe(p) || enListe(q) || unEcart(q, "shhgone") || unEcart(q, "shhdrop") {
		return true
	}
	s := sansDoubles(q)
	if strings.Contains(s, "shgone") || strings.Contains(s, "shdrop") {
		return true
	}
	for _, r := range interditsBord {
		if r = sansDoubles(r); strings.HasPrefix(s, r) || strings.HasSuffix(s, r) {
			return true
		}
	}
	return false
}

// sansDoubles : chaque suite d'une même lettre réduite à une seule.
func sansDoubles(p string) string {
	return string(slices.Compact([]byte(p)))
}

// unEcart : a devient b en changeant, ajoutant ou retirant une lettre au plus.
func unEcart(a, b string) bool {
	if len(a) > len(b) {
		a, b = b, a
	}
	i := 0
	for i < len(a) && a[i] == b[i] {
		i++
	}
	if len(a) == len(b) {
		return i == len(a) || a[i+1:] == b[i+1:]
	}
	return len(b) == len(a)+1 && a[i:] == b[i+1:]
}

func enListe(p string) bool {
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

// Pseudo : 2 à 24 caractères A-Z, a-z, 0-9 (3 au moins pour un nom choisi maintenant) ; sa clé (pseudo_canon du moteur) n'a donc que
// des minuscules et des chiffres, sans « i » ni « 1 » (devenus « l »), sans « 0 » (« o »)
// ni « m » (« rn ») : de 2 à 48 octets.
const (
	pseudoCanonMin      = 2
	pseudoCanonMaxForme = 48
	pseudoNouveauMin    = 3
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
// (conception §21.2.2) : depuis le schéma 22, elle ne sert plus qu'aux noms gardés avant lui
// (pseudoPrisTx) et au refus des noms réservés. Refus : p_canon vide, de plus de PseudoCanonMax octets ou en UTF-8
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

// PseudoExactForme : p a la forme d'un pseudo affiché valable (pseudo_valide du moteur) : 2 à 24
// caractères A-Z, a-z, 0-9, « _ » et « - », une lettre ou un chiffre en premier, deux au moins en
// tout. Pour un tel pseudo, la règle Unicode du moteur (NFC, invisibles, écritures, émojis) n'a
// rien à retirer ni à refuser : le pseudo affiché est le pseudo reçu.
func PseudoExactForme(p []byte) bool {
	if len(p) > 24 {
		return false
	}
	alnums := 0
	for i, b := range p {
		alnum := (b >= 'a' && b <= 'z') || (b >= 'A' && b <= 'Z') || (b >= '0' && b <= '9')
		if !alnum && (i == 0 || b != '-' && b != '_') {
			return false
		}
		if alnum {
			alnums++
		}
	}
	return alnums >= pseudoCanonMin
}

// PseudoChoisi : pCanon correspond à exact (CanonCorrespond) et exact peut être choisi maintenant
// (pseudo_nouveau du moteur, D42-159, D42-188) : 3 caractères au moins et sans « - », gardés seulement
// par les pseudos déjà pris.
func PseudoChoisi(pCanon, exact []byte) bool {
	return len(exact) >= pseudoNouveauMin && !bytes.Contains(exact, []byte("-")) && CanonCorrespond(pCanon, exact)
}

// CanonPseudo : forme canonique (pseudo_canon du moteur, engine/core/src/texte.rs) d'un pseudo
// affiché de forme PseudoExactForme, sinon false. Pour l'ASCII permis, le calcul du moteur (NFKC,
// minuscules, squelette UTS #39, minuscules, NFKC, « i » → « l », seules les lettres et les
// chiffres restent) se réduit à : minuscules ; « - » et « _ » retirés ; « 0 » → « o » ;
// « 1 » et « i » → « l » ; « m » → « rn ». Les seuls caractères ASCII de la table des sosies
// d'UTS #39 (unicode-security 0.1.3) parmi A-Z, a-z, 0-9 sont « 0 » (→ « O »), « 1 » et « I »
// (→ « l ») et « m » (→ « rn ») ; NFKC et NFD laissent l'ASCII tel quel. Prouvé par les vecteurs
// pseudo de compte-v3.json et de salon-v4.json (pseudo_canon_test.go).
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
// en minuscules), clé d'unicité depuis le schéma 22 (D42-183) : « Lea » pris ou banni, « lea » et
// « LEA » le sont aussi, jamais ses sosies (« le_a », « 1ea »). Forme fausse : ErrPseudoCanon.
// Jamais le pseudo en clair sur le disque.
func (c Cles) EmpreinteExacte(p []byte) ([32]byte, error) {
	if !PseudoExactForme(p) {
		return [32]byte{}, ErrPseudoCanon
	}
	return empreinte(c.Pseudo[:], "pseudo-exact", bytes.ToLower(p)), nil
}

// ErrPseudoAutre : le pseudo affiché envoyé n'est pas (ou plus) celui du compte (annuaire,
// messagerie étape 1) ; l'appareil relit son pseudo.
var ErrPseudoAutre = errors.New("pseudo")

// CodeRecherche : longueur du code de l'annuaire au niveau « avec code » (4 chiffres ASCII).
const CodeRecherche = 4

// EmpreinteRecherche : clé de recherche de l'annuaire (messagerie étape 1), sous K_pseudo.
// Sans code (nil) : EmpreinteExacte(pseudo). Avec code (exactement CodeRecherche chiffres ASCII) :
// HMAC-SHA-256(K_pseudo, « pseudo-exact » ‖ 0x00 ‖ pseudo en minuscules ‖ « # » ‖ code), jamais égale à
// une empreinte sans code (un pseudo n'a pas de « # »). Refus : pseudo ou code mal formé
// (ErrPseudoCanon), réservé ou interdit (ErrPseudoReserve).
func (c Cles) EmpreinteRecherche(pseudo, code []byte) ([32]byte, error) {
	canon, ok := CanonPseudo(pseudo)
	if !ok {
		return [32]byte{}, ErrPseudoCanon
	}
	if interdit(string(canon)) {
		return [32]byte{}, ErrPseudoReserve
	}
	if code == nil {
		return c.EmpreinteExacte(pseudo)
	}
	if !CodeRechercheValide(code) {
		return [32]byte{}, ErrPseudoCanon
	}
	v := append(append(bytes.ToLower(pseudo), '#'), code...)
	return empreinte(c.Pseudo[:], "pseudo-exact", v), nil
}

// CodeRechercheValide : exactement CodeRecherche chiffres ASCII.
func CodeRechercheValide(code []byte) bool {
	if len(code) != CodeRecherche {
		return false
	}
	for _, b := range code {
		if b < '0' || b > '9' {
			return false
		}
	}
	return true
}

// PseudoNouveauTx : empreinte p_exact du pseudo affiché, s'il est libre pour une identité ajoutée, dans la transaction qui l'écrit. Mauvaise forme : ErrRequete ;
// pris, gardé, banni, réservé ou interdit : ErrPseudoPris.
func PseudoNouveauTx(tx *sql.Tx, c Cles, pseudo []byte, now time.Time) (px [32]byte, err error) {
	canon, ok := CanonPseudo(pseudo)
	if !ok || !PseudoChoisi(canon, pseudo) {
		return px, ErrRequete
	}
	if px, err = c.EmpreinteExacte(pseudo); err != nil {
		return px, ErrRequete
	}
	pe, err := c.EmpreintePseudo(canon)
	if err != nil {
		return px, ErrPseudoPris
	}
	pris, err := pseudoPrisTx(tx, pe, px, now)
	if err == nil && pris {
		err = ErrPseudoPris
	}
	return px, err
}

// PseudoDuCompteTx : nil si pseudo est celui du compte h, dans la
// transaction de l'appelant (l'annuaire écrit la clé de recherche dans la même transaction : un
// changement de pseudo ne peut pas s'intercaler). Le pseudo n'est gardé nulle part : seulement
// comparé aux empreintes du compte, EmpreinteExacte(pseudo) = p_exact (casse ignorée, comme
// p_exact), ou, pour un compte d'avant le schéma 9 (p_exact NULL),
// EmpreintePseudo(canon) = p_empreinte (sosies compris). Pseudo de mauvaise forme : ErrRequete ;
// compte inconnu : ErrSession ; autre pseudo : ErrPseudoAutre.
func PseudoDuCompteTx(tx *sql.Tx, c Cles, h [16]byte, pseudo []byte) error {
	canon, ok := CanonPseudo(pseudo)
	if !ok {
		return ErrRequete
	}
	var pe, px []byte
	if err := tx.QueryRow(`SELECT p_empreinte, p_exact FROM comptes WHERE h=?`, h[:]).Scan(&pe, &px); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrSession
		}
		return err
	}
	var e [32]byte
	var err error
	if px != nil {
		e, err = c.EmpreinteExacte(pseudo)
		pe = px
	} else {
		e, err = c.EmpreintePseudo(canon)
	}
	if err != nil || subtle.ConstantTimeCompare(e[:], pe) != 1 {
		return ErrPseudoAutre
	}
	return nil
}
