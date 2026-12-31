package annuaire

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/binary"
	"errors"
	"strings"

	"github.com/skoow/shhdrop/server/internal/compte"
)

// Boîte de demandes (conception de la messagerie §6 ; plan de l'étape 1, tâche 7). Chaque entrée
// a sa boîte, Boite(s_boite), où l'on dépose sans session, contre un jeton de demande, une demande
// scellée de compte.TailleDemande octets ; seul l'appareil qui tient s_boite (coffre privé) la
// relève et l'efface. Le serveur garde le dépôt tel quel (table demandes, compte/base.go) et ne
// sait pas l'ouvrir.

// EtiquetteBoite : préfixe haché de la boîte (ETIQUETTE_BOITE du moteur).
const EtiquetteBoite = "shhgone/v1/boite-demandes"

// LotDemandes : dépôts rendus au plus par Relever, effacés au plus par Acquitter.
const LotDemandes = 32

// ErrPreuve : s_boite n'est pas le secret de la boîte demandée.
var ErrPreuve = errors.New("preuve")

// Boite : SHA-256(« shhgone/v1/boite-demandes » ‖ s_boite)[:16] (boite_demandes du moteur).
func Boite(s [32]byte) [16]byte {
	h := sha256.Sum256(append([]byte(EtiquetteBoite), s[:]...))
	return [16]byte(h[:16])
}

// Depot : une demande déposée, son numéro (pour Acquitter) et le jour du dépôt (jours depuis 1970
// UTC), contre lequel l'appareil juge l'âge de l'entrée signée de la demande (verifier_demande).
type Depot struct {
	N    int64
	Blob []byte
	Jour uint32
}

// Deposer : garde la demande d dans la boîte contre un jeton de demande dépensé. Boîte inconnue
// ou d'une identité échue, ou pleine (compte.DemandesParBoite) : jeton dépensé, rien n'est gardé, même réponse (le
// déposant n'apprend pas si la boîte existe). Refus : taille (ErrRequete, jeton non dépensé) ;
// jeton (ErrJeton).
func (s *Service) Deposer(boite [16]byte, d, jeton []byte) error {
	if len(d) != compte.TailleDemande {
		return ErrRequete
	}
	if err := s.jetons.verifier(Demande, jeton); err != nil {
		return err
	}
	var r [8]byte
	rand.Read(r[:])
	return s.tx(func(tx *sql.Tx) error {
		if err := s.jetons.marquer(tx, jeton); err != nil {
			return err
		}
		_, err := tx.Exec(`INSERT INTO demandes(boite, n, blob, jour) SELECT ?1, ?2, ?3, ?4
			WHERE EXISTS (SELECT 1 FROM annuaire WHERE boite=?1 AND (fin_jour IS NULL OR fin_jour > ?4)) AND (SELECT count(*) FROM demandes WHERE boite=?1) < ?5`,
			boite[:], int64(binary.BigEndian.Uint64(r[:])>>11), d, s.now().Unix()/jourS*jourS, compte.DemandesParBoite)
		return err
	})
}

// prouver : sb est le secret de boite (comparaison à temps constant).
func prouver(boite [16]byte, sb [32]byte) error {
	b := Boite(sb)
	if subtle.ConstantTimeCompare(b[:], boite[:]) != 1 {
		return ErrPreuve
	}
	return nil
}

// Curseur : dernier dépôt d'un lot relevé (jour, numéro).
type Curseur struct {
	Jour uint32 `json:"jour"`
	N    int64  `json:"n"`
}

const sqlReleve = `SELECT n, blob, jour / ? FROM demandes WHERE boite=? AND (jour, n) > (?, ?) ORDER BY jour, n LIMIT ?`

// Relever : au plus LotDemandes dépôts de la boîte avec leur jour, après apres (nil : depuis le
// début), du plus ancien jour au plus récent (dans un jour, ordre du numéro, tiré au hasard) ;
// aucun : liste vide. Refus : sb faux (ErrPreuve).
func (s *Service) Relever(boite [16]byte, sb [32]byte, apres *Curseur) ([]Depot, error) {
	if err := prouver(boite, sb); err != nil {
		return nil, err
	}
	j, n := int64(-1), int64(0)
	if apres != nil {
		j, n = int64(apres.Jour)*jourS, apres.N
	}
	rows, err := s.lecture.Query(sqlReleve, jourS, boite[:], j, n, LotDemandes)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Depot{}
	for rows.Next() {
		var d Depot
		if err := rows.Scan(&d.N, &d.Blob, &d.Jour); err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

// Acquitter : efface les dépôts ns (1 à LotDemandes numéros ; inconnus : ignorés) de la boîte.
// Refus : ErrRequete ; sb faux (ErrPreuve).
func (s *Service) Acquitter(boite [16]byte, sb [32]byte, ns []int64) error {
	if len(ns) < 1 || len(ns) > LotDemandes {
		return ErrRequete
	}
	if err := prouver(boite, sb); err != nil {
		return err
	}
	args := make([]any, 1, 1+len(ns))
	args[0] = boite[:]
	for _, n := range ns {
		args = append(args, n)
	}
	_, err := s.db.Exec(`DELETE FROM demandes WHERE boite=? AND n IN (?`+strings.Repeat(",?", len(ns)-1)+`)`, args...)
	return err
}
