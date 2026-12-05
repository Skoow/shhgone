package compte

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base32"
	"errors"
	"strings"
)

// Bannissement définitif (décisions du propriétaire du 2 décembre 2026, D42-60 ; avant : 30
// jours, 1 an ou 3 ans, suspension, échéance, et le compte banni gardé). Bannir efface tout de
// suite tout ce qui est lié au compte : ses salons (fermés, conversation, pièces et reprise
// effacées, connexions coupées), puis le compte lui-même (coffres, enveloppes, passkeys,
// sessions, v_r, Env_r : comme une suppression). Rien n'est gardé pour une enquête : le serveur
// ne peut rien lire. Il ne reste qu'une ligne bannis minimale, désignée devant le fondateur par
// un identifiant aléatoire de 8 octets (« B-XXXX-XXXX-XXXXX ») : le jour, le motif, le nombre de
// salons fermés, l'empreinte à clé du pseudo exact (D42-61 : ce pseudo exact, casse comprise,
// reste indisponible ; ses sosies redeviennent libres), et dans bannis_passkeys, pour chacune de
// ses passkeys, le SHA-256 de son identifiant, sa clé publique, son algorithme et son drapeau BE.
// Aucun h, aucune identité. Ce pseudo exact et ces passkeys sont refusés (inscription,
// changement de pseudo, invité de salon, ajout d'une passkey) tant que le bannissement n'est pas
// levé à la main ; à la connexion, une signature vérifiée de l'une d'elles reçoit ErrBanni
// (message clair au banni, D42-61), jamais avant la vérification. Les pass payés rattachés au
// compte (comptes_pass, D42-61) sont révoqués avant l'effacement du compte.
// Limite : une nouvelle passkey et un autre pseudo font un nouveau compte ; rien n'identifie un
// appareil (aucun traçage). Les partages de fichiers ne sont liés à aucun compte sur le serveur :
// ceux d'un banni finissent à leur échéance ou se détruisent lien par lien.

// pageBans : lignes par page de la liste (§21.14.4) ; pagesMax borne le décalage demandé.
const (
	pageBans = 50
	pagesMax = 100000
)

// BanVue : un bannissement tel que le fondateur le voit. Debut : jour du bannissement
// (« 2029-11-14 »).
type BanVue struct {
	ID           string `json:"id"`
	Debut        string `json:"debut"`
	Motif        uint8  `json:"motif"`
	SalonsFermes int    `json:"salons_fermes"`
}

// Ban : résultat d'un bannissement (salons fermés, compte effacé). PassRevoques : pass encore
// actifs rattachés au compte et révoqués par ce bannissement (décision du propriétaire du
// 6 décembre, campagne d'essais, n° 14 : affiché à l'exploitant).
type Ban struct {
	Vue          BanVue
	SalonsFermes int
	PassRevoques int
}

// CompteVue : ce que le fondateur peut savoir d'un compte (créateur d'un salon signalé) :
// existe, ancienneté en jours (plus de palier « neuf » ni « confirmé », D42-94). Rien qui le
// désigne. Un compte banni n'existe plus.
type CompteVue struct {
	Existe          bool `json:"existe"`
	AncienneteJours int  `json:"anciennete_jours"`
	// AgeJours : jours depuis la création du compte (cree_jour), que le signalement ne touche
	// pas : distingue un vieux compte d'un compte jetable alors que l'ancienneté vient d'être
	// remise à zéro par ce signalement (campagne d'essais du 6 décembre, ADMIN-3).
	AgeJours int `json:"age_jours"`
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
}

func (l ligneBan) vue() BanVue {
	return BanVue{ID: idBan(l.id), Debut: dateJour(l.debut), Motif: uint8(l.motif), SalonsFermes: int(l.fermes)}
}

const colonnesBan = `id, debut_jour, motif, salons_fermes`

type scanner interface{ Scan(...any) error }

func scanBan(r scanner) (ligneBan, error) {
	var l ligneBan
	var id []byte
	if err := r.Scan(&id, &l.debut, &l.motif, &l.fermes); err != nil {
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

// passkeyBannie : la passkey bannie credID, avec sa clé publique, pour vérifier une signature à
// la connexion (ConnexionFin). Inconnue, ou gardée sans clé (ligne venue du schéma 8) :
// ErrIdentifiants, la réponse d'une passkey inconnue.
func (s *Service) passkeyBannie(credID []byte) (Passkey, error) {
	e := empreinteCred(credID)
	var p Passkey
	var be sql.NullInt64
	var alg sql.NullInt64
	err := s.db.QueryRow(`SELECT cle_pub, alg, be FROM bannis_passkeys WHERE cred_e=?`, e[:]).Scan(&p.ClePub, &alg, &be)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && (p.ClePub == nil || !alg.Valid || !be.Valid)) {
		return Passkey{}, ErrIdentifiants
	}
	if err != nil {
		return Passkey{}, err
	}
	p.CredID, p.Alg, p.BE = credID, alg.Int64, be.Int64 == 1
	return p, nil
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

// Bannir (§13, §21.11) le compte h (trouvé par un lien de salon ou une ref de salon signalé),
// pour toujours : motif 1 à 10 (catégorie de §21.10.1). D'abord ses salons vivants sont fermés et
// effacés (crochet du salon ; un échec arrête tout, le compte reste et l'action peut être
// refaite) ; puis les pass rattachés au compte sont révoqués (crochet du paiement ; un échec
// arrête tout de même) ; puis, dans une transaction, la ligne bannis (jour, motif, pseudo exact)
// et ses passkeys (empreinte de l'identifiant, clé publique, algorithme, BE) sont écrites, et le compte est effacé (passkeys, enveloppes,
// sessions par cascade) ; une seconde passe ferme un salon dont la création avait lu le palier
// avant l'effacement (comme Supprimer) ; WAL vidé. Compte inconnu : ErrEtape. Au-delà de 20 par
// heure : ErrLimit.
func (s *Service) Bannir(h [16]byte, motif uint8) (Ban, error) {
	if !motifOK(motif) {
		return Ban{}, ErrRequete
	}
	now := s.now()
	var x int
	if err := s.db.QueryRow(`SELECT 1 FROM comptes WHERE h=?`, h[:]).Scan(&x); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return Ban{}, ErrEtape
		}
		return Ban{}, err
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
	nPass, err := s.revoquerPassDe(h)
	if err != nil {
		return Ban{}, err
	}
	var l ligneBan
	var fermees [][32]byte
	err = s.tx(func(tx *sql.Tx) error {
		var px []byte
		if err := tx.QueryRow(`SELECT p_exact FROM comptes WHERE h=?`, h[:]).Scan(&px); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return ErrEtape // supprimé entre-temps
			}
			return err
		}
		rand.Read(l.id[:])
		l.debut, l.motif, l.fermes = jourDe(now), int64(motif), int64(n)
		if _, err := tx.Exec(`INSERT INTO bannis(id, debut_jour, motif, salons_fermes, p_exact) VALUES(?,?,?,?,?)`,
			l.id[:], l.debut, l.motif, l.fermes, px); err != nil {
			return err
		}
		if err := bannirPasskeysTx(tx, h, l.id); err != nil {
			return err
		}
		var err error
		if fermees, err = fermerSessionsTx(tx, h, nil); err != nil {
			return err
		}
		_, err = tx.Exec(`DELETE FROM comptes WHERE h=?`, h[:])
		return err
	})
	if err != nil {
		return Ban{}, err
	}
	for _, tv := range fermees {
		s.act.oublier(tv)
	}
	s.oublierDefisDe(h)
	// Seconde passe, le compte effacé : une création finie après la première passe est fermée ;
	// une création qui lit le palier maintenant est refusée (compte inconnu). Un échec ici ne
	// rend pas le compte : ces salons échoient (24 h au plus).
	if s.fermerSalons != nil {
		if k, err := s.fermerSalons(h); err == nil && k > 0 {
			l.fermes += int64(k)
			s.db.Exec(`UPDATE bannis SET salons_fermes=? WHERE id=?`, l.fermes, l.id[:])
		}
	}
	s.vider()
	return Ban{Vue: l.vue(), SalonsFermes: int(l.fermes), PassRevoques: nPass}, nil
}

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

// LeverBan (§21.11) : le bannissement id (« B-… ») est levé, pour corriger une erreur : ligne et
// passkeys bannies effacées ; le pseudo exact et les passkeys redeviennent disponibles. Les pass
// révoqués au bannissement ne sont pas rendus (shhdrop admin paiement, ou accès offert). Le
// compte, lui, a été effacé au bannissement : il n'est pas rendu. Rend l'état d'avant.
// Identifiant mal formé : ErrRequete ; inconnu : ErrEtape. Dans la même limite que bannir
// (20 par heure) : sans elle, un jeton d'administration volé levait tous les bannissements un
// par un.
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
		_, err = tx.Exec(`DELETE FROM bannis WHERE id=?`, k[:])
		return err
	})
	if err != nil {
		return BanVue{}, err
	}
	s.vider()
	return avant, nil
}

// VueCompte : ancienneté du compte h (créateur d'un salon signalé) ; compte inconnu
// (supprimé, effacé ou banni) : Existe faux.
func (s *Service) VueCompte(h [16]byte) (CompteVue, error) {
	now := s.now()
	var des, cree int64
	err := s.db.QueryRow(`SELECT compte_des, cree_jour FROM comptes WHERE h=?`, h[:]).Scan(&des, &cree)
	if errors.Is(err, sql.ErrNoRows) {
		return CompteVue{}, nil
	}
	if err != nil {
		return CompteVue{}, err
	}
	return CompteVue{Existe: true, AncienneteJours: int((jourDe(now) - des) / jourS), AgeJours: int((jourDe(now) - cree) / jourS)}, nil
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

// RendreAnciennete (signalement abusif, §13, §21.14.3) : compte_des = cree_jour. Compte
// inconnu : ErrEtape.
func (s *Service) RendreAnciennete(h [16]byte) error {
	r, err := s.db.Exec(`UPDATE comptes SET compte_des=cree_jour WHERE h=?`, h[:])
	if err != nil {
		return err
	}
	if n, _ := r.RowsAffected(); n == 0 {
		return ErrEtape
	}
	return nil
}
