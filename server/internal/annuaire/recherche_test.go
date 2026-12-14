package annuaire

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"database/sql"
	"database/sql/driver"
	"errors"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/cloudflare/circl/blindsign/blindrsa"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/limits"
	"github.com/skoow/shhdrop/server/internal/paiement"
	"github.com/skoow/shhdrop/server/internal/store"
	"modernc.org/sqlite"
)

// requetesJetons : n demandes de jetons de la sorte so, faites côté appareil avec circl comme le
// moteur (vecteurs de paiement/privacypass.json), et de quoi finaliser leurs signatures.
func (b *banc) requetesJetons(t testing.TB, so Sorte, n int) ([][]byte, func([][]byte) [][]byte) {
	t.Helper()
	cl, err := b.a.Cles()
	if err != nil {
		t.Fatal(err)
	}
	var spki []byte
	for _, c := range cl {
		if c.Sorte == so && c.Jour == cl[0].Jour {
			spki = c.SPKI
		}
	}
	pk, err := x509.ParsePKCS1PublicKey(spki[72:])
	if err != nil {
		t.Fatal(err)
	}
	c, _ := blindrsa.NewClient(blindrsa.SHA384PSSDeterministic, pk)
	kid := sha256.Sum256(spki)
	dd := sha256.Sum256(paiement.Defi(b.a.Emetteur()))
	reqs, msgs, etats := make([][]byte, n), make([][]byte, n), make([]blindrsa.State, n)
	for i := range n {
		nonce := make([]byte, 32)
		rand.Read(nonce)
		msgs[i] = append(append(append([]byte{0, 2}, nonce...), dd[:]...), kid[:]...)
		bl, st, err := c.Blind(rand.Reader, msgs[i])
		if err != nil {
			t.Fatal(err)
		}
		reqs[i], etats[i] = append([]byte{0, 2, kid[31]}, bl...), st
	}
	return reqs, func(sigs [][]byte) [][]byte {
		out := make([][]byte, n)
		for i, s := range sigs {
			f, err := c.Finalize(etats[i], s)
			if err != nil {
				t.Fatal(err)
			}
			out[i] = append(msgs[i], f...)
		}
		return out
	}
}

// jetonsDe : n jetons de la sorte so obtenus par le compte h.
func (b *banc) jetonsDe(t testing.TB, h [16]byte, so Sorte, n int) [][]byte {
	t.Helper()
	reqs, finir := b.requetesJetons(t, so, n)
	var sigs [][]byte
	var err error
	if so == Recherche {
		sigs, _, err = b.a.EmettreJetons(h, reqs, nil)
	} else {
		_, sigs, err = b.a.EmettreJetons(h, nil, reqs)
	}
	if err != nil {
		t.Fatal(err)
	}
	return finir(sigs)
}

// inscrit : compte de pseudo p, entrée au niveau n (code pour AvecCode), nk KeyPackages (le
// dernier de dernier recours).
func (b *banc) inscrit(t testing.TB, p string, n Niveau, code string, nk int) ([16]byte, Ecriture, [][]byte) {
	t.Helper()
	h := b.compte(t, p, false)
	e := nouvelleIdentite().ecriture(p, n, code)
	if _, err := b.a.EcrireEntree(h, e); err != nil {
		t.Fatal(err)
	}
	k := kps(nk)
	if err := b.a.PoserKeyPackages(h, k, nk-1); err != nil {
		t.Fatal(err)
	}
	return h, e, k
}

// compteur : pilote SQLite qui compte les requêtes préparées (database/sql prépare chaque requête
// d'une connexion sans QueryerContext ni ExecerContext).
type compteur struct{ n *atomic.Int64 }

type connCompteur struct {
	driver.Conn
	n *atomic.Int64
}

func (c compteur) Open(nom string) (driver.Conn, error) {
	cn, err := (&sqlite.Driver{}).Open(nom)
	return connCompteur{cn, c.n}, err
}

func (c connCompteur) Prepare(q string) (driver.Stmt, error) {
	c.n.Add(1)
	return c.Conn.Prepare(q)
}

var requetes, numero atomic.Int64

func init() { sql.Register("sqlite-compteur", compteur{&requetes}) }

// bancCompte : banc dont la base compte ses requêtes (requetes).
func bancCompte(t *testing.T) *banc {
	chemin := filepath.Join(t.TempDir(), "comptes.db")
	db, err := compte.OuvrirBase(chemin)
	if err != nil {
		t.Fatal(err)
	}
	db.Close()
	if db, err = sql.Open("sqlite-compteur", "file:"+chemin+"?"+store.Pragmas); err != nil {
		t.Fatal(err)
	}
	db.SetMaxOpenConns(1)
	t.Cleanup(func() { db.Close() })
	return bancSur(t, db)
}

// Absent, « avec code » cherché sans code ou avec un autre code, « introuvable », boîte inconnue :
// même résultat (nil), même nombre de requêtes SQL, jeton dépensé à chaque fois.
func TestRechercheAbsentEtIntrouvableIdentiques(t *testing.T) {
	b := bancCompte(t)
	b.inscrit(t, "lea", AvecCode, "0042", 2)
	b.inscrit(t, "bob", Introuvable, "", 2)
	h := b.compte(t, "moi", false)
	jr := b.jetonsDe(t, h, Recherche, 5)
	jd := b.jetonsDe(t, h, Demande, 2)
	var boite [16]byte
	rand.Read(boite[:])
	// Un jeton de chaque sorte dépensé hors mesure (clés de la veille lues une fois).
	if f, err := b.a.Rechercher([]byte("personne"), nil, jr[4]); f != nil || err != nil {
		t.Fatal(f, err)
	}
	if f, err := b.a.CleParBoite(boite, jd[1]); f != nil || err != nil {
		t.Fatal(f, err)
	}
	cas := map[string]func() (*Fiche, error){
		"absent":      func() (*Fiche, error) { return b.a.Rechercher([]byte("zoe"), nil, jr[0]) },
		"sans code":   func() (*Fiche, error) { return b.a.Rechercher([]byte("lea"), nil, jr[1]) },
		"autre code":  func() (*Fiche, error) { return b.a.Rechercher([]byte("lea"), []byte("0043"), jr[2]) },
		"introuvable": func() (*Fiche, error) { return b.a.Rechercher([]byte("bob"), nil, jr[3]) },
		"boîte":       func() (*Fiche, error) { return b.a.CleParBoite(boite, jd[0]) },
	}
	n := map[string]int64{}
	for nom, f := range cas {
		avant := requetes.Load()
		r, err := f()
		n[nom] = requetes.Load() - avant
		if r != nil || err != nil {
			t.Errorf("%s : %v, %v", nom, r, err)
		}
	}
	for nom, x := range n {
		if x != n["absent"] {
			t.Errorf("%s : %d requêtes, absent : %d", nom, x, n["absent"])
		}
	}
	if got := b.compter(t, `SELECT count(*) FROM annuaire_depenses`); got != 7 {
		t.Errorf("%d jetons dépensés, attendu 7", got)
	}
	for _, j := range append(jr, jd...) {
		if _, err := b.a.Rechercher([]byte("zoe"), nil, j); !errors.Is(err, ErrJeton) {
			t.Error("jeton dépensé accepté de nouveau :", err)
		}
	}
}

// Point d'attention 1 : un compte « avec code » cherché par le pseudo seul est absent ; avec le
// bon code, trouvé.
func TestRechercheAvecCodeSansCodeAbsent(t *testing.T) {
	b := nouveauBanc(t)
	_, e, _ := b.inscrit(t, "Le-a", AvecCode, "0042", 2)
	j := b.jetonsDe(t, b.compte(t, "moi", false), Recherche, 2)
	if f, err := b.a.Rechercher([]byte("lea"), nil, j[0]); f != nil || err != nil {
		t.Fatal("sans code :", f, err)
	}
	f, err := b.a.Rechercher([]byte("LEA"), []byte("0042"), j[1])
	if err != nil || f == nil || f.IK != e.IK || f.Boite != Boite(e.SBoite) || f.CertCle != e.CertCle || !bytes.Equal(f.CleDemandes, e.CleDemandes) {
		t.Fatal("avec code :", f, err)
	}
}

// Un jeton ne sert qu'une fois, et seulement pour sa sorte ; le lendemain encore, pas après.
func TestJetonUneFois(t *testing.T) {
	b := nouveauBanc(t)
	h := b.compte(t, "moi", false)
	jr := b.jetonsDe(t, h, Recherche, 2)
	jd := b.jetonsDe(t, h, Demande, 1)
	if _, err := b.a.Rechercher([]byte("zoe"), nil, jr[0]); err != nil {
		t.Fatal(err)
	}
	if _, err := b.a.Rechercher([]byte("zoe"), nil, jr[0]); !errors.Is(err, ErrJeton) {
		t.Fatal("rejoué :", err)
	}
	if _, err := b.a.Rechercher([]byte("zoe"), nil, jd[0]); !errors.Is(err, ErrJeton) {
		t.Fatal("jeton de demande pour une recherche :", err)
	}
	if _, err := b.a.CleParBoite([16]byte{}, jr[1]); !errors.Is(err, ErrJeton) {
		t.Fatal("jeton de recherche pour une boîte :", err)
	}
	faux := bytes.Clone(jr[1])
	faux[len(faux)-1] ^= 1
	if _, err := b.a.Rechercher([]byte("zoe"), nil, faux); !errors.Is(err, ErrJeton) {
		t.Fatal("signature fausse :", err)
	}
	// Forme fausse : refusée avant le jeton, qui reste.
	if _, err := b.a.Rechercher([]byte("z"), nil, jr[1]); !errors.Is(err, ErrRequete) {
		t.Fatal(err)
	}
	b.clk.Add(24 * time.Hour)
	if _, err := b.a.Rechercher([]byte("zoe"), nil, jr[1]); err != nil {
		t.Fatal("lendemain :", err)
	}
	j := b.jetonsDe(t, h, Recherche, 1)
	b.clk.Add(48 * time.Hour)
	if _, err := b.a.Rechercher([]byte("zoe"), nil, j[0]); !errors.Is(err, ErrJeton) {
		t.Fatal("surlendemain :", err)
	}
	if got := b.compter(t, `SELECT count(*) FROM annuaire_cles WHERE jour < ?`, b.clk.Now().Unix()/86400*86400-86400); got != 0 {
		t.Errorf("%d clés anciennes gardées", got)
	}
}

// 30 jetons de recherche et 20 de demande par compte et par jour de Paris, puis compte.ErrLimit
// jusqu'à minuit ; une demande mal formée ne compte rien.
func TestJetons30ParJour(t *testing.T) {
	b := nouveauBanc(t)
	h := b.compte(t, "moi", false)
	b.jetonsDe(t, h, Recherche, 29)
	b.jetonsDe(t, h, Demande, 20)
	if _, _, err := b.a.EmettreJetons(h, [][]byte{make([]byte, 2+1+256)}, nil); !errors.Is(err, ErrRequete) {
		t.Fatal("demande mal formée :", err)
	}
	if _, _, err := b.a.EmettreJetons(h, nil, nil); !errors.Is(err, ErrRequete) {
		t.Fatal("lot vide :", err)
	}
	b.jetonsDe(t, h, Recherche, 1)
	var lim compte.ErrLimit
	cl, _ := b.a.Cles()
	req := append([]byte{0, 2, sha256.Sum256(cl[0].SPKI)[31]}, make([]byte, 256)...)
	if _, _, err := b.a.EmettreJetons(h, [][]byte{req}, nil); !errors.As(err, &lim) || lim.Retry <= 0 {
		t.Fatal("31e jeton de recherche :", err)
	}
	if _, _, err := b.a.EmettreJetons(h, nil, [][]byte{append([]byte{0, 2, sha256.Sum256(cl[1].SPKI)[31]}, make([]byte, 256)...)}); !errors.As(err, &lim) {
		t.Fatal("21e jeton de demande :", err)
	}
	b.jetonsDe(t, b.compte(t, "autre", false), Recherche, 30)
	b.clk.Add(24 * time.Hour)
	b.jetonsDe(t, h, Recherche, 30)
	if limits.JetonsRechercheParJour != 30 || limits.JetonsDemandeParJour != 20 {
		t.Fatal("bornes")
	}
}

// Signatures dans les places des offres (paiement.Places) : places prises, ErrOccupe et rien
// n'est compté.
func TestJetonsPlaces(t *testing.T) {
	b := nouveauBanc(t)
	h := b.compte(t, "moi", false)
	cl, _ := b.a.Cles()
	req := append([]byte{0, 2, sha256.Sum256(cl[0].SPKI)[31]}, make([]byte, 256)...)
	for range cap(b.a.jetons.places) {
		b.a.jetons.places <- struct{}{}
	}
	if _, _, err := b.a.EmettreJetons(h, [][]byte{req}, nil); !errors.Is(err, paiement.ErrOccupe) {
		t.Fatal("places prises :", err)
	}
	for range cap(b.a.jetons.places) {
		<-b.a.jetons.places
	}
	b.jetonsDe(t, h, Recherche, 30)
}

// Un KeyPackage ordinaire rendu est effacé ; épuisés, le dernier recours est rendu et reste.
func TestKeyPackageConsomme(t *testing.T) {
	b := nouveauBanc(t)
	hb, e, k := b.inscrit(t, "lea", Trouvable, "", 3)
	j := b.jetonsDe(t, b.compte(t, "moi", false), Recherche, 4)
	for i, attendu := range [][]byte{k[0], k[1], k[2], k[2]} {
		f, err := b.a.Rechercher([]byte("lea"), nil, j[i])
		if err != nil || f == nil || !bytes.Equal(f.KP, attendu) {
			t.Fatalf("recherche %d : %v", i, err)
		}
	}
	if got := b.compter(t, `SELECT count(*) FROM kp WHERE h=? AND dernier_recours=1`, hb[:]); got != 1 ||
		b.compter(t, `SELECT count(*) FROM kp WHERE h=?`, hb[:]) != 1 {
		t.Fatal("dernier recours effacé ou ordinaires gardés")
	}
	// Une entrée sans KeyPackage n'est pas utilisable : absente.
	if _, err := b.db.Exec(`DELETE FROM kp WHERE h=?`, hb[:]); err != nil {
		t.Fatal(err)
	}
	if f, err := b.a.CleParBoite(Boite(e.SBoite), b.jetonsDe(t, hb, Demande, 1)[0]); f != nil || err != nil {
		t.Fatal(f, err)
	}
}

// Clé par boîte (QR) : tout niveau, jeton de demande, KeyPackage consommé comme la recherche.
func TestCleParBoite(t *testing.T) {
	b := nouveauBanc(t)
	_, e, k := b.inscrit(t, "bob", Introuvable, "", 2)
	j := b.jetonsDe(t, b.compte(t, "moi", false), Demande, 2)
	f, err := b.a.CleParBoite(Boite(e.SBoite), j[0])
	if err != nil || f == nil || f.IK != e.IK || f.Boite != Boite(e.SBoite) || !bytes.Equal(f.KP, k[0]) {
		t.Fatal(f, err)
	}
	if f, err := b.a.CleParBoite(Boite(e.SBoite), j[1]); err != nil || !bytes.Equal(f.KP, k[1]) {
		t.Fatal("second :", err)
	}
}

// Une nouvelle ik efface les KeyPackages de l'ancienne ; la même ik les garde.
func TestIKChangeEffaceKeyPackages(t *testing.T) {
	b := nouveauBanc(t)
	h, e, _ := b.inscrit(t, "lea", Trouvable, "", 3)
	if _, err := b.a.EcrireEntree(h, e); err != nil || b.compter(t, `SELECT count(*) FROM kp WHERE h=?`, h[:]) != 3 {
		t.Fatal("même ik :", err)
	}
	if _, err := b.a.EcrireEntree(h, nouvelleIdentite().ecriture("lea", Trouvable, "")); err != nil {
		t.Fatal(err)
	}
	if got := b.compter(t, `SELECT count(*) FROM kp WHERE h=?`, h[:]); got != 0 {
		t.Fatalf("%d KeyPackages de l'ancienne ik gardés", got)
	}
}

func (b *banc) suggerer(t testing.TB, debut string) []string {
	t.Helper()
	out, err := b.a.Suggerer(debut, b.jetonsDe(t, b.compte(t, nom("s", int(numero.Add(1))), false), Recherche, 1)[0])
	if err != nil {
		t.Fatal(err)
	}
	return out
}

func TestSuggestionsTrouvablesSeuls(t *testing.T) {
	b := nouveauBanc(t)
	b.inscrit(t, "Lea", Trouvable, "", 1)
	b.inscrit(t, "Leon", AvecCode, "1234", 1)
	b.inscrit(t, "Leonie", Introuvable, "", 1)
	if got := strings.Join(b.suggerer(t, "leo"), ","); got != "" {
		t.Fatal(got)
	}
	if got := strings.Join(b.suggerer(t, "lea"), ","); got != "Lea" {
		t.Fatal(got)
	}
	// Passé « avec code » : retiré des suggestions.
	h := b.compte(t, "Leane", false)
	if _, err := b.a.EcrireEntree(h, nouvelleIdentite().ecriture("Leane", Trouvable, "")); err != nil {
		t.Fatal(err)
	}
	if _, err := b.a.EcrireEntree(h, nouvelleIdentite().ecriture("Leane", AvecCode, "0001")); err != nil {
		t.Fatal(err)
	}
	if got := strings.Join(b.suggerer(t, "lea"), ","); got != "Lea" {
		t.Fatal(got)
	}
}

// Tri : égal, puis plus court, puis alphabétique ; 5 au plus ; casse choisie rendue ;
// « m » cherché sous sa forme canonique « rn ».
func TestSuggestionsTri(t *testing.T) {
	b := nouveauBanc(t)
	for _, p := range []string{"marco", "Marc", "mar", "Marcel", "marc-o2", "mara", "Marius", "maree"} {
		b.inscrit(t, p, Trouvable, "", 1)
	}
	if got := strings.Join(b.suggerer(t, "rnarc"), ","); got != "Marc,marco,Marcel,marc-o2" {
		t.Fatal(got)
	}
	if got := strings.Join(b.suggerer(t, "rnar"), ","); got != "mar,mara,Marc,marco,maree" {
		t.Fatal(got)
	}
	// Plans : l'égal par annuaire_canon ; les autres dans l'ordre de l'index annuaire_suggestions,
	// qu'il couvre, sans tri (lecture arrêtée au LIMIT, quel que soit le nombre de comptes).
	if p := plan(t, b.db, sqlSuggestionEgale, "rnar"); !strings.Contains(p, "annuaire_canon (canon=?)") {
		t.Fatal("égal :", p)
	}
	p := plan(t, b.db, sqlSuggestions, "rna", "rnar", "rnar{", SuggestionsMax)
	if !strings.Contains(p, "USING COVERING INDEX annuaire_suggestions") || strings.Contains(p, "TEMP B-TREE") {
		t.Fatal("suggestions :", p)
	}
}

// plan : EXPLAIN QUERY PLAN de q, lignes jointes.
func plan(t *testing.T, db *sql.DB, q string, args ...any) string {
	t.Helper()
	rows, err := db.Query("EXPLAIN QUERY PLAN "+q, args...)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var a, c, d int
		var s string
		if err := rows.Scan(&a, &c, &d, &s); err != nil {
			t.Fatal(err)
		}
		out = append(out, s)
	}
	return strings.Join(out, ";")
}

// Mêmes suggestions, dans le même ordre, que le tri complet d'avant (l'égal, puis les plus courts,
// puis l'ordre alphabétique des minuscules) sur 400 pseudos tirés au hasard (casse, séparateurs,
// sosies « m », « i », « 0 », « 1 ») et des débuts de 3 à 6 caractères.
func TestSuggestionsMemeOrdreQueLeTriComplet(t *testing.T) {
	const triComplet = `SELECT pseudo_affiche FROM annuaire WHERE canon >= ? AND canon < ?
		ORDER BY canon <> ?, length(pseudo_affiche), lower(pseudo_affiche) LIMIT ?`
	b := nouveauBanc(t)
	const alpha = "aAbeElLmMoO01iI-_"
	vus := map[string]bool{}
	var canons []string
	for len(canons) < 400 {
		var r [12]byte
		rand.Read(r[:])
		p := []byte("le")
		for _, x := range r[:2+int(r[0])%8] {
			p = append(p, alpha[int(x)%len(alpha)])
		}
		c, ok := compte.CanonPseudo(p)
		if !ok || vus[string(c)] {
			continue
		}
		vus[string(c)] = true
		canons = append(canons, string(c))
		b.inscrit(t, string(p), Trouvable, "", 1)
	}
	j := b.jetonsDe(t, b.compte(t, "moi", false), Recherche, 30)
	essais := 0
	for _, c := range canons {
		for n := 3; n <= 6 && n <= len(c) && essais < 30; n += 3 {
			d := c[:n]
			if !debutCanonique(d) {
				continue
			}
			got, err := b.a.Suggerer(d, j[essais])
			essais++
			if err != nil {
				t.Fatal(err)
			}
			rows, err := b.db.Query(triComplet, d, d+"{", d, SuggestionsMax)
			if err != nil {
				t.Fatal(err)
			}
			want := []string{}
			for rows.Next() {
				var p string
				rows.Scan(&p)
				want = append(want, p)
			}
			rows.Close()
			if strings.Join(got, ",") != strings.Join(want, ",") {
				t.Fatalf("%q : %v, attendu %v", d, got, want)
			}
		}
	}
	if essais < 20 {
		t.Fatal("trop peu d'essais :", essais)
	}
}

func TestSuggestionsMoinsDe3Refusees(t *testing.T) {
	b := nouveauBanc(t)
	j := b.jetonsDe(t, b.compte(t, "moi", false), Recherche, 1)[0]
	for _, d := range []string{"", "le", "Lea", "lea-", "lei", "lem", "le1", strings.Repeat("a", 49)} {
		if _, err := b.a.Suggerer(d, j); !errors.Is(err, ErrRequete) {
			t.Errorf("%q : %v", d, err)
		}
	}
	// Refusés avant le jeton : il sert encore.
	if _, err := b.a.Suggerer("lea", j); err != nil {
		t.Fatal(err)
	}
}

func TestSuggestionsJeton(t *testing.T) {
	b := nouveauBanc(t)
	h := b.compte(t, "moi", false)
	j := b.jetonsDe(t, h, Recherche, 1)[0]
	if _, err := b.a.Suggerer("lea", j); err != nil {
		t.Fatal(err)
	}
	if _, err := b.a.Suggerer("lea", j); !errors.Is(err, ErrJeton) {
		t.Fatal("rejoué :", err)
	}
	if _, err := b.a.Suggerer("lea", b.jetonsDe(t, h, Demande, 1)[0]); !errors.Is(err, ErrJeton) {
		t.Fatal("jeton de demande :", err)
	}
}

// debutCanonique accepte exactement les formes que compte.CanonPseudo laisse telles quelles.
func TestDebutCanonique(t *testing.T) {
	const alpha = "abcdefghijklmnopqrstuvwxyz0123456789"
	for _, x := range alpha {
		for _, y := range alpha {
			for _, z := range alpha {
				d := string([]rune{x, y, z})
				c, ok := compte.CanonPseudo([]byte(d))
				if debutCanonique(d) != (ok && string(c) == d) {
					t.Fatal(d)
				}
			}
		}
	}
}

// BenchmarkRecherche : une recherche trouvée (jeton vérifié et dépensé, KeyPackage de dernier
// recours rendu) sur un annuaire de 1 000 entrées.
func BenchmarkRecherche(bm *testing.B) {
	b := nouveauBanc(bm)
	for i := range 1000 {
		b.inscrit(bm, nom("u", i), Trouvable, "", 1)
	}
	b.inscrit(bm, "lea", Trouvable, "", 1)
	var j [][]byte
	for k := 0; k < bm.N; k += 30 {
		j = append(j, b.jetonsDe(bm, b.compte(bm, nom("b", k), false), Recherche, 30)...)
	}
	bm.ResetTimer()
	for i := range bm.N {
		if f, err := b.a.Rechercher([]byte("lea"), nil, j[i]); f == nil || err != nil {
			bm.Fatal(err)
		}
	}
}

// BenchmarkEmettreJetons : POST /api/directory/tokens pour le lot de l'appareil (5 jetons de
// recherche, 2 de demande) : vérification des demandes, limite du compte, 7 signatures aveugles
// RSA-2048 (clés du jour en cache).
func BenchmarkEmettreJetons(bm *testing.B) {
	b := nouveauBanc(bm)
	// 4 lots par compte : 20 jetons de recherche sur 30, 8 de demande sur 20 par jour.
	hs := make([][16]byte, (bm.N+3)/4)
	for i := range hs {
		hs[i] = b.compte(bm, nom("j", i), false)
	}
	rr, _ := b.requetesJetons(bm, Recherche, 5)
	rd, _ := b.requetesJetons(bm, Demande, 2)
	bm.ResetTimer()
	for i := range bm.N {
		if _, _, err := b.a.EmettreJetons(hs[i/4], rr, rd); err != nil {
			bm.Fatal(err)
		}
	}
}

// BenchmarkSuggerer : POST /api/directory/suggest sur 1 000 entrées « trouvables » de même début
// de 3 caractères : « lea » (1 000 commencent par lui, 5 rendues) ; « leao » (aucune, pire cas :
// toutes les entrées de début « lea » lues dans l'index, sans table). Jeton vérifié et dépensé.
func BenchmarkSuggerer(bm *testing.B) {
	b := nouveauBanc(bm)
	for i := range 1000 {
		b.inscrit(bm, nom("lea", i), Trouvable, "", 1)
	}
	for _, c := range []struct {
		nom, debut string
		n          int
	}{{"1000", "lea", SuggestionsMax}, {"aucune", "leao", 0}} {
		bm.Run(c.nom, func(bm *testing.B) {
			var j [][]byte
			for k := 0; k < bm.N; k += 30 {
				j = append(j, b.jetonsDe(bm, b.compte(bm, nom(c.nom+"b", int(numero.Add(1))), false), Recherche, 30)...)
			}
			bm.ResetTimer()
			for i := range bm.N {
				if p, err := b.a.Suggerer(c.debut, j[i]); len(p) != c.n || err != nil {
					bm.Fatal(len(p), err)
				}
			}
		})
	}
}

// nom : pseudo distinct pour chaque i (chiffres d'un alphabet sans sosies : aucune forme
// canonique commune).
func nom(prefixe string, i int) string {
	const alpha = "abcdefghjknpqrstuvwxyz23456789"
	p := prefixe
	for {
		p += string(alpha[i%len(alpha)])
		if i /= len(alpha); i == 0 {
			return p
		}
	}
}
