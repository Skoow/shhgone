package share

import (
	"crypto/sha256"
	"database/sql"
	"time"
)

// Cause de la suppression d'un partage, pour son expéditeur (décision du propriétaire du
// 6 décembre 2026, campagne d'essais, n° 22).
//
// Quand un partage est supprimé avant son échéance par le filet des essais faux (plus de
// maxAttempts essais faux au total, essais.go), par son destinataire, après des signalements ou
// par son expéditeur (lien de gestion), le serveur garde une ligne de la table fins_partages : l'empreinte de son
// V_gestion (EmpreinteFin : SHA-256 d'une étiquette fixe et de V_gestion, lui-même SHA-256 de
// S_gestion ; jamais S_gestion, K_lien ni K_accès), un code de cause et l'instant de fin :
// l'échéance prévue du partage (expires_at, en secondes Unix, déjà arrondie au quart d'heure à
// la création ; au-delà, il aurait expiré de toute façon). Décision du propriétaire du
// 6 décembre (campagne d'essais, réponses finales, n° 3) : la cause est effacée à l'heure exacte
// de cette échéance, et non plus au minuit UTC qui suit. Rien d'autre : ni adresse IP, ni
// contenu, ni nom, ni heure de la suppression. Lue seulement tant que fin > maintenant (même avant
// le balayage) ; la ligne est effacée au premier passage du balayage (Sweep → PurgerFins) qui suit
// l'échéance. Un partage encore en envoi (pas d'échéance) ou déjà échu ne laisse aucune ligne.
// Seul qui a le lien de
// gestion peut calculer V_gestion et lire la cause (GET /api/manage/status, POST
// /api/manage/watch) : aucun oracle pour les destinataires, qui gardent la réponse uniforme
// « introuvable ».

// Causes (colonne cause). Les noms d'API (CauseAPI) sont ceux que lit le site (« Partages »,
// page de gestion) : wrong_password, recipient, report, owner.
const (
	// FinEssais : supprimé après plus de maxAttempts essais de mot de passe faux au total.
	FinEssais = 1
	// FinDestinataire : supprimé par le destinataire de la dernière ouverture (K_preuve et octroi).
	FinDestinataire = 2
	// FinSignalement : supprimé après assez de signalements (§7.6).
	FinSignalement = 3
	// FinExpediteur : supprimé par l'expéditeur (S_gestion), depuis n'importe quel appareil.
	FinExpediteur = 4
)

// CauseAPI : nom de la cause dans les réponses de l'API ; "" pour 0 ou un code inconnu.
func CauseAPI(c int) string {
	switch c {
	case FinEssais:
		return "wrong_password"
	case FinDestinataire:
		return "recipient"
	case FinSignalement:
		return "report"
	case FinExpediteur:
		return "owner"
	}
	return ""
}

// etiquetteFin : séparation de domaine (l'empreinte n'est égale à aucune autre colonne).
const etiquetteFin = "shhgone/fin-partage/v1"

// La table fins_partages est créée par store.Open (store.FinsSchema).

// EmpreinteFin : empreinte gardée pour V_gestion v (32 octets) ; nil sinon.
func EmpreinteFin(v []byte) []byte {
	if len(v) != 32 {
		return nil
	}
	h := sha256.New()
	h.Write([]byte(etiquetteFin))
	h.Write(v)
	return h.Sum(nil)
}

// finLue : ce qu'il faut pour poser la cause d'un partage, lu dans sa ligne encore présente.
type finLue struct {
	empreinte []byte
	fin       int64 // échéance prévue du partage (secondes Unix)
}

// lireFin : empreinte et échéance du partage id ; nil si la ligne manque, si le partage n'a pas
// encore d'échéance (envoi en cours) ou si elle est déjà passée (rien à dire ensuite).
func (s *Service) lireFin(id string) *finLue {
	var manageV []byte
	var exp sql.NullInt64
	if err := s.DB.QueryRow(`SELECT manage_v, expires_at FROM shares WHERE id=?`, id).Scan(&manageV, &exp); err != nil {
		return nil
	}
	e := EmpreinteFin(manageV)
	if e == nil {
		return nil
	}
	if !exp.Valid || exp.Int64 <= s.now() {
		return nil
	}
	return &finLue{e, exp.Int64}
}

// ecrireFin : pose la cause lue par lireFin, après la suppression réussie. Une erreur est
// ignorée : le lien de gestion dira seulement « supprimé ».
func (s *Service) ecrireFin(f *finLue, cause int) {
	if f == nil {
		return
	}
	_, _ = s.DB.Exec(`INSERT INTO fins_partages(empreinte, cause, fin) VALUES(?, ?, ?)
		ON CONFLICT(empreinte) DO UPDATE SET cause=excluded.cause, fin=max(fin, excluded.fin)`, f.empreinte, cause, f.fin)
}

// retirerAvecCause : retireOrNotFound, puis la cause posée si la suppression a eu lieu.
func (s *Service) retirerAvecCause(id string, grace bool, cause int) error {
	f := s.lireFin(id)
	if err := s.retireOrNotFound(id, grace); err != nil {
		return err
	}
	s.ecrireFin(f, cause)
	return nil
}

// CauseFin : cause de la fin du partage de S_gestion (FinEssais…), 0 si aucune n'est gardée
// (partage existant, supprimé par une autre voie, échu, ou lien inconnu). Une cause dont
// l'échéance est passée n'est jamais rendue, même si le balayage ne l'a pas encore effacée.
// Une erreur de base rend 0.
func (s *Service) CauseFin(sGestion []byte) int {
	e := EmpreinteFin(Verifier(sGestion))
	if e == nil {
		return 0
	}
	var cause int
	if err := s.DB.QueryRow(`SELECT cause FROM fins_partages WHERE empreinte=? AND fin>?`, e, s.now()).Scan(&cause); err != nil {
		return 0
	}
	return cause
}

// PurgerFins : efface les causes échues (fin <= maintenant, à la seconde) ; rend leur nombre.
func PurgerFins(db *sql.DB, now time.Time) (int64, error) {
	res, err := db.Exec(`DELETE FROM fins_partages WHERE fin<=?`, now.Unix())
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}
