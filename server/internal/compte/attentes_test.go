package compte

import (
	"database/sql"
	"errors"
	"net/netip"
	"testing"
	"time"
)

// deux : la session du site jeton a prouvé à l'instant la passkey cred et la clé de récupération.
func (b *banc) deux(t testing.TB, jeton [32]byte, cred []byte) Courante {
	t.Helper()
	c := b.session(t, jeton)
	b.s.rendreRecente(c, cred)
	b.s.prouverCle(c)
	return b.session(t, jeton)
}

// geste : la session jeton a signé à l'instant avec une passkey du compte.
func (b *banc) geste(t testing.TB, jeton [32]byte) Courante {
	t.Helper()
	c := b.session(t, jeton)
	b.s.rendreRecente(c, b.credsDe(t, c.H)[0])
	return b.session(t, jeton)
}

// scene : un compte, son téléphone A connecté et le site ouvert par la seule clé de récupération.
type scene struct {
	h         [16]byte
	aR        [32]byte
	A         appareilTest
	app, site [32]byte
}

func (b *banc) scene(t testing.TB, pseudo string) scene {
	t.Helper()
	s := scene{aR: alea32(), A: nouvelAppareil()}
	s.h, _, _ = b.inscrire(t, pseudo)
	cred := b.credsDe(t, s.h)[0]
	app, err := b.s.ouvrir(s.h, entree{cred: cred, e: s.A.e()}, b.clk.Now())
	if err != nil {
		t.Fatal(err)
	}
	site, err := b.recupSite(t, s.h, s.aR)
	if err != nil {
		t.Fatal(err)
	}
	s.app, s.site = app.Jeton, site.Jeton
	return s
}

func (b *banc) demander(t testing.TB, jeton [32]byte, g Geste) Attente {
	t.Helper()
	c := b.session(t, jeton)
	a, err := b.s.Demander(c, g, nil)
	if err != nil || a == nil || a.Geste != g || a.Accord {
		t.Fatalf("demande : %+v %v", a, err)
	}
	return *a
}

func (b *banc) attente(t testing.TB, jeton [32]byte) *Attente {
	t.Helper()
	et, err := b.s.Etat(b.session(t, jeton))
	if err != nil {
		t.Fatal(err)
	}
	return et.Attente
}

func (b *banc) echeances(t testing.TB) {
	t.Helper()
	if err := b.s.Echeances(b.clk.Now()); err != nil {
		t.Fatal(err)
	}
}

func (b *banc) aEffacer(jeton [32]byte) bool {
	_, err := b.s.Session(jeton)
	return errors.Is(err, ErrEffacer) || errors.Is(err, ErrSupprime)
}

// gestes : chaque geste grave, tel qu'une session l'exécute.
func (b *banc) gestes(t testing.TB) map[Geste]func(c Courante) error {
	autre := func(c Courante) []byte {
		p := passkeyTest()
		if err := b.s.tx(func(tx *sql.Tx) error { return insererPasskeyTx(tx, c.H, p, b.clk.Now()) }); err != nil {
			t.Fatal(err)
		}
		return p.CredID
	}
	return map[Geste]func(c Courante) error{
		GesteTelephone: func(c Courante) error { return b.s.FermerTelephone(c, false) },
		GesteCode:      func(c Courante) error { _, _, err := b.s.CodeTelephone(c); return err },
		GesteSupprimer: func(c Courante) error { return b.s.Supprimer(c) },
		GesteCle:       func(c Courante) error { return b.s.RecupRenouveler(c, alea32(), [60]byte{}) },
		GesteRetrait:   func(c Courante) error { return b.s.PasskeysRetirer(c, autre(c)) },
		GesteAjout: func(c Courante) error {
			return b.s.txGrave(c, GesteAjout, nil, func(tx *sql.Tx, seule bool) error { return nil })
		},
	}
}

// Une seule preuve : chaque geste grave du site est refusé tant qu'il n'est pas accordé ; deux preuves fraîches, ou
// aucun téléphone à prévenir : tout de suite.
func TestGestesGravesAttendent(t *testing.T) {
	b := nouveauBanc(t)
	i := 0
	for g, f := range b.gestes(t) {
		i++
		s := b.scene(t, "lea"+string(rune('a'+i)))
		if err := f(b.session(t, s.site)); !errors.Is(err, ErrAttente) || !b.ouverte(s.app) {
			t.Fatal(g, "une preuve :", err)
		}
		if err := f(b.geste(t, s.site)); err != nil {
			// la session du site a aussi prouvé la clé en s'ouvrant : deux preuves fraîches
			t.Fatal(g, "deux preuves :", err)
		}
		s = b.scene(t, "zoe"+string(rune('a'+i)))
		if _, err := b.db.Exec(`UPDATE appareils SET coupe=1 WHERE h=?`, s.h[:]); err != nil {
			t.Fatal(err)
		}
		if err := f(b.session(t, s.site)); err != nil {
			t.Fatal(g, "sans téléphone :", err)
		}
	}
}

// Une preuve ne passe jamais pour deux : passkey seule, clé seule, l'une des deux périmée, passkey ajoutée ou clé
// renouvelée depuis le site avec l'autre seule, clé marquée à changer.
func TestUnePreuveNEnVautPasDeux(t *testing.T) {
	b := nouveauBanc(t)
	s := b.scene(t, "lea")
	sienne := b.credsDe(t, s.h)[0]
	attend := func(nom string, oui bool) {
		t.Helper()
		et, err := b.s.Etat(b.session(t, s.site))
		if err != nil || et.Attend != oui {
			t.Fatal(nom, ":", et.Attend, err)
		}
	}
	attend("clé seule", true)
	b.s.rendreRecente(b.session(t, s.site), nil)
	attend("geste sans passkey", true)
	b.s.rendreRecente(b.session(t, s.site), sienne)
	attend("les deux", false)
	b.clk.Add(dureePreuve)
	attend("périmées", true)
	b.s.rendreRecente(b.session(t, s.site), sienne)
	attend("passkey seule", true)
	b.s.prouverCle(b.session(t, s.site))
	attend("les deux", false)

	derivee := passkeyTest()
	derivee.Seule = true
	if err := b.s.tx(func(tx *sql.Tx) error { return insererPasskeyTx(tx, s.h, derivee, b.clk.Now()) }); err != nil {
		t.Fatal(err)
	}
	b.deux(t, s.site, derivee.CredID)
	attend("passkey ajoutée par la clé seule", true)
	for cle, oui := range map[int]bool{0: false, cleAChanger: true, cleSeule: true} {
		if _, err := b.db.Exec(`UPDATE comptes SET cle=? WHERE h=?`, cle, s.h[:]); err != nil {
			t.Fatal(err)
		}
		b.deux(t, s.site, sienne)
		attend("clé marquée", oui)
	}
}

// Le parcours entier du voleur : clé de récupération, 24 h sans réponse, passkey ajoutée, puis geste avec elle : elle ne
// compte pas ; et l'inverse, clé renouvelée avec une passkey seule.
func TestPreuveObtenueParLAutre(t *testing.T) {
	b := nouveauBanc(t)
	s := b.scene(t, "lea")
	b.demander(t, s.site, GesteAjout)
	b.clk.Add(dureeAttente + time.Minute)
	b.echeances(t)
	site, err := b.recupSite(t, s.h, s.aR)
	if err != nil {
		t.Fatal(err)
	}
	p := passkeyTest()
	if err := b.s.txGrave(b.session(t, site.Jeton), GesteAjout, nil, func(tx *sql.Tx, seule bool) error {
		p.Seule = seule
		return insererPasskeyTx(tx, s.h, p, b.clk.Now())
	}); err != nil {
		t.Fatal(err)
	}
	if b.attente(t, site.Jeton) != nil {
		t.Fatal("accord encore là")
	}
	c := b.deux(t, site.Jeton, p.CredID)
	if err := b.s.FermerTelephone(c, false); !errors.Is(err, ErrAttente) {
		t.Fatal("passkey du voleur comptée :", err)
	}
	b.demander(t, site.Jeton, GesteCle)
	b.clk.Add(dureeAttente + time.Minute)
	if site, err = b.s.ouvrir(s.h, entree{cred: b.credsDe(t, s.h)[0], site: true}, b.clk.Now()); err != nil {
		t.Fatal(err)
	}
	if err := b.s.RecupRenouveler(b.session(t, site.Jeton), alea32(), [60]byte{}); err != nil {
		t.Fatal(err)
	}
	c = b.deux(t, site.Jeton, b.credsDe(t, s.h)[0])
	if err := b.s.FermerTelephone(c, false); !errors.Is(err, ErrAttente) {
		t.Fatal("clé du voleur comptée :", err)
	}
}

// Réponse perdue : la même nouvelle clé renvoyée est acceptée sans rien refaire, l'accord ayant déjà servi ; celle d'un
// autre compte est toujours refusée.
func TestRecupRenouvelerRenvoi(t *testing.T) {
	b := nouveauBanc(t)
	s := b.scene(t, "lea")
	b.demander(t, s.site, GesteCle)
	b.clk.Add(dureeAttente + time.Minute)
	site, err := b.recupSite(t, s.h, s.aR)
	if err != nil {
		t.Fatal(err)
	}
	c, vr, env := b.session(t, site.Jeton), alea32(), [60]byte{1}
	for i := range 2 {
		if err := b.s.RecupRenouveler(c, vr, env); err != nil {
			t.Fatal(i, err)
		}
	}
	if err := b.s.RecupRenouveler(c, alea32(), env); !errors.Is(err, ErrAttente) {
		t.Fatal("autre clé sans accord :", err)
	}
	autre := b.scene(t, "leo")
	if err := b.s.RecupRenouveler(b.session(t, autre.app), vr, env); !errors.Is(err, ErrRequete) {
		t.Fatal("clé d'un autre compte :", err)
	}
	c.Recente = false
	if err := b.s.RecupRenouveler(c, vr, env); !errors.Is(err, ErrRecent) {
		t.Fatal(err)
	}
}

// Sans réponse : rien ne bouge avant l'échéance ; après, session de l'app fermée et ordre d'effacer, servi sans limite
// de durée à ce téléphone jusqu'à ce qu'il réponde qu'il l'a fait ; le site ouvert depuis n'importe quel navigateur
// connecte alors un autre téléphone sans attendre.
func TestTelephoneSansReponse(t *testing.T) {
	b := nouveauBanc(t)
	s := b.scene(t, "lea")
	a := b.demander(t, s.site, GesteTelephone)
	if d := time.Unix(a.Fin, 0).Sub(b.clk.Now()); d < dureeAttente || d > dureeAttente+time.Minute {
		t.Fatal(d)
	}
	if x := b.attente(t, s.app); x == nil || *x != a {
		t.Fatalf("le téléphone ne voit pas la demande : %+v", x)
	}
	b.clk.Add(dureeAttente - time.Minute)
	b.echeances(t)
	if !b.ouverte(s.app) {
		t.Fatal("fermé avant l'échéance")
	}
	b.clk.Add(2 * time.Minute)
	b.echeances(t)
	if !b.aEffacer(s.app) {
		t.Fatal("pas d'ordre d'effacer")
	}
	for range 13 { // deux échéances de session, un redémarrage
		b.clk.Add(30 * 24 * time.Hour)
	}
	b.relancer(t)
	if !b.aEffacer(s.app) {
		t.Fatal("ordre perdu")
	}
	site, err := b.recupSite(t, s.h, s.aR)
	if err != nil {
		t.Fatal(err)
	}
	if et, err := b.s.Etat(b.session(t, site.Jeton)); err != nil || et.Attente != nil || et.Attend || et.Telephone != "" {
		t.Fatalf("%+v %v", et, err)
	}
	_, err = b.recupAvec(t, s.h, s.aR, nouvelAppareil())
	j := codeDemande(t, err)
	code, _, err := b.s.CodeTelephone(b.session(t, site.Jeton))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := b.s.OuvrirParCode(j, code); err != nil {
		t.Fatal(err)
	}
	if !b.aEffacer(s.app) {
		t.Fatal("ordre perdu quand un autre téléphone entre")
	}
	if err := b.s.EffacementFait(s.app); err != nil || b.aEffacer(s.app) || b.ouverte(s.app) {
		t.Fatal("ordre encore donné :", err)
	}
}

// Suppression du compte sans réponse : à l'échéance, le compte est effacé et le téléphone reçoit l'ordre.
func TestSuppressionSansReponse(t *testing.T) {
	b := nouveauBanc(t)
	s := b.scene(t, "lea")
	b.demander(t, s.site, GesteSupprimer)
	b.clk.Add(dureeAttente + time.Minute)
	b.echeances(t)
	if b.nComptes(t) != 0 || !b.aEffacer(s.app) || b.ouverte(s.site) {
		t.Fatal("compte encore là, ou téléphone sans ordre")
	}
	b.exigerNote(t, s.h)
}

// Accepter : tout de suite. Refuser : rien n'est fait, le site se ferme, et la clé de récupération est à changer si c'est
// elle qui a demandé.
func TestRepondre(t *testing.T) {
	b := nouveauBanc(t)
	for _, g := range []Geste{GesteTelephone, GesteSupprimer, GesteCode} {
		s := b.scene(t, "lea"+string(rune('a'+g)))
		a := b.demander(t, s.site, g)
		if err := b.s.Repondre(b.session(t, s.app), a, true); !errors.Is(err, ErrRecent) {
			t.Fatal("sans geste de passkey :", err)
		}
		if err := b.s.Repondre(b.geste(t, s.site), a, true); !errors.Is(err, ErrSorte) {
			t.Fatal("depuis le site :", err)
		}
		vieille := a
		vieille.Geste = GesteRetrait
		if err := b.s.Repondre(b.geste(t, s.app), vieille, true); !errors.Is(err, ErrEtape) {
			t.Fatal("autre demande que celle affichée :", err)
		}
		if err := b.s.Repondre(b.geste(t, s.app), a, true); err != nil {
			t.Fatal(err)
		}
		switch g {
		case GesteTelephone, GesteSupprimer:
			if !b.aEffacer(s.app) || b.ouverte(s.site) != (g == GesteTelephone) {
				t.Fatal(g, "pas exécuté")
			}
		default:
			if x := b.attente(t, s.site); x == nil || !x.Accord {
				t.Fatalf("pas accordé : %+v", x)
			}
			b.code(t, s.site)
		}
	}
	for _, parCle := range []bool{true, false} {
		s := b.scene(t, map[bool]string{true: "zoe", false: "max"}[parCle])
		if !parCle {
			o, err := b.s.ouvrir(s.h, entree{cred: b.credsDe(t, s.h)[0], site: true}, b.clk.Now())
			if err != nil {
				t.Fatal(err)
			}
			s.site = o.Jeton
		}
		a := b.demander(t, s.site, GesteCle)
		if err := b.s.Repondre(b.geste(t, s.app), a, false); err != nil {
			t.Fatal(err)
		}
		et, err := b.s.Etat(b.session(t, s.app))
		if err != nil || b.ouverte(s.site) || et.Attente != nil || et.CleAChanger != parCle {
			t.Fatalf("refus : %+v %v", et, err)
		}
		if err := b.s.RecupRenouveler(b.session(t, s.app), alea32(), [60]byte{}); err != nil {
			t.Fatal(err)
		}
		if et, err := b.s.Etat(b.session(t, s.app)); err != nil || et.CleAChanger {
			t.Fatal("clé changée, encore marquée :", err)
		}
	}
}

// Une seule demande à la fois ; la même redemandée est la même ; annulée, elle disparaît ; DemandesParJour par preuve.
func TestUneSeuleDemande(t *testing.T) {
	b := nouveauBanc(t)
	s := b.scene(t, "lea")
	a := b.demander(t, s.site, GesteTelephone)
	b.clk.Add(time.Minute)
	if x := b.demander(t, s.site, GesteTelephone); x != a {
		t.Fatal("échéance repoussée ou rapprochée")
	}
	if _, err := b.s.Demander(b.session(t, s.site), GesteCode, nil); !errors.Is(err, ErrDemande) {
		t.Fatal("deux demandes :", err)
	}
	if _, err := b.s.Demander(b.session(t, s.app), GesteCode, nil); !errors.Is(err, ErrSorte) {
		t.Fatal("depuis l'app :", err)
	}
	if err := b.s.Annuler(b.session(t, s.app)); !errors.Is(err, ErrSorte) {
		t.Fatal(err)
	}
	if err := b.s.Annuler(b.session(t, s.site)); err != nil || b.attente(t, s.app) != nil {
		t.Fatal(err)
	}
	refuser := func() {
		t.Helper()
		a := b.demander(t, s.site, GesteCode)
		if err := b.s.Repondre(b.geste(t, s.app), a, false); err != nil {
			t.Fatal(err)
		}
		site, err := b.recupSite(t, s.h, s.aR)
		if err != nil {
			t.Fatal(err)
		}
		s.site = site.Jeton
	}
	refuser()
	refuser()
	var lim ErrLimit
	if _, err := b.s.Demander(b.session(t, s.site), GesteCode, nil); !errors.As(err, &lim) {
		t.Fatal("quatrième demande du jour :", err)
	}
	o, err := b.s.ouvrir(s.h, entree{cred: b.credsDe(t, s.h)[0], site: true}, b.clk.Now())
	if err != nil {
		t.Fatal(err)
	}
	b.demander(t, o.Jeton, GesteCode) // autre preuve
}

// Accord inutilisé : perdu 24 h après l'échéance. Demande et sessions partent avec le compte et le bannissement.
func TestAccordPerdu(t *testing.T) {
	b := nouveauBanc(t)
	s := b.scene(t, "lea")
	b.demander(t, s.site, GesteCle)
	b.clk.Add(2*dureeAttente + 2*time.Minute)
	site, err := b.recupSite(t, s.h, s.aR)
	if err != nil {
		t.Fatal(err)
	}
	if err := b.s.RecupRenouveler(b.session(t, site.Jeton), alea32(), [60]byte{}); !errors.Is(err, ErrAttente) {
		t.Fatal(err)
	}
	b.echeances(t)
	n := func() (n int) {
		if err := b.db.QueryRow(`SELECT count(*) FROM attentes`).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	if n() != 0 {
		t.Fatal("ligne gardée")
	}
	b.demander(t, site.Jeton, GesteSupprimer)
	b.ban(t, s.h, 6)
	if n() != 0 {
		t.Fatal("demande gardée pour un compte banni")
	}
}

func TestProuverLaCle(t *testing.T) {
	b := nouveauBanc(t)
	s := b.scene(t, "lea")
	o, err := b.s.ouvrir(s.h, entree{cred: b.credsDe(t, s.h)[0], site: true}, b.clk.Now())
	if err != nil {
		t.Fatal(err)
	}
	c, ip := b.session(t, o.Jeton), netip.MustParseAddr("2001:db8::9")
	if err := b.s.ReauthCle(ip, c, alea32()); !errors.Is(err, ErrIdentifiants) {
		t.Fatal("fausse clé :", err)
	}
	if et, _ := b.s.Etat(c); !et.Attend {
		t.Fatal("fausse clé comptée")
	}
	if err := b.s.ReauthCle(ip, c, s.aR); err != nil {
		t.Fatal(err)
	}
	if et, _ := b.s.Etat(c); et.Attend {
		t.Fatal("deux preuves, attente encore")
	}
	var lim ErrLimit
	for i := 2; ; i++ {
		if err := b.s.ReauthCle(ip, c, alea32()); errors.As(err, &lim) {
			if i != 10 {
				t.Fatal(i, "essais")
			}
			break
		}
	}
}

// Le téléphone apprend que le compte est supprimé (D42-236), par le site, à l'échéance ou par lui-même (il a pu
// s'arrêter avant d'avoir prévenu ses contacts), et par aucune autre fin de session ; l'ordre tombe une fois fait.
func TestTelephoneApprendLaSuppression(t *testing.T) {
	for nom, x := range map[string]struct {
		f    func(b *banc, t *testing.T, h [16]byte, app [32]byte) error
		veut error
	}{
		"site": {func(b *banc, t *testing.T, h [16]byte, _ [32]byte) error {
			return b.s.supprimer(h, func(*sql.Tx) error { return nil })
		}, ErrSupprime},
		"app": {func(b *banc, t *testing.T, _ [16]byte, app [32]byte) error { return b.s.Supprimer(b.session(t, app)) }, ErrSupprime},
		"déconnecté": {func(b *banc, t *testing.T, h [16]byte, _ [32]byte) error {
			return b.s.couper(h, func(*sql.Tx) error { return nil })
		}, ErrEffacer},
		"déconnecté puis supprimé": {func(b *banc, t *testing.T, h [16]byte, _ [32]byte) error {
			rien := func(*sql.Tx) error { return nil }
			return errors.Join(b.s.couper(h, rien), b.s.supprimer(h, rien))
		}, ErrEffacer},
		"banni": {func(b *banc, t *testing.T, h [16]byte, _ [32]byte) error { b.ban(t, h, 6); return nil }, ErrSession},
	} {
		t.Run(nom, func(t *testing.T) {
			b := nouveauBanc(t)
			h, _, _ := b.inscrire(t, "lea")
			app, err := b.recupAvec(t, h, alea32(), nouvelAppareil())
			if err != nil {
				t.Fatal(err)
			}
			if err := x.f(b, t, h, app.Jeton); err != nil {
				t.Fatal(err)
			}
			if _, err := b.s.Session(app.Jeton); !errors.Is(err, x.veut) {
				t.Fatal(err)
			}
			if err := b.s.EffacementFait(app.Jeton); err != nil {
				t.Fatal(err)
			}
			if _, err := b.s.Session(app.Jeton); !errors.Is(err, ErrSession) {
				t.Fatal("ordre gardé :", err)
			}
		})
	}
}

// Suppression demandée depuis le site, téléphone éteint tout du long : le serveur supprime à 24 h. Rallumé des semaines
// plus tard, sa session finie et le serveur relancé, le téléphone l'apprend encore, jusqu'à ce qu'il dise avoir fini.
func TestTelephoneRallumeApresLaSuppression(t *testing.T) {
	b := nouveauBanc(t)
	s := b.scene(t, "lea")
	b.demander(t, s.site, GesteSupprimer)
	b.clk.Add(24*time.Hour + time.Minute)
	b.echeances(t)
	if n := b.nComptes(t); n != 0 {
		t.Fatal(n, "comptes")
	}
	for range 60 {
		b.clk.Add(24 * time.Hour)
		if _, err := b.s.Effacer(b.clk.Now()); err != nil {
			t.Fatal(err)
		}
	}
	b.relancer(t)
	for range 2 {
		if _, err := b.s.Session(s.app); !errors.Is(err, ErrSupprime) {
			t.Fatal(err)
		}
	}
	if err := b.s.EffacementFait(s.app); err != nil {
		t.Fatal(err)
	}
	if _, err := b.s.Session(s.app); !errors.Is(err, ErrSession) {
		t.Fatal(err)
	}
}

// « Ce compte n'existe plus » : dit au seul téléphone d'un compte effacé faute d'usage, jusqu'à ce qu'il l'acquitte. Ni un
// compte banni, ni un téléphone remplacé, ni une session échue, ni un jeton inconnu, ni une base rétablie n'y mènent.
func TestDisparu(t *testing.T) {
	b := nouveauBanc(t)
	s, banni, autre := b.scene(t, "lea"), b.scene(t, "bob"), b.scene(t, "zoe")
	b.ban(t, banni.h, 6)
	exiger := func(quand string, jeton [32]byte, veut error) {
		t.Helper()
		if _, err := b.s.Session(jeton); !errors.Is(err, veut) {
			t.Fatal(quand, ":", err, ", attendu", veut)
		}
	}
	b.clk.Add(8 * 24 * time.Hour)
	if _, err := b.s.Effacer(b.clk.Now()); err != nil {
		t.Fatal(err)
	}
	exiger("banni puis effacé", banni.app, ErrSession)
	b.clk.Add(12 * 30 * 24 * time.Hour)
	b.db.Exec(`UPDATE comptes SET vu_mois=? WHERE h=?`, moisDe(b.clk.Now()), autre.h[:])
	b.clk.Add(75 * 24 * time.Hour)
	exiger("session échue", autre.site, ErrSession)
	exiger("jeton inconnu", alea32(), ErrSession)
	if n, err := b.s.Effacer(b.clk.Now()); err != nil || n != 1 {
		t.Fatal(n, err)
	}
	for range 2 {
		exiger("effacé faute d'usage", s.app, ErrDisparu)
	}
	exiger("son navigateur", s.site, ErrSession)
	exiger("compte encore là", autre.app, ErrSession)
	if err := PrendreLot(b.db, b.db, b.s.Partie(s.app)); !errors.Is(err, ErrSupprime) {
		t.Fatal("laissez-passer :", err)
	}
	if err := b.s.EffacementFait(s.app); err != nil {
		t.Fatal(err)
	}
	exiger("acquitté", s.app, ErrSession)
}
