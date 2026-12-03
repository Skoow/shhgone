package compte

import (
	"database/sql"
	"errors"
	"time"
)

// Paramètres du compte (conception du compte §8.6, §12.4, §21.6.2 ; conception du compte par
// passkey §3.6, §6.4) : état et export. Toujours par une session.

// Limites : ce qu'un palier permet (conception du compte §11) : salons vivants à la fois,
// places (max_members, créateur compris), heures au plus.
//
// D42-86 : Offre (0 gratuit, 1 Plus, 2 Pro) et Recharge (jour UTC, secondes Unix, de la remise à
// neuf mensuelle de l'offre, 0 en gratuit) : un compte dont un pass rattaché (D42-61) est
// valable prend les limites de l'offre, quel que soit son âge.
type Limites struct {
	Salons, Places, Heures int
	Offre                  int
	Recharge               int64
}

var (
	// D42-87 (tableau des offres du 3 décembre) : Gratuit, 1 salon ouvert à la fois et 4 places,
	// que le compte soit neuf ou confirmé (le palier confirmé à 3 salons et 10 places est retiré ;
	// les deux noms restent dans l'API, mêmes limites).
	limitesNeuf     = Limites{Salons: 1, Places: 4, Heures: 24}
	limitesConfirme = Limites{Salons: 1, Places: 4, Heures: 24}
	// D42-86, D42-87 : salons ouverts à la fois Plus 5, Pro 10 ; places 10 (déjà le plafond
	// technique des salons, salon.SalonPlacesMax) ; durée 24 h (durées 1, 6, 12, 24 h, D42-64) :
	// aucune offre ne les dépasse.
	limitesPlus = Limites{Salons: 5, Places: 10, Heures: 24, Offre: 1}
	limitesPro  = Limites{Salons: 10, Places: 10, Heures: 24, Offre: 2}
)

// OffreDuCompte (D42-86) : meilleure offre valable parmi les pass rattachés au compte h
// (comptes_pass, D42-61) et sa prochaine remise à neuf ; (0, 0) sans pass valable ou sans
// paiement. Rien n'est écrit.
func (s *Service) OffreDuCompte(h [16]byte) (int, int64, error) {
	if s.offreDuPass == nil {
		return 0, 0, nil
	}
	rows, err := s.db.Query(`SELECT q FROM comptes_pass WHERE h=?`, h[:])
	if err != nil {
		return 0, 0, err
	}
	var qs [][32]byte
	for rows.Next() {
		var q []byte
		if err := rows.Scan(&q); err != nil {
			rows.Close()
			return 0, 0, err
		}
		if len(q) == 32 {
			qs = append(qs, [32]byte(q))
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, 0, err
	}
	offre, recharge := 0, int64(0)
	for _, q := range qs {
		o, r, err := s.offreDuPass(q)
		if err != nil {
			return 0, 0, err
		}
		if o > offre || o == offre && o != 0 && r < recharge {
			offre, recharge = o, r
		}
	}
	return offre, recharge, nil
}

// avecOffre : limites du palier, remplacées par celles de l'offre o (1 Plus, 2 Pro).
func avecOffre(l Limites, o int, recharge int64) Limites {
	switch o {
	case 1:
		l = limitesPlus
	case 2:
		l = limitesPro
	default:
		return l
	}
	l.Recharge = recharge
	return l
}

// joursPalier : un compte est « confirmé » 7 jours pleins après compte_des (§11 ; palier neuf
// gardé à 7 jours, conception du compte par passkey Q5).
const joursPalier = 7

// palier : nom, limites et, pour un compte neuf, le jour où il sera confirmé.
func palier(compteDes int64, now time.Time) (string, Limites, string) {
	j := compteDes + joursPalier*jourS
	if jourDe(now) >= j {
		return "confirme", limitesConfirme, ""
	}
	return "neuf", limitesNeuf, dateJour(j)
}

// Etat : GET /api/account. Une chaîne vide vaut « aucune » (null en JSON). Plus de TOTP,
// d'attente de récupération ni de retrait de TOTP ; plus de bannissement : un compte banni est
// effacé (D42-60), il n'a plus d'état.
type Etat struct {
	H                          [16]byte
	CreeLe, Palier, ConfirmeLe string
	Limites                    Limites
	SalonsActifs               int
}

// ligneEtat : ce que l'état et l'export lisent du compte.
type ligneEtat struct {
	cree, des, vuMois int64
}

func (s *Service) lireEtat(h [16]byte) (ligneEtat, error) {
	var l ligneEtat
	err := s.db.QueryRow(`SELECT cree_jour, compte_des, vu_mois FROM comptes WHERE h=?`, h[:]).Scan(&l.cree, &l.des, &l.vuMois)
	if errors.Is(err, sql.ErrNoRows) {
		return l, ErrSession
	}
	return l, err
}

func (s *Service) nSalonsActifs(h [16]byte) (int, error) {
	if s.salonsActifs == nil {
		return 0, nil
	}
	return s.salonsActifs(h)
}

// Etat : état du compte de la session.
func (s *Service) Etat(c Courante) (Etat, error) {
	now := s.now()
	l, err := s.lireEtat(c.H)
	if err != nil {
		return Etat{}, err
	}
	n, err := s.nSalonsActifs(c.H)
	if err != nil {
		return Etat{}, err
	}
	et := Etat{H: c.H, CreeLe: dateJour(l.cree), SalonsActifs: n}
	et.Palier, et.Limites, et.ConfirmeLe = palier(l.des, now)
	o, r, err := s.OffreDuCompte(c.H)
	if err != nil {
		return Etat{}, err
	}
	et.Limites = avecOffre(et.Limites, o, r)
	return et, nil
}

// SessionExport : un appareil, au mois, sans nom (le nom chiffré n'est lisible que par
// l'appareil, qui l'ajoute lui-même).
type SessionExport struct {
	Ajoutee     string
	Persistante bool
	ParRecup    bool
}

// PasskeyExport : une passkey dans l'export (conception §3.6) : mois d'ajout, liée ou
// synchronisable, avec ou sans enveloppe PRF, clé publique COSE (portabilité).
type PasskeyExport struct {
	Ajoutee string
	BE, PRF bool
	ClePub  []byte
}

// Export : données du serveur sur ce compte (§12.4) : jours, mois, appareils, passkeys, salons.
// Aucune empreinte, enveloppe ni coffre : l'appareil y ajoute ce qu'il a
// déchiffré (profil, listes).
type Export struct {
	CreeLe, AncienneteDepuis, VuMois string
	SalonsActifs                     int
	Sessions                         []SessionExport
	Passkeys                         []PasskeyExport
}

func (s *Service) Export(c Courante) (Export, error) {
	et, err := s.Etat(c)
	if err != nil {
		return Export{}, err
	}
	l, err := s.lireEtat(c.H)
	if err != nil {
		return Export{}, err
	}
	vs, err := s.Sessions(c)
	if err != nil {
		return Export{}, err
	}
	x := Export{CreeLe: et.CreeLe, AncienneteDepuis: dateJour(l.des), VuMois: time.Unix(l.vuMois, 0).UTC().Format("2006-01"),
		SalonsActifs: et.SalonsActifs, Sessions: []SessionExport{}, Passkeys: []PasskeyExport{}}
	for _, v := range vs {
		x.Sessions = append(x.Sessions, SessionExport{v.Ajoutee, v.Persistante, v.ParRecup})
	}
	rows, err := s.db.Query(`SELECT ajoutee_mois, be, EXISTS (SELECT 1 FROM enveloppes e WHERE e.cred_id = passkeys.cred_id),
		cle_pub FROM passkeys WHERE h=? ORDER BY ajoutee_mois, cred_id`, c.H[:])
	if err != nil {
		return Export{}, err
	}
	defer rows.Close()
	for rows.Next() {
		var p PasskeyExport
		var m int64
		if err := rows.Scan(&m, &p.BE, &p.PRF, &p.ClePub); err != nil {
			return Export{}, err
		}
		p.Ajoutee = time.Unix(m, 0).UTC().Format("2006-01")
		x.Passkeys = append(x.Passkeys, p)
	}
	return x, rows.Err()
}
