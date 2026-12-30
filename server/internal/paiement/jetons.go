package paiement

import (
	"bytes"
	"crypto/rsa"
	"crypto/sha256"
	"database/sql"
	"errors"
	"sync"
	"time"

	"github.com/skoow/shhdrop/server/internal/privacypass"
)

// Jetons anonymes des offres (conception du paiement §7 ; format et signatures : privacypass).
//
// Clés (S9, révocation) : une paire par formule et par JOUR (jour de Paris depuis le point 14 du
// 4 décembre, jourDe), tirée par le serveur à la
// première demande et gardée dans paiements.db ; un jeton n'est accepté que le jour de sa clé et
// le lendemain, puis la clé est effacée. Un pass révoqué (remboursement, litige) ne reçoit plus
// rien ; les jetons qu'il a déjà reçus meurent au plus tard le surlendemain. Les émissions sont
// bornées par jour et par pass (EmisParJour) : après une révocation, au plus ce nombre de
// partages payants peut encore être créé. La même clé du jour sert à tous : aucune clé ne
// désigne une personne. S17 : les clés sont tirées JoursAvance jours à l'avance et servies
// d'aujourd'hui à J+JoursAvance ; l'appareil garde celles qu'il a vues et refuse une clé
// différente pour un (jour, formule) déjà vu (web/src/paiement/jetons.ts). Limite : un serveur
// qui donne à un appareil ses propres clés dès le premier contact n'est pas détecté par cet
// appareil seul (§7, §15).

// MaxRequetes : jetons au plus par demande d'émission (§7) : 100 depuis D42-97 (50 avec D42-85,
// 10 avant ; 1 jeton = 10 Mio : 1 Go par demande, comme les 10 jetons de 100 Mio d'avant D42-85).
// Coût mesuré le 5 décembre 2026 (circl v1.6.5, un cœur) : 2,7 ms par signature RSA-2048
// aveugle, 0,05 ms par vérification ; jetons_bench_test.go : environ 3,6 ms par jeton,
// transaction comprise. Une demande pleine : environ 0,3 s de calcul, signé avant toute
// transaction. Pro : 30 720 jetons par mois, 308 demandes, environ 1 min 50 s de calcul par pass
// et par mois au plus ; EmisParJour (3 072) borne un pass à environ 11 s par jour. Un partage
// Pro de 20 Go : 2 048 jetons, environ 7 s de calcul serveur réparties sur l'envoi.
const MaxRequetes = 100

// EmisParJour : jetons (10 Mio, D42-97) émis au plus par pass et par jour de Paris (jourDe ; borne de ce qui
// survit à une révocation : 2 jours d'émission). D42-103 (5 décembre) : un dixième de la réserve
// du mois, Plus 1 536 (15 Gio), Pro 3 072 (30 Gio) ; un partage de la plus grande taille tient
// dans un jour (Plus 1 024 jetons, Pro 2 048). La réserve de la période (15 360 ou 30 720) reste
// la limite du mois.
func EmisParJour(o Offre) int {
	return reserve(o) / 10
}

// ErrPasDeJetons : pass inconnu, révoqué, échu, ou réserve (du mois ou du jour) épuisée.
var ErrPasDeJetons = errors.New("aucun jeton disponible pour ce pass")

// cleJour : clé d'émission d'une formule pour un jour.
type cleJour struct {
	jour  int64
	offre Offre
	privacypass.Cle
}

// Jetons : clés du jour, émission et dépense, sur paiements.db.
type Jetons struct {
	db       *sql.DB
	now      func() time.Time
	emetteur string
	mu       sync.Mutex
	cache    []cleJour // de la veille à J+privacypass.JoursAvance (au plus 3 × (JoursAvance + 2) entrées)
	// cpt : jetons émis, dépensés et rendus depuis le démarrage (tableau de bord, agregats.go).
	cpt compteursJetons
	// places : signatures en cours ; lots : demandes d'émission par pass
	// dans la minute lotsMinute (compteLots).
	places     privacypass.Places
	lotsMu     sync.Mutex
	lotsMinute int64
	lots       map[[32]byte]int
}

// NouveauxJetons : emetteur = nom public du service (hôte de SHH_ORIGIN).
func NouveauxJetons(db *sql.DB, now func() time.Time, emetteur string) *Jetons {
	return &Jetons{db: db, now: now, emetteur: emetteur, places: privacypass.NouvellesPlaces()}
}

// Emetteur : issuer_name du défi.
func (j *Jetons) Emetteur() string { return j.emetteur }

// cle : clé (jour, offre), lue ou tirée (creer : d'aujourd'hui à J+JoursAvance).
func (j *Jetons) cle(jour int64, o Offre, creer bool) (cleJour, bool, error) {
	j.mu.Lock()
	defer j.mu.Unlock()
	for _, c := range j.cache {
		if c.jour == jour && c.offre == o {
			return c, true, nil
		}
	}
	// Clés des jetons d'appel (appels.go) : table à part, une seule clé par jour pour Plus et Pro.
	lire, ecrire, args := `SELECT sk FROM cles_jetons WHERE jour=? AND offre=?`, `INSERT OR IGNORE INTO cles_jetons(jour, offre, sk) VALUES(?,?,?)`, []any{jour, o}
	if o == offreAppel {
		lire, ecrire, args = `SELECT sk FROM cles_appel WHERE jour=?`, `INSERT OR IGNORE INTO cles_appel(jour, sk) VALUES(?,?)`, []any{jour}
	}
	k, ok, err := privacypass.LireCle(j.db, lire, ecrire, args, creer)
	if !ok || err != nil {
		return cleJour{}, false, err
	}
	c := cleJour{jour, o, k}
	// Cache : de la veille à J+JoursAvance (rien n'est demandé au-delà).
	auj := jourDe(j.now())
	garde := j.cache[:0]
	for _, x := range j.cache {
		if x.jour >= auj-jourS {
			garde = append(garde, x)
		}
	}
	j.cache = append(garde, c)
	return c, true, nil
}

// CleDuJour : clé publique d'un jour (aujourd'hui à J+JoursAvance) pour une formule.
type CleDuJour struct {
	Jour  int64
	Offre Offre
	SPKI  []byte
}

// Cles : clés publiques d'aujourd'hui à J+JoursAvance, des deux formules (tirées au besoin), par
// jour croissant puis Plus, Pro. Une clé tirée ne change plus jusqu'à son effacement (Purger).
func (j *Jetons) Cles() ([]CleDuJour, error) {
	auj := jourDe(j.now())
	out := make([]CleDuJour, 0, 2*(privacypass.JoursAvance+1))
	for d := int64(0); d <= privacypass.JoursAvance; d++ {
		jour := auj + d*jourS
		for _, o := range []Offre{Plus, Pro} {
			c, _, err := j.cle(jour, o, true)
			if err != nil {
				return nil, err
			}
			out = append(out, CleDuJour{jour, o, c.SPKI})
		}
	}
	return out, nil
}

// Bornes du calcul d'émission (OFFRES-4, campagne d'essais du 6 décembre : 100 signatures RSA
// étaient calculées avant de vérifier la limite du jour, un porteur de pass occupait tout le
// processeur sans rien dépenser).
//   - places : émissions signées en même temps (privacypass.Places) ; au-delà ErrOccupe (503).
//   - LotsParMinute : demandes d'émission au plus par pass et par minute (fenêtre fixe, mémoire
//     seulement, perdue au redémarrage) ; au-delà ErrTrop (429). Un partage Pro de 20 Go demande
//     21 lots répartis sur tout l'envoi, et la limite du jour d'un pass Pro tient en 31 lots.
const LotsParMinute = 40

var (
	// ErrLimiteJour : limite du jour du pass atteinte (EmisParJour) alors que la réserve du mois
	// suffit ; de nouveau à minuit, heure de Paris (décision du propriétaire du 6 décembre,
	// campagne d'essais, n° 3 : code d'erreur distinct « limite_jour »).
	ErrLimiteJour = errors.New("limite du jour atteinte pour ce pass")
	// ErrTrop : plus de LotsParMinute demandes d'émission en une minute pour ce pass.
	ErrTrop = errors.New("trop de demandes d'émission pour ce pass")
)

// compteLots : demandes d'émission du pass q dans la minute en cours ; false au-delà de
// LotsParMinute. La table est vidée à chaque nouvelle minute : elle ne garde que les empreintes
// (Q, déjà dans paiements.db) des pass qui ont demandé des jetons pendant la minute.
func (j *Jetons) compteLots(q [32]byte) bool {
	m := j.now().Unix() / 60
	j.lotsMu.Lock()
	defer j.lotsMu.Unlock()
	if j.lotsMinute != m || j.lots == nil {
		j.lotsMinute, j.lots = m, map[[32]byte]int{}
	}
	if j.lots[q] >= LotsParMinute {
		return false
	}
	j.lots[q]++
	return true
}

// Emettre : signe en aveugle jusqu'à MaxRequetes demandes (TokenRequest) avec la clé du jour de la
// formule du pass ; la réserve du pass et ses émissions du jour sont décomptées dans
// la même opération. Une demande d'une autre clé (octet de token_key_id faux), d'un autre type ou
// de mauvaise taille : refus de tout le lot (rien n'est décompté).
// OFFRES-4 (campagne d'essais du 6 décembre) : la limite par minute, puis le pass (valable,
// réserve du mois et limite du jour, lecture seule) sont vérifiés AVANT toute signature ; le
// décompte, en transaction après la signature, revérifie (une course entre deux demandes du même
// pass est refusée sans rien décompter). Signatures dans une des places.
func (j *Jetons) Emettre(s *Service, p Pass, requetes [][]byte) ([][]byte, Offre, error) {
	if len(requetes) == 0 || len(requetes) > MaxRequetes {
		return nil, 0, ErrJeton
	}
	if !j.compteLots(p.Empreinte()) {
		return nil, 0, ErrTrop
	}
	auj := jourDe(j.now())
	offre, err := s.peutPrendre(p, len(requetes))
	if err != nil {
		return nil, 0, err
	}
	c, _, err := j.cle(auj, offre, true)
	if err != nil {
		return nil, 0, err
	}
	for _, r := range requetes {
		// Message aveuglé plus grand que le module : refusé avant de rien décompter.
		if !c.RequeteValide(r) {
			return nil, 0, ErrJeton
		}
	}
	if err := j.places.Prendre(); err != nil {
		return nil, 0, err
	}
	// Signé avant de décompter : une erreur de signature ne coûte rien à la réserve du pass.
	out, err := c.Signer(requetes)
	j.places.Rendre()
	if err != nil {
		return nil, 0, err
	}
	if err := s.prendreDuJour(p, len(requetes)); err != nil {
		// Tout ou rien : rien n'a été décompté, et rien n'est rendu.
		return nil, 0, err
	}
	j.cpt.emis[offre].Add(int64(len(out)))
	return out, offre, nil
}

// Depenser : vérifie un jeton (clé du jour ou de la veille, défi, signature) puis le marque
// dépensé (empreinte SHA-256 seule, avec le jour) ; rend la formule. Rien d'autre n'est gardé :
// ni le jeton, ni le partage qu'il crée, ni l'heure.
func (j *Jetons) Depenser(jeton []byte) (Offre, error) {
	auj := jourDe(j.now())
	var trouvee *cleJour
	err := privacypass.VerifierJeton(j.emetteur, jeton, func(kid []byte) (*rsa.PublicKey, error) {
		for _, jour := range []int64{auj, auj - jourS} {
			for _, o := range []Offre{Plus, Pro} {
				c, ok, err := j.cle(jour, o, false)
				if err != nil {
					return nil, err
				}
				if ok && bytes.Equal(c.Kid[:], kid) {
					trouvee = &c
				}
			}
		}
		if trouvee == nil {
			return nil, nil
		}
		return &trouvee.SK.PublicKey, nil
	})
	if err != nil {
		return 0, err
	}
	if err := privacypass.Marquer(j.db, `INSERT OR IGNORE INTO depenses(h, jour) VALUES(?,?)`, jeton, auj); err != nil {
		return 0, err
	}
	j.cpt.depenses[trouvee.offre].Add(1)
	return trouvee.offre, nil
}

// Rendre : un jeton dépensé pour une création refusée ensuite (quota, place) redevient
// utilisable (son empreinte est retirée) ; sans effet sinon.
func (j *Jetons) Rendre(jeton []byte) {
	h := sha256.Sum256(jeton)
	if res, err := j.db.Exec(`DELETE FROM depenses WHERE h=?`, h[:]); err == nil {
		if n, _ := res.RowsAffected(); n == 1 {
			j.cpt.rendus.Add(1)
		}
	}
}

// Purger : clés d'avant la veille, dépenses d'avant-hier (un jeton de ces clés n'est plus accepté).
func (j *Jetons) Purger() error {
	auj := jourDe(j.now())
	if _, err := j.db.Exec(`DELETE FROM cles_jetons WHERE jour < ?`, auj-jourS); err != nil {
		return err
	}
	if _, err := j.db.Exec(`DELETE FROM cles_appel WHERE jour < ?`, auj-jourS); err != nil {
		return err
	}
	_, err := j.db.Exec(`DELETE FROM depenses WHERE jour < ?`, auj-jourS)
	return err
}

// prise : ligne du pass, avec la remise à neuf due calculée (sans l'écrire) et le compteur du
// jour remis à zéro si le jour a changé (lirePrise).
type prise struct {
	offre              Offre
	recharge, emisJour int64
	jetons, emisN      int
}

const colonnesPrise = `offre, debut_jour, fin_jour, jetons, recharge_jour, revoque, emis_jour, emis_n`

// lirePrise : ok faux pour un pass inconnu, révoqué ou échu.
func lirePrise(row interface{ Scan(...any) error }, auj int64) (prise, bool, error) {
	var x prise
	var debut, fin int64
	var rev int
	err := row.Scan(&x.offre, &debut, &fin, &x.jetons, &x.recharge, &rev, &x.emisJour, &x.emisN)
	if errors.Is(err, sql.ErrNoRows) {
		return x, false, nil
	}
	if err != nil {
		return x, false, err
	}
	if rev == 1 || auj >= fin || !x.offre.Valide() {
		return x, false, nil
	}
	for x.recharge <= auj {
		x.jetons, x.recharge = reserve(x.offre), ajouterMois(x.recharge, 1, quantieme(debut))
	}
	if x.emisJour != auj {
		x.emisJour, x.emisN = auj, 0
	}
	return x, true, nil
}

// refusPrise : ErrPasDeJetons (pass inconnu, révoqué, échu, ou réserve du mois insuffisante)
// avant ErrLimiteJour (la réserve du mois suffit, la limite du jour non) ; nil si n jetons
// peuvent être pris.
func refusPrise(x prise, ok bool, n int) error {
	switch {
	case !ok || x.jetons < n:
		return ErrPasDeJetons
	case x.emisN+n > EmisParJour(x.offre):
		return ErrLimiteJour
	}
	return nil
}

// peutPrendre : formule du pass si n jetons peuvent être émis maintenant (lecture seule, avant
// toute signature, OFFRES-4) ; ErrPasDeJetons ou ErrLimiteJour sinon.
func (s *Service) peutPrendre(p Pass, n int) (Offre, error) {
	q := p.Empreinte()
	x, ok, err := lirePrise(s.db.QueryRow(`SELECT `+colonnesPrise+` FROM passes WHERE q=?`, q[:]), jourDe(s.now()))
	if err != nil {
		return 0, err
	}
	if err := refusPrise(x, ok, n); err != nil {
		return 0, err
	}
	return x.offre, nil
}

// prendreDuJour : n jetons de la réserve du pass, tout ou rien, bornés aussi par ses émissions du jour
// (EmisParJour) ; ErrPasDeJetons ou ErrLimiteJour si les n jetons ne peuvent pas être pris (rien
// n'est décompté).
func (s *Service) prendreDuJour(p Pass, n int) error {
	q := p.Empreinte()
	auj := jourDe(s.now())
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	x, ok, err := lirePrise(tx.QueryRow(`SELECT `+colonnesPrise+` FROM passes WHERE q=?`, q[:]), auj)
	if err != nil {
		return err
	}
	if err := refusPrise(x, ok, n); err != nil {
		return err
	}
	if _, err := tx.Exec(`UPDATE passes SET jetons=?, recharge_jour=?, emis_jour=?, emis_n=? WHERE q=?`,
		x.jetons-n, x.recharge, x.emisJour, x.emisN+n, q[:]); err != nil {
		return err
	}
	return tx.Commit()
}
