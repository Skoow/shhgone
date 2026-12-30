package compte

import (
	"database/sql"
	"errors"
	"time"
)

// Paramètres du compte (conception du compte §8.6, §12.4, §21.6.2 ; conception du compte par
// passkey §3.6, §6.4) : état et export. Toujours par une session.

// Etat : GET /api/account. Une chaîne vide vaut « aucune » (null en JSON). Plus de TOTP,
// d'attente de récupération ni de retrait de TOTP ; plus de bannissement : un compte banni
// n'a plus de session (D42-167).
type Etat struct {
	H       [16]byte
	CreeLe  string
	Demande *DemandeVue // nouvel appareil en attente (D42-119), nil : aucune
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

// Etat : état du compte de la session.
func (s *Service) Etat(c Courante) (Etat, error) {
	l, err := s.lireEtat(c.H)
	if err != nil {
		return Etat{}, err
	}
	d, err := s.demandeDe(c.H)
	if err != nil {
		return Etat{}, err
	}
	return Etat{H: c.H, CreeLe: dateJour(l.cree), Demande: d}, nil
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

// Export : données du serveur sur ce compte (§12.4) : jours, mois, appareils, passkeys,
// entrée de l'annuaire.
// Aucune empreinte, enveloppe ni coffre : l'appareil y ajoute ce qu'il a
// déchiffré (profil, listes).
type Export struct {
	// Plus d'« ancienneté depuis » (retirée le 6 décembre, campagne d'essais, ADMIN-3).
	CreeLe, VuMois string
	PseudoChanges  []string // jours des 3 derniers changements comptés, le plus récent d'abord
	Sessions       []SessionExport
	Passkeys       []PasskeyExport
	Appareils      []AppareilExport
	Demande        *DemandeVue     // nouvel appareil en attente, nil : aucune
	PauseAppareil  string          // aucune demande avant ce jour, après un refus ; vide : aucune
	Annuaire       *AnnuaireExport // nil : aucune entrée
}

// AnnuaireExport : entrée de l'annuaire du compte (messagerie, ddlAnnuaire). Niveau lu de ce que
// le serveur garde : « trouvable » (pseudo en clair), « introuvable » (sans pseudo, aussi après un changement de pseudo jusqu'à la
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
		PseudoChanges: []string{}, Sessions: []SessionExport{}, Passkeys: []PasskeyExport{},
		Appareils: []AppareilExport{}, Demande: et.Demande}
	var jours [PseudoChangementsAn]int64
	var pause int64
	if err := s.db.QueryRow(`SELECT pseudo_jour, pseudo_jour2, pseudo_jour3, refus_fin FROM comptes WHERE h=?`, c.H[:]).
		Scan(&jours[0], &jours[1], &jours[2], &pause); err != nil {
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
	var pseudo sql.NullString
	err = s.db.QueryRow(`SELECT pseudo_affiche, ik, boite, (SELECT count(*) FROM kp WHERE kp.id = annuaire.id),
		(SELECT count(*) FROM demandes d WHERE d.boite = annuaire.boite)
		FROM annuaire WHERE h=?`, c.H[:]).Scan(&pseudo, &a.IK, &a.Boite, &a.KeyPackages, &a.Demandes)
	switch {
	case errors.Is(err, sql.ErrNoRows):
		return x, nil
	case err != nil:
		return Export{}, err
	}
	a.Niveau = "introuvable"
	if pseudo.Valid {
		a.Niveau, a.Pseudo = "trouvable", pseudo.String
	}
	x.Annuaire = &a
	return x, nil
}
