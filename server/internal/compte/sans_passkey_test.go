package compte

import (
	"crypto/sha256"
	"database/sql"
	"errors"
	"net/netip"
	"testing"
	"time"
)

func (b *banc) sitePasskey(t testing.TB, h [16]byte, cred []byte) [32]byte {
	t.Helper()
	o, err := b.s.ouvrir(h, entree{cred: cred, o: OptionsSession{Site: true}}, b.clk.Now())
	if err != nil {
		t.Fatal(err)
	}
	return o.Jeton
}

// Pseudo et profil se changent dans l'app : aucune session du site n'y arrive, même avec deux preuves.
func TestProfilFermeAuSite(t *testing.T) {
	b := nouveauBanc(t)
	s := b.scene(t, "lea")
	c := b.deux(t, s.site, b.credsDe(t, s.h)[0])
	if _, err := b.s.EcrireCoffre(c, Profil, 1, coffreTest("SHH-PROF1", 2, 4096)); !errors.Is(err, ErrSorte) {
		t.Fatal("profil écrit depuis le site :", err)
	}
	if err := b.s.ChangerPseudo(c, []byte("zoe"), []byte("zoe")); !errors.Is(err, ErrSorte) {
		t.Fatal("pseudo changé depuis le site :", err)
	}
	if _, err := b.s.PseudoVerifier(c, []byte("zoe"), []byte("zoe")); !errors.Is(err, ErrSorte) {
		t.Fatal(err)
	}
	if _, _, err := b.s.LireCoffre(c, Profil); err != nil {
		t.Fatal(err)
	}
	if _, err := b.s.EcrireCoffre(b.session(t, s.app), Profil, 1, coffreTest("SHH-PROF1", 2, 4096)); err != nil {
		t.Fatal(err)
	}
}

// La seule passkey du compte ne part que si la clé de récupération vient d'être prouvée, et le geste grave
// attend toujours le téléphone.
func TestRetirerLaSeulePasskey(t *testing.T) {
	b := nouveauBanc(t)
	s := b.scene(t, "lea")
	seule := b.credsDe(t, s.h)[0]
	if err := b.s.PasskeysRetirer(b.session(t, s.site), seule); !errors.Is(err, ErrAttente) {
		t.Fatal("clé seule, sans l'accord du téléphone :", err)
	}
	if _, err := b.db.Exec(`UPDATE appareils SET coupe=1 WHERE h=?`, s.h[:]); err != nil {
		t.Fatal(err)
	}
	parPasskey := b.sitePasskey(t, s.h, seule)
	if err := b.s.PasskeysRetirer(b.session(t, parPasskey), seule); !errors.Is(err, ErrDerniere) {
		t.Fatal("sans la clé :", err)
	}
	b.s.prouverCle(b.session(t, parPasskey))
	b.clk.Add(dureePreuve)
	b.s.rendreRecente(b.session(t, parPasskey), nil)
	if err := b.s.PasskeysRetirer(b.session(t, parPasskey), seule); !errors.Is(err, ErrDerniere) {
		t.Fatal("clé prouvée il y a 15 min :", err)
	}
	b.s.prouverCle(b.session(t, parPasskey))
	if err := b.s.PasskeysRetirer(b.session(t, parPasskey), seule); err != nil || len(b.credsDe(t, s.h)) != 0 {
		t.Fatal(err)
	}
	if b.ouverte(s.app) {
		t.Fatal("session ouverte par la passkey retirée")
	}

	// Rien n'est perdu : la clé ouvre le site, son code fait entrer un nouveau téléphone, qui crée sa passkey.
	site, err := b.recupSite(t, s.h, s.aR)
	if err != nil {
		t.Fatal(err)
	}
	c := b.session(t, site.Jeton)
	b.s.wa = ceremoniesTest(t)
	if _, _, err := b.s.ReauthDebut(netip.MustParseAddr("2001:db8::7"), c); !errors.Is(err, ErrSansPasskey) {
		t.Fatal("reauth sans passkey :", err)
	}
	_, err = b.recupAvec(t, s.h, s.aR, nouvelAppareil())
	j := codeDemande(t, err)
	code, _, err := b.s.CodeTelephone(c)
	if err != nil {
		t.Fatal(err)
	}
	n, err := b.s.OuvrirParCode(j, code)
	if err != nil {
		t.Fatal(err)
	}
	if err := b.s.txGrave(b.session(t, n.Jeton), GesteAjout, nil, func(tx *sql.Tx, seule bool) error {
		p := passkeyTest()
		if p.Seule = seule; seule {
			t.Fatal("passkey du téléphone marquée")
		}
		return insererPasskeyTx(tx, s.h, p, b.clk.Now())
	}); err != nil {
		t.Fatal(err)
	}
}

// Téléphone déconnecté avec la seule passkey du compte, ou celle qui a ouvert le site : la clé d'abord.
func TestDeconnecterAvecLaSeulePasskey(t *testing.T) {
	for _, parCle := range []bool{true, false} {
		b := nouveauBanc(t)
		s := b.scene(t, "lea")
		b.s.garderCred(sha256.Sum256(s.app[:]), b.credsDe(t, s.h)[0])
		if !parCle {
			s.site = b.sitePasskey(t, s.h, b.credsDe(t, s.h)[0])
		}
		et, err := b.s.Etat(b.session(t, s.site))
		if err != nil || et.PasskeyTelephone == "" {
			t.Fatalf("%+v %v", et, err)
		}
		a, err := b.s.Demander(b.session(t, s.site), GestePasskeyTelephone, nil)
		if !parCle {
			if !errors.Is(err, ErrDerniere) {
				t.Fatal("sans la clé :", err)
			}
			b.s.prouverCle(b.session(t, s.site))
			if a, err = b.s.Demander(b.session(t, s.site), GestePasskeyTelephone, nil); err != nil || a != nil {
				t.Fatal("deux preuves :", a, err)
			}
			if err := b.s.FermerTelephone(b.session(t, s.site), true); err != nil {
				t.Fatal(err)
			}
		} else {
			if err != nil || a == nil {
				t.Fatal(a, err)
			}
			b.clk.Add(dureeAttente + time.Minute)
			b.echeances(t)
		}
		if n := len(b.credsDe(t, s.h)); n != 0 || !b.aEffacer(s.app) {
			t.Fatal(parCle, n, "passkeys")
		}
	}
}

// Suppression sans passkey : la clé seule lit le coffre privé (identités ajoutées à supprimer), jamais pendant
// qu'un téléphone reste à prévenir.
func TestSupprimerSansPasskey(t *testing.T) {
	b := nouveauBanc(t)
	s := b.scene(t, "lea")
	if _, _, err := b.s.LireCoffre(b.session(t, s.site), Prive); !errors.Is(err, ErrRecent) {
		t.Fatal("téléphone connecté :", err)
	}
	if _, err := b.db.Exec(`UPDATE appareils SET coupe=1 WHERE h=?`, s.h[:]); err != nil {
		t.Fatal(err)
	}
	if _, err := b.db.Exec(`DELETE FROM passkeys WHERE h=?`, s.h[:]); err != nil {
		t.Fatal(err)
	}
	if _, _, err := b.s.LireCoffre(b.session(t, s.site), Prive); err != nil {
		t.Fatal(err)
	}
	b.clk.Add(dureeRecente)
	if _, _, err := b.s.LireCoffre(b.session(t, s.site), Prive); !errors.Is(err, ErrRecent) {
		t.Fatal("session plus récente :", err)
	}
	b.s.prouverCle(b.session(t, s.site))
	if err := b.s.Supprimer(b.session(t, s.site)); err != nil || b.nComptes(t) != 0 {
		t.Fatal(err)
	}
}

// Clé renouvelée : l'ancienne ne compte plus comme preuve, ni dans cette session ni dans l'autre, et un refus du téléphone ne marque
// pas la nouvelle.
func TestCleRenouveleeOublieLAncienne(t *testing.T) {
	b := nouveauBanc(t)
	s := b.scene(t, "lea")
	cred := b.credsDe(t, s.h)[0]
	s.site = b.sitePasskey(t, s.h, cred)
	b.s.prouverCle(b.session(t, s.site))
	if err := b.s.RecupRenouveler(b.session(t, s.app), alea32(), [60]byte{}); err != nil {
		t.Fatal(err)
	}
	if et, err := b.s.Etat(b.session(t, s.site)); err != nil || !et.Attend {
		t.Fatal("ancienne clé encore comptée :", err)
	}

	s = b.scene(t, "zoe")
	a := b.demander(t, s.site, GesteTelephone)
	b.deux(t, s.site, b.credsDe(t, s.h)[0])
	if err := b.s.RecupRenouveler(b.session(t, s.site), alea32(), [60]byte{}); err != nil {
		t.Fatal(err)
	}
	if et, err := b.s.Etat(b.session(t, s.site)); err != nil || !et.Attend {
		t.Fatal("ancienne clé encore comptée dans la session qui l'a changée :", err)
	}
	if err := b.s.Repondre(b.geste(t, s.app), a, false); err != nil {
		t.Fatal(err)
	}
	if et, err := b.s.Etat(b.session(t, s.app)); err != nil || et.CleAChanger {
		t.Fatal("nouvelle clé marquée :", err)
	}
}

// Le site apprend pourquoi sa session est fermée : refus du téléphone, ou compte supprimé.
func TestPourquoiLeSiteEstFerme(t *testing.T) {
	b := nouveauBanc(t)
	s := b.scene(t, "lea")
	a := b.demander(t, s.site, GesteCode)
	if err := b.s.Repondre(b.geste(t, s.app), a, false); err != nil {
		t.Fatal(err)
	}
	if _, err := b.s.Session(s.site); err != ErrRefus {
		t.Fatal(err)
	}
	b.clk.Add(inactiviteSimple)
	if _, err := b.s.Session(s.site); err != ErrSession {
		t.Fatal("raison gardée :", err)
	}
	s = b.scene(t, "zoe")
	a = b.demander(t, s.site, GesteSupprimer)
	if err := b.s.Repondre(b.geste(t, s.app), a, true); err != nil {
		t.Fatal(err)
	}
	if _, err := b.s.Session(s.site); err != ErrSupprime || !b.aEffacer(s.app) {
		t.Fatal(err)
	}
}
