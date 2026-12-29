package annuaire

import (
	"bytes"
	"crypto/ed25519"
	"crypto/rand"
	"database/sql"
	"encoding/binary"
	"errors"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/limits"
)

type horloge struct {
	mu sync.Mutex
	t  time.Time
}

func (h *horloge) Now() time.Time      { h.mu.Lock(); defer h.mu.Unlock(); return h.t }
func (h *horloge) Add(d time.Duration) { h.mu.Lock(); h.t = h.t.Add(d); h.mu.Unlock() }

// banc : comptes.db neuve, service du compte (changement de pseudo, suppression) et annuaire.
type banc struct {
	db   *sql.DB
	clk  *horloge
	cles compte.Cles
	c    *compte.Service
	a    *Service
}

func nouveauBanc(t testing.TB) *banc {
	t.Helper()
	db, err := compte.OuvrirBase(filepath.Join(t.TempDir(), "comptes.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	return bancSur(t, db)
}

func bancSur(t testing.TB, db *sql.DB) *banc {
	t.Helper()
	var err error
	b := &banc{db: db, clk: &horloge{t: time.Date(2026, 12, 14, 10, 0, 0, 0, time.UTC)}}
	rand.Read(b.cles.Pseudo[:])
	rand.Read(b.cles.Annuaire[:])
	lim := limits.New(b.clk.Now)
	if b.c, err = compte.NewService(compte.Config{DB: db, Cles: b.cles, Limites: lim, Now: b.clk.Now, Max: 1000}); err != nil {
		t.Fatal(err)
	}
	if b.a, err = NewService(Config{DB: db, Cles: b.cles, Limites: lim, Now: b.clk.Now, Emetteur: "shhgone.test"}); err != nil {
		t.Fatal(err)
	}
	return b
}

// compte : un compte de pseudo affiché `pseudo` (p_exact posé) ; sansExact : compte d'avant le
// schéma 9 (p_exact NULL).
func (b *banc) compte(t testing.TB, pseudo string, sansExact bool) [16]byte {
	t.Helper()
	var h [16]byte
	rand.Read(h[:])
	canon, ok := compte.CanonPseudo([]byte(pseudo))
	if !ok {
		t.Fatal("pseudo de test :", pseudo)
	}
	pe, err := b.cles.EmpreintePseudo(canon)
	if err != nil {
		t.Fatal(err)
	}
	var px any
	if !sansExact {
		if pe, err = b.cles.EmpreinteExacte([]byte(pseudo)); err != nil {
			t.Fatal(err)
		}
		px = pe[:]
	}
	vr := make([]byte, 32)
	rand.Read(vr)
	jour := b.clk.Now().Unix() / 86400 * 86400
	mois := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC).Unix()
	if _, err := b.db.Exec(`INSERT INTO comptes(h, p_empreinte, pseudo_jour, v_r, env_r, blob_profil, gen_profil,
		blob_prive, gen_prive, cree_jour, vu_mois, p_exact) VALUES(?,?,0,?,zeroblob(60),zeroblob(4141),1,zeroblob(4141),1,?,?,?)`,
		h[:], pe[:], vr, jour-10*86400, mois, px); err != nil {
		t.Fatal(err)
	}
	return h
}

// jourBanc : jour de l'horloge d'un banc neuf (2026-12-14), jours depuis 1970 UTC.
const jourBanc = 20801

// identite : clé d'identité, clé de demandes (1 216 octets), son jour et son certificat.
type identite struct {
	priv ed25519.PrivateKey
	ik   [32]byte
	cle  []byte
	jour uint32
	cert [64]byte
}

// certCle : certificat de la clé de demandes cle du jour jour (énoncé écrit à part).
func certCle(priv ed25519.PrivateKey, jour uint32, cle []byte) [64]byte {
	m := binary.BigEndian.AppendUint32([]byte("shhgone/v3/cle-demandes"), jour)
	return [64]byte(ed25519.Sign(priv, append(m, cle...)))
}

// nouvelleIdentite : identité neuve, clé de demandes du jour du banc.
func nouvelleIdentite() identite {
	pub, priv, _ := ed25519.GenerateKey(rand.Reader)
	cle := make([]byte, TailleCleDemandes)
	rand.Read(cle)
	return identite{priv: priv, ik: [32]byte(pub), cle: cle, jour: jourBanc, cert: certCle(priv, jourBanc, cle)}
}

// cleDu : la même identité avec une clé de demandes neuve du jour jour.
func (id identite) cleDu(jour uint32) identite {
	id.cle = make([]byte, TailleCleDemandes)
	rand.Read(id.cle)
	id.jour, id.cert = jour, certCle(id.priv, jour, id.cle)
	return id
}

func (id identite) ecriture(pseudo string, n Niveau, code string) Ecriture {
	var sb [32]byte
	rand.Read(sb[:])
	e := Ecriture{Pseudo: []byte(pseudo), IK: id.ik, CleDemandes: id.cle, JourCle: id.jour, CertCle: id.cert, SBoite: sb, Niveau: n}
	if code != "" {
		e.Code = []byte(code)
	}
	return e
}

func (b *banc) cleRecherche(t testing.TB, h [16]byte) []byte {
	t.Helper()
	var c []byte
	if err := b.db.QueryRow(`SELECT cle_recherche FROM annuaire WHERE h=?`, h[:]).Scan(&c); err != nil {
		t.Fatal(err)
	}
	return c
}

func (b *banc) compter(t testing.TB, q string, args ...any) int {
	t.Helper()
	var n int
	if err := b.db.QueryRow(q, args...).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

// Trois niveaux (conception de la messagerie §6) : trouvable → EmpreinteExacte(pseudo) ; avec code
// → la même avec « # » ‖ code ; introuvable → NULL (l'entrée reste, pour le QR et les
// liens). L'entrée signée rendue porte le pseudo affiché, l'ik et le jour du serveur.
func TestEntreeNiveaux(t *testing.T) {
	b := nouveauBanc(t)
	h := b.compte(t, "Le-a", false)
	id := nouvelleIdentite()
	trouvable, _ := b.cles.EmpreinteExacte([]byte("le-a"))
	avecCode, err := b.cles.EmpreinteRecherche([]byte("LE-A"), []byte("0427"))
	if err != nil || avecCode == trouvable {
		t.Fatal(err)
	}
	pub := b.a.Cle()
	for _, c := range []struct {
		n    Niveau
		code string
		want []byte
	}{{Trouvable, "", trouvable[:]}, {AvecCode, "0427", avecCode[:]}, {Introuvable, "", nil}, {Trouvable, "", trouvable[:]}} {
		e, err := b.a.EcrireEntree(h, id.ecriture("Le-a", c.n, c.code))
		if err != nil {
			t.Fatal(c.n, err)
		}
		if got := b.cleRecherche(t, h); !bytes.Equal(got, c.want) {
			t.Errorf("niveau %d : cle_recherche %x, attendu %x", c.n, got, c.want)
		}
		p, ik, jour, ok := lireEntree(e, pub[:])
		if !ok || string(p) != "Le-a" || ik != id.ik || int64(jour) != b.clk.Now().Unix()/86400 {
			t.Errorf("niveau %d : entrée %q %x %d %v", c.n, p, ik, jour, ok)
		}
	}
	if n := b.compter(t, `SELECT count(*) FROM annuaire`); n != 1 {
		t.Fatalf("%d entrées", n)
	}
	// Code exigé au niveau « avec code », interdit aux autres, 4 chiffres ASCII.
	for _, c := range []struct {
		n    Niveau
		code string
	}{{AvecCode, ""}, {AvecCode, "123"}, {AvecCode, "12345"}, {AvecCode, "12a4"}, {AvecCode, "１２３４"},
		{Trouvable, "1234"}, {Introuvable, "1234"}, {0, ""}, {4, ""}} {
		if _, err := b.a.EcrireEntree(h, id.ecriture("Le-a", c.n, c.code)); !errors.Is(err, ErrRequete) {
			t.Errorf("niveau %d, code %q : %v", c.n, c.code, err)
		}
	}
	// Pseudo : celui du compte (casse ignorée, comme p_exact), jamais un sosie ni un autre.
	pose := id.ecriture("LE-A", Trouvable, "")
	if _, err := b.a.EcrireEntree(h, pose); err != nil {
		t.Error("casse :", err)
	}
	for _, p := range []string{"Lea", "le_a", "bob", "Le-a "} {
		if _, err := b.a.EcrireEntree(h, id.ecriture(p, Trouvable, "")); !errors.Is(err, compte.ErrPseudoAutre) &&
			!errors.Is(err, ErrRequete) {
			t.Errorf("%q : %v", p, err)
		}
	}
	// Compte d'avant le schéma 9 (p_exact NULL) : la forme canonique suffit.
	h2 := b.compte(t, "Bob", true)
	if _, err := b.a.EcrireEntree(h2, nouvelleIdentite().ecriture("b-o-b", Trouvable, "")); err != nil {
		t.Error("p_exact NULL :", err)
	}
	// Compte inconnu.
	var inconnu [16]byte
	if _, err := b.a.EcrireEntree(inconnu, id.ecriture("Le-a", Trouvable, "")); !errors.Is(err, compte.ErrSession) {
		t.Error("compte inconnu :", err)
	}
	// Boîte d'un autre compte (même s_boite) : refusée, rien n'est écrit.
	e3 := nouvelleIdentite().ecriture("Bob", Introuvable, "")
	boites := func() (b1, b2 []byte) {
		t.Helper()
		if err := errors.Join(b.db.QueryRow(`SELECT boite FROM annuaire WHERE h=?`, h[:]).Scan(&b1),
			b.db.QueryRow(`SELECT boite FROM annuaire WHERE h=?`, h2[:]).Scan(&b2)); err != nil {
			t.Fatal(err)
		}
		return b1, b2
	}
	av1, av2 := boites()
	e3.SBoite = pose.SBoite
	if _, err := b.a.EcrireEntree(h2, e3); !errors.Is(err, ErrBoitePrise) {
		t.Error("boîte prise :", err)
	}
	if ap1, ap2 := boites(); [16]byte(ap1) != Boite(pose.SBoite) || !bytes.Equal(av1, ap1) || !bytes.Equal(av2, ap2) {
		t.Error("boîte prise : une ligne a changé")
	}
	// Effacer : l'entrée et ses KeyPackages partent ; effacer deux fois ne fait rien.
	if err := b.a.PoserKeyPackages(h, kps(3), 0); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err := b.a.EffacerEntree(h); err != nil {
			t.Fatal(err)
		}
	}
	if b.compter(t, `SELECT count(*) FROM annuaire WHERE h=?`, h[:])+b.compter(t, `SELECT count(*) FROM kp WHERE id=?`, h[:]) != 0 {
		t.Error("entrée ou KeyPackages restés")
	}
}

// Certificat de la clé de demandes vérifié à l'écriture : faux, d'une autre ik, d'un autre jour,
// de l'ancien format (sans jour), clé de mauvaise taille : refusé, rien n'est écrit.
func TestCertCleRefuseALEcriture(t *testing.T) {
	b := nouveauBanc(t)
	h := b.compte(t, "lea", false)
	a, z := nouvelleIdentite(), nouvelleIdentite()
	cas := map[string]Ecriture{}
	e := a.ecriture("lea", Trouvable, "")
	e.CertCle = z.cert
	cas["autre certificat"] = e
	e = a.ecriture("lea", Trouvable, "")
	e.IK = z.ik
	cas["autre ik"] = e
	e = a.ecriture("lea", Trouvable, "")
	e.CleDemandes = z.cle
	cas["autre clé"] = e
	e = a.ecriture("lea", Trouvable, "")
	e.JourCle--
	cas["autre jour"] = e
	e = a.ecriture("lea", Trouvable, "")
	e.CertCle = [64]byte(ed25519.Sign(a.priv, append([]byte("shhgone/v2/cle-demandes"), a.cle...)))
	cas["certificat de la version 2"] = e
	e = a.ecriture("lea", Trouvable, "")
	e.CleDemandes = e.CleDemandes[1:]
	cas["clé courte"] = e
	e = a.ecriture("lea", Trouvable, "")
	e.CleDemandes = append(append([]byte{}, a.cle...), 0)
	cas["clé longue"] = e
	for nom, e := range cas {
		if _, err := b.a.EcrireEntree(h, e); !errors.Is(err, ErrRequete) {
			t.Errorf("%s : %v", nom, err)
		}
	}
	if n := b.compter(t, `SELECT count(*) FROM annuaire`); n != 0 {
		t.Fatalf("%d entrées écrites", n)
	}
}

// Changement de pseudo (casse seule ou non) : cle_recherche remise à NULL dans la même
// transaction, jusqu'à la prochaine écriture de l'appareil avec le nouveau pseudo.
func TestPseudoChangeMetAJour(t *testing.T) {
	b := nouveauBanc(t)
	h := b.compte(t, "lea", false)
	id := nouvelleIdentite()
	for _, c := range []struct{ ancien, nouveau, canon string }{{"lea", "Lea", "lea"}, {"Lea", "bob", "bob"}} {
		if _, err := b.a.EcrireEntree(h, id.ecriture(c.ancien, Trouvable, "")); err != nil {
			t.Fatal(err)
		}
		if b.cleRecherche(t, h) == nil {
			t.Fatal("cle_recherche NULL")
		}
		if err := b.c.ChangerPseudo(compte.Courante{H: h}, []byte(c.canon), []byte(c.nouveau)); err != nil {
			t.Fatal(err)
		}
		if got := b.cleRecherche(t, h); got != nil {
			t.Errorf("%s → %s : cle_recherche %x", c.ancien, c.nouveau, got)
		}
		if p, k := b.pseudoClair(t, h); p != nil || k != nil {
			t.Errorf("%s → %s : pseudo %s, canon %s gardés", c.ancien, c.nouveau, deref(p), deref(k))
		}
		// L'ancien pseudo n'est plus signé.
		if _, err := b.a.EcrireEntree(h, id.ecriture(c.ancien, Trouvable, "")); !strings.EqualFold(c.ancien, c.nouveau) && !errors.Is(err, compte.ErrPseudoAutre) {
			t.Errorf("ancien pseudo %s : %v", c.ancien, err)
		}
		if _, err := b.a.EcrireEntree(h, id.ecriture(c.nouveau, Trouvable, "")); err != nil {
			t.Fatal(err)
		}
		want, _ := b.cles.EmpreinteExacte([]byte(c.nouveau))
		if !bytes.Equal(b.cleRecherche(t, h), want[:]) {
			t.Error("nouvelle clé de recherche fausse")
		}
	}
}

// Suppression du compte (et toute autre suppression de la ligne comptes) : entrée et KeyPackages
// partent par cascade ; bannissement : tout de suite, sans attendre l'effacement du compte (D42-167).
func TestSuppressionCompteVideAnnuaire(t *testing.T) {
	b := nouveauBanc(t)
	h, autre := b.compte(t, "lea", false), b.compte(t, "bob", false)
	for _, x := range []struct {
		h [16]byte
		p string
	}{{h, "lea"}, {autre, "bob"}} {
		if _, err := b.a.EcrireEntree(x.h, nouvelleIdentite().ecriture(x.p, Trouvable, "")); err != nil {
			t.Fatal(err)
		}
		if err := b.a.PoserKeyPackages(x.h, kps(5), 4); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := b.c.Supprimer(compte.Courante{H: h, Recente: true}); err != nil {
		t.Fatal(err)
	}
	if n := b.compter(t, `SELECT count(*) FROM annuaire WHERE h=?`, h[:]) + b.compter(t, `SELECT count(*) FROM kp WHERE id=?`, h[:]); n != 0 {
		t.Errorf("%d lignes restées", n)
	}
	if b.compter(t, `SELECT count(*) FROM annuaire`) != 1 || b.compter(t, `SELECT count(*) FROM kp`) != 5 {
		t.Error("l'autre compte a perdu son entrée")
	}
	if _, err := b.c.Bannir(autre, 1); err != nil {
		t.Fatal(err)
	}
	if b.compter(t, `SELECT count(*) FROM annuaire`)+b.compter(t, `SELECT count(*) FROM kp`) != 0 {
		t.Error("bannissement : annuaire non vidé")
	}
}

func kps(n int) [][]byte {
	out := make([][]byte, n)
	for i := range out {
		out[i] = make([]byte, 2780)
		rand.Read(out[i])
	}
	return out
}

// KeyPackages : 1 à KPMax, exactement un de dernier recours, tailles bornées, entrée exigée ;
// une nouvelle liste remplace l'ancienne.
func TestKeyPackages(t *testing.T) {
	b := nouveauBanc(t)
	h := b.compte(t, "lea", false)
	if err := b.a.PoserKeyPackages(h, kps(2), 0); !errors.Is(err, ErrSansEntree) {
		t.Fatal("sans entrée :", err)
	}
	if _, err := b.a.EcrireEntree(h, nouvelleIdentite().ecriture("lea", Trouvable, "")); err != nil {
		t.Fatal(err)
	}
	trop := kps(1)[0]
	trop = append(trop, make([]byte, compte.KPTailleMax+1-len(trop))...)
	for nom, c := range map[string]struct {
		kps     [][]byte
		dernier int
	}{"aucun": {nil, 0}, "21": {kps(21), 0}, "dernier hors liste": {kps(2), 2}, "dernier négatif": {kps(2), -1},
		"trop court": {[][]byte{make([]byte, compte.KPTailleMin-1)}, 0}, "trop long": {[][]byte{trop}, 0}} {
		if err := b.a.PoserKeyPackages(h, c.kps, c.dernier); !errors.Is(err, ErrRequete) {
			t.Errorf("%s : %v", nom, err)
		}
	}
	for _, n := range []int{20, 1, 7} {
		l := kps(n)
		if err := b.a.PoserKeyPackages(h, l, n-1); err != nil {
			t.Fatal(n, err)
		}
		if got := b.compter(t, `SELECT count(*) FROM kp WHERE id=?`, h[:]); got != n {
			t.Errorf("%d KeyPackages, attendu %d", got, n)
		}
		var dernier []byte
		if err := b.db.QueryRow(`SELECT kp FROM kp WHERE id=? AND dernier_recours=1`, h[:]).Scan(&dernier); err != nil ||
			!bytes.Equal(dernier, l[n-1]) {
			t.Errorf("dernier recours : %v", err)
		}
	}
}

// Le serveur ne garde que les colonnes de la conception : au niveau « avec code » (comme
// « introuvable »), ni pseudo ni forme canonique, ni code, ni entrée signée, ni secret ; aucune
// valeur reçue n'est gardée en clair hors des colonnes publiques (ik, clé de demandes, certificat,
// boîte, KeyPackages). Pseudo en clair : niveau « trouvable » seul (TestPseudoClairTrouvableSeul).
func TestRienDeSecretStocke(t *testing.T) {
	b := nouveauBanc(t)
	h := b.compte(t, "Zoe-42", false)
	id := nouvelleIdentite()
	e, err := b.a.EcrireEntree(h, id.ecriture("Zoe-42", AvecCode, "9183"))
	if err != nil {
		t.Fatal(err)
	}
	for table, want := range map[string]string{
		"annuaire": "id:BLOB,h:BLOB,p_exact:BLOB,jetable:INTEGER,fin_jour:INTEGER,cle_recherche:BLOB,ik:BLOB,cle_demandes:BLOB,cert_cle:BLOB,boite:BLOB,jour_cle:INTEGER," +
			"pseudo_affiche:TEXT,canon:TEXT",
		"kp": "id:BLOB,n:INTEGER,kp:BLOB,dernier_recours:INTEGER",
	} {
		rows, err := b.db.Query(`SELECT name || ':' || type FROM pragma_table_info(?) ORDER BY cid`, table)
		if err != nil {
			t.Fatal(err)
		}
		var got []string
		for rows.Next() {
			var s string
			rows.Scan(&s)
			got = append(got, s)
		}
		rows.Close()
		if strings.Join(got, ",") != want {
			t.Errorf("%s : %s\nattendu %s", table, strings.Join(got, ","), want)
		}
	}
	// Aucune ligne ne contient le pseudo, sa forme canonique, le code ni la signature de l'entrée.
	var ligne []byte
	if err := b.db.QueryRow(`SELECT h || ifnull(cle_recherche, x'') || ik || cle_demandes || cert_cle || boite || jour_cle ||
		ifnull(pseudo_affiche, '') || ifnull(canon, '') FROM annuaire`).Scan(&ligne); err != nil {
		t.Fatal(err)
	}
	for _, x := range [][]byte{[]byte("Zoe-42"), []byte("zoe42"), []byte("zoe-42"), []byte("9183"), e[len(e)-64:]} {
		if bytes.Contains(bytes.ToLower(ligne), bytes.ToLower(x)) {
			t.Errorf("%q gardé", x)
		}
	}
	// Seule date gardée : le jour de la clé de demandes, celui que l'appareil annonce.
	var jour int64
	b.db.QueryRow(`SELECT jour_cle FROM annuaire`).Scan(&jour)
	if jour != int64(id.jour)*86400 {
		t.Errorf("jour_cle %d : pas le jour de la clé", jour)
	}
}

// Entrée signée : jour du serveur en jours depuis 1970 (UTC), gros-boutiste ; longueur ‖ pseudo
// ‖ ik ‖ jour ‖ sig.
func TestEntreeFormat(t *testing.T) {
	var g [32]byte
	s := NouveauSignataire(g)
	var ik [32]byte
	ik[0] = 9
	e := s.entree([]byte("lea"), ik, 20801, false)
	if len(e) != 1+3+32+4+64 || e[0] != 3 || string(e[1:4]) != "lea" || !bytes.Equal(e[4:36], ik[:]) ||
		binary.BigEndian.Uint32(e[36:40]) != 20801 {
		t.Fatalf("%x", e)
	}
	pub := s.Publique()
	if !ed25519.Verify(pub[:], append([]byte("shhgone/v1/annuaire\x03lea"), append(ik[:], e[36:40]...)...), e[40:]) {
		t.Fatal("signature")
	}
}

// Aucune limite d'écriture par compte (décision du propriétaire du 15 décembre) : 200 écritures
// de suite (entrée, KeyPackages, effacement) dans la même heure passent.
func TestAnnuaireSansLimiteDEcriture(t *testing.T) {
	b := nouveauBanc(t)
	h := b.compte(t, "lea", false)
	id := nouvelleIdentite()
	e := id.ecriture("lea", Trouvable, "")
	for i := range 200 {
		var err error
		switch i % 3 {
		case 0:
			_, err = b.a.EcrireEntree(h, e)
		case 1:
			err = b.a.PoserKeyPackages(h, kps(2), 1)
		case 2:
			err = b.a.EffacerEntree(h)
		}
		if err != nil {
			t.Fatal(i, err)
		}
	}
}

func BenchmarkEcrireEntree(bm *testing.B) {
	b := nouveauBanc(bm)
	h := b.compte(bm, "lea", false)
	e := nouvelleIdentite().ecriture("lea", AvecCode, "1234")
	for bm.Loop() {
		if _, err := b.a.EcrireEntree(h, e); err != nil {
			bm.Fatal(err)
		}
	}
}

// pseudoClair : pseudo_affiche et canon de l'entrée de h (nil : NULL).
func (b *banc) pseudoClair(t testing.TB, h [16]byte) (*string, *string) {
	t.Helper()
	var p, k sql.NullString
	if err := b.db.QueryRow(`SELECT pseudo_affiche, canon FROM annuaire WHERE h=?`, h[:]).Scan(&p, &k); err != nil {
		t.Fatal(err)
	}
	var pp, kk *string
	if p.Valid {
		pp = &p.String
	}
	if k.Valid {
		kk = &k.String
	}
	return pp, kk
}

// Suggestions en tapant (décision du propriétaire du 14 décembre ; route : tâche 6) : pseudo
// affiché et forme canonique gardés en clair au niveau « trouvable » seulement, tels qu'envoyés
// (casse choisie) après vérification contre le compte ; vidés aux niveaux « avec code » et
// « introuvable », et au changement de pseudo.
func TestPseudoClairTrouvableSeul(t *testing.T) {
	b := nouveauBanc(t)
	h := b.compte(t, "Eric-33", false)
	id := nouvelleIdentite()
	for _, c := range []struct {
		n             Niveau
		code, pseudo  string
		affiche, cano string
	}{{Trouvable, "", "Eric-33", "Eric-33", "eric-33"}, {AvecCode, "1234", "Eric-33", "", ""},
		{Trouvable, "", "Eric-33", "Eric-33", "eric-33"}, {Introuvable, "", "Eric-33", "", ""},
		{Trouvable, "", "ERIC-33", "ERIC-33", "eric-33"}} {
		if _, err := b.a.EcrireEntree(h, id.ecriture(c.pseudo, c.n, c.code)); err != nil {
			t.Fatal(err)
		}
		p, k := b.pseudoClair(t, h)
		if c.affiche == "" {
			if p != nil || k != nil {
				t.Errorf("niveau %d : pseudo %s, canon %s gardés", c.n, deref(p), deref(k))
			}
			continue
		}
		if p == nil || k == nil || *p != c.affiche || *k != c.cano {
			t.Errorf("niveau %d : pseudo %s, canon %s", c.n, deref(p), deref(k))
		}
	}
	if err := b.c.ChangerPseudo(compte.Courante{H: h}, []byte("bob"), []byte("Bob")); err != nil {
		t.Fatal(err)
	}
	if p, k := b.pseudoClair(t, h); p != nil || k != nil {
		t.Error("changement de pseudo : pseudo gardé")
	}
	// Refusé (autre pseudo) : rien n'est écrit, l'ancien état reste.
	if _, err := b.a.EcrireEntree(h, id.ecriture("Eric-33", Trouvable, "")); !errors.Is(err, compte.ErrPseudoAutre) {
		t.Fatal(err)
	}
	if p, _ := b.pseudoClair(t, h); p != nil {
		t.Error("pseudo refusé gardé")
	}
	// La base refuse un pseudo clair sans clé de recherche, ou l'un sans l'autre.
	for _, q := range []string{`UPDATE annuaire SET pseudo_affiche='Bob', canon='bob', cle_recherche=NULL`,
		`UPDATE annuaire SET pseudo_affiche='Bob', canon=NULL`} {
		if _, err := b.db.Exec(q); err == nil {
			t.Errorf("%s accepté", q)
		}
	}
}

func deref(p *string) string {
	if p == nil {
		return "NULL"
	}
	return *p
}

// Clé de demandes tournante : à l'écriture, une clé de plus de 8 jours ou de plus d'un jour dans
// l'avenir est refusée (cle_perimee), rien n'est écrit ; le serveur ne garde que son jour.
func TestCleDemandesAgeALEcriture(t *testing.T) {
	b := nouveauBanc(t)
	h := b.compte(t, "lea", false)
	id := nouvelleIdentite()
	for _, c := range []struct {
		nom  string
		jour uint32
		ok   bool
	}{
		{"du jour", jourBanc, true},
		{"de 8 jours", jourBanc - 8, true},
		{"du lendemain", jourBanc + 1, true},
		{"de 9 jours", jourBanc - 9, false},
		{"du surlendemain", jourBanc + 2, false},
		{"jour zéro", 0, false},
		{"jour maximal", 1<<32 - 1, false},
	} {
		t.Run(c.nom, func(t *testing.T) {
			avant := b.compter(t, `SELECT count(*) FROM annuaire WHERE jour_cle = ?`, int64(c.jour)*86400)
			_, err := b.a.EcrireEntree(h, id.cleDu(c.jour).ecriture("lea", Trouvable, ""))
			if c.ok != (err == nil) || !c.ok && !errors.Is(err, ErrClePerimee) {
				t.Fatal(err)
			}
			if got := b.compter(t, `SELECT count(*) FROM annuaire WHERE jour_cle = ?`, int64(c.jour)*86400); c.ok && got != 1 || !c.ok && got != avant {
				t.Fatalf("%d entrée(s) de ce jour", got)
			}
		})
	}
}

// Une clé de demandes de plus de 31 jours n'est plus servie (recherche et clé par boîte : absent,
// aucun KeyPackage pris) ; l'appareil qui revient en publie une neuve et redevient joignable.
func TestCleDemandesTropVieilleAbsente(t *testing.T) {
	b := nouveauBanc(t)
	h, moi := b.compte(t, "lea", false), b.compte(t, "moi", false)
	id := nouvelleIdentite()
	e := id.ecriture("lea", Trouvable, "")
	if _, err := b.a.EcrireEntree(h, e); err != nil {
		t.Fatal(err)
	}
	if err := b.a.PoserKeyPackages(h, kps(3), 2); err != nil {
		t.Fatal(err)
	}
	// trouve : jour de la clé rendue par la recherche et par la boîte, -1 si absent.
	trouve := func() (int64, int64) {
		t.Helper()
		f, err := b.a.Rechercher([]byte("lea"), nil, b.fenetre(t))
		if err != nil {
			t.Fatal(err)
		}
		q, err := b.a.CleParBoite(Boite(e.SBoite), b.jetonsDe(t, moi, Demande, 1)[0])
		if err != nil {
			t.Fatal(err)
		}
		r := [2]int64{-1, -1}
		if f != nil {
			r[0] = int64(f.JourCle)
		}
		if q != nil {
			r[1] = int64(q.JourCle)
		}
		return r[0], r[1]
	}
	b.clk.Add(31 * 24 * time.Hour)
	if r, q := trouve(); r != jourBanc || q != jourBanc {
		t.Fatal("clé de 31 jours :", r, q)
	}
	restants := b.compter(t, `SELECT count(*) FROM kp`)
	b.clk.Add(24 * time.Hour)
	if r, q := trouve(); r != -1 || q != -1 {
		t.Fatal("clé de 32 jours servie :", r, q)
	}
	if got := b.compter(t, `SELECT count(*) FROM kp`); got != restants {
		t.Fatal("KeyPackage pris pour une clé trop vieille")
	}
	neuve := id.cleDu(jourBanc+32).ecriture("lea", Trouvable, "")
	neuve.SBoite = e.SBoite
	if _, err := b.a.EcrireEntree(h, neuve); err != nil {
		t.Fatal(err)
	}
	if r, q := trouve(); r != jourBanc+32 || q != jourBanc+32 {
		t.Fatal("clé neuve :", r, q)
	}
}
