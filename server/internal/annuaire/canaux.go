package annuaire

import (
	"crypto/sha256"
	"slices"

	"github.com/skoow/shhdrop/server/internal/lecture"
)

// Publication de canal signalée (formats : engine/salon/src/canal.rs). Aucun abonné ne sait qui publie : la publication
// porte, scellés vers la clé du serveur, l'identité de son auteur et le certificat qui la lie à la clé qui signe. Le
// serveur ne reçoit ce bloc que d'un signalement, et ne l'ouvre qu'alors.
const (
	etiquetteCertificat = "shhgone/v1/canal/certificat"
	etiquettePublie     = "shhgone/v1/canal/publie"
	etiquetteAuteur     = "shhgone/v1/canal/auteur"
	// TaillePreuveCanal : canal 32 ‖ clé 32 ‖ numéro de clé u64 ‖ SHA-256(texte) 32 ‖ signature 64 ‖ bloc de l'auteur 1
	// 232.
	TaillePreuveCanal = 168 + 1120 + 96 + 16
)

// Canaux : ce que les boîtes font d'un canal signalé dont l'auteur est introuvable.
type Canaux interface {
	// SuspendreCanal : par la clé qui a signé, avec l'empreinte de la publication.
	SuspendreCanal(cle, publication [32]byte, motif uint8, texte []byte) error
	CanauxSuspendus() (int, error)
}

// OuvrirCanaux : canaux ouverts (SHH_CANAUX=1) ; avant toute requête. Rend la clé publique vers laquelle les apps
// scellent l'auteur.
func (s *Service) OuvrirCanaux(c Canaux) ([]byte, error) {
	cle, err := lecture.NouvelleCle(s.cles.Canaux)
	if err != nil {
		return nil, err
	}
	s.can, s.cleAuteurs = c, cle
	return cle.Publique(), nil
}

// publie : la clé Vise a signé cette publication, bloc compris. Seule l'empreinte du texte est vue.
func (r *Signalement) publie() bool {
	p := r.Canal
	if len(p) != TaillePreuveCanal || [32]byte(p[32:64]) != r.Vise {
		return false
	}
	bloc := sha256.Sum256(p[168:])
	return signe(p[32:64], slices.Concat([]byte(etiquettePublie), p[:32], p[64:104], bloc[:]), p[104:168])
}

// auteurCanal : l'identité que nomme le bloc de la preuve p ; faux : bloc illisible, ou certificat d'un autre.
func (s *Service) auteurCanal(p []byte) (ik [32]byte, ok bool) {
	o, err := s.cleAuteurs.OuvrirBloc(append([]byte(etiquetteAuteur), p[:64]...), p[168:])
	if err != nil || len(o) != 96 || !signe(o[:32], append([]byte(etiquetteCertificat), p[:64]...), o[32:]) {
		return ik, false
	}
	return [32]byte(o[:32]), true
}
