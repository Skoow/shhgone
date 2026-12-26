package compte

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"errors"
	"net/netip"
	"sync"
	"time"

	"github.com/skoow/shhdrop/server/internal/limits"

	"github.com/skoow/shhdrop/server/internal/paris"
)

// Service : compte par passkey (conception du compte par passkey §6 ; sessions, pseudo,
// coffres, bannissement et suppression de la conception du compte, inchangés ; ancienneté retirée
// le 6 décembre, campagne d'essais, ADMIN-3). Le
// serveur ne reçoit jamais la sortie PRF d'une passkey, la clé de récupération R ni K_compte ;
// il garde les clés publiques des passkeys, des enveloppes chiffrées par l'appareil et
// v_r = SHA-256(A_r).
//
// Mémoire seulement : défis WebAuthn et étapes (defis.go), activité des sessions
// (sessions.go), perdus au redémarrage. Disque : comptes.db (base.go), dates au jour ou au mois.
type Service struct {
	db   *sql.DB
	cles Cles
	wa   *Ceremonies // nil : ligne de commande (bannissements), aucune cérémonie
	lim  *limits.Limiter
	now  func() time.Time
	max  int
	// jour : comptes créés au plus par jour de Paris, pour tout le serveur (SHH_COMPTES_JOUR,
	// conception §7.2 : coupe-circuit) ; creesJour et jourCrees sous mu.
	jour                 int
	creesJour, jourCrees int64

	mu  sync.Mutex
	et  etapes
	act activites

	// Crochets du salon : fermer les salons créés par un compte, les compter, les
	// lister, en détruire un. nil (salon désactivé, tests) : aucun salon relié.
	fermerSalons, salonsActifs func(h [16]byte) (int, error)
	salonsVivants              func(h [16]byte) ([]SalonVivant, error)
	detruireSalon              func(h [16]byte, id string) error
	// Crochets du paiement (D42-61) : pass connu de paiements.db, révocation d'un pass par son
	// empreinte. nil (paiement désactivé, tests) : aucun pass rattaché, rien à révoquer.
	passConnu    func(q [32]byte) (bool, error)
	revoquerPass func(q [32]byte) (bool, error)
	// offreDuPass (D42-86) : offre (0 aucune, 1 Plus, 2 Pro) et prochaine remise à neuf d'un
	// pass rattaché ; nil (paiement désactivé, tests) : aucun compte n'a d'offre.
	offreDuPass func(q [32]byte) (int, int64, error)
	// refs : salons du compte désignés par une ref éphémère (salons.go), sous refsMu.
	refsMu sync.Mutex
	refs   map[[16]byte]refSalon

	// cpt : compteurs depuis le démarrage, pour le tableau de bord (agregats.go).
	cpt compteurs
	// supprimes : file des comptes effacés (Config.Supprimes).
	supprimes string
}

// Config : base ouverte par OuvrirBase, sous-clé de K_serveur, limites (le même limiteur que
// l'API), horloge, SHH_COMPTES_MAX, SHH_COMPTES_JOUR.
type Config struct {
	DB   *sql.DB
	Cles Cles
	// Ceremonies : configuration WebAuthn figée (NouvellesCeremonies depuis SHH_ORIGIN) ; nil
	// pour la ligne de commande d'administration, qui n'inscrit ni ne connecte personne.
	Ceremonies *Ceremonies
	Limites    *limits.Limiter
	Now        func() time.Time
	Max        int
	// Jour : comptes créés au plus par jour pour tout le serveur (0 : 500, la valeur par défaut
	// de SHH_COMPTES_JOUR).
	Jour int
	// Crochets du salon (SHH_SALONS=1 ; api.BrancherSalonsDuCompte), nil sinon : fermer les
	// salons créés par un compte, les compter, les lister (SalonVivant : l'identifiant interne
	// ne sort jamais du serveur), en détruire un (salon inconnu, fini ou d'un autre compte :
	// ErrEtape).
	FermerSalons, SalonsActifs func(h [16]byte) (int, error)
	SalonsVivants              func(h [16]byte) ([]SalonVivant, error)
	DetruireSalon              func(h [16]byte, id string) error
	// Crochets du paiement (SHH_PAIEMENT=1), nil sinon : pass connu (empreinte Q dans
	// paiements.db), révocation d'un pass par son empreinte (compte banni ou supprimé, D42-61).
	PassConnu    func(q [32]byte) (bool, error)
	RevoquerPass func(q [32]byte) (bool, error)
	// OffreDuPass (D42-86, SHH_PAIEMENT=1) : offre valable d'un pass par son empreinte et jour
	// UTC de sa prochaine remise à neuf mensuelle (paiement.Service.OffreActive) ; (0, 0) sinon.
	OffreDuPass func(q [32]byte) (int, int64, error)
	// Supprimes : dossier de la file des comptes effacés (SHH_DATA_DIR/supprimes), relevée et
	// envoyée au stockage des sauvegardes par deploy/sauvegarder.sh (README §12.4) ; vide : rien
	// n'est noté (tests).
	Supprimes string
}

// DossierSupprimes : nom du dossier de la file des comptes effacés dans SHH_DATA_DIR (lu par
// deploy/sauvegarder.sh).
const DossierSupprimes = "supprimes"

// ComptesJourDefaut : plafond global de comptes créés par jour (conception §7.2).
const ComptesJourDefaut = 500

// NewService : rien n'est lu ni écrit.
func NewService(c Config) (*Service, error) {
	if c.DB == nil || c.Limites == nil || c.Max < 1 || c.Jour < 0 {
		return nil, errors.New("compte : configuration incomplète")
	}
	if c.Now == nil {
		c.Now = time.Now
	}
	if c.Jour == 0 {
		c.Jour = ComptesJourDefaut
	}
	s := &Service{db: c.DB, cles: c.Cles, wa: c.Ceremonies, lim: c.Limites, now: c.Now, max: c.Max, jour: c.Jour,
		fermerSalons: c.FermerSalons, salonsActifs: c.SalonsActifs, salonsVivants: c.SalonsVivants,
		detruireSalon: c.DetruireSalon, passConnu: c.PassConnu, revoquerPass: c.RevoquerPass, offreDuPass: c.OffreDuPass, refs: map[[16]byte]refSalon{},
		supprimes: c.Supprimes}
	s.et.m = map[[32]byte]*etape{}
	s.et.parGroupe = map[groupe][][32]byte{}
	s.act.m, s.act.debut = map[[32]byte]activite{}, c.Now()
	return s, nil
}

// Erreurs fixes (conception du compte §8.6 ; conception du compte par passkey §6.4) ; l'API les
// traduit en codes HTTP. Aucune ne cite un pseudo ni une valeur reçue. ErrIdentifiants : même
// erreur pour une passkey inconnue, une signature fausse, un userHandle qui ne correspond pas
// et une clé de récupération inconnue.
var (
	ErrRequete      = errors.New("bad_request")
	ErrIdentifiants = errors.New("identifiants")
	ErrRecent       = errors.New("recent")
	ErrEtape        = errors.New("not_found")
	ErrSession      = errors.New("session")
	ErrBusy         = errors.New("busy")
	ErrPseudoPris   = errors.New("pseudo_pris")
	ErrDerniere     = errors.New("derniere")
)

// ErrLimit : limite atteinte, à réessayer après Retry.
type ErrLimit struct{ Retry time.Duration }

func (e ErrLimit) Error() string { return "limit" }

// ErrConflit : if_gen périmé ; Gen est celui du serveur (409 conflict).
type ErrConflit struct{ Gen uint64 }

func (e ErrConflit) Error() string { return "conflict" }

// OptionsSession : « Rester connecté » et nom d'appareil chiffré par le client (64 octets ou
// rien).
type OptionsSession struct {
	Persistante bool
	Etiquette   []byte
}

func (o OptionsSession) valide() bool { return o.Etiquette == nil || len(o.Etiquette) == 64 }

// Dates de comptes.db : jour (minuit UTC) ou mois (premier du mois, minuit UTC).
const jourS = 86400

func jourDe(t time.Time) int64 { u := t.Unix(); return u - ((u%jourS)+jourS)%jourS }

func moisDe(t time.Time) int64 {
	t = t.UTC()
	return time.Date(t.Year(), t.Month(), 1, 0, 0, 0, 0, time.UTC).Unix()
}

func dateJour(j int64) string { return time.Unix(j, 0).UTC().Format("2006-01-02") }

// heureSuivante : délai jusqu'à l'heure UTC suivante (fenêtres des limites à l'heure).
func heureSuivante(t time.Time) time.Duration { return t.Truncate(time.Hour).Add(time.Hour).Sub(t) }

// jourSuivant : délai jusqu'au prochain minuit à Paris (fenêtres des limites au jour, point 14
// du 4 décembre ; les dates gardées dans comptes.db restent des jours UTC, jourDe).
func jourSuivant(t time.Time) time.Duration { return paris.JusquaMinuit(t) }

// tirer : octets aléatoires (crypto/rand ne renvoie pas d'erreur sous Linux).
func tirer(b []byte) { rand.Read(b) }

func boolInt(b bool) int {
	if b {
		return 1
	}
	return 0
}

// octets16 : lecture d'un BLOB de 16 octets exactement.
type octets16 [16]byte

func (o *octets16) Scan(v any) error {
	b, ok := v.([]byte)
	if !ok || len(b) != 16 {
		return errors.New("compte : BLOB(16) attendu")
	}
	copy(o[:], b)
	return nil
}

// Passkey : ce que le serveur garde d'une passkey (conception §6.3) : identifiant, clé publique
// COSE, algorithme, BE, libellé chiffré (64 octets ou nil). Env : première enveloppe PRF donnée
// à la création (60 octets ou nil), rangée dans enveloppes. Jamais d'AAGUID, de transports,
// d'attestation ni de BS.
type Passkey struct {
	CredID    []byte
	ClePub    []byte
	Alg       int64
	BE        bool
	Env       []byte
	Etiquette []byte
	// SignCount : dernier compteur de signatures reçu (0 : passkey synchronisée, qui n'en tient
	// pas, ou aucun encore).
	SignCount uint32
}

// Limites des passkeys (conception §6.3).
const (
	CredIDMax     = 1023
	ClePubMax     = 1024
	PasskeysMax   = 10
	EnveloppeLen  = 60
	EnveloppesMax = 4 // par passkey (« enveloppes multiples »)
)

func algOK(a int64) bool { return a == -7 || a == -8 || a == -257 }

// valide : forme de ce qui entre en base (les CHECK du schéma le redisent).
func (p Passkey) valide() bool {
	return len(p.CredID) >= 1 && len(p.CredID) <= CredIDMax && len(p.ClePub) >= 1 && len(p.ClePub) <= ClePubMax &&
		algOK(p.Alg) && (p.Env == nil || len(p.Env) == EnveloppeLen) && (p.Etiquette == nil || len(p.Etiquette) == 64)
}

// NouveauCompte : ce que l'appareil envoie à inscription/fin, hors passkey (conception §6.4) :
// pseudo canonique et pseudo exact (jamais gardés : seulement leurs empreintes), v_r, Env_r, les
// deux coffres. Rien qui ouvre un coffre : ni sortie PRF, ni R, ni A_r, ni K_compte.
type NouveauCompte struct {
	PCanon     []byte
	PExact     []byte
	VR         [32]byte
	EnvR       [60]byte
	BlobProfil []byte
	BlobPrive  []byte
}

// nulle : la passkey ou les blobs en NULL SQL.
func nulle(b []byte) any {
	if b == nil {
		return nil
	}
	return b
}

// creerCompteTx : compte h, sa première passkey et une session, dans la transaction tx. Pseudo
// pris, réservé ou interdit : ErrPseudoPris ; v_r déjà pris : ErrRequete (128 bits aléatoires :
// une erreur du client, jamais un hasard) ; cred_id déjà connu : ErrRequete ; plafond
// SHH_COMPTES_MAX : ErrBusy.
func (s *Service) creerCompteTx(tx *sql.Tx, h [16]byte, nc NouveauCompte, pk Passkey, o OptionsSession, now time.Time) ([32]byte, error) {
	if !o.valide() || !pk.valide() || !coffreValide(Profil, nc.BlobProfil, 1) || !coffreValide(Prive, nc.BlobPrive, 1) ||
		!PseudoChoisi(nc.PCanon, nc.PExact) {
		return [32]byte{}, ErrRequete
	}
	pe, err := s.empreintePseudo(nc.PCanon)
	if err != nil {
		return [32]byte{}, err
	}
	px, err := s.cles.EmpreinteExacte(nc.PExact)
	if err != nil {
		return [32]byte{}, ErrRequete
	}
	if pris, err := pseudoPrisTx(tx, pe, px, now); err != nil {
		return [32]byte{}, err
	} else if pris || pe == [32]byte{} {
		return [32]byte{}, ErrPseudoPris
	}
	var x int
	for _, q := range []struct {
		sql string
		arg []byte
	}{{`SELECT 1 FROM comptes WHERE v_r=?`, nc.VR[:]}, {`SELECT 1 FROM passkeys WHERE cred_id=?`, pk.CredID},
		{`SELECT 1 FROM comptes WHERE h=?`, h[:]}} {
		switch err := tx.QueryRow(q.sql, q.arg).Scan(&x); {
		case err == nil:
			return [32]byte{}, ErrRequete
		case !errors.Is(err, sql.ErrNoRows):
			return [32]byte{}, err
		}
	}
	var n int
	if err := tx.QueryRow(`SELECT count(*) FROM comptes`).Scan(&n); err != nil {
		return [32]byte{}, err
	}
	if n >= s.max {
		return [32]byte{}, ErrBusy
	}
	j, m := jourDe(now), moisDe(now)
	if _, err := tx.Exec(`INSERT INTO comptes(h, p_empreinte, pseudo_jour, v_r, env_r, blob_profil, gen_profil,
		blob_prive, gen_prive, cree_jour, vu_mois, p_exact) VALUES(?,?,0,?,?,?,1,?,1,?,?,?)`,
		h[:], pe[:], nc.VR[:], nc.EnvR[:], nc.BlobProfil, nc.BlobPrive, j, m, px[:]); err != nil {
		return [32]byte{}, err
	}
	if err := insererPasskeyTx(tx, h, pk, now); err != nil {
		return [32]byte{}, err
	}
	tok, err := s.creerSessionTx(tx, h, o, false, now)
	if err == nil {
		// Dans la transaction (une seule connexion à la base : s.db y attendrait sans fin).
		tv := sha256.Sum256(tok[:])
		if _, err := tx.Exec(`UPDATE sessions SET cred=? WHERE t_v=?`, pk.CredID, tv[:]); err != nil {
			return [32]byte{}, err
		}
		s.lierPasskeyMemoire(tok, pk.CredID)
	}
	return tok, err
}

// insererPasskeyTx : une ligne passkeys pour h (mois d'ajout seulement). Passkey d'un compte
// banni (empreinte dans bannis_passkeys, D42-60) : ErrRequete, la même réponse qu'une passkey
// déjà connue.
func insererPasskeyTx(tx *sql.Tx, h [16]byte, pk Passkey, now time.Time) error {
	if b, err := credBannieTx(tx, pk.CredID); err != nil {
		return err
	} else if b {
		return ErrRequete
	}
	if _, err := tx.Exec(`INSERT INTO passkeys(cred_id, h, cle_pub, alg, be, etiquette, ajoutee_mois, sign_count)
		VALUES(?,?,?,?,?,?,?,?)`, pk.CredID, h[:], pk.ClePub, pk.Alg, boolInt(pk.BE), nulle(pk.Etiquette), moisDe(now),
		int64(pk.SignCount)); err != nil {
		return err
	}
	if pk.Env == nil {
		return nil
	}
	_, err := tx.Exec(`INSERT INTO enveloppes(cred_id, n, env) VALUES(?,0,?)`, pk.CredID, pk.Env)
	return err
}

// tx : f dans une transaction (validée si f ne rend pas d'erreur).
func (s *Service) tx(f func(*sql.Tx) error) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	if err := f(tx); err != nil {
		tx.Rollback()
		return err
	}
	return tx.Commit()
}

// txDe : tx, si la session c est encore ouverte au moment d'écrire (nouvelle passkey, nouvelle clé de
// récupération : un accès durable) ; sinon ErrSession.
func (s *Service) txDe(c Courante, f func(*sql.Tx) error) error {
	return s.tx(func(tx *sql.Tx) error {
		var x int
		if err := tx.QueryRow(`SELECT 1 FROM sessions WHERE t_v=?`, c.tv[:]).Scan(&x); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return ErrSession
			}
			return err
		}
		return f(tx)
	})
}

// pseudoPrisTx : un compte ou une identité ajoutée a déjà cette empreinte de pseudo (forme
// canonique : sosies compris),
// ou l'a libérée il y a moins de PseudoGardeJours jours, ou un bannissement garde ce pseudo exact
// (px, casse comprise ; D42-61 : seulement le pseudo exact du banni, jamais ses sosies) : même
// réponse qu'un pseudo pris, « pas disponible ». Empreinte nulle : jamais.
func pseudoPrisTx(tx *sql.Tx, pe, px [32]byte, now time.Time) (bool, error) {
	var x int
	err := tx.QueryRow(`SELECT 1 FROM comptes WHERE p_empreinte=? UNION ALL SELECT 1 FROM annuaire WHERE p_empreinte=?
UNION ALL SELECT 1 FROM pseudos_liberes WHERE p_empreinte=? AND fin_jour>?
UNION ALL SELECT 1 FROM bannis WHERE p_exact=? LIMIT 1`, pe[:], pe[:], pe[:], jourDe(now), px[:]).Scan(&x)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return err == nil, err
}

// PseudoGardeJours : un pseudo libéré (changement de pseudo, compte effacé) n'est repris par
// personne avant 30 jours (conception de la messagerie §6, anti-usurpation).
const PseudoGardeJours = 30

// finGarde : fin de la garde d'un pseudo libéré maintenant : fin du jour UTC PseudoGardeJours
// jours après (la base ne garde que des jours), 30 jours pleins au moins, 31 au plus.
func finGarde(now time.Time) int64 { return jourDe(now) + (PseudoGardeJours+1)*jourS }

// libererPseudoTx : garde le pseudo du compte h, avant qu'il ne le quitte.
func libererPseudoTx(tx *sql.Tx, now time.Time, h [16]byte) error {
	_, err := tx.Exec(`INSERT OR REPLACE INTO pseudos_liberes(p_empreinte, fin_jour) SELECT p_empreinte, ? FROM comptes WHERE h=?`,
		finGarde(now), h[:])
	return err
}

// pseudoExactBanniTx : un bannissement garde ce pseudo exact.
func pseudoExactBanniTx(tx *sql.Tx, px [32]byte) (bool, error) {
	var x int
	err := tx.QueryRow(`SELECT 1 FROM bannis WHERE p_exact=?`, px[:]).Scan(&x)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return err == nil, err
}

// empreintePseudo : p_empreinte de p_canon ; forme fausse : ErrRequete ; réservé ou interdit :
// l'empreinte nulle (même réponse qu'un pseudo pris, après les mêmes contrôles).
func (s *Service) empreintePseudo(pCanon []byte) ([32]byte, error) {
	pe, err := s.cles.EmpreintePseudo(pCanon)
	switch {
	case errors.Is(err, ErrPseudoCanon):
		return [32]byte{}, ErrRequete
	case err != nil:
		return [32]byte{}, nil
	}
	return pe, nil
}

// pseudoLibre : p_canon libre et pseudo exact pas banni ? Réservé ou interdit : pris (même
// réponse, même requête). Pseudo exact mal formé, ou p_canon qui n'est pas le sien
// (CanonCorrespond, audit R2) : ErrRequete.
func (s *Service) pseudoLibre(pCanon, exact []byte) (bool, error) {
	if !CanonCorrespond(pCanon, exact) {
		return false, ErrRequete
	}
	pe, err := s.empreintePseudo(pCanon)
	if err != nil {
		return false, err
	}
	px, err := s.cles.EmpreinteExacte(exact)
	if err != nil {
		return false, ErrRequete
	}
	var pris bool
	err = s.tx(func(tx *sql.Tx) error {
		var err error
		pris, err = pseudoPrisTx(tx, pe, px, s.now())
		return err
	})
	return err == nil && !pris && pe != [32]byte{}, err
}

// PseudoVerifierEtape : pseudo/verifier pendant une inscription (étape vivante), 300 par heure
// et par étape (§21.5). Libre : le pseudo est réservé à cette étape jusqu'à son échéance
// (conception du compte par passkey §6.4 : évite une passkey créée pour un pseudo pris
// entre-temps) ; réservé par une autre inscription vivante : pris (même réponse).
//
// Aussi plafonné par connexion et par /48 (300 et 1 000 par heure, conception du compte §7.2,
// mêmes compteurs que l'invité d'un salon) : sans cela, chaque nouvelle étape donnait 300
// vérifications de plus et un /48 qui fait tourner ses /64 pouvait dresser la liste des pseudos
// pris (audit du 5 décembre).
func (s *Service) PseudoVerifierEtape(ip netip.Addr, jeton [32]byte, pCanon, exact []byte) (bool, error) {
	// Requête mal formée (p_canon vide ou qui n'est pas celui du pseudo) : refusée sans être
	// comptée.
	if !PseudoChoisi(pCanon, exact) {
		return false, ErrRequete
	}
	now := s.now()
	if !s.lim.AllowPseudoInvite(ip) {
		return false, ErrLimit{heureSuivante(now)}
	}
	s.mu.Lock()
	e := s.et.trouverLocked(jeton, etapeInscription, now)
	s.mu.Unlock()
	if e == nil {
		return false, ErrEtape
	}
	k := cleEtape(jeton)
	if !s.lim.AllowPseudoVerifier(k[:]) {
		return false, ErrLimit{heureSuivante(now)}
	}
	libre, err := s.pseudoLibre(pCanon, exact)
	if err != nil || !libre {
		return false, err
	}
	pe, err := s.empreintePseudo(pCanon)
	if err != nil {
		return false, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.et.trouverLocked(jeton, etapeInscription, now) == nil {
		return false, ErrEtape
	}
	if s.pseudoReserveLocked(pe, k, e.bloc, now) {
		return false, nil
	}
	e.pe = pe
	return true, nil
}

// PseudoVerifier : pseudo/verifier avec une session, 300 par heure et par compte. Le pseudo du
// compte lui-même n'est pas « libre ».
func (s *Service) PseudoVerifier(c Courante, pCanon, exact []byte) (bool, error) {
	if !PseudoChoisi(pCanon, exact) {
		return false, ErrRequete
	}
	now := s.now()
	if !s.lim.AllowPseudoVerifier(c.H[:]) {
		return false, ErrLimit{heureSuivante(now)}
	}
	return s.pseudoLibre(pCanon, exact)
}

// PseudoVerifierInvite : pseudo d'un invité du salon (unique dans sa conversation, et jamais
// le pseudo d'un compte, ni réservé, ni interdit). Sans compte ni salon : la requête ne dit
// pas de quel salon il s'agit et rien n'est gardé ; bornée par connexion
// (limits.AllowPseudoInvite) contre l'énumération des pseudos des comptes.
func (s *Service) PseudoVerifierInvite(ip netip.Addr, pCanon, exact []byte) (bool, error) {
	if !CanonCorrespond(pCanon, exact) {
		return false, ErrRequete
	}
	if !s.lim.AllowPseudoInvite(ip) {
		return false, ErrLimit{heureSuivante(s.now())}
	}
	return s.pseudoLibre(pCanon, exact)
}

// PseudoChangementsAn : changements de pseudo permis sur 12 mois glissants (décision du
// propriétaire du 6 décembre, campagne d'essais, n° 13 ; avant : un tous les 123 jours). Les jours
// des 3 derniers changements sont gardés (pseudo_jour, pseudo_jour2, pseudo_jour3 : jours, jamais
// d'heure ; 0 = aucun) : rien de plus que ce qu'il faut pour la règle.
const PseudoChangementsAn = 3

// PseudoLibreJours : corrections libres après l'inscription, sans compter, jusqu'à la fin du jour
// UTC qui suit celui de l'inscription (cree_jour + 1) : 24 h au moins (entre 24 et 48 h), la base
// ne gardant que des jours (décision n° 13 : « 24 h après l'inscription »).
const PseudoLibreJours = 1

// pseudoAttente : 0 si un changement compté est permis à now, sinon l'attente jusqu'au premier
// jour où le plus ancien des 3 derniers changements sort des 12 mois glissants.
func pseudoAttente(now time.Time, jours [PseudoChangementsAn]int64) time.Duration {
	for _, j := range jours {
		if j == 0 || !now.Before(unAnApres(j)) {
			return 0
		}
	}
	return unAnApres(jours[PseudoChangementsAn-1]).Sub(now)
}

// unAnApres : le même jour, un an plus tard (29 février → 1er mars), minuit UTC.
func unAnApres(jour int64) time.Time { return time.Unix(jour, 0).UTC().AddDate(1, 0, 0) }

// ChangerPseudo : pendant les corrections libres (PseudoLibreJours), autant de changements que
// voulu, sans compter ; ensuite PseudoChangementsAn sur 12 mois glissants ; l'ancien pseudo reste
// pris pour les autres pendant PseudoGardeJours (§21.5). Pris, réservé ou interdit, ou pseudo exact d'un banni : ErrPseudoPris
// (le nouveau doit toujours être libre). Le même pseudo canonique que le sien : seul le pseudo
// exact gardé change (casse, séparateurs), sans compter comme un changement, sauf s'il est celui
// d'un banni.
func (s *Service) ChangerPseudo(c Courante, pCanon, exact []byte) error {
	// p_canon recalculé depuis le pseudo affiché (audit R2) : sinon 400, sans rien changer.
	if !PseudoChoisi(pCanon, exact) {
		return ErrRequete
	}
	pe, err := s.empreintePseudo(pCanon)
	if err != nil {
		return err
	}
	px, err := s.cles.EmpreinteExacte(exact)
	if err != nil {
		return ErrRequete
	}
	now := s.now()
	return s.tx(func(tx *sql.Tx) error {
		var jours [PseudoChangementsAn]int64
		var cree int64
		var actuel []byte
		if err := tx.QueryRow(`SELECT pseudo_jour, pseudo_jour2, pseudo_jour3, cree_jour, p_empreinte FROM comptes WHERE h=?`, c.H[:]).
			Scan(&jours[0], &jours[1], &jours[2], &cree, &actuel); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return ErrSession
			}
			return err
		}
		libre := jourDe(now) <= cree+PseudoLibreJours*jourS
		if !libre {
			if d := pseudoAttente(now, jours); d > 0 {
				return ErrLimit{d}
			}
		}
		if pe != [32]byte{} && subtle.ConstantTimeCompare(actuel, pe[:]) == 1 {
			if banni, err := pseudoExactBanniTx(tx, px); err != nil || banni {
				if err == nil {
					err = ErrPseudoPris
				}
				return err
			}
			return pseudoChangeTx(tx, c.H, `UPDATE comptes SET p_exact=? WHERE h=?`, px[:], c.H[:])
		}
		// « Pris » dit l'existence d'un compte : même limite que pseudo/verifier.
		if !s.lim.AllowPseudoVerifier(c.H[:]) {
			return ErrLimit{heureSuivante(now)}
		}
		if pris, err := pseudoPrisTx(tx, pe, px, now); err != nil {
			return err
		} else if pris || pe == [32]byte{} {
			return ErrPseudoPris
		}
		if err := libererPseudoTx(tx, now, c.H); err != nil {
			return err
		}
		if libre {
			return pseudoChangeTx(tx, c.H, `UPDATE comptes SET p_empreinte=?, p_exact=? WHERE h=?`, pe[:], px[:], c.H[:])
		}
		return pseudoChangeTx(tx, c.H, `UPDATE comptes SET p_empreinte=?, p_exact=?, pseudo_jour=?, pseudo_jour2=?, pseudo_jour3=? WHERE h=?`,
			pe[:], px[:], jourDe(now), jours[0], jours[1], c.H[:])
	})
}

// pseudoChangeTx : le pseudo du compte h change (q, casse ou séparateurs compris) ; son entrée
// d'annuaire n'est plus trouvable par la recherche ni proposée en suggestion (cle_recherche,
// pseudo_affiche et canon NULL) jusqu'à la prochaine
// écriture de l'appareil, qui envoie le nouveau pseudo (messagerie étape 1). Sans entrée : rien.
func pseudoChangeTx(tx *sql.Tx, h [16]byte, q string, args ...any) error {
	if _, err := tx.Exec(q, args...); err != nil {
		return err
	}
	_, err := tx.Exec(`UPDATE annuaire SET cle_recherche=NULL, pseudo_affiche=NULL, canon=NULL WHERE h=?`, h[:])
	return err
}

// fermerSessionsTx : ferme les sessions du compte h ; rend leurs t_v (activité à oublier).
func fermerSessionsTx(tx *sql.Tx, h [16]byte) ([][32]byte, error) {
	rows, err := tx.Query(`SELECT t_v FROM sessions WHERE h=?`, h[:])
	if err != nil {
		return nil, err
	}
	var tvs [][32]byte
	for rows.Next() {
		var tv []byte
		if err := rows.Scan(&tv); err != nil || len(tv) != 32 {
			rows.Close()
			return nil, errors.Join(err, errors.New("compte : t_v"))
		}
		tvs = append(tvs, [32]byte(tv))
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	_, err = tx.Exec(`DELETE FROM sessions WHERE h=?`, h[:])
	return tvs, err
}

// vider : WAL replié et ramené à zéro après un effacement (§8.2 : WAL vidé après chaque
// effacement ; secure_delete a déjà écrasé les pages libérées). Au mieux : une erreur (base
// occupée par la commande d'administration) laisse le travail au prochain point de reprise et
// à la passe quotidienne (Effacer).
func (s *Service) vider() {
	s.db.Exec(`PRAGMA wal_checkpoint(TRUNCATE)`)
}
