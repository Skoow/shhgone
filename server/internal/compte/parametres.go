package compte

import (
	"database/sql"
	"errors"
	"time"
)

// Paramètres du compte (conception du compte §8.6, §12.4, §21.6.2 ; conception du compte par
// passkey §3.6, §6.4) : état et export. Toujours par une session.

// Limites : ce que le compte permet (conception du compte §11) : salons créés par jour de Paris
// (D42-109, 8 décembre ; 0 : sans limite ; « salons vivants à la fois » avant), places
// (max_members, créateur compris), heures au plus.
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
	// D42-109 (8 décembre) : Gratuit, 1 salon créé par jour (1 ouvert à la fois avant, D42-87) ;
	// rejoindre sans limite.
	// D42-94 : plus de paliers « neuf » et « confirmé » (mêmes limites depuis D42-87) : un seul
	// jeu de limites gratuites, quel que soit l'âge du compte.
	// D42-102 (demande du propriétaire, 5 décembre) : 20 places pour toutes les offres (10 plus tôt
	// le même jour ; Gratuit 4, Plus et Pro 10 avant), le plafond technique des salons
	// (salon.SalonPlacesMax).
	limitesGratuit = Limites{Salons: 1, Places: 20, Heures: 24}
	// D42-109 : Plus et Pro sans limite de salons (Salons 0 ; 5 et 10 ouverts à la fois avant,
	// D42-86, D42-87) ; places 20 (D42-102). Durée d'un
	// salon (décision du propriétaire du 6 décembre, campagne d'essais) : Gratuit 1, 6, 12 ou
	// 24 h ; Plus, en plus, 3 jours (72 h) ; Pro, en plus, 3 et 7 jours (168 h) ; vérifiée à la
	// création et au renouvellement (salon.dureeSalonValide, puis Heures ici, plafond).
	limitesPlus = Limites{Salons: 0, Places: 20, Heures: 72, Offre: 1}
	limitesPro  = Limites{Salons: 0, Places: 20, Heures: 168, Offre: 2}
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

// limitesDe : limites gratuites, ou celles de l'offre o (1 Plus, 2 Pro) avec sa remise à neuf.
func limitesDe(o int, recharge int64) Limites {
	var l Limites
	switch o {
	case 1:
		l = limitesPlus
	case 2:
		l = limitesPro
	default:
		return limitesGratuit
	}
	l.Recharge = recharge
	return l
}

// Etat : GET /api/account. Une chaîne vide vaut « aucune » (null en JSON). Plus de TOTP,
// d'attente de récupération ni de retrait de TOTP ; plus de bannissement : un compte banni
// n'a plus de session (D42-167).
type Etat struct {
	H            [16]byte
	CreeLe       string
	Limites      Limites
	SalonsActifs int
	Demande      *DemandeVue // nouvel appareil en attente (D42-119), nil : aucune
}

// ligneEtat : ce que l'état et l'export lisent du compte.
type ligneEtat struct {
	cree, vuMois int64
}

func (s *Service) lireEtat(h [16]byte) (ligneEtat, error) {
	var l ligneEtat
	err := s.db.QueryRow(`SELECT cree_jour, vu_mois FROM comptes WHERE h=? AND `+nonBanni, h[:]).Scan(&l.cree, &l.vuMois)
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
	l, err := s.lireEtat(c.H)
	if err != nil {
		return Etat{}, err
	}
	n, err := s.nSalonsActifs(c.H)
	if err != nil {
		return Etat{}, err
	}
	o, r, err := s.OffreDuCompte(c.H)
	if err != nil {
		return Etat{}, err
	}
	d, err := s.demandeDe(c.H)
	if err != nil {
		return Etat{}, err
	}
	return Etat{H: c.H, CreeLe: dateJour(l.cree), Limites: limitesDe(o, r), SalonsActifs: n, Demande: d}, nil
}

// SessionExport : un appareil, au mois, sans nom (le nom chiffré n'est lisible que par
// l'appareil, qui l'ajoute lui-même).
type SessionExport struct {
	Ajoutee     string
	Persistante bool
	ParRecup    bool
	Passkey     bool
}

// PasskeyExport : une passkey dans l'export (conception §3.6) : mois d'ajout, liée ou
// synchronisable, avec ou sans enveloppe PRF, clé publique COSE (portabilité), dernier compteur de
// signatures.
type PasskeyExport struct {
	Ajoutee  string
	BE, PRF  bool
	ClePub   []byte
	Compteur int64
}

// AppareilExport : un appareil connu ou refusé (D42-119) : mois d'ajout, clé publique, mois
// de la dernière attestation (vide : aucune).
type AppareilExport struct {
	Ajoute  string
	Refuse  bool
	ClePub  []byte
	Atteste string
}

// Export : données du serveur sur ce compte (§12.4) : jours, mois, appareils, passkeys, salons,
// pass rattachés (leur nombre), entrée de l'annuaire.
// Aucune empreinte, enveloppe ni coffre : l'appareil y ajoute ce qu'il a
// déchiffré (profil, listes).
type Export struct {
	// Plus d'« ancienneté depuis » (retirée le 6 décembre, campagne d'essais, ADMIN-3).
	CreeLe, VuMois string
	PseudoChanges  []string // jours des 3 derniers changements comptés, le plus récent d'abord
	SalonsActifs   int
	Pass           int
	Sessions       []SessionExport
	Passkeys       []PasskeyExport
	Appareils      []AppareilExport
	Demande        *DemandeVue     // nouvel appareil en attente, nil : aucune
	PauseAppareil  string          // aucune demande avant ce jour, après un refus ; vide : aucune
	Annuaire       *AnnuaireExport // nil : aucune entrée
}

// AnnuaireExport : entrée de l'annuaire du compte (messagerie, ddlAnnuaire). Niveau lu de ce que
// le serveur garde : « trouvable » (pseudo en clair), « code » (clé de recherche sans pseudo),
// « introuvable » (sans clé de recherche, aussi après un changement de pseudo jusqu'à la
// prochaine écriture de l'entrée).
type AnnuaireExport struct {
	Niveau      string
	Pseudo      string // niveau « trouvable » seulement
	IK, Boite   []byte
	KeyPackages int
	Demandes    int // demandes de contact en attente dans la boîte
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
	x := Export{CreeLe: et.CreeLe, VuMois: time.Unix(l.vuMois, 0).UTC().Format("2006-01"),
		PseudoChanges: []string{}, SalonsActifs: et.SalonsActifs, Sessions: []SessionExport{}, Passkeys: []PasskeyExport{},
		Appareils: []AppareilExport{}, Demande: et.Demande}
	var jours [PseudoChangementsAn]int64
	var pause int64
	if err := s.db.QueryRow(`SELECT pseudo_jour, pseudo_jour2, pseudo_jour3, refus_fin,
		(SELECT count(*) FROM comptes_pass p WHERE p.h = comptes.h) FROM comptes WHERE h=?`, c.H[:]).
		Scan(&jours[0], &jours[1], &jours[2], &pause, &x.Pass); err != nil {
		return Export{}, err
	}
	for _, j := range jours {
		if j != 0 {
			x.PseudoChanges = append(x.PseudoChanges, dateJour(j))
		}
	}
	if s.now().Unix() < pause {
		x.PauseAppareil = dateJour(pause)
	}
	for _, v := range vs {
		x.Sessions = append(x.Sessions, SessionExport{v.Ajoutee, v.Persistante, v.ParRecup, v.Passkey})
	}
	rows, err := s.db.Query(`SELECT ajoutee_mois, be, EXISTS (SELECT 1 FROM enveloppes e WHERE e.cred_id = passkeys.cred_id),
		cle_pub, sign_count FROM passkeys WHERE h=? ORDER BY ajoutee_mois, cred_id`, c.H[:])
	if err != nil {
		return Export{}, err
	}
	defer rows.Close()
	for rows.Next() {
		var p PasskeyExport
		var m int64
		if err := rows.Scan(&m, &p.BE, &p.PRF, &p.ClePub, &p.Compteur); err != nil {
			return Export{}, err
		}
		p.Ajoutee = time.Unix(m, 0).UTC().Format("2006-01")
		x.Passkeys = append(x.Passkeys, p)
	}
	if err := rows.Err(); err != nil {
		return Export{}, err
	}
	if x.Appareils, err = s.appareilsExport(c.H); err != nil {
		return Export{}, err
	}
	var a AnnuaireExport
	var code bool
	var pseudo sql.NullString
	err = s.db.QueryRow(`SELECT cle_recherche IS NOT NULL, pseudo_affiche, ik, boite, (SELECT count(*) FROM kp WHERE kp.id = annuaire.id),
		(SELECT count(*) FROM demandes d WHERE d.boite = annuaire.boite)
		FROM annuaire WHERE h=?`, c.H[:]).Scan(&code, &pseudo, &a.IK, &a.Boite, &a.KeyPackages, &a.Demandes)
	switch {
	case errors.Is(err, sql.ErrNoRows):
		return x, nil
	case err != nil:
		return Export{}, err
	}
	switch {
	case pseudo.Valid:
		a.Niveau, a.Pseudo = "trouvable", pseudo.String
	case code:
		a.Niveau = "code"
	default:
		a.Niveau = "introuvable"
	}
	x.Annuaire = &a
	return x, nil
}
