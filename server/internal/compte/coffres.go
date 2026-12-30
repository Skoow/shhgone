package compte

import (
	"database/sql"
	"encoding/binary"
	"errors"
)

// Coffres (conception §21.2.2, §21.6.2) : « SHH-PROF1 » (profil) et « SHH-ACCT1 »
// (privé, chiffré par K_compte seulement) ; chacun = en-tête (9) ‖ gen (8, gros-boutiste) ‖
// nonce (12) ‖ chiffré du clair bourré au palier (4, 16, 64 ou 256 Kio) ‖ étiquette (16). Le
// serveur n'ouvre jamais un coffre : il vérifie la forme, le palier et que gen dépasse if_gen
// (le gen est dans l'AD : le client le refuse s'il ne correspond pas), et garde le plus grand. gen vaut
// if_gen + 1, sauf après une restauration de comptes.db : l'app remet sa copie au-dessus du plus grand vu.

// Coffre : sorte de coffre.
type Coffre uint8

const (
	Profil Coffre = iota + 1
	Prive
)

func (c Coffre) colonnes() (blob, gen, magic string) {
	if c == Profil {
		return "blob_profil", "gen_profil", "SHH-PROF1"
	}
	return "blob_prive", "gen_prive", "SHH-ACCT1"
}

// genMax : plus grand entier exact du site.
const genMax = 1<<53 - 1

// genDe : gen d'un coffre de forme exacte, sinon 0 (jamais celui d'un coffre écrit).
func genDe(c Coffre, b []byte) uint64 {
	if c != Profil && c != Prive {
		return 0
	}
	_, _, magic := c.colonnes()
	switch len(b) {
	case 4096 + 45, 16384 + 45, 65536 + 45, 262144 + 45:
	default:
		return 0
	}
	if string(b[:9]) != magic {
		return 0
	}
	return binary.BigEndian.Uint64(b[9:17])
}

// LireCoffre : le coffre et son gen. Le coffre privé (secrets de la messagerie) ne se lit depuis le site
// que pour supprimer le compte et ses identités ajoutées : juste après un geste de passkey ou la clé de récupération,
// les deux tant qu'un téléphone est à prévenir (attend) ; sans téléphone, une seule en connecterait déjà un, qui lit tout.
func (s *Service) LireCoffre(c Courante, sorte Coffre) ([]byte, uint64, error) {
	if sorte != Profil && sorte != Prive {
		return nil, 0, ErrRequete
	}
	if sorte == Prive && c.Site {
		attend, err := s.attend(s.lecture, c, s.now())
		if err != nil {
			return nil, 0, err
		}
		if attend || !c.Geste && !(c.Recente && s.cleProuvee(c)) {
			return nil, 0, ErrRecent
		}
	}
	col, gcol, _ := sorte.colonnes()
	var b []byte
	var g uint64
	err := s.lecture.QueryRow(`SELECT `+col+`, `+gcol+` FROM comptes WHERE h=?`, c.H[:]).Scan(&b, &g)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, 0, ErrSession
	}
	return b, g, err
}

// EcrireCoffre : écrit blob si le gen du serveur est ifGen (sinon ErrConflit, avec le gen du
// serveur) ; blob doit porter un gen plus grand. App seulement. 600 écritures par heure pour les deux coffres
// ensemble (une écriture refusée pour conflit compte : elle a été tentée).
func (s *Service) EcrireCoffre(c Courante, sorte Coffre, ifGen uint64, blob []byte) (uint64, error) {
	neuf := genDe(sorte, blob)
	if neuf <= ifGen || neuf > genMax {
		return 0, ErrRequete
	}
	if c.Site {
		return 0, ErrSorte
	}
	now := s.now()
	if !s.lim.AllowEcritureCoffre(c.H) {
		return 0, ErrLimit{heureSuivante(now)}
	}
	col, gcol, _ := sorte.colonnes()
	var gen uint64
	err := s.txDe(c, func(tx *sql.Tx) error {
		if err := tx.QueryRow(`SELECT `+gcol+` FROM comptes WHERE h=?`, c.H[:]).Scan(&gen); err != nil {
			return err
		}
		if gen != ifGen {
			return ErrConflit{gen}
		}
		gen = neuf
		_, err := tx.Exec(`UPDATE comptes SET `+col+`=?, `+gcol+`=? WHERE h=?`, blob, gen, c.H[:])
		return err
	})
	if err != nil {
		return 0, err
	}
	return gen, nil
}
