package share

import (
	"crypto/sha256"
	"database/sql"
	"time"
)

// Pierres tombales de la modération (D42-77, décision du propriétaire du 3 décembre 2026).
//
// Quand l'administration détruit un partage ou un salon depuis le tableau de bord (lien collé,
// ou salon signalé), le serveur garde, pour ce seul lien, une ligne de la table moderations :
// l'empreinte de son vérificateur (EmpreinteModeration : SHA-256 d'une étiquette fixe et de
// V_accès, lui-même SHA-256 de K_accès ; jamais le lien, K_lien ni K_accès) et le jour de fin
// (minuit UTC). Rien d'autre : ni contenu, ni nom, ni adresse IP, ni catégorie, ni heure à la
// seconde ; le seul motif possible est « modération » (la table elle-même), il n'est donc pas
// écrit. Qui rouvre ce lien reçoit 404 {"error":"moderated"} au lieu de 404 not_found ; tout
// autre lien inconnu garde la réponse uniforme (aucun oracle : seule une personne qui a le lien
// peut calculer V_accès). La ligne vit DureeModeration, arrondie au minuit UTC suivant (30 à
// 31 jours), puis la passe de nettoyage (Sweep) l'efface.

// DureeModeration : durée de vie d'une pierre tombale (avant l'arrondi au jour).
const DureeModeration = 30 * 24 * time.Hour

// etiquetteModeration : séparation de domaine (l'empreinte n'est égale à aucune colonne d'une
// autre table, access_v compris).
const etiquetteModeration = "shhgone/moderation/v1"

// La table moderations est créée par store.Open (store.ModerationsSchema).

// EmpreinteModeration : empreinte gardée pour le vérificateur v (32 octets) ; nil sinon.
func EmpreinteModeration(v []byte) []byte {
	if len(v) != 32 {
		return nil
	}
	h := sha256.New()
	h.Write([]byte(etiquetteModeration))
	h.Write(v)
	return h.Sum(nil)
}

// finModeration : minuit UTC qui suit now + DureeModeration.
func finModeration(now time.Time) int64 {
	t := now.Add(DureeModeration).Unix()
	return (t/86400 + 1) * 86400
}

// PoserModeration : pierre tombale du vérificateur v (V_accès d'un partage ou d'un salon),
// posée ou prolongée. db : shares.db.
func PoserModeration(db *sql.DB, v []byte, now time.Time) error {
	e := EmpreinteModeration(v)
	if e == nil {
		return ErrBadRequest
	}
	fin := finModeration(now)
	_, err := db.Exec(`INSERT INTO moderations(empreinte, fin) VALUES(?, ?)
		ON CONFLICT(empreinte) DO UPDATE SET fin=max(fin, excluded.fin)`, e, fin)
	return err
}

// EstModere : une pierre tombale non échue existe pour le vérificateur v. Une erreur de base
// rend faux : la réponse reste alors l'ordinaire « introuvable ».
func EstModere(db *sql.DB, v []byte, now time.Time) bool {
	e := EmpreinteModeration(v)
	if e == nil {
		return false
	}
	var un int
	err := db.QueryRow(`SELECT 1 FROM moderations WHERE empreinte=? AND fin>?`, e, now.Unix()).Scan(&un)
	return err == nil
}

// JourModeration : jour (minuit UTC) de la dernière destruction par la modération du
// vérificateur v, tant que sa pierre tombale vit : la fin gardée moins DureeModeration et le jour
// d'arrondi (finModeration). ok faux sinon, ou sur une erreur de base. Sert à répondre « déjà
// supprimé par Shhgone le … » au lieu de « introuvable » (campagne d'essais du 6 décembre,
// ADMIN-19) ; rien de plus n'est gardé pour cela.
func JourModeration(db *sql.DB, v []byte, now time.Time) (time.Time, bool) {
	e := EmpreinteModeration(v)
	if e == nil {
		return time.Time{}, false
	}
	var fin int64
	if err := db.QueryRow(`SELECT fin FROM moderations WHERE empreinte=? AND fin>?`, e, now.Unix()).Scan(&fin); err != nil {
		return time.Time{}, false
	}
	return time.Unix(fin-int64(DureeModeration/time.Second)-86400, 0).UTC(), true
}

// PurgerModerations : efface les pierres tombales échues ; rend leur nombre.
func PurgerModerations(db *sql.DB, now time.Time) (int64, error) {
	res, err := db.Exec(`DELETE FROM moderations WHERE fin<=?`, now.Unix())
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

// Modere : le partage de K_accès a été détruit par la modération (pierre tombale non échue).
func (s *Service) Modere(kAcces []byte) bool {
	return EstModere(s.DB, Verifier(kAcces), s.Now())
}

// ModererAdmin : DestroyAdmin, puis pierre tombale de ce partage (seulement s'il existait).
// Partage introuvable : ErrNotFound, rien n'est posé (aucune ligne pour un lien inconnu).
func (s *Service) ModererAdmin(kAcces []byte) error {
	if err := s.DestroyAdmin(kAcces); err != nil {
		return err
	}
	// Une erreur d'écriture n'annule pas la destruction (faite) : le lien dira seulement
	// « n'existe plus », comme pour un salon (salon.Manager.detruireAdmin).
	_ = PoserModeration(s.DB, Verifier(kAcces), s.Now())
	return nil
}
