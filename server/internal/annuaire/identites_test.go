package annuaire

import (
	"bytes"
	"context"
	"crypto/rand"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/compte"
)

// jetonIdentite : un jeton « identité » d'un compte neuf de pseudo p.
func (b *banc) jetonIdentite(t testing.TB, p string) []byte {
	t.Helper()
	return b.jetonsDe(t, b.compte(t, p), Identite, 1)[0]
}

// creer : identité ajoutée de pseudo p et de durée jours.
func (b *banc) creer(t testing.TB, p string, jours int, jeton []byte) (identite, Ecriture) {
	t.Helper()
	id := nouvelleIdentite().cleDu(uint32(b.clk.Now().Unix() / jourS))
	e := id.ecriture(p, Trouvable)
	if _, _, err := b.a.CreerIdentite(e, jours, jeton, nil); err != nil {
		t.Fatal(err)
	}
	return id, e
}

func (b *banc) trouve(t testing.TB, p string) bool {
	t.Helper()
	// Fenêtre posée sans jeton : aucun compte de plus que ceux de l'essai.
	var id [16]byte
	rand.Read(id[:])
	b.a.fenetres.ouvertes[id] = &fenetre{fin: b.clk.Now().Add(FenetreRecherche)}
	f, err := b.a.Rechercher([]byte(p), id)
	if err != nil {
		t.Fatal(err)
	}
	return f != nil
}

// Durées (conception 2026-12-25-identites §6) : fin = maintenant + 7 jours, fin_jour =
// premier minuit UTC qui la suit ou l'égale ; fixe : 430 jours, sans fin annoncée. Une ajoutée n'a
// aucun lien avec un compte.
func TestCreerIdentiteDurees(t *testing.T) {
	b := nouveauBanc(t)
	jour := b.clk.Now().Unix() / jourS * jourS
	for i, c := range []struct {
		jours   int
		jetable int
	}{{0, 0}, {7, 1}} {
		p := []string{"fixe", "velo"}[i]
		id := nouvelleIdentite()
		e := id.ecriture(p, Trouvable)
		entree, fin, err := b.a.CreerIdentite(e, c.jours, b.jetonIdentite(t, "compte"+p), nil)
		if err != nil {
			t.Fatal(p, err)
		}
		if want := b.a.sig.entree(e.Pseudo, e.IK, uint32(jour/jourS), c.jetable == 1); !bytes.Equal(entree, want) {
			t.Fatal(p, ": entrée signée")
		}
		exacte, finJour := b.clk.Now().Unix()+int64(c.jours)*jourS, jour+int64(c.jours+1)*jourS
		if c.jours == 0 {
			exacte, finJour = 0, jour+431*jourS
		}
		if fin != exacte {
			t.Fatal(p, ": fin", fin, exacte)
		}
		if n := b.compter(t, `SELECT count(*) FROM annuaire WHERE h IS NULL AND jetable=? AND efface_jour=? AND canon=?`,
			c.jetable, finJour, strings.ToLower(p)); n != 1 {
			t.Fatal(p, ": ligne")
		}
	}
	if got := finJour(jour, 7); got != jour+7*jourS {
		t.Fatal("créée à minuit :", got)
	}
	for _, j := range []int{-1, 1, 30, 430} {
		if _, _, err := b.a.CreerIdentite(nouvelleIdentite().ecriture("zoe", Trouvable), j, nil, nil); !errors.Is(err, ErrRequete) {
			t.Fatal("durée", j, ":", err)
		}
	}
}

// Jeton « identité » : un par compte et par jour, une seule création ; pseudo pris (compte,
// identité, réservé) ou boîte prise : rien n'est dépensé, le même jeton sert ensuite.
func TestCreerIdentiteJeton(t *testing.T) {
	b := nouveauBanc(t)
	h := b.compte(t, "lea")
	j := b.jetonsDe(t, h, Identite, 1)[0]
	reqs, _ := b.requetesJetons(t, Identite, 1)
	var lim compte.ErrLimit
	if _, err := b.a.EmettreJetons(context.Background(), b.courante(h), Lots{Identite - 1: reqs}); !errors.As(err, &lim) {
		t.Fatal("deuxième jeton du jour :", err)
	}
	creer := func(p string, j []byte) error {
		_, _, err := b.a.CreerIdentite(nouvelleIdentite().ecriture(p, Trouvable), 7, j, nil)
		return err
	}
	if err := creer("velo", b.jetonsDe(t, h, Demande, 1)[0]); !errors.Is(err, ErrJeton) {
		t.Fatal("jeton de demande :", err)
	}
	if err := creer("velo", nil); !errors.Is(err, ErrJeton) {
		t.Fatal("sans jeton :", err)
	}
	for _, p := range []string{"lea", "LEA", "admin"} {
		if err := creer(p, j); !errors.Is(err, compte.ErrPseudoPris) {
			t.Fatal(p, ":", err)
		}
	}
	_, prise, _ := b.inscrit(t, "bob", Trouvable, 1)
	id := nouvelleIdentite()
	e := id.dans(id.ecriture("velo", Trouvable), prise.SBoite)
	if _, _, err := b.a.CreerIdentite(e, 7, j, nil); !errors.Is(err, ErrBoitePrise) {
		t.Fatal("boîte d'un compte :", err)
	}
	if err := creer("velo", j); err != nil {
		t.Fatal("jeton non dépensé par les refus :", err)
	}
	if err := creer("lou", j); !errors.Is(err, ErrJeton) {
		t.Fatal("jeton rejoué :", err)
	}
	// Déjà dépensé, il n'apprend plus si un pseudo existe.
	if err := creer("lea", j); !errors.Is(err, ErrJeton) {
		t.Fatal("jeton rejoué, pseudo pris :", err)
	}
	if err := creer("velo", b.jetonIdentite(t, "zed")); !errors.Is(err, compte.ErrPseudoPris) {
		t.Fatal("pseudo d'une identité :", err)
	}
	b.clk.Add(24 * time.Hour)
	b.jetonsDe(t, h, Identite, 1)
}

// Réponse perdue : la même création rend l'entrée signée sans nouveau jeton, et n'allonge rien ;
// autre ik ou autre pseudo sur la même boîte : refus.
func TestCreerIdentiteRejouee(t *testing.T) {
	b := nouveauBanc(t)
	j := b.jetonIdentite(t, "lea")
	id, e := b.creer(t, "velo", 7, j)
	avant := b.compter(t, `SELECT efface_jour FROM annuaire WHERE h IS NULL`)
	b.clk.Add(20 * time.Hour) // 12 h → 8 h le lendemain
	entree, fin, err := b.a.CreerIdentite(e, 7, j, nil)
	if err != nil || len(entree) == 0 || fin > int64(avant) {
		t.Fatal(fin, avant, err)
	}
	if n := b.compter(t, `SELECT efface_jour FROM annuaire WHERE h IS NULL`); n != avant {
		t.Fatal("fin repoussée :", n, avant)
	}
	autre := id.dans(id.ecriture("lou", Trouvable), e.SBoite)
	if _, _, err := b.a.CreerIdentite(autre, 7, j, nil); !errors.Is(err, ErrJeton) {
		t.Fatal("autre pseudo :", err)
	}
	id = nouvelleIdentite()
	autre = id.dans(id.ecriture("velo", Trouvable), e.SBoite)
	if _, _, err := b.a.CreerIdentite(autre, 7, j, nil); !errors.Is(err, ErrJeton) {
		t.Fatal("autre ik :", err)
	}
}

// Réécriture : niveau changé sans jeton ; clé de demandes (ou seulement son jour) changée : un jeton
// de demande, dépensé seulement alors ; ik et pseudo jamais changés ; la fin d'une fixe suit sa
// clé, celle d'une jetable ne bouge jamais.
func TestEcrireIdentite(t *testing.T) {
	b := nouveauBanc(t)
	h := b.compte(t, "lea")
	fixe, ef := b.creer(t, "fixe", 0, b.jetonsDe(t, h, Identite, 1)[0])
	jet, ej := b.creer(t, "velo", 7, b.jetonIdentite(t, "bob"))
	fin := func(e Ecriture) int {
		x := Boite(e.SBoite)
		return b.compter(t, `SELECT efface_jour FROM annuaire WHERE boite=?`, x[:])
	}
	ff, fj := fin(ef), fin(ej)
	if err := b.a.PoserKeyPackagesIdentite(ef.SBoite, kps(2), 1); err != nil {
		t.Fatal(err)
	}
	if !b.trouve(t, "fixe") {
		t.Fatal("fixe absente")
	}
	b.clk.Add(5 * 24 * time.Hour)
	b.payees(t)
	ef.Niveau = Introuvable
	if _, err := b.a.EcrireIdentite(ef, nil); err != nil || b.trouve(t, "fixe") || fin(ef) != ff {
		t.Fatal("niveau changé :", err)
	}
	auj := uint32(b.clk.Now().Unix() / jourS)
	redatee := ef
	redatee.JourCle, redatee.CertCle = auj, certCle(fixe.priv, ef.SBoite, auj, ef.CleDemandes)
	if _, err := b.a.EcrireIdentite(redatee, nil); !errors.Is(err, ErrJeton) {
		t.Fatal("même clé redatée sans jeton :", err)
	}
	renouveler := func(id identite, e Ecriture) Ecriture {
		id = id.cleDu(auj)
		e.CleDemandes, e.JourCle, e.CertCle = id.cle, id.jour, certCle(id.priv, e.SBoite, id.jour, id.cle)
		return e
	}
	j := b.jetonsDe(t, h, Demande, 2)
	nf := renouveler(fixe, ef)
	if _, err := b.a.EcrireIdentite(nf, nil); !errors.Is(err, ErrJeton) {
		t.Fatal("clé neuve sans jeton :", err)
	}
	for range 2 { // réponse perdue : rejouée avec le jeton déjà dépensé
		if _, err := b.a.EcrireIdentite(nf, j[0]); err != nil || fin(nf) != ff+5*jourS {
			t.Fatal("fixe renouvelée :", err, fin(nf), ff)
		}
	}
	nj := renouveler(jet, ej)
	if _, err := b.a.EcrireIdentite(nj, j[0]); !errors.Is(err, ErrJeton) {
		t.Fatal("jeton rejoué :", err)
	}
	if _, err := b.a.EcrireIdentite(nj, j[1]); err != nil || fin(nj) != fj {
		t.Fatal("jetable renouvelée :", err)
	}
	mal := nouvelleIdentite().cleDu(auj).ecriture("velo", Trouvable)
	mal.SBoite = nj.SBoite
	if _, err := b.a.EcrireIdentite(mal, nil); !errors.Is(err, ErrRequete) {
		t.Fatal("ik changée :", err)
	}
	mal = nj
	mal.Pseudo = []byte("lou")
	if _, err := b.a.EcrireIdentite(mal, nil); !errors.Is(err, compte.ErrPseudoAutre) {
		t.Fatal("pseudo changé :", err)
	}
}

// Secret inconnu, identité échue, ou première identité d'un compte : ces routes ne la connaissent
// pas ; l'entrée du compte n'est ni changée ni effacée.
func TestIdentiteInconnue(t *testing.T) {
	b := nouveauBanc(t)
	h, compteE, _ := b.inscrit(t, "lea", Trouvable, 2)
	_, echue := b.creer(t, "velo", 7, b.jetonsDe(t, h, Identite, 1)[0])
	b.clk.Add(8 * 24 * time.Hour)
	for nom, e := range map[string]Ecriture{"inconnue": nouvelleIdentite().ecriture("lou", Trouvable), "compte": compteE, "échue": echue} {
		if _, err := b.a.EcrireIdentite(e, nil); !errors.Is(err, ErrSansEntree) {
			t.Error(nom, "écriture :", err)
		}
		if err := b.a.PoserKeyPackagesIdentite(e.SBoite, kps(1), 0); !errors.Is(err, ErrSansEntree) {
			t.Error(nom, "KeyPackages :", err)
		}
		if err := b.a.SupprimerIdentite(e.SBoite); err != nil {
			t.Error(nom, "suppression :", err)
		}
	}
	if !b.trouve(t, "lea") || b.compter(t, `SELECT count(*) FROM kp WHERE id=?`, h[:]) != 2 {
		t.Fatal("entrée du compte touchée")
	}
}

// Supprimer une identité : elle seule ; le compte et ses autres identités restent. Tout de suite introuvable, sans
// KeyPackage, demande ni pseudo en clair ; rejouée : rien ; sa ligne part à la passe quotidienne, son pseudo reste
// pris.
func TestSupprimerIdentiteSeule(t *testing.T) {
	b := nouveauBanc(t)
	h, _, _ := b.inscrit(t, "lea", Trouvable, 2)
	_, e := b.creer(t, "velo", 7, b.jetonsDe(t, h, Identite, 1)[0])
	_, autre := b.creer(t, "lou", 0, b.jetonIdentite(t, "bob"))
	for _, x := range []Ecriture{e, autre} {
		if err := b.a.PoserKeyPackagesIdentite(x.SBoite, kps(2), 1); err != nil {
			t.Fatal(err)
		}
		if err := b.a.Deposer(Boite(x.SBoite), demande(), b.jetonsDe(t, h, Demande, 1)[0]); err != nil {
			t.Fatal(err)
		}
	}
	jour := b.clk.Now().Unix() / jourS * jourS
	for range 2 {
		if err := b.a.SupprimerIdentite(e.SBoite); err != nil {
			t.Fatal(err)
		}
	}
	x := Boite(e.SBoite)
	if b.trouve(t, "velo") || b.compter(t, `SELECT count(*) FROM annuaire WHERE boite=? AND fin_jour=? AND cle_recherche IS NULL AND canon IS NULL
		AND NOT EXISTS (SELECT 1 FROM kp WHERE kp.id=annuaire.id) AND NOT EXISTS (SELECT 1 FROM demandes d WHERE d.boite=annuaire.boite)`, x[:], jour) != 1 {
		t.Fatal("identité supprimée encore là")
	}
	if !b.trouve(t, "lea") || !b.trouve(t, "lou") || b.compter(t, `SELECT count(*) FROM comptes`) != 2 ||
		b.compter(t, `SELECT count(*) FROM kp`) != 4 || b.compter(t, `SELECT count(*) FROM demandes`) != 1 {
		t.Fatal("une autre identité a été touchée")
	}
	if _, _, err := b.a.CreerIdentite(nouvelleIdentite().ecriture("velo", Trouvable), 7, b.jetonIdentite(t, "zed"), nil); !errors.Is(err, compte.ErrPseudoPris) {
		t.Fatal("pseudo repris aussitôt :", err)
	}
}

// « + 7 jours » (D42-299) : trois fois au plus, 28 jours en tout ; la même demande rejouée n'allonge rien ; aucune
// étape sautée ; jamais une fixe, une échue, la première d'un compte ni une supprimée.
func TestProlongerIdentite(t *testing.T) {
	b := nouveauBanc(t)
	h, compteE, _ := b.inscrit(t, "lea", Trouvable, 1)
	_, e := b.creer(t, "velo", 7, b.jetonsDe(t, h, Identite, 1)[0])
	_, fixe := b.creer(t, "fixe", 0, b.jetonIdentite(t, "bob"))
	fin := func() int { return b.compter(t, `SELECT efface_jour FROM annuaire WHERE jetable=1`) }
	debut := fin()
	refus := func(nom string, e Ecriture, fois int, veut error) {
		t.Helper()
		if err := b.a.ProlongerIdentite(e.SBoite, fois); !errors.Is(err, veut) {
			t.Fatal(nom, ":", err)
		}
	}
	refus("étape sautée", e, 2, ErrRequete)
	refus("zéro", e, 0, ErrRequete)
	refus("négatif", e, -1, ErrRequete)
	for fois := 1; fois <= ProlongationsMax; fois++ {
		b.clk.Add(2 * 24 * time.Hour)
		b.payees(t)
		for range 2 {
			if err := b.a.ProlongerIdentite(e.SBoite, fois); err != nil || fin() != debut+fois*7*jourS {
				t.Fatal(fois, err, (fin()-debut)/jourS)
			}
		}
	}
	refus("deuxième", e, ProlongationsMax+1, ErrRequete)
	// La réécriture garde le compte des prolongations.
	e.Niveau = Introuvable
	if _, err := b.a.EcrireIdentite(e, nil); err != nil {
		t.Fatal(err)
	}
	refus("deuxième, réécrite", e, ProlongationsMax+1, ErrRequete)
	if fin() != debut+7*jourS || b.compter(t, `SELECT prolongee FROM annuaire WHERE jetable=1`) != ProlongationsMax {
		t.Fatal("compte perdu à la réécriture")
	}
	refus("fixe", fixe, 1, ErrRequete)
	refus("compte", compteE, 1, ErrSansEntree)
	b.clk.Add(13 * 24 * time.Hour)
	b.payees(t)
	refus("échue", e, ProlongationsMax, ErrSansEntree)
	if err := b.a.SupprimerIdentite(fixe.SBoite); err != nil {
		t.Fatal(err)
	}
	refus("supprimée", fixe, 1, ErrSansEntree)
}

func BenchmarkProlongerIdentite(bm *testing.B) {
	b := nouveauBanc(bm)
	es := make([]Ecriture, bm.N)
	for i := range es {
		_, es[i] = b.creer(bm, "x"+pseudoN(i), 7, b.jetonIdentite(bm, "c"+pseudoN(i)))
	}
	bm.ResetTimer()
	for i := range es {
		if err := b.a.ProlongerIdentite(es[i].SBoite, 1); err != nil {
			bm.Fatal(err)
		}
	}
}

func BenchmarkCreerIdentite(bm *testing.B) {
	b := nouveauBanc(bm)
	es, js := make([]Ecriture, bm.N), make([][]byte, bm.N)
	for i := range es {
		p := "x" + string(rune('a'+i%7)) + pseudoN(i)
		es[i], js[i] = nouvelleIdentite().ecriture(p, Trouvable), b.jetonIdentite(bm, "c"+pseudoN(i))
	}
	bm.ResetTimer()
	for i := range es {
		if _, _, err := b.a.CreerIdentite(es[i], 7, js[i], nil); err != nil {
			bm.Fatal(err)
		}
	}
}

func BenchmarkEcrireIdentite(bm *testing.B) {
	b := nouveauBanc(bm)
	_, e := b.creer(bm, "velo", 7, b.jetonIdentite(bm, "lea"))
	bm.ResetTimer()
	for range bm.N {
		if _, err := b.a.EcrireIdentite(e, nil); err != nil {
			bm.Fatal(err)
		}
	}
}

func BenchmarkSupprimerIdentite(bm *testing.B) {
	b := nouveauBanc(bm)
	es := make([]Ecriture, bm.N)
	for i := range es {
		_, es[i] = b.creer(bm, "x"+pseudoN(i), 7, b.jetonIdentite(bm, "c"+pseudoN(i)))
		if err := b.a.PoserKeyPackagesIdentite(es[i].SBoite, kps(20), 19); err != nil {
			bm.Fatal(err)
		}
	}
	bm.ResetTimer()
	for i := range es {
		if err := b.a.SupprimerIdentite(es[i].SBoite); err != nil {
			bm.Fatal(err)
		}
	}
}

// pseudoN : suffixe propre à n, en lettres.
func pseudoN(n int) string {
	out := []byte("aaaa")
	for i := range out {
		out[i] = "abcdefghjk"[n%10]
		n /= 10
	}
	return string(out)
}

// La marque « jetable » suit ce que la base a gardé : ni la durée d'une création rejouée, ni une
// réécriture ne l'enlèvent, et la recherche comme la clé par boîte la disent.
func TestMarqueJetable(t *testing.T) {
	b := nouveauBanc(t)
	marquee := func(quoi string, entree []byte, err error, want bool) {
		t.Helper()
		if err != nil || (entree[0]&bitJetable != 0) != want {
			t.Fatal(quoi, err)
		}
	}
	for _, c := range []struct {
		pseudo string
		jours  int
	}{{"fixe", 0}, {"velo", 7}} {
		jetable := c.jours != 0
		id := nouvelleIdentite()
		e := id.ecriture(c.pseudo, Trouvable)
		entree, _, err := b.a.CreerIdentite(e, c.jours, b.jetonIdentite(t, "compte"+c.pseudo), nil)
		marquee("création", entree, err, jetable)
		entree, _, err = b.a.CreerIdentite(e, 7-c.jours, nil, nil)
		marquee("rejouée avec l'autre durée", entree, err, jetable)
		entree, err = b.a.EcrireIdentite(e, nil)
		marquee("réécriture", entree, err, jetable)
		if err := b.a.PoserKeyPackagesIdentite(e.SBoite, kps(2), 1); err != nil {
			t.Fatal(err)
		}
		f, err := b.a.Rechercher([]byte(c.pseudo), b.fenetre(t))
		if err != nil || f == nil || f.Jetable != jetable {
			t.Fatal("recherche", f, err)
		}
		f, err = b.parQR(f.Boite, b.jetonsDe(t, b.compte(t, "moi"+c.pseudo), Demande, 1)[0])
		if err != nil || f == nil || f.Jetable != jetable {
			t.Fatal("clé par boîte", f, err)
		}
	}
}
