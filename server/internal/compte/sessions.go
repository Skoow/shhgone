package compte

import (
	"bytes"
	"cmp"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"errors"
	"slices"
	"sync"
	"time"
)

// Sessions (conception §8.5) : jeton de 32 octets (crypto/rand) rendu une fois, envoyé dans
// X-Shh-Session ; la base n'en garde que SHA-256 (t_v), un sid aléatoire montré dans la liste,
// le mois d'ajout et le jour d'échéance. Aucune heure, aucune adresse IP, aucun nom d'appareil
// en clair (etiquette : chiffrée par le client).
//
//   - simple : 2 h sans usage (suivi en mémoire), et au plus jusqu'à la fin du jour UTC suivant
//     (expire_jour fixé à la création) ;
//   - « rester connecté » : 30 jours sans usage (expire_jour reculé au plus une fois par jour),
//     90 jours au plus. Écart assumé : la base ne garde que le mois d'ajout (cree_mois, §8.2) ;
//     le plafond est compté depuis ce mois (cree_mois + 90 jours), donc entre 59 et 90 jours
//     après la création, jamais plus. Un plafond exact demanderait le jour d'ajout (signalé).
//   - récente : moins de 5 min après la connexion ou un reauth juste (mémoire).
//
// Un redémarrage remet l'inactivité à zéro (depuis le démarrage) sans prolonger aucun plafond.
const (
	inactiviteSimple = 2 * time.Hour
	dureeRecente     = 5 * time.Minute
	// Accord d'un nouvel appareil (D42-119) : un geste de passkey de moins de 2 min, pour lui seul.
	dureeGeste     = 2 * time.Minute
	joursSansUsage = 30
	joursPlafond   = 90
	// Un seul appareil par compte (décision du propriétaire du 13 décembre) : une nouvelle
	// session ferme la précédente.
	sessionsMax = 1
)

// activite : dernier usage et fin de la « session récente », en mémoire ; cred : la passkey qui
// a signé la dernière assertion de cette session (inscription, connexion, reauth), seule à qui
// une enveloppe PRF peut être ajoutée (passkeys/enveloppe) ; nil : session ouverte par la clé de
// récupération, ou perdue au redémarrage (reauth la rétablit) ; geste : fin de validité du
// dernier geste de passkey (reauth), consommé par l'accord d'un nouvel appareil.
type activite struct {
	vu, recente, geste time.Time
	cred               []byte
}

// activites : t_v → activité (allowedMaps de stats_test.go), son propre verrou (appelé sous
// s.mu par InscriptionFin).
type activites struct {
	mu     sync.Mutex
	m      map[[32]byte]activite
	debut  time.Time // démarrage : dernier usage supposé d'une session absente de la table
	balaye time.Time
}

// lire : activité de tv (absente : aucun usage depuis le démarrage) ; balayage au plus une
// fois par minute des entrées qui ne servent plus (inactives depuis 2 h, plus récentes).
func (a *activites) lire(tv [32]byte, now time.Time) activite {
	a.mu.Lock()
	defer a.mu.Unlock()
	if now.Sub(a.balaye) >= time.Minute {
		a.balaye = now
		for k, v := range a.m {
			if now.Sub(v.vu) >= inactiviteSimple && !now.Before(v.recente) {
				delete(a.m, k)
			}
		}
	}
	if v, ok := a.m[tv]; ok {
		return v
	}
	return activite{vu: a.debut}
}

func (a *activites) ecrire(tv [32]byte, v activite) {
	a.mu.Lock()
	a.m[tv] = v
	a.mu.Unlock()
}

// credDe : passkey qui a ouvert la session tv, si on le sait encore (lien en mémoire seulement :
// perdu au redémarrage et pour une session inactive depuis 2 h, balayage) ; nil sinon.
func (a *activites) credDe(tv [32]byte) []byte {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.m[tv].cred
}

func (a *activites) oublier(tv [32]byte) {
	a.mu.Lock()
	delete(a.m, tv)
	a.mu.Unlock()
}

// Courante : la session de la requête.
type Courante struct {
	H       [16]byte
	Sid     [16]byte
	Recente bool
	Geste   bool // geste de passkey (reauth) de moins de 2 min, pas encore consommé
	tv      [32]byte
}

// SessionVue : une ligne de la liste des appareils (§8.5).
type SessionVue struct {
	Sid         [16]byte
	Ajoutee     string // « 2026-11 »
	Etiquette   []byte // 64 octets chiffrés par le client, ou nil
	Courante    bool
	Persistante bool
	ParRecup    bool // ouverte par la clé de récupération
}

func plafond(creeMois int64) int64 { return creeMois + joursPlafond*jourS }

func echeance(persistante bool, creeMois int64, now time.Time) int64 {
	if !persistante {
		return jourDe(now) + 2*jourS
	}
	return min(jourDe(now)+joursSansUsage*jourS, plafond(creeMois))
}

// creerSessionTx : nouvelle session de h (récente) ; les précédentes sont fermées (un seul
// appareil par compte, 13 décembre).
// parRecup : session ouverte par la clé de récupération (montrée aux autres appareils).
func (s *Service) creerSessionTx(tx *sql.Tx, h [16]byte, o OptionsSession, parRecup bool, now time.Time) ([32]byte, error) {
	var jeton [32]byte
	if err := s.fermerPlusAnciennesTx(tx, h, now); err != nil {
		return jeton, err
	}
	return s.insererSessionTx(tx, h, o, parRecup, now)
}

// insererSessionTx : ajoute la session sans fermer les autres (appelée seulement par
// creerSessionTx ; les tests s'en servent pour les sessions ouvertes avant le 13 décembre).
func (s *Service) insererSessionTx(tx *sql.Tx, h [16]byte, o OptionsSession, parRecup bool, now time.Time) ([32]byte, error) {
	var jeton [32]byte
	var sid [16]byte
	rand.Read(jeton[:])
	rand.Read(sid[:])
	tv := sha256.Sum256(jeton[:])
	m := moisDe(now)
	var etiq any
	if o.Etiquette != nil {
		etiq = o.Etiquette
	}
	if _, err := tx.Exec(`INSERT INTO sessions(t_v, sid, h, etiquette, cree_mois, expire_jour, persistante, par_recup)
		VALUES(?,?,?,?,?,?,?,?)`, tv[:], sid[:], h[:], etiq, m, echeance(o.Persistante, m, now),
		boolInt(o.Persistante), boolInt(parRecup)); err != nil {
		return jeton, err
	}
	s.act.ecrire(tv, activite{vu: now, recente: now.Add(dureeRecente)})
	return jeton, nil
}

// fermerPlusAnciennesTx : avant d'en ouvrir une, garde sessionsMax-1 sessions au plus (aucune
// depuis le 13 décembre) : ferme les plus anciennes (mois d'ajout, puis dernier usage connu en mémoire : la base n'a pas d'heure).
func (s *Service) fermerPlusAnciennesTx(tx *sql.Tx, h [16]byte, now time.Time) error {
	rows, err := tx.Query(`SELECT t_v, cree_mois FROM sessions WHERE h=?`, h[:])
	if err != nil {
		return err
	}
	type ligne struct {
		tv   [32]byte
		mois int64
		vu   time.Time
	}
	var ls []ligne
	for rows.Next() {
		var l ligne
		var tv []byte
		if err := rows.Scan(&tv, &l.mois); err != nil || len(tv) != 32 {
			rows.Close()
			return errors.Join(err, errors.New("compte : t_v"))
		}
		l.tv = [32]byte(tv)
		l.vu = s.act.lire(l.tv, now).vu
		ls = append(ls, l)
	}
	rows.Close()
	if err := rows.Err(); err != nil || len(ls) < sessionsMax {
		return err
	}
	slices.SortFunc(ls, func(a, b ligne) int {
		if c := cmp.Compare(a.mois, b.mois); c != 0 {
			return c
		}
		return a.vu.Compare(b.vu)
	})
	for _, l := range ls[:len(ls)-(sessionsMax-1)] {
		if _, err := tx.Exec(`DELETE FROM sessions WHERE t_v=?`, l.tv[:]); err != nil {
			return err
		}
		s.act.oublier(l.tv)
	}
	return nil
}

// Session : la session du jeton, ou ErrSession (inconnue, échue : la ligne est alors effacée).
// Chaque usage compte : inactivité remise à zéro, échéance d'une session persistante reculée
// (au plus une fois par jour), vu_mois du compte (au plus une fois par mois).
func (s *Service) Session(jeton [32]byte) (Courante, error) {
	now := s.now()
	tv := sha256.Sum256(jeton[:])
	var c Courante
	var creeMois, expire, vuMois int64
	var pers int
	err := s.db.QueryRow(`SELECT s.h, s.sid, s.cree_mois, s.expire_jour, s.persistante, c.vu_mois
		FROM sessions s JOIN comptes c ON c.h = s.h WHERE s.t_v=?`, tv[:]).Scan(
		(*octets16)(&c.H), (*octets16)(&c.Sid), &creeMois, &expire, &pers, &vuMois)
	if errors.Is(err, sql.ErrNoRows) {
		return Courante{}, ErrSession
	}
	if err != nil {
		return Courante{}, err
	}
	a := s.act.lire(tv, now)
	if now.Unix() >= expire || (pers == 0 && now.Sub(a.vu) >= inactiviteSimple) {
		s.act.oublier(tv)
		if _, err := s.db.Exec(`DELETE FROM sessions WHERE t_v=?`, tv[:]); err != nil {
			return Courante{}, err
		}
		return Courante{}, ErrSession
	}
	a.vu = now
	s.act.ecrire(tv, a)
	if n := echeance(true, creeMois, now); pers == 1 && n > expire {
		if _, err := s.db.Exec(`UPDATE sessions SET expire_jour=? WHERE t_v=?`, n, tv[:]); err != nil {
			return Courante{}, err
		}
	}
	if m := moisDe(now); vuMois != m {
		if _, err := s.db.Exec(`UPDATE comptes SET vu_mois=? WHERE h=?`, m, c.H[:]); err != nil {
			return Courante{}, err
		}
	}
	c.Recente, c.Geste, c.tv = now.Before(a.recente), now.Before(a.geste), tv
	return c, nil
}

// rendreRecente : la session courante est « récente » pendant 5 min (reauth juste) ; cred
// (non nil) : la passkey qui vient de signer lui est liée.
func (s *Service) rendreRecente(c Courante, cred []byte) {
	now := s.now()
	a := s.act.lire(c.tv, now)
	a.recente, a.geste = now.Add(dureeRecente), now.Add(dureeGeste)
	if cred != nil {
		a.cred = bytes.Clone(cred)
		s.garderCred(c.tv, cred)
	}
	s.act.ecrire(c.tv, a)
}

// oublierGeste : le geste de passkey a servi (accord d'un nouvel appareil) ; un autre accord en
// demande un nouveau.
func (s *Service) oublierGeste(c Courante) {
	a := s.act.lire(c.tv, s.now())
	a.geste = time.Time{}
	s.act.ecrire(c.tv, a)
}

// garderCred : passkey liée à la session, écrite aussi en base (sessions.cred) : le lien survit
// à un redémarrage, pour qu'au retrait d'une passkey seules ses sessions soient fermées. Au
// mieux : un échec d'écriture laisse l'ancienne valeur (NULL : session fermée au retrait).
func (s *Service) garderCred(tv [32]byte, cred []byte) {
	_, _ = s.db.Exec(`UPDATE sessions SET cred=? WHERE t_v=?`, cred, tv[:])
}

// lierPasskey : la session du jeton tok (qui vient d'être créée) est liée à la passkey cred,
// en mémoire et en base. Jamais dans une transaction (une seule connexion : voir garderCred).
func (s *Service) lierPasskey(tok [32]byte, cred []byte) {
	s.lierPasskeyMemoire(tok, cred)
	s.garderCred(sha256.Sum256(tok[:]), cred)
}

func (s *Service) lierPasskeyMemoire(tok [32]byte, cred []byte) {
	tv := sha256.Sum256(tok[:])
	a := s.act.lire(tv, s.now())
	a.cred = bytes.Clone(cred)
	s.act.ecrire(tv, a)
}

// credDe : la passkey liée à la session c (nil : aucune).
func (s *Service) credDe(c Courante) []byte {
	if cred := s.act.lire(c.tv, s.now()).cred; cred != nil {
		return cred
	}
	var cred []byte
	if s.db.QueryRow(`SELECT cred FROM sessions WHERE t_v=?`, c.tv[:]).Scan(&cred) != nil {
		return nil
	}
	return cred
}

// Deconnexion : la session courante est oubliée.
func (s *Service) Deconnexion(c Courante) error {
	s.act.oublier(c.tv)
	_, err := s.db.Exec(`DELETE FROM sessions WHERE t_v=?`, c.tv[:])
	return err
}

// Sessions : la liste des appareils du compte (§8.5).
func (s *Service) Sessions(c Courante) ([]SessionVue, error) {
	rows, err := s.db.Query(`SELECT sid, cree_mois, etiquette, persistante, par_recup, t_v FROM sessions WHERE h=?
		ORDER BY cree_mois, sid`, c.H[:])
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []SessionVue
	for rows.Next() {
		var v SessionVue
		var m int64
		var pers, recup int
		var tv []byte
		if err := rows.Scan((*octets16)(&v.Sid), &m, &v.Etiquette, &pers, &recup, &tv); err != nil {
			return nil, err
		}
		v.Ajoutee = time.Unix(m, 0).UTC().Format("2006-01")
		v.Persistante, v.ParRecup = pers == 1, recup == 1
		v.Courante = subtle.ConstantTimeCompare(tv, c.tv[:]) == 1
		out = append(out, v)
	}
	return out, rows.Err()
}

// FermerSession : ferme la session sid du même compte ; inconnue : ErrEtape (not_found). Sans
// session récente depuis le 5 décembre (demande du propriétaire du 4 décembre : « Déconnecter »
// un appareil retire un accès, sans passkey). Un jeton volé peut alors fermer les appareils de
// la personne un à un, mais pas l'inverse indéfiniment : reconnectée par sa passkey (session
// récente), elle ferme d'un coup toutes les autres (FermerAutres, qui l'exige toujours).
func (s *Service) FermerSession(c Courante, sid [16]byte) error {
	r, err := s.db.Exec(`DELETE FROM sessions WHERE h=? AND sid=?`, c.H[:], sid[:])
	if err != nil {
		return err
	}
	if n, _ := r.RowsAffected(); n == 0 {
		return ErrEtape
	}
	return nil
}

// FermerAutres : toutes les sessions du compte sauf la courante ; session récente exigée (audit
// du 29 novembre) : un jeton de session volé ne peut pas déloger d'un coup tous les appareils.
func (s *Service) FermerAutres(c Courante) error {
	if !c.Recente {
		return ErrRecent
	}
	_, err := s.db.Exec(`DELETE FROM sessions WHERE h=? AND t_v<>?`, c.H[:], c.tv[:])
	return err
}

// EtiquetterSession : nom d'appareil de la session courante (64 octets chiffrés par le client
// avec K_etiquette, §8.5). À la connexion, l'appareil n'a pas encore K_compte (il
// l'ouvre avec l'enveloppe rendue par la réponse) ; il pose donc le nom juste après. Seule la
// session de la requête change ; le serveur ne voit que des octets chiffrés.
func (s *Service) EtiquetterSession(c Courante, etiquette []byte) error {
	if len(etiquette) != 64 {
		return ErrRequete
	}
	r, err := s.db.Exec(`UPDATE sessions SET etiquette=? WHERE t_v=? AND h=?`, etiquette, c.tv[:], c.H[:])
	if err != nil {
		return err
	}
	if n, _ := r.RowsAffected(); n == 0 {
		return ErrSession
	}
	return nil
}
