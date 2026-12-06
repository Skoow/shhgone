package salon

import (
	"context"
	"database/sql"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/skoow/shhdrop/server/internal/blob"
	"github.com/skoow/shhdrop/server/internal/share"
	"github.com/skoow/shhdrop/server/internal/store"
)

// Fin de vie d'un salon : échéance, destruction (créateur, membre si
// permis, compte supprimé ou banni, administrateur), purge au démarrage. Jamais par des mots de passe
// faux (D42-38, essais.go).
//
// Une fin se fait en deux temps :
//   - oublier, sous le verrou du salon : 0x05 (raison) décidé pour chaque connexion, en direct
//     ou en rattrapage, puis fermeture 1000 (connexion.arreter : l'écrivain écrit ce 0x05 en
//     dernier) ; pièces marquées effacées (flux coupés) ; état oublié (fini, jetons, révoqués,
//     journal, index) ; la tombe reste dans Manager.salons jusqu'à l'échéance + margeTombe et
//     tant que la fin n'est pas complète ;
//   - achever, hors de tout verrou : conversation détruite (clé mise à zéro, fichier
//     supprimé), ligne du salon rendue morte (failed_attempts = maxEssais : plus aucune requête ne la
//     voit, même si la suite échoue), pièces effacées (fichier puis ligne), ligne du salon
//     supprimée une fois ses pièces parties. Un échec laisse la fin « à faire » : Tick la
//     reprend à chaque passage (aucun salon ne reste à moitié détruit sans nouvel essai).

// État de la partie disque d'une fin (salon.etatFin, sous salon.mu).
const (
	finRien    uint8 = iota // aucune fin, ou fin complète
	finAFaire               // à reprendre par Tick
	finEnCours              // achever en cours (un seul à la fois)
)

// crochetOublier : tests seulement (appelé dans oublier, sous le verrou du salon, après le
// passage à « fini ») ; nil en production.
var crochetOublier func()

// crochetAchever : tests seulement (appelé au début d'achever, hors de tout verrou) ; nil en
// production.
var crochetAchever func(*salon)

// Detruire : POST /api/rooms/destroy. Seul le créateur détruit (sGestion) : depuis D42-62
// (2 décembre), un jeton de membre est toujours refusé, même pour un salon créé avec l'ancien
// réglage members_can_destroy (colonne gardée en base, jamais lue ici). S_gestion ou jeton
// inconnu, salon échu ou détruit : ErrNotFound ; jeton révoqué : ErrExcluded ; jeton valable
// ou ni S_gestion ni jeton : ErrForbidden. Le salon est fini en raison 2 ; une erreur de la
// partie disque est reprise par Tick (pas rendue : le salon est déjà détruit pour tous).
func (m *Manager) Detruire(sGestion, jeton []byte) error {
	_, _, err := m.detruireDemande(sGestion, jeton, false)
	return err
}

// DetruireSignaler : « Détruire et signaler » ({reason: "report"}) : destruction comme
// Detruire ; Premier vaut vrai seulement si cet appel a détruit le salon et que c'est le
// premier signalement du salon (salon.signale, partagé avec QuitterSignaler, posé sous le
// verrou du salon) : un salon ne compte qu'un signalement, et un second « détruire »
// simultané, qui trouve une tombe, ne compte pas. Compte : compte créateur, lu avec la ligne
// avant la destruction, rendu avec Premier seulement.
func (m *Manager) DetruireSignaler(sGestion, jeton []byte) (Signalement, error) {
	premier, compte, err := m.detruireDemande(sGestion, jeton, true)
	if !premier {
		compte = nil
	}
	return Signalement{Premier: premier, Compte: compte}, err
}

func (m *Manager) detruireDemande(sGestion, jeton []byte, signaler bool) (bool, *[16]byte, error) {
	now := m.cfg.Now().Unix()
	var c []byte
	switch {
	case sGestion != nil:
		v := share.Verifier(sGestion)
		if v == nil {
			return false, nil, ErrNotFound
		}
		var id string
		if err := m.cfg.DB.QueryRow(`SELECT id, compte FROM salons WHERE manage_v=? AND expires_at>? AND failed_attempts<?`,
			v, now, maxEssais).Scan(&id, &c); err != nil {
			return false, nil, notFound(err)
		}
		premier, _ := m.detruireAvec(id, signaler) // partie disque ratée : reprise par Tick
		return premier, compteDe(c), nil
	case jeton != nil:
		// Membre : jamais (D42-62). Le jeton est quand même vérifié pour garder les mêmes codes
		// qu'avant (inconnu : 404, révoqué : 403 excluded, valable : 403 forbidden).
		if _, err := m.Membre(jeton); err != nil {
			return false, nil, err
		}
	}
	return false, nil, ErrForbidden
}

// DetruireDuCompte : POST /api/account/rooms/destroy (par la ref du compte) : le salon id,
// vivant et créé par le compte h, est fini comme par « Détruire » de son créateur (raison 2) ;
// sinon ErrNotFound. Partie disque ratée : reprise par Tick.
func (m *Manager) DetruireDuCompte(h [16]byte, id string) error {
	var un int
	if err := m.cfg.DB.QueryRow(`SELECT 1 FROM salons WHERE id=? AND compte=? AND expires_at>? AND failed_attempts<?`,
		id, h[:], m.cfg.Now().Unix(), maxEssais).Scan(&un); err != nil {
		return notFound(err)
	}
	_ = m.detruire(id)
	return nil
}

// FermerDuCompte : suppression ou bannissement du compte h : chaque salon vivant
// qu'il a créé est fini comme par « Détruire » de son créateur (raison 2, WebSocket coupés,
// conversation, pièces et ligne effacées ; partie disque ratée : reprise par Tick). Rend le
// nombre de salons fermés. La liste est lue sous createMu (comme le palier et l'insertion
// d'une création, Creer) : une création du compte en cours est finie avant, ou lit le palier
// après (compte.Supprimer appelle cette fonction une seconde fois, le compte effacé).
func (m *Manager) FermerDuCompte(h [16]byte) (int, error) {
	vs, err := func() ([]SalonVue, error) {
		m.createMu.Lock()
		defer m.createMu.Unlock()
		return m.SalonsVivantsDuCompte(h)
	}()
	if err != nil {
		return 0, err
	}
	for _, v := range vs {
		_ = m.detruire(v.ID)
	}
	return len(vs), nil
}

// detruire : fin en raison 2 du salon id, avec ou sans état en mémoire (Detruire,
// DetruireDuCompte, FermerDuCompte). Sans état, une tombe est créée d'abord : etat ne recrée ensuite ni état ni
// fichier. Sûre sans essaiLock. Rend l'erreur de la partie disque (reprise par Tick).
func (m *Manager) detruire(id string) error {
	_, err := m.detruireAvec(id, false)
	return err
}

// detruireAvec : detruire, avec le signalement de finirAvec.
func (m *Manager) detruireAvec(id string, signaler bool) (premier bool, err error) {
	return m.detruireAvecRaison(id, RaisonDetruit, signaler)
}

// detruireAvecRaison : detruireAvec, avec la raison annoncée aux membres connectés
// (RaisonDetruit, ou RaisonModere pour une destruction par l'administration, D42-77).
func (m *Manager) detruireAvecRaison(id string, raison uint8, signaler bool) (premier bool, err error) {
	var s *salon
	m.avecMu(func() {
		if s = m.salons[id]; s == nil {
			// Échéance inconnue sans la ligne : la plus lointaine possible (7 jours, arrondie).
			s = nouveauSalon(id, m.cfg.Now().Add((DureeSalonMaxHeures+1)*time.Hour), 0, nil, m.now)
			m.salons[id] = s
		}
	})
	return m.finirAvec(s, raison, signaler)
}

// finir : fin commune (raison 1 expiration, 2 destruction) : place du bloc rendue, état
// mémoire oublié (oublier), puis partie disque (achever). Sans effet sur une tombe (salon
// déjà fini) : sa partie disque éventuellement restante est reprise par Tick.
func (m *Manager) finir(s *salon, raison uint8) error {
	_, err := m.finirAvec(s, raison, false)
	return err
}

// finirAvec : finir ; signaler (« Détruire et signaler ») : premier vaut vrai si cet appel a
// fini le salon et que personne ne l'avait encore signalé (salon.signale, sous son verrou).
func (m *Manager) finirAvec(s *salon, raison uint8, signaler bool) (premier bool, err error) {
	m.avecMu(func() { m.finirLocked(s.id) })
	fait, premier := m.oublier(s, raison, signaler)
	if !fait {
		return false, nil
	}
	if !s.prendreFin() {
		return premier, nil // déjà prise par une reprise de Tick
	}
	return premier, m.achever(s)
}

// oublier : partie mémoire d'une fin, sous le verrou du salon ; fait faux pour une tombe.
// premier : signaler et salon pas encore signalé (salon.signale posé).
func (m *Manager) oublier(s *salon, raison uint8, signaler bool) (fait, premier bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.fini {
		return false, false
	}
	// « fini » et fin « à faire » posés avant toute étape qui pourrait paniquer : une panique
	// (récupérée par Run) laisse une tombe dont Tick reprend la partie disque (reprendreFin) ;
	// finirAvec prend la fin (finEnCours) par le même test.
	s.fini = true
	s.finiA.Store(true)
	s.etatFin = finAFaire
	if crochetOublier != nil {
		crochetOublier()
	}
	if signaler && !s.signale {
		s.signale, premier = true, true
	}
	s.signalements = [NbCategories]int{} // catégories oubliées avec le salon
	// Connexions d'abord : 0x05 au rang courant, en direct comme en rattrapage (l'écrivain
	// l'écrit après son lot en cours), puis 1000 ; plus rien d'autre ne leur est remis.
	for _, c := range s.conns {
		if c != nil {
			c.arreter(CodeFin, EnrFin(s.seq, raison))
		}
	}
	m.indexer(func(index map[[32]byte]*salon) {
		for h := range s.jetons {
			delete(index, h)
		}
		for h := range s.revoques {
			delete(index, h)
		}
	})
	for h := range s.jetons {
		m.flux.Revoke(cleFluxMembre(h))
	}
	// Pièces : plus jamais servies, flux coupés ; fichier puis ligne effacés par achever.
	for _, p := range s.lesPieces {
		s.supprimerPieceLocked(p)
	}
	clear(s.jetons)
	clear(s.revoques)
	s.sieges = [nbSieges]*siege{}
	s.occ.Store(0)
	s.appelsFin.Store(0)
	clear(s.appelsPayes)
	s.appelLibre = time.Time{}
	s.journal = nil
	s.viderAEcraserLocked() // la conversation entière est détruite par achever
	clear(s.p.cle[:])       // ligne effacée par la passe suivante (persistance.go)
	s.globDec(len(s.index)) // trames en mémoire rendues au compte global avant de vider l'index
	s.index, s.vivantes = nil, 0
	s.vieVue = 0
	s.pieces = nil
	s.echeances = nil
	return true, premier
}

// achever : partie disque d'une fin (voir l'en-tête), hors de tout verrou ; appelée par finir
// (etatFin = finEnCours, prendreFin) ou par Tick (reprendreFin). Rend la première erreur ; la fin reste
// alors à faire.
func (m *Manager) achever(s *salon) (err error) {
	complete := false // posé à la fin seulement : une panique laisse la fin « à faire »
	defer func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		s.etatFin = finAFaire
		if complete {
			s.etatFin = finRien
		}
	}()
	if crochetAchever != nil {
		crochetAchever(s)
	}
	var errs []error
	// Lue sous le verrou : un renouvellement (reglages.go) la remplace, jamais après « fini ».
	errs = append(errs, s.detruireConversations())
	// Ligne morte : le lien compte ↔ salon part avec elle, même si la suite échoue.
	_, e := m.cfg.DB.Exec(`UPDATE salons SET failed_attempts=?, compte=NULL WHERE id=? AND (failed_attempts<? OR compte IS NOT NULL)`,
		maxEssais, s.id, maxEssais)
	errs = append(errs, base(e))
	m.purger(s) // pièces connues en mémoire : fichier, ligne, index, quotas
	if s.resteAPurger() {
		errs = append(errs, ErrES)
	}
	errs = append(errs, m.effacerPiecesEnBase(s.id))
	// Ligne du salon : seulement sans pièce restante (sinon ON DELETE CASCADE effacerait la
	// ligne d'une pièce dont le fichier est encore là).
	_, e = m.cfg.DB.Exec(`DELETE FROM salons WHERE id=? AND NOT EXISTS (SELECT 1 FROM salon_pieces WHERE salon_id=?)`,
		s.id, s.id)
	errs = append(errs, base(e))
	var un int
	switch e := m.cfg.DB.QueryRow(`SELECT 1 FROM salons WHERE id=?`, s.id).Scan(&un); {
	case e == nil:
		errs = append(errs, ErrBase) // ligne encore là : à reprendre
	case !errors.Is(e, sql.ErrNoRows):
		errs = append(errs, base(e))
	}
	err = errors.Join(errs...)
	complete = err == nil
	// Lignes du salon et de ses pièces effacées (ou rendues mortes) : vidage du WAL demandé,
	// regroupé et hors de cet appel (aucune fin de salon ne vidait le WAL ; identifiant,
	// vérificateurs, sel et échéance y restaient jusqu'au passage du janitor).
	m.vidage.Demander()
	return err
}

// detruireConversations : conversation du salon détruite (clé oubliée, fichier supprimé), et
// celle qu'un renouvellement venait de remplacer s'il n'avait pas fini de la détruire. Lues
// sous le verrou (un renouvellement les remplace, jamais après « fini »), détruites hors du
// verrou ; idempotent. Sans la borne des partages et des pièces.
func (s *salon) detruireConversations() error {
	s.mu.Lock()
	conv, ancienne := s.conv, s.ancienne
	s.mu.Unlock()
	var errs []error
	for _, c := range []*Conversation{conv, ancienne} {
		if c != nil {
			errs = append(errs, c.Detruire())
		}
	}
	return errors.Join(errs...)
}

// effacerPiecesEnBase : pièces du salon id encore en base (inconnues en mémoire : création
// interrompue) : fichier puis ligne ; une pièce dont le fichier reste garde sa ligne.
func (m *Manager) effacerPiecesEnBase(id string) error {
	rows, err := m.cfg.DB.Query(`SELECT id FROM salon_pieces WHERE salon_id=?`, id)
	if err != nil {
		return base(err)
	}
	var ids []string
	for rows.Next() {
		var p string
		if rows.Scan(&p) == nil {
			ids = append(ids, p)
		}
	}
	errs := []error{base(errors.Join(rows.Err(), rows.Close()))}
	for _, p := range ids {
		if err := m.cfg.Pieces.Delete(p); err != nil {
			errs = append(errs, es(err))
			continue
		}
		_, err := m.cfg.DB.Exec(`DELETE FROM salon_pieces WHERE id=?`, p)
		errs = append(errs, base(err))
	}
	return errors.Join(errs...)
}

// reprendreFin : Tick reprend une fin restée à faire ; une seule reprise à la fois.
func (m *Manager) reprendreFin(s *salon) {
	if s.prendreFin() {
		_ = m.achever(s)
	}
}

// prendreFin : fin « à faire » prise (finEnCours) ; faux si aucune ou déjà prise. Un seul
// achever à la fois (finirAvec, reprendreFin).
func (s *salon) prendreFin() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.etatFin != finAFaire {
		return false
	}
	s.etatFin = finEnCours
	return true
}

// finIncomplete : la partie disque de la fin n'est pas complète (à faire ou en cours).
func (s *salon) finIncomplete() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.etatFin != finRien
}

// lotLignes : identifiants par requête IN (bien sous la limite de variables de SQLite).
const lotLignes = 500

// lignes : passe de l'entretien sur la base (entretienPieces). Lignes mortes (failed_attempts = maxEssais) supprimées
// s'il y en a (sans pièce restante : celles d'une fin en cours sont effacées par achever
// d'abord) ; lignes échues sans état en mémoire supprimées (echuesSansEtat). Les salons
// vivants de ce processus dont la ligne vivante a disparu (admin destroy, wipe) sont
// finis par la passe disque (disparus).
func (m *Manager) lignes(now time.Time) {
	// Lecture d'abord (cas rare) : aucune écriture en base à chaque seconde.
	var un int
	if m.cfg.DB.QueryRow(`SELECT 1 FROM salons WHERE failed_attempts>=? LIMIT 1`, maxEssais).Scan(&un) == nil {
		if _, err := m.cfg.DB.Exec(`DELETE FROM salons WHERE failed_attempts>=? AND NOT EXISTS
			(SELECT 1 FROM salon_pieces WHERE salon_pieces.salon_id=salons.id)`, maxEssais); err != nil {
			m.nettoyagesRates.Add(1) // lignes restées (« détruit » partout), reprises au tick suivant
		} else {
			m.vidage.Demander()
		}
	}
	m.echuesSansEtat(now.Unix())
}

// finHorsPieces : ce qu'une fin doit au disque sans passer par la borne des partages et des
// pièces (passe disque de l'entretien) : conversation détruite (clé oubliée, fichier supprimé)
// et ligne du salon rendue morte (plus aucune requête ne la voit). Idempotent, sans prendre la
// fin (prendreFin) : achever, en cours ou à venir (entretienPieces), refait ces deux étapes
// sans effet, puis efface les pièces et la ligne. Erreurs ignorées : reprises par achever.
func (m *Manager) finHorsPieces(s *salon) {
	_ = s.detruireConversations()
	res, err := m.cfg.DB.Exec(`UPDATE salons SET failed_attempts=?, compte=NULL WHERE id=? AND (failed_attempts<? OR compte IS NOT NULL)`,
		maxEssais, s.id, maxEssais)
	if err != nil {
		return
	}
	if k, _ := res.RowsAffected(); k > 0 {
		m.vidage.Demander() // ligne récrite : vidage du WAL regroupé
	}
}

// disparus : salons vivants de ce processus dont la ligne vivante a disparu (lignes), place du bloc
// rendue ; rend ceux qui ont un état (non fini : les tombes n'y sont pas), à finir en raison 2 hors
// des verrous. Sous createMu : une création en cours a déjà sa ligne ou n'est pas encore comptée.
// Chaque verrou est rendu par defer : une panique récupérée par Run ne laisse ni createMu ni
// Manager.mu pris.
func (m *Manager) disparus() []*salon {
	m.createMu.Lock()
	defer m.createMu.Unlock()
	var ids []string
	etats := map[string]*salon{}
	func() {
		m.mu.Lock()
		defer m.mu.Unlock()
		ids = make([]string, 0, len(m.salons)+len(m.vivants))
		for id, s := range m.salons {
			if !s.estFini() {
				ids = append(ids, id)
				etats[id] = s
			}
		}
		for id := range m.vivants {
			if etats[id] == nil {
				ids = append(ids, id)
			}
		}
	}()
	presents := map[string]bool{}
	for i := 0; i < len(ids); i += lotLignes {
		lot := ids[i:min(i+lotLignes, len(ids))]
		args := make([]any, 0, len(lot)+1)
		for _, id := range lot {
			args = append(args, id)
		}
		args = append(args, maxEssais)
		rows, err := m.cfg.DB.Query(`SELECT id FROM salons WHERE id IN (?`+strings.Repeat(",?", len(lot)-1)+
			`) AND failed_attempts<?`, args...)
		if err != nil {
			return nil
		}
		for rows.Next() {
			var id string
			if rows.Scan(&id) == nil {
				presents[id] = true
			}
		}
		if errors.Join(rows.Err(), rows.Close()) != nil {
			return nil
		}
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	var partis []*salon
	for _, id := range ids {
		if presents[id] {
			continue
		}
		m.finirLocked(id)
		if s := etats[id]; s != nil {
			partis = append(partis, s)
		}
	}
	return partis
}

// echuesSansEtat : lignes échues à now (expires_at<=now) d'un salon sans état en mémoire
// (personne n'y est entré, ou personne depuis un redémarrage) : pièces en
// base effacées (fichier puis ligne), puis ligne du salon, comme par achever. Un salon qui a un
// état (vivant ou tombe) n'y est pas : Tick le finit (entretenir) et achever efface sa ligne.
// Lecture d'abord, lotLignes au plus par passe : aucune écriture en base sans ligne échue. Sans
// état, aucun Rejoindre ne peut en recréer un (la ligne est échue). Sur une erreur, la ligne
// reste, reprise à un tick suivant ; un échec de la suppression est compté (nettoyagesRates).
func (m *Manager) echuesSansEtat(now int64) {
	// Curseur d'un tick à l'autre : lotLignes lignes échues par passe,
	// après la dernière vue, dans l'ordre des id ; des tombes en mémoire en tête n'affament
	// jamais les lignes qui suivent. Revenu au début quand un lot n'est pas plein.
	m.mu.Lock()
	apres := m.curseurEchues
	m.mu.Unlock()
	rows, err := m.cfg.DB.Query(`SELECT id FROM salons WHERE expires_at<=? AND id>? ORDER BY id LIMIT ?`,
		now, apres, lotLignes)
	if err != nil {
		return
	}
	var ids []string
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	if errors.Join(rows.Err(), rows.Close()) != nil {
		return
	}
	suivant := ""
	if len(ids) == lotLignes {
		suivant = ids[len(ids)-1]
	}
	m.mu.Lock()
	m.curseurEchues = suivant
	m.mu.Unlock()
	for _, id := range ids {
		m.mu.Lock()
		_, enMemoire := m.salons[id]
		m.mu.Unlock()
		if enMemoire || m.effacerPiecesEnBase(id) != nil {
			continue
		}
		if _, err := m.cfg.DB.Exec(`DELETE FROM salons WHERE id=? AND expires_at<=? AND NOT EXISTS
			(SELECT 1 FROM salon_pieces WHERE salon_id=?)`, id, now, id); err != nil {
			m.nettoyagesRates.Add(1) // ligne échue restée (plus servie), reprise au tick suivant
			continue
		}
		m.vidage.Demander()
	}
}

// Run : entretien chaque seconde jusqu'à l'annulation de ctx, en trois boucles indépendantes :
// la passe mémoire (entretienMemoire), la passe disque (entretienDisque) et la passe des
// pièces (entretienPieces), pour que la première n'attende jamais le disque ni la deuxième la
// borne des partages. Rend la main quand les trois sont finies. Une panique
// dans une passe est récupérée sans aucune sortie (ni journal ni stderr : le message pourrait
// citer un identifiant) et la passe suivante repart : une panique de l'entretien n'arrête pas
// tout le serveur, partages compris. Tous les verrous pris par l'entretien sont rendus par
// defer ; une fin interrompue reste « à faire » (achever) et est reprise.
func (m *Manager) Run(ctx context.Context) {
	var fini sync.WaitGroup
	for _, passe := range []func(){m.entretienDisque, m.entretienPieces, m.persisterTout} {
		fini.Go(func() { chaqueSeconde(ctx, func() { m.passeSure(passe) }) })
	}
	chaqueSeconde(ctx, func() { m.passeSure(m.entretienMemoire) })
	fini.Wait()
}

func chaqueSeconde(ctx context.Context, f func()) {
	t := time.NewTicker(time.Second)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
		f()
	}
}

// passeSure : une passe de l'entretien, panique récupérée et comptée (paniquesTick), sans rien
// écrire.
func (m *Manager) passeSure(passe func()) {
	defer func() {
		if recover() != nil {
			m.paniquesTick.Add(1)
		}
	}()
	passe()
}

// PaniquesTick : paniques récupérées dans Tick depuis le démarrage : un
// entier, sans identifiant ni message, en mémoire seulement. Lu par les tests ; shhdrop admin
// tourne hors du serveur et ne le voit pas (deploy/README.md §10).
func (m *Manager) PaniquesTick() int64 { return m.paniquesTick.Load() }

// PurgerAuDemarrage : à appeler une fois, avant toute autre méthode et avant l'écoute.
// D'abord la reprise (reprise.go, avec une clé maîtresse) : salons rangés (en continu, ou par
// l'arrêt propre d'un binaire plus ancien) et encore vivants remis en mémoire (sièges, jetons,
// journal, index, pièces prêtes) ; leur ligne est aussitôt récrite avec une réserve de rangs
// neuve (persistance.go : aucun rang n'est donné avant ; échec : erreur, le serveur ne démarre
// pas), les lignes des autres salons réécrites de zéros puis supprimées. Puis la purge de tout le
// reste, comme avant : les clés des autres conversations, les
// jetons et les planchers de leurs pièces étaient en mémoire, donc tout fichier de conversation
// et toute pièce d'un salon non repris sont effacés (fichiers d'abord, puis leurs lignes
// salon_pieces ; pieces_bytes et vocaux_bytes recalculés : 0, ou la somme des fichiers et des
// vocaux gardés d'un salon repris) ;
// les lignes des salons vivants restent (lien et mot de passe valables) ; salons échus et lignes
// mortes (failed_attempts = maxEssais) supprimés. Dossiers ramenés à 0700 (MkdirAll ne resserre pas un dossier
// existant), puis vidage du WAL.
func (m *Manager) PurgerAuDemarrage() error {
	now := m.cfg.Now().Unix()
	for _, d := range []string{m.cfg.DossierConversations, m.cfg.Pieces.Dir} {
		if err := preparerDossier(d); err != nil {
			return err
		}
	}
	l, err := m.lireReprises(now)
	if err != nil {
		return err
	}
	g := m.reprendre(l)
	if err := m.persister(g.salons...); err != nil {
		return err
	}
	if err := m.effacerReprisesSauf(g.conv); err != nil {
		return err
	}
	if err := viderDossier(m.cfg.DossierConversations, g.conv); err != nil {
		return err
	}
	if err := viderDossier(m.cfg.Pieces.Dir, g.pieces); err != nil {
		return err
	}
	if err := m.cfg.Pieces.Resync(); err != nil {
		return es(err)
	}
	tx, err := m.cfg.DB.Begin()
	if err != nil {
		return base(err)
	}
	defer tx.Rollback()
	var orphelines []string
	rows, err := tx.Query(`SELECT id FROM salon_pieces`)
	if err != nil {
		return base(err)
	}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return base(err)
		}
		if !g.pieces[id] {
			orphelines = append(orphelines, id)
		}
	}
	if err := errors.Join(rows.Err(), rows.Close()); err != nil {
		return base(err)
	}
	for _, id := range orphelines {
		if _, err := tx.Exec(`DELETE FROM salon_pieces WHERE id=?`, id); err != nil {
			return base(err)
		}
	}
	if _, err := tx.Exec(`UPDATE salons SET pieces_bytes=0, vocaux_bytes=0`); err != nil {
		return base(err)
	}
	for id, n := range g.octets {
		if _, err := tx.Exec(`UPDATE salons SET pieces_bytes=? WHERE id=?`, min(n, Budget), id); err != nil {
			return base(err)
		}
	}
	for id, n := range g.vocaux {
		if _, err := tx.Exec(`UPDATE salons SET vocaux_bytes=? WHERE id=?`, n, id); err != nil {
			return base(err)
		}
	}
	if _, err := tx.Exec(`DELETE FROM salons WHERE expires_at<=? OR failed_attempts>=?`, now, maxEssais); err != nil {
		return base(err)
	}
	if err := tx.Commit(); err != nil {
		return base(err)
	}
	return base(store.Checkpoint(m.cfg.DB))
}

// effacerReprisesSauf : lignes de reprise de tous les salons hors de garder effacées (réécrites
// de zéros puis supprimées, une transaction).
func (m *Manager) effacerReprisesSauf(garder map[string]bool) error {
	if m.cfg.CleReprise == nil {
		return effacerReprises(m.cfg.DB)
	}
	rows, err := m.cfg.DB.Query(`SELECT salon_id FROM salons_reprise`)
	if err != nil {
		return base(err)
	}
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return base(err)
		}
		if !garder[id] {
			ids = append(ids, id)
		}
	}
	if err := errors.Join(rows.Err(), rows.Close()); err != nil {
		return base(err)
	}
	if len(ids) == 0 {
		return nil
	}
	tx, err := m.cfg.DB.Begin()
	if err != nil {
		return base(err)
	}
	defer tx.Rollback()
	for _, id := range ids {
		if err := effacerRepriseTx(tx, id); err != nil {
			return err
		}
	}
	return base(tx.Commit())
}

// preparerDossier : dossier d créé s'il manque, ramené à 0700.
func preparerDossier(d string) error {
	if err := os.MkdirAll(d, 0o700); err != nil {
		return es(err)
	}
	return es(os.Chmod(d, 0o700))
}

// viderDossier : dossier d vidé de tout ce qui n'est pas dans garder (noms), dates à l'epoch.
func viderDossier(d string, garder map[string]bool) error {
	es0, err := os.ReadDir(d)
	if err != nil {
		return es(err)
	}
	for _, e := range es0 {
		if garder[e.Name()] && e.Type().IsRegular() {
			continue
		}
		if err := os.RemoveAll(filepath.Join(d, e.Name())); err != nil {
			return es(err)
		}
	}
	return sansDate(d)
}

// passesHorsLigne : passes d'effacement de DetruireHorsLigne (pièces puis ligne) : une pièce
// déposée par un membre pendant une passe est effacée par la suivante.
const passesHorsLigne = 3

// DetruireHorsLigne : destruction par l'administrateur (shhdrop admin destroy - d'un lien #c…,
// ou page d'administration d'un serveur dont le salon est désactivé), sans gestionnaire : le
// salon dont access_v = SHA-256(kAcces), vivant ou non, est détruit. Salon inconnu :
// ErrNotFound.
//
// La ligne est rendue morte D'ABORD (failed_attempts = maxEssais, une seule requête) : dès cet instant
// plus aucune requête ne voit le salon, et un serveur en marche le finit à sa passe suivante
// (lignes disparues : connexions fermées en raison 2, état oublié, place du bloc rendue,
// pièces et ligne effacées). Ensuite seulement : pièces (fichier puis ligne), fichier de
// conversation, ligne du salon, vérifiée partie (la ligne était supprimée en dernier, sans
// regarder si elle l'avait été ; une pièce déposée pendant la destruction la gardait vivante,
// et la commande répondait quand même « détruit »).
//
// complet : la ligne et ses pièces sont parties. Faux sans erreur : la ligne, morte, reste
// avec une pièce déposée pendant les passes ; le serveur en marche finit l'effacement.
// Aucun vidage du WAL ici : l'appelant le fait (ligne de commande : store.Checkpoint) ou le
// demande (serveur : store.Vidage).
func DetruireHorsLigne(db *sql.DB, pieces *blob.Store, dossierConv string, kAcces []byte) (complet bool, err error) {
	v := share.Verifier(kAcces)
	if v == nil {
		return false, ErrNotFound
	}
	var id string
	if err := db.QueryRow(`SELECT id FROM salons WHERE access_v=?`, v).Scan(&id); err != nil {
		return false, notFound(err)
	}
	return detruireHorsLigneID(db, pieces, dossierConv, id)
}

// FermerDuCompteHorsLigne : bannissement en ligne de commande (shhdrop admin bannir -) :
// chaque salon vivant créé par le compte h est détruit comme par DetruireHorsLigne ;
// le serveur en marche ferme leurs connexions à sa passe suivante. Rend le nombre de salons
// rendus inaccessibles (une pièce déposée pendant la commande peut rester à effacer : le
// serveur en marche le fait).
func FermerDuCompteHorsLigne(db *sql.DB, pieces *blob.Store, dossierConv string, h [16]byte, now time.Time) (int, error) {
	rows, err := db.Query(`SELECT id FROM salons WHERE compte=? AND expires_at>? AND failed_attempts<?`, h[:], now.Unix(), maxEssais)
	if err != nil {
		return 0, base(err)
	}
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return 0, base(err)
		}
		ids = append(ids, id)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, base(err)
	}
	for i, id := range ids {
		if _, err := detruireHorsLigneID(db, pieces, dossierConv, id); err != nil {
			return i, err
		}
	}
	return len(ids), nil
}

func detruireHorsLigneID(db *sql.DB, pieces *blob.Store, dossierConv, id string) (complet bool, err error) {
	if !idValide(id) {
		return false, ErrBase
	}
	if _, err := db.Exec(`UPDATE salons SET failed_attempts=?, compte=NULL WHERE id=? AND (failed_attempts<? OR compte IS NOT NULL)`,
		maxEssais, id, maxEssais); err != nil {
		return false, base(err)
	}
	m := &Manager{cfg: Config{DB: db, Pieces: pieces}}
	for range passesHorsLigne {
		if err := m.effacerPiecesEnBase(id); err != nil {
			return false, err
		}
		// Salon rangé par un arrêt propre (serveur arrêté) : ligne de reprise effacée, fichier
		// mis de côté supprimé (la ligne partirait aussi avec celle du salon, ON DELETE CASCADE).
		if err := effacerReprise(db, id); err != nil {
			return false, err
		}
		for _, f := range []string{id, id + suffixeProvisoire, id + suffixeReprise} {
			if err := os.Remove(filepath.Join(dossierConv, f)); err != nil && !errors.Is(err, fs.ErrNotExist) {
				return false, es(err)
			}
		}
		if _, err := db.Exec(`DELETE FROM salons WHERE id=? AND NOT EXISTS (SELECT 1 FROM salon_pieces WHERE salon_id=?)`,
			id, id); err != nil {
			return false, base(err)
		}
		var un int
		switch err := db.QueryRow(`SELECT 1 FROM salons WHERE id=?`, id).Scan(&un); {
		case errors.Is(err, sql.ErrNoRows):
			return true, nil
		case err != nil:
			return false, base(err)
		}
	}
	return false, nil
}

// DetruireAdmin : destruction par l'administrateur dans le serveur en marche (page
// d'administration) : le salon dont access_v = SHA-256(kAcces), vivant ou non, est fini par le
// gestionnaire, comme une destruction par son créateur : sous son verrou, plus rien n'y entre
// (ni membre, ni trame, ni pièce : une pièce en cours de création est défaite par son propre
// appel), connexions fermées en raison 2 tout de suite, puis conversation détruite, ligne
// rendue morte, pièces et ligne effacées, vidage du WAL demandé (regroupé, sans attendre).
// Salon inconnu : ErrNotFound.
//
// complet : la ligne et les pièces sont parties. Faux sans erreur : le salon est détruit pour
// tous (état oublié, ligne morte), mais un effacement reste à finir (fichier de pièce qui ne
// s'efface pas, pièce défaite en même temps) : l'entretien le reprend chaque seconde. Erreur
// (ErrBase) : la ligne n'a pas pu être rendue morte ; rien ne permet de dire « détruit ».
func (m *Manager) DetruireAdmin(kAcces []byte) (complet bool, err error) {
	v := share.Verifier(kAcces)
	if v == nil {
		return false, ErrNotFound
	}
	var id string
	if err := m.cfg.DB.QueryRow(`SELECT id FROM salons WHERE access_v=?`, v).Scan(&id); err != nil {
		return false, notFound(err)
	}
	return m.detruireAdmin(id, v)
}

// DetruireAdminID : DetruireAdmin d'un salon désigné par son identifiant interne (salon
// signalé choisi dans le tableau de bord par sa ref éphémère) ; mêmes réponses.
func (m *Manager) DetruireAdminID(id string) (complet bool, err error) {
	var v []byte
	if err := m.cfg.DB.QueryRow(`SELECT access_v FROM salons WHERE id=?`, id).Scan(&v); err != nil {
		return false, notFound(err)
	}
	return m.detruireAdmin(id, v)
}

// Modere : le salon de K_accès a été détruit par l'administration (pierre tombale non échue,
// D42-77). L'API ne le demande qu'après ErrNotFound : un salon vivant n'est jamais « modéré ».
func (m *Manager) Modere(kAcces []byte) bool {
	return share.EstModere(m.cfg.DB, share.Verifier(kAcces), m.cfg.Now())
}

func (m *Manager) detruireAdmin(id string, v []byte) (complet bool, err error) {
	// Pierre tombale d'abord (D42-77) : dès que le salon n'existe plus pour personne, son lien
	// dit « supprimé par Shhgone ». Une erreur d'écriture n'empêche jamais la destruction : le
	// lien dirait alors seulement « n'existe plus ».
	_ = share.PoserModeration(m.cfg.DB, v, m.cfg.Now())
	// Membres connectés : 0x05 raison 8 (RaisonModere), puis fermeture 1000.
	_, _ = m.detruireAvecRaison(id, RaisonModere, false) // partie disque ratée : état lu ci-dessous, reprise par l'entretien
	// Déjà une tombe (fin commencée avant cet appel) : sa partie disque est reprise ici.
	if s := func() *salon { m.mu.Lock(); defer m.mu.Unlock(); return m.salons[id] }(); s != nil {
		m.reprendreFin(s)
	}
	var essais int
	switch err := m.cfg.DB.QueryRow(`SELECT failed_attempts FROM salons WHERE id=?`, id).Scan(&essais); {
	case errors.Is(err, sql.ErrNoRows):
		return true, nil
	case err != nil || essais < maxEssais:
		return false, ErrBase
	}
	return false, nil
}

// EffacerTout : commande d'administration (shhdrop admin wipe --yes) : fichiers de pièces et
// de conversations effacés (fichiers d'abord ; les dossiers absents ne sont pas créés), puis
// toutes les lignes salon_pieces et salons ; rend le nombre de salons supprimés.
func EffacerTout(db *sql.DB, dossierPieces, dossierConv string) (int64, error) {
	for _, d := range []string{dossierPieces, dossierConv} {
		es0, err := os.ReadDir(d)
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			return 0, es(err)
		}
		for _, e := range es0 {
			if err := os.RemoveAll(filepath.Join(d, e.Name())); err != nil {
				return 0, es(err)
			}
		}
	}
	if err := effacerReprises(db); err != nil {
		return 0, err
	}
	tx, err := db.Begin()
	if err != nil {
		return 0, base(err)
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`DELETE FROM salon_pieces`); err != nil {
		return 0, base(err)
	}
	res, err := tx.Exec(`DELETE FROM salons`)
	if err != nil {
		return 0, base(err)
	}
	n, err := res.RowsAffected()
	if err != nil {
		return 0, base(err)
	}
	if err := tx.Commit(); err != nil {
		return 0, base(err)
	}
	return n, base(store.Checkpoint(db))
}
