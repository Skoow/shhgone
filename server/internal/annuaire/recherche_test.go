package annuaire

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"database/sql"
	"errors"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/cloudflare/circl/blindsign/blindrsa"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/privacypass"
)

// requetesJetons : n demandes de jetons de la sorte so, faites côté appareil avec circl comme le
// moteur (vecteurs de paiement/privacypass.json), et de quoi finaliser leurs signatures.
func (b *banc) requetesJetons(t testing.TB, so Sorte, n int) ([][]byte, func([][]byte) [][]byte) {
	t.Helper()
	cl, err := b.a.Cles(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	var spki []byte
	for _, c := range cl {
		if c.Sorte == so && c.Jour == cl[0].Jour {
			spki = c.SPKI
		}
	}
	return b.aveugler(t, spki, n)
}

// aveugler : n demandes pour la clé spki, et de quoi finaliser leurs signatures.
func (b *banc) aveugler(t testing.TB, spki []byte, n int) ([][]byte, func([][]byte) [][]byte) {
	t.Helper()
	pk, err := x509.ParsePKCS1PublicKey(spki[72:])
	if err != nil {
		t.Fatal(err)
	}
	c, _ := blindrsa.NewClient(blindrsa.SHA384PSSDeterministic, pk)
	kid := sha256.Sum256(spki)
	dd := sha256.Sum256(privacypass.Defi(b.a.Emetteur()))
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
	js, err := b.emettre(t, h, so, n)
	if err != nil {
		t.Fatal(err)
	}
	return js
}

// emettre : jetonsDe, avec l'erreur du service.
func (b *banc) emettre(t testing.TB, h [16]byte, so Sorte, n int) ([][]byte, error) {
	t.Helper()
	cle := so
	if !b.a.signalements && so == SorteSignalement {
		cle = Recherche
	}
	reqs, finir := b.requetesJetons(t, cle, n)
	r := slices.Index(sortes[:], so)
	var l Lots
	l[r] = reqs
	sigs, err := b.a.EmettreJetons(context.Background(), b.courante(h), l)
	if err != nil {
		return nil, err
	}
	return finir(sigs[r]), nil
}

// inscrit : compte de pseudo p, entrée au niveau n nk KeyPackages (le
// dernier de dernier recours).
func (b *banc) inscrit(t testing.TB, p string, n Niveau, nk int) ([16]byte, Ecriture, [][]byte) {
	t.Helper()
	h := b.compte(t, p)
	e := nouvelleIdentite().ecriture(p, n)
	if _, err := b.a.EcrireEntree(b.courante(h), e); err != nil {
		t.Fatal(err)
	}
	k := kps(nk)
	if err := b.a.PoserKeyPackages(b.courante(h), k, nk-1); err != nil {
		t.Fatal(err)
	}
	return h, e, k
}

var numero atomic.Int64

// compteur : lectures de la base, comptées.
type compteur struct {
	lectures
	n int64
}

func (c *compteur) QueryRow(q string, args ...any) *sql.Row {
	c.n++
	return c.lectures.QueryRow(q, args...)
}

func (c *compteur) Query(q string, args ...any) (*sql.Rows, error) {
	c.n++
	return c.lectures.Query(q, args...)
}

// Absent, « introuvable » : même résultat (nil), même nombre de requêtes SQL ; boîte inconnue : nil, jeton de demande dépensé.
func TestRechercheAbsentEtIntrouvableIdentiques(t *testing.T) {
	b := nouveauBanc(t)
	compte := &compteur{lectures: b.a.lecture}
	b.a.lecture = compte
	b.inscrit(t, "bob", Introuvable, 2)
	f := b.fenetre(t)
	cas := map[string]func() (*Fiche, error){
		"absent":      func() (*Fiche, error) { return b.a.Rechercher([]byte("zoe"), f) },
		"introuvable": func() (*Fiche, error) { return b.a.Rechercher([]byte("bob"), f) },
	}
	n := map[string]int64{}
	for nom, f := range cas {
		avant := compte.n
		r, err := f()
		n[nom] = compte.n - avant
		if r != nil || err != nil {
			t.Errorf("%s : %v, %v", nom, r, err)
		}
	}
	for nom, x := range n {
		if x == 0 || x != n["absent"] {
			t.Errorf("%s : %d requêtes, absent : %d", nom, x, n["absent"])
		}
	}
	var boite [16]byte
	rand.Read(boite[:])
	j := b.jetonsDe(t, b.compte(t, "moi"), Demande, 1)[0]
	if r, err := b.parQR(boite, j); r != nil || err != nil {
		t.Fatal(r, err)
	}
	if _, err := b.parQR(boite, j); !errors.Is(err, ErrJeton) {
		t.Fatal("jeton dépensé accepté de nouveau :", err)
	}
}

// Trouvable : la fiche, sans KeyPackage, quelle que soit la casse du nom cherché.
func TestRechercheTrouvable(t *testing.T) {
	b := nouveauBanc(t)
	_, e, _ := b.inscrit(t, "Le_a", Trouvable, 2)
	f, err := b.a.Rechercher([]byte("LE_A"), b.fenetre(t))
	if err != nil || f == nil || f.IK != e.IK || f.Boite != Boite(e.SBoite) || f.CertCle != e.CertCle || !bytes.Equal(f.CleDemandes, e.CleDemandes) || f.KP != nil {
		t.Fatal(f, err)
	}
}

// Un jeton ne sert qu'une fois, et seulement pour sa sorte ; le lendemain encore, pas après.
func TestJetonUneFois(t *testing.T) {
	b := nouveauBanc(t)
	h := b.compte(t, "moi")
	jr := b.jetonsDe(t, h, Recherche, 2)
	jd := b.jetonsDe(t, h, Demande, 1)
	if _, err := b.a.OuvrirFenetre(jr[0]); err != nil {
		t.Fatal(err)
	}
	if _, err := b.a.OuvrirFenetre(jr[0]); !errors.Is(err, ErrJeton) {
		t.Fatal("rejoué :", err)
	}
	if _, err := b.a.OuvrirFenetre(jd[0]); !errors.Is(err, ErrJeton) {
		t.Fatal("jeton de demande pour une recherche :", err)
	}
	if _, err := b.parQR([16]byte{}, jr[1]); !errors.Is(err, ErrJeton) {
		t.Fatal("jeton de recherche pour une boîte :", err)
	}
	faux := bytes.Clone(jr[1])
	faux[len(faux)-1] ^= 1
	if _, err := b.a.OuvrirFenetre(faux); !errors.Is(err, ErrJeton) {
		t.Fatal("signature fausse :", err)
	}
	b.clk.Add(24 * time.Hour)
	if _, err := b.a.OuvrirFenetre(jr[1]); err != nil {
		t.Fatal("lendemain :", err)
	}
	if _, err := b.a.OuvrirFenetre(jr[0]); !errors.Is(err, ErrJeton) {
		t.Fatal("dépensé la veille, rejoué :", err)
	}
	j := b.jetonsDe(t, h, Recherche, 1)
	b.clk.Add(48 * time.Hour)
	if _, err := b.a.OuvrirFenetre(j[0]); !errors.Is(err, ErrJeton) {
		t.Fatal("surlendemain :", err)
	}
	if err := b.a.Purger(); err != nil {
		t.Fatal(err)
	}
	if got := b.compter(t, `SELECT count(*) FROM annuaire_cles WHERE jour < ?`, b.clk.Now().Unix()/86400*86400-86400); got != 0 {
		t.Errorf("%d clés anciennes gardées", got)
	}
	if got := b.compter(t, `SELECT count(*) FROM annuaire_depenses`); got != 0 {
		t.Errorf("%d dépenses anciennes gardées", got)
	}
}

// Compte déjà dans la file des signatures (privacypass.File) : ErrOccupe et rien n'est compté.
func TestJetonsFile(t *testing.T) {
	b := nouveauBanc(t)
	h := b.compte(t, "moi")
	cl, _ := b.a.Cles(t.Context())
	req := append([]byte{0, 2, sha256.Sum256(cl[0].SPKI)[31]}, make([]byte, 256)...)
	rendre, err := b.a.jetons.file.Prendre(t.Context(), h)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := b.a.EmettreJetons(context.Background(), b.courante(h), Lots{{req}}); !errors.Is(err, privacypass.ErrOccupe) {
		t.Fatal("compte déjà dans la file :", err)
	}
	rendre()
	b.jetonsDe(t, h, Recherche, 30)
}

func TestSorteString(t *testing.T) {
	for s, nom := range map[Sorte]string{Recherche: "recherche", Demande: "demande", Identite: "identite", 0: "", 4: "", 255: ""} {
		if s.String() != nom {
			t.Errorf("%d : %q", s, s.String())
		}
	}
}

// Un KeyPackage ordinaire rendu est effacé ; épuisés, le dernier recours est rendu et reste.
func TestKeyPackageConsomme(t *testing.T) {
	b := nouveauBanc(t)
	hb, e, k := b.inscrit(t, "lea", Trouvable, 3)
	j := b.jetonsDe(t, b.compte(t, "moi"), Demande, 4)
	for i, attendu := range [][]byte{k[0], k[1], k[2], k[2]} {
		f, err := b.parQR(Boite(e.SBoite), j[i])
		if err != nil || f == nil || !bytes.Equal(f.KP, attendu) {
			t.Fatalf("recherche %d : %v", i, err)
		}
	}
	if got := b.compter(t, `SELECT count(*) FROM kp WHERE id=? AND dernier_recours=1`, hb[:]); got != 1 ||
		b.compter(t, `SELECT count(*) FROM kp WHERE id=?`, hb[:]) != 1 {
		t.Fatal("dernier recours effacé ou ordinaires gardés")
	}
	// Une entrée sans KeyPackage n'est pas utilisable : absente.
	if _, err := b.db.Exec(`DELETE FROM kp WHERE id=?`, hb[:]); err != nil {
		t.Fatal(err)
	}
	if f, err := b.parQR(Boite(e.SBoite), b.jetonsDe(t, hb, Demande, 1)[0]); f != nil || err != nil {
		t.Fatal(f, err)
	}
}

// Lot reposé tel quel (appareil qui republie après une écriture perdue) : un KeyPackage ordinaire
// déjà donné n'est jamais redonné ; un lot neuf oublie leurs empreintes.
func TestKeyPackageReposeJamaisRedonne(t *testing.T) {
	b := nouveauBanc(t)
	hb, e, k := b.inscrit(t, "lea", Trouvable, 3)
	j := b.jetonsDe(t, b.compte(t, "moi"), Demande, 3)
	donne := func(i int, attendu []byte) {
		t.Helper()
		if f, err := b.parQR(Boite(e.SBoite), j[i]); err != nil || f == nil || !bytes.Equal(f.KP, attendu) {
			t.Fatalf("demande %d : %v", i, err)
		}
	}
	donne(0, k[0])
	if err := b.a.PoserKeyPackages(b.courante(hb), k, 2); err != nil {
		t.Fatal(err)
	}
	donne(1, k[1])
	if err := b.a.PoserKeyPackages(b.courante(hb), k, 2); err != nil {
		t.Fatal(err)
	}
	donne(2, k[2])
	if got := b.compter(t, `SELECT count(*) FROM kp_pris WHERE id=?`, hb[:]); got != 2 {
		t.Fatal(got, "empreintes")
	}
	neufs := kps(3)
	if err := b.a.PoserKeyPackages(b.courante(hb), neufs, 2); err != nil {
		t.Fatal(err)
	}
	if b.compter(t, `SELECT count(*) FROM kp_pris WHERE id=?`, hb[:]) != 0 || b.compter(t, `SELECT count(*) FROM kp WHERE id=?`, hb[:]) != 3 {
		t.Fatal("lot neuf : empreintes gardées ou KeyPackages écartés")
	}
}

// parQR : clé par boîte, QR à l'instant affiché.
func (b *banc) parQR(boite [16]byte, jeton []byte) (*Fiche, error) {
	b.a.qrs.actifs[boite] = []qrActif{{[32]byte{7}, b.clk.Now().Add(ValiditeQR)}}
	return b.a.CleParBoite(boite, Invitation{QR: &[32]byte{7}}, jeton)
}

// Un QR ne vaut que ValiditeQR après son affichage ; celui d'avant aussi, si l'appareil dit qu'il n'a pas servi, jamais
// plus de deux ; sans QR, il faut le nom de l'identité trouvable. Toujours la même réponse, jeton dépensé.
func TestCleParBoiteInvitation(t *testing.T) {
	b := nouveauBanc(t)
	_, cache, _ := b.inscrit(t, "bob", Introuvable, 9)
	_, visible, _ := b.inscrit(t, "lea", Trouvable, 9)
	j := b.jetonsDe(t, b.compte(t, "moi"), Demande, 20)
	donne := func(quoi string, e Ecriture, i Invitation, attendu bool) {
		t.Helper()
		f, err := b.a.CleParBoite(Boite(e.SBoite), i, j[0])
		if err != nil || (f != nil) != attendu {
			t.Fatal(quoi, f, err)
		}
		j = j[1:]
	}
	qr := func(n byte) Invitation { return Invitation{QR: &[32]byte{n}} }
	nom := func(p string) Invitation { return Invitation{Pseudo: []byte(p)} }
	poser := func(e Ecriture, n byte, garde bool) {
		t.Helper()
		if err := b.a.PoserQR(Boite(e.SBoite), e.SBoite, [32]byte{n}, garde); err != nil {
			t.Fatal(err)
		}
	}
	donne("rien d'affiché", cache, qr(0), false)
	donne("introuvable par son nom", cache, nom("bob"), false)
	donne("par son nom", visible, nom("lea"), true)
	donne("sous un autre nom", visible, nom("bob"), false)
	donne("nom mal formé", visible, nom("é"), false)
	poser(cache, 1, true)
	donne("affiché", cache, qr(1), true)
	donne("d'une autre boîte", visible, qr(1), false)
	poser(cache, 2, false)
	donne("remplacé", cache, qr(1), false)
	donne("le neuf", cache, qr(2), true)
	b.clk.Add(time.Minute)
	poser(cache, 3, true)
	donne("celui d'avant, pas servi", cache, qr(2), true)
	poser(cache, 6, true)
	donne("deux avant", cache, qr(2), false)
	donne("celui d'avant", cache, qr(3), true)
	poser(cache, 7, false)
	donne("celui d'avant a servi", cache, qr(6), false)
	poser(cache, 2, false)
	b.clk.Add(ValiditeQR - time.Second)
	donne("juste avant la fin", cache, qr(2), true)
	b.clk.Add(time.Second)
	donne("vieille photo", cache, qr(2), false)
	if err := b.a.PoserQR(Boite(cache.SBoite), visible.SBoite, [32]byte{3}, true); !errors.Is(err, ErrPreuve) {
		t.Fatal("secret d'une autre boîte :", err)
	}
	// Boîte sans identité : rien en mémoire ; les QR finis en sortent.
	poser(Ecriture{SBoite: [32]byte{9}}, 4, true)
	poser(visible, 5, true)
	if n := len(b.a.qrs.actifs); n != 1 {
		t.Fatal(n, "QR en mémoire")
	}
}

// Clé par boîte (QR) : tout niveau, jeton de demande, KeyPackage consommé comme la recherche.
func TestCleParBoite(t *testing.T) {
	b := nouveauBanc(t)
	_, e, k := b.inscrit(t, "bob", Introuvable, 2)
	j := b.jetonsDe(t, b.compte(t, "moi"), Demande, 2)
	f, err := b.parQR(Boite(e.SBoite), j[0])
	if err != nil || f == nil || f.IK != e.IK || f.Boite != Boite(e.SBoite) || !bytes.Equal(f.KP, k[0]) {
		t.Fatal(f, err)
	}
	if f, err := b.parQR(Boite(e.SBoite), j[1]); err != nil || !bytes.Equal(f.KP, k[1]) {
		t.Fatal("second :", err)
	}
}

// Une nouvelle ik efface les KeyPackages de l'ancienne ; la même ik les garde.
func TestIKChangeEffaceKeyPackages(t *testing.T) {
	b := nouveauBanc(t)
	h, e, _ := b.inscrit(t, "lea", Trouvable, 3)
	if _, err := b.a.EcrireEntree(b.courante(h), e); err != nil || b.compter(t, `SELECT count(*) FROM kp WHERE id=?`, h[:]) != 3 {
		t.Fatal("même ik :", err)
	}
	if _, err := b.a.EcrireEntree(b.courante(h), nouvelleIdentite().ecriture("lea", Trouvable)); err != nil {
		t.Fatal(err)
	}
	if got := b.compter(t, `SELECT count(*) FROM kp WHERE id=?`, h[:]); got != 0 {
		t.Fatalf("%d KeyPackages de l'ancienne ik gardés", got)
	}
}

func (b *banc) suggerer(t testing.TB, debut string) []string {
	t.Helper()
	out, err := b.a.Suggerer(debut, b.fenetre(t))
	if err != nil {
		t.Fatal(err)
	}
	return out
}

func TestSuggestionsTrouvablesSeuls(t *testing.T) {
	b := nouveauBanc(t)
	b.inscrit(t, "Lea", Trouvable, 1)
	b.inscrit(t, "Leonie", Introuvable, 1)
	if got := strings.Join(b.suggerer(t, "leo"), ","); got != "" {
		t.Fatal(got)
	}
	if got := strings.Join(b.suggerer(t, "lea"), ","); got != "Lea" {
		t.Fatal(got)
	}
	// Devenu introuvable : retiré des suggestions.
	h := b.compte(t, "Leane")
	if _, err := b.a.EcrireEntree(b.courante(h), nouvelleIdentite().ecriture("Leane", Trouvable)); err != nil {
		t.Fatal(err)
	}
	if _, err := b.a.EcrireEntree(b.courante(h), nouvelleIdentite().ecriture("Leane", Introuvable)); err != nil {
		t.Fatal(err)
	}
	if got := strings.Join(b.suggerer(t, "lea"), ","); got != "Lea" {
		t.Fatal(got)
	}
}

// Tri : égal, puis plus court, puis alphabétique ; 5 au plus ; casse choisie rendue.
func TestSuggestionsTri(t *testing.T) {
	b := nouveauBanc(t)
	for _, p := range []string{"marco", "Marc", "mar", "Marcel", "marc_o2", "mara", "Marius", "maree"} {
		b.inscrit(t, p, Trouvable, 1)
	}
	if got := strings.Join(b.suggerer(t, "marc"), ","); got != "Marc,marco,Marcel,marc_o2" {
		t.Fatal(got)
	}
	if got := strings.Join(b.suggerer(t, "mar"), ","); got != "mar,mara,Marc,marco,maree" {
		t.Fatal(got)
	}
	// Plans : l'égal par annuaire_canon ; les autres dans l'ordre de l'index annuaire_suggestions,
	// qu'il couvre, sans tri (lecture arrêtée au LIMIT, quel que soit le nombre de comptes).
	if p := plan(t, b.db, sqlSuggestionEgale, "mar", 0); !strings.Contains(p, "annuaire_canon (canon=?)") {
		t.Fatal("égal :", p)
	}
	p := plan(t, b.db, sqlSuggestions, "mar", "mar", "mar{", 0, SuggestionsMax)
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
// puis l'ordre alphabétique des minuscules) sur 400 pseudos tirés au hasard (casse, séparateurs, chiffres) et des débuts de 3 à 6 caractères.
func TestSuggestionsMemeOrdreQueLeTriComplet(t *testing.T) {
	const triComplet = `SELECT pseudo_affiche FROM annuaire WHERE canon >= ? AND canon < ?
		ORDER BY canon <> ?, length(pseudo_affiche), lower(pseudo_affiche) LIMIT ?`
	b := nouveauBanc(t)
	const alpha = "aAbeElLmMoO01iI_"
	vus := map[string]bool{}
	var canons []string
	for len(canons) < 400 {
		var r [12]byte
		rand.Read(r[:])
		p := []byte("le")
		for _, x := range r[:2+int(r[0])%8] {
			p = append(p, alpha[int(x)%len(alpha)])
		}
		c := strings.ToLower(string(p))
		if !compte.PseudoExactForme(p) || vus[c] {
			continue
		}
		vus[c] = true
		canons = append(canons, c)
		b.inscrit(t, string(p), Trouvable, 1)
	}
	f := b.fenetre(t)
	essais := 0
	for _, c := range canons {
		for n := 3; n <= 6 && n <= len(c) && essais < 30; n += 3 {
			d := c[:n]
			got, err := b.a.Suggerer(d, f)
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
	f := b.fenetre(t)
	for range SuggestionsParFenetre {
		for _, d := range []string{"", "le", "Lea", "_ea", "léa", "le a", strings.Repeat("a", 25)} {
			if _, err := b.a.Suggerer(d, f); !errors.Is(err, ErrRequete) {
				t.Errorf("%q : %v", d, err)
			}
		}
	}
	// Refusés avant la fenêtre : elle n'a rien compté.
	if _, err := b.a.Suggerer("lea", f); err != nil {
		t.Fatal(err)
	}
}

// Début d'un pseudo : 3 à 24 caractères permis, en minuscules.
func TestDebutValide(t *testing.T) {
	for d, ok := range map[string]bool{"lin": true, "m1a": true, "l_a": true, "le-a": false, strings.Repeat("a", 24): true,
		"li": false, "Lin": false, "_li": false, "l a": false, "lé": false, "lin{": false, strings.Repeat("a", 25): false} {
		if debutValide(d) != ok {
			t.Error(d, !ok)
		}
	}
}

// fenetres : n fenêtres de recherche (OuvrirFenetre), une par jeton.
func (b *banc) fenetres(t testing.TB, n int) [][16]byte {
	t.Helper()
	var out [][16]byte
	for len(out) < n {
		for _, j := range b.jetonsDe(t, b.compte(t, nom("fens", int(numero.Add(1)))), Recherche, min(100, n-len(out))) {
			f, err := b.a.OuvrirFenetre(j)
			if err != nil {
				t.Fatal(err)
			}
			out = append(out, f)
		}
	}
	return out
}

// BenchmarkRecherche : POST /api/directory/search sans la pile HTTP, une recherche trouvée dans
// une fenêtre ouverte (fiche sans KeyPackage) sur un annuaire de 1 000 entrées.
func BenchmarkRecherche(bm *testing.B) {
	b := nouveauBanc(bm)
	for i := range 1000 {
		b.inscrit(bm, nom("usr", i), Trouvable, 1)
	}
	b.inscrit(bm, "lea", Trouvable, 1)
	f := b.fenetres(bm, (bm.N+RecherchesParFenetre-1)/RecherchesParFenetre)
	bm.ResetTimer()
	for i := range bm.N {
		if f, err := b.a.Rechercher([]byte("lea"), f[i/RecherchesParFenetre]); f == nil || err != nil {
			bm.Fatal(err)
		}
	}
}

// BenchmarkEmettreJetons : POST /api/directory/tokens pour le lot de l'appareil (5 jetons de
// recherche, 2 de demande) : vérification des demandes, limite du compte, 7 signatures aveugles
// RSA-2048 (clés du jour en cache).
func BenchmarkEmettreJetons(bm *testing.B) {
	b := nouveauBanc(bm)
	// 4 lots par compte : 20 jetons de recherche sur 100, 8 de demande sur 150 par jour.
	hs := make([][16]byte, (bm.N+3)/4)
	for i := range hs {
		hs[i] = b.compte(bm, nom("jeton", i))
	}
	rr, _ := b.requetesJetons(bm, Recherche, 5)
	rd, _ := b.requetesJetons(bm, Demande, 2)
	bm.ResetTimer()
	for i := range bm.N {
		if _, err := b.a.EmettreJetons(context.Background(), b.courante(hs[i/4]), Lots{rr, rd}); err != nil {
			bm.Fatal(err)
		}
	}
}

// BenchmarkSuggerer : POST /api/directory/suggest sur 1 000 entrées « trouvables » de même début
// de 3 caractères : « lea » (1 000 commencent par lui, 5 rendues) ; « leao » (aucune, pire cas :
// toutes les entrées de début « lea » lues dans l'index, sans table). Dans une fenêtre ouverte.
func BenchmarkSuggerer(bm *testing.B) {
	b := nouveauBanc(bm)
	for i := range 1000 {
		b.inscrit(bm, nom("lea", i), Trouvable, 1)
	}
	for _, c := range []struct {
		nom, debut string
		n          int
	}{{"1000", "lea", SuggestionsMax}, {"aucune", "leao", 0}} {
		bm.Run(c.nom, func(bm *testing.B) {
			f := b.fenetres(bm, (bm.N+SuggestionsParFenetre-1)/SuggestionsParFenetre)
			bm.ResetTimer()
			for i := range bm.N {
				if p, err := b.a.Suggerer(c.debut, f[i/SuggestionsParFenetre]); len(p) != c.n || err != nil {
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

// BenchmarkPoserKeyPackages : PUT des 20 KeyPackages du compte, pire cas : lot reposé tel quel
// après que ses 19 ordinaires ont été donnés (19 empreintes lues, toutes regardées, gardées).
func BenchmarkPoserKeyPackages(bm *testing.B) {
	b := nouveauBanc(bm)
	h, _, k := b.inscrit(bm, "lea", Trouvable, 20)
	for _, kp := range k[:19] {
		e := sha256.Sum256(kp)
		if _, err := b.db.Exec(`INSERT INTO kp_pris(id, e) VALUES(?,?)`, h[:], e[:]); err != nil {
			bm.Fatal(err)
		}
	}
	bm.ResetTimer()
	for range bm.N {
		if err := b.a.PoserKeyPackages(b.courante(h), k, 19); err != nil {
			bm.Fatal(err)
		}
	}
}

// BenchmarkCleParBoite : fiche et KeyPackage ordinaire donnés contre un jeton (vérifié et dépensé).
func BenchmarkCleParBoite(bm *testing.B) {
	b := nouveauBanc(bm)
	h, e, k := b.inscrit(bm, "lea", Introuvable, 20)
	bx := Boite(e.SBoite)
	var j [][]byte
	for k := 0; k < bm.N; k += 20 {
		j = append(j, b.jetonsDe(bm, b.compte(bm, nom("dep", k)), Demande, 20)...)
	}
	bm.ResetTimer()
	for i := range bm.N {
		if i%19 == 18 {
			bm.StopTimer()
			if err := b.a.PoserKeyPackages(b.courante(h), k, 19); err != nil {
				bm.Fatal(err)
			}
			bm.StartTimer()
		}
		if f, err := b.parQR(bx, j[i]); err != nil || f == nil {
			bm.Fatal(i, err)
		}
	}
}

// BenchmarkEffacerEntree : entrée et 20 KeyPackages effacés ; reposés hors du temps mesuré.
func BenchmarkEffacerEntree(bm *testing.B) {
	b := nouveauBanc(bm)
	h, e, k := b.inscrit(bm, "lea", Trouvable, 20)
	for i := range bm.N {
		if i > 0 {
			bm.StopTimer()
			if _, err := b.a.EcrireEntree(b.courante(h), e); err != nil {
				bm.Fatal(err)
			}
			if err := b.a.PoserKeyPackages(b.courante(h), k, 19); err != nil {
				bm.Fatal(err)
			}
			bm.StartTimer()
		}
		if err := b.a.EffacerEntree(b.courante(h)); err != nil {
			bm.Fatal(err)
		}
	}
}

// Identité ajoutée échue que la passe quotidienne n'a pas encore effacée : absente de la recherche
// et de la clé par boîte (aucun KeyPackage pris), et sa boîte ne garde plus rien ; la veille, tout
// marche.
func TestIdentiteEchueAbsente(t *testing.T) {
	b := nouveauBanc(t)
	h, e, k := b.inscrit(t, "velo", Trouvable, 2)
	jour := b.clk.Now().Unix() / jourS * jourS
	j := b.jetonsDe(t, b.compte(t, "moi"), Demande, 4)
	boite := Boite(e.SBoite)
	for i, c := range []struct {
		fin  int64
		vive bool
	}{{jour + jourS, true}, {jour, false}} {
		if _, err := b.db.Exec(`UPDATE annuaire SET h=NULL, p_exact=zeroblob(32), jetable=1, fin_jour=? WHERE id=?`,
			c.fin, h[:]); err != nil {
			t.Fatal(err)
		}
		if f, err := b.a.Rechercher([]byte("velo"), b.fenetre(t)); err != nil || (f != nil) != c.vive {
			t.Fatal(c, "recherche :", f, err)
		}
		if f, err := b.parQR(boite, j[2*i]); err != nil || (f != nil) != c.vive || c.vive && !bytes.Equal(f.KP, k[0]) {
			t.Fatal(c, "clé par boîte :", f, err)
		}
		if err := b.a.Deposer(boite, demande(), j[2*i+1]); err != nil {
			t.Fatal(err)
		}
		if n := b.compter(t, `SELECT count(*) FROM demandes`); n != 1 {
			t.Fatal(c, n, "demandes gardées")
		}
	}
	if n := b.compter(t, `SELECT count(*) FROM kp`); n != 1 {
		t.Fatal(n, "KeyPackages : un seul devait être pris")
	}
}
