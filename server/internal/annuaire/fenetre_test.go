package annuaire

import (
	"bytes"
	"crypto/sha256"
	"errors"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/limits"
)

// fenetre : une fenêtre de recherche ouverte avec un jeton d'un compte neuf.
func (b *banc) fenetre(t testing.TB) [16]byte {
	t.Helper()
	f, err := b.a.OuvrirFenetre(b.jetonsDe(t, b.compte(t, nom("f", int(numero.Add(1))), false), Recherche, 1)[0])
	if err != nil {
		t.Fatal(err)
	}
	return f
}

// Une recherche complète (frappe, suggestions, pseudo exact) pour un seul jeton : 60
// suggestions et 10 recherches, dont 3 avec code ; au-delà, ErrFenetre.
func TestFenetreUnJetonPourTouteLaFrappe(t *testing.T) {
	b := nouveauBanc(t)
	b.inscrit(t, "lea", Trouvable, "", 2)
	h := b.compte(t, "moi", false)
	f, err := b.a.OuvrirFenetre(b.jetonsDe(t, h, Recherche, 1)[0])
	if err != nil {
		t.Fatal(err)
	}
	for i := range SuggestionsParFenetre {
		if p, err := b.a.Suggerer("lea", f); err != nil || len(p) != 1 {
			t.Fatalf("suggestion %d : %v %v", i+1, p, err)
		}
	}
	if _, err := b.a.Suggerer("lea", f); !errors.Is(err, ErrFenetre) {
		t.Fatal("61e suggestion :", err)
	}
	for i := range CodesParFenetre {
		if _, err := b.a.Rechercher([]byte("lea"), []byte("0001"), f); err != nil {
			t.Fatalf("recherche avec code %d : %v", i+1, err)
		}
	}
	if _, err := b.a.Rechercher([]byte("lea"), []byte("0001"), f); !errors.Is(err, ErrFenetre) {
		t.Fatal("4e code :", err)
	}
	for i := CodesParFenetre; i < RecherchesParFenetre; i++ {
		if r, err := b.a.Rechercher([]byte("lea"), nil, f); err != nil || r == nil {
			t.Fatalf("recherche %d : %v %v", i+1, r, err)
		}
	}
	if _, err := b.a.Rechercher([]byte("lea"), nil, f); !errors.Is(err, ErrFenetre) {
		t.Fatal("11e recherche :", err)
	}
	if got := b.compter(t, `SELECT count(*) FROM annuaire_depenses`); got != 1 {
		t.Fatalf("%d jetons dépensés, attendu 1", got)
	}
	if SuggestionsParFenetre != 60 || RecherchesParFenetre != 10 || CodesParFenetre != 3 || FenetreRecherche != 2*time.Minute {
		t.Fatal("bornes")
	}
	// Forme fausse : refusée avant la fenêtre, qui ne compte rien.
	g := b.fenetre(t)
	for range RecherchesParFenetre + 1 {
		if _, err := b.a.Rechercher([]byte("z"), nil, g); !errors.Is(err, ErrRequete) {
			t.Fatal(err)
		}
	}
	if _, err := b.a.Rechercher([]byte("lea"), nil, g); err != nil {
		t.Fatal(err)
	}
}

// Fenêtre échue (2 min), inconnue, ou jeton refusé : ErrFenetre ou ErrJeton ; une autre s'ouvre.
func TestFenetreExpiree(t *testing.T) {
	b := nouveauBanc(t)
	h := b.compte(t, "moi", false)
	j := b.jetonsDe(t, h, Recherche, 2)
	f, err := b.a.OuvrirFenetre(j[0])
	if err != nil {
		t.Fatal(err)
	}
	if _, err := b.a.OuvrirFenetre(j[0]); !errors.Is(err, ErrJeton) {
		t.Fatal("jeton rejoué :", err)
	}
	if _, err := b.a.OuvrirFenetre(b.jetonsDe(t, h, Demande, 1)[0]); !errors.Is(err, ErrJeton) {
		t.Fatal("jeton de demande :", err)
	}
	b.clk.Add(FenetreRecherche - time.Second)
	if _, err := b.a.Suggerer("lea", f); err != nil {
		t.Fatal("avant 2 min :", err)
	}
	b.clk.Add(time.Second)
	if _, err := b.a.Suggerer("lea", f); !errors.Is(err, ErrFenetre) {
		t.Fatal("à 2 min :", err)
	}
	if _, err := b.a.Rechercher([]byte("lea"), nil, f); !errors.Is(err, ErrFenetre) {
		t.Fatal("recherche à 2 min :", err)
	}
	if _, err := b.a.Suggerer("lea", [16]byte{1}); !errors.Is(err, ErrFenetre) {
		t.Fatal("inconnue :", err)
	}
	g, err := b.a.OuvrirFenetre(j[1])
	if err != nil || g == f {
		t.Fatal(err)
	}
	if _, err := b.a.Suggerer("lea", g); err != nil {
		t.Fatal(err)
	}
	// Les fenêtres échues sont oubliées à l'ouverture suivante.
	b.clk.Add(FenetreRecherche)
	b.fenetre(t)
	b.a.fenetres.mu.Lock()
	n := len(b.a.fenetres.ouvertes)
	b.a.fenetres.mu.Unlock()
	if n != 1 {
		t.Fatalf("%d fenêtres gardées, attendu 1", n)
	}
}

// La fiche de recherche ne porte plus de KeyPackage : aucun n'est consommé, et une entrée sans
// KeyPackage reste absente.
func TestFicheSansKeyPackage(t *testing.T) {
	b := nouveauBanc(t)
	hb, e, _ := b.inscrit(t, "lea", Trouvable, "", 3)
	f := b.fenetre(t)
	for range RecherchesParFenetre {
		r, err := b.a.Rechercher([]byte("lea"), nil, f)
		if err != nil || r == nil || r.KP != nil || r.IK != e.IK || r.Boite != Boite(e.SBoite) {
			t.Fatal(r, err)
		}
	}
	if got := b.compter(t, `SELECT count(*) FROM kp WHERE id=?`, hb[:]); got != 3 {
		t.Fatalf("%d KeyPackages restants, attendu 3", got)
	}
	if _, err := b.db.Exec(`DELETE FROM kp WHERE id=?`, hb[:]); err != nil {
		t.Fatal(err)
	}
	if r, err := b.a.Rechercher([]byte("lea"), nil, b.fenetre(t)); r != nil || err != nil {
		t.Fatal(r, err)
	}
}

// Le KeyPackage se prend au geste, par la boîte de la fiche, contre un jeton de demande.
func TestFicheKpDepenseUnJetonDemande(t *testing.T) {
	b := nouveauBanc(t)
	_, e, k := b.inscrit(t, "lea", Trouvable, "", 2)
	r, err := b.a.Rechercher([]byte("lea"), nil, b.fenetre(t))
	if err != nil || r == nil {
		t.Fatal(r, err)
	}
	avant := b.compter(t, `SELECT count(*) FROM annuaire_depenses`)
	j := b.jetonsDe(t, b.compte(t, "moi", false), Demande, 1)[0]
	f, err := b.a.CleParBoite(r.Boite, j)
	if err != nil || f == nil || f.IK != e.IK || !bytes.Equal(f.KP, k[0]) {
		t.Fatal(f, err)
	}
	if got := b.compter(t, `SELECT count(*) FROM annuaire_depenses`); got != avant+1 {
		t.Fatalf("%d jetons dépensés, attendu %d", got, avant+1)
	}
	if _, err := b.a.CleParBoite(r.Boite, j); !errors.Is(err, ErrJeton) {
		t.Fatal("rejoué :", err)
	}
}

// 20 codes faux par pseudo et par jour : le 21e essai est absent, même avec le bon code ; un
// bon code ne compte pas ; le lendemain, trouvé.
func TestCodesFauxBornesParPseudo(t *testing.T) {
	b := nouveauBanc(t)
	b.inscrit(t, "lea", AvecCode, "0042", 2)
	if limits.CodesFauxParPseudoJour != 20 {
		t.Fatal("borne")
	}
	chercher := func(code string) *Fiche {
		t.Helper()
		f, err := b.a.Rechercher([]byte("Lea"), []byte(code), b.fenetre(t))
		if err != nil {
			t.Fatal(err)
		}
		return f
	}
	for i := range limits.CodesFauxParPseudoJour {
		if chercher("0042") == nil {
			t.Fatalf("bon code %d : absent", i+1)
		}
		if chercher("0043") != nil {
			t.Fatal("code faux trouvé")
		}
	}
	if chercher("0042") != nil {
		t.Fatal("21e essai du jour avec le bon code : trouvé")
	}
	b.clk.Add(24 * time.Hour)
	if chercher("0042") == nil {
		t.Fatal("lendemain : absent")
	}
}

// 100 jetons de recherche et 150 de demande par compte et par jour de Paris, puis
// compte.ErrLimit jusqu'à minuit ; une demande mal formée ne compte rien.
func TestJetonsParJour100Et150(t *testing.T) {
	b := nouveauBanc(t)
	h := b.compte(t, "moi", false)
	if limits.JetonsRechercheParJour != 100 || limits.JetonsDemandeParJour != 150 {
		t.Fatal("bornes")
	}
	b.jetonsDe(t, h, Recherche, 99)
	b.jetonsDe(t, h, Demande, 150)
	if _, _, err := b.a.EmettreJetons(h, [][]byte{make([]byte, 2+1+256)}, nil); !errors.Is(err, ErrRequete) {
		t.Fatal("demande mal formée :", err)
	}
	b.jetonsDe(t, h, Recherche, 1)
	var lim compte.ErrLimit
	cl, _ := b.a.Cles()
	vide := func(spki []byte) [][]byte {
		return [][]byte{append([]byte{0, 2, sha256.Sum256(spki)[31]}, make([]byte, 256)...)}
	}
	for i, r := range [][2][][]byte{{vide(cl[0].SPKI), nil}, {nil, vide(cl[1].SPKI)}} {
		if _, _, err := b.a.EmettreJetons(h, r[0], r[1]); !errors.As(err, &lim) || lim.Retry <= 0 {
			t.Fatal(i, err)
		}
	}
	b.clk.Add(24 * time.Hour)
	b.jetonsDe(t, h, Recherche, 100)
}

// BenchmarkOuvrirFenetre : POST /api/directory/window sans la pile HTTP (jeton vérifié et
// dépensé, identifiant tiré, fenêtre gardée en mémoire).
func BenchmarkOuvrirFenetre(bm *testing.B) {
	b := nouveauBanc(bm)
	var j [][]byte
	for k := 0; k < bm.N; k += 100 {
		j = append(j, b.jetonsDe(bm, b.compte(bm, nom("o", k), false), Recherche, 100)...)
	}
	bm.ResetTimer()
	for i := range bm.N {
		if _, err := b.a.OuvrirFenetre(j[i]); err != nil {
			bm.Fatal(err)
		}
	}
}
