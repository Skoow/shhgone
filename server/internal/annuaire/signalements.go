package annuaire

import (
	"bytes"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/binary"
	"errors"
	"strconv"
	"time"

	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/lecture"
)

// Signalements et échelle des blocages (D42-182, D42-208 ; conception
// docs/conception/specs/2026-12-31-blocages-design.md), fermés sans Config.Signalements. Les textes sont chiffrés par
// l'app vers la clé du propriétaire : le serveur n'en vérifie que la taille.

const (
	// EtiquetteParle : attestation « on s'est parlé », signée par l'identité visée et remise à l'autre.
	EtiquetteParle = "shhgone/v1/parle"
	// EtiquetteSignalement, EtiquetteLimite, EtiquetteContestation : signalement, lecture et contestation d'un blocage.
	EtiquetteSignalement   = "shhgone/v1/signalement"
	EtiquetteLimite        = "shhgone/v1/limite"
	EtiquetteContestation  = "shhgone/v1/contestation"
	anciennete             = 30 // jours d'un compte dont le signalement compte
	signalementsPar30Jours = 10
	// seuil : personnes différentes en fenetreJours ; un même jour en compte au plus parJour : une foule d'un seul jour
	// ne bloque personne (D42-285).
	seuil        = 10
	parJour      = seuil - 1
	fenetreJours = 30
	// MotifEnfant : « Danger pour un enfant » : à décider dès le premier.
	MotifEnfant = 5
	motifs      = 6
	// motifsMoment : les mêmes, puis « Violence ou menaces » (7) et « Photo de moi sans mon accord » (8), pour un Moment
	// public seulement. Ils attendent le seuil : seul MotifEnfant masque au premier. MotifPhotoDeMoi ouvre pourtant un
	// dossier au premier : la personne sur la photo est souvent seule à signaler.
	motifsMoment    = 8
	MotifPhotoDeMoi = 8
	// memoireJours : garde de l'historique après la fin du dernier blocage, et d'un signalement sans suite.
	memoireJours = 90
	// texteJours : garde du texte d'une contestation après la décision.
	texteJours = 30
	niveauMax  = 4
	// À partir de quel niveau c'est refusé (D42-280) : chercher et demander un contact ; identités neuves, QR codes et
	// liens.
	niveauContacts  = 1
	niveauIdentites = 2
)

var dureesBlocage = [niveauMax + 1]time.Duration{1: 24 * time.Hour, 2: 3 * 24 * time.Hour, 3: 7 * 24 * time.Hour, 4: 30 * 24 * time.Hour}

// États d'un blocage ; une alerte est un blocage de niveau 0.
const (
	EnCours = iota
	ADecider
	Leve
	Garde
	Banni
)

// Contestation d'un blocage.
const (
	PasContestee = iota
	Contestee
	Repondue
)

var (
	// ErrSignalements : 10 signalements comptés en 30 jours.
	ErrSignalements = errors.New("signalements")
	// ErrDejaContestee : une seule contestation par blocage.
	ErrDejaContestee = errors.New("deja_contestee")
)

// lecteur : une transaction ou les lectures du service.
type lecteur interface {
	Query(string, ...any) (*sql.Rows, error)
	QueryRow(string, ...any) *sql.Row
}

// ErrBloque : identité bloquée jusqu'à Fin (secondes Unix).
type ErrBloque struct{ Fin int64 }

func (ErrBloque) Error() string { return "bloque" }

// Signalement : l'identité Auteur signale Vise, qui lui a parlé (Parle, signée par Vise, du jour JourParle), ou qui a
// publié dans un canal (Canal, à la place de Parle ; Vise est alors la clé qui signe la publication, seule connue d'un
// abonné).
type Signalement struct {
	Vise, Auteur    [32]byte
	JourParle, Jour uint32
	Parle, Sig      [64]byte
	Motif           uint8
	Texte           []byte
	Canal           []byte
	// Photos : combien suivront (RecevoirPhoto), PhotosMax au plus.
	Photos uint8
}

func enonceParle(vise, auteur [32]byte, jour uint32) []byte {
	m := binary.BigEndian.AppendUint32([]byte(EtiquetteParle), jour)
	return append(append(m, vise[:]...), auteur[:]...)
}

func (r *Signalement) enonce() []byte {
	m := binary.BigEndian.AppendUint32([]byte(EtiquetteSignalement), r.Jour)
	m = append(append(append(m, r.Vise[:]...), r.Auteur[:]...), r.Motif)
	t := sha256.Sum256(r.Texte)
	return append(m, t[:]...)
}

func enonceLimite(ik [32]byte, jour uint32) []byte {
	return append(binary.BigEndian.AppendUint32([]byte(EtiquetteLimite), jour), ik[:]...)
}

func enonceContestation(ik [32]byte, jour uint32, texte []byte) []byte {
	t := sha256.Sum256(texte)
	return append(append(binary.BigEndian.AppendUint32([]byte(EtiquetteContestation), jour), ik[:]...), t[:]...)
}

// preuve : Vise a parlé à Auteur, ou publié dans un canal.
func (r *Signalement) preuve(auj uint32) bool {
	if r.Canal != nil {
		return r.publie()
	}
	return r.JourParle <= auj+ToleranceJours && signe(r.Vise[:], enonceParle(r.Vise, r.Auteur, r.JourParle), r.Parle[:])
}

func (s *Service) valide(r *Signalement) bool {
	auj := s.jour()
	return r.Motif >= 1 && r.Motif <= motifs && r.Photos <= PhotosMax && len(r.Texte) == compte.TailleTexte && r.Vise != r.Auteur &&
		cleRecente(r.Jour, auj, 0) && r.preuve(auj) &&
		signe(r.Auteur[:], r.enonce(), r.Sig[:])
}

// Signaler : garde le signalement r contre un jeton « signalement ». Il compte si Auteur est la première identité d'un
// compte de 30 jours : le serveur ne relie pas une identité ajoutée à son compte, une personne en compterait donc
// plusieurs. Auteur d'une publication introuvable (bloc faux, entrée effacée) : son canal est suspendu (Canaux). Déjà
// fait pour ce couple, ou Vise inconnue : jeton dépensé, rien ne change, même réponse. Refus : ErrRequete ; ErrJeton ;
// ErrSignalements (jeton gardé). envoi : numéro où envoyer ses photos (RecevoirPhoto) ; zéro : aucune n'est prise.
func (s *Service) Signaler(r Signalement, jeton []byte) (envoi [16]byte, err error) {
	if !s.valide(&r) || r.Canal != nil && s.can == nil {
		return envoi, ErrRequete
	}
	if err := s.jetons.verifier(SorteSignalement, jeton); err != nil {
		return envoi, err
	}
	cle, trouve := r.Vise, true
	if r.Canal != nil {
		r.Vise, trouve = s.auteurCanal(r.Canal)
	}
	var photos any
	if r.Photos > 0 {
		s.pho.mu.Lock()
		defer s.pho.mu.Unlock()
		if envoi, err = s.numeroPhotos(r.Photos, s.pho.max); err != nil {
			return envoi, err
		}
		if envoi != [16]byte{} {
			photos = envoi[:]
		}
	}
	garde := false
	err = s.tx(func(tx *sql.Tx) error {
		if err := s.jetons.marquer(tx, jeton); err != nil {
			return err
		}
		auteur, qui, err := s.auteurTx(tx, r.Auteur)
		if err != nil {
			return err
		}
		if !trouve {
			return nil
		}
		id, err := identiteDe(tx, r.Vise)
		if errors.Is(err, ErrSansEntree) {
			trouve = false // sans effet hors d'un canal
			return nil
		}
		if err == nil && (bytes.Equal(id[:], qui) || r.Vise == r.Auteur) {
			return nil
		}
		if err != nil {
			return err
		}
		lien := s.empreinte("lien", id[:], qui)
		res, err := tx.Exec(`INSERT OR IGNORE INTO signalements(lien, id, jour, motif, auteur, texte, photos, nb_photos) VALUES(?,?,?,?,?,?,?,?)`,
			lien, id[:], int64(s.jour())*jourS, r.Motif, auteur, r.Texte, photos, r.Photos)
		if err != nil {
			return err
		}
		if n, err := res.RowsAffected(); err != nil || n == 0 {
			return err
		}
		garde = photos != nil
		return s.peserTx(tx, id, r.Motif)
	})
	if err != nil {
		return [16]byte{}, err
	}
	if r.Canal != nil && !trouve {
		return [16]byte{}, s.can.SuspendreCanal(cle, sha256.Sum256(r.Canal), r.Motif, r.Texte)
	}
	if garde {
		if ok, err := s.reserverPhotos(envoi, r.Photos); !ok {
			return [16]byte{}, err
		}
	}
	return envoi, nil
}

func (s *Service) empreinte(quoi string, vs ...[]byte) []byte {
	m := hmac.New(sha256.New, s.cles.Signalements[:])
	m.Write([]byte(quoi))
	for _, v := range vs {
		m.Write([]byte{byte(len(v))})
		m.Write(v)
	}
	return m.Sum(nil)
}

// auteurTx : qui signale. Compte de 30 jours : son h, et son empreinte (le signalement compte) ; sinon ik, sans
// empreinte.
func (s *Service) auteurTx(tx *sql.Tx, ik [32]byte) (auteur, qui []byte, err error) {
	auj := int64(s.jour()) * jourS
	err = tx.QueryRow(`SELECT c.h FROM annuaire a JOIN comptes c ON c.h=a.h WHERE a.ik=? AND c.cree_jour<=?`,
		ik[:], auj-anciennete*jourS).Scan(&qui)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ik[:], nil
	}
	if err != nil {
		return nil, nil, err
	}
	auteur = s.empreinte("auteur", qui)
	var n int
	err = tx.QueryRow(`SELECT count(*) FROM signalements WHERE auteur=? AND jour>?`, auteur, auj-30*jourS).Scan(&n)
	if err == nil && n >= signalementsPar30Jours {
		err = ErrSignalements
	}
	return auteur, qui, err
}

// identiteDe : l'identité de clé ik ; aucune : ErrSansEntree.
func identiteDe(q lecteur, ik [32]byte) ([16]byte, error) {
	var id []byte
	err := q.QueryRow(`SELECT id FROM annuaire WHERE ik=?`, ik[:]).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return [16]byte{}, ErrSansEntree
	}
	if err != nil {
		return [16]byte{}, err
	}
	return [16]byte(id), nil
}

// blocage : une ligne de blocages.
type blocage struct {
	n                                   int64
	id                                  [16]byte
	rang, niveau, motif, etat, conteste int
	debut, fin, decide                  int64
}

const colonnesBlocage = `n, id, rang, niveau, motif, etat, conteste, debut_jour, fin, decide_jour`

func (b *blocage) champs(id *[]byte) []any {
	return []any{&b.n, id, &b.rang, &b.niveau, &b.motif, &b.etat, &b.conteste, &b.debut, &b.fin, &b.decide}
}

// force : le blocage s'applique à l'instant now.
func (b *blocage) force(now int64) bool {
	return b.niveau > 0 && b.fin > now && b.etat != Leve && b.etat != Banni
}

// dernier : le dernier blocage de l'identité id, alertes comprises ou non ; aucun : nil.
func dernier(q lecteur, id [16]byte, alertes bool) (*blocage, error) {
	min := 1
	if alertes {
		min = 0
	}
	var b blocage
	var x []byte
	err := q.QueryRow(`SELECT `+colonnesBlocage+` FROM blocages WHERE id=? AND niveau>=? ORDER BY rang DESC LIMIT 1`, id[:], min).Scan(b.champs(&x)...)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	b.id = id
	return &b, err
}

// bloque : ErrBloque si l'identité id est bloquée, au niveau donné ou plus haut.
func (s *Service) bloque(q lecteur, id [16]byte, niveau int) error {
	if !s.signalements {
		return nil
	}
	b, err := dernier(q, id, false)
	if err == nil && b != nil && b.niveau >= niveau && b.force(s.now().Unix()) {
		err = ErrBloque{b.fin}
	}
	return err
}

// boiteBloquee : l'identité de cette boîte n'a plus ni QR ni lien.
func (s *Service) boiteBloquee(q lecteur, boite [16]byte) error {
	if !s.signalements {
		return nil
	}
	var id []byte
	err := q.QueryRow(`SELECT id FROM annuaire WHERE boite=?`, boite[:]).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	return s.bloque(q, [16]byte(id), niveauIdentites)
}

// peserTx : après un signalement de motif contre id : un blocage, une alerte (danger pour un enfant), ou rien.
func (s *Service) peserTx(tx *sql.Tx, id [16]byte, motif uint8) error {
	now := s.now().Unix()
	var total int
	if err := tx.QueryRow(`SELECT coalesce(sum(min(k, ?)), 0) FROM (SELECT count(*) k FROM signalements
		WHERE id=? AND blocage IS NULL AND auteur IS NOT NULL AND jour>? GROUP BY jour)`,
		parJour, id[:], int64(s.jour())*jourS-fenetreJours*jourS).Scan(&total); err != nil {
		return err
	}
	d, err := dernier(tx, id, true)
	if err != nil {
		return err
	}
	force := d != nil && d.force(now)
	switch {
	case total >= seuil && !force:
		// Une alerte à décider devient le blocage.
		if d == nil || d.etat != ADecider || d.niveau > 0 {
			if d, err = s.ouvrirTx(tx, d, id); err != nil {
				return err
			}
		}
		etat := d.etat
		if motif == MotifEnfant {
			etat = ADecider
		}
		if err := s.bloquerTx(tx, d, etat); err != nil {
			return err
		}
		return suiviTx(tx, d)
	case motif == MotifEnfant:
		if force {
			_, err := tx.Exec(`UPDATE blocages SET etat=? WHERE n=?`, ADecider, d.n)
			return err
		}
		if d != nil && d.etat == ADecider {
			return nil
		}
		if d, err = s.ouvrirTx(tx, d, id); err != nil {
			return err
		}
		return s.motifTx(tx, d, ADecider)
	}
	return nil
}

// ouvrirTx : une ligne neuve de id après la ligne d, de niveau 0.
func (s *Service) ouvrirTx(tx *sql.Tx, d *blocage, id [16]byte) (*blocage, error) {
	var r [8]byte
	rand.Read(r[:])
	b := &blocage{n: int64(binary.BigEndian.Uint64(r[:]) >> 11), id: id, rang: 1, motif: 1, debut: int64(s.jour()) * jourS}
	if d != nil {
		b.rang = d.rang + 1
	}
	_, err := tx.Exec(`INSERT INTO blocages(n, id, rang, niveau, motif, debut_jour, fin, etat) VALUES(?,?,?,0,?,?,0,0)`,
		b.n, id[:], b.rang, b.motif, b.debut)
	return b, err
}

// motifTx : le motif le plus donné des signalements sans suite de b, et son état.
func (s *Service) motifTx(tx *sql.Tx, b *blocage, etat int) error {
	_, err := tx.Exec(`UPDATE blocages SET etat=?1, motif=coalesce((SELECT motif FROM signalements WHERE id=?2 AND blocage IS NULL
		GROUP BY motif ORDER BY motif=?3 DESC, count(*) DESC, motif LIMIT 1), motif) WHERE n=?4`, etat, b.id[:], MotifEnfant, b.n)
	return err
}

// bloquerTx : la ligne b passe au niveau suivant de l'échelle, à partir de maintenant ; ses liens d'invitation
// s'effacent s'ils sont refusés à ce niveau.
func (s *Service) bloquerTx(tx *sql.Tx, b *blocage, etat int) error {
	now := s.now()
	var niveau, avant int
	var fin int64
	err := tx.QueryRow(`SELECT niveau, etat, fin FROM blocages WHERE id=? AND niveau>0 ORDER BY rang DESC LIMIT 1`, b.id[:]).Scan(&niveau, &avant, &fin)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	if avant == Leve || avant == Banni || fin <= now.Unix()-memoireJours*jourS {
		niveau = 0
	}
	if niveau = min(niveau+1, niveauMax); niveau == niveauMax && etat == EnCours {
		etat = ADecider
	}
	if err := s.motifTx(tx, b, etat); err != nil {
		return err
	}
	fin = (now.Add(dureesBlocage[niveau]).Unix() + 3599) / 3600 * 3600
	if _, err := tx.Exec(`UPDATE blocages SET niveau=?, fin=?, debut_jour=? WHERE n=?`, niveau, fin, int64(s.jour())*jourS, b.n); err != nil {
		return err
	}
	if niveau < niveauIdentites {
		return nil
	}
	_, err = tx.Exec(`DELETE FROM annuaire_liens WHERE boite IN (SELECT boite FROM annuaire WHERE id=?)`, b.id[:])
	return err
}

// suiviTx : les signalements en attente de b ont eu leur suite.
func suiviTx(tx *sql.Tx, b *blocage) error {
	_, err := tx.Exec(`UPDATE signalements SET blocage=? WHERE id=? AND blocage IS NULL`, b.n, b.id[:])
	return err
}

// SignalementsOuverts : Config.Signalements.
func (s *Service) SignalementsOuverts() bool { return s.signalements }

// Limite : ce que la personne bloquée voit de son dernier blocage, jamais qui l'a signalée.
type Limite struct {
	Niveau, Motif, Etat, Contestation int
	Debut, Fin                        int64
}

// LireLimite : le dernier blocage de l'identité ik, prouvée par sig ; aucun, ou identité inconnue : nil. Refus :
// ErrPreuve.
func (s *Service) LireLimite(ik [32]byte, jour uint32, sig [64]byte) (*Limite, error) {
	if !cleRecente(jour, s.jour(), 0) || !signe(ik[:], enonceLimite(ik, jour), sig[:]) {
		return nil, ErrPreuve
	}
	b, err := blocageDe(s.lecture, ik)
	if err != nil || b == nil {
		return nil, err
	}
	return &Limite{b.niveau, b.motif, b.etat, b.conteste, b.debut, b.fin}, nil
}

func blocageDe(q lecteur, ik [32]byte) (*blocage, error) {
	id, err := identiteDe(q, ik)
	if errors.Is(err, ErrSansEntree) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return dernier(q, id, false)
}

// Contester : garde le texte chiffré contre le dernier blocage de l'identité ik, prouvée par sig, même fini : la réponse
// efface le niveau. Refus : ErrRequete ; ErrPreuve ; aucun blocage, levé ou banni (ErrSansEntree) ; ErrDejaContestee.
func (s *Service) Contester(ik [32]byte, jour uint32, texte []byte, sig [64]byte) error {
	if !cleRecente(jour, s.jour(), 0) || !signe(ik[:], enonceContestation(ik, jour, texte), sig[:]) {
		return ErrPreuve
	}
	return s.tx(func(tx *sql.Tx) error {
		b, err := blocageDe(tx, ik)
		switch {
		case err != nil:
			return err
		case b == nil || b.etat == Leve || b.etat == Banni:
			return ErrSansEntree
		case b.conteste != PasContestee:
			return ErrDejaContestee
		}
		if _, err := tx.Exec(`UPDATE blocages SET conteste=? WHERE n=?`, Contestee, b.n); err != nil {
			return err
		}
		_, err = tx.Exec(`INSERT INTO contestations(n, texte) VALUES(?,?)`, b.n, texte)
		return err
	})
}

const sqlBlocagesFinis = `DELETE FROM blocages WHERE id IN (SELECT id FROM blocages WHERE fin<=?1 GROUP BY id
	HAVING (SELECT max(max(b.fin, b.decide_jour)) <= ?1 AND max(b.etat=1 OR b.conteste=1) = 0 FROM blocages b WHERE b.id=blocages.id))`

// purgerBlocages : durées de garde (memoireJours, texteJours).
func (s *Service) purgerBlocages() error {
	auj := int64(s.jour()) * jourS
	for _, p := range []struct {
		q     string
		avant int64
	}{
		{sqlBlocagesFinis, auj - memoireJours*jourS},
		{`DELETE FROM signalements WHERE blocage IS NULL AND jour<=?`, auj - memoireJours*jourS},
		{`DELETE FROM contestations WHERE n IN (SELECT n FROM blocages WHERE conteste=2 AND decide_jour<=?)`, auj - texteJours*jourS},
	} {
		if _, err := s.db.Exec(p.q, p.avant); err != nil {
			return err
		}
	}
	return nil
}

// ----- Pour le propriétaire (tableau de bord) -----

// Personne : une ligne de la modération. Nom : le nom de compte s'il est déjà en clair dans l'annuaire (niveau
// trouvable), sinon vide. Gens : personnes dont le signalement compte. Compte : la première identité d'un compte, seule
// qu'on puisse bannir.
type Personne struct {
	N        int64  `json:"n"`
	Nom      string `json:"nom"`
	Compte   bool   `json:"compte"`
	Niveau   int    `json:"niveau"`
	Motif    int    `json:"motif"`
	Etat     int    `json:"etat"`
	Conteste int    `json:"conteste"`
	Gens     int    `json:"gens"`
	Debut    int64  `json:"debut"`
	Fin      int64  `json:"fin"`
	// Avant : blocages d'avant, le plus récent d'abord.
	Avant  []Avant    `json:"avant"`
	Motifs []ParMotif `json:"motifs"`
}

// Avant : un blocage passé.
type Avant struct {
	Niveau int   `json:"niveau"`
	Motif  int   `json:"motif"`
	Etat   int   `json:"etat"`
	Debut  int64 `json:"debut"`
}

// ParMotif : signalements d'un motif ; Comptes : ceux qui comptent.
type ParMotif struct {
	Motif   int `json:"motif"`
	Total   int `json:"total"`
	Comptes int `json:"comptes"`
}

// Vue : ce que la modération montre.
type Vue string

// Contestations, décisions à prendre, blocages en cours ; les trois pour un seul nom de compte, exact.
const (
	VueContestent Vue = "contestent"
	VueADecider   Vue = "a_decider"
	VueEnCours    Vue = "en_cours"
	VueNom        Vue = "nom"
)

// PersonnesMax : lignes rendues au plus par Personnes.
const PersonnesMax = 50

// condition : en SQL (?1 : maintenant), chaque ligne dans une seule vue ; vide : vue inconnue.
func (v Vue) condition() string {
	switch v {
	case VueContestent:
		return `conteste=1`
	case VueADecider:
		return `conteste<>1 AND etat=1`
	case VueEnCours:
		return `conteste<>1 AND etat IN (0,3) AND niveau>0 AND fin>?1`
	}
	return ""
}

const nonBanni = ` AND NOT EXISTS (SELECT 1 FROM bannis WHERE bannis.h=blocages.id)`

// Personnes : les PersonnesMax premières de la vue, celles qui finissent le plus tôt d'abord, et leur nombre en tout.
// nom : pour VueNom seulement, jamais gardé. Refus : ErrRequete (vue inconnue, nom mal formé).
func (s *Service) Personnes(v Vue, nom []byte) ([]Personne, int, error) {
	ou, args := v.condition(), []any{s.now().Unix()}
	if v == VueNom {
		px, err := s.cles.EmpreinteExacte(nom)
		if err != nil {
			return nil, 0, ErrRequete
		}
		ou = `id IN (SELECT h FROM comptes WHERE p_exact=?2 UNION ALL SELECT id FROM annuaire WHERE p_exact=?2)
			AND (` + VueContestent.condition() + ` OR ` + VueADecider.condition() + ` OR ` + VueEnCours.condition() + `)`
		args = append(args, px[:])
	}
	if ou == "" || v != VueNom && len(nom) > 0 {
		return nil, 0, ErrRequete
	}
	var total int
	if err := s.lecture.QueryRow(`SELECT count(*) FROM blocages WHERE `+ou+nonBanni, args...).Scan(&total); err != nil {
		return nil, 0, err
	}
	out, err := s.personnes(ou+nonBanni+` ORDER BY fin, n LIMIT `+strconv.Itoa(PersonnesMax), args...)
	return out, total, err
}

// DuCompte : le dernier blocage ou la dernière alerte du compte h, même banni, et ceux d'avant ; nil : jamais signalé,
// ou oublié.
func (s *Service) DuCompte(h [16]byte) (*Personne, error) {
	l, err := s.personnes(`id=? ORDER BY rang DESC LIMIT 1`, h[:])
	if err != nil || len(l) == 0 {
		return nil, err
	}
	return &l[0], nil
}

// TextesMax : textes rendus au plus par Textes.
const TextesMax = 200

// Textes : les textes scellés de la personne du blocage n, les plus récents d'abord, pour le programme du propriétaire :
// ceux que montre sa ligne (detail) et sa contestation. Jamais qui a signalé. Refus : compte.ErrEtape (blocage oublié).
func (s *Service) Textes(n int64) (lecture.Dossier, error) {
	d := lecture.Dossier{Version: lecture.VersionDossier, Textes: []lecture.Texte{}}
	var conteste, total int
	err := s.lecture.QueryRow(`SELECT coalesce(a.pseudo_affiche, ''), a.ik, EXISTS (SELECT 1 FROM contestations c WHERE c.n=b.n),
		(SELECT count(*) FROM signalements s WHERE s.id=b.id AND (s.blocage=b.n OR s.blocage IS NULL))
		FROM blocages b LEFT JOIN annuaire a ON a.id=b.id WHERE b.n=?`, n).Scan(&d.Nom, &d.IK, &conteste, &total)
	if errors.Is(err, sql.ErrNoRows) {
		return d, compte.ErrEtape
	}
	if err != nil {
		return d, err
	}
	d.Restent = max(0, total-TextesMax)
	err = lignes(s.lecture, func(r *sql.Rows) error {
		var t lecture.Texte
		err := r.Scan(&t.Motif, &t.Jour, &t.Scelle, &t.Photos, &t.Recues)
		d.Textes = append(d.Textes, t)
		return err
	}, `SELECT 0, 0, texte, NULL, 0 FROM contestations WHERE n=?1 UNION ALL
		SELECT * FROM (SELECT s.motif, s.jour/?2, s.texte, s.photos, s.recues FROM blocages b JOIN signalements s ON s.id=b.id AND (s.blocage=b.n OR s.blocage IS NULL)
			WHERE b.n=?1 ORDER BY s.jour DESC, s.lien LIMIT ?3)`, n, jourS, TextesMax)
	return d, err
}

func (s *Service) personnes(ou string, args ...any) ([]Personne, error) {
	out := []Personne{}
	err := lignes(s.lecture, func(r *sql.Rows) error {
		p := Personne{Avant: []Avant{}, Motifs: []ParMotif{}}
		err := r.Scan(&p.N, &p.Nom, &p.Compte, &p.Niveau, &p.Motif, &p.Etat, &p.Conteste, &p.Debut, &p.Fin)
		out = append(out, p)
		return err
	}, `SELECT n, coalesce((SELECT pseudo_affiche FROM annuaire WHERE annuaire.id=blocages.id), ''), EXISTS (SELECT 1 FROM comptes WHERE h=id),
		niveau, motif, etat, conteste, debut_jour, fin FROM blocages WHERE `+ou, args...)
	if err != nil {
		return nil, err
	}
	for i := range out {
		if err := s.detail(&out[i]); err != nil {
			return nil, err
		}
	}
	return out, nil
}

func (s *Service) detail(p *Personne) error {
	err := lignes(s.lecture, func(r *sql.Rows) error {
		var x Avant
		err := r.Scan(&x.Niveau, &x.Motif, &x.Etat, &x.Debut)
		p.Avant = append(p.Avant, x)
		return err
	}, `SELECT a.niveau, a.motif, a.etat, a.debut_jour FROM blocages b JOIN blocages a ON a.id=b.id AND a.rang<b.rang
		WHERE b.n=? AND a.niveau>0 ORDER BY a.rang DESC LIMIT 20`, p.N)
	if err != nil {
		return err
	}
	return lignes(s.lecture, func(r *sql.Rows) error {
		var x ParMotif
		err := r.Scan(&x.Motif, &x.Total, &x.Comptes)
		p.Motifs = append(p.Motifs, x)
		p.Gens += x.Comptes
		return err
	}, `SELECT s.motif, count(*), count(s.auteur) FROM blocages b JOIN signalements s ON s.id=b.id AND (s.blocage=b.n OR s.blocage IS NULL)
		WHERE b.n=? GROUP BY s.motif ORDER BY 2 DESC, 1`, p.N)
}

// lignes : f pour chaque ligne de la requête.
func lignes(q lecteur, f func(*sql.Rows) error, requete string, args ...any) error {
	rows, err := q.Query(requete, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		if err := f(rows); err != nil {
			return err
		}
	}
	return rows.Err()
}

// Decider : etat Leve, Garde ou Banni pour le blocage n. Garder une alerte la change en blocage, au niveau suivant.
// Lever efface le niveau. Banni ne fait que noter : compte.Bannir passe avant. Refus : compte.ErrEtape si plus rien
// n'est à décider (autre onglet, blocage fini) ; compte.ErrLimit (20 par heure, avec les bannissements).
func (s *Service) Decider(n int64, etat int) error {
	if etat != Leve && etat != Garde && etat != Banni {
		return ErrRequete
	}
	if etat != Banni && !s.lim.AllowBannir() {
		return compte.ErrLimit{Retry: s.lim.HeureRetry()}
	}
	return s.tx(func(tx *sql.Tx) error {
		b, err := s.aDecider(tx, n)
		if err != nil {
			return err
		}
		if etat == Garde && b.etat != ADecider && b.conteste != Contestee {
			return compte.ErrEtape
		}
		if etat == Garde && b.niveau == 0 {
			err = s.bloquerTx(tx, b, Garde)
		}
		if err != nil {
			return err
		}
		if err := suiviTx(tx, b); err != nil {
			return err
		}
		_, err = tx.Exec(`UPDATE blocages SET etat=?, conteste=iif(conteste=1, 2, conteste), decide_jour=? WHERE n=?`, etat, int64(s.jour())*jourS, n)
		return err
	})
}

func (s *Service) aDecider(q lecteur, n int64) (*blocage, error) {
	var b blocage
	var id []byte
	err := q.QueryRow(`SELECT `+colonnesBlocage+` FROM blocages WHERE n=?`, n).Scan(b.champs(&id)...)
	if errors.Is(err, sql.ErrNoRows) || err == nil && b.etat != ADecider && b.conteste != Contestee && !b.force(s.now().Unix()) {
		return nil, compte.ErrEtape
	}
	if err != nil {
		return nil, err
	}
	b.id = [16]byte(id)
	return &b, nil
}

// categories : motif d'un signalement → catégorie d'un bannissement (compte.Bannir).
var categories = [motifs + 1]uint8{1: 6, 2: 8, 3: 10, 4: 3, 5: 2, 6: 10}

// ABannir : le compte du blocage n et la catégorie de son bannissement. Identité ajoutée : compte.ErrEtape, le serveur
// ne sait pas à quel compte elle appartient.
func (s *Service) ABannir(n int64) (h [16]byte, categorie uint8, err error) {
	b, err := s.aDecider(s.lecture, n)
	if err != nil {
		return h, 0, err
	}
	var x int
	err = s.lecture.QueryRow(`SELECT 1 FROM comptes WHERE h=?`, b.id[:]).Scan(&x)
	if errors.Is(err, sql.ErrNoRows) {
		err = compte.ErrEtape
	}
	return b.id, categories[b.motif], err
}

// Moderation : combien de personnes dans chaque vue ; les deux premières attendent le propriétaire.
type Moderation struct {
	Contestent int `json:"contestent"`
	ADecider   int `json:"a_decider"`
	EnCours    int `json:"en_cours"`
	// Moments : dossiers de Moments publics ; nil : fermés.
	Moments *int `json:"moments,omitempty"`
	// Canaux : canaux suspendus, auteur introuvable ; nil : fermés.
	Canaux *int `json:"canaux,omitempty"`
	// Dossiers : messages « Nous contacter » sans réponse.
	Dossiers int `json:"dossiers"`
}

// LireModeration : comptés dans la base.
func (s *Service) LireModeration() (m Moderation, err error) {
	err = s.lecture.QueryRow(`SELECT count(*) FILTER (WHERE `+VueContestent.condition()+`), count(*) FILTER (WHERE `+VueADecider.condition()+`),
		count(*) FILTER (WHERE `+VueEnCours.condition()+`), (SELECT count(*) FROM dossiers WHERE etat=0)
		FROM blocages WHERE (etat=1 OR conteste=1 OR fin>?1)`+nonBanni, s.now().Unix()).Scan(&m.Contestent, &m.ADecider, &m.EnCours, &m.Dossiers)
	if err == nil && s.MomentsOuverts() {
		m.Moments = new(int)
		err = s.lecture.QueryRow(`SELECT count(*) FROM moments WHERE dossier=1`).Scan(m.Moments)
	}
	if err == nil && s.can != nil {
		var n int
		n, err = s.can.CanauxSuspendus()
		m.Canaux = &n
	}
	return m, err
}
