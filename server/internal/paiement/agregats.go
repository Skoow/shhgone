package paiement

import (
	"database/sql"
	"errors"
	"io/fs"
	"os"
	"sync/atomic"
)

// Agrégats du paiement pour le tableau de bord d'administration. Que des entiers et des
// booléens : comptés depuis le démarrage, en mémoire (un entier chacun, sans clé : ni pass, ni
// commande, ni montant, ni pays ; perdus au redémarrage, comme internal/usage), ou lus à
// l'instant par COUNT dans paiements.db (aucune ligne n'en sort).
// Aucun montant, même agrégé : le chiffre d'affaires se lit chez le prestataire, jamais ici (le
// serveur ne garde aucun montant, conception du paiement §5.1).

// indiceDe : indice des compteurs du prestataire pr, son Moyen (3 : crypto) ; 0 : révocation à la main (shhdrop admin paiement revoquer).
func indiceDe(pr Prestataire) int {
	if _, ok := pr.(revocateur); ok {
		return 0
	}
	if m := pr.Moyen(); m == Crypto {
		return int(m)
	}
	return 0
}

// compteursPrestataire : commandes (pages de paiement créées) ; credits (paiements confirmés et
// crédités) ; anomalies (paiements confirmés au montant ou à la devise inattendus : aucun
// crédit) ; revocations (remboursement total, litige ou révocation à la main appliqués) ;
// refuses (webhooks refusés : signature fausse, ou ne visant aucune commande connue).
type compteursPrestataire struct {
	commandes, credits, anomalies, revocations, refuses atomic.Int64
}

type compteurs struct {
	par [4]compteursPrestataire
	// ventes : paiements crédités par offre (indice 0 Plus, 1 Pro) et période (0 un mois, 1 un
	// an), depuis le démarrage : quatre entiers, ni pass, ni commande, ni montant. Lus par
	// l'historique quotidien du tableau de bord (D42-57), qui en tire un chiffre d'affaires
	// estimé au prix public (offres.go), jamais un montant reçu.
	ventes [2][2]atomic.Int64
	// relectures : webhooks à la signature juste dont la relecture chez le prestataire, ou sa
	// réponse, a été refusée (ErrPrestataire) : aucun crédit (D42-57).
	relectures atomic.Int64
}

// Erreurs : depuis le démarrage, tous prestataires confondus : webhooks refusés (signature
// fausse ou commande inconnue), anomalies (montant ou devise inattendus), relectures refusées.
// Trois entiers, rien d'autre (tableau de bord, D42-57).
func (s *Service) Erreurs() (refuses, anomalies, relectures int64) {
	for i := range s.cpt.par {
		refuses += s.cpt.par[i].refuses.Load()
		anomalies += s.cpt.par[i].anomalies.Load()
	}
	return refuses, anomalies, s.cpt.relectures.Load()
}

// vendu : une période de l'offre o (1 Plus, 2 Pro) créditée, d'un mois (JoursMois) ou d'un an.
func (c *compteurs) vendu(o Offre, jours int) {
	if !o.Valide() {
		return
	}
	p := 0
	if jours == JoursAn {
		p = 1
	}
	c.ventes[o-1][p].Add(1)
}

// Ventes : paiements crédités depuis le démarrage, [Plus mois, Plus an, Pro mois, Pro an].
func (s *Service) Ventes() [4]int64 {
	v := &s.cpt.ventes
	return [4]int64{v[0][0].Load(), v[0][1].Load(), v[1][0].Load(), v[1][1].Load()}
}

// Suspendue : ventes suspendues par l'exploitant (lecture à l'instant, sans la base). Avec un
// fichier de suspension (décision du propriétaire du 6 décembre, campagne d'essais, n° 35 :
// écrite sur disque, la suspension survit au redémarrage) : sa présence suspend ; échec fermé
// comme le fichier de gel (toute autre erreur que « absent » suspend).
func (s *Service) Suspendue() bool {
	if s.fichierSuspension == "" {
		return s.suspendu.Load()
	}
	return FichierSuspenduPresent(s.fichierSuspension)
}

// FichierSuspenduPresent : le fichier de suspension des ventes existe (ou ne peut pas être lu).
func FichierSuspenduPresent(chemin string) bool {
	_, err := os.Stat(chemin)
	return !errors.Is(err, fs.ErrNotExist)
}

// SuspendreFichier : pose (v vrai, fichier vide en 0600) ou retire le fichier de suspension des
// ventes ; idempotent. Sert au serveur (tableau de bord) et à « shhdrop admin ventes ».
func SuspendreFichier(chemin string, v bool) error {
	if !v {
		if err := os.Remove(chemin); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return err
		}
		return nil
	}
	f, err := os.OpenFile(chemin, os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	return f.Close()
}

func (c *compteurs) refuse(pr Prestataire) { c.par[indiceDe(pr)].refuses.Add(1) }

// compteursJetons : indice = Offre (1 Plus, 2 Pro) ; rendus : jetons dépensés pour une création
// refusée ensuite, redevenus utilisables.
type compteursJetons struct {
	emis, depenses [3]atomic.Int64
	rendus         atomic.Int64
	// appelsEmis, appelsDepenses : jetons d'appel (appels.go, campagne d'essais n° 30).
	appelsEmis, appelsDepenses atomic.Int64
}

type effet uint8

const (
	effetCredit effet = iota + 1
	effetAnomalie
	effetRevocation
)

// valider : valide la transaction d'un événement, puis le compte (seulement s'il est écrit).
func (s *Service) valider(tx *sql.Tx, pr Prestataire, e effet) error {
	if err := tx.Commit(); err != nil {
		return err
	}
	c := &s.cpt.par[indiceDe(pr)]
	switch e {
	case effetCredit:
		c.credits.Add(1)
	case effetAnomalie:
		c.anomalies.Add(1)
	case effetRevocation:
		c.revocations.Add(1)
	}
	return nil
}

// AgregatsPrestataire : un prestataire, depuis le démarrage. Configure : secrets présents ;
// Vendable : il prend de nouvelles commandes (son prestataire est configuré).
type AgregatsPrestataire struct {
	Configure   bool  `json:"configure"`
	Vendable    bool  `json:"vendable"`
	Commandes   int64 `json:"commandes"`
	Credits     int64 `json:"paiements_credites"`
	Anomalies   int64 `json:"anomalies"`
	Revocations int64 `json:"revocations"`
	Refuses     int64 `json:"webhooks_refuses"`
}

// Agregats : GET /api/payment du tableau de bord.
type Agregats struct {
	// Suspendu : ventes suspendues par l'exploitant (gardé au redémarrage, n° 35 du 6 décembre).
	Suspendu bool `json:"ventes_suspendues"`
	// Crypto : prestataire de la cryptomonnaie, seul moyen (D42-44) : OxaPay (D42-54), « non
	// configuré » tant que sa clé n'est pas posée. RevocationsMain : shhdrop admin paiement
	// revoquer.
	Crypto          AgregatsPrestataire `json:"crypto"`
	RevocationsMain int64               `json:"revocations_a_la_main"`
	// Lus à l'instant dans paiements.db : pass payés valables (non révoqués, non échus) par
	// offre ; pass payés révoqués encore gardés ; accès offerts valables (comptés à part : ni
	// vendus ni payés) ; commandes en attente de paiement (gardées 7 jours) ; anomalies gardées
	// pour les litiges.
	PassPlus      int `json:"pass_plus"`
	PassPro       int `json:"pass_pro"`
	PassRevoques  int `json:"pass_revoques"`
	AccesOfferts  int `json:"acces_offerts"`
	EnAttente     int `json:"commandes_en_attente"`
	AnomaliesBase int `json:"anomalies_gardees"`
	// Recentes, RecentesMax : commandes créées ces 4 dernières heures (compteur en mémoire) et
	// plafond des commandes en attente récentes (§8) ; au plafond, les ventes répondent 503.
	Recentes    int64 `json:"commandes_recentes"`
	RecentesMax int   `json:"commandes_recentes_max"`
	// Jetons anonymes depuis le démarrage, par offre (indice 0 Plus, 1 Pro). JetonsActif :
	// émission configurée.
	JetonsActif    bool     `json:"jetons_actif"`
	JetonsEmis     [2]int64 `json:"jetons_emis"`
	JetonsDepenses [2]int64 `json:"jetons_depenses"`
	JetonsRendus   int64    `json:"jetons_rendus"`
}

func (s *Service) prestataire(m Moyen) AgregatsPrestataire {
	c := &s.cpt.par[m]
	return AgregatsPrestataire{Configure: s.prest[m] != nil, Vendable: s.vendable(m), Commandes: c.commandes.Load(),
		Credits: c.credits.Load(), Anomalies: c.anomalies.Load(), Revocations: c.revocations.Load(), Refuses: c.refuses.Load()}
}

// Agregats : lus à l'instant (deux requêtes d'agrégat ; une seule connexion à la base).
func (s *Service) Agregats() (Agregats, error) {
	now := s.now()
	auj := jourDe(now)
	a := Agregats{Suspendu: s.Suspendue(), Crypto: s.prestataire(Crypto), RevocationsMain: s.cpt.par[0].revocations.Load(),
		Recentes: s.nRecentes(now), RecentesMax: maxEnAttente, JetonsActif: s.jetons != nil}
	if err := s.db.QueryRow(`SELECT coalesce(sum(offert=0 AND revoque=0 AND fin_jour>?1 AND offre=1), 0),
		coalesce(sum(offert=0 AND revoque=0 AND fin_jour>?1 AND offre=2), 0), coalesce(sum(offert=0 AND revoque=1), 0),
		coalesce(sum(offert=1 AND revoque=0 AND fin_jour>?1), 0) FROM passes`, auj).Scan(
		&a.PassPlus, &a.PassPro, &a.PassRevoques, &a.AccesOfferts); err != nil {
		return Agregats{}, err
	}
	if err := s.db.QueryRow(`SELECT coalesce(sum(etat=?1), 0), coalesce(sum(etat=?2), 0) FROM commandes`, etatAttente, etatAnomalie).Scan(
		&a.EnAttente, &a.AnomaliesBase); err != nil {
		return Agregats{}, err
	}
	if j := s.jetons; j != nil {
		a.JetonsEmis = [2]int64{j.cpt.emis[Plus].Load(), j.cpt.emis[Pro].Load()}
		a.JetonsDepenses = [2]int64{j.cpt.depenses[Plus].Load(), j.cpt.depenses[Pro].Load()}
		a.JetonsRendus = j.cpt.rendus.Load()
	}
	return a, nil
}

// Suspendre : ventes suspendues (true) ou rétablies (false) par l'exploitant. Avec un fichier de
// suspension (Config.FichierSuspension, le cas du serveur) : écrit sur disque, gardé au
// redémarrage (décision du propriétaire du 6 décembre, campagne d'essais, n° 35 ; ADMIN-7) ;
// sans : en mémoire seulement (tests). Seules les nouvelles commandes sont refusées
// (ErrSuspendu, 503) : les webhooks restent traités (un paiement en cours est crédité, un
// remboursement révoque) et les pass payés gardent leurs jetons et leurs droits.
func (s *Service) Suspendre(v bool) error {
	if s.fichierSuspension == "" {
		s.suspendu.Store(v)
		return nil
	}
	return SuspendreFichier(s.fichierSuspension, v)
}
