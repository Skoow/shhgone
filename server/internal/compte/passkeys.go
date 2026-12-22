package compte

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"errors"
	"net/netip"
	"time"
)

// Passkeys du compte, réauthentification, nouvelle clé de récupération (conception du compte par
// passkey §3.5, §6.4). Toujours par une session ; ajout, retrait et nouvelle clé par une session
// récente (connexion, récupération ou reauth de moins de 5 min).

// ErrPasskeysMax : 10 passkeys déjà (conception §6.3).
var ErrPasskeysMax = errors.New("passkeys_max")

// PasskeyVue : une ligne de GET passkeys. Le serveur ne sait pas quelle passkey a ouvert la
// session (rien ne le garde) : l'appareil le sait (cred_id rendu par connexion/fin).
type PasskeyVue struct {
	CredID    []byte
	Ajoutee   string // « 2026-11 »
	Etiquette []byte // 64 octets chiffrés par l'appareil, ou nil
	BE, PRF   bool
}

// passkeysDe : les passkeys du compte h (ordre d'ajout).
func (s *Service) passkeysDe(h [16]byte) ([]Passkey, []PasskeyVue, error) {
	rows, err := s.db.Query(`SELECT cred_id, cle_pub, alg, be, etiquette, ajoutee_mois, sign_count,
		EXISTS (SELECT 1 FROM enveloppes e WHERE e.cred_id = passkeys.cred_id) FROM passkeys WHERE h=?
		ORDER BY ajoutee_mois, cred_id`, h[:])
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	var ps []Passkey
	var vs []PasskeyVue
	for rows.Next() {
		var p Passkey
		var be int
		var m int64
		var prf bool
		if err := rows.Scan(&p.CredID, &p.ClePub, &p.Alg, &be, &p.Etiquette, &m, &p.SignCount, &prf); err != nil {
			return nil, nil, err
		}
		p.BE = be == 1
		ps = append(ps, p)
		vs = append(vs, PasskeyVue{CredID: p.CredID, Ajoutee: time.Unix(m, 0).UTC().Format("2006-01"), Etiquette: p.Etiquette,
			BE: p.BE, PRF: prf})
	}
	return ps, vs, rows.Err()
}

// Passkeys : GET passkeys.
func (s *Service) Passkeys(c Courante) ([]PasskeyVue, error) {
	_, vs, err := s.passkeysDe(c.H)
	if vs == nil {
		vs = []PasskeyVue{}
	}
	return vs, err
}

// But : ce qu'ouvre une réauthentification (décision du propriétaire du 6 décembre, campagne
// d'essais : la confirmation de « Salons » n'ouvre plus les actions sensibles du compte ;
// conception du compte §5.7, §6.4). Gardé dans l'étape en mémoire seulement (sa sorte), jamais
// sur disque.
type But uint8

const (
	// ButCompte : actions sensibles du compte ; juste, la session devient récente 5 min et liée
	// à la passkey qui a signé ; ses enveloppes PRF sont rendues.
	ButCompte But = iota + 1
	// ButSalons : confirmation de la liste « Salons » (et d'un salon rechargé) : l'assertion est
	// vérifiée et comptée, rien d'autre ne change (session ni récente ni liée), aucune enveloppe.
	ButSalons
)

// ButDe : "compte" ou "salons" (corps de reauth/debut et reauth/fin) ; faux sinon.
func ButDe(v string) (But, bool) {
	switch v {
	case "compte":
		return ButCompte, true
	case "salons":
		return ButSalons, true
	}
	return 0, false
}

func (b But) sorte() sorteEtape {
	if b == ButSalons {
		return etapeReauthSalons
	}
	return etapeReauth
}

// ReauthDebut : reauth/debut : options d'une assertion limitée aux passkeys du compte (60 par
// minute par connexion, comme connexion/debut) ; but gardé dans l'étape.
func (s *Service) ReauthDebut(ip netip.Addr, c Courante, but But) ([32]byte, json.RawMessage, error) {
	if s.wa == nil {
		return [32]byte{}, nil, errSansCeremonies
	}
	if but != ButCompte && but != ButSalons {
		return [32]byte{}, nil, ErrEtape
	}
	now := s.now()
	if !s.lim.AllowConnexionDebut(ip) {
		return [32]byte{}, nil, ErrLimit{s.lim.MinuteRetry()}
	}
	ps, _, err := s.passkeysDe(c.H)
	if err != nil {
		return [32]byte{}, nil, err
	}
	if len(ps) == 0 {
		return [32]byte{}, nil, ErrSession
	}
	opts, sd, err := s.wa.debutAssertion(c.H[:], ps)
	if err != nil {
		return [32]byte{}, nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	// Comptée par compte (session connue) : d'autres comptes derrière la même adresse ne
	// remplacent jamais l'étape de l'écran verrouillé.
	jeton, err := s.nouvelleEtapeLocked(&etape{sorte: but.sorte(), h: c.H, defi: sd, bloc: blocCompte(c.H)}, now)
	return jeton, opts, err
}

// ReauthFin : reauth/fin : la passkey doit être du compte de la session et le but celui de
// l'étape (sinon ErrEtape, l'étape reste) ; but « compte » juste : la session est récente 5 min
// et liée à cette passkey (passkeys/enveloppe), ses enveloppes PRF rendues ; but « salons »
// juste : rien ne change, aucune enveloppe. L'étape sert une fois ; échecs comptés comme ceux de
// la connexion.
func (s *Service) ReauthFin(ip netip.Addr, c Courante, but But, jeton [32]byte, credential []byte) ([][]byte, error) {
	if s.wa == nil {
		return nil, errSansCeremonies
	}
	if but != ButCompte && but != ButSalons {
		return nil, ErrEtape
	}
	now := s.now()
	rendre, ok := s.lim.ReserverEchecConnexion(ip)
	if !ok {
		return nil, ErrLimit{heureSuivante(now)}
	}
	echec := false
	defer func() {
		if !echec {
			rendre()
		}
	}()
	s.mu.Lock()
	e := s.et.trouverLocked(jeton, but.sorte(), now)
	if e != nil && e.h == c.H {
		s.et.retirerLocked(jeton)
	} else {
		e = nil
	}
	s.mu.Unlock()
	if e == nil {
		return nil, ErrEtape
	}
	ps, _, err := s.passkeysDe(c.H)
	if err != nil {
		return nil, err
	}
	_, cred, n, err := s.wa.verifierAssertion(e.defi, credential, nil, &c.H, ps)
	if err != nil {
		if errors.Is(err, ErrIdentifiants) {
			echec = true // l'essai réservé reste compté
			s.cpt.echecs.Add(1)
		}
		return nil, err
	}
	if err := s.noterCompteur(cred, n); err != nil {
		return nil, err
	}
	if but == ButSalons {
		return [][]byte{}, nil
	}
	s.rendreRecente(c, cred)
	return s.enveloppesDe(cred)
}

// PasskeysDebut : passkeys/debut (session récente ; refusé après 5 ajouts du jour ; 10 passkeys
// au plus) : options de création, passkeys du compte exclues.
func (s *Service) PasskeysDebut(c Courante) ([32]byte, json.RawMessage, error) {
	if s.wa == nil {
		return [32]byte{}, nil, errSansCeremonies
	}
	if !c.Recente {
		return [32]byte{}, nil, ErrRecent
	}
	now := s.now()
	ps, _, err := s.passkeysDe(c.H)
	if err != nil {
		return [32]byte{}, nil, err
	}
	if len(ps) >= PasskeysMax {
		return [32]byte{}, nil, ErrPasskeysMax
	}
	if !s.lim.AjoutPasskeyPossible(c.H) {
		return [32]byte{}, nil, ErrLimit{jourSuivant(now)}
	}
	opts, sd, err := s.wa.debutCreation(c.H, ps)
	if err != nil {
		return [32]byte{}, nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	jeton, err := s.nouvelleEtapeLocked(&etape{sorte: etapeAjout, h: c.H, defi: sd, bloc: blocCompte(c.H)}, now)
	return jeton, opts, err
}

// PasskeysFin : passkeys/fin (session récente) : la nouvelle passkey est vérifiée pour le compte
// et ajoutée, avec son enveloppe PRF (ou nil) et son libellé chiffré (ou nil). Une passkey déjà
// connue : ErrRequete ; dixième atteinte entre-temps : ErrPasskeysMax ; ajout compté ici,
// juste avant l'insertion (5 par jour, ErrLimit).
func (s *Service) PasskeysFin(c Courante, jeton [32]byte, credential, env, etiquette []byte) error {
	if s.wa == nil {
		return errSansCeremonies
	}
	if !c.Recente {
		return ErrRecent
	}
	if (env != nil && len(env) != EnveloppeLen) || (etiquette != nil && len(etiquette) != 64) {
		return ErrRequete
	}
	now := s.now()
	s.mu.Lock()
	e := s.et.trouverLocked(jeton, etapeAjout, now)
	if e != nil && e.h == c.H {
		s.et.retirerLocked(jeton)
	} else {
		e = nil
	}
	s.mu.Unlock()
	if e == nil {
		return ErrEtape
	}
	pk, err := s.wa.finCreation(c.H, e.defi, credential)
	if err != nil {
		return err
	}
	pk.Env, pk.Etiquette = bytes.Clone(env), bytes.Clone(etiquette)
	return s.tx(func(tx *sql.Tx) error {
		var n int
		if err := tx.QueryRow(`SELECT count(*) FROM passkeys WHERE h=?`, c.H[:]).Scan(&n); err != nil {
			return err
		}
		if n >= PasskeysMax {
			return ErrPasskeysMax
		}
		var x int
		switch err := tx.QueryRow(`SELECT 1 FROM passkeys WHERE cred_id=?`, pk.CredID).Scan(&x); {
		case err == nil:
			return ErrRequete
		case !errors.Is(err, sql.ErrNoRows):
			return err
		}
		if !s.lim.AllowAjoutPasskey(c.H) {
			return ErrLimit{jourSuivant(now)}
		}
		return insererPasskeyTx(tx, c.H, pk, now)
	})
}

// majPasskey : met à jour une colonne de la passkey cred_id du compte de la session ; passkey
// inconnue ou d'un autre compte : ErrEtape (même réponse).
func (s *Service) majPasskey(c Courante, col string, credID, v []byte) error {
	if len(credID) < 1 || len(credID) > CredIDMax {
		return ErrRequete
	}
	r, err := s.db.Exec(`UPDATE passkeys SET `+col+`=? WHERE cred_id=? AND h=?`, v, credID, c.H[:])
	if err != nil {
		return err
	}
	if n, _ := r.RowsAffected(); n == 0 {
		return ErrEtape
	}
	return nil
}

// ErrSansPasskey : la session n'est liée à aucune passkey (ouverte par la clé de récupération,
// ou serveur redémarré depuis) : reauth/debut et reauth/fin d'abord.
var ErrSansPasskey = errors.New("sans_passkey")

// ErrEnveloppesMax : la passkey a déjà ses 4 enveloppes.
var ErrEnveloppesMax = errors.New("enveloppes_max")

// PasskeysEnveloppe : passkeys/enveloppe (session) : une enveloppe PRF de plus pour la passkey
// qui a signé la dernière assertion de CETTE session (jamais un cred_id venu du corps), après
// une ouverture réussie par un autre moyen (sortie PRF différente, « enveloppes multiples »).
// La même enveloppe déjà là : rien à faire ; une cinquième : ErrEnveloppesMax. Aucune route
// n'en retire : elles partent avec la passkey (une session volée ne peut pas effacer le bon
// chemin d'ouverture).
func (s *Service) PasskeysEnveloppe(c Courante, env []byte) error {
	// Session récente exigée : sinon une session volée remplirait les 4 places d'enveloppes
	// inutiles, et aucune route ne les retire (connexion/fin et reauth/fin en donnent une).
	if !c.Recente {
		return ErrRecent
	}
	if len(env) != EnveloppeLen {
		return ErrRequete
	}
	cred := s.credDe(c)
	if cred == nil {
		return ErrSansPasskey
	}
	return s.tx(func(tx *sql.Tx) error {
		var x int
		switch err := tx.QueryRow(`SELECT 1 FROM passkeys WHERE cred_id=? AND h=?`, cred, c.H[:]).Scan(&x); {
		case errors.Is(err, sql.ErrNoRows):
			return ErrSansPasskey // retirée depuis : reauth d'abord
		case err != nil:
			return err
		}
		rows, err := tx.Query(`SELECT n, env FROM enveloppes WHERE cred_id=?`, cred)
		if err != nil {
			return err
		}
		pris := [EnveloppesMax]bool{}
		for rows.Next() {
			var n int
			var e []byte
			if err := rows.Scan(&n, &e); err != nil {
				rows.Close()
				return err
			}
			if bytes.Equal(e, env) {
				rows.Close()
				return nil // idempotent
			}
			if n >= 0 && n < EnveloppesMax {
				pris[n] = true
			}
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		for n, p := range pris {
			if !p {
				_, err := tx.Exec(`INSERT INTO enveloppes(cred_id, n, env) VALUES(?,?,?)`, cred, n, env)
				return err
			}
		}
		return ErrEnveloppesMax
	})
}

// PasskeysNommer : passkeys/nommer (session) : libellé chiffré par l'appareil (64 octets).
func (s *Service) PasskeysNommer(c Courante, credID, etiquette []byte) error {
	if len(etiquette) != 64 {
		return ErrRequete
	}
	return s.majPasskey(c, "etiquette", credID, etiquette)
}

// PasskeysRetirer : passkeys/retirer (session récente) ; la dernière ne se retire pas
// (ErrDerniere : « Ajoutez d'abord une autre passkey »). WAL vidé ensuite (clé publique effacée).
func (s *Service) PasskeysRetirer(c Courante, credID []byte) error {
	if !c.Recente {
		return ErrRecent
	}
	if len(credID) < 1 || len(credID) > CredIDMax {
		return ErrRequete
	}
	err := s.tx(func(tx *sql.Tx) error {
		var n, x int
		if err := tx.QueryRow(`SELECT count(*) FROM passkeys WHERE h=?`, c.H[:]).Scan(&n); err != nil {
			return err
		}
		switch err := tx.QueryRow(`SELECT 1 FROM passkeys WHERE cred_id=? AND h=?`, credID, c.H[:]).Scan(&x); {
		case errors.Is(err, sql.ErrNoRows):
			return ErrEtape
		case err != nil:
			return err
		}
		if n <= 1 {
			return ErrDerniere
		}
		if _, err := tx.Exec(`DELETE FROM passkeys WHERE cred_id=? AND h=?`, credID, c.H[:]); err != nil {
			return err
		}
		if _, err := tx.Exec(`DELETE FROM demandes_appareil WHERE h=? AND cred_id=?`, c.H[:], credID); err != nil {
			return err
		}
		// Passkey retirée (perdue, volée) : les sessions qu'elle a ouvertes sont fermées, sauf
		// la courante (audit du 29 novembre). Le lien session → passkey est gardé en base
		// (sessions.cred, 30 novembre) : il survit au redémarrage. Session d'avant cette colonne,
		// sans lien connu et non ouverte par la clé de récupération : fermée aussi.
		rows, err := tx.Query(`SELECT t_v, cred, par_recup FROM sessions WHERE h=?`, c.H[:])
		if err != nil {
			return err
		}
		var aFermer [][32]byte
		for rows.Next() {
			var b, cred []byte
			var recup int
			if err := rows.Scan(&b, &cred, &recup); err != nil {
				rows.Close()
				return err
			}
			var tv [32]byte
			if len(b) != len(tv) {
				continue
			}
			copy(tv[:], b)
			if tv == c.tv {
				continue
			}
			if m := s.act.credDe(tv); m != nil {
				cred = m
			}
			if cred != nil && !bytes.Equal(cred, credID) || cred == nil && recup == 1 {
				continue
			}
			aFermer = append(aFermer, tv)
		}
		if err := rows.Err(); err != nil {
			return err
		}
		for _, tv := range aFermer {
			if _, err := tx.Exec(`DELETE FROM sessions WHERE t_v=? AND h=?`, tv[:], c.H[:]); err != nil {
				return err
			}
		}
		return nil
	})
	if err == nil {
		s.vider()
	}
	return err
}

// EnveloppeRecup : recup/enveloppe (session ouverte) : Env_r du compte, pour que l'appareil
// vérifie lui-même une clé retapée (rappel des 6 mois). Rien de la clé n'est reçu ; Env_r ne
// s'ouvre qu'avec R (128 bits), comme à la route recup qui la rend déjà.
func (s *Service) EnveloppeRecup(c Courante) ([]byte, error) {
	var env []byte
	err := s.db.QueryRow(`SELECT env_r FROM comptes WHERE h=?`, c.H[:]).Scan(&env)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrSession
	}
	return env, err
}

// RecupRenouveler : recup/renouveler (session récente) : nouvelle clé de récupération (v_r, Env_r
// de la nouvelle R) ; l'ancienne ne sert plus. v_r déjà pris : ErrRequete.
func (s *Service) RecupRenouveler(c Courante, vr [32]byte, envR [60]byte) error {
	if !c.Recente {
		return ErrRecent
	}
	err := s.tx(func(tx *sql.Tx) error {
		var x int
		switch err := tx.QueryRow(`SELECT 1 FROM comptes WHERE v_r=?`, vr[:]).Scan(&x); {
		case err == nil:
			return ErrRequete
		case !errors.Is(err, sql.ErrNoRows):
			return err
		}
		r, err := tx.Exec(`UPDATE comptes SET v_r=?, env_r=? WHERE h=?`, vr[:], envR[:], c.H[:])
		if err != nil {
			return err
		}
		if n, _ := r.RowsAffected(); n == 0 {
			return ErrSession
		}
		// Ancienne clé peut-être volée (audit du 29 novembre) : les sessions qu'elle a ouvertes
		// sont fermées, sauf la courante, et la demande d'un nouvel appareil faite avec elle tombe.
		if _, err = tx.Exec(`DELETE FROM demandes_appareil WHERE h=? AND sorte=1`, c.H[:]); err != nil {
			return err
		}
		_, err = tx.Exec(`DELETE FROM sessions WHERE h=? AND par_recup=1 AND t_v<>?`, c.H[:], c.tv[:])
		return err
	})
	if err != nil {
		return err
	}
	s.vider()
	return nil
}

// noterCompteur : dernier compteur de signatures de la passkey cred_id, gardé s'il progresse (deux
// connexions simultanées ne le font jamais reculer).
func (s *Service) noterCompteur(credID []byte, n uint32) error {
	if n == 0 {
		return nil
	}
	_, err := s.db.Exec(`UPDATE passkeys SET sign_count=? WHERE cred_id=? AND sign_count<?`, int64(n), credID, int64(n))
	return err
}
