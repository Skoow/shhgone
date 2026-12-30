package compte

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"errors"
	"fmt"
	"net/netip"
	"sync"
	"testing"
	"time"
)

// recupAvec : clé de récupération du compte h, tapée sur le téléphone a.
func (b *banc) recupAvec(t testing.TB, h [16]byte, aR [32]byte, a appareilTest) (Ouverture, error) {
	t.Helper()
	var defi [32]byte
	rand.Read(defi[:])
	x := a.signer(defi)
	return b.recupPar(t, h, aR, OptionsSession{}, &x, defi)
}

// recupSite : la même, dans un navigateur.
func (b *banc) recupSite(t testing.TB, h [16]byte, aR [32]byte) (Ouverture, error) {
	t.Helper()
	return b.recupPar(t, h, aR, OptionsSession{Site: true}, nil, [32]byte{})
}

func (b *banc) recupPar(t testing.TB, h [16]byte, aR [32]byte, o OptionsSession, a *Appareil, defi [32]byte) (Ouverture, error) {
	t.Helper()
	vr := sha256.Sum256(aR[:])
	if _, err := b.db.Exec(`UPDATE comptes SET v_r=? WHERE h=?`, vr[:], h[:]); err != nil {
		t.Fatal(err)
	}
	ipTest++
	return b.s.Recup(netip.AddrFrom4([4]byte{198, 51, byte(ipTest >> 8), byte(ipTest)}), aR, o, a, defi)
}

// recupConnu : recupAvec, sur un téléphone d'abord devenu celui du compte.
func (b *banc) recupConnu(t testing.TB, h [16]byte, aR [32]byte, a appareilTest) (Ouverture, error) {
	t.Helper()
	if err := b.s.tx(func(tx *sql.Tx) error { return entrerTx(tx, h, a.e(), b.clk.Now()) }); err != nil {
		t.Fatal(err)
	}
	return b.recupAvec(t, h, aR, a)
}

var ipTest int // une adresse par essai : la limite des essais de clé ne compte pas ici

func codeDemande(t testing.TB, err error) [32]byte {
	t.Helper()
	var cd ErrCodeDemande
	if !errors.As(err, &cd) || cd.Jeton == ([32]byte{}) {
		t.Fatalf("attendu un code demandé : %v", err)
	}
	return cd.Jeton
}

func (b *banc) code(t testing.TB, jeton [32]byte) string {
	t.Helper()
	c := b.session(t, jeton)
	if c.Site {
		c = b.deux(t, jeton, b.credsDe(t, c.H)[0])
	}
	code, fin, err := b.s.CodeTelephone(c)
	if err != nil || len(code) != 8 || fin != b.clk.Now().Add(dureeCode).Unix() {
		t.Fatalf("code %q, fin %d : %v", code, fin, err)
	}
	return code
}

func (b *banc) ouverte(jeton [32]byte) bool {
	_, err := b.s.Session(jeton)
	return err == nil
}

// Une app et un site ensemble ; chacune remplace la précédente de sa sorte, jamais l'autre.
func TestDeuxSessions(t *testing.T) {
	b := nouveauBanc(t)
	h, _, _ := b.inscrire(t, "lea")
	aR, A := alea32(), nouvelAppareil()
	app, err := b.recupConnu(t, h, aR, A)
	if err != nil {
		t.Fatal(err)
	}
	site, err := b.recupSite(t, h, aR)
	if err != nil {
		t.Fatal(err)
	}
	if !b.ouverte(app.Jeton) || !b.ouverte(site.Jeton) || !b.session(t, site.Jeton).Site || b.session(t, app.Jeton).Site {
		t.Fatal("app et site pas ouverts ensemble")
	}
	site2, err := b.recupSite(t, h, aR)
	if err != nil || b.ouverte(site.Jeton) || !b.ouverte(app.Jeton) {
		t.Fatal("nouvelle session du site :", err)
	}
	app2, err := b.recupAvec(t, h, aR, A)
	if err != nil || b.ouverte(app.Jeton) || !b.ouverte(site2.Jeton) || !b.ouverte(app2.Jeton) {
		t.Fatal("nouvelle session de l'app :", err)
	}
	if _, err := b.db.Exec(`INSERT INTO sessions SELECT randomblob(32), h, cree_mois, expire_jour, persistante, cred, site FROM sessions`); err == nil {
		t.Fatal("la base accepte une troisième session")
	}
}

// Même téléphone : pas de code. Autre téléphone : code ; il entre et ferme l'ancien, qui doit alors un code à son
// tour. Code à usage unique.
func TestAutreTelephone(t *testing.T) {
	b := nouveauBanc(t)
	h, _, _ := b.inscrire(t, "lea")
	aR, A, B := alea32(), nouvelAppareil(), nouvelAppareil()
	oa, err := b.recupAvec(t, h, aR, A) // premier téléphone
	if err != nil {
		t.Fatal(err)
	}
	if oa, err = b.recupAvec(t, h, aR, A); err != nil {
		t.Fatal("même téléphone :", err)
	}
	_, err = b.recupAvec(t, h, aR, B)
	j := codeDemande(t, err)
	if !b.ouverte(oa.Jeton) || b.nSessions(t) != 1 {
		t.Fatal("la demande d'un code a changé les sessions")
	}
	code := b.code(t, oa.Jeton) // donné par l'ancien téléphone
	ob, err := b.s.OuvrirParCode(j, code)
	if err != nil || ob.H != h || len(ob.EnvR) != 60 || len(ob.BlobPrive) == 0 {
		t.Fatal("entrée par le code :", err)
	}
	if b.ouverte(oa.Jeton) || !b.ouverte(ob.Jeton) || b.nSessions(t) != 1 {
		t.Fatal("deux téléphones, ou aucun")
	}
	if _, err := b.s.OuvrirParCode(j, code); !errors.Is(err, ErrEtape) {
		t.Fatal("connexion rejouée :", err)
	}
	_, err = b.recupAvec(t, h, aR, A)
	if _, err := b.s.OuvrirParCode(codeDemande(t, err), code); !errors.Is(err, ErrCode) {
		t.Fatal("code rejoué :", err)
	}
	if ob, err = b.recupAvec(t, h, aR, B); err != nil {
		t.Fatal("le nouveau téléphone doit un code :", err)
	}
}

// Changement de téléphone par une passkey : mêmes règles, et la réponse porte la passkey et ses enveloppes.
func TestAutreTelephoneParPasskey(t *testing.T) {
	b := nouveauBanc(t)
	h, _, _ := b.inscrire(t, "lea")
	A, B := nouvelAppareil(), nouvelAppareil()
	cred := b.credsDe(t, h)[0]
	oa, err := b.s.ouvrir(h, entree{cred: cred, e: A.e()}, b.clk.Now())
	if err != nil {
		t.Fatal(err)
	}
	_, err = b.s.ouvrir(h, entree{cred: cred, e: B.e()}, b.clk.Now())
	j := codeDemande(t, err)
	ob, err := b.s.OuvrirParCode(j, b.code(t, oa.Jeton))
	if err != nil || string(ob.CredID) != string(cred) || ob.EnvR != nil || ob.Enveloppes == nil || b.ouverte(oa.Jeton) {
		t.Fatalf("%+v %v", ob.CredID, err)
	}
}

// Deux connexions à la fois : du même téléphone, de deux navigateurs, de deux téléphones avec le même code. Une
// seule session de chaque sorte à la fin, et une seule des deux entrées par le code.
func TestConnexionsSimultanees(t *testing.T) {
	b := nouveauBanc(t)
	h, _, _ := b.inscrire(t, "lea")
	cred := b.credsDe(t, h)[0]
	A := nouvelAppareil()
	ensemble := func(n int, f func(i int) (Ouverture, error)) (vivantes, reussies int) {
		var w sync.WaitGroup
		os, es := make([]Ouverture, n), make([]error, n)
		for i := range n {
			w.Go(func() { os[i], es[i] = f(i) })
		}
		w.Wait()
		for i := range n {
			if es[i] == nil {
				reussies++
				if b.ouverte(os[i].Jeton) {
					vivantes++
				}
			}
		}
		return vivantes, reussies
	}
	for _, en := range []entree{{cred: cred, e: A.e()}, {cred: cred, o: OptionsSession{Site: true}}} {
		if v, r := ensemble(8, func(int) (Ouverture, error) { return b.s.ouvrir(h, en, b.clk.Now()) }); v != 1 || r != 8 {
			t.Fatalf("site %v : %d vivantes, %d réussies", en.o.Site, v, r)
		}
	}
	for range 20 {
		var js [2][32]byte
		for i := range js {
			_, err := b.s.ouvrir(h, entree{cred: cred, e: nouvelAppareil().e()}, b.clk.Now())
			js[i] = codeDemande(t, err)
		}
		site, err := b.s.ouvrir(h, entree{cred: cred, o: OptionsSession{Site: true}}, b.clk.Now())
		if err != nil {
			t.Fatal(err)
		}
		code := b.code(t, site.Jeton)
		if v, r := ensemble(2, func(i int) (Ouverture, error) { return b.s.OuvrirParCode(js[i], code) }); v != 1 || r != 1 {
			t.Fatalf("deux téléphones, un code : %d vivantes, %d réussies", v, r)
		}
		if n := b.nSessions(t); n != 2 {
			t.Fatal(n, "sessions")
		}
		b.clk.Add(24 * time.Hour) // codes du jour
	}
}

// Déconnecté depuis le site : session fermée, et le même téléphone doit un code pour revenir. Plus aucun
// appareil : le site s'ouvre dans n'importe quel navigateur avec la clé de récupération, donne le code, et le téléphone entre.
func TestDeconnecterLeTelephone(t *testing.T) {
	b := nouveauBanc(t)
	h, _, _ := b.inscrire(t, "lea")
	aR, A := alea32(), nouvelAppareil()
	app, err := b.recupConnu(t, h, aR, A)
	if err != nil {
		t.Fatal(err)
	}
	if err := b.s.FermerTelephone(b.session(t, app.Jeton), false); !errors.Is(err, ErrSorte) {
		t.Fatal("depuis l'app :", err)
	}
	site, err := b.recupSite(t, h, aR)
	if err != nil {
		t.Fatal(err)
	}
	c := b.session(t, site.Jeton)
	if et, err := b.s.Etat(c); err != nil || et.Telephone != b.clk.Now().UTC().Format("2006-01") || et.Site == "" || et.PasskeyTelephone != "" {
		t.Fatalf("état : %+v %v", et, err)
	}
	b.clk.Add(dureeRecente)
	for nom, f := range map[string]func(Courante) error{
		"fermer": func(c Courante) error { return b.s.FermerTelephone(c, false) },
		"code":   func(c Courante) error { _, _, err := b.s.CodeTelephone(c); return err },
	} {
		if err := f(b.session(t, site.Jeton)); !errors.Is(err, ErrRecent) {
			t.Fatal(nom, "sans session récente :", err)
		}
	}
	if !b.ouverte(app.Jeton) {
		t.Fatal("fermée sans session récente")
	}
	if err := b.s.FermerTelephone(b.deux(t, site.Jeton, b.credsDe(t, h)[0]), false); err != nil {
		t.Fatal(err)
	}
	if b.ouverte(app.Jeton) || !b.ouverte(site.Jeton) {
		t.Fatal("la mauvaise session est fermée")
	}
	if et, err := b.s.Etat(b.session(t, site.Jeton)); err != nil || et.Telephone != "" {
		t.Fatalf("état : %+v %v", et, err)
	}
	_, err = b.recupAvec(t, h, aR, A)
	codeDemande(t, err)
	if err := b.s.Deconnexion(b.session(t, site.Jeton)); err != nil {
		t.Fatal(err)
	}
	// Aucun appareil : navigateur jamais vu.
	_, err = b.recupAvec(t, h, aR, A)
	j := codeDemande(t, err)
	if site, err = b.recupSite(t, h, aR); err != nil {
		t.Fatal(err)
	}
	o, err := b.s.OuvrirParCode(j, b.code(t, site.Jeton))
	if err != nil || !b.ouverte(o.Jeton) || !b.ouverte(site.Jeton) {
		t.Fatal("enfermé dehors :", err)
	}
	if _, err := b.recupAvec(t, h, aR, A); err != nil {
		t.Fatal("revenu, il doit encore un code :", err)
	}
}

// Code faux, expiré, remplacé, jamais donné : même réponse ; essaisCode essais ; CodesParJour codes par jour.
func TestCodeBorne(t *testing.T) {
	b := nouveauBanc(t)
	h, _, _ := b.inscrire(t, "lea")
	aR, A := alea32(), nouvelAppareil()
	oa, err := b.recupConnu(t, h, aR, A)
	if err != nil {
		t.Fatal(err)
	}
	_, err = b.recupAvec(t, h, aR, nouvelAppareil())
	j := codeDemande(t, err)
	refuse := func(nom, code string) {
		t.Helper()
		if _, err := b.s.OuvrirParCode(j, code); err != ErrCode {
			t.Fatalf("%s : %v", nom, err)
		}
	}
	faux := func(code string) string { return fmt.Sprintf("%c%s", '0'+(code[0]-'0'+1)%10, code[1:]) }
	refuse("jamais donné", "00000000")
	refuse("vide", "")
	vieux := b.code(t, oa.Jeton)
	neuf := b.code(t, oa.Jeton)
	if vieux != neuf {
		refuse("remplacé", vieux)
	}
	neuf = b.code(t, oa.Jeton)
	for range essaisCode {
		refuse("faux", faux(neuf))
	}
	refuse("juste après trop d'essais", neuf)
	neuf = b.code(t, oa.Jeton)
	b.clk.Add(dureeCode)
	refuse("expiré", neuf)
	if len(b.s.codes) != 0 {
		t.Fatal(len(b.s.codes), "codes gardés")
	}
	b.s.rendreRecente(b.session(t, oa.Jeton), nil)
	var lim ErrLimit
	for i := 4; ; i++ {
		if _, _, err := b.s.CodeTelephone(b.session(t, oa.Jeton)); errors.As(err, &lim) {
			if i != 20 {
				t.Fatal(i, "codes donnés")
			}
			break
		} else if err != nil {
			t.Fatal(err)
		}
	}
	b.clk.Add(dureeEtape)
	if _, err := b.s.OuvrirParCode(j, neuf); !errors.Is(err, ErrEtape) {
		t.Fatal("connexion échue :", err)
	}
}

// Une connexion qui attend son code ne survit pas au bannissement, à la suppression, à la passkey retirée ni à
// la clé de récupération renouvelée.
func TestCodeApresPreuveRetiree(t *testing.T) {
	for nom, retirer := range map[string]func(b *banc, t *testing.T, h [16]byte, c Courante, p Passkey) error{
		"banni":    func(b *banc, t *testing.T, h [16]byte, c Courante, p Passkey) error { b.ban(t, h, 6); return nil },
		"supprimé": func(b *banc, t *testing.T, h [16]byte, c Courante, p Passkey) error { return b.s.Supprimer(c) },
		"passkey": func(b *banc, t *testing.T, h [16]byte, c Courante, p Passkey) error {
			return b.s.PasskeysRetirer(c, p.CredID)
		},
		"clé": func(b *banc, t *testing.T, h [16]byte, c Courante, p Passkey) error {
			return b.s.RecupRenouveler(c, alea32(), [60]byte{})
		},
	} {
		t.Run(nom, func(t *testing.T) {
			b := nouveauBanc(t)
			h, _, _ := b.inscrire(t, "lea")
			aR, p := alea32(), passkeyTest()
			if err := b.s.tx(func(tx *sql.Tx) error { return insererPasskeyTx(tx, h, p, b.clk.Now()) }); err != nil {
				t.Fatal(err)
			}
			if _, err := b.recupConnu(t, h, aR, nouvelAppareil()); err != nil {
				t.Fatal(err)
			}
			site, err := b.recupSite(t, h, aR)
			if err != nil {
				t.Fatal(err)
			}
			vr := sha256.Sum256(aR[:])
			en := entree{cred: p.CredID, e: nouvelAppareil().e()}
			if nom == "clé" {
				en.cred, en.vr = nil, vr[:]
			}
			_, err = b.s.ouvrir(h, en, b.clk.Now())
			j := codeDemande(t, err)
			code := b.code(t, site.Jeton)
			if err := retirer(b, t, h, b.deux(t, site.Jeton, b.credsDe(t, h)[0]), p); err != nil {
				t.Fatal(err)
			}
			if o, err := b.s.OuvrirParCode(j, code); err == nil || b.ouverte(o.Jeton) {
				t.Fatal("entré avec une preuve retirée")
			}
		})
	}
}

// Passkey du téléphone volé retirée dans le même geste : sans la clé de récupération, seulement si une autre reste et
// si le site n'en dépend pas ; sinon rien ne change (avec elle : TestDeconnecterAvecLaSeulePasskey).
func TestDeconnecterEtRetirerLaPasskey(t *testing.T) {
	b := nouveauBanc(t)
	h, _, _ := b.inscrire(t, "lea")
	sienne, volee := b.credsDe(t, h)[0], passkeyTest()
	site := func(cred []byte) Courante {
		t.Helper()
		o, err := b.s.ouvrir(h, entree{cred: cred, o: OptionsSession{Site: true}}, b.clk.Now())
		if err != nil {
			t.Fatal(err)
		}
		return b.session(t, o.Jeton)
	}
	refuse := func(c Courante, app [32]byte) {
		t.Helper()
		if _, err := b.s.Demander(c, GestePasskeyTelephone, nil); !errors.Is(err, ErrDerniere) || !b.ouverte(app) {
			t.Fatal(err)
		}
	}
	app, err := b.s.ouvrir(h, entree{cred: sienne, e: nouvelAppareil().e()}, b.clk.Now())
	if err != nil {
		t.Fatal(err)
	}
	refuse(site(sienne), app.Jeton) // la seule du compte
	if err := b.s.tx(func(tx *sql.Tx) error { return insererPasskeyTx(tx, h, volee, b.clk.Now()) }); err != nil {
		t.Fatal(err)
	}
	refuse(site(sienne), app.Jeton) // celle du site aussi
	b.s.garderCred(sha256.Sum256(app.Jeton[:]), volee.CredID)
	c := site(sienne)
	if et, err := b.s.Etat(c); err != nil || et.PasskeyTelephone == "" {
		t.Fatal("retrait pas proposé :", err)
	}
	b.s.prouverCle(c)
	if err := b.s.FermerTelephone(c, true); err != nil || b.ouverte(app.Jeton) {
		t.Fatal(err)
	}
	if cs := b.credsDe(t, h); len(cs) != 1 || string(cs[0]) != string(sienne) {
		t.Fatal(len(cs), "passkeys")
	}
	if _, err := b.s.ouvrir(h, entree{cred: volee.CredID, o: OptionsSession{Site: true}}, b.clk.Now()); !errors.Is(err, ErrIdentifiants) {
		t.Fatal("la passkey volée ouvre encore le site :", err)
	}
}

// L'app ferme le site ; bannir, supprimer ferment les deux.
func TestFermerLesDeux(t *testing.T) {
	b := nouveauBanc(t)
	for nom, f := range map[string]func(h [16]byte, app Courante) error{
		"bannir":    func(h [16]byte, app Courante) error { b.ban(t, h, 6); return nil },
		"supprimer": func(h [16]byte, app Courante) error { return b.s.Supprimer(app) },
		"site":      func(h [16]byte, app Courante) error { return b.s.FermerSite(app) },
	} {
		h, _, _ := b.inscrire(t, "lea"+nom[1:3])
		aR := alea32()
		app, err := b.recupAvec(t, h, aR, nouvelAppareil())
		if err != nil {
			t.Fatal(err)
		}
		site, err := b.recupSite(t, h, aR)
		if err != nil {
			t.Fatal(err)
		}
		if err := b.s.FermerSite(b.session(t, site.Jeton)); !errors.Is(err, ErrSorte) {
			t.Fatal("depuis le site :", err)
		}
		if err := f(h, b.session(t, app.Jeton)); err != nil {
			t.Fatal(err)
		}
		if b.ouverte(site.Jeton) || b.ouverte(app.Jeton) != (nom == "site") {
			t.Fatal(nom, ": sessions encore ouvertes")
		}
	}
}

// Secrets de la messagerie : jamais rendus au site à l'ouverture, jamais écrits par lui ; lus juste après un geste de
// passkey, qui ne suffit pas tant qu'un téléphone est relié : une passkey volée ne lit rien à son insu (§3.8).
func TestCoffrePriveFermeAuSite(t *testing.T) {
	b := nouveauBanc(t)
	h, _, _ := b.inscrire(t, "lea")
	aR := alea32()
	if _, err := b.recupConnu(t, h, aR, nouvelAppareil()); err != nil {
		t.Fatal(err)
	}
	o, err := b.recupSite(t, h, aR)
	if err != nil || o.BlobPrive != nil || o.GenPrive != 0 || len(o.BlobProfil) == 0 {
		t.Fatal("ouverture du site :", err)
	}
	c := b.session(t, o.Jeton)
	if _, _, err := b.s.LireCoffre(c, Prive); !c.Recente || !errors.Is(err, ErrRecent) {
		t.Fatal("lu sans geste :", err)
	}
	cred := b.credsDe(t, h)[0]
	vole := b.sitePasskey(t, h, cred)
	if _, _, err := b.s.LireCoffre(b.geste(t, vole), Prive); !errors.Is(err, ErrRecent) {
		t.Fatal("passkey seule, téléphone relié :", err)
	}
	if _, _, err := b.s.LireCoffre(b.deux(t, vole, cred), Prive); err != nil {
		t.Fatal("deux preuves :", err)
	}
	if _, err := b.db.Exec(`UPDATE appareils SET coupe=1 WHERE h=?`, h[:]); err != nil {
		t.Fatal(err)
	}
	o.Jeton = b.sitePasskey(t, h, cred)
	c = b.geste(t, o.Jeton)
	if _, _, err := b.s.LireCoffre(c, Prive); err != nil {
		t.Fatal("aucun téléphone relié :", err)
	}
	if _, err := b.s.EcrireCoffre(c, Prive, 1, coffreTest("SHH-ACCT1", 2, 4096)); !errors.Is(err, ErrSorte) {
		t.Fatal("écrit depuis le site :", err)
	}
	b.clk.Add(dureeGeste)
	if _, _, err := b.s.LireCoffre(b.session(t, o.Jeton), Prive); !errors.Is(err, ErrRecent) {
		t.Fatal("geste de plus de 2 min :", err)
	}
}

// Un code meurt avec la session qui l'a donné : l'ancien téléphone, déconnecté juste après en avoir demandé un, ne
// s'en sert pas pour revenir.
func TestCodeDUneSessionFermee(t *testing.T) {
	b := nouveauBanc(t)
	h, _, _ := b.inscrire(t, "lea")
	aR, A := alea32(), nouvelAppareil()
	app, err := b.recupConnu(t, h, aR, A)
	if err != nil {
		t.Fatal(err)
	}
	site, err := b.recupSite(t, h, aR)
	if err != nil {
		t.Fatal(err)
	}
	code := b.code(t, app.Jeton)
	if err := b.s.FermerTelephone(b.deux(t, site.Jeton, b.credsDe(t, h)[0]), false); err != nil {
		t.Fatal(err)
	}
	_, err = b.recupAvec(t, h, aR, A)
	j := codeDemande(t, err)
	if _, err := b.s.OuvrirParCode(j, code); err != ErrCode {
		t.Fatal("revenu avec son propre code :", err)
	}
	if _, err := b.s.OuvrirParCode(j, b.code(t, site.Jeton)); err != nil {
		t.Fatal("la connexion n'attend plus :", err)
	}
}

func TestSignatureDuTelephone(t *testing.T) {
	b := nouveauBanc(t)
	h, _, _ := b.inscrire(t, "lea")
	x := nouvelAppareil().signer([32]byte{})
	x.Sig[3] ^= 1
	for _, a := range []*Appareil{&x, nil} {
		if _, err := b.recupPar(t, h, alea32(), OptionsSession{}, a, [32]byte{}); !errors.Is(err, ErrRequete) {
			t.Fatal(err)
		}
	}
}
