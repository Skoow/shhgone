package annuaire

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"io"
	"io/fs"
	"maps"
	"sync"
	"syscall"

	"github.com/skoow/shhdrop/server/internal/blob"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/lecture"
	"github.com/skoow/shhdrop/server/internal/offres"
	"github.com/skoow/shhdrop/server/internal/segments"
)

// Moments publics (D42-280, D42-285 ; conception docs/conception/specs/2026-12-31-moments-publics-design.md), fermés
// sans Config.Moments. Le serveur garde des octets chiffrés, au format des fichiers (segments), et l'énoncé signé par
// l'auteur ; ni légende, ni nom, ni clé. Tout est prouvé par la clé d'identité, sans session.

const (
	EtiquetteMoment            = lecture.EtiquetteMoment
	EtiquetteMomentGeste       = "shhgone/v1/geste-moment"
	EtiquetteMomentSignalement = "shhgone/v1/signalement-moment"

	// MomentPhoto, MomentVideo : sortes, 10 de chaque par jour et par identité (limits.MomentsParJour).
	MomentPhoto = 1
	MomentVideo = 2
	// seuilMoment : comptes différents de 30 jours qui masquent un Moment ; « Danger pour un enfant » : un seul
	// signalement.
	seuilMoment = 10
	// envoiMoment : heures laissées pour finir un envoi.
	envoiMoment = 2
	// preuveJours : garde d'un Moment retiré, le temps de contester.
	preuveJours = 30
)

// morceauxMoment : morceaux de 64 Kio au plus, des paliers du moteur (engine/core/src/format.rs) : 5 Mio pour une
// photo, 50 Mio pour une vidéo (3 min, D42-290).
var morceauxMoment = [...]int{MomentPhoto: 80, MomentVideo: 800}

// États d'un Moment.
const (
	MomentVisible = iota
	MomentMasque
	MomentLaisse // laissé en ligne par le propriétaire : plus jamais masqué tout seul
	MomentRetire
)

// Gestes de l'auteur (GesteMoment).
const (
	gesteLister    = 0
	gesteSupprimer = 1
	gesteContester = 2
	gestePublier   = 3
)

// DecisionMoment : décision du propriétaire sur un dossier.
type DecisionMoment uint8

const (
	LaisserMoment DecisionMoment = iota + 1
	RetirerMoment
	RetirerBloquerMoment // retiré, et l'auteur au niveau suivant de l'échelle
)

// ErrMomentsPleins : plus de place pour les Moments.
var ErrMomentsPleins = errors.New("moments pleins")

type moments struct {
	st      *blob.Store
	gele    func() bool
	max     int64
	placeMu sync.Mutex // une création ou un ménage à la fois : la place libre, et une ligne jamais vue sans son fichier
	flux    segments.Streams
	mu      sync.Mutex
	lus     map[[32]byte]int64 // octets servis par droit de lecture (segments.ReadBudget)
	vues    map[[16]byte]int64 // lectures pas encore écrites : au ménage, sans l'heure de chacune
}

func nomMoment(m []byte) string { return base64.RawURLEncoding.EncodeToString(m) }

// OuvrirMoments : Moments publics dans st, max octets au plus ; gele : publications suspendues. À appeler avant de
// servir, même fermés (Config.Moments), pour effacer ceux déjà gardés.
func (s *Service) OuvrirMoments(st *blob.Store, max int64, gele func() bool) error {
	s.mom.st, s.mom.max, s.mom.gele, s.mom.lus, s.mom.vues = st, max, gele, map[[32]byte]int64{}, map[[16]byte]int64{}
	return s.PurgerMoments()
}

// MomentsOuverts : Config.Moments.
func (s *Service) MomentsOuverts() bool { return s.momentsOuverts }

// Moment : ce que l'auteur IK signe. M : numéro tiré au hasard par l'app. Empreinte : SHA-256 des octets chiffrés.
type Moment struct {
	IK        [32]byte
	M         [16]byte
	Sorte     uint8
	Morceaux  int
	Jour      uint32
	Empreinte [32]byte
	Sig       [64]byte
}

func (m *Moment) enonce() []byte {
	o := binary.BigEndian.AppendUint32([]byte(EtiquetteMoment), m.Jour)
	o = append(append(append(o, m.IK[:]...), m.M[:]...), m.Sorte)
	return append(binary.BigEndian.AppendUint32(o, uint32(m.Morceaux)), m.Empreinte[:]...)
}

// PublierMoment : place réservée pour le Moment m, dont les segments suivent ; visible après le dernier. geste :
// signature du geste « publier », jamais gardée ni montrée : m.Sig, que tout le monde lit, ne suffit pas pour remettre
// en ligne un Moment supprimé. Même demande rejouée : même réponse. Refus : ErrRequete (forme, signature, numéro pris) ;
// ErrSansEntree (identité inconnue, introuvable ou jetable) ; ErrBloque ; compte.ErrLimit (10 photos, 10 vidéos par
// jour) ; ErrMomentsPleins ; boites.EspaceManque ; ErrJeton.
func (s *Service) PublierMoment(m Moment, geste [64]byte, jetons ...[]byte) error {
	if m.Sorte != MomentPhoto && m.Sorte != MomentVideo || m.Morceaux < 1 || m.Morceaux > morceauxMoment[m.Sorte] ||
		!signe(m.IK[:], m.enonce(), m.Sig[:]) ||
		!s.gesteSigne(&GesteMoment{IK: m.IK, M: m.M, Jour: m.Jour, Texte: m.Sig[:], Sig: geste}, gestePublier) {
		return ErrRequete
	}
	deposes, err := s.jetonsEspace(jetons)
	if err != nil {
		return err
	}
	s.mom.placeMu.Lock()
	defer s.mom.placeMu.Unlock()
	pris, err := s.mom.st.UsedBytes()
	if err != nil {
		return err
	}
	taille := segments.TotalSize(m.Morceaux)
	existe := false
	err = s.tx(func(tx *sql.Tx) error {
		var id []byte
		err := tx.QueryRow(`SELECT id FROM annuaire WHERE ik=? AND cle_recherche IS NOT NULL AND coalesce(jetable, 0)=0 AND (fin_jour IS NULL OR fin_jour > ?2)`, m.IK[:], int64(s.jour())*jourS).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			return ErrSansEntree
		}
		if err != nil {
			return err
		}
		if err := s.bloque(tx, [16]byte(id), niveauContacts); err != nil {
			return err
		}
		var sig []byte
		switch err := tx.QueryRow(`SELECT sig FROM moments WHERE m=?`, m.M[:]).Scan(&sig); {
		case err == nil && bytes.Equal(sig, m.Sig[:]):
			existe = true
			return nil
		case err == nil:
			return ErrRequete
		case !errors.Is(err, sql.ErrNoRows):
			return err
		}
		if s.mom.gele() || pris+taille > s.mom.max {
			return ErrMomentsPleins
		}
		// Dans l'autre base : si la suite échoue, PurgerMoments rend cette place.
		if err := s.places.PlacerMoment(m.IK, m.M, m.Morceaux, deposes); err != nil {
			return err
		}
		if !s.lim.AllowMoment([16]byte(id), m.Sorte) {
			return compte.ErrLimit{Retry: s.lim.JourRetry()}
		}
		_, err = tx.Exec(`INSERT INTO moments(m, id, sorte, morceaux, jour, empreinte, sig, fin, masque) VALUES(?,?,?,?,?,?,?,?,?)`,
			m.M[:], id, m.Sorte, m.Morceaux, m.Jour, m.Empreinte[:], m.Sig[:], s.heure()+envoiMoment, make([]byte, (segments.SegmentCount(m.Morceaux)+7)/8))
		return err
	})
	if err != nil || existe {
		return err
	}
	if err := s.mom.st.Reserve(nomMoment(m.M[:]), taille); err != nil {
		_, derr := s.db.Exec(`DELETE FROM moments WHERE m=?`, m.M[:])
		if errors.Is(err, blob.ErrNoAllocate) || errors.Is(err, syscall.ENOSPC) || errors.Is(err, syscall.EDQUOT) {
			err = ErrMomentsPleins
		}
		return errors.Join(err, derr)
	}
	return nil
}

func (s *Service) heure() int64 { return s.now().Unix() / 3600 }

// EnvoiMoment : le Moment m attend encore des segments.
func (s *Service) EnvoiMoment(m [16]byte) (ouvert bool, err error) {
	err = s.lecture.QueryRow(`SELECT EXISTS(SELECT 1 FROM moments WHERE m=? AND masque IS NOT NULL)`, m[:]).Scan(&ouvert)
	return ouvert, err
}

// RecevoirMoment : segment n du Moment m, écrit puis noté ; déjà reçu : rien. Au dernier, l'ensemble doit avoir
// l'empreinte signée, sinon tout est effacé. Refus : segments.ErrNotFound ; segments.ErrBadRequest.
func (s *Service) RecevoirMoment(m [16]byte, n int, corps []byte) error {
	var morceaux int
	var masque, empreinte []byte
	err := s.lecture.QueryRow(`SELECT morceaux, masque, empreinte FROM moments WHERE m=? AND masque IS NOT NULL`, m[:]).Scan(&morceaux, &masque, &empreinte)
	if errors.Is(err, sql.ErrNoRows) {
		return segments.ErrNotFound
	}
	if err != nil {
		return err
	}
	if n < 0 || n >= segments.SegmentCount(morceaux) || len(corps) != segments.SegmentSize(morceaux, n) {
		return segments.ErrBadRequest
	}
	// Déjà reçu : rien à écrire ; si c'était le dernier, la fin a manqué et se refait.
	if masque[n/8]&(1<<(n%8)) == 0 {
		if err := s.mom.st.WriteAtSync(nomMoment(m[:]), segments.SegOffset(morceaux, n), corps); err != nil {
			if errors.Is(err, fs.ErrNotExist) {
				return segments.ErrNotFound
			}
			return err
		}
	}
	complet := false
	err = s.tx(func(tx *sql.Tx) error {
		err := tx.QueryRow(`SELECT masque FROM moments WHERE m=? AND masque IS NOT NULL`, m[:]).Scan(&masque)
		if errors.Is(err, sql.ErrNoRows) {
			return segments.ErrNotFound
		}
		if err != nil {
			return err
		}
		masque[n/8] |= 1 << (n % 8)
		complet = true
		for i := range segments.SegmentCount(morceaux) {
			complet = complet && masque[i/8]&(1<<(i%8)) != 0
		}
		_, err = tx.Exec(`UPDATE moments SET masque=? WHERE m=?`, masque, m[:])
		return err
	})
	if err != nil || !complet {
		return err
	}
	return s.finirMoment(m, segments.TotalSize(morceaux), empreinte)
}

func (s *Service) finirMoment(m [16]byte, taille int64, empreinte []byte) error {
	f, err := s.mom.st.Open(nomMoment(m[:]), 0, taille)
	if err != nil {
		return err
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return err
	}
	if !bytes.Equal(h.Sum(nil), empreinte) {
		if _, err := s.db.Exec(`DELETE FROM moments WHERE m=?`, m[:]); err != nil {
			return err
		}
		s.retirerMoment(m[:])
		return segments.ErrBadRequest
	}
	// Durée de l'offre gratuite pour tous : le serveur ne connaît encore l'abonnement de personne.
	// Bloquée ou supprimée pendant l'envoi : rien ne devient visible.
	return s.tx(func(tx *sql.Tx) error {
		var id []byte
		err := tx.QueryRow(`SELECT id FROM moments WHERE m=? AND masque IS NOT NULL`, m[:]).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			return segments.ErrNotFound
		}
		if err != nil {
			return err
		}
		if err := s.bloque(tx, [16]byte(id), niveauContacts); err != nil {
			return err
		}
		_, err = tx.Exec(`UPDATE moments SET masque=NULL, fin=? WHERE m=?`, s.heure()+int64(offres.Gratuit.JoursMoment)*24, m[:])
		return err
	})
}

// retirerMoment : lectures en cours coupées, fichier effacé ; le prochain passage réessaie.
func (s *Service) retirerMoment(m []byte) {
	s.mom.flux.Revoke(nomMoment(m))
	_ = s.mom.st.Delete(nomMoment(m))
}

// MomentVu : un Moment visible, son énoncé signé et la fin (heures depuis 1970 UTC).
type MomentVu struct {
	Moment
	Fin int64
}

// sqlServi : ?1 : heure. Ni envoi inachevé, ni échu, ni masqué, ni retiré ; auteur trouvable.
const sqlServi = sqlVivant + ` AND etat IN (0, 2)`

const sqlVivant = `masque IS NULL AND fin > ?1 AND EXISTS (SELECT 1 FROM annuaire a WHERE a.id=moments.id AND a.cle_recherche IS NOT NULL)`

// MomentsDe : Moments visibles de l'identité ik, dans une fenêtre de recherche ; vide si elle est inconnue ou
// introuvable, sans le dire. Refus : ErrFenetre.
func (s *Service) MomentsDe(fen [16]byte, ik [32]byte) ([]MomentVu, error) {
	if err := s.prendre(fen, func(f *fenetre) bool { f.recherches++; return f.recherches <= RecherchesParFenetre }); err != nil {
		return nil, err
	}
	l := []MomentVu{}
	id, err := identiteDe(s.lecture, ik)
	if errors.Is(err, ErrSansEntree) {
		return l, nil
	}
	if err != nil {
		return nil, err
	}
	err = lignes(s.lecture, func(r *sql.Rows) error {
		x := MomentVu{Moment: Moment{IK: ik}}
		var m, e, sig []byte
		if err := r.Scan(&m, &x.Sorte, &x.Morceaux, &x.Jour, &e, &sig, &x.Fin); err != nil {
			return err
		}
		x.M, x.Empreinte, x.Sig = [16]byte(m), [32]byte(e), [64]byte(sig)
		l = append(l, x)
		return nil
	}, `SELECT m, sorte, morceaux, jour, empreinte, sig, fin FROM moments WHERE `+sqlServi+` AND id=?2 ORDER BY fin, m`, s.heure(), id[:])
	return l, err
}

// DroitMoment : droit de lire m, à mettre dans un jeton signé : le numéro et 16 octets au hasard, pour le budget.
func DroitMoment(m [16]byte) (d [32]byte) {
	copy(d[:], m[:])
	rand.Read(d[16:])
	return d
}

// LireMoment : segment n du Moment du droit d (DroitMoment). Refus : segments.ErrNotFound (plus servi) ; ErrBadRequest ;
// ErrBudget.
func (s *Service) LireMoment(ctx context.Context, d [32]byte, n int) (_ *segments.Lecture, err error) {
	nom := nomMoment(d[:16])
	// Inscrite avant la vérification : un masquage coupe la lecture, ou elle ne le voit plus.
	ctx, fin := s.mom.flux.Start(ctx, nom)
	defer func() {
		if err != nil {
			fin()
		}
	}()
	var morceaux int
	err = s.lecture.QueryRow(`SELECT morceaux FROM moments WHERE `+sqlServi+` AND m=?2`, s.heure(), d[:16]).Scan(&morceaux)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, segments.ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if n < 0 || n >= segments.SegmentCount(morceaux) {
		return nil, segments.ErrBadRequest
	}
	taille := int64(segments.SegmentSize(morceaux, n))
	s.mom.mu.Lock()
	trop := s.mom.lus[d]+taille > segments.ReadBudget(morceaux)
	if !trop {
		if s.mom.lus[d] == 0 {
			s.mom.vues[[16]byte(d[:16])]++
		}
		s.mom.lus[d] += taille
	}
	s.mom.mu.Unlock()
	if trop {
		return nil, segments.ErrBudget
	}
	sec, err := s.mom.st.Open(nom, segments.SegOffset(morceaux, n), taille)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, segments.ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return segments.NewLecture(ctx, sec, fin), nil
}

// SignalementMoment : l'identité Auteur signale le Moment M.
type SignalementMoment struct {
	M      [16]byte
	Auteur [32]byte
	Jour   uint32
	Motif  uint8
	Sig    [64]byte
}

// SignalerMoment : contre un jeton « signalement ». Masqué à seuilMoment comptes différents de 30 jours ; « Danger pour
// un enfant » : masqué et à décider dès le premier, quel que soit le compte, même déjà masqué. « Photo de moi sans mon
// accord » : à décider dès le premier, sans masquer. Laissé en ligne par le propriétaire : plus rien ne le masque, ni ne
// rouvre son dossier. Déjà signalé par la même personne, ou plus servi : même réponse, jeton
// dépensé. Refus : ErrRequete ; ErrJeton ; ErrSignalements.
func (s *Service) SignalerMoment(r SignalementMoment, jeton []byte) error {
	e := binary.BigEndian.AppendUint32([]byte(EtiquetteMomentSignalement), r.Jour)
	e = append(append(append(e, r.Auteur[:]...), r.M[:]...), r.Motif)
	if r.Motif < 1 || r.Motif > motifsMoment || !cleRecente(r.Jour, s.jour(), 0) || !signe(r.Auteur[:], e, r.Sig[:]) {
		return ErrRequete
	}
	if err := s.jetons.verifier(SorteSignalement, jeton); err != nil {
		return err
	}
	masque := false
	err := s.tx(func(tx *sql.Tx) error {
		if err := s.jetons.marquer(tx, jeton); err != nil {
			return err
		}
		auteur, qui, err := s.auteurTx(tx, r.Auteur)
		if err != nil {
			return err
		}
		var id []byte
		var etat int
		err = tx.QueryRow(`SELECT id, etat FROM moments WHERE `+sqlVivant+` AND m=?2 AND etat<>3`, s.heure(), r.M[:]).Scan(&id, &etat)
		if errors.Is(err, sql.ErrNoRows) || err == nil && bytes.Equal(id, qui) {
			return nil
		}
		if err != nil {
			return err
		}
		res, err := tx.Exec(`INSERT OR IGNORE INTO signalements_moments(lien, m, motif, compte) VALUES(?,?,?,?)`,
			s.empreinte("moment", r.M[:], qui), r.M[:], r.Motif, auteur != nil)
		if err != nil {
			return err
		}
		if n, err := res.RowsAffected(); err != nil || n == 0 || etat == MomentLaisse {
			return err
		}
		var gens int
		if err := tx.QueryRow(`SELECT count(*) FROM signalements_moments WHERE m=? AND compte=1`, r.M[:]).Scan(&gens); err != nil {
			return err
		}
		enfant, photo := r.Motif == MotifEnfant, r.Motif == MotifPhotoDeMoi
		if !enfant && (etat == MomentMasque || gens < seuilMoment) {
			if photo {
				_, err = tx.Exec(`UPDATE moments SET dossier=1, motif=iif(etat=0, ?, motif) WHERE m=? AND dossier=0`, r.Motif, r.M[:])
			}
			return err
		}
		masque = true
		_, err = tx.Exec(`UPDATE moments SET etat=?, dossier=max(dossier, ?), motif=? WHERE m=?`, MomentMasque, enfant || photo, r.Motif, r.M[:])
		return err
	})
	if err == nil && masque {
		s.mom.flux.Revoke(nomMoment(r.M[:]))
	}
	return err
}

// GesteMoment : geste de l'auteur IK, signé ; M nul pour lister ; Texte : contestation scellée.
type GesteMoment struct {
	IK    [32]byte
	M     [16]byte
	Jour  uint32
	Texte []byte
	Sig   [64]byte
}

func (s *Service) gesteSigne(g *GesteMoment, geste byte) bool {
	t := sha256.Sum256(g.Texte)
	e := append(binary.BigEndian.AppendUint32([]byte(EtiquetteMomentGeste), g.Jour), geste)
	e = append(append(append(e, g.IK[:]...), g.M[:]...), t[:]...)
	return cleRecente(g.Jour, s.jour(), 0) && signe(g.IK[:], e, g.Sig[:])
}

// MonMoment : ce que l'auteur lit d'un des siens ; jamais qui l'a signalé, ni combien. Motif : 0 tant qu'il est servi.
// Vues : ouvertures, pas personnes ; jamais de qui.
type MonMoment struct {
	M            [16]byte
	Etat, Motif  int
	Contestation int
	Fin          int64
	Vues         int64
}

// MesMoments : ceux de l'auteur, prouvés par g. Refus : ErrPreuve.
func (s *Service) MesMoments(g GesteMoment) ([]MonMoment, error) {
	if g.M != [16]byte{} || len(g.Texte) > 0 || !s.gesteSigne(&g, gesteLister) {
		return nil, ErrPreuve
	}
	l := []MonMoment{}
	err := lignes(s.lecture, func(r *sql.Rows) error {
		var x MonMoment
		var m []byte
		if err := r.Scan(&m, &x.Etat, &x.Motif, &x.Contestation, &x.Fin, &x.Vues); err != nil {
			return err
		}
		if x.M = [16]byte(m); x.Etat == MomentVisible || x.Etat == MomentLaisse {
			x.Motif = 0
		}
		l = append(l, x)
		return nil
	}, `SELECT m, etat, motif, conteste, fin, vues FROM moments WHERE id=(SELECT id FROM annuaire WHERE ik=?) AND masque IS NULL AND fin>0 ORDER BY fin, m`, g.IK[:])
	s.mom.mu.Lock()
	defer s.mom.mu.Unlock()
	for i := range l {
		l[i].Vues += s.mom.vues[l[i].M]
	}
	return l, err
}

// SupprimerMoment : plus jamais servi, effacé ; à décider ou retiré : le fichier reste jusqu'à la décision et le temps
// de garde. Refus : ErrPreuve ; ErrSansEntree (pas un des siens).
func (s *Service) SupprimerMoment(g GesteMoment) error {
	if len(g.Texte) > 0 || !s.gesteSigne(&g, gesteSupprimer) {
		return ErrPreuve
	}
	err := s.tx(func(tx *sql.Tx) error {
		r, err := tx.Exec(`UPDATE moments SET fin=0 WHERE m=? AND id=(SELECT id FROM annuaire WHERE ik=?)`, g.M[:], g.IK[:])
		if err != nil {
			return err
		}
		if n, err := r.RowsAffected(); err != nil || n == 0 {
			return errors.Join(err, ErrSansEntree)
		}
		return nil
	})
	if err != nil {
		return err
	}
	s.mom.flux.Revoke(nomMoment(g.M[:]))
	return s.oublierMoment(g.M)
}

// ContesterMoment : une fois, un Moment masqué ou retiré ; il attend alors une décision. envoi : numéro de la capture à
// envoyer ; zéro : pas voulue, ou plus de place. Refus : ErrPreuve ; ErrRequete
// (taille) ; ErrSansEntree ; ErrDejaContestee.
func (s *Service) ContesterMoment(g GesteMoment, capture bool) (envoi [16]byte, err error) {
	if len(g.Texte) != compte.TailleTexte {
		return envoi, ErrRequete
	}
	if !s.gesteSigne(&g, gesteContester) {
		return envoi, ErrPreuve
	}
	return s.avecCapture(capture, func(tx *sql.Tx, p [16]byte) error {
		var conteste int
		err := tx.QueryRow(`SELECT conteste FROM moments WHERE m=? AND id=(SELECT id FROM annuaire WHERE ik=?) AND etat IN (1, 3) AND fin>0`,
			g.M[:], g.IK[:]).Scan(&conteste)
		if errors.Is(err, sql.ErrNoRows) {
			return ErrSansEntree
		}
		if err != nil {
			return err
		}
		if conteste != PasContestee {
			return ErrDejaContestee
		}
		if _, err = tx.Exec(`UPDATE moments SET conteste=1, dossier=1, texte=? WHERE m=?`, g.Texte, g.M[:]); err != nil || p == [16]byte{} {
			return err
		}
		_, err = tx.Exec(`INSERT INTO captures(p, jour, moment) VALUES(?,?,?)`, p[:], int64(s.jour())*jourS, g.M[:])
		return err
	})
}

// sqlPerime : ?1 : heure, ?2 : jour d'il y a preuveJours. Échu, supprimé ou jamais fini, sauf un dossier ou un Moment
// retiré depuis moins de preuveJours. Le dossier d'un Moment jamais masqué ne dure que preuveJours depuis sa publication :
// des signalements en masse ne remplissent pas le disque.
const sqlPerime = `(dossier=0 AND iif(etat=3, decide_jour <= ?2, fin <= ?1) OR dossier=1 AND etat=0 AND jour*86400 <= ?2)`

func (s *Service) perime() (heure, jour int64) {
	return s.heure(), (int64(s.jour()) - preuveJours) * jourS
}

// oublierMoment : m effacé tout de suite s'il est périmé ; un fichier resté part au ménage.
func (s *Service) oublierMoment(m [16]byte) error {
	heure, jour := s.perime()
	r, err := s.db.Exec(`DELETE FROM moments WHERE `+sqlPerime+` AND m=?3`, heure, jour, m[:])
	if err != nil {
		return err
	}
	if n, err := r.RowsAffected(); err != nil || n == 0 {
		return err
	}
	s.retirerMoment(m[:])
	return nil
}

// ecrireVues : lectures comptées depuis le dernier passage ; celles d'une écriture manquée restent pour le suivant.
func (s *Service) ecrireVues() error {
	s.mom.mu.Lock()
	vues := maps.Clone(s.mom.vues)
	s.mom.mu.Unlock()
	if len(vues) == 0 {
		return nil
	}
	if err := s.tx(func(tx *sql.Tx) error {
		for m, n := range vues {
			if _, err := tx.Exec(`UPDATE moments SET vues=vues+? WHERE m=?`, n, m[:]); err != nil {
				return err
			}
		}
		return nil
	}); err != nil {
		return err
	}
	s.mom.mu.Lock()
	defer s.mom.mu.Unlock()
	for m, n := range vues {
		if s.mom.vues[m] -= n; s.mom.vues[m] == 0 {
			delete(s.mom.vues, m)
		}
	}
	return nil
}

// PurgerMoments (chaque minute) : Moments périmés, fichiers sans ligne (identité ou compte supprimé compris), lignes
// sans fichier, places libérées.
func (s *Service) PurgerMoments() error {
	s.mom.placeMu.Lock()
	defer s.mom.placeMu.Unlock()
	if err := s.ecrireVues(); err != nil {
		return err
	}
	heure, jour := s.perime()
	if _, err := s.db.Exec(`DELETE FROM moments WHERE `+sqlPerime, heure, jour); err != nil {
		return err
	}
	connus, err := s.rapprocher(s.mom.st, func(nom string) {
		s.mom.flux.Revoke(nom)
		_ = s.mom.st.Delete(nom)
	}, `SELECT m FROM moments`, func(m []byte) error {
		_, err := s.db.Exec(`DELETE FROM moments WHERE m=?`, m)
		return err
	})
	if err != nil {
		return err
	}
	s.mom.mu.Lock()
	maps.DeleteFunc(s.mom.lus, func(d [32]byte, _ int64) bool { return !connus[nomMoment(d[:16])] })
	s.mom.mu.Unlock()
	if s.places == nil {
		return nil
	}
	// Un Moment gardé comme preuve après sa fin n'occupe plus la place de l'auteur : elle lui dirait qu'il est signalé.
	vivants := map[[16]byte]bool{}
	if err := lignes(s.lecture, func(r *sql.Rows) error {
		var m []byte
		if err := r.Scan(&m); err != nil {
			return err
		}
		vivants[[16]byte(m)] = true
		return nil
	}, `SELECT m FROM moments WHERE fin > ?`, heure); err != nil {
		return err
	}
	return s.places.LibererMoments(func(m [16]byte) bool { return vivants[m] })
}

// ----- Pour le propriétaire (tableau de bord) -----

// MomentSignale : une ligne du panneau. Nom : vide si l'auteur n'est plus trouvable. Fin : secondes ; 0 : supprimé par
// l'auteur.
type MomentSignale struct {
	M        string     `json:"m"`
	Nom      string     `json:"nom"`
	Video    bool       `json:"video"`
	Etat     int        `json:"etat"`
	Motif    int        `json:"motif"`
	Conteste int        `json:"conteste"`
	Fin      int64      `json:"fin"`
	Motifs   []ParMotif `json:"motifs"`
}

// MomentsADecider : les PersonnesMax premiers dossiers, ceux d'un Moment encore servi en dernier, et leur nombre en tout.
func (s *Service) MomentsADecider() (l []MomentSignale, total int, err error) {
	l = []MomentSignale{}
	if err := s.lecture.QueryRow(`SELECT count(*) FROM moments WHERE dossier=1`).Scan(&total); err != nil {
		return nil, 0, err
	}
	err = lignes(s.lecture, func(r *sql.Rows) error {
		x := MomentSignale{Motifs: []ParMotif{}}
		var m []byte
		err := r.Scan(&m, &x.Nom, &x.Video, &x.Etat, &x.Motif, &x.Conteste, &x.Fin)
		x.M = nomMoment(m)
		l = append(l, x)
		return err
	}, `SELECT m, coalesce(a.pseudo_affiche, ''), sorte=2, etat, motif, conteste, fin*3600 FROM moments JOIN annuaire a USING(id)
		WHERE dossier=1 ORDER BY motif<>5, etat=0, fin, m LIMIT ?`, PersonnesMax)
	if err != nil {
		return nil, 0, err
	}
	for i := range l {
		m, _ := base64.RawURLEncoding.DecodeString(l[i].M)
		if err := lignes(s.lecture, func(r *sql.Rows) error {
			var x ParMotif
			err := r.Scan(&x.Motif, &x.Total, &x.Comptes)
			l[i].Motifs = append(l[i].Motifs, x)
			return err
		}, `SELECT motif, count(*), sum(compte) FROM signalements_moments WHERE m=? GROUP BY motif ORDER BY 2 DESC, 1`, m); err != nil {
			return nil, 0, err
		}
	}
	return l, total, nil
}

// FichierMoment : le Moment m du dossier, pour le programme du propriétaire : énoncé, signature de l'auteur,
// contestation scellée (longueur sur 4 octets, 0 : aucune ; sinon suivie de sa capture : numéro, zéro : aucune, et 1 si
// elle est arrivée), octets encore chiffrés. À fermer. Refus : compte.ErrEtape
// (pas un dossier).
func (s *Service) FichierMoment(m [16]byte) (*DossierMoment, error) {
	x := Moment{M: m}
	var ik, e, sig, texte []byte
	err := s.lecture.QueryRow(`SELECT a.ik, sorte, morceaux, jour, empreinte, sig, texte FROM moments JOIN annuaire a USING(id) WHERE m=? AND dossier=1`, m[:]).
		Scan(&ik, &x.Sorte, &x.Morceaux, &x.Jour, &e, &sig, &texte)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, compte.ErrEtape
	}
	if err != nil {
		return nil, err
	}
	x.IK, x.Empreinte = [32]byte(ik), [32]byte(e)
	var capture [17]byte
	var p []byte
	err = s.lecture.QueryRow(`SELECT p, recue FROM captures WHERE moment=?`, m[:]).Scan(&p, &capture[16])
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	copy(capture[:], p)
	taille := segments.TotalSize(x.Morceaux)
	sec, err := s.mom.st.Open(nomMoment(m[:]), 0, taille)
	if err != nil {
		return nil, err
	}
	tete := append(binary.BigEndian.AppendUint32(append(x.enonce(), sig...), uint32(len(texte))), texte...)
	if len(texte) > 0 {
		tete = append(tete, capture[:]...)
	}
	return &DossierMoment{io.MultiReader(bytes.NewReader(tete), sec), sec, int64(len(tete)) + taille}, nil
}

// DossierMoment : Taille octets à lire.
type DossierMoment struct {
	io.Reader
	io.Closer
	Taille int64
}

// DeciderMoment : décision d sur le dossier du Moment m ; laissé en ligne, il n'est plus jamais masqué tout seul. Refus :
// ErrRequete ; compte.ErrEtape (pas un dossier) ; compte.ErrLimit (20 par heure, avec les blocages).
func (s *Service) DeciderMoment(m [16]byte, d DecisionMoment) error {
	if d < LaisserMoment || d > RetirerBloquerMoment {
		return ErrRequete
	}
	if !s.lim.AllowBannir() {
		return compte.ErrLimit{Retry: s.lim.HeureRetry()}
	}
	err := s.tx(func(tx *sql.Tx) error {
		var id []byte
		var motif uint8
		err := tx.QueryRow(`SELECT id, motif FROM moments WHERE m=? AND dossier=1`, m[:]).Scan(&id, &motif)
		if errors.Is(err, sql.ErrNoRows) {
			return compte.ErrEtape
		}
		if err != nil {
			return err
		}
		etat := MomentRetire
		if d == LaisserMoment {
			etat = MomentLaisse
		}
		if _, err := tx.Exec(`UPDATE moments SET etat=?, dossier=0, conteste=iif(conteste=1, 2, conteste), decide_jour=?, texte=NULL WHERE m=?`,
			etat, int64(s.jour())*jourS, m[:]); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM captures WHERE moment=?`, m[:]); err != nil || d != RetirerBloquerMoment {
			return err
		}
		// Les motifs d'un blocage s'arrêtent à motifs : « Harcèlement ou menaces », ou « Autre ».
		switch motif {
		case 7:
			motif = 1
		case 8:
			motif = 6
		}
		return s.bloquerMotifTx(tx, [16]byte(id), motif)
	})
	if err != nil {
		return err
	}
	if d != LaisserMoment {
		s.mom.flux.Revoke(nomMoment(m[:]))
	}
	return s.oublierMoment(m)
}

// bloquerMotifTx : blocage décidé par le propriétaire, au niveau suivant ; déjà bloquée : rien de plus. Les
// signalements en attente contre la personne restent à leur dossier.
func (s *Service) bloquerMotifTx(tx *sql.Tx, id [16]byte, motif uint8) error {
	d, err := dernier(tx, id, true)
	if err != nil || d != nil && d.force(s.now().Unix()) {
		return err
	}
	if d, err = s.ouvrirTx(tx, d, id); err != nil {
		return err
	}
	if err := s.bloquerTx(tx, d, Garde); err != nil {
		return err
	}
	_, err = tx.Exec(`UPDATE blocages SET motif=?, decide_jour=? WHERE n=?`, motif, int64(s.jour())*jourS, d.n)
	return err
}
