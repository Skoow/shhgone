package boites

import (
	"cmp"
	"crypto/sha256"
	"database/sql"
	"encoding/binary"
	"errors"
	"strconv"

	"github.com/skoow/shhdrop/server/internal/store"
)

// Canaux (conception docs/conception/specs/2027-01-01-canaux-design.md ; formats : engine/salon/src/canal.rs). Un canal
// est une boîte dont les administrateurs déposent et que les autres membres lisent, sans acquittement. Le serveur garde
// des blocs scellés ou signés qu'il n'ouvre pas ; il tient les rôles, les numéros, les tailles et les nombres. Aucun
// membre n'apprend d'ici l'existence d'un autre : seuls les administrateurs lisent la liste, les demandes et les
// réponses.

const (
	// AbonnesMax, AdministrateursMax : membres d'un canal, administrateurs compris (D42-289).
	AbonnesMax         = 1000
	AdministrateursMax = 10
	// DemandesMax : demandes d'entrée en attente au plus ; JoursDemande : gardées ce nombre de jours.
	DemandesMax  = 200
	JoursDemande = 7
	// ClesPubliees : jours où la clé de publication d'un administrateur parti reste là : la vie d'une publication, plus
	// un.
	ClesPubliees = 8
	// clesCanalMax : clés de publication d'un canal, en tout : le fondateur et une suite de 64 étapes (ETAPES_MAX du
	// moteur).
	clesCanalMax = 65
	// TextesCanalMax : publications à juger gardées par canal.
	TextesCanalMax = 20
	tailleTexte    = 16384

	// ClesGardees : colis gardés d'un membre qui n'ouvre pas l'app.
	ClesGardees = 20

	tailleFicheCanal   = 254
	tailleRemise       = 1284
	tailleColis        = 1264
	tailleColisAdmin   = tailleColis + 33
	tailleReponses     = 4096
	tailleDemandeCanal = 12288
	tailleBlocCanal    = 4096
	maxBlocsCanal      = 8

	// Octets comptés sous le budget, par canal (avis et accueil), membre (fiche, clé de remise, réponses), colis et
	// demande.
	poidsCanal  = 2 * maxBlocsCanal * tailleBlocCanal
	poidsAbonne = tailleFicheCanal + tailleRemise + tailleReponses

	prefixeLien = "shhgone/v1/boite/lien"
)

// Lectures (0x14).
const (
	LireCanal = iota
	LireManquants
	LireFiches
	LireDemandes
	LireReponses
	LireRemises
)

// Pages : ce qui tient dans un message de 64 Kio.
var pages = map[byte]struct {
	requete string
	n       int
}{
	LireManquants: {`SELECT l, administre, remise FROM abonnes JOIN lecteurs USING(boite, l)
		WHERE boite=?1 AND l>?2 AND servi < (SELECT v FROM canaux WHERE boite=?1) ORDER BY l LIMIT ?3`, 48},
	LireFiches: {`SELECT l, administre, fiche FROM abonnes JOIN lecteurs USING(boite, l) WHERE boite=?1 AND l>?2
		UNION ALL SELECT l, 2, fiche FROM partis WHERE boite=?1 AND l>?2 ORDER BY l LIMIT ?3`, 200},
	LireDemandes: {`SELECT marque, l, demande FROM demandes_canal WHERE boite=?1 AND marque>?2 ORDER BY marque LIMIT ?3`, 5},
	LireReponses: {`SELECT marque, l, reponses FROM abonnes WHERE boite=?1 AND marque>?2 AND reponses IS NOT NULL ORDER BY marque LIMIT ?3`, 15},
	LireRemises: {`SELECT l, administre, remise FROM abonnes JOIN lecteurs USING(boite, l)
		WHERE boite=?1 AND (administre OR l=?2) ORDER BY l LIMIT ?3`, AdministrateursMax + 1},
}

// champs : lecture d'un corps de demande ; court : il manquait des octets, tout ce qui suit est vide.
type champs struct {
	b     []byte
	court bool
}

func (c *champs) pris(n int) []byte {
	if len(c.b) < n {
		c.court, c.b = true, nil
		return make([]byte, min(n, 32))
	}
	x := c.b[:n:n]
	c.b = c.b[n:]
	return x
}

func (c *champs) u8() byte      { return c.pris(1)[0] }
func (c *champs) u16() int      { return int(binary.BigEndian.Uint16(c.pris(2))) }
func (c *champs) u32() int64    { return int64(binary.BigEndian.Uint32(c.pris(4))) }
func (c *champs) u64() uint64   { return binary.BigEndian.Uint64(c.pris(8)) }
func (c *champs) cle() [32]byte { return [32]byte(c.pris(32)) }
func (c *champs) fini() bool    { return !c.court && len(c.b) == 0 }
func blocs(b []byte) bool {
	return len(b) > 0 && len(b)%tailleBlocCanal == 0 && len(b) <= maxBlocsCanal*tailleBlocCanal
}
func numeroRemise(r []byte) int64 { return int64(binary.BigEndian.Uint32(r[1216:])) }

// pose : membre ajouté (fiche et remise présentes) ou changé, et sa clé scellée (colis) sous la clé de remise numero.
type pose struct {
	l             [32]byte
	administre    bool
	fiche, remise []byte
	numero        int64
	colis         []byte
}

// Genres d'une pose.
const (
	poseAdministre = 1 << iota
	poseNouveau
	poseColis
)

func (c *champs) pose() (p pose, ok bool) {
	p.l = c.cle()
	g := c.u8()
	p.administre = g&poseAdministre != 0
	if g&poseNouveau != 0 {
		p.fiche, p.remise = c.pris(tailleFicheCanal), c.pris(tailleRemise)
	}
	if g&poseColis != 0 {
		p.numero = c.u32()
		if p.administre {
			p.colis = c.pris(tailleColisAdmin)
		} else {
			p.colis = c.pris(tailleColis)
		}
	}
	return p, !c.court && g < poseColis<<1
}

// changement : corps de 0x12 : n u64 ‖ v u64 ‖ longueur u16 ‖ avis ‖ r u8 ‖ r × empreinte ‖ p u8 ‖ p × pose ‖ c u8 ‖ c
// × clé de publication ‖ jeton « demande ». Les clés sont celles de tous les administrateurs, sans dire de qui : les
// apps ne montrent rien d'une autre.
type changement struct {
	n, v    uint64
	avis    []byte
	retires map[[32]byte]bool
	poses   []pose
	cles    [][32]byte
	jeton   []byte
}

func lireChangement(corps []byte) (x changement, ok bool) {
	c := champs{b: corps}
	x.n, x.v = c.u64(), c.u64()
	x.avis = c.pris(c.u16())
	x.retires = map[[32]byte]bool{}
	for range c.u8() {
		x.retires[c.cle()] = true
	}
	for range c.u8() {
		p, ok := c.pose()
		if !ok || x.retires[p.l] {
			return x, false
		}
		x.poses = append(x.poses, p)
	}
	n := int(c.u8())
	if n < 1 || n > AdministrateursMax {
		return x, false
	}
	for range n {
		x.cles = append(x.cles, c.cle())
	}
	x.jeton = c.b
	return x, !c.court && blocs(x.avis) && x.n <= EpoqueMax && x.v <= EpoqueMax
}

// ouvrirCanal : canal de a et numéro de sa clé. Refus : ErrBoite (dont un membre qui n'administre pas, si chef) ;
// ErrFermee.
func ouvrirCanal(q ligne, a Acces, chef bool) (x etat, n, v uint64, err error) {
	if x, err = ouvrirToute(q, a); err == nil && (!x.canal || chef && !x.administre) {
		err = ErrBoite
	}
	if err != nil {
		return x, 0, 0, err
	}
	err = q.QueryRow(`SELECT n, v FROM canaux WHERE boite=?`, x.id[:]).Scan(&n, &v)
	return x, n, v, err
}

// poidsCanaux : octets comptés des canaux et des liens de groupe où cond (sur la colonne boite) est vrai.
func poidsCanaux(q ligne, cond string, args ...any) (o int64, err error) {
	err = q.QueryRow(`SELECT (SELECT count(*) FROM canaux WHERE `+cond+`) * `+strconv.Itoa(poidsCanal)+`
		+ (SELECT count(*) FROM abonnes WHERE `+cond+`) * `+strconv.Itoa(poidsAbonne)+`
		+ (SELECT count(*) FROM partis WHERE `+cond+`) * `+strconv.Itoa(tailleFicheCanal)+`
		+ (SELECT count(*) FROM signales_canal WHERE texte IS NOT NULL AND `+cond+`) * `+strconv.Itoa(tailleTexte)+`
		+ (SELECT count(*) FROM colis WHERE `+cond+`) * `+strconv.Itoa(tailleColisAdmin)+`
		+ (SELECT count(*) FROM liens_poses WHERE `+cond+`) * `+strconv.Itoa(poidsLien)+`
		+ ((SELECT count(*) FROM demandes_canal WHERE `+cond+`) + (SELECT count(*) FROM demandes_groupe WHERE `+cond+`)) * `+strconv.Itoa(tailleDemandeCanal), args...).Scan(&o)
	return o, err
}

// peser : f dans une transaction ; les octets qu'elle ajoute au canal id sont pris sous le budget (ErrPleine), ceux
// qu'elle retire sont rendus.
func (s *Service) peser(id [16]byte, f func(tx *store.Tx) error) error {
	var pris int64
	err := s.tx(func(tx *store.Tx) error {
		avant, err := poidsCanaux(tx, `boite=?1`, id[:])
		if err != nil {
			return err
		}
		if err := f(tx); err != nil {
			return err
		}
		apres, err := poidsCanaux(tx, `boite=?1`, id[:])
		if err != nil {
			return err
		}
		if d := apres - avant; d > 0 && !s.reserver(d) {
			return ErrPleine
		} else {
			pris = d
		}
		return nil
	})
	if err != nil {
		s.octets.Add(-max(pris, 0))
		return err
	}
	if pris < 0 {
		s.efface(-pris)
	}
	return nil
}

// touche : une ligne exactement, sinon refus.
func touche(r sql.Result, err, refus error) error {
	if err != nil {
		return err
	}
	if n, err := r.RowsAffected(); err != nil || n != 1 {
		return cmp.Or(err, refus)
	}
	return nil
}

// ChangerCanal : avis suivant, avec les membres retirés, ajoutés ou changés. n : numéro de l'avis gardé, plus un (sinon
// ErrPerime : un autre administrateur est passé avant) ; v : numéro de la clé, le même ou le suivant, et alors tous les
// autres administrateurs la reçoivent ici. Ajouté : seulement qui a une demande en attente. Un administrateur qui n'en
// est plus : lien retiré. Canal absent, n = v = 1 : créé contre un jeton « demande », avec le demandeur seul. Refus de
// plus : ErrRequete (bornes, membre inconnu, demande absente) ; ErrPerime (colis scellé sous une clé de remise
// remplacée) ; ErrJeton ; ErrPleine.
func (s *Service) ChangerCanal(a Acces, corps []byte) ([16]byte, error) {
	x, ok := lireChangement(corps)
	_, id := deriver(a.Ecriture)
	if !ok || a.Membre == nil {
		return id, ErrRequete
	}
	var existe bool
	if err := s.lecture.QueryRow(`SELECT EXISTS(SELECT 1 FROM boites WHERE boite=?)`, id[:]).Scan(&existe); err != nil {
		return id, err
	}
	if !existe {
		return id, s.creerCanal(a, x)
	}
	return id, s.peser(id, func(tx *store.Tx) error { return s.changerCanal(tx, a, x) })
}

func (s *Service) creerCanal(a Acces, x changement) error {
	moi := lecteur(*a.Membre)
	if x.n != 1 || x.v != 1 || len(x.retires) > 0 || len(x.poses) != 1 {
		return ErrRequete
	}
	p := x.poses[0]
	if p.l != moi || !p.administre || p.fiche == nil || p.colis != nil {
		return ErrRequete
	}
	if err := s.depenser(x.jeton); err != nil {
		return err
	}
	v, id := deriver(a.Ecriture)
	j := s.jour()
	return s.peser(id, func(tx *store.Tx) error {
		r, err := tx.Exec(`INSERT OR IGNORE INTO boites(rowid, boite, v, cree, dernier, rang, trou, epoque, groupe, canal)
			VALUES(random(),?,?,?,?,0,0,0,1,1)`, id[:], v[:], j, j)
		if err := touche(r, err, ErrReessayer); err != nil {
			return err
		}
		if _, err := tx.Exec(`INSERT INTO canaux(rowid, boite, n, v, avis) VALUES(random(),?,1,1,?)`, id[:], x.avis); err != nil {
			return err
		}
		if err := s.inscrire(tx, id, x.cles); err != nil {
			return err
		}
		return ajouterMembre(tx, etat{id: id}, p, 1)
	})
}

// inscrire : cles sont les clés de publication en place ; les autres finissent aujourd'hui. Clé d'un autre canal, ou
// trop de clés : ErrRequete.
func (s *Service) inscrire(tx *store.Tx, id [16]byte, cles [][32]byte) error {
	if _, err := tx.Exec(`UPDATE cles_canal SET fin=? WHERE boite=? AND fin=0`, s.jour(), id[:]); err != nil {
		return err
	}
	for _, c := range cles {
		r, err := tx.Exec(`INSERT INTO cles_canal(cle, boite) VALUES(?,?)
			ON CONFLICT(cle) DO UPDATE SET fin=0 WHERE boite=excluded.boite`, c[:], id[:])
		if err := touche(r, err, ErrRequete); err != nil {
			return err
		}
	}
	var n int
	if err := tx.QueryRow(`SELECT count(*) FROM cles_canal WHERE boite=?`, id[:]).Scan(&n); err != nil {
		return err
	}
	if n > clesCanalMax {
		return ErrRequete
	}
	return nil
}

// publiable : dans un canal, seuls les administrateurs publient, et rien tant qu'il est suspendu (même refus : l'avis
// le dit).
func publiable(q ligne, x etat) error {
	if !x.administre {
		return ErrBoite
	}
	var suspendu bool
	err := q.QueryRow(`SELECT suspendu FROM canaux WHERE boite=?`, x.id[:]).Scan(&suspendu)
	if err == nil && suspendu {
		err = ErrBoite
	}
	return err
}

// ajouterMembre : ligne d'un membre, depuis le dernier rang : rien d'avant son entrée ne lui est donné.
func ajouterMembre(tx *store.Tx, x etat, p pose, servi uint64) error {
	r, err := tx.Exec(`INSERT OR IGNORE INTO lecteurs(boite, l, curseur, administre) VALUES(?,?,?,?)`, x.id[:], p.l[:], x.rang, p.administre)
	if err := touche(r, err, ErrRequete); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM partis WHERE boite=? AND l=?`, x.id[:], p.l[:]); err != nil {
		return err
	}
	_, err = tx.Exec(`INSERT INTO abonnes(rowid, boite, l, numero, servi, remise, fiche) VALUES(random(),?,?,?,?,?,?)`,
		x.id[:], p.l[:], numeroRemise(p.remise), servi, p.remise, p.fiche)
	return err
}

func (s *Service) changerCanal(tx *store.Tx, a Acces, c changement) error {
	x, n, v, err := ouvrirCanal(tx, a, true)
	if err != nil {
		return err
	}
	if c.n != n+1 {
		return ErrPerime
	}
	if c.v != v && c.v != v+1 {
		return ErrRequete
	}
	moi := lecteur(*a.Membre)
	perdu := false
	for l := range c.retires {
		r, err := tx.Exec(`DELETE FROM partis WHERE boite=? AND l=?`, x.id[:], l[:])
		if err != nil {
			return err
		}
		if parti, err := r.RowsAffected(); err != nil {
			return err
		} else if parti > 0 {
			continue
		}
		administre, err := role(tx, x.id, l)
		if err != nil {
			return err
		}
		perdu = perdu || administre
		if _, err := tx.Exec(`DELETE FROM lecteurs WHERE boite=? AND l=?`, x.id[:], l[:]); err != nil {
			return err
		}
	}
	for _, p := range c.poses {
		if p.fiche != nil {
			r, err := tx.Exec(`DELETE FROM demandes_canal WHERE boite=? AND l=?`, x.id[:], p.l[:])
			if err := touche(r, err, ErrRequete); err != nil {
				return err
			}
			if err := ajouterMembre(tx, x, p, 0); err != nil {
				return err
			}
		} else {
			administre, err := role(tx, x.id, p.l)
			if err != nil {
				return err
			}
			perdu = perdu || administre && !p.administre
			if _, err := tx.Exec(`UPDATE lecteurs SET administre=? WHERE boite=? AND l=?`, p.administre, x.id[:], p.l[:]); err != nil {
				return err
			}
		}
		if p.colis != nil {
			if la, err := remettre(tx, x.id, c.v, p); err != nil || !la {
				return cmp.Or(err, ErrPerime)
			}
		}
	}
	if c.v > v {
		if _, err := tx.Exec(`UPDATE abonnes SET servi=? WHERE boite=? AND l=?`, c.v, x.id[:], moi[:]); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM colis WHERE boite=? AND v<=?`, x.id[:], int64(c.v)-ClesGardees); err != nil {
			return err
		}
	}
	var membres, chefs, sans int
	if err := tx.QueryRow(`SELECT count(*), count(*) FILTER (WHERE administre), count(*) FILTER (WHERE administre AND servi<?2 AND l<>?3)
		FROM lecteurs JOIN abonnes USING(boite, l) WHERE boite=?1`, x.id[:], c.v, moi[:]).Scan(&membres, &chefs, &sans); err != nil {
		return err
	}
	if membres > AbonnesMax || chefs < 1 || chefs > AdministrateursMax || c.v > v && sans > 0 {
		return ErrRequete
	}
	if perdu {
		if _, err := tx.Exec(`UPDATE canaux SET lien=NULL, fin=0, accueil=NULL WHERE boite=?`, x.id[:]); err != nil {
			return err
		}
	}
	if err := s.inscrire(tx, x.id, c.cles); err != nil {
		return err
	}
	_, err = tx.Exec(`UPDATE canaux SET n=?, v=?, avis=? WHERE boite=?`, c.n, c.v, c.avis, x.id[:])
	return err
}

// role : le membre l administre ; absent : ErrRequete.
func role(tx *store.Tx, id [16]byte, l [32]byte) (administre bool, err error) {
	err = tx.QueryRow(`SELECT administre FROM lecteurs WHERE boite=? AND l=?`, id[:], l[:]).Scan(&administre)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrRequete
	}
	return administre, err
}

// remettre : la clé v scellée pour le membre de p ; faux : parti, autre rôle, ou clé de remise remplacée.
func remettre(tx *store.Tx, id [16]byte, v uint64, p pose) (bool, error) {
	r, err := tx.Exec(`UPDATE abonnes SET servi=?1 WHERE boite=?2 AND l=?3 AND numero=?4
		AND (SELECT administre FROM lecteurs WHERE boite=?2 AND l=?3)=?5`, v, id[:], p.l[:], p.numero, p.administre)
	if err != nil {
		return false, err
	}
	if n, err := r.RowsAffected(); err != nil || n == 0 {
		return false, err
	}
	_, err = tx.Exec(`INSERT INTO colis(rowid, boite, l, v, colis) VALUES(random(),?,?,?,?)
		ON CONFLICT(boite, l, v) DO UPDATE SET colis=excluded.colis`, id[:], p.l[:], v, p.colis)
	return true, err
}

// RemettreCles : v u64 ‖ k u8 ‖ k × pose (colis seuls), par un administrateur ; un colis qui ne vaut plus est passé,
// son membre reste parmi les manquants. Refus : ErrPerime (v n'est plus la clé en cours).
func (s *Service) RemettreCles(a Acces, corps []byte) error {
	c := champs{b: corps}
	voulu := c.u64()
	poses := make([]pose, c.u8())
	for i := range poses {
		var ok bool
		if poses[i], ok = c.pose(); !ok || poses[i].colis == nil || poses[i].fiche != nil {
			return ErrRequete
		}
	}
	if !c.fini() {
		return ErrRequete
	}
	_, id := deriver(a.Ecriture)
	return s.peser(id, func(tx *store.Tx) error {
		x, _, v, err := ouvrirCanal(tx, a, true)
		if err != nil {
			return err
		}
		if v != voulu {
			return ErrPerime
		}
		for _, p := range poses {
			if _, err := remettre(tx, x.id, v, p); err != nil {
				return err
			}
		}
		return nil
	})
}

// LireCanal : quoi u8, puis pour une page l'empreinte ou la marque (u64) après laquelle reprendre.
//   - LireCanal (tout membre) : n u64 ‖ v u64 ‖ numéro de remise u32 ‖ rôle u8 (1 : administrateur ; 2 : des
//     membres sont partis depuis l'avis ; 4 : suspendu) ‖ longueur u16 ‖ avis ‖ c u8 ‖ c × clé de publication ‖ pour un administrateur, clé du
//     serveur (1 216) ‖ ses colis : v u64 ‖ longueur u16 ‖ colis ;
//   - LireManquants, LireFiches (administrateur) : empreinte 32 ‖ administre u8 (2 : parti, à retirer de la liste) ‖ clé de remise, ou fiche ;
//   - LireRemises (administrateur) : de même, clés de remise des administrateurs et du membre de l'empreinte donnée : de quoi leur
//     sceller la clé qui change, ou le secret à qui devient administrateur ;
//   - LireDemandes, LireReponses (administrateur) : marque u64 ‖ empreinte 32 ‖ bloc.
func (s *Service) LireCanal(a Acces, corps []byte) ([]byte, error) {
	c := champs{b: corps}
	quoi := c.u8()
	var apres any
	switch quoi {
	case LireCanal:
	case LireManquants, LireFiches, LireRemises:
		l := c.cle()
		apres = l[:]
	default:
		apres = int64(min(c.u64(), EpoqueMax))
	}
	if !c.fini() || quoi > LireRemises {
		return nil, ErrRequete
	}
	x, n, v, err := ouvrirCanal(s.lecture, a, quoi != LireCanal)
	if err != nil {
		return nil, err
	}
	if quoi == LireCanal {
		return s.lireAvis(x, lecteur(*a.Membre), n, v)
	}
	p := pages[quoi]
	rows, err := s.lecture.Query(p.requete, x.id[:], apres, p.n)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []byte
	for rows.Next() {
		var l, bloc []byte
		if quoi <= LireFiches || quoi == LireRemises {
			var administre byte
			if err := rows.Scan(&l, &administre, &bloc); err != nil {
				return nil, err
			}
			out = append(append(append(out, l...), administre), bloc...)
			continue
		}
		var marque uint64
		if err := rows.Scan(&marque, &l, &bloc); err != nil {
			return nil, err
		}
		out = append(append(binary.BigEndian.AppendUint64(out, marque), l...), bloc...)
	}
	return out, rows.Err()
}

func (s *Service) lireAvis(x etat, moi [32]byte, n, v uint64) ([]byte, error) {
	var numero uint32
	var avis []byte
	if err := s.lecture.QueryRow(`SELECT numero, avis FROM abonnes JOIN canaux USING(boite) WHERE boite=? AND l=?`,
		x.id[:], moi[:]).Scan(&numero, &avis); err != nil {
		return nil, err
	}
	out := binary.BigEndian.AppendUint64(binary.BigEndian.AppendUint64(nil, n), v)
	out = binary.BigEndian.AppendUint32(out, numero)
	role := byte(0)
	if x.administre {
		if err := s.lecture.QueryRow(`SELECT 1 + 2*EXISTS(SELECT 1 FROM partis WHERE boite=?1) + 4*suspendu FROM canaux WHERE boite=?1`, x.id[:]).Scan(&role); err != nil {
			return nil, err
		}
	}
	out = append(binary.BigEndian.AppendUint16(append(out, role), uint16(len(avis))), avis...)
	var cles []byte
	if err := s.lecture.QueryRow(`SELECT coalesce(unhex(group_concat(hex(cle), '')), x'') FROM cles_canal WHERE boite=?`, x.id[:]).Scan(&cles); err != nil {
		return nil, err
	}
	out = append(append(out, byte(len(cles)/32)), cles...)
	if x.administre {
		out = append(out, s.cleAuteurs...)
	}
	rows, err := s.lecture.Query(`SELECT v, colis FROM colis WHERE boite=? AND l=? ORDER BY v`, x.id[:], moi[:])
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var v uint64
		var o []byte
		if err := rows.Scan(&v, &o); err != nil {
			return nil, err
		}
		out = binary.BigEndian.AppendUint16(binary.BigEndian.AppendUint64(out, v), uint16(len(o)))
		out = append(out, o...)
	}
	return out, rows.Err()
}

// PoserRemise : lu u64 ‖ clé publique de remise neuve, signée, numéro plus haut que le précédent (sinon ErrRequete). lu :
// dernière clé du canal prise par l'app ; une plus récente attend encore : ErrPerime, à lire d'abord. lu nul, nouveau
// téléphone : il n'ouvre pas ses colis, un administrateur lui remettra la clé en cours.
func (s *Service) PoserRemise(a Acces, corps []byte) error {
	c := champs{b: corps}
	lu, remise := c.u64(), c.pris(tailleRemise)
	if !c.fini() {
		return ErrRequete
	}
	_, id := deriver(a.Ecriture)
	return s.peser(id, func(tx *store.Tx) error {
		x, _, _, err := ouvrirCanal(tx, a, false)
		if err != nil {
			return err
		}
		moi := lecteur(*a.Membre)
		if lu > 0 {
			var attend bool
			if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM colis WHERE boite=? AND l=? AND v>?)`, x.id[:], moi[:], int64(min(lu, EpoqueMax))).Scan(&attend); err != nil || attend {
				return cmp.Or(err, ErrPerime)
			}
		}
		r, err := tx.Exec(`UPDATE abonnes SET remise=?1, numero=?2, servi=iif(?3, servi, 0) WHERE boite=?4 AND l=?5 AND numero<?2`,
			remise, numeroRemise(remise), lu > 0, x.id[:], moi[:])
		if err := touche(r, err, ErrRequete); err != nil {
			return err
		}
		_, err = tx.Exec(`DELETE FROM colis WHERE boite=? AND l=?`, x.id[:], moi[:])
		return err
	})
}

// marquer : marque suivante du canal.
func marquer(tx *store.Tx, id [16]byte) (m int64, err error) {
	err = tx.QueryRow(`UPDATE canaux SET marque=marque+1 WHERE boite=? RETURNING marque`, id[:]).Scan(&m)
	return m, err
}

// Repondre : réactions et votes du membre, en un seul bloc qui remplace le précédent.
func (s *Service) Repondre(a Acces, corps []byte) error {
	if len(corps) != tailleReponses {
		return ErrRequete
	}
	return s.tx(func(tx *store.Tx) error {
		x, _, _, err := ouvrirCanal(tx, a, false)
		if err != nil {
			return err
		}
		m, err := marquer(tx, x.id)
		if err != nil {
			return err
		}
		moi := lecteur(*a.Membre)
		_, err = tx.Exec(`UPDATE abonnes SET reponses=?, marque=?, jour=? WHERE boite=? AND l=?`, corps, m, s.jour(), x.id[:], moi[:])
		return err
	})
}

func empreinteLien(jeton [32]byte) [32]byte {
	return sha256.Sum256(append([]byte(prefixeLien), jeton[:]...))
}

// PoserLien : rien (lien retiré), ou empreinte du jeton du lien 32 ‖ fin u32 (heures depuis 1970 UTC, 0 : sans fin) ‖
// accueil ; un seul lien par canal.
func (s *Service) PoserLien(a Acces, corps []byte) error {
	var lien, accueil []byte
	var fin int64
	if len(corps) > 0 {
		c := champs{b: corps}
		lien, fin, accueil = c.pris(32), c.u32(), c.b
		if c.court || !blocs(accueil) || fin > 0 && fin <= s.heure() {
			return ErrRequete
		}
	}
	return s.tx(func(tx *store.Tx) error {
		x, _, _, err := ouvrirCanal(tx, a, true)
		if err != nil {
			return err
		}
		// Empreinte déjà prise par un autre canal : rien ne change.
		r, err := tx.Exec(`UPDATE OR IGNORE canaux SET lien=?, fin=?, accueil=? WHERE boite=?`, lien, fin, accueil, x.id[:])
		return touche(r, err, ErrRequete)
	})
}

func (s *Service) heure() int64 { return s.now().Unix() / heureS }

// parLien : canal d'un lien en cours.
func (s *Service) parLien(q ligne, jeton [32]byte) (id []byte, accueil []byte, err error) {
	h := empreinteLien(jeton)
	err = q.QueryRow(`SELECT boite, accueil FROM canaux WHERE lien=? AND (fin=0 OR fin>?)`, h[:], s.heure()).Scan(&id, &accueil)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrBoite
	}
	return id, accueil, err
}

// OuvrirLien : accueil scellé du canal, pour le jeton d'un lien.
func (s *Service) OuvrirLien(corps []byte) ([]byte, error) {
	if len(corps) != 32 {
		return nil, ErrRequete
	}
	_, accueil, err := s.parLien(s.lecture, [32]byte(corps))
	return accueil, err
}

// DemanderEntree : jeton du lien 32 ‖ empreinte du demandeur 32 ‖ demande scellée ‖ jeton « demande ». Refus : ErrBoite
// (lien inconnu, retiré ou fini) ; ErrRequete (déjà membre) ; ErrPleine (DemandesMax) ; ErrJeton.
func (s *Service) DemanderEntree(corps []byte) error {
	c := champs{b: corps}
	lien, l, demande := c.cle(), c.cle(), c.pris(tailleDemandeCanal)
	if c.court {
		return ErrRequete
	}
	var id []byte
	place := func(q ligne) (err error) {
		if id, _, err = s.parLien(q, lien); err != nil {
			return err
		}
		var membre bool
		var n int
		if err := q.QueryRow(`SELECT EXISTS(SELECT 1 FROM lecteurs WHERE boite=?1 AND l=?2), (SELECT count(*) FROM demandes_canal WHERE boite=?1 AND l<>?2)`,
			id, l[:]).Scan(&membre, &n); err != nil {
			return err
		}
		switch {
		case membre:
			return ErrRequete
		case n >= DemandesMax:
			return ErrPleine
		}
		return nil
	}
	if err := place(s.lecture); err != nil {
		return err
	}
	if err := s.depenser(c.b); err != nil {
		return err
	}
	return s.peser([16]byte(id), func(tx *store.Tx) error {
		if err := place(tx); err != nil {
			return err
		}
		m, err := marquer(tx, [16]byte(id))
		if err != nil {
			return err
		}
		_, err = tx.Exec(`INSERT INTO demandes_canal(rowid, boite, l, marque, jour, demande) VALUES(random(),?,?,?,?,?)
			ON CONFLICT(boite, l) DO UPDATE SET marque=excluded.marque, jour=excluded.jour, demande=excluded.demande`, id, l[:], m, s.jour(), demande)
		return err
	})
}

// RefuserDemande : demande de l'empreinte corps effacée par un administrateur ; absente : rien.
func (s *Service) RefuserDemande(a Acces, corps []byte) error {
	if len(corps) != 32 {
		return ErrRequete
	}
	_, id := deriver(a.Ecriture)
	return s.peser(id, func(tx *store.Tx) error {
		x, _, _, err := ouvrirCanal(tx, a, true)
		if err != nil {
			return err
		}
		_, err = tx.Exec(`DELETE FROM demandes_canal WHERE boite=? AND l=?`, x.id[:], corps)
		return err
	})
}

// QuitterCanal : le membre s'efface, avec ses colis et ses réponses ; sa fiche scellée attend l'avis suivant (partis).
// D'un administrateur : lien retiré, et corps est sa clé de publication, qui finit aujourd'hui ; le dernier ferme le
// canal ou en nomme un autre (ErrRequete). Une app qui donne la clé d'un autre : l'avis suivant la rétablit.
func (s *Service) QuitterCanal(a Acces, corps []byte) error {
	_, id := deriver(a.Ecriture)
	return s.peser(id, func(tx *store.Tx) error {
		x, _, _, err := ouvrirCanal(tx, a, false)
		if err != nil {
			return err
		}
		if x.administre {
			r, err := tx.Exec(`UPDATE canaux SET lien=NULL, fin=0, accueil=NULL WHERE boite=?1
				AND (SELECT count(*) FROM lecteurs WHERE boite=?1 AND administre) > 1`, x.id[:])
			if err := touche(r, err, ErrRequete); err != nil {
				return err
			}
			r, err = tx.Exec(`UPDATE cles_canal SET fin=? WHERE boite=? AND cle=? AND fin=0`, s.jour(), x.id[:], corps)
			if err := touche(r, err, ErrRequete); err != nil {
				return err
			}
		}
		moi := lecteur(*a.Membre)
		if _, err := tx.Exec(`INSERT INTO partis(rowid, boite, l, fiche) SELECT random(), boite, l, fiche FROM abonnes WHERE boite=? AND l=?`, x.id[:], moi[:]); err != nil {
			return err
		}
		_, err = tx.Exec(`DELETE FROM lecteurs WHERE boite=? AND l=?`, x.id[:], moi[:])
		return err
	})
}

// fermerCanal : tout ce que la boîte fermée gardait comme canal, ou pour les liens d'un groupe ; rend les octets
// comptés. Les lecteurs restent (Fermer).
func fermerCanal(tx *store.Tx, id [16]byte) (int64, error) {
	o, err := poidsCanaux(tx, `boite=?1`, id[:])
	if err != nil || o == 0 {
		return 0, err
	}
	for _, t := range []string{"abonnes", "canaux", "liens_poses", "liens_groupe"} { // colis et demandes suivent
		if _, err := tx.Exec(`DELETE FROM `+t+` WHERE boite=?`, id[:]); err != nil {
			return 0, err
		}
	}
	return o, nil
}

// purgerCanaux : demandes et réponses de JoursDemande jours, clés de publication finies depuis ClesPubliees jours,
// liens finis.
func (s *Service) purgerCanaux(j int64) error {
	var n, groupes int64
	err := s.tx(func(tx *store.Tx) error {
		r, err := tx.Exec(`DELETE FROM demandes_canal WHERE jour<=?`, j-JoursDemande)
		if err != nil {
			return err
		}
		if n, err = r.RowsAffected(); err != nil {
			return err
		}
		if groupes, err = purgerLiensGroupe(tx, j, s.heure()); err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE abonnes SET reponses=NULL WHERE reponses IS NOT NULL AND jour<=?`, j-JoursDemande); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM cles_canal WHERE fin>0 AND fin<=?`, j-ClesPubliees); err != nil {
			return err
		}
		_, err = tx.Exec(`UPDATE canaux SET lien=NULL, fin=0, accueil=NULL WHERE fin BETWEEN 1 AND ?`, s.heure())
		return err
	})
	if err != nil {
		return err
	}
	s.octets.Add(-n*tailleDemandeCanal - groupes)
	return nil
}

// canal : 0x12 à 0x1B ; le lien d'un groupe ne dépend pas de l'ouverture des canaux.
func (c *connexion) canal(d Demande, lim Limites) int {
	permis := lim.Point
	if d.Type == DemDemanderEntree {
		permis = lim.Jeton
	}
	if !permis() {
		return c.repondre(EnrRefusDe(d.Id, RefusLimite))
	}
	rendre := func() {}
	if d.Type != DemLireCanal && d.Type != DemOuvrirLien {
		var ok bool
		if rendre, ok = lim.Octets(len(d.Corps)); !ok {
			return c.repondre(EnrRefusDe(d.Id, RefusPleine))
		}
	}
	if d.Type == DemRepondre || d.Type == DemPoserRemise {
		r, ok := lim.Message(seauMembre(lecteur(*d.Membre)))
		if !ok {
			rendre()
			return c.repondre(EnrRefusDe(d.Id, RefusLimite))
		}
		octets := rendre
		rendre = func() { r(); octets() }
	}
	donnees, err := c.s.lienDeGroupe(d, lim.Humain)
	if errors.Is(err, ErrBoite) {
		if donnees, err = nil, ErrRequete; lim.Canaux {
			donnees, err = c.s.demandeCanal(d)
		}
	}
	if err != nil {
		rendre()
		return c.refuser(d.Id, err, RefusRequete)
	}
	if !c.mettre(EnrResultatDe(d.Id, donnees)) {
		return c.repondre(EnrRefusDe(d.Id, RefusLimite))
	}
	return 0
}

func (s *Service) demandeCanal(d Demande) ([]byte, error) {
	a := d.acces()
	switch d.Type {
	case DemChangerCanal:
		// Un changement mal formé ne retire personne : il est refusé avant que les connexions soient regardées.
		x, _ := lireChangement(d.Corps)
		id, err := s.changerPrevenir(a.Ecriture, func() error { _, err := s.ChangerCanal(a, d.Corps); return err },
			func(l [32]byte) bool { return !x.retires[l] })
		return id[:], err
	case DemRemettreCles:
		return nil, s.RemettreCles(a, d.Corps)
	case DemLireCanal:
		return s.LireCanal(a, d.Corps)
	case DemPoserRemise:
		return nil, s.PoserRemise(a, d.Corps)
	case DemRepondre:
		return nil, s.Repondre(a, d.Corps)
	case DemPoserLien:
		return nil, s.PoserLien(a, d.Corps)
	case DemRefuserDemande:
		return nil, s.RefuserDemande(a, d.Corps)
	case DemQuitterCanal:
		moi := lecteur(*a.Membre)
		_, err := s.changerPrevenir(a.Ecriture, func() error { return s.QuitterCanal(a, d.Corps) }, func(l [32]byte) bool { return l != moi })
		return nil, err
	case DemOuvrirLien:
		return s.OuvrirLien(d.Corps)
	default:
		return nil, s.DemanderEntree(d.Corps)
	}
}
