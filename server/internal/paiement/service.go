package paiement

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"errors"
	"net/http"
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
	ErrSignature    = errors.New("signature du webhook invalide")
	ErrPrestataire  = errors.New("réponse du prestataire refusée")
	ErrOccupe       = errors.New("serveur occupé")
	ErrConflit      = errors.New("pass déjà utilisé pour une commande")
	ErrMoyen        = errors.New("moyen de paiement non proposé")
	ErrFormule      = errors.New("formule invalide")
	ErrRenonciation = errors.New("renonciation au droit de rétractation non cochée")
	// ErrSuspendu : ventes suspendues par l'exploitant (tableau de bord) ; 503 comme ErrOccupe.
	ErrSuspendu = errors.New("ventes suspendues par l'exploitant")
)

// Demande : ce que le prestataire reçoit pour créer sa page de paiement (rien de personnel).
type Demande struct {
	Commande    Commande
	Formule     Formule
	Ventilation Ventilation
	Retour      string // <SHH_ORIGIN>/pricing/return
	Webhook     string // <SHH_ORIGIN>/api/payment/webhook/<prestataire>
	// RenonciationHeure : secondes Unix de la commande (case cochée), preuve gardée par le
	// prestataire avec la transaction (conception §9.4).
	RenonciationHeure int64
}

// Session : page de paiement hébergée du prestataire.
type Session struct {
	URL string
}

// Sorte d'événement tiré d'un webhook vérifié.
type Sorte uint8

const (
	Confirme  Sorte = iota + 1 // paiement confirmé : crédit d'une période
	NonAbouti                  // refusé, expiré, abandonné
	Revoque                    // remboursement total, litige, reversement
)

// Evenement : une conséquence d'un webhook, déjà vérifié par le prestataire.
type Evenement struct {
	Sorte Sorte
	// Commande, si le webhook la porte (métadonnées, custom_id, order_id).
	Commande     Commande
	AvecCommande bool
	// Ref : référence du paiement chez le prestataire (Confirme : enregistrée ; Revoque : pour
	// retrouver la commande sans métadonnées).
	Ref string
	// Montant TTC en centimes et devise en minuscules (Confirme).
	Montant int64
	Devise  string
}

// Prestataire : un moyen de paiement, appels sortants et vérification des webhooks. Paiement
// unique seulement (D42-44 : Stripe, PayPal et les abonnements retirés le 1er décembre 2026).
// Implémentation : nowpayments.go (un BTCPay Server hébergé par nous le remplacera).
type Prestataire interface {
	Moyen() Moyen
	Nom() string // « nowpayments » (chemin du webhook)
	Creer(ctx context.Context, d Demande) (Session, error)
	// Lire vérifie la signature (ErrSignature sinon) puis traduit le webhook en événements.
	Lire(ctx context.Context, h http.Header, corps []byte) ([]Evenement, error)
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
	s := &Service{db: c.DB, now: c.Now, origine: c.Origine, regime: c.Regime}
	if c.Emetteur != "" {
		s.jetons = NouveauxJetons(c.DB, c.Now, c.Emetteur)
	}
	for _, p := range c.Prestataires {
		m := p.Moyen()
		if m != Crypto || s.prest[m] != nil {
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

// Moyens proposés : la crypto, ou aucun (régime OSS, voir vendable).
func (s *Service) Moyens() []Moyen {
	if s.vendable(Crypto) {
		return []Moyen{Crypto}
	}
	return nil
}

// vendable : le moyen m peut prendre une nouvelle commande. Jamais sous le régime OSS
// (conception §9.1) : il exige la TVA du pays de l'acheteur, que le service ne demande plus
// (D42-45). Le prestataire reste inscrit pour ses webhooks (PrestataireDe) : un paiement tardif
// ou un remboursement d'une commande passée avant le changement de régime est traité.
func (s *Service) vendable(m Moyen) bool {
	return m == Crypto && s.prest[m] != nil && s.regime != OSS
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
func (s *Service) Commander(ctx context.Context, p Pass, f Formule, renonciation bool) (string, error) {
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
	v, err := Ventiler(s.regime, Prix(f.Offre, f.Jours))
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
	// renouvelle = 0 et abonnement NULL : colonnes gardées (aucune migration), plus jamais
	// remplies depuis le retrait des abonnements (D42-44).
	_, err = s.db.Exec(`INSERT INTO commandes(id,q,offre,jours,renouvelle,moyen,etat,abonnement,cree_jour,garde_jour)
		VALUES(?,?,?,?,0,?,?,NULL,?,?)`, c[:], q[:], f.Offre, f.Jours, f.Moyen, etatAttente, auj, auj+gardeAttente)
	if err != nil {
		if strings.Contains(err.Error(), "UNIQUE") {
			return "", ErrConflit
		}
		return "", err
	}
	s.compterRecente(now, 1)
	ses, err := pr.Creer(ctx, Demande{Commande: c, Formule: f, Ventilation: v,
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

// Etat d'un pass (conception §5.6).
type Etat struct {
	Etat  string // attente, payee, non_aboutie, anomalie, revoquee, inconnue
	Offre Offre  // 0 si inconnue
	Fin   int64  // jour (secondes Unix, minuit UTC) ; 0 si aucun
}

var nomsEtats = [...]string{"inconnue", "attente", "payee", "non_aboutie", "anomalie", "revoquee"}

// EtatDe : commande et pass du porteur de p.
func (s *Service) EtatDe(p Pass) (Etat, error) {
	q := p.Empreinte()
	var e Etat
	var etat, offre int
	err := s.db.QueryRow(`SELECT etat, offre FROM commandes WHERE q=?`, q[:]).Scan(&etat, &offre)
	switch {
	case errors.Is(err, sql.ErrNoRows):
	case err != nil:
		return e, err
	default:
		e.Etat, e.Offre = nomsEtats[etat], Offre(offre)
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

// RevoquerPorteur : le porteur de p révoque son pass (suppression du compte, conception §5.6) :
// `revoque` = 1, réserve vidée, `fin_jour` ramenée à aujourd'hui ; sa commande payée passe
// « révoquée ». Pass inconnu ou déjà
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
	if _, err := tx.Exec(`UPDATE passes SET revoque=1, jetons=0, fin_jour=MIN(fin_jour, ?) WHERE q=? AND revoque=0`, auj, q[:]); err != nil {
		return err
	}
	if _, err := tx.Exec(`UPDATE commandes SET etat=?, garde_jour=MAX(garde_jour, ?) WHERE q=? AND etat=?`,
		etatRevoquee, auj+gardeLitiges, q[:], etatPayee); err != nil {
		return err
	}
	return tx.Commit()
}

// Webhook : vérifie et applique un webhook du prestataire pr. Chaque événement est appliqué
// dans sa propre transaction ; un événement déjà appliqué ne change rien (idempotence).
func (s *Service) Webhook(ctx context.Context, pr Prestataire, h http.Header, corps []byte) error {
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
	}
	return nil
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
	id    []byte
	q     []byte
	offre Offre
	jours int
	etat  int
}

// trouver : la commande de l'événement (métadonnées, puis référence).
func trouver(tx *sql.Tx, pr string, ev Evenement) (ligneCommande, bool, error) {
	var l ligneCommande
	var q string
	var arg []byte
	switch {
	case ev.AvecCommande:
		q, arg = `id=?`, ev.Commande[:]
	case ev.Ref != "":
		q, arg = `id=(SELECT commande FROM refs WHERE r=?)`, empreinteRef(pr, ev.Ref)
	default:
		return l, false, nil
	}
	err := tx.QueryRow(`SELECT id, q, offre, jours, etat FROM commandes WHERE `+q, arg).
		Scan(&l.id, &l.q, &l.offre, &l.jours, &l.etat)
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
	if !ok {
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
		if ev.Montant != Prix(l.offre, l.jours) || ev.Devise != "eur" || l.etat == etatRevoquee {
			// Montant ou devise inattendus, ou pass révoqué : aucun crédit (conception §4.4).
			// Commande déjà payée (second paiement au montant inattendu) : son pass reste valable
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
		// Remboursement d'un paiement nommé (NOWPayments : payment_id, sans montant) : il ne
		// révoque le pass que s'il est le paiement de cette commande. Paiement inconnu de la
		// commande, ou commande payée plusieurs fois (un second paiement, d'un montant
		// inattendu, a pu seul être remboursé) : aucune révocation automatique, l'anomalie est
		// comptée et le propriétaire tranche (révocation à la main). Revue du 1er décembre.
		if ev.Ref != "" {
			var avec, total int
			if err := tx.QueryRow(`SELECT count(*) FILTER (WHERE r=?), count(*) FROM refs WHERE commande=?`,
				empreinteRef(pr.Nom(), ev.Ref), l.id).Scan(&avec, &total); err != nil {
				return err
			}
			if avec == 0 || total > 1 {
				return s.valider(tx, pr, effetAnomalie)
			}
		}
		if _, err := tx.Exec(`UPDATE passes SET revoque=1, jetons=0, fin_jour=MIN(fin_jour, ?) WHERE q=?`, auj, l.q); err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE commandes SET etat=?, garde_jour=MAX(garde_jour, ?) WHERE id=?`,
			etatRevoquee, auj+gardeLitiges, l.id); err != nil {
			return err
		}
		if l.etat != etatRevoquee {
			return s.valider(tx, pr, effetRevocation)
		}
	}
	return tx.Commit()
}

// crediter : une période de plus pour le pass de la commande (conception §5.4) ; rend la
// nouvelle fin. De date à date (D42-43) : un mois ou un an du calendrier, au quantième du
// début du pass (debut_jour ; le 29, 30 ou 31 : dernier jour des mois plus courts), comme le
// prestataire prélève.
//   - Pass nouveau : commence aujourd'hui, finit à la même date du mois (ou de l'an) suivant.
//   - Pass en cours (payé au plus tard le jour de sa fin) : la période s'ajoute à sa fin.
//   - Pass fini (paiement arrivé après la fin) : la période part du jour du paiement, qui
//     devient la nouvelle date du pass (décision du propriétaire, 1er décembre : « ça part du
//     moment où il a payé »).
//
// Paiement unique seulement (D42-44) : aucune tolérance après la fin, le pass s'arrête à sa date.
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
	// gardée (second paiement le lendemain de la fin : pas de seconde réserve) ; prochaine recharge dans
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
	err = tx.QueryRow(`SELECT offre, debut_jour, fin_jour, jetons, recharge_jour, revoque, offert FROM passes WHERE q=?`, q[:]).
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
	tx.Commit()
	if err := s.appliquer(revocateur{}, Evenement{Sorte: Revoque, Commande: c, AvecCommande: true}); err != nil {
		return true, err
	}
	return true, nil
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
