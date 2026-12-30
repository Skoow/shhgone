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
	H      [16]byte
	CreeLe string
	// Telephone, Site : mois d'ouverture (« 2026-11 ») de la session de l'app et de celle du site ; vide : fermée.
	Telephone, Site string
	// Connu : le compte a un téléphone, session ouverte ou non, qui revient sans code ; PasskeyTelephone (cred_id) : la sienne,
	// retirable en le déconnectant (FermerTelephone) ; PasskeyRestante : celle d'un téléphone déconnecté, encore au compte.
	Connu                             bool
	PasskeyTelephone, PasskeyRestante string
	// Attente : la demande en cours (nil : aucune) ; Attend : un geste grave de cette session attendrait.
	Attente *Attente
	Attend  bool
	// CleAChanger : un geste demandé avec la clé de récupération a été refusé.
	CleAChanger bool
	// GenProfil : version du coffre de profil, que le site ne relit que si elle a changé.
	GenProfil int64
}

// ligneEtat : ce que l'état et l'export lisent du compte.
type ligneEtat struct {
	cree, vuMois int64
	jours        [PseudoChangementsAn]int64
	cle          int
	genProfil    int64
}

func (s *Service) lireEtat(h [16]byte) (ligneEtat, error) {
	var l ligneEtat
	err := s.lecture.QueryRow(`SELECT cree_jour, vu_mois, pseudo_jour, pseudo_jour2, pseudo_jour3, cle, gen_profil FROM comptes WHERE h=? AND `+nonBanni, h[:]).Scan(
		&l.cree, &l.vuMois, &l.jours[0], &l.jours[1], &l.jours[2], &l.cle, &l.genProfil)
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
	et := Etat{H: c.H, CreeLe: dateJour(l.cree), CleAChanger: l.cle == cleAChanger, GenProfil: l.genProfil}
	now := s.now()
	if et.Attente, err = attenteDe(s.lecture, c.H, now); err != nil {
		return Etat{}, err
	}
	if et.Attend, err = s.attend(s.lecture, c, now); err != nil {
		return Etat{}, err
	}
	if err = s.lecture.QueryRow(`SELECT coalesce(max(mois) FILTER (WHERE site=0), ''), coalesce(max(mois) FILTER (WHERE site=1), '')
		FROM (SELECT site, strftime('%Y-%m', cree_mois, 'unixepoch') AS mois FROM sessions WHERE h=? AND expire_jour>?)`,
		c.H[:], now.Unix()).Scan(&et.Telephone, &et.Site); err != nil {
		return Etat{}, err
	}
	var cred string
	err = s.lecture.QueryRow(`SELECT coupe=0, coalesce(cred, '') FROM appareils WHERE h=?`, c.H[:]).Scan(&et.Connu, &cred)
	if errors.Is(err, sql.ErrNoRows) {
		err = nil
	}
	if et.Connu {
		et.PasskeyTelephone = cred
	} else {
		et.PasskeyRestante = cred
	}
	return et, err
}

// PasskeyExport : une passkey dans l'export (conception §3.6) : mois d'ajout, liée ou
// synchronisable, avec ou sans enveloppe PRF, clé publique COSE (portabilité), dernier compteur de
// signatures.
type PasskeyExport struct {
	Ajoutee  string
	BE, PRF  bool
	ClePub   []byte
	Compteur int64
	Seule    bool // Passkey.Seule
}

// TelephoneExport : le téléphone du compte : mois d'ajout, déconnecté depuis le site, mois de la dernière
// attestation (vide : aucune).
type TelephoneExport struct {
	Ajoute  string
	Coupe   bool
	Atteste string
}

// Export : données du serveur sur ce compte (§12.4) : jours, mois, téléphone, passkeys,
// entrée de l'annuaire.
// Aucune empreinte, enveloppe ni coffre : l'appareil y ajoute ce qu'il a
// déchiffré (profil, listes).
type Export struct {
	CreeLe, VuMois string
	PseudoChanges  []string // jours des 3 derniers changements comptés, le plus récent d'abord
	SessionMois    string   // mois d'ouverture de cette session
	Passkeys       []PasskeyExport
	Telephone      *TelephoneExport // nil : aucun
	Annuaire       *AnnuaireExport  // nil : aucune entrée
	Cle            int              // comptes.cle
	Attente        *Attente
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
	l, err := s.lireEtat(c.H)
	if err != nil {
		return Export{}, err
	}
	var ouverte int64
	if err := s.lecture.QueryRow(`SELECT cree_mois FROM sessions WHERE t_v=?`, c.tv[:]).Scan(&ouverte); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			err = ErrSession
		}
		return Export{}, err
	}
	x := Export{CreeLe: dateJour(l.cree), Cle: l.cle, VuMois: time.Unix(l.vuMois, 0).UTC().Format("2006-01"),
		SessionMois: time.Unix(ouverte, 0).UTC().Format("2006-01"), PseudoChanges: []string{}, Passkeys: []PasskeyExport{}}
	for _, j := range l.jours {
		if j != 0 {
			x.PseudoChanges = append(x.PseudoChanges, dateJour(j))
		}
	}
	rows, err := s.lecture.Query(`SELECT ajoutee_mois, be, EXISTS (SELECT 1 FROM enveloppes e WHERE e.cred_id = passkeys.cred_id),
		cle_pub, sign_count, seule FROM passkeys WHERE h=? ORDER BY ajoutee_mois, cred_id`, c.H[:])
	if err != nil {
		return Export{}, err
	}
	defer rows.Close()
	for rows.Next() {
		var p PasskeyExport
		var m int64
		if err := rows.Scan(&m, &p.BE, &p.PRF, &p.ClePub, &p.Compteur, &p.Seule); err != nil {
			return Export{}, err
		}
		p.Ajoutee = time.Unix(m, 0).UTC().Format("2006-01")
		x.Passkeys = append(x.Passkeys, p)
	}
	if err := rows.Err(); err != nil {
		return Export{}, err
	}
	if x.Attente, err = attenteDe(s.lecture, c.H, s.now()); err != nil {
		return Export{}, err
	}
	if x.Telephone, err = s.telephoneExport(c.H); err != nil {
		return Export{}, err
	}
	var a AnnuaireExport
	var pseudo sql.NullString
	err = s.lecture.QueryRow(`SELECT pseudo_affiche, ik, boite, (SELECT count(*) FROM kp WHERE kp.id = annuaire.id),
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
