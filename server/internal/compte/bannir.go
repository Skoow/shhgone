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
)

// Bannissement (décisions du propriétaire : D42-60 et D42-61, 2 décembre 2026 ; D42-167,
// 26 décembre), toujours décidé par une personne. Tout de suite : les salons du compte sont fermés et
// effacés, ses sessions et son entrée d'annuaire aussi, et le compte est bloqué (plus de session ni
// de salon). BlocageJours jours pleins plus tard, la passe quotidienne révoque ses pass et l'efface
// comme une suppression ; levé avant, il est rendu tel quel. Il reste une ligne bannis, désignée par
// un identifiant aléatoire de 8 octets (« B-XXXX-XXXX-XXXXX ») : le jour, le motif, le nombre de
// salons fermés, l'empreinte à clé du pseudo exact (D42-61 : lui seul reste indisponible, ses sosies
// redeviennent libres), h tant que le compte existe, et dans bannis_passkeys, pour chacune de ses
// passkeys, le SHA-256 de son identifiant, sa clé publique, son algorithme et son drapeau BE. Ce
// pseudo exact et ces passkeys sont refusés (inscription, changement de pseudo, invité de salon,
// ajout d'une passkey) tant que le bannissement n'est pas levé à la main ; à la connexion, une
// signature vérifiée de l'une d'elles reçoit ErrBanni (identifiant, motif, jour d'effacement : de
// quoi contester), jamais avant la vérification.
// Limites : une nouvelle passkey et un autre pseudo font un nouveau compte, sauf depuis un téléphone
// marqué (telephone.go) ; rien n'identifie un appareil (aucun traçage). Les partages de fichiers ne sont liés à aucun compte sur le serveur :
// ceux d'un banni finissent à leur échéance ou se détruisent lien par lien, et ses pass servent encore
// à partager jusqu'à l'effacement.

// BlocageJours : jours pleins entre un bannissement et l'effacement du compte.
const BlocageJours = 7

// ErrBanni : connexion à un compte banni, après vérification de la signature ou de la clé. Jeton
// (nul : bannissement du téléphone éteint) : pour marquer ce téléphone (MarquerTelephone).
type ErrBanni struct {
	BanVue
	Jeton [32]byte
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
	ID           string `json:"id"`
	Debut        string `json:"debut"`
	Motif        uint8  `json:"motif"`
	SalonsFermes int    `json:"salons_fermes"`
	Efface       string `json:"efface,omitempty"`
}

// Ban : résultat d'un bannissement. PassRattaches : pass du compte, révoqués à son effacement
// (décision du propriétaire du 6 décembre, campagne d'essais, n° 14 : affiché à l'exploitant).
type Ban struct {
	Vue           BanVue
	SalonsFermes  int
	PassRattaches int
}

// CompteVue : ce que le fondateur peut savoir d'un compte (créateur d'un salon signalé) :
// existe ou non (pour proposer « Bannir le créateur »). Ni ancienneté ni âge du compte
// (décision du propriétaire du 6 décembre, campagne d'essais, réponse finale sur ADMIN-3 : ils
// ne changeaient plus rien, D42-94). Rien qui le désigne. Un compte banni n'existe plus ici.
type CompteVue struct {
	Existe bool `json:"existe"`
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

// lireIDBan : forme exacte de idBan (minuscules acceptées) ; canonique (réencodé à l'identique).
func lireIDBan(s string) ([8]byte, bool) {
	var k [8]byte
	s = strings.ToUpper(s)
	if len(s) != 17 || s[:2] != "B-" || s[6] != '-' || s[11] != '-' {
		return k, false
	}
	b, err := crockford.DecodeString(s[2:6] + s[7:11] + s[12:])
	if err != nil || len(b) != 8 {
		return k, false
	}
	copy(k[:], b)
	return k, idBan(k) == s
}

func motifOK(m uint8) bool { return m >= 1 && m <= 10 }

// ligneBan : une ligne de bannis.
type ligneBan struct {
	id                   [8]byte
	debut, motif, fermes int64
	bloque               bool // compte pas encore effacé
}

func (l ligneBan) vue() BanVue {
	v := BanVue{ID: idBan(l.id), Debut: dateJour(l.debut), Motif: uint8(l.motif), SalonsFermes: int(l.fermes)}
	if l.bloque {
		v.Efface = dateJour(l.debut + (BlocageJours+1)*jourS)
	}
	return v
}

const colonnesBan = `id, debut_jour, motif, salons_fermes, h IS NOT NULL`

// nonBanni : condition SQL sur comptes, faux pour un compte bloqué.
const nonBanni = `NOT EXISTS (SELECT 1 FROM bannis WHERE bannis.h=comptes.h)`

type scanner interface{ Scan(...any) error }

func scanBan(r scanner) (ligneBan, error) {
	var l ligneBan
	var id []byte
	if err := r.Scan(&id, &l.debut, &l.motif, &l.fermes, &l.bloque); err != nil {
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
// une signature à la connexion (ConnexionFin), et son bannissement. Inconnue, ou gardée sans clé
// (ligne venue du schéma 8) : ErrIdentifiants, la réponse d'une passkey inconnue.
func (s *Service) passkeyBannie(credID []byte) (Passkey, *BanVue, error) {
	e := empreinteCred(credID)
	var p Passkey
	var id []byte
	var be, alg sql.NullInt64
	err := s.db.QueryRow(`SELECT id, cle_pub, alg, be FROM bannis_passkeys WHERE cred_e=?`, e[:]).Scan(&id, &p.ClePub, &alg, &be)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && (p.ClePub == nil || !alg.Valid || !be.Valid)) {
		return Passkey{}, nil, ErrIdentifiants
	}
	if err != nil {
		return Passkey{}, nil, err
	}
	l, err := scanBan(s.db.QueryRow(`SELECT `+colonnesBan+` FROM bannis WHERE id=?`, id))
	if err != nil {
		return Passkey{}, nil, err
	}
	p.CredID, p.Alg, p.BE = credID, alg.Int64, be.Int64 == 1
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

// Bannir (§13, §21.11) le compte h (trouvé par un lien de salon ou une ref de salon signalé) :
// motif 1 à 10 (catégorie de §21.10.1). D'abord ses salons vivants sont fermés et effacés (crochet du
// salon ; un échec arrête tout, l'action peut être refaite) ; puis, dans une transaction, la ligne
// bannis et ses passkeys sont écrites, et ses sessions, sa demande d'appareil et son entrée
// d'annuaire effacées ; une seconde passe ferme un salon dont la création avait lu le palier avant
// (comme Supprimer) ; WAL vidé. Compte inconnu ou déjà bloqué : ErrEtape. Au-delà de 20 par heure :
// ErrLimit.
func (s *Service) Bannir(h [16]byte, motif uint8) (Ban, error) {
	if !motifOK(motif) {
		return Ban{}, ErrRequete
	}
	now := s.now()
	if v, err := s.VueCompte(h); err != nil || !v.Existe {
		return Ban{}, cmp.Or(err, ErrEtape)
	}
	if !s.lim.AllowBannir() {
		return Ban{}, ErrLimit{heureSuivante(now)}
	}
	n := 0
	if s.fermerSalons != nil {
		var err error
		if n, err = s.fermerSalons(h); err != nil {
			return Ban{}, err
		}
	}
	l := ligneBan{debut: jourDe(now), motif: int64(motif), fermes: int64(n), bloque: true}
	rand.Read(l.id[:])
	nPass := 0
	var fermees [][32]byte
	err := s.tx(func(tx *sql.Tx) error {
		r, err := tx.Exec(`INSERT INTO bannis(id, debut_jour, motif, salons_fermes, p_exact, h)
			SELECT ?, ?, ?, ?, p_exact, h FROM comptes WHERE h=? AND `+nonBanni, l.id[:], l.debut, l.motif, l.fermes, h[:])
		if err != nil {
			return err
		}
		if k, err := r.RowsAffected(); err != nil || k == 0 {
			return cmp.Or(err, ErrEtape) // supprimé ou banni entre-temps
		}
		if err := bannirPasskeysTx(tx, h, l.id); err != nil {
			return err
		}
		if fermees, err = fermerSessionsTx(tx, h); err != nil {
			return err
		}
		for _, q := range []string{`DELETE FROM demandes_appareil WHERE h=?`, `DELETE FROM annuaire WHERE h=?`} {
			if _, err := tx.Exec(q, h[:]); err != nil {
				return err
			}
		}
		return tx.QueryRow(`SELECT count(*) FROM comptes_pass WHERE h=?`, h[:]).Scan(&nPass)
	})
	if err != nil {
		return Ban{}, err
	}
	for _, tv := range fermees {
		s.act.oublier(tv)
	}
	s.oublierDefisDe(h)
	// Seconde passe, le compte bloqué : une création finie après la première passe est fermée ;
	// une création qui lit le palier maintenant est refusée. Un échec ici ne lève pas le
	// bannissement : ces salons échoient (7 jours au plus).
	if s.fermerSalons != nil {
		if k, err := s.fermerSalons(h); err == nil && k > 0 {
			l.fermes += int64(k)
			s.db.Exec(`UPDATE bannis SET salons_fermes=? WHERE id=?`, l.fermes, l.id[:])
		}
	}
	s.vider()
	return Ban{Vue: l.vue(), SalonsFermes: int(l.fermes), PassRattaches: nPass}, nil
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
// encore bloqué : rendu tel quel, avec ses pass, sans ses salons ; déjà effacé : il ne revient pas.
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

// VueCompte : le compte h (créateur d'un salon signalé) existe-t-il encore ? Compte inconnu
// (supprimé, effacé) ou banni : Existe faux.
func (s *Service) VueCompte(h [16]byte) (CompteVue, error) {
	var un int
	err := s.db.QueryRow(`SELECT 1 FROM comptes WHERE h=? AND `+nonBanni, h[:]).Scan(&un)
	if errors.Is(err, sql.ErrNoRows) {
		return CompteVue{}, nil
	}
	if err != nil {
		return CompteVue{}, err
	}
	return CompteVue{Existe: true}, nil
}

// ListeBans : bannissements, du plus récent au plus ancien, 50 par page ; rend aussi le nombre
// total.
func (s *Service) ListeBans(page int) ([]BanVue, int, error) {
	if page < 0 || page > pagesMax {
		return nil, 0, ErrRequete
	}
	var total int
	if err := s.db.QueryRow(`SELECT count(*) FROM bannis`).Scan(&total); err != nil {
		return nil, 0, err
	}
	rows, err := s.db.Query(`SELECT `+colonnesBan+` FROM bannis ORDER BY debut_jour DESC, id LIMIT ? OFFSET ?`,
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
