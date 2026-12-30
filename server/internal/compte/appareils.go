package compte

import (
	"cmp"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"errors"
	"math/big"
	"time"
)

// Appareil connu (décision du propriétaire du 20 décembre 2026, D42-119 ; conception du compte
// par passkey §3.7). Chaque appareil a une clé ECDSA P-256 que sa plateforme ne laisse pas lire
// et signe le défi de l'inscription, de la connexion ou de la clé de récupération. Un appareil
// connu du compte entre tout de suite ; un nouvel appareil n'a aucune session : sa demande attend
// que l'appareil connu l'accepte ou la refuse, ou DemandeJours jours sans réponse.

const (
	AppareilsMax      = 10 // appareils connus gardés par compte (le plus ancien oublié)
	RefusesMax        = 50 // appareils refusés gardés par compte
	DemandeJours      = 3  // entrée sans réponse : minuit UTC du 3ᵉ jour (48 à 72 h)
	PauseJours        = 2  // après un refus : aucune demande avant minuit UTC du surlendemain
	DemandeOubliJours = 7  // demande échue jamais relevée, oubliée ensuite
)

// Appareil : clé publique (non compressée) et signature r‖s du défi.
type Appareil struct {
	Cle [65]byte
	Sig [64]byte
}

var domaineAppareil = []byte("shhdrop/v3/compte/appareil\x00")

// DefiRecup : défi signé pour la clé de récupération, l'empreinte de la preuve ALTCHA (usage unique).
func DefiRecup(altcha string) [32]byte { return sha256.Sum256([]byte(altcha)) }

// verifier : signature du défi par la clé ; rend l'empreinte de la clé, ou ErrRequete.
func (a Appareil) verifier(defi [32]byte) ([32]byte, error) {
	pub, err := ecdsa.ParseUncompressedPublicKey(elliptic.P256(), a.Cle[:])
	if err != nil {
		return [32]byte{}, ErrRequete
	}
	d := sha256.Sum256(append(append([]byte{}, domaineAppareil...), defi[:]...))
	r, s := new(big.Int).SetBytes(a.Sig[:32]), new(big.Int).SetBytes(a.Sig[32:])
	if !ecdsa.Verify(pub, d[:], r, s) {
		return [32]byte{}, ErrRequete
	}
	return sha256.Sum256(a.Cle[:]), nil
}

// appareilVu : clé vérifiée.
type appareilVu struct {
	e   [32]byte
	cle [65]byte
}

func (a Appareil) vu(defi [32]byte) (appareilVu, error) {
	e, err := a.verifier(defi)
	return appareilVu{e, a.Cle}, err
}

// ErrEnAttente : nouvel appareil, aucune session ; Jeton (zéro pour device/wait) sert à
// interroger device/wait ; Fin : entrée sans réponse (secondes Unix, minuit UTC).
type ErrEnAttente struct {
	Jeton [32]byte
	Fin   int64
}

func (e ErrEnAttente) Error() string { return "attente" }

// ErrDemandeEnCours : un autre nouvel appareil attend déjà (une demande à la fois).
type ErrDemandeEnCours struct{ Fin int64 }

func (e ErrDemandeEnCours) Error() string { return "demande_en_cours" }

// ErrPauseAppareil : aucune demande avant Fin, après un refus.
type ErrPauseAppareil struct{ Fin int64 }

func (e ErrPauseAppareil) Error() string { return "pause_appareil" }

// ErrAppareilRefuse : appareil refusé par l'appareil connu (ou demande inconnue).
var ErrAppareilRefuse = errors.New("appareil_refuse")

// entree : ce qu'ouvrira la session d'un nouvel appareil quand il entrera.
type entree struct {
	parRecup bool
	cred     []byte
	vr       []byte
	o        OptionsSession
}

// vautTx : la passkey ou la clé de récupération de en est encore celle du compte h ; sinon ErrIdentifiants.
func (en entree) vautTx(tx *sql.Tx, h [16]byte) error {
	q, preuve := `SELECT 1 FROM passkeys WHERE cred_id=? AND h=?`, en.cred
	if en.parRecup {
		q, preuve = `SELECT 1 FROM comptes WHERE v_r=? AND h=?`, en.vr
	}
	var x int
	err := tx.QueryRow(q, preuve, h[:]).Scan(&x)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrIdentifiants
	}
	return err
}

// admettreTx : appareil connu : refus nil, la session peut s'ouvrir. Sinon refus : ErrAppareilRefuse,
// ErrDemandeEnCours, ErrPauseAppareil, ou ErrEnAttente (demande posée ou retrouvée, à valider avec la
// transaction).
func admettreTx(tx *sql.Tx, h [16]byte, a appareilVu, en entree, now time.Time) (refus, err error) {
	var refuse int
	err = tx.QueryRow(`SELECT refuse FROM appareils WHERE h=? AND e=?`, h[:], a.e[:]).Scan(&refuse)
	switch {
	case err == nil && refuse == 1:
		return ErrAppareilRefuse, nil
	case err == nil:
		return nil, nil
	case !errors.Is(err, sql.ErrNoRows):
		return nil, err
	}
	var tok [32]byte
	rand.Read(tok[:])
	tv := sha256.Sum256(tok[:])
	var etiq any
	if en.o.Etiquette != nil {
		etiq = en.o.Etiquette
	}
	var e []byte
	var fin int64
	err = tx.QueryRow(`SELECT e, fin_jour FROM demandes_appareil WHERE h=?`, h[:]).Scan(&e, &fin)
	switch {
	case err == nil && string(e) == string(a.e[:]):
		_, err = tx.Exec(`UPDATE demandes_appareil SET t_v=?, sorte=?, cred_id=?, persistante=?, etiquette=? WHERE h=?`,
			tv[:], boolInt(en.parRecup), en.cred, boolInt(en.o.Persistante), etiq, h[:])
		return ErrEnAttente{tok, fin}, err
	case err == nil && now.Unix() < fin+DemandeOubliJours*jourS:
		return ErrDemandeEnCours{fin}, nil
	case err == nil:
		if _, err := tx.Exec(`DELETE FROM demandes_appareil WHERE h=?`, h[:]); err != nil {
			return nil, err
		}
	case !errors.Is(err, sql.ErrNoRows):
		return nil, err
	}
	var pause int64
	if err := tx.QueryRow(`SELECT refus_fin FROM comptes WHERE h=?`, h[:]).Scan(&pause); err != nil {
		return nil, err
	}
	if now.Unix() < pause {
		return ErrPauseAppareil{pause}, nil
	}
	fin = jourDe(now) + DemandeJours*jourS
	_, err = tx.Exec(`INSERT INTO demandes_appareil(h, e, cle_pub, t_v, sorte, cred_id, persistante, etiquette, fin_jour, accepte)
		VALUES(?,?,?,?,?,?,?,?,?,0)`, h[:], a.e[:], a.cle[:], tv[:], boolInt(en.parRecup), en.cred,
		boolInt(en.o.Persistante), etiq, fin)
	return ErrEnAttente{tok, fin}, err
}

// ajouterConnuTx : l'appareil devient connu ; au-delà d'AppareilsMax, les plus anciens sont oubliés.
func ajouterConnuTx(tx *sql.Tx, h [16]byte, a appareilVu, now time.Time) error {
	if _, err := tx.Exec(`INSERT INTO appareils(h, e, cle_pub, refuse, ajoute_mois) VALUES(?,?,?,0,?)
		ON CONFLICT(h, e) DO UPDATE SET refuse=0`, h[:], a.e[:], a.cle[:], moisDe(now)); err != nil {
		return err
	}
	return oublierAnciensTx(tx, h, 0, AppareilsMax)
}

func oublierAnciensTx(tx *sql.Tx, h [16]byte, refuse, garder int) error {
	_, err := tx.Exec(`DELETE FROM appareils WHERE h=? AND refuse=? AND rowid NOT IN
		(SELECT rowid FROM appareils WHERE h=? AND refuse=? ORDER BY rowid DESC LIMIT ?)`, h[:], refuse, h[:], refuse, garder)
	return err
}

// crochetAttendre : tests seulement (refus entre la lecture de la demande et l'entrée) ; nil en
// production.
var crochetAttendre func()

// Attendre : device/wait. Demande inconnue (refusée, oubliée, compte effacé) : ErrAppareilRefuse.
// Ni acceptée ni échue : ErrEnAttente (sans jeton). Sinon l'appareil devient connu et sa session
// s'ouvre (un seul appareil à la fois) : même réponse que la connexion ou la clé de récupération.
func (s *Service) Attendre(jeton [32]byte) (Ouverture, error) {
	tv := sha256.Sum256(jeton[:])
	now := s.now()
	var ov Ouverture
	var a appareilVu
	var e, cle []byte
	var sorte, pers, accepte int
	var fin, vuMois int64
	var en entree
	err := s.db.QueryRow(`SELECT d.h, d.e, d.cle_pub, d.sorte, d.cred_id, d.persistante, d.etiquette, d.fin_jour, d.accepte,
		c.env_r, c.blob_profil, c.gen_profil, c.blob_prive, c.gen_prive, c.vu_mois
		FROM demandes_appareil d JOIN comptes c ON c.h = d.h WHERE d.t_v=?`, tv[:]).Scan(
		(*octets16)(&ov.H), &e, &cle, &sorte, &en.cred, &pers, &en.o.Etiquette, &fin, &accepte,
		&ov.EnvR, &ov.BlobProfil, &ov.GenProfil, &ov.BlobPrive, &ov.GenPrive, &vuMois)
	if errors.Is(err, sql.ErrNoRows) {
		return Ouverture{}, ErrAppareilRefuse
	}
	if err != nil {
		return Ouverture{}, err
	}
	if accepte == 0 && now.Unix() < fin {
		return Ouverture{}, ErrEnAttente{Fin: fin}
	}
	a.e, a.cle = [32]byte(e), [65]byte(cle)
	en.parRecup, en.o.Persistante = sorte == 1, pers == 1
	if en.parRecup {
		en.cred = nil
	} else {
		ov.EnvR, ov.CredID = nil, en.cred
	}
	if crochetAttendre != nil {
		crochetAttendre()
	}
	err = s.tx(func(tx *sql.Tx) error {
		r, err := tx.Exec(`DELETE FROM demandes_appareil WHERE t_v=?`, tv[:])
		if err != nil {
			return err
		}
		if n, err := r.RowsAffected(); err != nil || n == 0 {
			return cmp.Or(err, ErrAppareilRefuse) // refusée ou annulée entre-temps
		}
		if en.cred != nil {
			if err := en.vautTx(tx, ov.H); err != nil {
				return err
			}
		}
		if err := ajouterConnuTx(tx, ov.H, a, now); err != nil {
			return err
		}
		en.o.appareil = a.e[:]
		ov.Jeton, err = s.ouvrirSessionTx(tx, ov.H, vuMois, en.o, en.parRecup, now)
		return err
	})
	if err != nil {
		return Ouverture{}, err
	}
	if en.cred != nil {
		if ov.Enveloppes, err = s.enveloppesDe(en.cred); err != nil {
			return Ouverture{}, err
		}
		s.lierPasskey(ov.Jeton, en.cred)
		s.cpt.connexions.Add(1)
	} else {
		s.cpt.recuperations.Add(1)
	}
	return ov, nil
}

// DemandeVue : la demande d'un nouvel appareil, montrée à l'appareil connu.
type DemandeVue struct {
	ParRecup bool  // par la clé de récupération (sinon par une passkey)
	Fin      int64 // entrée sans réponse
	Acceptee bool  // acceptée, pas encore entrée : se refuse encore
}

func (s *Service) demandeDe(h [16]byte) (*DemandeVue, error) {
	var d DemandeVue
	err := s.db.QueryRow(`SELECT sorte = 1, fin_jour, accepte = 1 FROM demandes_appareil WHERE h=?`, h[:]).Scan(&d.ParRecup, &d.Fin, &d.Acceptee)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return &d, err
}

// Repondre : device/answer, par l'appareil qui a la session. Accepter demande un geste de
// passkey juste fait (reauth de moins de 2 min, Face ID ou code du téléphone), consommé ici, même
// si la session est récente pour une autre raison (connexion par la clé) ; refuser, même une
// demande acceptée tant que l'appareil n'est pas entré : la clé du nouvel appareil est refusée
// pour ce compte et plus aucune demande n'est reçue avant la fin de la pause. Aucune demande, ou
// déjà acceptée : ErrEtape.
func (s *Service) Repondre(c Courante, accepter bool) error {
	if accepter && !c.Geste {
		return ErrRecent
	}
	now := s.now()
	err := s.txDe(c, func(tx *sql.Tx) error {
		var e, cle []byte
		var acceptee bool
		err := tx.QueryRow(`SELECT e, cle_pub, accepte = 1 FROM demandes_appareil WHERE h=?`, c.H[:]).Scan(&e, &cle, &acceptee)
		if errors.Is(err, sql.ErrNoRows) || accepter && acceptee {
			return ErrEtape
		}
		if err != nil {
			return err
		}
		if accepter {
			_, err = tx.Exec(`UPDATE demandes_appareil SET accepte=1 WHERE h=?`, c.H[:])
			return err
		}
		for _, q := range []struct {
			sql  string
			args []any
		}{
			{`DELETE FROM demandes_appareil WHERE h=?`, []any{c.H[:]}},
			{`INSERT OR REPLACE INTO appareils(h, e, cle_pub, refuse, ajoute_mois) VALUES(?,?,?,1,?)`, []any{c.H[:], e, cle, moisDe(now)}},
			{`UPDATE comptes SET refus_fin=? WHERE h=?`, []any{jourDe(now) + PauseJours*jourS, c.H[:]}},
		} {
			if _, err := tx.Exec(q.sql, q.args...); err != nil {
				return err
			}
		}
		return oublierAnciensTx(tx, c.H, 1, RefusesMax)
	})
	if err == nil && accepter {
		s.oublierGeste(c)
	}
	return err
}

func (s *Service) appareilsExport(h [16]byte) ([]AppareilExport, error) {
	rows, err := s.db.Query(`SELECT ajoute_mois, refuse, cle_pub, att_mois FROM appareils WHERE h=? ORDER BY rowid`, h[:])
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []AppareilExport{}
	for rows.Next() {
		var a AppareilExport
		var m, att int64
		if err := rows.Scan(&m, &a.Refuse, &a.ClePub, &att); err != nil {
			return nil, err
		}
		if att != 0 {
			a.Atteste = time.Unix(att, 0).UTC().Format("2006-01")
		}
		a.Ajoute = time.Unix(m, 0).UTC().Format("2006-01")
		out = append(out, a)
	}
	return out, rows.Err()
}
