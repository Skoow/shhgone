package paiement

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"errors"
	"io"
	"net/http"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// États d'une commande (colonne commandes.etat).
const (
	etatAttente    = 1
	etatPayee      = 2
	etatNonAboutie = 3
	etatAnomalie   = 4
	etatRevoquee   = 5
)

const jourS = 86400

// Durées de garde (conception §5.7, DP-12).
const (
	gardeAttente = 7 * jourS   // commande en attente ou non aboutie
	gardeLitiges = 180 * jourS // après la fin du pass : délai des litiges
	gardePass    = 31 * jourS  // pass après sa fin : validité des jetons émis
	maxEnAttente = 1000        // commandes en attente récentes au plus (§8)
	// heuresRecentes : une commande est « récente » pendant l'heure UTC de sa création et les
	// heuresRecentes-1 suivantes (3 à 4 h). Seules les récentes bloquent les ventes ; la
	// ligne reste 7 jours (gardeAttente) pour un paiement tardif.
	heuresRecentes = 4
)

func jourDe(t time.Time) int64 { return t.Unix() / jourS * jourS }

// Erreurs rendues à l'API (traduites en réponses fixes par handlers_paiement.go).
var (
	ErrSignature       = errors.New("signature du webhook invalide")
	ErrPasEncore       = errors.New("commande pas encore connue (le prestataire réessaiera)")
	ErrPrestataire     = errors.New("réponse du prestataire refusée")
	ErrOccupe          = errors.New("serveur occupé")
	ErrConflit         = errors.New("pass déjà utilisé pour une commande")
	ErrMoyen           = errors.New("moyen de paiement non proposé")
	ErrFormule         = errors.New("formule invalide")
	ErrRenonciation    = errors.New("renonciation au droit de rétractation non cochée")
	ErrAucunAbonnement = errors.New("aucun abonnement à arrêter")
	// ErrSuspendu : ventes suspendues par l'exploitant (tableau de bord) ; 503 comme ErrOccupe.
	ErrSuspendu = errors.New("ventes suspendues par l'exploitant")
)

// Demande : ce que le prestataire reçoit pour créer sa page de paiement (rien de personnel).
type Demande struct {
	Commande    Commande
	Formule     Formule
	Pays        string
	Ventilation Ventilation
	Retour      string // <SHH_ORIGIN>/pricing/return
	Webhook     string // <SHH_ORIGIN>/api/payment/webhook/<prestataire>
	// RenonciationHeure : secondes Unix de la commande (case cochée), preuve gardée par le
	// prestataire avec la transaction (conception §9.4).
	RenonciationHeure int64
}

// Session : page hébergée du prestataire et, pour un abonnement PayPal, son identifiant (connu
// dès la création).
type Session struct {
	URL        string
	Abonnement string
}

// Sorte d'événement tiré d'un webhook vérifié.
type Sorte uint8

const (
	Confirme          Sorte = iota + 1 // paiement confirmé : crédit d'une période
	NonAbouti                          // refusé, expiré, abandonné
	Revoque                            // remboursement total, litige, reversement
	PoseAbonnement                     // identifiant d'abonnement connu
	FinRenouvellement                  // abonnement arrêté (le pass va jusqu'à sa fin)
	// LieRef : une seconde référence du même paiement (Stripe : PaymentIntent d'une facture
	// d'abonnement, `invoice_payment.paid`) rangée avec la commande de Ref, pour qu'un
	// remboursement ou un litige qui ne porte qu'elle retrouve la commande (risque S10).
	LieRef
)

// Evenement : une conséquence d'un webhook, déjà vérifié par le prestataire.
type Evenement struct {
	Sorte Sorte
	// Commande, si le webhook la porte (métadonnées, custom_id, order_id).
	Commande     Commande
	AvecCommande bool
	// Abonnement : identifiant d'abonnement (à poser, ou pour retrouver la commande).
	Abonnement string
	// Ref : référence du paiement chez le prestataire (Confirme : enregistrée ; Revoque : pour
	// retrouver la commande sans métadonnées).
	Ref string
	// RefLiee : seconde référence du paiement de Ref (LieRef seulement).
	RefLiee string
	// Tardif (LieRef seulement) : événement de plus de 24 h ; Ref encore inconnue → ignoré
	// (200) au lieu d'un nouvel essai.
	Tardif bool
	// Montant TTC en centimes et devise en minuscules (Confirme).
	Montant int64
	Devise  string
}

// Prestataire : un moyen de paiement (Stripe, PayPal, NOWPayments), appels sortants et
// vérification des webhooks. Implémentations : stripe.go, paypal.go, nowpayments.go.
type Prestataire interface {
	Moyen() Moyen
	Nom() string // « stripe », « paypal », « nowpayments » (chemin du webhook)
	Creer(ctx context.Context, d Demande) (Session, error)
	// Lire vérifie la signature (ErrSignature sinon) puis traduit le webhook en événements.
	Lire(ctx context.Context, h http.Header, corps []byte) ([]Evenement, error)
	// Resilier arrête le renouvellement d'un abonnement à la fin de la période payée.
	Resilier(ctx context.Context, abonnement string) error
	// Origines : débuts d'adresse permis pour la redirection (conception §4.4).
	Origines() []string
}

// Config du service.
type Config struct {
	DB           *sql.DB
	Now          func() time.Time
	Origine      string // SHH_ORIGIN
	Regime       Regime
	Prestataires []Prestataire
	// Emetteur : issuer_name des jetons anonymes (hôte de SHH_ORIGIN) ; vide : pas de jetons.
	Emetteur string
}

// Service : commandes, pass et droits (conception §2, §5).
type Service struct {
	db      *sql.DB
	now     func() time.Time
	origine string
	regime  Regime
	prest   [4]Prestataire // indexé par Moyen
	jetons  *Jetons

	// recentes : commandes créées par heure UTC (heures depuis 1970), sur les heuresRecentes
	// dernières heures ; un entier par heure, aucune clé, mémoire seulement (perdu au
	// redémarrage : le plafond repart de zéro, jamais une vente bloquée de plus).
	mu       sync.Mutex
	recentes [heuresRecentes]struct{ heure, n int64 }

	// cpt : compteurs du tableau de bord depuis le démarrage (agregats.go) ; suspendu : ventes
	// suspendues par l'exploitant (tableau de bord), en mémoire seulement.
	cpt      compteurs
	suspendu atomic.Bool

	// journal : lignes fixes de la passe quotidienne (inactifs.go), nombres seulement ; os.Stderr.
	journal io.Writer
}

// compterRecente : d (+1 ou -1) commande créée dans l'heure de now.
func (s *Service) compterRecente(now time.Time, d int64) {
	h := now.Unix() / 3600
	s.mu.Lock()
	defer s.mu.Unlock()
	b := &s.recentes[h%heuresRecentes]
	if b.heure != h {
		b.heure, b.n = h, 0
	}
	b.n = max(0, b.n+d)
}

// nRecentes : commandes créées dans l'heure de now et les heuresRecentes-1 précédentes.
func (s *Service) nRecentes(now time.Time) int64 {
	h := now.Unix() / 3600
	s.mu.Lock()
	defer s.mu.Unlock()
	var n int64
	for _, b := range s.recentes {
		if b.heure > h-heuresRecentes && b.heure <= h {
			n += b.n
		}
	}
	return n
}

// NewService : au moins un prestataire, chacun une seule fois.
func NewService(c Config) (*Service, error) {
	if c.DB == nil || c.Now == nil || c.Origine == "" || c.Regime == 0 || len(c.Prestataires) == 0 {
		return nil, errors.New("paiement : configuration incomplète")
	}
	s := &Service{db: c.DB, now: c.Now, origine: c.Origine, regime: c.Regime, journal: os.Stderr}
	if c.Emetteur != "" {
		s.jetons = NouveauxJetons(c.DB, c.Now, c.Emetteur)
	}
	for _, p := range c.Prestataires {
		m := p.Moyen()
		if m < Carte || m > Crypto || s.prest[m] != nil {
			return nil, errors.New("paiement : prestataire en double ou inconnu")
		}
		s.prest[m] = p
	}
	return s, nil
}

// Jetons : émission et dépense des jetons anonymes (nil sans Emetteur).
func (s *Service) Jetons() *Jetons { return s.jetons }

// Regime : régime de TVA choisi par l'exploitant (SHH_TVA).
func (s *Service) Regime() Regime { return s.regime }

// Moyens proposés, dans l'ordre carte, PayPal, crypto.
func (s *Service) Moyens() []Moyen {
	var out []Moyen
	for m := Carte; m <= Crypto; m++ {
		if s.vendable(m) {
			out = append(out, m)
		}
	}
	return out
}

// vendable : le moyen m peut prendre une nouvelle commande. Sous le régime OSS, jamais la crypto
// (conception §9.1) : au-delà du seuil, l'OSS exige deux preuves de localisation non
// contradictoires, et un paiement crypto n'en donne qu'une (le pays déclaré). Le prestataire
// reste inscrit pour ses webhooks (PrestataireDe) : un paiement tardif ou un remboursement d'une
// commande passée avant le changement de régime est traité.
func (s *Service) vendable(m Moyen) bool {
	return m >= Carte && m <= Crypto && s.prest[m] != nil && !(m == Crypto && s.regime == OSS)
}

// Prestataire du webhook nommé (nil : inconnu ou non configuré).
func (s *Service) PrestataireDe(nom string) Prestataire {
	for _, p := range s.prest {
		if p != nil && p.Nom() == nom {
			return p
		}
	}
	return nil
}

// Commander : crée la commande puis la page hébergée du prestataire (conception §2 point 3).
// Le pass ne doit avoir servi à aucune autre commande (l'appareil en tire un par commande).
func (s *Service) Commander(ctx context.Context, p Pass, f Formule, pays string, renonciation bool) (string, error) {
	if !f.Valide() {
		return "", ErrFormule
	}
	if !renonciation {
		return "", ErrRenonciation
	}
	if !s.vendable(f.Moyen) {
		return "", ErrMoyen
	}
	if s.suspendu.Load() {
		return "", ErrSuspendu
	}
	pr := s.prest[f.Moyen]
	v, err := Ventiler(s.regime, pays, Prix(f.Offre, f.Jours))
	if err != nil {
		return "", err
	}
	c, err := nouvelleCommande()
	if err != nil {
		return "", err
	}
	q := p.Empreinte()
	now := s.now()
	auj := jourDe(now)
	// Plafond (§8) : 1 000 commandes à la fois encore en attente ET créées dans les dernières
	// heures. Les commandes en attente plus anciennes (gardées 7 jours pour un paiement tardif)
	// ne bloquent plus les ventes : il faut entretenir l'attaque.
	if s.nRecentes(now) >= maxEnAttente {
		var n int
		if err := s.db.QueryRow(`SELECT count(*) FROM commandes WHERE etat=?`, etatAttente).Scan(&n); err != nil {
			return "", err
		}
		if n >= maxEnAttente {
			return "", ErrOccupe
		}
	}
	_, err = s.db.Exec(`INSERT INTO commandes(id,q,offre,jours,renouvelle,moyen,etat,abonnement,cree_jour,garde_jour)
		VALUES(?,?,?,?,?,?,?,NULL,?,?)`, c[:], q[:], f.Offre, f.Jours, b2i(f.Renouvelle), f.Moyen, etatAttente, auj, auj+gardeAttente)
	if err != nil {
		if strings.Contains(err.Error(), "UNIQUE") {
			return "", ErrConflit
		}
		return "", err
	}
	s.compterRecente(now, 1)
	ses, err := pr.Creer(ctx, Demande{Commande: c, Formule: f, Pays: pays, Ventilation: v,
		Retour: s.origine + "/pricing/return", Webhook: s.origine + "/api/payment/webhook/" + pr.Nom(),
		RenonciationHeure: now.Unix()})
	if err == nil && !adressePermise(ses.URL, pr.Origines()) {
		err = ErrPrestataire
	}
	if err != nil {
		// Rien n'a été payé : la commande s'efface (le pass ne sert plus, l'appareil en tirera un autre).
		s.db.Exec(`DELETE FROM commandes WHERE id=?`, c[:])
		s.compterRecente(now, -1)
		return "", err
	}
	if ses.Abonnement != "" {
		if !abonnementValide(ses.Abonnement) {
			s.db.Exec(`DELETE FROM commandes WHERE id=?`, c[:])
			s.compterRecente(now, -1)
			return "", ErrPrestataire
		}
		if _, err := s.db.Exec(`UPDATE commandes SET abonnement=? WHERE id=?`, []byte(ses.Abonnement), c[:]); err != nil {
			return "", err
		}
	}
	s.cpt.par[f.Moyen].commandes.Add(1)
	return ses.URL, nil
}

// adressePermise : https, commence par une origine permise, aucun caractère de contrôle ni
// espace (l'adresse est donnée telle quelle au navigateur).
func adressePermise(u string, origines []string) bool {
	if len(u) > 2048 {
		return false
	}
	for i := 0; i < len(u); i++ {
		if u[i] <= 0x20 || u[i] >= 0x7f {
			return false
		}
	}
	for _, o := range origines {
		if strings.HasPrefix(u, o) && len(u) > len(o) {
			return true
		}
	}
	return false
}

// abonnementValide : identifiant d'abonnement du prestataire (sub_…, I-…) : 1 à 64 caractères
// [A-Za-z0-9_-].
func abonnementValide(a string) bool {
	if a == "" || len(a) > 64 {
		return false
	}
	for i := 0; i < len(a); i++ {
		c := a[i]
		if !(c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '_' || c == '-') {
			return false
		}
	}
	return true
}

func b2i(b bool) int {
	if b {
		return 1
	}
	return 0
}

// Etat d'un pass (conception §5.6).
type Etat struct {
	Etat       string // attente, payee, non_aboutie, anomalie, revoquee, inconnue
	Offre      Offre  // 0 si inconnue
	Fin        int64  // jour (secondes Unix, minuit UTC) ; 0 si aucun
	Renouvelle bool
}

var nomsEtats = [...]string{"inconnue", "attente", "payee", "non_aboutie", "anomalie", "revoquee"}

// EtatDe : commande et pass du porteur de p.
func (s *Service) EtatDe(p Pass) (Etat, error) {
	q := p.Empreinte()
	var e Etat
	var etat, offre, renouv int
	err := s.db.QueryRow(`SELECT etat, offre, renouvelle FROM commandes WHERE q=?`, q[:]).Scan(&etat, &offre, &renouv)
	switch {
	case errors.Is(err, sql.ErrNoRows):
	case err != nil:
		return e, err
	default:
		e.Etat, e.Offre, e.Renouvelle = nomsEtats[etat], Offre(offre), renouv == 1 && etat == etatPayee
	}
	var fin int64
	var rev int
	err = s.db.QueryRow(`SELECT offre, fin_jour, revoque FROM passes WHERE q=?`, q[:]).Scan(&offre, &fin, &rev)
	switch {
	case errors.Is(err, sql.ErrNoRows):
	case err != nil:
		return e, err
	default:
		e.Offre, e.Fin = Offre(offre), fin
		if e.Etat == "" {
			e.Etat = "payee"
			if rev == 1 {
				e.Etat = "revoquee"
			}
		}
	}
	if e.Etat == "" {
		e.Etat = "inconnue"
	}
	return e, nil
}

// Resilier : arrête le renouvellement de l'abonnement du porteur de p (conception §5.6).
func (s *Service) Resilier(ctx context.Context, p Pass) error {
	q := p.Empreinte()
	var id []byte
	var abo []byte
	var moyen int
	err := s.db.QueryRow(`SELECT id, abonnement, moyen FROM commandes WHERE q=? AND renouvelle=1 AND abonnement IS NOT NULL`, q[:]).
		Scan(&id, &abo, &moyen)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrAucunAbonnement
	}
	if err != nil {
		return err
	}
	pr := s.prest[moyen]
	if pr == nil {
		return ErrMoyen
	}
	if err := pr.Resilier(ctx, string(abo)); err != nil {
		return err
	}
	_, err = s.db.Exec(`UPDATE commandes SET renouvelle=0 WHERE id=?`, id)
	return err
}

// ErrRenouvellement : révocation par le porteur refusée tant qu'un renouvellement est en cours
// chez le prestataire (Resilier d'abord : sinon la personne resterait prélevée pour un pass mort).
var ErrRenouvellement = errors.New("paiement : renouvellement en cours (l'arrêter d'abord chez le prestataire)")

// RevoquerPorteur : le porteur de p révoque son pass (suppression du compte, conception §5.6) :
// `revoque` = 1, réserve vidée, `fin_jour` ramenée à aujourd'hui ; sa commande payée passe
// « révoquée » (un renouvellement arrivé ensuite n'est pas crédité). Pass inconnu ou déjà
// révoqué : rien, sans erreur (réponse neutre). Aucun remboursement. Rien ne relie ce pass à un
// compte.
func (s *Service) RevoquerPorteur(p Pass) error {
	q := p.Empreinte()
	auj := jourDe(s.now())
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var n int
	if err := tx.QueryRow(`SELECT count(*) FROM commandes WHERE q=? AND renouvelle=1 AND abonnement IS NOT NULL`, q[:]).Scan(&n); err != nil {
		return err
	}
	if n > 0 {
		return ErrRenouvellement
	}
	if _, err := tx.Exec(`UPDATE passes SET revoque=1, jetons=0, fin_jour=MIN(fin_jour, ?) WHERE q=? AND revoque=0`, auj, q[:]); err != nil {
		return err
	}
	if _, err := tx.Exec(`UPDATE commandes SET etat=?, renouvelle=0, garde_jour=MAX(garde_jour, ?) WHERE q=? AND etat=?`,
		etatRevoquee, auj+gardeLitiges, q[:], etatPayee); err != nil {
		return err
	}
	return tx.Commit()
}

// Webhook : vérifie et applique un webhook du prestataire pr. Chaque événement est appliqué
// dans sa propre transaction ; un événement déjà appliqué ne change rien (idempotence).
func (s *Service) Webhook(ctx context.Context, pr Prestataire, h http.Header, corps []byte) error {
	if c, ok := pr.(cibleur); ok {
		connu, err := s.vise(pr.Nom(), c.Cibles(corps))
		if err != nil {
			return err
		}
		if !connu {
			s.cpt.refuse(pr)
			return ErrSignature // même réponse qu'une signature fausse (400), aucun appel sortant
		}
	}
	evs, err := pr.Lire(ctx, h, corps)
	if err != nil {
		if errors.Is(err, ErrSignature) {
			s.cpt.refuse(pr)
		}
		return err
	}
	for _, ev := range evs {
		if err := s.appliquer(pr, ev); err != nil {
			return err
		}
		if ev.Sorte == Revoque {
			// Pass révoqué (remboursement total, litige) : plus aucun prélèvement sans accès.
			if err := s.arreterRevoquee(ctx, pr.Nom(), ev); err != nil {
				return err
			}
		}
	}
	return nil
}

// arreterRevoquee : la commande révoquée de ev dont le renouvellement court encore chez le
// prestataire (abonnement connu) le voit arrêté (Resilier du prestataire), puis `renouvelle` = 0.
// Échec : rendu (le webhook est réessayé par le prestataire, la révocation est idempotente).
func (s *Service) arreterRevoquee(ctx context.Context, nom string, ev Evenement) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	l, ok, err := trouver(tx, nom, ev)
	tx.Rollback()
	if err != nil || !ok {
		return err
	}
	return s.arreterCommande(ctx, l.id)
}

// arreterCommande : arrête chez son prestataire le renouvellement de la commande révoquée id
// (rien s'il ne court pas). Prestataire absent (révocation hors du serveur, shhdrop admin) :
// ErrRenouvellement.
func (s *Service) arreterCommande(ctx context.Context, id []byte) error {
	var abo []byte
	var moyen int
	err := s.db.QueryRow(`SELECT abonnement, moyen FROM commandes WHERE id=? AND etat=? AND renouvelle=1 AND abonnement IS NOT NULL`, id, etatRevoquee).
		Scan(&abo, &moyen)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if moyen < 0 || moyen >= len(s.prest) || s.prest[moyen] == nil {
		return ErrRenouvellement
	}
	if err := s.prest[moyen].Resilier(ctx, string(abo)); err != nil && !errors.Is(err, ErrAucunAbonnement) {
		return err
	}
	_, err = s.db.Exec(`UPDATE commandes SET renouvelle=0 WHERE id=?`, id)
	return err
}

// cibleur : prestataire dont la vérification d'un webhook coûte un appel sortant authentifié
// (PayPal). Avant de vérifier, Service.Webhook lit (Cibles, sans
// vérification) ce que vise le webhook ; s'il ne vise aucune commande connue chez nous, quel que
// soit son état, il est refusé comme une signature fausse, sans appel sortant. Ces valeurs non
// vérifiées ne servent qu'à cette recherche ; Lire relit le corps après vérification.
type cibleur interface {
	Cibles(corps []byte) []Evenement
}

// vise : au moins une commande de paiements.db (tout état) est visée par evs : par son
// identifiant, son abonnement ou l'empreinte d'une de ses références. Lecture seule.
func (s *Service) vise(pr string, evs []Evenement) (bool, error) {
	existe := func(q string, arg []byte) (bool, error) {
		var un int
		err := s.db.QueryRow(q, arg).Scan(&un)
		if errors.Is(err, sql.ErrNoRows) {
			return false, nil
		}
		return err == nil, err
	}
	for _, ev := range evs {
		var vu bool
		var err error
		if ev.AvecCommande {
			vu, err = existe(`SELECT 1 FROM commandes WHERE id=?`, ev.Commande[:])
		}
		if !vu && err == nil && ev.Abonnement != "" {
			vu, err = existe(`SELECT 1 FROM commandes WHERE abonnement=?`, []byte(ev.Abonnement))
		}
		for _, r := range []string{ev.Ref, ev.RefLiee} {
			if !vu && err == nil && r != "" {
				vu, err = existe(`SELECT 1 FROM refs WHERE r=?`, empreinteRef(pr, r))
			}
		}
		if vu || err != nil {
			return vu, err
		}
	}
	return false, nil
}

// empreinteRef : SHA-256(« shhdrop/v2/paiement/ref » ‖ 0x00 ‖ prestataire ‖ 0x00 ‖ référence).
func empreinteRef(pr string, ref string) []byte {
	h := sha256.New()
	h.Write([]byte("shhdrop/v2/paiement/ref"))
	h.Write([]byte{0})
	h.Write([]byte(pr))
	h.Write([]byte{0})
	h.Write([]byte(ref))
	return h.Sum(nil)
}

type ligneCommande struct {
	id         []byte
	q          []byte
	offre      Offre
	jours      int
	etat       int
	abonnement []byte
}

// trouver : la commande de l'événement (métadonnées, puis abonnement, puis référence).
func trouver(tx *sql.Tx, pr string, ev Evenement) (ligneCommande, bool, error) {
	var l ligneCommande
	var q string
	var arg []byte
	switch {
	case ev.AvecCommande:
		q, arg = `id=?`, ev.Commande[:]
	case ev.Abonnement != "":
		q, arg = `abonnement=?`, []byte(ev.Abonnement)
	case ev.Ref != "":
		q, arg = `id=(SELECT commande FROM refs WHERE r=?)`, empreinteRef(pr, ev.Ref)
	default:
		return l, false, nil
	}
	err := tx.QueryRow(`SELECT id, q, offre, jours, etat, abonnement FROM commandes WHERE `+q, arg).
		Scan(&l.id, &l.q, &l.offre, &l.jours, &l.etat, &l.abonnement)
	if errors.Is(err, sql.ErrNoRows) {
		return l, false, nil
	}
	return l, err == nil, err
}

func (s *Service) appliquer(pr Prestataire, ev Evenement) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	l, ok, err := trouver(tx, pr.Nom(), ev)
	if err != nil {
		return err
	}
	if ev.Sorte == LieRef {
		return lierRef(tx, pr.Nom(), ev, l, ok, jourDe(s.now()))
	}
	if !ok {
		// Un paiement confirmé sans commande dans ses métadonnées, retrouvé seulement par son
		// abonnement : l'activation n'est peut-être pas encore arrivée ; le prestataire réessaie.
		if ev.Sorte == Confirme && !ev.AvecCommande {
			return ErrPasEncore
		}
		return nil // commande purgée, autre application, remboursement non relié : rien
	}
	auj := jourDe(s.now())
	switch ev.Sorte {
	case Confirme:
		if ev.Ref == "" {
			return errors.New("paiement : confirmation sans référence")
		}
		r := empreinteRef(pr.Nom(), ev.Ref)
		var deja int
		if err := tx.QueryRow(`SELECT count(*) FROM refs WHERE r=?`, r).Scan(&deja); err != nil {
			return err
		}
		if deja > 0 {
			return nil // déjà crédité
		}
		if _, err := tx.Exec(`INSERT INTO refs(r, commande, jour) VALUES(?,?,?)`, r, l.id, auj); err != nil {
			return err
		}
		if err := poserAbonnement(tx, l, ev.Abonnement); err != nil {
			return err
		}
		if ev.Montant != Prix(l.offre, l.jours) || ev.Devise != "eur" || l.etat == etatRevoquee {
			// Montant ou devise inattendus, ou pass révoqué : aucun crédit (conception §4.4).
			// Commande déjà payée (renouvellement au montant inattendu) : son pass reste valable
			// jusqu'à sa fin, l'état ne redescend pas ; l'anomalie est seulement comptée.
			if l.etat != etatRevoquee && l.etat != etatPayee {
				if _, err := tx.Exec(`UPDATE commandes SET etat=?, garde_jour=? WHERE id=?`, etatAnomalie, auj+gardeLitiges, l.id); err != nil {
					return err
				}
			}
			return s.valider(tx, pr, effetAnomalie)
		}
		fin, err := crediter(tx, l, auj)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE commandes SET etat=?, garde_jour=? WHERE id=?`, etatPayee, fin+gardeLitiges, l.id); err != nil {
			return err
		}
		return s.valider(tx, pr, effetCredit)
	case NonAbouti:
		if l.etat == etatAttente {
			if _, err := tx.Exec(`UPDATE commandes SET etat=? WHERE id=?`, etatNonAboutie, l.id); err != nil {
				return err
			}
		}
	case Revoque:
		// Remboursement d'un montant connu, inférieur au prix : partiel, aucun effet (DP-11).
		if ev.Montant > 0 && ev.Montant < Prix(l.offre, l.jours) {
			return nil
		}
		if _, err := tx.Exec(`UPDATE passes SET revoque=1, jetons=0, fin_jour=MIN(fin_jour, ?) WHERE q=?`, auj, l.q); err != nil {
			return err
		}
		// `renouvelle` reste à 1 si un abonnement court chez le prestataire : arreterCommande
		// l'arrête après la transaction, puis le remet à 0 (sinon, prélevé sans accès).
		if _, err := tx.Exec(`UPDATE commandes SET etat=?, renouvelle=CASE WHEN abonnement IS NULL THEN 0 ELSE renouvelle END, garde_jour=MAX(garde_jour, ?) WHERE id=?`,
			etatRevoquee, auj+gardeLitiges, l.id); err != nil {
			return err
		}
		if l.etat != etatRevoquee {
			return s.valider(tx, pr, effetRevocation)
		}
	case PoseAbonnement:
		if err := poserAbonnement(tx, l, ev.Abonnement); err != nil {
			return err
		}
	case FinRenouvellement:
		if _, err := tx.Exec(`UPDATE commandes SET renouvelle=0 WHERE id=?`, l.id); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// lierRef : range l'empreinte de ev.RefLiee avec la commande de ev.Ref (déjà créditée). Déjà
// rangée (paiement unique dont le PaymentIntent est la référence du crédit, ou événement
// rejoué) : rien. Commande pas encore créditée : le prestataire réessaie (les événements
// Stripe n'arrivent pas dans l'ordre), sauf après 24 h (Tardif) : rien. Seule une empreinte est gardée, comme pour Ref (§5.1).
func lierRef(tx *sql.Tx, pr string, ev Evenement, l ligneCommande, ok bool, auj int64) error {
	if ev.Ref == "" || ev.RefLiee == "" {
		return nil
	}
	r := empreinteRef(pr, ev.RefLiee)
	var deja int
	if err := tx.QueryRow(`SELECT count(*) FROM refs WHERE r=?`, r).Scan(&deja); err != nil {
		return err
	}
	if deja > 0 {
		return nil
	}
	if !ok {
		if ev.Tardif {
			return nil // facture jamais créditée (motif hors création et cycle, commande purgée)
		}
		return ErrPasEncore
	}
	if _, err := tx.Exec(`INSERT INTO refs(r, commande, jour) VALUES(?,?,?)`, r, l.id, auj); err != nil {
		return err
	}
	return tx.Commit()
}

// poserAbonnement : identifiant d'abonnement gardé une fois (jamais remplacé par un autre).
func poserAbonnement(tx *sql.Tx, l ligneCommande, abo string) error {
	if abo == "" || l.abonnement != nil {
		return nil
	}
	if !abonnementValide(abo) {
		return ErrPrestataire
	}
	_, err := tx.Exec(`UPDATE commandes SET abonnement=? WHERE id=?`, []byte(abo), l.id)
	return err
}

// margeAbonnement : jours pendant lesquels le pass d'un abonnement **en cours de renouvellement**
// (commande payée, identifiant d'abonnement, renouvelle = 1) donne encore des jetons après
// fin_jour. fin_jour tombe à minuit UTC, le prélèvement suivant quelques heures plus tard (heure
// de la souscription, facture en préparation, webhook) : sans marge, l'abonné perdait l'accès
// chaque mois entre les deux (relecture du 30 novembre). Un paiement reçu pendant la marge
// prolonge le pass jusqu'à l'échéance suivante du calendrier (crediter) : aucune dérive. Aucune marge, donc aucun jour
// offert, dès que le renouvellement est arrêté (par la personne, par le prestataire, paiement
// refusé puis abonnement annulé), ni pour un paiement unique, un accès offert ou un pass révoqué
// (décision du propriétaire, 30 novembre).
const margeAbonnement = 2 * jourS

// finAvecMarge : expression SQL de la fin d'un pass pour l'émission des jetons.
const finAvecMarge = `fin_jour + (SELECT CASE WHEN EXISTS(SELECT 1 FROM commandes c WHERE c.q=passes.q
	AND c.abonnement IS NOT NULL AND c.renouvelle=1 AND c.etat=2) THEN 172800 ELSE 0 END)`

// crediter : une période de plus pour le pass de la commande (conception §5.4) ; rend la
// nouvelle fin. De date à date (D42-43) : un mois ou un an du calendrier, au quantième du
// début du pass (debut_jour ; le 29, 30 ou 31 : dernier jour des mois plus courts), comme le
// prestataire prélève.
//   - Pass nouveau : commence aujourd'hui, finit à la même date du mois (ou de l'an) suivant.
//   - Pass en cours (payé au plus tard le jour de sa fin) : la période s'ajoute à sa fin.
//   - Pass fini (paiement arrivé après la fin, abonnement ou non) : la période part du jour du
//     paiement, qui devient la nouvelle date du pass (décision du propriétaire, 1er décembre :
//     « ça part du moment où il a payé »). Les jours sans paiement ne sont ni rattrapés ni
//     facturés ; le prélèvement suivant du prestataire, à son ancienne date, arrive pass en
//     cours et s'ajoute à la fin.
func crediter(tx *sql.Tx, l ligneCommande, auj int64) (int64, error) {
	var debut, fin int64
	err := tx.QueryRow(`SELECT debut_jour, fin_jour FROM passes WHERE q=?`, l.q).Scan(&debut, &fin)
	mois := moisDe(l.jours)
	switch {
	case errors.Is(err, sql.ErrNoRows):
		fin = ajouterMois(auj, mois, quantieme(auj))
		_, err = tx.Exec(`INSERT INTO passes(q, offre, debut_jour, fin_jour, jetons, recharge_jour, revoque) VALUES(?,?,?,?,?,?,0)`,
			l.q, l.offre, auj, fin, l.offre.Detail().JetonsPeriod, ajouterMois(auj, 1, quantieme(auj)))
		return fin, err
	case err != nil:
		return 0, err
	}
	if fin >= auj {
		fin = ajouterMois(fin, mois, quantieme(debut))
		_, err = tx.Exec(`UPDATE passes SET fin_jour=? WHERE q=?`, fin, l.q)
		return fin, err
	}
	fin = ajouterMois(auj, mois, quantieme(auj))
	// Réserve : remise à neuf si une recharge était due (pass fini depuis longtemps), sinon
	// gardée (paiement arrivé dans la marge : pas de seconde réserve) ; prochaine recharge dans
	// un mois, à la nouvelle date.
	_, err = tx.Exec(`UPDATE passes SET debut_jour=?, fin_jour=?,
		jetons=CASE WHEN recharge_jour <= ? THEN ? ELSE jetons END, recharge_jour=? WHERE q=?`,
		auj, fin, auj, l.offre.Detail().JetonsPeriod, ajouterMois(auj, 1, quantieme(auj)), l.q)
	return fin, err
}

// Prendre : jusqu'à n jetons de la réserve du pass de p (émission des jetons
// anonymes). La réserve est remise à sa valeur à chaque mois (de date à date) commencé avant la
// fin (sans report). Rend le nombre pris (0 : pass inconnu, révoqué, échu ou réserve vide).
func (s *Service) Prendre(p Pass, n int) (int, Offre, error) {
	if n <= 0 {
		return 0, 0, nil
	}
	q := p.Empreinte()
	tx, err := s.db.Begin()
	if err != nil {
		return 0, 0, err
	}
	defer tx.Rollback()
	var offre Offre
	var debut, fin, recharge int64
	var jetons, rev, offert int
	err = tx.QueryRow(`SELECT offre, debut_jour, `+finAvecMarge+`, jetons, recharge_jour, revoque, offert FROM passes WHERE q=?`, q[:]).
		Scan(&offre, &debut, &fin, &jetons, &recharge, &rev, &offert)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, 0, nil
	}
	if err != nil {
		return 0, 0, err
	}
	auj := jourDe(s.now())
	if rev == 1 || auj >= fin {
		return 0, offre, nil
	}
	for recharge <= auj {
		jetons, recharge = reserve(offre, offert == 1), ajouterMois(recharge, 1, quantieme(debut))
	}
	pris := min(n, jetons)
	if _, err := tx.Exec(`UPDATE passes SET jetons=?, recharge_jour=? WHERE q=?`, jetons-pris, recharge, q[:]); err != nil {
		return 0, 0, err
	}
	return pris, offre, tx.Commit()
}

// RevoquerBase : Revoquer sur une base ouverte hors du serveur (shhdrop admin paiement
// revoquer), sans prestataire.
func RevoquerBase(db *sql.DB, now func() time.Time, c Commande) (bool, error) {
	return (&Service{db: db, now: now}).Revoquer(c)
}

// Revoquer : révocation à la main par l'exploitant (remboursement partiel, abus constaté ;
// conception §5.5). false : commande inconnue.
func (s *Service) Revoquer(c Commande) (bool, error) {
	tx, err := s.db.Begin()
	if err != nil {
		return false, err
	}
	defer tx.Rollback()
	var q []byte
	if err := tx.QueryRow(`SELECT q FROM commandes WHERE id=?`, c[:]).Scan(&q); errors.Is(err, sql.ErrNoRows) {
		return false, nil
	} else if err != nil {
		return false, err
	}
	var renouv int
	if err := tx.QueryRow(`SELECT count(*) FROM commandes WHERE id=? AND renouvelle=1 AND abonnement IS NOT NULL`, c[:]).Scan(&renouv); err != nil {
		return false, err
	}
	tx.Commit()
	if renouv > 0 {
		// Renouvellement en cours : arrêté chez le prestataire AVANT la révocation (sinon la
		// personne resterait prélevée pour un pass mort) ; hors du serveur (shhdrop admin, aucun
		// prestataire) : refus, rien n'est révoqué.
		var moyen int
		if err := s.db.QueryRow(`SELECT moyen FROM commandes WHERE id=?`, c[:]).Scan(&moyen); err != nil {
			return false, err
		}
		if moyen < 0 || moyen >= len(s.prest) || s.prest[moyen] == nil {
			return true, ErrRenouvellement
		}
	}
	if err := s.appliquer(revocateur{}, Evenement{Sorte: Revoque, Commande: c, AvecCommande: true}); err != nil {
		return true, err
	}
	return true, s.arreterCommande(context.Background(), c[:])
}

// revocateur : prestataire fictif d'une révocation à la main (seul Nom sert).
type revocateur struct{ Prestataire }

func (revocateur) Nom() string { return "admin" }

// Purger : passe quotidienne (conception §5.7) : commandes non payées après 7 jours,
// commandes payées ou révoquées après leur garde (et leurs références), pass 31 jours après
// leur fin.
func (s *Service) Purger() error {
	auj := jourDe(s.now())
	if _, err := s.db.Exec(`DELETE FROM commandes WHERE etat IN (?,?) AND cree_jour+? <= ?`, etatAttente, etatNonAboutie, gardeAttente, auj); err != nil {
		return err
	}
	if _, err := s.db.Exec(`DELETE FROM commandes WHERE etat IN (?,?,?) AND garde_jour <= ?`, etatPayee, etatAnomalie, etatRevoquee, auj); err != nil {
		return err
	}
	_, err := s.db.Exec(`DELETE FROM passes WHERE fin_jour+? <= ?`, gardePass, auj)
	return err
}
