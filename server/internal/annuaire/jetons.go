package annuaire

import (
	"bytes"
	"context"
	"crypto/rsa"
	"database/sql"
	"slices"
	"sync"
	"time"

	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/paris"
	"github.com/skoow/shhdrop/server/internal/privacypass"
)

// Jetons anonymes de l'annuaire (conception de la messagerie §6) : Privacy Pass (RFC 9578 type 2, circl blindrsa ;
// moteur engine/core/src/jetons.rs), émis gratuitement à un compte connecté (limits.AllowJetonsAnnuaire), dépensés sans
// session. Une clé par sorte et par jour de Paris, la même pour tous, tirée d'avance et gardée dans comptes.db
// (annuaire_cles, retirées des sauvegardes) ; publiée d'aujourd'hui à J+JoursAvance et signée par la clé de l'annuaire
// (Signataire.CleJetons) : l'appareil accepte toute clé ainsi signée et ne garde pas les clés vues (limite, §3). Un
// jeton vaut le jour de sa clé et le lendemain ; son empreinte dépensée est gardée deux jours.

// Sorte : usage d'un jeton, chacune avec ses clés (un jeton de recherche n'ouvre pas une boîte).
type Sorte uint8

const (
	// Recherche : recherche par pseudo et suggestions.
	Recherche Sorte = 1
	// Demande : clé par boîte (QR) ; dépôt d'une demande (Deposer).
	Demande Sorte = 2
	// Identite : création d'une identité ajoutée (CreerIdentite).
	Identite Sorte = 3
	// SorteSignalement : signaler une personne (Signaler), seulement si les signalements sont ouverts. 4 :
	// laissez-passer ; 6 : espace (espace.go) ; 7 et 8 : permis d'identité (permis.go).
	SorteSignalement Sorte = 5
)

// sortes : dans l'ordre de Cles et de Lots ; la dernière seulement si les signalements sont ouverts.
var sortes = [...]Sorte{Recherche, Demande, Identite, SorteSignalement}

func (s *Service) sortes() []Sorte {
	if s.signalements {
		return sortes[:]
	}
	return sortes[:3]
}

// Lots : demandes de jetons, ou leurs signatures, par sorte (rang : celui de sortes).
type Lots [len(sortes)][][]byte

// String : nom de la sorte dans l'API (« recherche », « demande », « identite », « signalement ») ; autre sorte : vide.
func (s Sorte) String() string {
	switch s {
	case Recherche:
		return "recherche"
	case Demande:
		return "demande"
	case Identite:
		return "identite"
	case SorteSignalement:
		return "signalement"
	}
	return ""
}

// JoursAvance : jours de clés publiées d'avance.
const JoursAvance = privacypass.JoursAvance

// ErrJeton : jeton refusé (forme, clé inconnue ou échue, signature, déjà dépensé), une seule
// erreur pour toutes les causes (celle des offres).
var ErrJeton = privacypass.ErrJeton

// cleJeton : clé d'une sorte pour un jour et sa signature (Signataire.CleJetons) ; SK nil :
// absente de la base (pas encore tirée).
type cleJeton struct {
	jour  int64
	sorte Sorte
	privacypass.Cle
	sig []byte
}

// jetons : clés et dépenses, sur comptes.db.
type jetons struct {
	db       *sql.DB
	now      func() time.Time
	emetteur string
	signe    Signataire
	file     *privacypass.File
	// Files des laissez-passer, de l'espace et des permis : un compte demande ses jetons de chaque sorte en même temps.
	passes, espace, permis *privacypass.File
	mu                     sync.Mutex
	cache                  []cleJeton // de la veille à J+JoursAvance, absentes comprises
}

// cle : clé (jour, ou début de la demi-heure pour un laissez-passer ; sorte), lue ou tirée (creer) ; SK nil si absente et
// !creer. Le cache garde aussi les absences : toutes les clés sont tirées par ce processus.
func (j *jetons) cle(jour int64, s Sorte, creer bool) (cleJeton, error) {
	j.mu.Lock()
	defer j.mu.Unlock()
	i := -1
	for k, c := range j.cache {
		if c.jour == jour && c.sorte == s {
			if c.SK != nil || !creer {
				return c, nil
			}
			i = k
		}
	}
	k, _, err := privacypass.LireCle(j.db, `SELECT sk FROM annuaire_cles WHERE jour=? AND sorte=?`,
		`INSERT OR IGNORE INTO annuaire_cles(jour, sorte, sk) VALUES(?,?,?)`, []any{jour, s}, creer)
	if err != nil {
		return cleJeton{}, err
	}
	c := cleJeton{jour: jour, sorte: s, Cle: k}
	if k.SK != nil && s != sortePasse {
		c.sig = j.signe.CleJetons(s, uint32(jour/jourS), k.SPKI)
	}
	if i >= 0 {
		j.cache[i] = c
	} else {
		j.cache = append(j.cache, c)
	}
	return c, nil
}

// purgeLot : jetons dépensés effacés au plus par transaction de Purger, qui retient les autres écritures.
const purgeLot = 1000

const sqlDepensesEchues = `DELETE FROM annuaire_depenses WHERE h IN (SELECT h FROM annuaire_depenses WHERE jour < ? LIMIT ?)`

// Purger (janitor.Cles, à chaque passage) : liens d'invitation et blocages échus, clés et jetons dépensés d'avant la
// veille, qui ne servent plus (espace : sept jours ; permis : exercicesGardes).
func (s *Service) Purger() error {
	j := s.jetons
	veille := paris.Etiquette(j.now()) - jourS
	espace, permis := premierEspace(veille+jourS), debutExercice(s.exercice()-exercicesGardes)
	if _, err := j.db.Exec(`DELETE FROM annuaire_cles WHERE jour < iif(sorte>=7, ?, iif(sorte=6, ?, ?))`, permis, espace, veille); err != nil {
		return err
	}
	if _, err := j.db.Exec(sqlLiensEchus, j.now().Unix()); err != nil {
		return err
	}
	if err := s.purgerBlocages(); err != nil {
		return err
	}
	if err := s.purgerDossiers(); err != nil {
		return err
	}
	for n := int64(purgeLot); n == purgeLot; {
		r, err := j.db.Exec(sqlDepensesEchues, veille, purgeLot)
		if err != nil {
			return err
		}
		if n, err = r.RowsAffected(); err != nil {
			return err
		}
	}
	j.mu.Lock()
	defer j.mu.Unlock()
	j.cache = slices.DeleteFunc(j.cache, func(c cleJeton) bool {
		switch {
		case c.sorte >= sortePermisFixe:
			return c.jour < permis
		case c.sorte == sorteEspace:
			return c.jour < espace
		}
		return c.jour < veille
	})
	return nil
}

// CleDuJour : clé publique d'une sorte pour un jour (étiquette de Paris, paris.Etiquette), et sa
// signature par la clé de l'annuaire (Signataire.CleJetons).
type CleDuJour struct {
	Jour  int64
	Sorte Sorte
	SPKI  []byte
	Sig   []byte
}

// Cles : clés publiques signées d'aujourd'hui à J+JoursAvance (tirées au besoin, d'avance par
// janitor.Cles ; ctx annulé : arrêt après la clé en cours), par jour croissant puis par sorte.
func (s *Service) Cles(ctx context.Context) ([]CleDuJour, error) {
	auj := paris.Etiquette(s.now())
	out := make([]CleDuJour, 0, len(s.sortes())*(JoursAvance+1))
	for d := int64(0); d <= JoursAvance; d++ {
		for _, so := range s.sortes() {
			if err := ctx.Err(); err != nil {
				return nil, err
			}
			c, err := s.jetons.cle(auj+d*jourS, so, true)
			if err != nil {
				return nil, err
			}
			out = append(out, CleDuJour{c.jour, so, c.SPKI, c.sig})
		}
	}
	return out, nil
}

// Emetteur : issuer_name du défi (hôte du service).
func (s *Service) Emetteur() string { return s.jetons.emetteur }

// EmettreJetons : signe en aveugle les demandes de jetons (TokenRequest) du compte de la session c avec les clés du
// jour ; toutes vérifiées avant de compter (limits.AllowJetonsAnnuaire, tout ou rien) et de signer. Refus : demande
// d'une autre clé ou mal formée, lot vide (ErrRequete) ; file des signatures pleine ou demande abandonnée
// (privacypass.ErrOccupe, rien n'est compté) ; session fermée entre-temps (compte.ErrSession) ; compte bloqué, pour les
// sortes que son niveau retire (ErrBloque) ; limite du jour (compte.ErrLimit, jusqu'à minuit à Paris).
func (s *Service) EmettreJetons(ctx context.Context, c compte.Courante, reqs Lots) (sigs Lots, err error) {
	if len(reqs[0])+len(reqs[1])+len(reqs[2])+len(reqs[3]) == 0 || !s.signalements && len(reqs[3]) > 0 {
		return Lots{}, ErrRequete
	}
	auj := paris.Etiquette(s.now())
	var cles [len(sortes)]cleJeton
	for i, so := range s.sortes() {
		if cles[i], err = s.jetons.cle(auj, so, true); err != nil {
			return Lots{}, err
		}
		for _, r := range reqs[i] {
			if !cles[i].RequeteValide(r) {
				return Lots{}, ErrRequete
			}
		}
	}
	rendre, err := s.jetons.file.Prendre(ctx, c.H)
	if err != nil {
		return Lots{}, err
	}
	defer rendre()
	if err := compte.SessionOuverte(s.lecture, c); err != nil {
		return Lots{}, err
	}
	// Bloqué : plus de nouvelle personne ; dès le deuxième blocage, plus d'identité neuve pour y échapper.
	for _, x := range []struct{ n, niveau int }{{len(reqs[0]) + len(reqs[1]), niveauContacts}, {len(reqs[2]), niveauIdentites}} {
		if x.n == 0 {
			continue
		}
		if err := s.bloque(s.lecture, c.H, x.niveau); err != nil {
			return Lots{}, err
		}
	}
	if !s.lim.AllowJetonsAnnuaire(c.H, len(reqs[0]), len(reqs[1]), len(reqs[2]), len(reqs[3])) {
		return Lots{}, compte.ErrLimit{Retry: s.lim.JourRetry()}
	}
	for i, cle := range cles[:len(s.sortes())] {
		if sigs[i], err = cle.Signer(reqs[i]); err != nil {
			return Lots{}, err
		}
	}
	return sigs, nil
}

// depenser : verifier, puis marquer.
func (j *jetons) depenser(s Sorte, jeton []byte) error {
	if err := j.verifier(s, jeton); err != nil {
		return err
	}
	return j.marquer(j.db, jeton)
}

// verifier : jeton de la sorte s (clé du jour ou de la veille, défi, signature), dépensé ou non.
func (j *jetons) verifier(s Sorte, jeton []byte) error {
	auj := paris.Etiquette(j.now())
	return privacypass.VerifierJeton(j.emetteur, jeton, func(kid []byte) (*rsa.PublicKey, error) {
		var pk *rsa.PublicKey
		for _, jour := range []int64{auj, auj - jourS} {
			c, err := j.cle(jour, s, false)
			if err != nil {
				return nil, err
			}
			if c.SK != nil && bytes.Equal(c.Kid[:], kid) {
				pk = &c.SK.PublicKey
			}
		}
		return pk, nil
	})
}

// marquer : garde l'empreinte SHA-256 du jeton avec le jour, rien d'autre ; déjà dépensé : ErrJeton.
func (j *jetons) marquer(db privacypass.Executeur, jeton []byte) error {
	return privacypass.Marquer(db, `INSERT OR IGNORE INTO annuaire_depenses(h, jour) VALUES(?,?)`, jeton, paris.Etiquette(j.now()))
}

// DepenserJeton : dépense sans session un jeton de la sorte so (ErrJeton sinon) ; sert à la
// création d'une boîte de conversation (internal/boites, jeton de demande).
func (s *Service) DepenserJeton(so Sorte, jeton []byte) error { return s.jetons.depenser(so, jeton) }
