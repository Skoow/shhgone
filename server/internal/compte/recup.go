package compte

import (
	"cmp"
	"crypto/sha256"
	"database/sql"
	"errors"
	"net/netip"
	"time"
)

// Récupération par la clé de récupération (conception du compte par passkey §3.4, §5.4, §6.4).
// L'appareil tire A_r = HKDF(R, « shhdrop/v3/compte/recup/acces ») de la clé tapée et l'envoie ;
// le serveur cherche v_r = SHA-256(A_r) par l'index unique (aucune comparaison en boucle, aucune
// clé du serveur) et rend Env_r, que seul R ouvre. A_r n'est ni gardé, ni journalisé, ni rendu.

// Ouverture : réponse d'une connexion (par passkey ou par la clé de récupération). Enveloppes :
// enveloppes PRF de la passkey utilisée (0 à 4, ordre n) ; EnvR : enveloppe de la clé de
// récupération (rendue seulement par Recup). BlobPrive : jamais au site (nil). Rien qui ouvre un coffre à lui seul.
type Ouverture struct {
	Jeton      [32]byte
	H          [16]byte
	CredID     []byte
	Enveloppes [][]byte
	EnvR       []byte
	BlobProfil []byte
	GenProfil  uint64
	BlobPrive  []byte
	GenPrive   uint64
}

// Recup : POST recup (10 essais par heure par connexion, 100 par /48, justes ou faux). Clé
// inconnue : ErrIdentifiants (même erreur qu'une passkey refusée). Juste : nouvelle session
// récente. Compte bloqué : ErrBanni ; effacé : sa clé
// est inconnue.
func (s *Service) Recup(ip netip.Addr, aR [32]byte, o OptionsSession, app *Appareil, defi [32]byte) (Ouverture, error) {
	en, err := entreeDe(app, defi, o)
	if err != nil {
		return Ouverture{}, err
	}
	now := s.now()
	if !s.lim.AllowRecup(ip) {
		return Ouverture{}, ErrLimit{heureSuivante(now)}
	}
	vr := sha256.Sum256(aR[:])
	clear(aR[:])
	en.vr = vr[:]
	var h [16]byte
	err = s.lecture.QueryRow(`SELECT h FROM comptes WHERE v_r=?`, vr[:]).Scan((*octets16)(&h))
	if errors.Is(err, sql.ErrNoRows) {
		s.cpt.echecs.Add(1)
		return Ouverture{}, ErrIdentifiants
	}
	if err != nil {
		return Ouverture{}, err
	}
	ov, err := s.ouvrir(h, en, now)
	return ov, s.offrirMarque(err, ip, now)
}

// entree : une connexion dont la preuve est vérifiée : passkey (cred) ou clé de récupération (vr), et la clé du
// téléphone (e, sans objet pour le site).
type entree struct {
	cred    []byte
	vr      []byte
	e       [32]byte
	o       OptionsSession
	parCode []byte // code juste, session qui l'a donné : ce téléphone remplace l'autre
}

// entreeDe : clé du téléphone vérifiée sur le défi ; app est nil pour le site, et seulement pour lui.
func entreeDe(app *Appareil, defi [32]byte, o OptionsSession) (entree, error) {
	en := entree{o: o}
	if o.Site {
		return en, nil
	}
	if app == nil {
		return en, ErrRequete
	}
	var err error
	en.e, err = app.verifier(defi)
	return en, err
}

// vautTx : la passkey ou la clé de récupération de en est encore celle du compte h ; sinon ErrIdentifiants.
func (en entree) vautTx(tx *sql.Tx, h [16]byte) error {
	q, preuve := `SELECT 1 FROM passkeys WHERE cred_id=? AND h=?`, en.cred
	if en.cred == nil {
		q, preuve = `SELECT 1 FROM comptes WHERE v_r=? AND h=?`, en.vr
	}
	err := tx.QueryRow(q, preuve, h[:]).Scan(new(int))
	if errors.Is(err, sql.ErrNoRows) {
		return ErrIdentifiants
	}
	return err
}

// ouvrir, dans une transaction : preuve encore bonne (vautTx), compte bloqué refusé (ErrBanni, avec son coffre de profil pour
// l'app, que la même preuve donne déjà au site sans code quand le compte n'est pas bloqué), téléphone
// connu ou porteur d'un code, puis session créée à la place de la précédente de sa sorte, vu_mois (une fois par
// mois) et coffres. Autre téléphone sans code : ErrCodeDemande, rien n'est écrit.
func (s *Service) ouvrir(h [16]byte, en entree, now time.Time) (Ouverture, error) {
	ov := Ouverture{H: h, CredID: en.cred}
	inconnu := false
	var ban ErrBanni
	err := s.tx(func(tx *sql.Tx) error {
		if err := en.vautTx(tx, h); err != nil {
			return err
		}
		if err := bloqueTx(tx, h); err != nil {
			if errors.As(err, &ban) && !en.o.Site {
				return cmp.Or(tx.QueryRow(`SELECT env_r, blob_profil, gen_profil FROM comptes WHERE h=?`, h[:]).Scan(&ov.EnvR, &ov.BlobProfil, &ov.GenProfil), err)
			}
			return err
		}
		if !en.o.Site {
			connu, err := connuTx(tx, h, en.e)
			if err != nil {
				return err
			}
			if !connu {
				if inconnu = en.parCode == nil; inconnu {
					return nil
				}
				if err := tx.QueryRow(`SELECT 1 FROM sessions WHERE t_v=? AND h=?`, en.parCode, h[:]).Scan(new(int)); err != nil {
					if errors.Is(err, sql.ErrNoRows) {
						return ErrCode
					}
					return err
				}
			}
			if !connu {
				if _, err := ordonnerTx(tx, h, false); err != nil {
					return err
				}
				// Le code a servi ; une déconnexion demandée visait l'ancien téléphone.
				if _, err := tx.Exec(`DELETE FROM attentes WHERE h=? AND geste IN (?,?,?)`, h[:], GesteCode, GesteTelephone, GestePasskeyTelephone); err != nil {
					return err
				}
			}
		}
		var vuMois int64
		if err := tx.QueryRow(`SELECT env_r, blob_profil, gen_profil, blob_prive, gen_prive, vu_mois FROM comptes WHERE h=?`, h[:]).Scan(
			&ov.EnvR, &ov.BlobProfil, &ov.GenProfil, &ov.BlobPrive, &ov.GenPrive, &vuMois); err != nil {
			return err
		}
		if m := moisDe(now); vuMois != m {
			if _, err := tx.Exec(`UPDATE comptes SET vu_mois=? WHERE h=?`, m, h[:]); err != nil {
				return err
			}
		}
		var err error
		if ov.Jeton, err = s.creerSessionTx(tx, h, en.o, now); err != nil {
			return err
		}
		// Liée dès sa création : une passkey retirée au même instant ne laisse pas une session ouverte.
		if en.cred != nil {
			if err := garderCredTx(tx, sha256.Sum256(ov.Jeton[:]), en.cred); err != nil {
				return err
			}
		}
		if en.o.Site {
			return nil
		}
		return entrerTx(tx, h, en.e, now)
	})
	if errors.As(err, &ban) && !en.o.Site {
		if en.cred != nil {
			ov.EnvR = nil
			if ov.Enveloppes, err = s.enveloppesDe(en.cred); err != nil {
				return Ouverture{}, err
			}
		}
		ban.Coffre = &ov
		return Ouverture{}, ban
	}
	if err != nil {
		return Ouverture{}, err
	}
	if inconnu {
		s.mu.Lock()
		defer s.mu.Unlock()
		j, err := s.nouvelleEtapeLocked(&etape{sorte: etapeCode, h: h, entree: en, bloc: blocCompte(h)}, now)
		if err != nil {
			return Ouverture{}, err
		}
		return Ouverture{}, ErrCodeDemande{j, now.Add(dureeEtape).Unix()}
	}
	if en.o.Site {
		ov.BlobPrive, ov.GenPrive = nil, 0
	}
	if en.cred == nil {
		s.act.modifier(sha256.Sum256(ov.Jeton[:]), now, func(a *activite) { a.cle = now.Add(dureePreuve) })
		s.cpt.recuperations.Add(1)
		return ov, nil
	}
	ov.EnvR = nil
	if ov.Enveloppes, err = s.enveloppesDe(en.cred); err != nil {
		return Ouverture{}, err
	}
	s.lierPasskeyMemoire(ov.Jeton, en.cred)
	s.cpt.connexions.Add(1)
	return ov, nil
}
