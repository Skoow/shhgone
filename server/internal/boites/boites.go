// Package boites : boîtes de conversation de la messagerie (conception docs/conception/specs/
// 2026-12-14-messagerie-design.md §7). Une boîte par conversation, auto-certifiée : le serveur tire v et l'identifiant
// du jeton d'écriture (Acces : ce qu'il faut de plus dans un groupe), garde les trames SHC4 telles que reçues, par
// rang, jusqu'à ce que tous les lecteurs les aient acquittées ou au 7e jour, et le dernier point de reprise scellé. Il
// ne reçoit que le jeton d'écriture, des jetons de lecture et des octets scellés ; il ne garde ni l'un ni les autres en
// clair.
package boites

import (
	"cmp"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/binary"
	"errors"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/privacypass"
	"github.com/skoow/shhdrop/server/internal/store"
)

const (
	// TaillePoint : point de reprise scellé (« SHP1 » ‖ époque u64 ‖ …), octets exacts.
	TaillePoint = 65536
	// EpoqueMax : plus haute époque d'un point (entier exact en JavaScript).
	EpoqueMax = 1 << 53
	// MaxDepot : trames d'un dépôt au plus (un Commit découpé arrive d'un bloc).
	MaxDepot = 16
	// MaxTrames : trames gardées par boîte au plus (au-delà ErrPleine) : ≈ 26 Mo en attente par
	// conversation (multiple de MaxDepot).
	MaxTrames = 6288
	// MaxLecteurs : lecteurs d'une boîte au plus.
	MaxLecteurs = 200
	// PartMessagerie : la messagerie garde au plus SHH_STORAGE_MAX / PartMessagerie octets (20 %).
	PartMessagerie = 5

	// MorceauxPoint : morceaux d'un point au plus (1 Mio : groupe de 200 membres, 557 536 octets).
	MorceauxPoint = 16

	marquePoint    = "SHP1"
	marqueMorceau  = "SHP2"
	prefixeVerif   = "shhgone/v1/boite/verif"
	prefixeBoite   = "shhgone/v1/boite/id"
	prefixeLecteur = "shhgone/v1/boite/lecteur"

	jourS = 86400
)

// Erreurs (traduites en codes par l'API).
var (
	ErrRequete = compte.ErrRequete
	// ErrBoite : boîte inconnue, jeton d'écriture faux ou lecteur inconnu (une seule erreur).
	ErrBoite = errors.New("boite_inconnue")
	// ErrPleine : MaxTrames gardées, ou budget de la messagerie atteint ; le message reste « pas
	// encore remis » et repart plus tard.
	ErrPleine = errors.New("boite_pleine")
	// ErrDemandes : trop de demandes d'entrée attendent déjà dans ce groupe ; réessayer plus tard.
	ErrDemandes = errors.New("trop_demandes")
	// ErrPerime : point d'une époque inférieure ou égale à celle du point gardé, ou liste d'une époque
	// inférieure à celle de la dernière liste.
	ErrPerime = errors.New("point_perime")
	// ErrPasDePoint : boîte connue, aucun point posé encore (à relire plus tard, pas perdue).
	ErrPasDePoint = errors.New("no_point")
	// ErrJeton : jeton « demande » refusé par depenser (annuaire.ErrJeton).
	ErrJeton = privacypass.ErrJeton
	// ErrFermee : boîte fermée par un de ses lecteurs (Fermer), définitif.
	ErrFermee = errors.New("boite_fermee")
	// ErrReessayer : boîte effacée par la purge pendant Creer ; rien n'est créé, à refaire.
	ErrReessayer = compte.ErrBusy
)

// crochetCreer : tests seulement (purge entre la vérification de Creer et sa transaction) ; nil
// en production.
var crochetCreer func()

// Trame : une trame gardée et son rang.
type Trame struct {
	Rang  uint64
	Trame []byte
}

// Service : boîtes sur messagerie.db ; depenser dépense un jeton « demande » de l'annuaire
// (annuaire.Service.DepenserJeton) ; now : horloge (injectée par les tests).
type Service struct {
	db       *sql.DB
	base     [16]byte       // identifiant de la base (EnrBase)
	lots     *store.Lots    // toutes les écritures
	lecture  *store.Lecture // toutes les lectures hors d'une écriture
	depenser func(jeton []byte) error
	now      func() time.Time
	// budget : octets gardés au plus ; octets : ceux des trames et points × TaillePoint
	// gardés, réservés avant chaque écriture qui en ajoute (reserver).
	budget int64
	octets atomic.Int64
	depots atomic.Int64  // dépôts rangés depuis le démarrage (Depots)
	pannes atomic.Int64  // connexions fermées en CodeInterne (Pannes)
	vidage *store.Vidage // WAL de messagerie.db, après chaque effacement (nil : aucun)
	// Connexions des boîtes (connexion.go, relais.go).
	tranches [nbTranches]tranche
	cmu      sync.Mutex
	conns    map[*connexion]struct{}
	passes   map[[32]byte]*connexion // SHA-256 des laissez-passer présentés, tant que leur connexion vit
	ferme    bool
	// memoire : octets en attente d'écriture de toutes les connexions ; memoireMax : leur budget.
	memoire    atomic.Int64
	memoireMax int64
	fic        fichiers
	cleAuteurs []byte // OuvrirAuteurs
}

// NewService : octets gardés lus dans messagerie.db ; rien n'est écrit. budget : octets de
// trames et de points gardés au plus (au-delà, ErrPleine) ; memoire : octets en attente d'écriture
// au plus, toutes connexions confondues (connexion.go).
func NewService(db *sql.DB, depenser func(jeton []byte) error, now func() time.Time, budget, memoire int64, vidage *store.Vidage) (*Service, error) {
	lecture, err := store.NewLecture(db)
	if err != nil {
		return nil, err
	}
	s := &Service{db: db, lots: store.NewLots(db), lecture: lecture, depenser: depenser, now: now, budget: budget, memoireMax: memoire, vidage: vidage, conns: map[*connexion]struct{}{}, passes: map[[32]byte]*connexion{},
		fic: fichiers{vifs: map[[16]byte]*vif{}}}
	var o int64
	var base []byte
	if err := db.QueryRow(`SELECT (SELECT id FROM base), (SELECT coalesce(sum(length(trame)), 0) FROM trames) + (SELECT count(*) FROM morceaux_point) * ?`,
		TaillePoint).Scan(&base, &o); err != nil {
		lecture.Close()
		return nil, err
	}
	copy(s.base[:], base)
	canaux, err := poidsCanaux(lecture, `1`)
	if err != nil {
		lecture.Close()
		return nil, err
	}
	s.octets.Store(o + canaux)
	return s, nil
}

// Close : connexions de lecture fermées ; avant la fermeture de la base.
func (s *Service) Close() error { return s.lecture.Close() }

// Octets : octets de trames et de points gardés (SHH_STORAGE_MAX).
func (s *Service) Octets() int64 { return s.octets.Load() }

// Depots : dépôts rangés depuis le démarrage, renvois non comptés ; le serveur ne sait pas ce qu'ils
// contiennent.
func (s *Service) Depots() int64 { return s.depots.Load() }

// Pannes : connexions coupées par une erreur du serveur (CodeInterne) depuis le démarrage.
func (s *Service) Pannes() int64 { return s.pannes.Load() }

// Budget : octets de messages gardés au plus ; au-delà, ErrPleine.
func (s *Service) Budget() int64 { return s.budget }

// Place : octets tenus sous SHH_STORAGE_MAX : le budget entier des messages, même vide (sinon les fichiers prendraient
// la place qu'il peut encore remplir), ou ses octets s'ils le dépassent (budget abaissé depuis le dernier démarrage) ;
// plus les fichiers gardés, hors de ce budget.
func (s *Service) Place() int64 { return max(s.budget, s.octets.Load()) + s.OctetsFichiers() }

// reserver : n octets de plus s'ils tiennent dans le budget.
func (s *Service) reserver(n int64) bool {
	if s.octets.Add(n) > s.budget {
		s.octets.Add(-n)
		return false
	}
	return true
}

// deriver : v = SHA-256(« …/verif » ‖ ecriture), boite = SHA-256(« …/id » ‖ v)[:16].
func deriver(e [32]byte) (v [32]byte, id [16]byte) {
	v = sha256.Sum256(append([]byte(prefixeVerif), e[:]...))
	h := sha256.Sum256(append([]byte(prefixeBoite), v[:]...))
	return v, [16]byte(h[:16])
}

// lecteur : empreinte gardée d'un jeton de lecture, SHA-256(« …/lecteur » ‖ jeton).
func lecteur(j [32]byte) [32]byte { return sha256.Sum256(append([]byte(prefixeLecteur), j[:]...)) }

// verifie : err d'une lecture de v gardé ; boîte absente ou v différent : ErrBoite.
func verifie(v [32]byte, garde []byte, err error) error {
	if errors.Is(err, sql.ErrNoRows) || err == nil && subtle.ConstantTimeCompare(v[:], garde) != 1 {
		return ErrBoite
	}
	return err
}

// Acces : jeton d'écriture d'une boîte, connu de toute la conversation, et pour une boîte de groupe le
// jeton du membre qui demande, connu de lui seul (conception 2026-12-31-boites-de-groupe-design.md) : le
// premier désigne la boîte, le second seul y donne un droit.
type Acces struct {
	Ecriture [32]byte
	Membre   *[32]byte
}

// Membre d'un groupe : empreinte de son jeton (lecteur), et s'il administre.
type Membre struct {
	L          [32]byte
	Administre bool
}

// etat d'une boîte, lu avec le droit de qui demande.
type etat struct {
	id           [16]byte
	rang, epoque int64
	fort         bool  // point gardé posé par un administrateur
	groupe       int64 // 0 : à deux ; sinon époque de la dernière liste, plus un
	administre   bool
	canal        bool
}

type ligne interface {
	QueryRow(string, ...any) *sql.Row
}

// ouvrir : boîte de a, lue par q, qui n'est pas un canal. Refus, avec la même erreur : boîte inconnue, membre absent de
// la liste du groupe, boîte à deux demandée au nom d'un membre (ErrBoite) ; puis ErrFermee.
func ouvrir(q ligne, a Acces) (etat, error) {
	x, err := ouvrirToute(q, a)
	if x.canal {
		return x, ErrBoite
	}
	return x, err
}

// ouvrirToute : ouvrir, canal compris.
func ouvrirToute(q ligne, a Acces) (etat, error) {
	v, id := deriver(a.Ecriture)
	x := etat{id: id}
	var l any
	if a.Membre != nil {
		h := lecteur(*a.Membre)
		l = h[:]
	}
	var g []byte
	var fermee bool
	var droit sql.NullBool
	err := q.QueryRow(`SELECT v, rang, epoque, point_administre, fermee, groupe, canal, (SELECT administre FROM lecteurs l WHERE l.boite=b.boite AND l.l=?2)
		FROM boites b WHERE boite=?1`, id[:], l).Scan(&g, &x.rang, &x.epoque, &x.fort, &fermee, &x.groupe, &x.canal, &droit)
	if err := verifie(v, g, err); err != nil {
		return x, err
	}
	if (x.groupe > 0) != (a.Membre != nil) || x.groupe > 0 && !droit.Valid {
		return x, ErrBoite
	}
	x.administre = droit.Bool
	if fermee {
		return x, ErrFermee
	}
	return x, nil
}

func (s *Service) jour() int64 { return s.now().Unix() / jourS }

func (s *Service) tx(f func(*store.Tx) error) error { return s.lots.Tx(f) }

// Creer : boîte du jeton d'écriture e avec les lecteurs ls (leurs jetons de lecture, dont seule
// l'empreinte est gardée), contre un jeton « demande » dépensé avant la création (bases distinctes :
// une création ratée après la dépense perd le jeton). Boîte existante : lecteurs remplacés,
// jeton ni lu ni dépensé ; un lecteur gardé garde son curseur, un nouveau part du dernier rang. Refus : 0 ou plus de
// MaxLecteurs lecteurs (ErrRequete) ; erreur de depenser ; boîte vue puis effacée par la purge
// avant la transaction (ErrReessayer : jamais recréée sans jeton) ; boîte fermée (ErrFermee).
func (s *Service) Creer(e [32]byte, ls [][32]byte, jeton []byte) ([16]byte, error) {
	ms := make([]Membre, len(ls))
	for i, x := range ls {
		ms[i].L = lecteur(x)
	}
	return s.creer(Acces{Ecriture: e}, 0, ms, jeton)
}

// Lister : comme Creer, pour une boîte de groupe : ses membres ms à l'époque epoque, demandés par un
// administrateur. Un nouveau part de ce que le demandeur a lu : ce qui est arrivé depuis peut dépasser le point qu'il pose. Refus de plus : ErrBoite (pas administrateur, ou boîte à deux) ; ErrPerime (une liste d'une
// époque plus haute est déjà là) ; ErrRequete (aucun administrateur, ou, pour créer, un autre que le demandeur).
func (s *Service) Lister(a Acces, epoque uint64, ms []Membre, jeton []byte) ([16]byte, error) {
	administre := func(m Membre) bool { return m.Administre }
	if a.Membre == nil {
		return [16]byte{}, ErrBoite
	}
	if epoque > EpoqueMax || !slices.ContainsFunc(ms, administre) {
		return [16]byte{}, ErrRequete
	}
	return s.creer(a, int64(epoque)+1, ms, jeton)
}

func (s *Service) creer(a Acces, groupe int64, ms []Membre, jeton []byte) ([16]byte, error) {
	if len(ms) < 1 || len(ms) > MaxLecteurs {
		return [16]byte{}, ErrRequete
	}
	v, id := deriver(a.Ecriture)
	var existait bool
	if err := s.lecture.QueryRow(`SELECT EXISTS(SELECT 1 FROM boites WHERE boite=?)`, id[:]).Scan(&existait); err != nil {
		return [16]byte{}, err
	}
	if existait {
		if _, err := ouvrir(s.lecture, a); err != nil {
			return [16]byte{}, err
		}
	} else {
		if a.Membre != nil && !slices.Contains(ms, Membre{lecteur(*a.Membre), true}) {
			return [16]byte{}, ErrRequete
		}
		if err := s.depenser(jeton); err != nil {
			return [16]byte{}, err
		}
	}
	if crochetCreer != nil {
		crochetCreer()
	}
	// Une empreinte annoncée par deux membres garde le plus fort des deux rôles.
	roles := make(map[[32]byte]bool, len(ms))
	for _, m := range ms {
		roles[m.L] = roles[m.L] || m.Administre
	}
	j := s.jour()
	var lus int64
	var retires [][16]byte
	err := s.tx(func(tx *store.Tx) error {
		r, err := tx.Exec(`INSERT OR IGNORE INTO boites(rowid, boite, v, cree, dernier, rang, trou, epoque, groupe)
			VALUES(random(),?,?,?,?,0,0,0,?)`, id[:], v[:], j, j, groupe)
		if err != nil {
			return err
		}
		n, err := r.RowsAffected()
		if err != nil || n == 1 && existait {
			return cmp.Or(err, ErrReessayer)
		}
		var x etat
		if n == 0 {
			if x, err = ouvrir(tx, a); err != nil {
				return err
			}
			if groupe > 0 && !x.administre {
				return ErrBoite
			}
			if groupe < x.groupe {
				return ErrPerime
			}
			if groupe > x.groupe {
				if _, err := tx.Exec(`UPDATE boites SET groupe=? WHERE boite=?`, groupe, id[:]); err != nil {
					return err
				}
			}
		}
		depart := x.rang
		var faibles int64
		if groupe > 0 && n == 0 {
			moi := lecteur(*a.Membre)
			if err := tx.QueryRow(`SELECT max(l.curseur, b.trou) FROM lecteurs l JOIN boites b USING(boite) WHERE boite=? AND l.l=?`,
				id[:], moi[:]).Scan(&depart); err != nil {
				return err
			}
			if err := entres(tx, id, roles); err != nil {
				return err
			}
			if faibles, err = affaiblir(tx, x, roles); err != nil {
				return err
			}
		}
		args, ins := []any{id[:]}, make([]any, 0, 4*len(roles))
		for l, administre := range roles {
			args = append(args, l[:])
			ins = append(ins, id[:], l[:], depart, administre)
		}
		if _, err := tx.Tx.Exec(`DELETE FROM lecteurs WHERE boite=? AND l NOT IN (`+strings.Repeat(",?", len(roles))[1:]+`)`, args...); err != nil {
			return err
		}
		if _, err := tx.Tx.Exec(`INSERT INTO lecteurs(boite, l, curseur, administre) VALUES`+strings.Repeat(",(?,?,?,?)", len(roles))[1:]+`
			ON CONFLICT(boite, l) DO UPDATE SET administre=excluded.administre WHERE administre<>excluded.administre`, ins...); err != nil {
			return err
		}
		if lus, err = effacerLus(tx, id); err != nil {
			return err
		}
		lus += faibles * TaillePoint
		retires, err = fichiersSansLecteur(tx, id)
		return err
	})
	if err != nil {
		return [16]byte{}, err
	}
	s.efface(lus)
	s.retirerFichiers(retires)
	return id, nil
}

// entres : roles avec, à la place de chaque jeton d'accès déjà échangé, la place prise.
func entres(tx *store.Tx, id [16]byte, roles map[[32]byte]bool) error {
	rows, err := tx.Tx.Query(`SELECT acces, l FROM lecteurs WHERE boite=? AND acces IS NOT NULL`, id[:])
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var acces, l []byte
		if err := rows.Scan(&acces, &l); err != nil {
			return err
		}
		if administre, ok := roles[[32]byte(acces)]; ok {
			delete(roles, [32]byte(acces))
			roles[[32]byte(l)] = roles[[32]byte(l)] || administre
		}
	}
	return rows.Err()
}

// affaiblir : un administrateur de la boîte x ne l'est plus dans roles. Le point gardé, peut-être le sien, ne
// vaut plus que celui d'un membre, et ce que des administrateurs avaient commencé est effacé (nombre de morceaux).
func affaiblir(tx *store.Tx, x etat, roles map[[32]byte]bool) (int64, error) {
	args := []any{x.id[:]}
	for l, administre := range roles {
		if administre {
			args = append(args, l[:])
		}
	}
	var perdu bool
	if err := tx.Tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM lecteurs WHERE boite=? AND administre=1
		AND l NOT IN (`+strings.Repeat(",?", len(args)-1)[1:]+`))`, args...).Scan(&perdu); err != nil || !perdu {
		return 0, err
	}
	r, err := tx.Exec(`DELETE FROM morceaux_point WHERE boite=? AND administre=1 AND (epoque<>? OR NOT ?)`, x.id[:], x.epoque, x.fort)
	if err != nil {
		return 0, err
	}
	n, err := r.RowsAffected()
	if err != nil || !x.fort {
		return n, err
	}
	if _, err := tx.Exec(`UPDATE morceaux_point SET administre=0 WHERE boite=? AND administre=1`, x.id[:]); err != nil {
		return 0, err
	}
	_, err = tx.Exec(`UPDATE boites SET point_administre=0 WHERE boite=?`, x.id[:])
	return n, err
}

// PrendrePlace : l'invité au jeton d'accès a.Membre met à la place l'empreinte l du sien, depuis
// l'invitation : une entrée concurrente, déjà rangée, lui dit que le point lu est dépassé. Ce que l'âge a effacé est passé,
// sans trou pour lui. Le jeton d'accès ne vaut plus rien, sauf à lui garder sa place (Lister). Des fichiers de l'ancienne empreinte (aucun pour un
// invité) sont effacés : changer d'empreinte ne rend pas de place. Refus : ErrBoite, ErrFermee.
func (s *Service) PrendrePlace(a Acces, l [32]byte) error {
	if a.Membre == nil {
		return ErrBoite
	}
	avant := lecteur(*a.Membre)
	var id [16]byte
	var lus int64
	var retires [][16]byte
	err := s.tx(func(tx *store.Tx) error {
		x, err := ouvrir(tx, a)
		if err != nil || avant == l {
			return err
		}
		id = x.id
		if _, err := tx.Exec(`INSERT OR IGNORE INTO lecteurs(boite, l, curseur, administre, acces)
			SELECT boite, ?, max(l.curseur, b.trou), l.administre, l.l FROM lecteurs l JOIN boites b USING(boite) WHERE boite=? AND l.l=?`,
			l[:], id[:], avant[:]); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM lecteurs WHERE boite=? AND l=?`, id[:], avant[:]); err != nil {
			return err
		}
		if lus, err = effacerLus(tx, id); err != nil {
			return err
		}
		entre, err := demandeFinie(tx, id, avant[:])
		if err != nil {
			return err
		}
		lus += entre
		if retires, err = idsFichiers(tx, `DELETE FROM fichiers WHERE boite=? AND auteur=? RETURNING fichier`, id[:], avant[:]); err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE places SET l=? WHERE boite=? AND l=?`, l[:], id[:], avant[:]); err != nil {
			return err
		}
		sans, err := fichiersSansLecteur(tx, id)
		retires = append(retires, sans...)
		return err
	})
	if err != nil {
		return err
	}
	s.efface(lus)
	s.retirerFichiers(retires)
	return nil
}

// efface : lus octets de trames viennent d'être effacés (place rendue, WAL à vider).
func (s *Service) efface(lus int64) {
	if lus > 0 {
		s.octets.Add(-lus)
		s.vidage.Demander()
	}
}

// effacerTrames : trames où cond est vrai ; rend leur nombre et leurs octets.
func effacerTrames(tx *store.Tx, cond string, args ...any) (n, octets int64, err error) {
	if err := tx.QueryRow(`SELECT count(*), coalesce(sum(length(trame)), 0) FROM trames WHERE `+cond, args...).Scan(&n, &octets); err != nil || n == 0 {
		return 0, 0, err
	}
	_, err = tx.Exec(`DELETE FROM trames WHERE `+cond, args...)
	return n, octets, err
}

// effacerLus : trames de rang inférieur ou égal au plus petit curseur des lecteurs ; rend leurs
// octets.
func effacerLus(tx *store.Tx, id [16]byte) (int64, error) {
	_, octets, err := effacerTrames(tx, `boite=?1 AND rang <= (SELECT min(curseur) FROM lecteurs WHERE boite=?1)`, id[:])
	return octets, err
}

// Deposer : range les trames ts (1 à MaxDepot, en-tête SHC4 valide et non volatil) à des rangs
// consécutifs et rend le premier. Même id de dépôt qu'un dépôt encore gardé : même premier rang,
// rien d'ajouté (renvoi après un accusé perdu ; id gardé sur la dernière trame du dépôt, effacée
// la dernière). Refus : ErrRequete (dont un renvoi plus long que les rangs avant lui) ; ErrBoite ;
// ErrFermee ; ErrPleine (MaxTrames gardées, ou budget atteint).
func (s *Service) Deposer(e [32]byte, depot [16]byte, ts [][]byte) (uint64, error) {
	return s.deposer(Acces{Ecriture: e}, depot, ts, nil)
}

// deposer : Deposer ; vide aussi le dépôt retire, s'il est encore gardé.
func (s *Service) deposer(a Acces, depot [16]byte, ts [][]byte, retire *[16]byte) (premier uint64, err error) {
	if len(ts) < 1 || len(ts) > MaxDepot {
		return 0, ErrRequete
	}
	for _, t := range ts {
		if vol, err := LireEnTete4(t); err != nil || vol {
			return 0, ErrRequete
		}
	}
	n := int64(len(ts))
	j := s.jour()
	var pris int64
	var vide bool
	err = s.tx(func(tx *store.Tx) error {
		x, err := ouvrirToute(tx, a)
		if err == nil && x.canal {
			err = publiable(tx, x)
		}
		if err != nil {
			return err
		}
		id, rang := x.id, x.rang
		var der int64
		switch err := tx.QueryRow(`SELECT rang FROM trames WHERE boite=? AND id=?`, id[:], depot[:]).Scan(&der); {
		case err == nil:
			// Renvoi plus long que le dépôt gardé : pas le même dépôt.
			if der < n {
				return ErrRequete
			}
			premier = uint64(der - n + 1)
			return nil
		case !errors.Is(err, sql.ErrNoRows):
			return err
		}
		// Trames gardées : un suffixe des rangs (lues effacées par le début, purge par jour
		// croissant), compté par l'index sans les parcourir.
		var gardees int64
		if err := tx.QueryRow(`SELECT coalesce(?1 - min(rang) + 1, 0) FROM trames WHERE boite=?2`, rang, id[:]).Scan(&gardees); err != nil {
			return err
		}
		if gardees+n > MaxTrames || !s.reserver(poids(ts)) {
			return ErrPleine
		}
		pris = poids(ts)
		args := make([]any, 0, 5*n)
		for i, t := range ts {
			var d any
			if int64(i) == n-1 {
				d = depot[:]
			}
			args = append(args, id[:], rang+1+int64(i), j, d, t)
		}
		if _, err := tx.Exec(`INSERT INTO trames(boite, rang, jour, id, trame) VALUES`+
			strings.Repeat(",(?,?,?,?,?)", len(ts))[1:], args...); err != nil {
			return err
		}
		if retire != nil {
			if vide, err = vider(tx, id, *retire); err != nil {
				return err
			}
		}
		premier = uint64(rang + 1)
		_, err = tx.Exec(`UPDATE boites SET rang=?, dernier=? WHERE boite=?`, rang+n, j, id[:])
		return err
	})
	if err != nil {
		s.octets.Add(-pris)
		return premier, err
	}
	if pris > 0 {
		s.depots.Add(1)
	}
	if vide {
		s.vidage.Demander()
	}
	return premier, err
}

// vider : contenu des trames du dépôt remplacé par des zéros. Rang, taille et en-tête restent : le
// lecteur passe une trame illisible, sans trou. Un dépôt va du rang qui suit le précédent à la
// trame qui porte son identifiant.
func vider(tx *store.Tx, id, depot [16]byte) (bool, error) {
	r, err := tx.Exec(`UPDATE trames SET trame=CAST(substr(trame, 1, 5) || zeroblob(length(trame) - 5) AS BLOB)
		WHERE boite=?1 AND rang <= (SELECT rang FROM trames WHERE boite=?1 AND id=?2)
		AND rang > (SELECT coalesce(max(rang), 0) FROM trames WHERE boite=?1 AND id IS NOT NULL
			AND rang < (SELECT rang FROM trames WHERE boite=?1 AND id=?2))`, id[:], depot[:])
	if err != nil {
		return false, err
	}
	n, err := r.RowsAffected()
	return n > 0, err
}

// Verifier : boîte de a, sans rien écrire (trame volatile relayée) ; ErrBoite, ErrFermee.
func (s *Service) Verifier(a Acces) ([16]byte, error) {
	x, err := ouvrir(s.lecture, a)
	return x.id, err
}

// abonner : curseur du lecteur j, dernier rang donné de la boîte, plus grand rang effacé par
// l'âge et état fermé, d'une seule lecture ; jour de la boîte (durée de vie, JoursBoite) porté à
// aujourd'hui s'il a plus de JoursOuverture jours. Lecteur inconnu : ErrBoite.
func (s *Service) abonner(id [16]byte, j [32]byte) (curseur, rang, trou uint64, fermee bool, err error) {
	l := lecteur(j)
	var c, r, t, d int64
	err = s.lecture.QueryRow(`SELECT l.curseur, b.rang, b.trou, b.dernier, b.fermee FROM lecteurs l JOIN boites b USING(boite) WHERE l.boite=? AND l.l=?`,
		id[:], l[:]).Scan(&c, &r, &t, &d, &fermee)
	switch {
	case errors.Is(err, sql.ErrNoRows):
		return 0, 0, 0, false, ErrBoite
	case err != nil:
		return 0, 0, 0, false, err
	}
	if jour := s.jour(); d < jour-JoursOuverture {
		if err := s.tx(func(tx *store.Tx) error {
			_, err := tx.Exec(`UPDATE boites SET dernier=?1 WHERE boite=?2 AND dernier<?1`, jour, id[:])
			return err
		}); err != nil {
			return 0, 0, 0, false, err
		}
	}
	return uint64(c), uint64(r), uint64(t), fermee, nil
}

// Fermer : boîte id fermée par le lecteur de jeton j (un administrateur, pour un groupe), définitif : trames, point et
// fichiers effacés dans la même transaction, plus aucun dépôt, trame volatile, point ni remplacement de lecteurs
// (ErrFermee) ; les lecteurs restent, pour l'apprendre en s'abonnant, jusqu'à la purge de la boîte (JoursBoite,
// JoursVide). Rien n'est gardé de qui ferme ni de quand. Déjà fermée : rien. Refus : lecteur inconnu ou membre qui
// n'administre pas (ErrBoite).
func (s *Service) Fermer(id [16]byte, j [32]byte) error { return s.fermer(id, lecteur(j)) }

// fermer : l, empreinte du jeton de lecture.
func (s *Service) fermer(id [16]byte, l [32]byte) error {
	var rendus int64
	var retires [][16]byte
	err := s.tx(func(tx *store.Tx) error {
		var fermee bool
		var points int64
		err := tx.QueryRow(`SELECT b.fermee, `+pointsDe+` FROM lecteurs l JOIN boites b USING(boite)
			WHERE l.boite=? AND l.l=? AND (b.groupe=0 OR l.administre)`, id[:], l[:]).Scan(&fermee, &points)
		switch {
		case errors.Is(err, sql.ErrNoRows):
			return ErrBoite
		case err != nil || fermee:
			return err
		}
		if _, err := tx.Exec(`UPDATE boites SET fermee=1 WHERE boite=?`, id[:]); err != nil {
			return err
		}
		if _, rendus, err = effacerTrames(tx, `boite=?`, id[:]); err != nil {
			return err
		}
		rendus += points * TaillePoint
		if _, err := tx.Exec(`DELETE FROM morceaux_point WHERE boite=?`, id[:]); err != nil {
			return err
		}
		canal, err := fermerCanal(tx, id)
		if err != nil {
			return err
		}
		rendus += canal
		retires, err = idsFichiers(tx, `DELETE FROM fichiers WHERE boite=? RETURNING fichier`, id[:])
		return err
	})
	if err != nil {
		return err
	}
	if rendus > 0 {
		s.octets.Add(-rendus)
		s.vidage.Demander()
	}
	s.retirerFichiers(retires)
	return nil
}

// trou : plus grand rang effacé par l'âge de la boîte id (0 : aucun, ou boîte effacée).
func (s *Service) trou(id [16]byte) (uint64, error) {
	var t int64
	err := s.lecture.QueryRow(`SELECT trou FROM boites WHERE boite=?`, id[:]).Scan(&t)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, nil
	}
	return uint64(t), err
}

// Lire : au plus n trames de rang supérieur à apres, par rang croissant.
func (s *Service) Lire(id [16]byte, apres uint64, n int) ([]Trame, error) {
	rows, err := s.lecture.Query(`SELECT rang, trame FROM trames WHERE boite=? AND rang>? ORDER BY rang LIMIT ?`,
		id[:], int64(apres), n)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Trame
	for rows.Next() {
		var t Trame
		var r int64
		if err := rows.Scan(&r, &t.Trame); err != nil {
			return nil, err
		}
		t.Rang = uint64(r)
		out = append(out, t)
	}
	return out, rows.Err()
}

// Acquitter : curseur du lecteur j porté à rang, borné au dernier rang (jamais en arrière) ;
// trames lues par tous les lecteurs effacées dans la même transaction. Rend le curseur gardé.
// Refus : lecteur inconnu, ou canal (personne n'y apprend qui a lu) : ErrBoite.
func (s *Service) Acquitter(id [16]byte, j [32]byte, rang uint64) (uint64, error) {
	l := lecteur(j)
	var lus int64
	var curseur uint64
	err := s.tx(func(tx *store.Tx) error {
		var c, dernier int64
		err := tx.QueryRow(`SELECT l.curseur, b.rang FROM lecteurs l JOIN boites b USING(boite) WHERE l.boite=? AND l.l=? AND b.canal=0`,
			id[:], l[:]).Scan(&c, &dernier)
		switch {
		case errors.Is(err, sql.ErrNoRows):
			return ErrBoite
		case err != nil:
			return err
		}
		r := min(rang, uint64(dernier))
		if curseur = uint64(c); r <= curseur {
			return nil
		}
		if _, err := tx.Exec(`UPDATE lecteurs SET curseur=? WHERE boite=? AND l=?`, int64(r), id[:], l[:]); err != nil {
			return err
		}
		curseur = r
		lus, err = effacerLus(tx, id)
		return err
	})
	if err != nil {
		return 0, err
	}
	s.efface(lus)
	return curseur, nil
}

// pointsDe : morceaux de point gardés de la boîte b.
const pointsDe = `(SELECT count(*) FROM morceaux_point m WHERE m.boite = b.boite)`

// PoserPoint : point de reprise p (TaillePoint octets, scellé), ou morceau d'un point « SHP2 » (numéro et nombre aux
// octets 12 et 13), gardé si son époque (octets 4 à 11) est plus haute que celle du point gardé ; sinon ErrPerime, rien
// ne change. Le point précédent reste jusqu'à ce que tous les morceaux du nouveau soient là ; un seul nouveau à la
// fois, celui de l'époque la plus haute. Groupe : le point d'un administrateur remplace celui d'un membre quelle que
// soit son époque, et ce qu'un membre commence ne touche pas à ce qu'un administrateur a commencé. Refus : ErrRequete
// (taille, marque, numéro, époque au-delà d'EpoqueMax) ; ErrBoite ; ErrFermee ; ErrPleine (budget atteint ; un point
// remplacé ne prend rien de plus).
func (s *Service) PoserPoint(e [32]byte, p []byte) error {
	_, err := s.poserPoint(Acces{Ecriture: e}, p)
	return err
}

// poserPoint : PoserPoint ; ajoute : la boîte garde un morceau de plus qu'avant.
func (s *Service) poserPoint(a Acces, p []byte) (ajoute bool, err error) {
	if len(p) != TaillePoint {
		return false, ErrRequete
	}
	i, n := byte(0), byte(1)
	switch string(p[:4]) {
	case marquePoint:
	case marqueMorceau:
		if i, n = p[12], p[13]; n < 2 || n > MorceauxPoint || i >= n {
			return false, ErrRequete
		}
	default:
		return false, ErrRequete
	}
	epoque := binary.BigEndian.Uint64(p[4:12])
	if epoque > EpoqueMax {
		return false, ErrRequete
	}
	var pris int64
	err = s.tx(func(tx *store.Tx) error {
		x, err := ouvrir(tx, a)
		if err != nil {
			return err
		}
		id := x.id
		var enCours, avant, apres int64
		if err := tx.QueryRow(`SELECT coalesce(max(epoque) FILTER (WHERE administre=?2), 0), count(*) FROM morceaux_point WHERE boite=?1`, id[:], x.administre).Scan(&enCours, &avant); err != nil {
			return err
		}
		remplace := x.administre && !x.fort
		if epoque <= uint64(x.epoque) && !remplace || epoque < uint64(enCours) {
			return ErrPerime
		}
		if err := poserMorceau(tx, x, int64(epoque), i, n, p); err != nil {
			return err
		}
		if n > 1 && epoque > uint64(enCours) {
			if _, err := tx.Exec(`UPDATE boites SET inacheve=? WHERE boite=?`, s.jour(), id[:]); err != nil {
				return err
			}
		}
		if err := tx.QueryRow(`SELECT `+pointsDe+` FROM boites b WHERE boite=?`, id[:]).Scan(&apres); err != nil {
			return err
		}
		pris = (apres - avant) * TaillePoint
		if pris > 0 && !s.reserver(pris) {
			pris = 0
			return ErrPleine
		}
		return nil
	})
	switch {
	case err != nil:
		s.octets.Add(-max(pris, 0))
	case pris <= 0:
		s.octets.Add(pris)
		s.vidage.Demander() // point remplacé
	}
	return err == nil && pris > 0, err
}

// poserMorceau : garde le morceau i sur n de l'époque epoque ; au dernier, il remplace le point gardé de la
// boîte x, et tout ce qui était commencé, sauf, pour un membre, par un administrateur.
func poserMorceau(tx *store.Tx, x etat, epoque int64, i, n byte, p []byte) error {
	id := x.id[:]
	remplacer := func() error {
		_, err := tx.Exec(`DELETE FROM morceaux_point WHERE boite=?1 AND (epoque, administre)<>(?2, ?3)
			AND (?3 OR administre=0 OR (epoque, administre)=(?4, ?5))`, id, epoque, x.administre, x.epoque, x.fort)
		return err
	}
	var err error
	if n == 1 {
		err = remplacer() // l'ancien point d'abord : le nouveau prend ses pages, écrites une fois
	} else {
		_, err = tx.Exec(`DELETE FROM morceaux_point WHERE boite=?1 AND epoque<?2 AND administre=?3 AND (epoque, administre)<>(?4, ?5)`,
			id, epoque, x.administre, x.epoque, x.fort)
	}
	if err != nil {
		return err
	}
	if _, err := tx.Exec(`INSERT INTO morceaux_point(rowid, boite, epoque, administre, i, point) VALUES(random(),?,?,?,?,?)
		ON CONFLICT(boite, epoque, administre, i) DO UPDATE SET point=excluded.point`, id, epoque, x.administre, i, p); err != nil {
		return err
	}
	if n > 1 {
		var la byte
		if err := tx.QueryRow(`SELECT count(*) FROM morceaux_point WHERE boite=? AND epoque=? AND administre=? AND i<?`, id, epoque, x.administre, n).Scan(&la); err != nil || la < n {
			return err
		}
		if err := remplacer(); err != nil {
			return err
		}
	}
	_, err = tx.Exec(`UPDATE boites SET epoque=?2, point_administre=?3, inacheve=iif(EXISTS(SELECT 1 FROM morceaux_point
		WHERE boite=?1 AND (epoque, administre)<>(?2, ?3)), inacheve, 0) WHERE boite=?1`, id, epoque, x.administre)
	return err
}

// LirePoint : morceau i du point gardé (0 : le point, ou son premier morceau, qui dit leur nombre)
// et son époque. Refus : ErrBoite ; ErrFermee ; ErrPasDePoint.
func (s *Service) LirePoint(a Acces, i byte) (uint64, []byte, error) {
	x, err := ouvrir(s.lecture, a)
	if err != nil {
		return 0, nil, err
	}
	var p []byte
	var ep int64
	err = s.lecture.QueryRow(`SELECT b.epoque, m.point FROM boites b JOIN morceaux_point m ON m.boite=b.boite AND m.epoque=b.epoque AND m.administre=b.point_administre AND m.i=?2
		WHERE b.boite=?1`, x.id[:], i).Scan(&ep, &p)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, nil, ErrPasDePoint
	}
	return uint64(ep), p, err
}
