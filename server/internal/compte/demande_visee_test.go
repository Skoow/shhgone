package compte

import (
	"database/sql"
	"encoding/hex"
	"errors"
	"testing"
	"time"
)

// Une demande vise le téléphone et la passkey d'alors ; un téléphone déconnecté efface tout, que sa session vive ou non.

// vole : un compte à deux passkeys, le site ouvert par la sienne, l'app par la volée.
func (b *banc) vole(t testing.TB) (h [16]byte, sienne, volee []byte, app, site [32]byte) {
	t.Helper()
	h, _, _ = b.inscrire(t, "lea")
	p := passkeyTest()
	sienne, volee = b.credsDe(t, h)[0], p.CredID
	if err := b.s.tx(func(tx *sql.Tx) error { return insererPasskeyTx(tx, h, p, b.clk.Now()) }); err != nil {
		t.Fatal(err)
	}
	o, err := b.s.ouvrir(h, entree{cred: volee, e: nouvelAppareil().e(), o: OptionsSession{Persistante: true}}, b.clk.Now())
	if err != nil {
		t.Fatal(err)
	}
	return h, sienne, volee, o.Jeton, b.sitePasskey(t, h, sienne)
}

func (b *banc) exigerPasskeys(t testing.TB, h [16]byte, cs ...[]byte) {
	t.Helper()
	l := b.credsDe(t, h)
	if len(l) != len(cs) {
		t.Fatal(len(l), "passkeys")
	}
	for _, c := range cs {
		var n int
		if err := b.db.QueryRow(`SELECT count(*) FROM passkeys WHERE h=? AND cred_id=?`, h[:], c).Scan(&n); err != nil || n != 1 {
			t.Fatal("passkey disparue :", err)
		}
	}
}

func TestDemandeOublieeAvecLeTelephoneRemplace(t *testing.T) {
	for _, g := range []Geste{GesteTelephone, GestePasskeyTelephone} {
		b := nouveauBanc(t)
		s := b.scene(t, "lea")
		b.demander(t, s.site, g)
		b.clk.Add(time.Hour)
		b.geste(t, s.app)
		N := nouvelAppareil()
		_, err := b.recupAvec(t, s.h, s.aR, N)
		o, err := b.s.OuvrirParCode(codeDemande(t, err), b.code(t, s.app))
		if err != nil {
			t.Fatal(err)
		}
		if !b.aEffacer(s.app) || b.attente(t, o.Jeton) != nil {
			t.Fatal(g, "la demande vise encore le nouveau téléphone")
		}
		b.clk.Add(25 * time.Hour)
		b.echeances(t)
		if b.aEffacer(o.Jeton) {
			t.Fatal(g, "nouveau téléphone déconnecté")
		}
	}
	// Le même téléphone qui se reconnecte ne l'annule pas.
	b := nouveauBanc(t)
	s := b.scene(t, "lea")
	b.demander(t, s.site, GesteTelephone)
	o, err := b.recupAvec(t, s.h, s.aR, s.A)
	if err != nil || b.attente(t, o.Jeton) == nil {
		t.Fatal("demande perdue :", err)
	}
}

func TestOrdreSansSessionOuverte(t *testing.T) {
	couper := func(t *testing.T, b *banc, h [16]byte, cred []byte) {
		t.Helper()
		if err := b.s.FermerTelephone(b.deux(t, b.sitePasskey(t, h, cred), cred), false); err != nil {
			t.Fatal(err)
		}
	}
	t.Run("sa passkey retirée avant", func(t *testing.T) {
		b := nouveauBanc(t)
		h, sienne, volee, app, site := b.vole(t)
		if err := b.s.PasskeysRetirer(b.deux(t, site, sienne), volee); err != nil {
			t.Fatal(err)
		}
		if _, err := b.s.Session(app); !errors.Is(err, ErrSession) {
			t.Fatal(err)
		}
		couper(t, b, h, sienne)
		if !b.aEffacer(app) {
			t.Fatal("ordre perdu")
		}
	})
	t.Run("session échue et effacée", func(t *testing.T) {
		b := nouveauBanc(t)
		h, sienne, _, app, _ := b.vole(t)
		b.clk.Add(32 * 24 * time.Hour)
		if _, err := b.s.Effacer(b.clk.Now()); err != nil {
			t.Fatal(err)
		}
		couper(t, b, h, sienne)
		if !b.aEffacer(app) {
			t.Fatal("ordre perdu")
		}
	})
	t.Run("compte supprimé", func(t *testing.T) {
		b := nouveauBanc(t)
		h, sienne, _, app, _ := b.vole(t)
		b.clk.Add(32 * 24 * time.Hour)
		if _, err := b.s.Effacer(b.clk.Now()); err != nil {
			t.Fatal(err)
		}
		if err := b.s.Supprimer(b.deux(t, b.sitePasskey(t, h, sienne), sienne)); err != nil {
			t.Fatal(err)
		}
		if _, err := b.s.Session(app); !errors.Is(err, ErrSupprime) {
			t.Fatal("ordre perdu :", err)
		}
	})
	// « Se déconnecter » dans l'app a déjà tout effacé : rien à ordonner, rien de gardé.
	t.Run("déconnecté de lui-même", func(t *testing.T) {
		b := nouveauBanc(t)
		h, sienne, _, app, _ := b.vole(t)
		if err := b.s.Deconnexion(b.session(t, app)); err != nil {
			t.Fatal(err)
		}
		couper(t, b, h, sienne)
		var n int
		if err := b.db.QueryRow(`SELECT count(*) FROM a_effacer`).Scan(&n); err != nil || n != 0 {
			t.Fatal(n, "ordres", err)
		}
	})
	// Même téléphone reconnecté : seule sa dernière session compte ; ordre donné deux fois : une ligne.
	t.Run("reconnecté", func(t *testing.T) {
		b := nouveauBanc(t)
		s := b.scene(t, "lea")
		o, err := b.recupAvec(t, s.h, s.aR, s.A)
		if err != nil {
			t.Fatal(err)
		}
		couper(t, b, s.h, b.credsDe(t, s.h)[0])
		couper(t, b, s.h, b.credsDe(t, s.h)[0])
		if b.aEffacer(s.app) || !b.aEffacer(o.Jeton) {
			t.Fatal("ordre donné à la mauvaise session")
		}
	})
}

func TestPasskeyViseeALaDemande(t *testing.T) {
	t.Run("le voleur se déconnecte", func(t *testing.T) {
		b := nouveauBanc(t)
		h, sienne, _, app, site := b.vole(t)
		b.demander(t, site, GestePasskeyTelephone)
		if err := b.s.Deconnexion(b.session(t, app)); err != nil {
			t.Fatal(err)
		}
		b.clk.Add(25 * time.Hour)
		b.echeances(t)
		b.exigerPasskeys(t, h, sienne)
	})
	t.Run("il a signé avec une autre", func(t *testing.T) {
		b := nouveauBanc(t)
		h, sienne, _, app, site := b.vole(t)
		b.demander(t, site, GestePasskeyTelephone)
		b.s.rendreRecente(b.session(t, app), sienne)
		b.clk.Add(25 * time.Hour)
		b.echeances(t)
		b.exigerPasskeys(t, h, sienne)
	})
	t.Run("devenue la dernière : elle reste, et c'est dit", func(t *testing.T) {
		b := nouveauBanc(t)
		h, sienne, volee, app, site := b.vole(t)
		b.demander(t, site, GestePasskeyTelephone)
		if err := b.s.PasskeysRetirer(b.session(t, app), sienne); err != nil {
			t.Fatal(err)
		}
		b.clk.Add(25 * time.Hour)
		b.echeances(t)
		b.exigerPasskeys(t, h, volee)
		et, err := b.s.Etat(b.session(t, b.sitePasskey(t, h, volee)))
		if err != nil || et.PasskeyRestante != string(volee) || !b.aEffacer(app) {
			t.Fatalf("%x %v", et.PasskeyRestante, err)
		}
	})
}

// Un retrait accordé ne vaut que pour la passkey montrée au téléphone ; la réponse porte celle qu'il a vue.
func TestRetraitAccordePourUneSeulePasskey(t *testing.T) {
	b := nouveauBanc(t)
	h, sienne, volee, app, site := b.vole(t)
	tierce := passkeyTest()
	if err := b.s.tx(func(tx *sql.Tx) error { return insererPasskeyTx(tx, h, tierce, b.clk.Now()) }); err != nil {
		t.Fatal(err)
	}
	c := b.session(t, site)
	for _, cred := range [][]byte{nil, passkeyTest().CredID} {
		if _, err := b.s.Demander(c, GesteRetrait, cred); !errors.Is(err, ErrEtape) {
			t.Fatal("passkey inconnue :", err)
		}
	}
	a, err := b.s.Demander(c, GesteRetrait, tierce.CredID)
	if err != nil || a == nil || a.Passkey != string(tierce.CredID) {
		t.Fatalf("%+v %v", a, err)
	}
	if _, err := b.s.Demander(c, GesteRetrait, sienne); !errors.Is(err, ErrDemande) {
		t.Fatal("autre passkey, même demande :", err)
	}
	autre := *a
	autre.Passkey = string(sienne)
	if err := b.s.Repondre(b.geste(t, app), autre, true); !errors.Is(err, ErrEtape) {
		t.Fatal("autre passkey que celle affichée :", err)
	}
	if err := b.s.Repondre(b.geste(t, app), *a, true); err != nil {
		t.Fatal(err)
	}
	if err := b.s.PasskeysRetirer(b.session(t, site), volee); !errors.Is(err, ErrAttente) {
		t.Fatal("accord détourné :", err)
	}
	if err := b.s.PasskeysRetirer(b.session(t, site), tierce.CredID); err != nil {
		t.Fatal(err)
	}
	b.exigerPasskeys(t, h, sienne, volee)
	if b.attente(t, site) != nil {
		t.Fatal("accord servi deux fois")
	}
}

// Accepter ne traite que ce compte : la panne d'un autre ne sort pas ici, et il attend le passage suivant.
func TestAccepterNeTraiteQueCeCompte(t *testing.T) {
	b := nouveauBanc(t)
	x, s := b.scene(t, "zoe"), b.scene(t, "lea")
	b.demander(t, x.site, GesteTelephone)
	b.clk.Add(23 * time.Hour)
	site, err := b.recupSite(t, s.h, s.aR)
	if err != nil {
		t.Fatal(err)
	}
	a := b.demander(t, site.Jeton, GesteTelephone)
	b.clk.Add(2 * time.Hour)
	if _, err := b.db.Exec(`CREATE TRIGGER panne BEFORE DELETE ON attentes WHEN OLD.h=x'` + hex.EncodeToString(x.h[:]) + `' BEGIN SELECT RAISE(ABORT, 'panne'); END`); err != nil {
		t.Fatal(err)
	}
	if err := b.s.Repondre(b.geste(t, s.app), a, true); err != nil || !b.aEffacer(s.app) || !b.ouverte(x.app) {
		t.Fatal(err)
	}
	if err := b.s.Echeances(b.clk.Now()); err == nil {
		t.Fatal("panne tue")
	}
}

// Fait plus tôt avec les deux preuves, le geste demandé garde sa cible, même si le téléphone en a changé ou l'a retirée.
func TestDemandeFaitePlusTotGardeSaCible(t *testing.T) {
	for _, retiree := range []bool{false, true} {
		b := nouveauBanc(t)
		h, sienne, volee, app, site := b.vole(t)
		b.demander(t, site, GestePasskeyTelephone)
		b.s.rendreRecente(b.session(t, app), sienne)
		if retiree {
			if err := b.s.PasskeysRetirer(b.session(t, app), volee); err != nil {
				t.Fatal(err)
			}
			if _, err := b.db.Exec(`UPDATE appareils SET cred=NULL`); err != nil {
				t.Fatal(err)
			}
		}
		if err := b.s.FermerTelephone(b.deux(t, site, sienne), true); err != nil {
			t.Fatal(retiree, err)
		}
		b.exigerPasskeys(t, h, sienne)
		if !b.aEffacer(app) {
			t.Fatal("téléphone pas déconnecté")
		}
	}
}

// Passkey partie autrement : sa demande de retrait ne vaut plus rien et n'en gêne pas une autre.
func TestDemandeDeRetraitSansObjet(t *testing.T) {
	b := nouveauBanc(t)
	h, _, volee, _, site := b.vole(t)
	if _, err := b.s.Demander(b.session(t, site), GesteRetrait, volee); err != nil {
		t.Fatal(err)
	}
	if _, err := b.db.Exec(`DELETE FROM passkeys WHERE h=? AND cred_id=?`, h[:], volee); err != nil {
		t.Fatal(err)
	}
	if b.attente(t, site) != nil {
		t.Fatal("demande sans objet")
	}
	b.demander(t, site, GesteCode)
}

// Passkey volée, qui rouvre le site juste avant l'échéance : retirée, elle ne garde aucune session.
func TestPasskeyRetireeALEcheanceFermeSaSession(t *testing.T) {
	b := nouveauBanc(t)
	h, sienne, volee, _, site := b.vole(t)
	b.demander(t, site, GestePasskeyTelephone)
	b.clk.Add(24*time.Hour - 2*time.Minute)
	pirate := b.sitePasskey(t, h, volee)
	b.clk.Add(4 * time.Minute)
	b.echeances(t)
	b.exigerPasskeys(t, h, sienne)
	if b.ouverte(pirate) {
		t.Fatal("session de la passkey retirée encore ouverte")
	}
}

// Le serveur s'arrête juste après avoir créé la session : elle est déjà liée à sa passkey, la retirer la ferme.
func TestSessionLieeDesSaCreation(t *testing.T) {
	b := nouveauBanc(t)
	h, sienne, _, _, _ := b.vole(t)
	if _, err := b.db.Exec(`DROP TABLE enveloppes`); err != nil {
		t.Fatal(err)
	}
	if _, err := b.s.ouvrir(h, entree{cred: sienne, o: OptionsSession{Site: true}}, b.clk.Now()); err == nil {
		t.Fatal("ouverture sans enveloppes acceptée")
	}
	var n int
	if err := b.db.QueryRow(`SELECT count(*) FROM sessions WHERE h=? AND site=1 AND cred=?`, h[:], sienne).Scan(&n); err != nil || n != 1 {
		t.Fatal("session sans passkey :", n, err)
	}
}
