package boites

import (
	"context"
	"database/sql"
	"encoding/base64"
	"errors"
	"io/fs"
	"maps"
	"math"
	"slices"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/skoow/shhdrop/server/internal/blob"
	"github.com/skoow/shhdrop/server/internal/segments"
	"github.com/skoow/shhdrop/server/internal/store"
)

// Fichiers de la messagerie (photos, vocaux, vidéos, documents ; conception de la messagerie §9) : fichiers chiffrés de
// bout en bout, au format commun (segments/segments.go), chacun dans une boîte. Le serveur n'en connaît que
// l'identifiant, tiré au hasard par le client, la boîte, l'empreinte du lecteur qui l'envoie, le nombre de morceaux de
// 64 Kio, l'attente demandée, sans effet, et l'heure de fin ; ni nom, ni type exact, ni clé, ni minuteur : ils sont
// dans le message chiffré.
//
// Vie d'un fichier : créé par un lecteur de la boîte (place réservée), segments reçus dans
// n'importe quel ordre, prêt au dernier ; il attend alors les autres lecteurs du moment (table
// attendus). Chacun le lit, puis le finit (téléchargé, refusé ou laissé sans réponse : le serveur
// ne sait pas lequel). Il est effacé quand plus personne n'est attendu, dès que son auteur le
// demande (fin du minuteur, « Supprimer pour les deux »), quand la boîte est fermée, ou à son heure
// de fin. Base d'abord, disque ensuite : un fichier du disque sans ligne est toujours à effacer,
// et le prochain passage le fait (PurgerFichiers).

const (
	// MorceauxMax : morceaux d'un fichier au plus (2 Gio de données et le manifeste).
	MorceauxMax = 32769
	// JoursMedia : attente au plus, celle d'un message, comptée depuis l'heure ronde (D42-257 ; documents compris,
	// D42-299). JourDocument : encore accepté dans la demande, sans effet.
	JourDocument = 1
	JoursMedia   = JoursTrames
	// MorceauxCanal : morceaux d'un fichier de canal au plus ; au-delà, un fichier est « gros ». Palier de 50 Mo
	// (engine/core/src/format.rs) : le serveur ne voit que le palier, jamais la taille.
	MorceauxCanal = 800
	// HeuresGros : attente d'un gros fichier depuis la fin de son envoi, quoi que dise l'app ; finLecture : une lecture
	// plus récente garde le fichier au-delà, jusqu'à la fin de l'heure.
	HeuresGros = 6
	// GrosLecteurs : membres au plus, auteur compris, d'une boîte où passe un gros fichier : chaque lecteur le
	// télécharge en entier (D42-303).
	GrosLecteurs = 10
	finLecture   = 5 * time.Minute
	// FichierSansSegment : envoi inachevé sans nouveau segment depuis ce délai, effacé.
	FichierSansSegment = time.Hour
	// EcritureMax : octets reçus au plus pour un fichier, en multiples de sa taille (reprises).
	EcritureMax = 2

	// partGros : la dernière fraction de la place des fichiers ne va qu'à ceux de MorceauxCanal morceaux au plus.
	partGros = 4

	heureS = 3600
)

// ErrFichier : fichier inconnu, effacé, d'une autre boîte, ou qui n'attend pas ce lecteur.
var ErrFichier = segments.ErrNotFound

// schemaFichiers : masque : segments reçus (bit n % 8 de l'octet n / 8), NULL une fois prêt ; fin :
// heure d'effacement, en heures depuis 1970 UTC, seule heure de cette base.
const schemaFichiers = `
CREATE TABLE fichiers(
  fichier BLOB PRIMARY KEY CHECK(typeof(fichier)='blob' AND length(fichier)=16),
  boite BLOB NOT NULL REFERENCES boites(boite) ON DELETE CASCADE,
  auteur BLOB NOT NULL CHECK(typeof(auteur)='blob' AND length(auteur)=32),
  morceaux INTEGER NOT NULL CHECK(typeof(morceaux)='integer' AND morceaux > 0),
  jours INTEGER NOT NULL CHECK(jours IN (1, 7)),
  fin INTEGER NOT NULL CHECK(typeof(fin)='integer'),
  masque BLOB CHECK(masque IS NULL OR typeof(masque)='blob')) WITHOUT ROWID;
CREATE INDEX fichiers_boite ON fichiers(boite);
CREATE TABLE attendus(
  fichier BLOB NOT NULL REFERENCES fichiers(fichier) ON DELETE CASCADE,
  l BLOB NOT NULL CHECK(typeof(l)='blob' AND length(l)=32),
  PRIMARY KEY(fichier, l)) WITHOUT ROWID;`

// fichiers : partie des fichiers du Service.
type fichiers struct {
	st *blob.Store // nil : aucun fichier (OuvrirFichiers jamais appelée)
	// gele : nouveaux fichiers refusés par l'exploitant (reprise et lecture permises).
	gele   func() bool
	max    int64
	espace Espace
	// placeMu : « place libre ? » et la réservation, une création à la fois.
	placeMu sync.Mutex
	flux    segments.Streams // lectures en cours, par nom de fichier

	mu   sync.Mutex
	vifs map[[16]byte]*vif
}

// vif : compteurs d'un fichier, en mémoire seulement (remis à zéro par un redémarrage).
type vif struct {
	vu    time.Time          // création ou dernier segment reçu
	ecrit int64              // octets reçus, renvois compris (EcritureMax)
	lu    time.Time          // dernier segment servi
	lus   map[[32]byte]int64 // octets servis par lecteur (budgetLecture)
}

// reserverFichier : variable pour les tests (disque plein).
var reserverFichier = (*blob.Store).Reserve

func nomBlob(id [16]byte) string { return base64.RawURLEncoding.EncodeToString(id[:]) }

// OuvrirFichiers : fichiers rangés dans st, sous le plafond max, messages compris ; gele : nouveaux fichiers refusés
// (reprise et lecture permises) ; espace : vérifie un jeton d'espace. À appeler avant de servir : lignes sans fichier
// effacées, puis premier passage de PurgerFichiers.
func (s *Service) OuvrirFichiers(st *blob.Store, gele func() bool, max int64, espace Espace) error {
	s.fic.st, s.fic.gele, s.fic.max, s.fic.espace = st, gele, max, espace
	noms, err := st.List()
	if err != nil {
		return err
	}
	present := make(map[string]bool, len(noms))
	for _, n := range noms {
		present[n] = true
	}
	ids, err := idsFichiers(s.db, `SELECT fichier FROM fichiers`)
	if err != nil {
		return err
	}
	for _, id := range ids {
		if !present[nomBlob(id)] {
			if _, err := s.db.Exec(`DELETE FROM fichiers WHERE fichier=?`, id[:]); err != nil {
				return err
			}
		}
	}
	return s.PurgerFichiers()
}

// OctetsFichiers : octets des fichiers gardés ; disque illisible : une valeur que rien ne dépasse
// (aucune place accordée).
func (s *Service) OctetsFichiers() int64 {
	if s.fic.st == nil {
		return 0
	}
	n, err := s.fic.st.UsedBytes()
	if err != nil {
		return math.MaxInt64 / 4
	}
	return n
}

// idsFichiers : première colonne d'une requête (SELECT, ou DELETE … RETURNING), des identifiants
// de fichiers.
func idsFichiers(q interface {
	Query(string, ...any) (*sql.Rows, error)
}, requete string, args ...any) ([][16]byte, error) {
	rows, err := q.Query(requete, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids [][16]byte
	for rows.Next() {
		var b []byte
		if err := rows.Scan(&b); err != nil {
			return nil, err
		}
		ids = append(ids, [16]byte(b))
	}
	return ids, rows.Err()
}

func (s *Service) finFichier() int64 { return s.now().Unix()/heureS + JoursMedia*24 }

// finPret : fin d'un fichier dont l'envoi se termine.
func (s *Service) finPret(morceaux int) int64 {
	if morceaux > MorceauxCanal {
		return (s.now().Unix()+heureS-1)/heureS + HeuresGros
	}
	return s.finFichier()
}

// budgetLecture : octets servis à un lecteur au plus. Gros fichier : une lecture de plus, l'app repart du début après
// un arrêt.
func budgetLecture(morceaux int) int64 {
	if morceaux > MorceauxCanal {
		return segments.ReadBudget(morceaux) + segments.TotalSize(morceaux)
	}
	return segments.ReadBudget(morceaux)
}

// vifLocked : compteurs de id, créés au besoin. Sous s.fic.mu.
func (s *Service) vifLocked(id [16]byte) *vif {
	v := s.fic.vifs[id]
	if v == nil {
		v = &vif{vu: s.now(), lus: map[[32]byte]int64{}}
		s.fic.vifs[id] = v
	}
	return v
}

func (s *Service) toucher(id [16]byte) {
	s.fic.mu.Lock()
	defer s.fic.mu.Unlock()
	s.vifLocked(id).vu = s.now()
}

// EtatFichier : un fichier vu par un de ses ayants droit.
type EtatFichier struct {
	Morceaux int
	Pret     bool
	Masque   []byte   // segments déjà reçus (envoi à continuer)
	Lecteur  [32]byte // empreinte du lecteur attendu, zéro pour l'auteur
}

// CreerFichier : fichier id de morceaux morceaux dans la boîte du jeton d'écriture e, envoyé par le lecteur de jeton j,
// qui dépose ces jetons d'espace, gardé JoursMedia jours au plus (gros : HeuresGros) ; place réservée sur le disque.
// Même demande rejouée : l'état du fichier, rien de plus. Canal : par un administrateur seulement, MorceauxCanal au
// plus ; lu par tout membre jusqu'à sa fin, sans dire par qui. Refus : ErrRequete (taille, jours, id déjà pris,
// personne d'autre dans la boîte, ou trop de monde pour un gros fichier) ; ErrBoite ; ErrFermee ; ErrPleine (un autre
// gros fichier du même auteur, nouveaux fichiers gelés, ou plus de place sous le plafond, partGros compris, ou sur le
// disque) ; ErrJeton ; EspaceManque. Un refus ne dépense aucun jeton, sauf le disque plein : leur place reste à
// l'auteur.
func (s *Service) CreerFichier(e, j [32]byte, id [16]byte, morceaux, jours int, jetons ...[]byte) (EtatFichier, error) {
	if morceaux < 1 || morceaux > MorceauxMax || jours != JourDocument && jours != JoursMedia {
		return EtatFichier{}, ErrRequete
	}
	deposes, err := s.verifierEspace(jetons)
	if err != nil {
		return EtatFichier{}, err
	}
	v, boite := deriver(e)
	l := lecteur(j)
	taille := segments.TotalSize(morceaux)
	s.fic.placeMu.Lock()
	defer s.fic.placeMu.Unlock()
	plafond := s.fic.max
	if morceaux > MorceauxCanal {
		plafond -= (plafond - s.budget) / partGros
	}
	plein := s.fic.gele() || s.Place()+taille > plafond
	existe := false
	err = s.tx(func(tx *store.Tx) error {
		var g []byte
		var fermee, canal bool
		err := tx.QueryRow(`SELECT v, fermee, canal FROM boites WHERE boite=?`, boite[:]).Scan(&g, &fermee, &canal)
		if err := verifie(v, g, err); err != nil {
			return err
		}
		if fermee {
			return ErrFermee
		}
		var lui, tous int
		if err := tx.QueryRow(`SELECT count(*) FILTER (WHERE l=? AND (administre OR NOT ?)), count(*) FROM lecteurs WHERE boite=?`, l[:], canal, boite[:]).Scan(&lui, &tous); err != nil {
			return err
		}
		if lui == 0 {
			return ErrBoite
		}
		if morceaux > MorceauxCanal && (canal || tous > GrosLecteurs) {
			return ErrRequete
		}
		var meme bool
		switch err := tx.QueryRow(`SELECT boite=? AND auteur=? AND morceaux=? AND jours=? FROM fichiers WHERE fichier=?`,
			boite[:], l[:], morceaux, jours, id[:]).Scan(&meme); {
		case err == nil && meme:
			existe = true
			return nil
		case err == nil || tous == 1 && !canal:
			return ErrRequete
		case !errors.Is(err, sql.ErrNoRows):
			return err
		}
		var gros int
		if err := tx.QueryRow(`SELECT count(*) FROM fichiers WHERE boite=? AND auteur=? AND morceaux>?`, boite[:], l[:], MorceauxCanal).Scan(&gros); err != nil {
			return err
		}
		if plein || morceaux > MorceauxCanal && gros > 0 {
			return ErrPleine
		}
		if err := s.placer(tx, titulaire{boite: boite[:], l: l[:]}, deposes, morceaux); err != nil {
			return err
		}
		_, err = tx.Exec(`INSERT INTO fichiers(fichier, boite, auteur, morceaux, jours, fin, masque) VALUES(?,?,?,?,?,?,?)`,
			id[:], boite[:], l[:], morceaux, jours, s.finFichier(), make([]byte, (segments.SegmentCount(morceaux)+7)/8))
		return err
	})
	if err != nil {
		return EtatFichier{}, err
	}
	if existe {
		return s.OuvrirFichier(boite, j, id)
	}
	if err := reserverFichier(s.fic.st, nomBlob(id), taille); err != nil {
		if _, derr := s.db.Exec(`DELETE FROM fichiers WHERE fichier=?`, id[:]); derr != nil {
			return EtatFichier{}, derr
		}
		if errors.Is(err, blob.ErrNoAllocate) || errors.Is(err, syscall.ENOSPC) || errors.Is(err, syscall.EDQUOT) {
			err = ErrPleine
		}
		return EtatFichier{}, err
	}
	s.toucher(id)
	return EtatFichier{Morceaux: morceaux, Masque: make([]byte, (segments.SegmentCount(morceaux)+7)/8)}, nil
}

// lisible : le lecteur ?1 peut lire le fichier f : il est attendu, ou membre du canal d'un fichier prêt.
const lisible = `(EXISTS(SELECT 1 FROM attendus a WHERE a.fichier=f.fichier AND a.l=?1) OR f.masque IS NULL
	AND EXISTS(SELECT 1 FROM boites b JOIN lecteurs l USING(boite) WHERE b.boite=f.boite AND b.canal=1 AND l.l=?1))`

// OuvrirFichier : état du fichier id de la boîte pour le lecteur de jeton j : son auteur (envoi à
// continuer après une coupure, ou déjà prêt), ou un lecteur attendu d'un fichier prêt. Sinon
// ErrFichier.
func (s *Service) OuvrirFichier(boite [16]byte, j [32]byte, id [16]byte) (EtatFichier, error) {
	l := lecteur(j)
	var x EtatFichier
	var auteur, attendu bool
	err := s.lecture.QueryRow(`SELECT morceaux, masque, auteur=?1, `+lisible+`
		FROM fichiers f WHERE fichier=?2 AND boite=?3`, l[:], id[:], boite[:]).Scan(&x.Morceaux, &x.Masque, &auteur, &attendu)
	switch {
	case errors.Is(err, sql.ErrNoRows) || err == nil && !auteur && !attendu:
		return EtatFichier{}, ErrFichier
	case err != nil:
		return EtatFichier{}, err
	}
	x.Pret = x.Masque == nil
	if attendu {
		x.Lecteur = l
	}
	return x, nil
}

// FinirFichier : le lecteur de jeton j n'a plus besoin du fichier id. Son auteur : effacé tout de suite pour tous,
// comme un administrateur d'un canal ; un lecteur attendu : effacé quand il était le dernier. Sinon ErrFichier (dont
// une demande rejouée).
func (s *Service) FinirFichier(boite [16]byte, j [32]byte, id [16]byte) error {
	l := lecteur(j)
	var effaces [][16]byte
	err := s.tx(func(tx *store.Tx) error {
		r, err := tx.Exec(`DELETE FROM attendus WHERE fichier=? AND l=? AND EXISTS(SELECT 1 FROM fichiers WHERE fichier=attendus.fichier AND boite=?)`,
			id[:], l[:], boite[:])
		if err != nil {
			return err
		}
		n, err := r.RowsAffected()
		if err != nil {
			return err
		}
		effaces, err = idsFichiers(tx, `DELETE FROM fichiers WHERE fichier=?1 AND boite=?2 AND (auteur=?3
			OR (SELECT canal FROM boites WHERE boite=?2) AND (SELECT administre FROM lecteurs WHERE boite=?2 AND l=?3)
			OR (SELECT canal=0 FROM boites WHERE boite=?2) AND masque IS NULL AND NOT EXISTS(SELECT 1 FROM attendus WHERE fichier=?1)) RETURNING fichier`, id[:], boite[:], l[:])
		if err == nil && n == 0 && len(effaces) == 0 {
			err = ErrFichier
		}
		return err
	})
	if err != nil {
		return err
	}
	s.retirerFichiers(effaces)
	return nil
}

// fichiersSansLecteur : après un remplacement des lecteurs de la boîte : un lecteur retiré n'est
// plus attendu ; lignes des fichiers que plus personne n'attend, et des envois inachevés d'un
// auteur retiré, effacées et rendues.
func fichiersSansLecteur(tx *store.Tx, boite [16]byte) ([][16]byte, error) {
	if _, err := tx.Exec(`DELETE FROM attendus WHERE fichier IN (SELECT fichier FROM fichiers WHERE boite=?1)
		AND l NOT IN (SELECT l FROM lecteurs WHERE boite=?1)`, boite[:]); err != nil {
		return nil, err
	}
	return idsFichiers(tx, `DELETE FROM fichiers WHERE boite=?1 AND CASE WHEN masque IS NULL
		THEN NOT EXISTS(SELECT 1 FROM attendus a WHERE a.fichier=fichiers.fichier)
		ELSE auteur NOT IN (SELECT l FROM lecteurs WHERE boite=?1) END RETURNING fichier`, boite[:])
}

// retirerFichiers : fichiers dont la ligne vient d'être effacée : lectures en cours coupées, place
// rendue. Un fichier que le disque refuse d'effacer l'est au prochain passage.
func (s *Service) retirerFichiers(ids [][16]byte) {
	if len(ids) == 0 {
		return
	}
	for _, id := range ids {
		s.fic.flux.Revoke(nomBlob(id))
		_ = s.fic.st.Delete(nomBlob(id))
	}
	s.fic.mu.Lock()
	for _, id := range ids {
		delete(s.fic.vifs, id)
	}
	s.fic.mu.Unlock()
	s.vidage.Demander()
}

// PurgerFichiers (toutes les minutes, janitor.Fichiers) : fichiers à leur heure de fin et envois
// sans segment depuis FichierSansSegment effacés, fichiers du disque sans ligne aussi, puis dates
// du dossier brouillées.
func (s *Service) PurgerFichiers() error {
	if s.fic.st == nil {
		return nil
	}
	now := s.now()
	// Disque lu avant la base : la ligne est écrite avant son fichier, donc un fichier vu ici et
	// sans ligne ensuite est bien orphelin.
	noms, err := s.fic.st.List()
	if err != nil {
		return err
	}
	heure := now.Unix() / heureS
	lus, err := idsFichiers(s.lecture, `SELECT fichier FROM fichiers WHERE fin=? AND morceaux>?`, heure, MorceauxCanal)
	if err != nil {
		return err
	}
	s.fic.mu.Lock()
	lus = slices.DeleteFunc(lus, func(id [16]byte) bool { return now.Sub(s.vifLocked(id).lu) >= finLecture })
	s.fic.mu.Unlock()
	args := []any{heure}
	for _, id := range lus {
		args = append(args, id[:])
	}
	effaces, err := idsFichiers(s.db, `DELETE FROM fichiers WHERE fin <= ? AND fichier NOT IN (`+strings.TrimPrefix(strings.Repeat(",?", len(lus)), ",")+`) RETURNING fichier`, args...)
	if err != nil {
		return err
	}
	s.retirerFichiers(effaces)
	if _, err := s.db.Exec(`DELETE FROM places WHERE jour < ?`, s.premierJour()); err != nil {
		return err
	}
	envois, err := idsFichiers(s.lecture, `SELECT fichier FROM fichiers WHERE masque IS NOT NULL`)
	if err != nil {
		return err
	}
	for _, id := range envois {
		s.fic.mu.Lock()
		vieux := now.Sub(s.vifLocked(id).vu) >= FichierSansSegment
		s.fic.mu.Unlock()
		if !vieux {
			continue
		}
		l, err := idsFichiers(s.db, `DELETE FROM fichiers WHERE fichier=? AND masque IS NOT NULL RETURNING fichier`, id[:])
		if err != nil {
			return err
		}
		s.retirerFichiers(l)
	}
	// Compteurs lus avant la base, comme le disque : un segment reçu pendant l'effacement a pu recréer le sien.
	s.fic.mu.Lock()
	vus := slices.Collect(maps.Keys(s.fic.vifs))
	s.fic.mu.Unlock()
	for _, n := range noms {
		b, _ := base64.RawURLEncoding.DecodeString(n) // 22 caractères de l'alphabet : List
		vus = append(vus, [16]byte(b))
	}
	gardes, err := idsFichiers(s.lecture, `SELECT fichier FROM fichiers`)
	if err != nil {
		return err
	}
	connus := make(map[[16]byte]bool, len(gardes))
	for _, id := range gardes {
		connus[id] = true
	}
	s.retirerFichiers(slices.DeleteFunc(vus, func(id [16]byte) bool { return connus[id] }))
	return s.fic.st.ScrubTimes()
}

// EnvoiOuvert : le fichier id attend encore des segments (vérifié avant de lire un corps).
func (s *Service) EnvoiOuvert(id [16]byte) (ouvert bool, err error) {
	err = s.lecture.QueryRow(`SELECT EXISTS(SELECT 1 FROM fichiers WHERE fichier=? AND masque IS NOT NULL)`, id[:]).Scan(&ouvert)
	return ouvert, err
}

// RecevoirSegment : segment n du fichier id, écrit et synchronisé, puis noté en base ; accusé, il
// survit à un redémarrage. Le dernier rend le fichier prêt et fixe qui l'attend : les autres
// lecteurs de la boîte à cet instant (aucun : fichier effacé). Refus : ErrFichier (inconnu, effacé
// ou déjà prêt) ; segments.ErrBadRequest (n, taille) ; segments.ErrBudget (EcritureMax).
func (s *Service) RecevoirSegment(id [16]byte, n int, corps []byte) error {
	var morceaux int
	err := s.lecture.QueryRow(`SELECT morceaux FROM fichiers WHERE fichier=? AND masque IS NOT NULL`, id[:]).Scan(&morceaux)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrFichier
	}
	if err != nil {
		return err
	}
	if n < 0 || n >= segments.SegmentCount(morceaux) || len(corps) != segments.SegmentSize(morceaux, n) {
		return segments.ErrBadRequest
	}
	s.fic.mu.Lock()
	v := s.vifLocked(id)
	trop := v.ecrit+int64(len(corps)) > EcritureMax*segments.TotalSize(morceaux)
	if !trop {
		v.ecrit += int64(len(corps))
		v.vu = s.now()
	}
	s.fic.mu.Unlock()
	if trop {
		return segments.ErrBudget
	}
	if err := s.fic.st.WriteAtSync(nomBlob(id), segments.SegOffset(morceaux, n), corps); err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			return ErrFichier // effacé pendant l'envoi
		}
		return err
	}
	perdu := false
	err = s.tx(func(tx *store.Tx) error {
		var boite, auteur, masque []byte
		err := tx.QueryRow(`SELECT boite, auteur, masque FROM fichiers WHERE fichier=? AND masque IS NOT NULL`, id[:]).Scan(&boite, &auteur, &masque)
		if errors.Is(err, sql.ErrNoRows) {
			return ErrFichier
		}
		if err != nil {
			return err
		}
		masque[n/8] |= 1 << (n % 8)
		if !complet(masque, segments.SegmentCount(morceaux)) {
			_, err := tx.Exec(`UPDATE fichiers SET masque=? WHERE fichier=?`, masque, id[:])
			return err
		}
		var canal bool
		if err := tx.QueryRow(`SELECT canal FROM boites WHERE boite=?`, boite).Scan(&canal); err != nil {
			return err
		}
		r, err := tx.Exec(`INSERT INTO attendus(fichier, l) SELECT ?, l FROM lecteurs WHERE boite=? AND l<>? AND NOT ?`, id[:], boite, auteur, canal)
		if err != nil {
			return err
		}
		if k, err := r.RowsAffected(); err != nil {
			return err
		} else if k == 0 && !canal {
			perdu = true
			_, err := tx.Exec(`DELETE FROM fichiers WHERE fichier=?`, id[:])
			return err
		}
		_, err = tx.Exec(`UPDATE fichiers SET masque=NULL, fin=? WHERE fichier=?`, s.finPret(morceaux), id[:])
		return err
	})
	if err != nil {
		return err
	}
	if perdu {
		s.retirerFichiers([][16]byte{id})
		return ErrFichier
	}
	return nil
}

// complet : les segs premiers bits du masque sont tous posés.
func complet(masque []byte, segs int) bool {
	for n := range segs {
		if masque[n/8]&(1<<(n%8)) == 0 {
			return false
		}
	}
	return true
}

// LireSegment : segment n du fichier prêt id pour le lecteur attendu d'empreinte l
// (EtatFichier.Lecteur). Refus : ErrFichier ; segments.ErrBadRequest (n) ; segments.ErrBudget
// (budgetLecture, par lecteur).
func (s *Service) LireSegment(ctx context.Context, id [16]byte, l [32]byte, n int) (_ *segments.Lecture, err error) {
	// Inscrite avant la vérification : un effacement coupe la lecture, ou elle ne le voit plus.
	ctx, fin := s.fic.flux.Start(ctx, nomBlob(id))
	defer func() {
		if err != nil {
			fin()
		}
	}()
	var morceaux int
	err = s.lecture.QueryRow(`SELECT morceaux FROM fichiers f WHERE fichier=?2 AND `+lisible, l[:], id[:]).Scan(&morceaux)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrFichier
	}
	if err != nil {
		return nil, err
	}
	if n < 0 || n >= segments.SegmentCount(morceaux) {
		return nil, segments.ErrBadRequest
	}
	taille := int64(segments.SegmentSize(morceaux, n))
	sec, err := s.fic.st.Open(nomBlob(id), segments.SegOffset(morceaux, n), taille)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, ErrFichier
	}
	if err != nil {
		return nil, err
	}
	s.fic.mu.Lock()
	v := s.vifLocked(id)
	trop := v.lus[l]+taille > budgetLecture(morceaux)
	if !trop {
		v.lu = s.now()
		v.lus[l] += taille
	}
	s.fic.mu.Unlock()
	if trop {
		sec.Close()
		return nil, segments.ErrBudget
	}
	return segments.NewLecture(ctx, sec, fin), nil
}
