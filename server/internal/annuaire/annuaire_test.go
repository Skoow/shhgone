package annuaire

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/binary"
	"errors"
	"os"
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

	tb       testing.TB
	sessions map[[16]byte]compte.Courante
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
	b := &banc{db: db, clk: &horloge{t: time.Date(2026, 12, 14, 10, 0, 0, 0, time.UTC)}, tb: t, sessions: map[[16]byte]compte.Courante{}}
	rand.Read(b.cles.Pseudo[:])
	rand.Read(b.cles.Annuaire[:])
	lim := limits.New(b.clk.Now)
	if b.c, err = compte.NewService(compte.Config{DB: db, Cles: b.cles, Limites: lim, Now: b.clk.Now}); err != nil {
		t.Fatal(err)
	}
	if b.a, err = NewService(Config{DB: db, Cles: b.cles, Limites: lim, Now: b.clk.Now, Emetteur: "shhgone.test"}); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { b.a.Close(); b.c.Close() })
	return b
}

// compte : un compte de pseudo affiché `pseudo`.
func (b *banc) compte(t testing.TB, pseudo string) [16]byte {
	t.Helper()
	var h [16]byte
	rand.Read(h[:])
	px, err := b.cles.EmpreinteExacte([]byte(pseudo))
	if err != nil {
		t.Fatal(err)
	}
	vr := make([]byte, 32)
	rand.Read(vr)
	jour := b.clk.Now().Unix() / 86400 * 86400
	mois := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC).Unix()
	if _, err := b.db.Exec(`INSERT INTO comptes(h, p_exact, v_r, env_r, blob_profil, gen_profil,
		blob_prive, gen_prive, cree_jour, vu_mois) VALUES(?,?,?,zeroblob(60),zeroblob(4141),1,zeroblob(4141),1,?,?)`,
		h[:], px[:], vr, jour-10*86400, mois); err != nil {
		t.Fatal(err)
	}
	return h
}

// session : une session ouverte du compte h.
func (b *banc) session(t testing.TB, h [16]byte) compte.Courante {
	t.Helper()
	var jeton [32]byte
	rand.Read(jeton[:])
	tv := sha256.Sum256(jeton[:])
	jour := b.clk.Now().Unix() / 86400 * 86400
	mois := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC).Unix()
	if _, err := b.db.Exec(`INSERT INTO sessions(t_v, h, cree_mois, expire_jour, persistante, site)
		VALUES(?,?,?,?,1,0)`, tv[:], h[:], mois, jour+90*86400); err != nil {
		t.Fatal(err)
	}
	c, err := b.c.Session(jeton)
	if err != nil {
		t.Fatal(err)
	}
	return c
}

// courante : la session du compte h, ouverte au premier appel ; compte inconnu : une session fermée.
func (b *banc) courante(h [16]byte) compte.Courante {
	c, ok := b.sessions[h]
	if !ok {
		c = compte.Courante{H: h}
		if b.db.QueryRow(`SELECT 1 FROM comptes WHERE h=?`, h[:]).Scan(new(int)) == nil {
			c = b.session(b.tb, h)
		}
		b.sessions[h] = c
	}
	return c
}

// jourBanc : jour de l'horloge d'un banc neuf (2026-12-14), jours depuis 1970 UTC.
const jourBanc = 20801

// identite : clé d'identité, clé de demandes (1 216 octets) et son jour.
type identite struct {
	priv ed25519.PrivateKey
	ik   [32]byte
	cle  []byte
	jour uint32
}

// certCle : certificat de la clé de demandes cle du jour jour pour la boîte de sb (énoncé écrit à part).
func certCle(priv ed25519.PrivateKey, sb [32]byte, jour uint32, cle []byte) [64]byte {
	b := sha256.Sum256(append([]byte("shhgone/v1/boite-demandes"), sb[:]...))
	m := binary.BigEndian.AppendUint32(append([]byte("shhgone/v4/cle-demandes"), b[:16]...), jour)
	return [64]byte(ed25519.Sign(priv, append(m, cle...)))
}

// nouvelleIdentite : identité neuve, clé de demandes du jour du banc.
func nouvelleIdentite() identite {
	pub, priv, _ := ed25519.GenerateKey(rand.Reader)
	cle := make([]byte, TailleCleDemandes)
	rand.Read(cle)
	return identite{priv: priv, ik: [32]byte(pub), cle: cle, jour: jourBanc}
}

// cleDu : la même identité avec une clé de demandes neuve du jour jour.
func (id identite) cleDu(jour uint32) identite {
	id.cle = make([]byte, TailleCleDemandes)
	rand.Read(id.cle)
	id.jour = jour
	return id
}

func (id identite) ecriture(pseudo string, n Niveau) Ecriture {
	var sb [32]byte
	rand.Read(sb[:])
	return Ecriture{Pseudo: []byte(pseudo), IK: id.ik, CleDemandes: id.cle, JourCle: id.jour, CertCle: certCle(id.priv, sb, id.jour, id.cle), SBoite: sb, Niveau: n}
}

// dans : e signée pour la boîte de sb.
func (id identite) dans(e Ecriture, sb [32]byte) Ecriture {
	e.SBoite, e.CertCle = sb, certCle(id.priv, sb, e.JourCle, e.CleDemandes)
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

// Deux niveaux (D42-184) : trouvable → EmpreinteExacte(pseudo) ; introuvable → NULL (l'entrée reste, pour le QR et les
// liens). L'entrée signée rendue porte le pseudo affiché, l'ik et le jour du serveur.
func TestEntreeNiveaux(t *testing.T) {
	b := nouveauBanc(t)
	h := b.compte(t, "Le_a")
	id := nouvelleIdentite()
	trouvable, _ := b.cles.EmpreinteExacte([]byte("le_a"))
	pub := b.a.Cle()
	for _, c := range []struct {
		n    Niveau
		want []byte
	}{{Trouvable, trouvable[:]}, {Introuvable, nil}, {Trouvable, trouvable[:]}} {
		e, err := b.a.EcrireEntree(b.courante(h), id.ecriture("Le_a", c.n))
		if err != nil {
			t.Fatal(c.n, err)
		}
		if got := b.cleRecherche(t, h); !bytes.Equal(got, c.want) {
			t.Errorf("niveau %d : cle_recherche %x, attendu %x", c.n, got, c.want)
		}
		p, ik, jour, ok := lireEntree(e, pub[:])
		if !ok || string(p) != "Le_a" || ik != id.ik || int64(jour) != b.clk.Now().Unix()/86400 {
			t.Errorf("niveau %d : entrée %q %x %d %v", c.n, p, ik, jour, ok)
		}
	}
	if n := b.compter(t, `SELECT count(*) FROM annuaire`); n != 1 {
		t.Fatalf("%d entrées", n)
	}
	for _, n := range []Niveau{0, Introuvable + 1} {
		if _, err := b.a.EcrireEntree(b.courante(h), id.ecriture("Le_a", n)); !errors.Is(err, ErrRequete) {
			t.Errorf("niveau %d : %v", n, err)
		}
	}
	// Pseudo : celui du compte (casse ignorée, comme p_exact), jamais un sosie ni un autre.
	pose := id.ecriture("LE_A", Trouvable)
	if _, err := b.a.EcrireEntree(b.courante(h), pose); err != nil {
		t.Error("casse :", err)
	}
	for _, p := range []string{"Lea", "le__a", "bob", "Le-a "} {
		if _, err := b.a.EcrireEntree(b.courante(h), id.ecriture(p, Trouvable)); !errors.Is(err, compte.ErrPseudoAutre) &&
			!errors.Is(err, ErrRequete) {
			t.Errorf("%q : %v", p, err)
		}
	}
	h2 := b.compte(t, "Bob")
	if _, err := b.a.EcrireEntree(b.courante(h2), nouvelleIdentite().ecriture("Bob", Trouvable)); err != nil {
		t.Error(err)
	}
	// Compte inconnu.
	var inconnu [16]byte
	if _, err := b.a.EcrireEntree(b.courante(inconnu), id.ecriture("Le_a", Trouvable)); !errors.Is(err, compte.ErrSession) {
		t.Error("compte inconnu :", err)
	}
	// Boîte d'un autre compte (même s_boite) : refusée, rien n'est écrit.
	bob := nouvelleIdentite()
	e3 := bob.ecriture("Bob", Introuvable)
	boites := func() (b1, b2 []byte) {
		t.Helper()
		if err := errors.Join(b.db.QueryRow(`SELECT boite FROM annuaire WHERE h=?`, h[:]).Scan(&b1),
			b.db.QueryRow(`SELECT boite FROM annuaire WHERE h=?`, h2[:]).Scan(&b2)); err != nil {
			t.Fatal(err)
		}
		return b1, b2
	}
	av1, av2 := boites()
	e3 = bob.dans(e3, pose.SBoite)
	if _, err := b.a.EcrireEntree(b.courante(h2), e3); !errors.Is(err, ErrBoitePrise) {
		t.Error("boîte prise :", err)
	}
	if ap1, ap2 := boites(); [16]byte(ap1) != Boite(pose.SBoite) || !bytes.Equal(av1, ap1) || !bytes.Equal(av2, ap2) {
		t.Error("boîte prise : une ligne a changé")
	}
	// Effacer : l'entrée et ses KeyPackages partent ; effacer deux fois ne fait rien.
	if err := b.a.PoserKeyPackages(b.courante(h), kps(3), 0); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err := b.a.EffacerEntree(b.courante(h)); err != nil {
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
	h := b.compte(t, "lea")
	a, z := nouvelleIdentite(), nouvelleIdentite()
	cas := map[string]Ecriture{}
	e := a.ecriture("lea", Trouvable)
	e.CertCle = certCle(z.priv, e.SBoite, a.jour, a.cle)
	cas["autre certificat"] = e
	e = a.ecriture("lea", Trouvable)
	e.IK = z.ik
	cas["autre ik"] = e
	e = a.ecriture("lea", Trouvable)
	e.CleDemandes = z.cle
	cas["autre clé"] = e
	e = a.ecriture("lea", Trouvable)
	e.JourCle--
	cas["autre jour"] = e
	e = a.ecriture("lea", Trouvable)
	e.CertCle = [64]byte(ed25519.Sign(a.priv, append(binary.BigEndian.AppendUint32([]byte("shhgone/v3/cle-demandes"), a.jour), a.cle...)))
	cas["certificat de la version 3, sans boîte"] = e
	e = a.ecriture("lea", Trouvable)
	e.SBoite[0]++
	cas["autre boîte"] = e
	e = a.ecriture("lea", Trouvable)
	e.CleDemandes = e.CleDemandes[1:]
	cas["clé courte"] = e
	e = a.ecriture("lea", Trouvable)
	e.CleDemandes = append(append([]byte{}, a.cle...), 0)
	cas["clé longue"] = e
	for nom, e := range cas {
		if _, err := b.a.EcrireEntree(b.courante(h), e); !errors.Is(err, ErrRequete) {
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
	h := b.compte(t, "lea")
	id := nouvelleIdentite()
	cour := b.courante(h)
	for _, c := range []struct{ ancien, nouveau, canon string }{{"lea", "Lea", "lea"}, {"Lea", "bob", "bob"}} {
		if _, err := b.a.EcrireEntree(b.courante(h), id.ecriture(c.ancien, Trouvable)); err != nil {
			t.Fatal(err)
		}
		if b.cleRecherche(t, h) == nil {
			t.Fatal("cle_recherche NULL")
		}
		if err := b.c.ChangerPseudo(cour, []byte(c.canon), []byte(c.nouveau)); err != nil {
			t.Fatal(err)
		}
		if got := b.cleRecherche(t, h); got != nil {
			t.Errorf("%s → %s : cle_recherche %x", c.ancien, c.nouveau, got)
		}
		if p, k := b.pseudoClair(t, h); p != nil || k != nil {
			t.Errorf("%s → %s : pseudo %s, canon %s gardés", c.ancien, c.nouveau, deref(p), deref(k))
		}
		// L'ancien pseudo n'est plus signé.
		if _, err := b.a.EcrireEntree(b.courante(h), id.ecriture(c.ancien, Trouvable)); !strings.EqualFold(c.ancien, c.nouveau) && !errors.Is(err, compte.ErrPseudoAutre) {
			t.Errorf("ancien pseudo %s : %v", c.ancien, err)
		}
		if _, err := b.a.EcrireEntree(b.courante(h), id.ecriture(c.nouveau, Trouvable)); err != nil {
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
	h, autre := b.compte(t, "lea"), b.compte(t, "bob")
	for _, x := range []struct {
		h [16]byte
		p string
	}{{h, "lea"}, {autre, "bob"}} {
		if _, err := b.a.EcrireEntree(b.courante(x.h), nouvelleIdentite().ecriture(x.p, Trouvable)); err != nil {
			t.Fatal(err)
		}
		if err := b.a.PoserKeyPackages(b.courante(x.h), kps(5), 4); err != nil {
			t.Fatal(err)
		}
	}
	cour := b.courante(h)
	cour.Recente = true
	if err := b.c.Supprimer(cour); err != nil {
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
	h := b.compte(t, "lea")
	if err := b.a.PoserKeyPackages(b.courante(h), kps(2), 0); !errors.Is(err, ErrSansEntree) {
		t.Fatal("sans entrée :", err)
	}
	if _, err := b.a.EcrireEntree(b.courante(h), nouvelleIdentite().ecriture("lea", Trouvable)); err != nil {
		t.Fatal(err)
	}
	trop := kps(1)[0]
	trop = append(trop, make([]byte, compte.KPTailleMax+1-len(trop))...)
	for nom, c := range map[string]struct {
		kps     [][]byte
		dernier int
	}{"aucun": {nil, 0}, "21": {kps(21), 0}, "dernier hors liste": {kps(2), 2}, "dernier négatif": {kps(2), -1},
		"trop court": {[][]byte{make([]byte, compte.KPTailleMin-1)}, 0}, "trop long": {[][]byte{trop}, 0}} {
		if err := b.a.PoserKeyPackages(b.courante(h), c.kps, c.dernier); !errors.Is(err, ErrRequete) {
			t.Errorf("%s : %v", nom, err)
		}
	}
	for _, n := range []int{20, 1, 7} {
		l := kps(n)
		if err := b.a.PoserKeyPackages(b.courante(h), l, n-1); err != nil {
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

// Le serveur ne garde que les colonnes de la conception : au niveau « introuvable », ni
// pseudo ni forme canonique, ni entrée signée, ni secret ; aucune
// valeur reçue n'est gardée en clair hors des colonnes publiques (ik, clé de demandes, certificat,
// boîte, KeyPackages). Pseudo en clair : niveau « trouvable » seul (TestPseudoClairTrouvableSeul).
func TestRienDeSecretStocke(t *testing.T) {
	b := nouveauBanc(t)
	h := b.compte(t, "Zoe_42")
	id := nouvelleIdentite()
	e, err := b.a.EcrireEntree(b.courante(h), id.ecriture("Zoe_42", Introuvable))
	if err != nil {
		t.Fatal(err)
	}
	for table, want := range map[string]string{
		"annuaire": "id:BLOB,h:BLOB,p_exact:BLOB,jetable:INTEGER,fin_jour:INTEGER,cle_recherche:BLOB,ik:BLOB,cle_demandes:BLOB,cert_cle:BLOB,boite:BLOB,jour_cle:INTEGER," +
			"pseudo_affiche:TEXT,canon:TEXT,prolongee:INTEGER,mois:INTEGER",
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
	for _, x := range [][]byte{[]byte("Zoe_42"), []byte("zoe42"), []byte("zoe_42"), []byte("9183"), e[len(e)-64:]} {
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
	h := b.compte(t, "lea")
	id := nouvelleIdentite()
	e := id.ecriture("lea", Trouvable)
	for i := range 200 {
		var err error
		switch i % 3 {
		case 0:
			_, err = b.a.EcrireEntree(b.courante(h), e)
		case 1:
			err = b.a.PoserKeyPackages(b.courante(h), kps(2), 1)
		case 2:
			err = b.a.EffacerEntree(b.courante(h))
		}
		if err != nil {
			t.Fatal(i, err)
		}
	}
}

// Session fermée (déconnexion, bannissement, compte supprimé) entre son contrôle et l'écriture : rien
// n'est écrit, signé ni compté.
func TestAnnuaireSessionFermee(t *testing.T) {
	b := nouveauBanc(t)
	h, e, _ := b.inscrit(t, "lea", Trouvable, 3)
	c := b.courante(h)
	reqs, _ := b.requetesJetons(t, Identite, 1)
	if err := b.c.Deconnexion(c); err != nil {
		t.Fatal(err)
	}
	neuve := e
	neuve.Niveau = Introuvable
	_, err1 := b.a.EcrireEntree(c, neuve)
	_, err4 := b.a.EmettreJetons(context.Background(), c, Lots{Identite - 1: reqs})
	for i, err := range []error{err1, b.a.EffacerEntree(c), b.a.PoserKeyPackages(c, kps(1), 0), err4} {
		if !errors.Is(err, compte.ErrSession) {
			t.Error(i, err)
		}
	}
	if b.cleRecherche(t, h) == nil || b.compter(t, `SELECT count(*) FROM kp WHERE id=?`, h[:]) != 3 {
		t.Error("annuaire changé sans session")
	}
	delete(b.sessions, h)
	b.jetonsDe(t, h, Identite, 1) // un par jour : le refus n'en a pas compté
}

func BenchmarkEcrireEntree(bm *testing.B) {
	b := nouveauBanc(bm)
	h := b.compte(bm, "lea")
	e := nouvelleIdentite().ecriture("lea", Trouvable)
	for bm.Loop() {
		if _, err := b.a.EcrireEntree(b.courante(h), e); err != nil {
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
// (casse choisie) après vérification contre le compte ; vidés au niveau
// « introuvable », et au changement de pseudo.
func TestPseudoClairTrouvableSeul(t *testing.T) {
	b := nouveauBanc(t)
	h := b.compte(t, "Eric_33")
	id := nouvelleIdentite()
	for _, c := range []struct {
		n             Niveau
		pseudo        string
		affiche, cano string
	}{{Trouvable, "Eric_33", "Eric_33", "eric_33"}, {Introuvable, "Eric_33", "", ""},
		{Trouvable, "ERIC_33", "ERIC_33", "eric_33"}} {
		if _, err := b.a.EcrireEntree(b.courante(h), id.ecriture(c.pseudo, c.n)); err != nil {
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
	if err := b.c.ChangerPseudo(b.courante(h), []byte("bob"), []byte("Bob")); err != nil {
		t.Fatal(err)
	}
	if p, k := b.pseudoClair(t, h); p != nil || k != nil {
		t.Error("changement de pseudo : pseudo gardé")
	}
	// Refusé (autre pseudo) : rien n'est écrit, l'ancien état reste.
	if _, err := b.a.EcrireEntree(b.courante(h), id.ecriture("Eric_33", Trouvable)); !errors.Is(err, compte.ErrPseudoAutre) {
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
	h := b.compte(t, "lea")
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
			_, err := b.a.EcrireEntree(b.courante(h), id.cleDu(c.jour).ecriture("lea", Trouvable))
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
	h, moi := b.compte(t, "lea"), b.compte(t, "moi")
	id := nouvelleIdentite()
	e := id.ecriture("lea", Trouvable)
	if _, err := b.a.EcrireEntree(b.courante(h), e); err != nil {
		t.Fatal(err)
	}
	if err := b.a.PoserKeyPackages(b.courante(h), kps(3), 2); err != nil {
		t.Fatal(err)
	}
	// trouve : jour de la clé rendue par la recherche et par la boîte, -1 si absent.
	trouve := func() (int64, int64) {
		t.Helper()
		f, err := b.a.Rechercher([]byte("lea"), b.fenetre(t))
		if err != nil {
			t.Fatal(err)
		}
		q, err := b.parQR(Boite(e.SBoite), b.jetonsDe(t, moi, Demande, 1)[0])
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
	neuve := id.dans(id.cleDu(jourBanc+32).ecriture("lea", Trouvable), e.SBoite)
	if _, err := b.a.EcrireEntree(b.courante(h), neuve); err != nil {
		t.Fatal(err)
	}
	if r, q := trouve(); r != jourBanc+32 || q != jourBanc+32 {
		t.Fatal("clé neuve :", r, q)
	}
}

// Nom de compte effacé du disque aussitôt, base ouverte : ni dans comptes.db (secure_delete), ni
// dans son journal (WAL), dès que la réponse part.
func TestNomEffaceDuDisque(t *testing.T) {
	jetable := nouvelleIdentite().ecriture("Reperenom", Trouvable)
	for nom, oublier := range map[string]func(*banc, [16]byte, Ecriture) error{
		"introuvable": func(b *banc, h [16]byte, e Ecriture) error {
			e.Niveau = Introuvable
			_, err := b.a.EcrireEntree(b.courante(h), e)
			return err
		},
		"entrée effacée": func(b *banc, h [16]byte, _ Ecriture) error { return b.a.EffacerEntree(b.courante(h)) },
		"pseudo changé": func(b *banc, h [16]byte, _ Ecriture) error {
			return b.c.ChangerPseudo(b.courante(h), []byte("autrenorn"), []byte("autrenom"))
		},
		"identité introuvable": func(b *banc, _ [16]byte, _ Ecriture) error {
			e := jetable
			e.Niveau = Introuvable
			_, err := b.a.EcrireIdentite(e, nil)
			return err
		},
		"identité supprimée": func(b *banc, _ [16]byte, _ Ecriture) error { return b.a.SupprimerIdentite(jetable.SBoite) },
	} {
		t.Run(nom, func(t *testing.T) {
			b := nouveauBanc(t)
			var h [16]byte
			e := jetable
			if strings.HasPrefix(nom, "identité") {
				if _, _, err := b.a.CreerIdentite(e, 0, b.jetonIdentite(t, "moi")); err != nil {
					t.Fatal(err)
				}
			} else {
				h, e, _ = b.inscrit(t, "Reperenom", Trouvable, 2)
			}
			var chemin string
			if err := b.db.QueryRow(`SELECT file FROM pragma_database_list WHERE name='main'`).Scan(&chemin); err != nil {
				t.Fatal(err)
			}
			garde := func() bool {
				var tout []byte
				for _, f := range []string{chemin, chemin + "-wal"} {
					c, err := os.ReadFile(f)
					if err != nil {
						t.Fatal(err)
					}
					tout = append(tout, bytes.ToLower(c)...)
				}
				return bytes.Contains(tout, []byte("reperenom"))
			}
			if !garde() {
				t.Fatal("témoin : nom absent du disque")
			}
			if err := oublier(b, h, e); err != nil {
				t.Fatal(err)
			}
			if garde() {
				t.Error("nom encore sur le disque")
			}
		})
	}
}

// BenchmarkIntrouvable : trouvable → introuvable, journal vidé compris.
func BenchmarkIntrouvable(bm *testing.B) {
	b := nouveauBanc(bm)
	h := b.compte(bm, "lea")
	e := nouvelleIdentite().ecriture("lea", Trouvable)
	for bm.Loop() {
		bm.StopTimer()
		e.Niveau = Trouvable
		if _, err := b.a.EcrireEntree(b.courante(h), e); err != nil {
			bm.Fatal(err)
		}
		bm.StartTimer()
		e.Niveau = Introuvable
		if _, err := b.a.EcrireEntree(b.courante(h), e); err != nil {
			bm.Fatal(err)
		}
	}
}
