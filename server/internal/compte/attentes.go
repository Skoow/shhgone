package compte

import (
	"cmp"
	"crypto/sha256"
	"database/sql"
	"errors"
	"net/netip"
	"time"
)

// Gestes graves venant du site (D42-225). Avec une seule preuve, ils attendent l'accord du téléphone, ou 24 h sans
// refus de sa part : le téléphone montre la demande et se verrouille. Une demande à la fois par compte ; la base ne
// garde que la sorte de geste, l'échéance (à la minute) et si la clé de récupération l'a faite, jusqu'à sa clôture.

// Geste : sorte de geste grave.
type Geste uint8

const (
	GesteTelephone        Geste = iota + 1 // déconnecter le téléphone
	GestePasskeyTelephone                  // le même, et retirer sa passkey
	GesteCode                              // connecter un autre téléphone
	GesteSupprimer
	GesteCle
	GesteAjout
	GesteRetrait
)

// dureeAttente : du geste demandé à son exécution sans réponse ; un accord inutilisé se perd après la même durée.
const dureeAttente = 24 * time.Hour

// dureePreuve : une preuve compte pour deuxPreuves aussi longtemps, le temps de noter une nouvelle clé entre la
// demande et la fin ; le geste lui-même demande toujours une session récente.
const dureePreuve = 15 * time.Minute

// comptes.cle : ce que vaut la clé de récupération comme seconde preuve (0 : une preuve entière).
const (
	cleAChanger = 1 // un geste demandé avec elle a été refusé
	cleSeule    = 2 // renouvelée depuis le site avec une seule preuve
)

var (
	// ErrAttente : geste ni accordé, ni permis tout de suite (Demander d'abord).
	ErrAttente = errors.New("attente")
	// ErrDemande : une autre demande est en cours.
	ErrDemande = errors.New("demande")
	// ErrEffacer : session d'un téléphone déconnecté : il efface tout ce qu'il garde, puis se déconnecte
	// (EffacementFait).
	ErrEffacer = errors.New("effacer")
	// ErrRefus : session du site fermée parce que le téléphone a refusé sa demande.
	ErrRefus = errors.New("refus")
	// ErrSupprime : compte supprimé. Le téléphone efface aussi ses messages chez ses contacts (D42-236), puis se déconnecte
	// (EffacementFait).
	ErrSupprime = errors.New("supprime")
	// ErrDisparu : compte effacé faute d'usage ; le téléphone garde ce qu'il a.
	ErrDisparu = errors.New("disparu")
)

// Attente : la demande en cours ; Fin en secondes Unix ; Accord : le geste peut se faire ; Passkey : celle à retirer
// (cred_id), vide pour les autres gestes ou si elle ne l'est plus.
type Attente struct {
	Geste   Geste
	Fin     int64
	Accord  bool
	Passkey string
}

type lecteur interface {
	QueryRow(string, ...any) *sql.Row
}

// attenteDe : la demande du compte h (nil : aucune, ou accord perdu).
func attenteDe(q lecteur, h [16]byte, now time.Time) (*Attente, error) {
	var a Attente
	err := q.QueryRow(`SELECT geste, fin, coalesce(cred, '') FROM attentes WHERE h=? AND fin>?
		AND (geste<>? OR cred IS NOT NULL)`, h[:], now.Add(-dureeAttente).Unix(), GesteRetrait).Scan(&a.Geste, &a.Fin, &a.Passkey)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	a.Accord = a.Fin <= now.Unix()
	return &a, err
}

// attend : un geste grave de la session c doit attendre : elle vient du site, le compte a un téléphone (session
// ouverte ou non) à prévenir, et il n'y a pas deux preuves.
func (s *Service) attend(q lecteur, c Courante, now time.Time) (bool, error) {
	if !c.Site {
		return false, nil
	}
	var telephone bool
	if err := q.QueryRow(`SELECT EXISTS(SELECT 1 FROM appareils WHERE h=? AND coupe=0)`, c.H[:]).Scan(&telephone); err != nil || !telephone {
		return false, err
	}
	deux, err := s.deuxPreuves(q, c, now)
	return !deux, err
}

// deuxPreuves : la session a prouvé, chacune depuis moins de 15 min, une passkey et la clé de récupération, dont
// aucune n'a pu être obtenue avec l'autre seule. C'est alors la personne : rien n'attend, le téléphone ne peut
// pas refuser.
func (s *Service) deuxPreuves(q lecteur, c Courante, now time.Time) (bool, error) {
	a := s.act.lire(c.tv, now)
	if !now.Before(a.passkey) || !now.Before(a.cle) {
		return false, nil
	}
	var entieres bool
	err := q.QueryRow(`SELECT EXISTS(SELECT 1 FROM comptes c JOIN passkeys p ON p.h=c.h WHERE c.h=? AND c.cle=0 AND p.cred_id=? AND p.seule=0)`,
		c.H[:], a.cred).Scan(&entieres)
	return entieres, err
}

// txGrave : exécute f si la session c peut faire maintenant le geste g (sur la passkey cred pour GesteRetrait), sinon
// ErrAttente. L'accord sert une fois. seule : le site l'a fait avec une seule preuve.
func (s *Service) txGrave(c Courante, g Geste, cred []byte, f func(tx *sql.Tx, seule bool) error) error {
	return s.txDe(c, func(tx *sql.Tx) error {
		if err := s.permisTx(tx, c, g, cred); err != nil {
			return err
		}
		deux, err := s.deuxPreuves(tx, c, s.now())
		if err != nil {
			return err
		}
		if c.Site {
			if _, err := tx.Exec(`DELETE FROM attentes WHERE h=? AND geste=? AND cred IS ?`, c.H[:], g, nulle(cred)); err != nil {
				return err
			}
		}
		return f(tx, c.Site && !deux)
	})
}

// permisTx : le geste g est permis maintenant à la session c, sans utiliser l'accord ; sinon ErrAttente.
func (s *Service) permisTx(tx *sql.Tx, c Courante, g Geste, cred []byte) error {
	now := s.now()
	attend, err := s.attend(tx, c, now)
	if err != nil || !attend {
		return err
	}
	a, err := attenteDe(tx, c.H, now)
	if err == nil && (a == nil || a.Geste != g || a.Passkey != string(cred) || !a.Accord) {
		err = ErrAttente
	}
	return err
}

// Demander (site, session récente) : demande le geste g ; nil : il peut se faire tout de suite. La même demande en
// cours est rendue telle quelle ; une autre : ErrDemande. limits.DemandesParJour par preuve et par jour. vise :
// passkey à retirer (GesteRetrait ; pas une du compte : ErrEtape). Celle du téléphone est notée ici : s'il en change
// ou se déconnecte ensuite, c'est elle qui part.
func (s *Service) Demander(c Courante, g Geste, vise []byte) (*Attente, error) {
	if !c.Site {
		return nil, ErrSorte
	}
	if !c.Recente {
		return nil, ErrRecent
	}
	if g < GesteTelephone || g > GesteRetrait {
		return nil, ErrRequete
	}
	now := s.now()
	cred := s.credDe(c)
	parCle := cred == nil || !s.act.lire(c.tv, now).cle.IsZero()
	var a *Attente
	err := s.txDe(c, func(tx *sql.Tx) error {
		var err error
		switch g {
		case GestePasskeyTelephone:
			vise, err = passkeyTelephoneTx(tx, c.H, cred, s.cleProuvee(c))
		case GesteRetrait:
			if err = tx.QueryRow(`SELECT 1 FROM passkeys WHERE cred_id=? AND h=?`, vise, c.H[:]).Scan(new(int)); errors.Is(err, sql.ErrNoRows) {
				err = ErrEtape
			}
		default:
			vise = nil
		}
		if err != nil {
			return err
		}
		attend, err := s.attend(tx, c, now)
		if err != nil || !attend {
			return err
		}
		if a, err = attenteDe(tx, c.H, now); err != nil {
			return err
		}
		if a != nil {
			if a.Geste != g || a.Passkey != string(vise) {
				return ErrDemande
			}
			return nil
		}
		if parCle {
			cred = nil
		}
		if !s.lim.AllowDemande(c.H, cred) {
			return ErrLimit{jourSuivant(now)}
		}
		a = &Attente{Geste: g, Fin: now.Add(dureeAttente + time.Minute - 1).Truncate(time.Minute).Unix(), Passkey: string(vise)}
		_, err = tx.Exec(`INSERT OR REPLACE INTO attentes(h, geste, fin, par_cle, cred) VALUES(?,?,?,?,?)`, c.H[:], g, a.Fin, boolInt(parCle), nulle(vise))
		return err
	})
	if err != nil {
		return nil, err
	}
	return a, nil
}

// Annuler (site, session récente) : la demande en cours disparaît.
func (s *Service) Annuler(c Courante) error {
	if !c.Site {
		return ErrSorte
	}
	if !c.Recente {
		return ErrRecent
	}
	return s.txDe(c, func(tx *sql.Tx) error {
		_, err := tx.Exec(`DELETE FROM attentes WHERE h=?`, c.H[:])
		return err
	})
}

// Repondre (app, geste de passkey de moins de 2 min) à la demande vue, celle que le téléphone affiche ; remplacée
// depuis : ErrEtape. Accepter : exécution immédiate. Refuser : la demande disparaît, la session du site se ferme et
// la clé de récupération est à changer si elle a servi à demander.
func (s *Service) Repondre(c Courante, vue Attente, accepter bool) error {
	if c.Site {
		return ErrSorte
	}
	if !c.Geste {
		return ErrRecent
	}
	now := s.now()
	var fermee [32]byte
	err := s.txDe(c, func(tx *sql.Tx) error {
		a, err := attenteDe(tx, c.H, now)
		if err != nil {
			return err
		}
		if a == nil || a.Geste != vue.Geste || a.Fin != vue.Fin || a.Passkey != vue.Passkey {
			return ErrEtape
		}
		if accepter {
			_, err := tx.Exec(`UPDATE attentes SET fin=min(fin, ?) WHERE h=?`, now.Truncate(time.Minute).Unix(), c.H[:])
			return err
		}
		if _, err := tx.Exec(`UPDATE comptes SET cle=? WHERE h=? AND EXISTS(SELECT 1 FROM attentes a WHERE a.h=comptes.h AND a.par_cle=1)`,
			cleAChanger, c.H[:]); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM attentes WHERE h=?`, c.H[:]); err != nil {
			return err
		}
		fermee, err = fermerSessionTx(tx, c.H, true)
		return err
	})
	if err != nil {
		return err
	}
	if accepter {
		return s.executer(`h=?`, now, c.H[:])
	}
	if fermee != ([32]byte{}) {
		s.act.fermer(fermee, now, ErrRefus)
	}
	return nil
}

// Echeances (chaque minute) : exécute les déconnexions et les suppressions échues, oublie les accords perdus.
func (s *Service) Echeances(now time.Time) error {
	err := s.executer(`true`, now)
	_, perdus := s.db.Exec(`DELETE FROM attentes WHERE fin<=?`, now.Add(-dureeAttente).Unix())
	return errors.Join(err, perdus)
}

// executer : déconnexions et suppressions échues des comptes ou. Une erreur n'arrête pas les autres comptes.
func (s *Service) executer(ou string, now time.Time, args ...any) error {
	rows, err := s.lecture.Query(`SELECT h, geste, par_cle, cred FROM attentes WHERE `+ou+` AND fin<=? AND geste IN (?,?,?)`,
		append(args, now.Unix(), GesteTelephone, GestePasskeyTelephone, GesteSupprimer)...)
	if err != nil {
		return err
	}
	type echue struct {
		h      [16]byte
		g      Geste
		parCle bool
		cred   []byte
	}
	var es []echue
	for rows.Next() {
		var e echue
		if err = rows.Scan((*octets16)(&e.h), &e.g, &e.parCle, &e.cred); err != nil {
			break
		}
		es = append(es, e)
	}
	rows.Close()
	if err = cmp.Or(err, rows.Err()); err != nil {
		return err
	}
	var errs []error
	for _, e := range es {
		// Relue dans la transaction : annulée ou refusée entre-temps, rien ne se fait.
		encore := func(tx *sql.Tx) error {
			r, err := tx.Exec(`DELETE FROM attentes WHERE h=? AND geste=? AND fin<=?`, e.h[:], e.g, now.Unix())
			if err != nil {
				return err
			}
			if n, err := r.RowsAffected(); err != nil || n == 0 {
				return cmp.Or(err, ErrEtape)
			}
			return nil
		}
		if e.g == GesteSupprimer {
			err = s.supprimer(e.h, encore)
		} else {
			err = s.couper(e.h, func(tx *sql.Tx) error {
				if err := encore(tx); err != nil || e.g != GestePasskeyTelephone {
					return err
				}
				// Devenue la seule du compte depuis la demande, elle reste, sauf si la clé de récupération l'a demandé :
				// le site le voit (Etat.PasskeyRestante).
				if _, err := tx.Exec(`DELETE FROM passkeys WHERE cred_id=? AND (? OR (SELECT count(*) FROM passkeys WHERE h=?) > 1)`,
					e.cred, e.parCle, e.h[:]); err != nil {
					return err
				}
				// La session du site ouverte par la passkey retirée part avec elle.
				_, err := tx.Exec(`DELETE FROM sessions WHERE h=?1 AND site=1 AND cred=?2 AND NOT EXISTS (SELECT 1 FROM passkeys WHERE cred_id=?2)`, e.h[:], e.cred)
				return err
			})
		}
		if !errors.Is(err, ErrEtape) {
			errs = append(errs, err)
		}
	}
	return errors.Join(errs...)
}

// ordonnerTx : ferme la session d'app du compte h ; son téléphone doit tout effacer à son premier contact, sans
// limite de durée, même si la session était déjà fermée. L'ordre ne garde que l'empreinte du jeton et si le compte
// est supprimé.
func ordonnerTx(tx *sql.Tx, h [16]byte, supprime bool) ([32]byte, error) {
	tv, err := fermerSessionTx(tx, h, false)
	if err != nil {
		return tv, err
	}
	if _, err := tx.Exec(`INSERT OR IGNORE INTO a_effacer(t_v, supprime, lots) SELECT t_v, ?1, ?1*? FROM appareils WHERE h=? AND t_v IS NOT NULL`,
		boolInt(supprime), LotsSupprime, h[:]); err != nil {
		return tv, err
	}
	_, err = tx.Exec(`UPDATE appareils SET t_v=NULL WHERE h=?`, h[:])
	return tv, err
}

// LotsSupprime : total de lots de laissez-passer du téléphone d'un compte supprimé (D42-247), pour effacer ses
// messages chez ses contacts (D42-236) sans accès sans fin s'il ne s'efface pas.
const LotsSupprime = 6

// Partie : au lieu d'une session, le téléphone d'un compte supprimé ; pour PrendreLot seulement. H : le début de l'empreinte de
// son jeton, le compte n'existe plus.
func (s *Service) Partie(jeton [32]byte) Courante {
	tv := sha256.Sum256(jeton[:])
	return Courante{H: [16]byte(tv[:16]), partie: true, tv: tv}
}

// PrendreLot : un lot de laissez-passer pour c : session encore ouverte (sinon ErrSession), ou l'un des LotsSupprime d'un compte
// supprimé (sinon ErrSupprime).
func PrendreLot(lecture interface{ QueryRow(string, ...any) *sql.Row }, db *sql.DB, c Courante) error {
	if !c.partie {
		return SessionOuverte(lecture, c)
	}
	r, err := db.Exec(`UPDATE a_effacer SET lots=lots-1 WHERE t_v=? AND lots>0`, c.tv[:])
	if err != nil {
		return err
	}
	if n, err := r.RowsAffected(); err != nil || n == 0 {
		return cmp.Or(err, ErrSupprime)
	}
	return nil
}

// EffacementFait : le téléphone de la session jeton a tout effacé ; l'ordre est oublié.
func (s *Service) EffacementFait(jeton [32]byte) error {
	tv := sha256.Sum256(jeton[:])
	_, err := s.db.Exec(`DELETE FROM a_effacer WHERE t_v=?`, tv[:])
	return err
}

// ReauthCle : la session prouve aussi la clé de récupération (mêmes limites que Recup) ; elle devient récente.
func (s *Service) ReauthCle(ip netip.Addr, c Courante, aR [32]byte) error {
	now := s.now()
	if !s.lim.AllowRecup(ip) {
		return ErrLimit{heureSuivante(now)}
	}
	vr := sha256.Sum256(aR[:])
	clear(aR[:])
	err := s.lecture.QueryRow(`SELECT 1 FROM comptes WHERE v_r=? AND h=?`, vr[:], c.H[:]).Scan(new(int))
	if errors.Is(err, sql.ErrNoRows) {
		s.cpt.echecs.Add(1)
		return ErrIdentifiants
	}
	if err == nil {
		s.prouverCle(c)
	}
	return err
}
