package compte

import (
	"cmp"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base32"
	"errors"
	"strings"
	"time"
	"unicode"
)

// Bannissement (décisions du propriétaire : D42-60 et D42-61, 2 décembre 2026 ; D42-167,
// 26 décembre), toujours décidé par une personne. Tout de suite : la session du compte et son
// entrée d'annuaire sont effacées, et le compte est bloqué (plus de session). BlocageJours jours
// pleins plus tard, la passe quotidienne l'efface comme une suppression ; levé avant, il est rendu
// tel quel. Il reste une ligne bannis, désignée par un identifiant aléatoire de 8 octets
// (« B-XXXX-XXXX-XXXXX ») : le jour, le motif, l'empreinte à clé du pseudo exact (D42-61 : lui seul
// reste indisponible, ses sosies redeviennent libres), h tant que le compte existe, et dans
// bannis_passkeys, pour chacune de ses passkeys, le SHA-256 de son identifiant, sa clé publique, son
// algorithme et son drapeau BE. Ce pseudo exact et ces passkeys sont refusés (inscription,
// changement de pseudo, ajout d'une passkey) tant que le bannissement n'est pas levé à la main ; à la
// connexion, une signature vérifiée de l'une d'elles reçoit ErrBanni (identifiant, motif, jour
// d'effacement : de quoi contester), jamais avant la vérification.
// Limites : une nouvelle passkey et un autre pseudo font un nouveau compte, sauf depuis un téléphone
// marqué (telephone.go) ; rien n'identifie un appareil (aucun traçage).

// BlocageJours : jours pleins entre un bannissement et l'effacement du compte.
const BlocageJours = 7

// ErrBanni : connexion à un compte banni, après vérification de la signature ou de la clé. Jeton
// (nul : bannissement du téléphone éteint) : pour marquer ce téléphone (MarquerTelephone). Coffre : pour l'app seule et tant que
// le compte existe, de quoi lire le nom du compte dans le coffre de profil ; le serveur, lui, ne l'a pas.
type ErrBanni struct {
	BanVue
	Jeton  [32]byte
	Coffre *Ouverture
}

func (ErrBanni) Error() string { return "banni" }

// pageBans : lignes par page de la liste (§21.14.4) ; pagesMax borne le décalage demandé.
const (
	pageBans = 50
	pagesMax = 100000
)

// BanVue : un bannissement tel que le fondateur le voit. Debut : jour du bannissement
// (« 2029-11-14 ») ; Efface : jour de l'effacement du compte bloqué, vide une fois effacé.
type BanVue struct {
	ID     string `json:"id"`
	Debut  string `json:"debut"`
	Motif  uint8  `json:"motif"`
	Efface string `json:"efface,omitempty"`
}

// crockford : base32 de Crockford (sans I, L, O, U), pour lire l'identifiant à voix haute.
var crockford = base32.NewEncoding("0123456789ABCDEFGHJKMNPQRSTVWXYZ").WithPadding(base32.NoPadding)

// idBan : « B-XXXX-XXXX-XXXXX » (13 caractères pour les 8 octets). Écart à la conception
// (§21.11 montre « B-7KQ2-M9XA », 8 caractères = 40 bits) : les 8 octets de la colonne id
// s'écrivent en 13 caractères ; couper à 8 rendrait l'identifiant ambigu.
func idBan(k [8]byte) string {
	e := crockford.EncodeToString(k[:])
	return "B-" + e[:4] + "-" + e[4:8] + "-" + e[8:]
}

// lireIDBan : idBan, tapé ou collé : avec ou sans « B- », casse, espaces et tirets ignorés.
func lireIDBan(s string) ([8]byte, bool) {
	var k [8]byte
	s = strings.Map(func(r rune) rune {
		if unicode.IsSpace(r) || unicode.Is(unicode.Pd, r) {
			return -1
		}
		return unicode.ToUpper(r)
	}, s)
	if len(s) == 14 && s[0] == 'B' {
		s = s[1:]
	}
	b, err := crockford.DecodeString(s)
	if err != nil || len(s) != 13 {
		return k, false
	}
	copy(k[:], b)
	return k, crockford.EncodeToString(b) == s
}

func motifOK(m uint8) bool { return m >= 1 && m <= 10 }

// ligneBan : une ligne de bannis.
type ligneBan struct {
	id           [8]byte
	debut, motif int64
	bloque       bool // compte pas encore effacé
}

func (l ligneBan) vue() BanVue {
	v := BanVue{ID: idBan(l.id), Debut: dateJour(l.debut), Motif: uint8(l.motif)}
	if l.bloque {
		v.Efface = dateJour(l.debut + (BlocageJours+1)*jourS)
	}
	return v
}

const colonnesBan = `id, debut_jour, motif, h IS NOT NULL`

// nonBanni : condition SQL sur comptes, faux pour un compte bloqué.
const nonBanni = `NOT EXISTS (SELECT 1 FROM bannis WHERE bannis.h=comptes.h)`

type scanner interface{ Scan(...any) error }

func scanBan(r scanner) (ligneBan, error) {
	var l ligneBan
	var id []byte
	if err := r.Scan(&id, &l.debut, &l.motif, &l.bloque); err != nil {
		return l, err
	}
	if len(id) != 8 {
		return l, errors.New("compte : identifiant de bannissement illisible")
	}
	copy(l.id[:], id)
	return l, nil
}

// empreinteCred : empreinte d'un identifiant de passkey gardée pour un compte banni. SHA-256 sans
// clé : aucune clé du serveur n'existe pour ces identifiants (K_pseudo ne sert qu'au pseudo), et
// un identifiant de passkey est aléatoire (16 octets au moins, tirés par l'authentificateur) :
// l'empreinte ne le rend pas devinable, et elle survit à la perte de K_serveur.
func empreinteCred(credID []byte) [32]byte { return sha256.Sum256(credID) }

// passkeyBannie : la passkey bannie credID d'un compte effacé, avec sa clé publique, pour vérifier
// une signature à la connexion (ConnexionFin), et son bannissement. Inconnue : ErrIdentifiants.
func (s *Service) passkeyBannie(credID []byte) (Passkey, *BanVue, error) {
	e := empreinteCred(credID)
	var p Passkey
	var id []byte
	var be int
	err := s.lecture.QueryRow(`SELECT id, cle_pub, alg, be FROM bannis_passkeys WHERE cred_e=?`, e[:]).Scan(&id, &p.ClePub, &p.Alg, &be)
	if errors.Is(err, sql.ErrNoRows) {
		return Passkey{}, nil, ErrIdentifiants
	}
	if err != nil {
		return Passkey{}, nil, err
	}
	l, err := scanBan(s.lecture.QueryRow(`SELECT `+colonnesBan+` FROM bannis WHERE id=?`, id))
	if err != nil {
		return Passkey{}, nil, err
	}
	p.CredID, p.BE = credID, be == 1
	v := l.vue()
	return p, &v, nil
}

// bloqueTx : ErrBanni si le compte h est bloqué.
func bloqueTx(tx *sql.Tx, h [16]byte) error {
	l, err := scanBan(tx.QueryRow(`SELECT `+colonnesBan+` FROM bannis WHERE h=?`, h[:]))
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	return ErrBanni{BanVue: l.vue()}
}

// credBannieTx : l'identifiant de passkey credID appartient à un compte banni.
func credBannieTx(tx *sql.Tx, credID []byte) (bool, error) {
	e := empreinteCred(credID)
	var x int
	err := tx.QueryRow(`SELECT 1 FROM bannis_passkeys WHERE cred_e=?`, e[:]).Scan(&x)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return err == nil, err
}

// CompteDe : le compte dont le pseudo principal est exact (casse ignorée). Aucun, ou déjà bloqué :
// ErrEtape. Le pseudo d'une identité ajoutée n'y mène pas (le serveur ne la relie à aucun compte).
func (s *Service) CompteDe(exact []byte) ([16]byte, error) {
	px, err := s.cles.EmpreinteExacte(exact)
	if err != nil {
		return [16]byte{}, ErrRequete
	}
	var h octets16
	err = s.lecture.QueryRow(`SELECT h FROM comptes WHERE p_exact=? AND `+nonBanni, px[:]).Scan(&h)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrEtape
	}
	return h, err
}

// Bannir (§13, §21.11) le compte h, motif 1 à 10 (catégorie de §21.10.1) : dans une transaction, la
// ligne bannis et ses passkeys sont écrites, et ses sessions et son entrée
// d'annuaire effacées ; WAL vidé. Compte inconnu ou déjà bloqué : ErrEtape. Au-delà de 20 par heure :
// ErrLimit.
func (s *Service) Bannir(h [16]byte, motif uint8) (BanVue, error) {
	if !motifOK(motif) {
		return BanVue{}, ErrRequete
	}
	now := s.now()
	if !s.lim.AllowBannir() {
		return BanVue{}, ErrLimit{heureSuivante(now)}
	}
	l := ligneBan{debut: jourDe(now), motif: int64(motif), bloque: true}
	rand.Read(l.id[:])
	var fermees [2][32]byte
	err := s.tx(func(tx *sql.Tx) error {
		r, err := tx.Exec(`INSERT INTO bannis(id, debut_jour, motif, p_exact, h)
			SELECT ?, ?, ?, p_exact, h FROM comptes WHERE h=? AND `+nonBanni, l.id[:], l.debut, l.motif, h[:])
		if err != nil {
			return err
		}
		if k, err := r.RowsAffected(); err != nil || k == 0 {
			return cmp.Or(err, ErrEtape) // supprimé ou banni entre-temps
		}
		if err := bannirPasskeysTx(tx, h, l.id); err != nil {
			return err
		}
		if fermees, err = fermerToutTx(tx, h); err != nil {
			return err
		}
		if _, err = tx.Exec(`DELETE FROM attentes WHERE h=?`, h[:]); err != nil {
			return err
		}
		_, err = tx.Exec(`DELETE FROM annuaire WHERE h=?`, h[:])
		return err
	})
	if err != nil {
		return BanVue{}, err
	}
	s.act.oublier(fermees[0])
	s.act.oublier(fermees[1])
	s.oublierDefisDe(h)
	s.vider()
	return l.vue(), nil
}

// finBlocage : condition SQL sur bannis, comptes à effacer ; son paramètre est jourDebutEchu.
const finBlocage = `h IS NOT NULL AND debut_jour<=?`

func jourDebutEchu(now time.Time) int64 { return jourDe(now) - (BlocageJours+1)*jourS }

// bannirPasskeysTx : chaque passkey du compte h (empreinte de l'identifiant, clé publique,
// algorithme, BE), rattachée au bannissement id.
func bannirPasskeysTx(tx *sql.Tx, h [16]byte, id [8]byte) error {
	rows, err := tx.Query(`SELECT cred_id, cle_pub, alg, be FROM passkeys WHERE h=?`, h[:])
	if err != nil {
		return err
	}
	type pk struct {
		e       [32]byte
		cle     []byte
		alg, be int64
	}
	var ps []pk
	for rows.Next() {
		var c []byte
		var p pk
		if err := rows.Scan(&c, &p.cle, &p.alg, &p.be); err != nil {
			rows.Close()
			return err
		}
		p.e = empreinteCred(c)
		ps = append(ps, p)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, p := range ps {
		if _, err := tx.Exec(`INSERT OR IGNORE INTO bannis_passkeys(cred_e, id, cle_pub, alg, be) VALUES(?,?,?,?,?)`,
			p.e[:], id[:], p.cle, p.alg, p.be); err != nil {
			return err
		}
	}
	return nil
}

// LeverBan (§21.11) : le bannissement id (« B-… ») est levé (contestation acceptée, erreur) : ligne
// et passkeys bannies effacées ; le pseudo exact et les passkeys redeviennent disponibles. Compte
// encore bloqué : rendu tel quel ; déjà effacé : il ne revient pas.
// Rend l'état d'avant. Identifiant mal formé : ErrRequete ; inconnu : ErrEtape. Dans la même limite
// que bannir (20 par heure) : sans elle, un jeton d'administration volé levait tous les
// bannissements un par un.
func (s *Service) LeverBan(id string) (BanVue, error) {
	k, ok := lireIDBan(id)
	if !ok {
		return BanVue{}, ErrRequete
	}
	if !s.lim.AllowBannir() {
		return BanVue{}, ErrLimit{heureSuivante(s.now())}
	}
	var avant BanVue
	err := s.tx(func(tx *sql.Tx) error {
		l, err := scanBan(tx.QueryRow(`SELECT `+colonnesBan+` FROM bannis WHERE id=?`, k[:]))
		if errors.Is(err, sql.ErrNoRows) {
			return ErrEtape
		}
		if err != nil {
			return err
		}
		avant = l.vue()
		// Le numéro servira à effacer la marque de chaque téléphone marqué.
		if _, err := tx.Exec(`INSERT INTO bans_leves(id, reste) SELECT id, telephones FROM bannis WHERE id=? AND telephones>0`, k[:]); err != nil {
			return err
		}
		_, err = tx.Exec(`DELETE FROM bannis WHERE id=?`, k[:])
		return err
	})
	if err != nil {
		return BanVue{}, err
	}
	s.vider()
	return avant, nil
}

// Ban : le bannissement de ce numéro (« B-… »). Mal formé : ErrRequete ; inconnu : ErrEtape.
func (s *Service) Ban(id string) (BanVue, error) {
	k, ok := lireIDBan(id)
	if !ok {
		return BanVue{}, ErrRequete
	}
	l, err := scanBan(s.lecture.QueryRow(`SELECT `+colonnesBan+` FROM bannis WHERE id=?`, k[:]))
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrEtape
	}
	if err != nil {
		return BanVue{}, err
	}
	return l.vue(), nil
}

// CompteDuBan : le compte du bannissement id ; effacé, inconnu ou mal écrit : ErrEtape.
func (s *Service) CompteDuBan(id string) (h [16]byte, err error) {
	k, _ := lireIDBan(id)
	err = s.lecture.QueryRow(`SELECT h FROM bannis WHERE id=? AND h IS NOT NULL`, k[:]).Scan((*octets16)(&h))
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrEtape
	}
	return h, err
}

// ListeBans : bannissements, du plus récent au plus ancien, 50 par page ; rend aussi le nombre
// total.
func (s *Service) ListeBans(page int) ([]BanVue, int, error) {
	if page < 0 || page > pagesMax {
		return nil, 0, ErrRequete
	}
	var total int
	if err := s.lecture.QueryRow(`SELECT count(*) FROM bannis`).Scan(&total); err != nil {
		return nil, 0, err
	}
	rows, err := s.lecture.Query(`SELECT `+colonnesBan+` FROM bannis ORDER BY debut_jour DESC, id LIMIT ? OFFSET ?`,
		pageBans, page*pageBans)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	out := []BanVue{}
	for rows.Next() {
		l, err := scanBan(rows)
		if err != nil {
			return nil, 0, err
		}
		out = append(out, l.vue())
	}
	return out, total, rows.Err()
}
