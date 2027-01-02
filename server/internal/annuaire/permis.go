package annuaire

import (
	"bytes"
	"context"
	"crypto/rsa"
	"crypto/sha256"
	"database/sql"
	"errors"

	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/privacypass"
)

// Permis d'identité (conception docs/conception/specs/2027-01-02-permis-identites-design.md) : jetons anonymes, un par
// compte, par exercice (compte.JoursExercice jours UTC) et par sorte d'identité ajoutée. Une identité vit pendant les
// exercices qu'elle a payés ; après un trou, elle paie chaque exercice manqué avant de revivre. Un compte n'a donc jamais
// plus d'une fixe et d'une jetable ajoutées vivantes, sans que le serveur sache lesquelles.

const (
	sortePermisFixe    Sorte = 7
	sortePermisJetable Sorte = 8

	// avancePermis : jours avant un exercice où ses permis se demandent et se paient déjà.
	avancePermis = 7
	// exercicesGardes : exercices passés encore payables : joursFixe jours, la vie d'une identité endormie.
	exercicesGardes = 16
)

// permisExige : refuse de créer une identité sans permis ; faux tant que le moteur n'en envoie pas.
var permisExige = false

var (
	// ErrEndormie : identité sans permis pour l'exercice en cours ; PayerPermis la réveille.
	ErrEndormie = errors.New("endormie")
	// ErrPermisPris : permis de cet exercice déjà signés pour d'autres demandes, ou exercice dépassé.
	ErrPermisPris = errors.New("permis_pris")
)

func (s *Service) exercice() int64 { return compte.Exercice(s.now()) }

// debutExercice : son premier instant.
func debutExercice(x int64) int64 { return x * compte.JoursExercice * jourS }

func sortePermis(jetable bool) Sorte {
	if jetable {
		return sortePermisJetable
	}
	return sortePermisFixe
}

// payable : exercice dont les permis se demandent et se paient.
func (s *Service) payable(x int64) bool {
	c := s.exercice()
	return x >= c-exercicesGardes && x <= c || x == c+1 && s.now().Unix() >= debutExercice(x)-avancePermis*jourS
}

// ClesPermis : exercice en cours et clés publiques signées (fixe, jetable) de l'exercice x ; ErrRequete : pas payable.
func (s *Service) ClesPermis(x int64) (courant int64, l [2]CleDuJour, err error) {
	courant = s.exercice()
	if !s.payable(x) {
		return courant, l, ErrRequete
	}
	for i := range l {
		c, err := s.jetons.cle(debutExercice(x), sortePermisFixe+Sorte(i), true)
		if err != nil {
			return courant, l, err
		}
		l[i] = CleDuJour{c.jour, c.sorte, c.SPKI, c.sig}
	}
	return courant, l, nil
}

// TirerPermis : clés de l'exercice en cours et, à son approche, du suivant, tirées d'avance par janitor.Cles.
func (s *Service) TirerPermis(ctx context.Context) error {
	for x := s.exercice(); s.payable(x); x++ {
		if err := ctx.Err(); err != nil {
			return err
		}
		if _, _, err := s.ClesPermis(x); err != nil {
			return err
		}
	}
	return nil
}

// EmettrePermis : signe en aveugle les demandes (fixe, jetable) du compte de la session c pour l'exercice x. Les mêmes
// demandes sont signées de nouveau (réponse perdue, autre téléphone), d'autres jamais : ErrPermisPris. Refus : ceux
// d'EmettrePasses, sauf compte.ErrSupprime.
func (s *Service) EmettrePermis(ctx context.Context, c compte.Courante, x int64, reqs [2][]byte) (sigs [2][]byte, err error) {
	if !s.payable(x) {
		return sigs, ErrRequete
	}
	var cles [2]cleJeton
	for i := range cles {
		if cles[i], err = s.jetons.cle(debutExercice(x), sortePermisFixe+Sorte(i), true); err != nil {
			return sigs, err
		}
		if !cles[i].RequeteValide(reqs[i]) {
			return sigs, ErrRequete
		}
	}
	rendre, err := s.jetons.permis.Prendre(ctx, c.H)
	if err != nil {
		return sigs, err
	}
	defer rendre()
	if !s.lim.AllowPermis(c.H) {
		return sigs, compte.ErrLimit{Retry: s.lim.HeureRetry()}
	}
	e := sha256.Sum256(append(bytes.Clone(reqs[0]), reqs[1]...))
	err = s.txDe(c, func(tx *sql.Tx) error {
		var dernier int64
		var demandes, avant []byte
		if err := tx.QueryRow(`SELECT permis, permis_demandes, permis_avant FROM comptes WHERE h=?`, c.H[:]).Scan(&dernier, &demandes, &avant); err != nil {
			return err
		}
		switch {
		case x == dernier && bytes.Equal(demandes, e[:]), x == dernier-1 && bytes.Equal(avant, e[:]):
			return nil
		case x <= dernier:
			return ErrPermisPris
		case x > dernier+1:
			demandes = nil
		}
		_, err := tx.Exec(`UPDATE comptes SET permis=?, permis_demandes=?, permis_avant=? WHERE h=?`, x, e[:], demandes, c.H[:])
		return err
	})
	if err != nil {
		return sigs, err
	}
	for i := range cles {
		l, err := cles[i].Signer(reqs[i : i+1])
		if err != nil {
			return sigs, err
		}
		sigs[i] = l[0]
	}
	return sigs, nil
}

// verifierPermis : permis de cette sorte pour l'exercice x ; sinon ErrJeton.
func (s *Service) verifierPermis(permis []byte, jetable bool, x int64) error {
	return privacypass.VerifierJeton(s.jetons.emetteur, permis, func(kid []byte) (*rsa.PublicKey, error) {
		c, err := s.jetons.cle(debutExercice(x), sortePermis(jetable), false)
		if err != nil || c.SK == nil || !bytes.Equal(c.Kid[:], kid) {
			return nil, err
		}
		return &c.SK.PublicKey, nil
	})
}

// marquerPermis : permis dépensé, gardé tant que son exercice est payable.
func marquerPermis(tx *sql.Tx, permis []byte, x int64) error {
	return privacypass.Marquer(tx, `INSERT OR IGNORE INTO annuaire_depenses(h, jour) VALUES(?,?)`, permis, debutExercice(x+exercicesGardes+1))
}

// PayerPermis : l'identité ajoutée de sBoite paie l'exercice x, celui qui suit son dernier payé, et se réveille si c'est
// celui en cours. Exercice déjà payé (réponse perdue) : rien n'est dépensé. Rend le dernier exercice payé. Refus :
// ErrSansEntree ; ErrJeton ; ErrRequete (exercice sauté ou pas payable).
func (s *Service) PayerPermis(sBoite [32]byte, x int64, permis []byte) (paye int64, err error) {
	if !s.payable(x) {
		return 0, ErrRequete
	}
	// Avant la transaction : une clé se lit sur la même connexion.
	refus := [2]error{s.verifierPermis(permis, false, x), s.verifierPermis(permis, true, x)}
	err = s.tx(func(tx *sql.Tx) error {
		l, err := s.ajouteeTx(tx, sBoite)
		if err != nil && !errors.Is(err, ErrEndormie) {
			return err
		}
		a := l.ajoutee
		if paye = a.exercice; x <= paye {
			return nil
		}
		if x != paye+1 {
			return ErrRequete
		}
		if err := refus[sortePermis(a.jetable)-sortePermisFixe]; err != nil {
			return err
		}
		if err := marquerPermis(tx, permis, x); err != nil {
			return err
		}
		a.exercice, paye = x, x
		_, err = tx.Exec(`UPDATE annuaire SET exercice=?, fin_jour=? WHERE id=?`, x, a.fin(), l.id[:])
		return err
	})
	return paye, err
}

// permisARendreTx : ceux de l'identité partie de cette boîte.
func (s *Service) permisARendreTx(tx *sql.Tx, boite [16]byte) error {
	_, err := tx.Exec(compte.SQLRendrePermis+`(SELECT id FROM annuaire WHERE boite=? AND efface_jour<=?)`,
		s.exercice(), s.now().Unix(), boite[:], int64(s.jour())*jourS)
	return err
}

// RendrePermis : échange le permis de l'exercice x d'une identité partie (supprimée, ou à sa fin) contre un neuf : signe
// en aveugle la demande, sans session, une fois ; la même demande est signée de nouveau. Refus : ErrSansEntree (rien à
// rendre) ; ErrPermisPris (autre demande déjà signée) ; ErrRequete ; privacypass.ErrOccupe.
func (s *Service) RendrePermis(ctx context.Context, sBoite [32]byte, x int64, demande []byte) ([]byte, error) {
	if c := s.exercice(); x < c || !s.payable(x) {
		return nil, ErrRequete
	}
	b, e := Boite(sBoite), sha256.Sum256(demande)
	rendre, err := s.jetons.permis.Prendre(ctx, b)
	if err != nil {
		return nil, err
	}
	defer rendre()
	var cles [2]cleJeton
	for i := range cles {
		if cles[i], err = s.jetons.cle(debutExercice(x), sortePermisFixe+Sorte(i), false); err != nil {
			return nil, err
		}
	}
	var cle cleJeton
	err = s.tx(func(tx *sql.Tx) error {
		if err := s.permisARendreTx(tx, b); err != nil {
			return err
		}
		var jetable bool
		var signee []byte
		err := tx.QueryRow(`SELECT jetable, demande FROM permis_rendus WHERE boite=? AND exercice=?`, b[:], x).Scan(&jetable, &signee)
		if errors.Is(err, sql.ErrNoRows) {
			return ErrSansEntree
		}
		if err != nil {
			return err
		}
		if cle = cles[sortePermis(jetable)-sortePermisFixe]; cle.SK == nil || !cle.RequeteValide(demande) {
			return ErrRequete
		}
		if signee != nil && !bytes.Equal(signee, e[:]) {
			return ErrPermisPris
		}
		_, err = tx.Exec(`UPDATE permis_rendus SET demande=? WHERE boite=? AND exercice=?`, e[:], b[:], x)
		return err
	})
	if err != nil {
		return nil, err
	}
	sigs, err := cle.Signer([][]byte{demande})
	if err != nil {
		return nil, err
	}
	return sigs[0], nil
}
