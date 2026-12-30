package compte

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/limits"
)

var optionsTest OptionsSession

// Banc d'essai du compte : horloge figée, base dans un dossier temporaire (TMPDIR), limiteur
// partagé. Un compte de test se crée directement (creerCompteTx) ou par
// une vraie cérémonie WebAuthn (authentificateur logiciel, webauthn_test.go).

type horloge struct {
	mu sync.Mutex
	t  time.Time
}

func (h *horloge) Now() time.Time      { h.mu.Lock(); defer h.mu.Unlock(); return h.t }
func (h *horloge) Add(d time.Duration) { h.mu.Lock(); h.t = h.t.Add(d); h.mu.Unlock() }

type banc struct {
	s      *Service
	db     *sql.DB
	clk    *horloge
	lim    *limits.Limiter
	cles   Cles
	chemin string
}

func clesTest(b byte) Cles {
	var c Cles
	for i := range c.Pseudo {
		c.Pseudo[i] = b
	}
	return c
}

func nouveauBanc(t testing.TB) *banc {
	t.Helper()
	chemin := filepath.Join(t.TempDir(), "comptes.db")
	db, err := OuvrirBase(chemin)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	b := &banc{db: db, clk: &horloge{t: time.Date(2026, 11, 14, 10, 0, 0, 0, time.UTC)}, cles: clesTest(7), chemin: chemin}
	b.lim = limits.New(b.clk.Now)
	b.relancer(t)
	return b
}

// relancer : un nouveau Service sur la même base (redémarrage : la mémoire est perdue).
func (b *banc) relancer(t testing.TB) {
	t.Helper()
	s, err := NewService(Config{DB: b.db, Cles: b.cles, Limites: b.lim, Now: b.clk.Now, Max: 100,
		Supprimes: filepath.Join(filepath.Dir(b.chemin), DossierSupprimes)})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	b.s = s
}

// coffreTest : coffre de la forme du serveur (en-tête, gen, nonce, chiffré au palier, étiquette),
// contenu aléatoire (le serveur ne l'ouvre jamais).
func coffreTest(magic string, gen uint64, palier int) []byte {
	b := make([]byte, palier+45)
	rand.Read(b)
	copy(b, magic)
	binary.BigEndian.PutUint64(b[9:], gen)
	return b
}

func alea32() (k [32]byte) { rand.Read(k[:]); return }

// canonTest : pseudo_canon du moteur pour un pseudo ASCII (minuscules ; i et 1 → l ; 0 → o ;
// m → rn), complété à 3 caractères pour les pseudos d'une lettre.
func canonTest(p string) string {
	if len(p) == 1 {
		p += "xx"
	}
	return strings.NewReplacer("i", "l", "1", "l", "0", "o", "m", "rn").Replace(strings.ToLower(p))
}

// nouveauCompteTest : ce que l'appareil enverrait (v_r, Env_r, coffres au palier 4 Kio).
func nouveauCompteTest(pseudo string) NouveauCompte {
	exact := pseudo
	if len(exact) == 1 {
		exact += "xx"
	}
	nc := NouveauCompte{PCanon: []byte(canonTest(pseudo)), PExact: []byte(exact), VR: alea32(),
		BlobProfil: coffreTest("SHH-PROF1", 1, 4096), BlobPrive: coffreTest("SHH-ACCT1", 1, 4096)}
	rand.Read(nc.EnvR[:])
	return nc
}

// passkeyTest : une passkey de forme valide (clé publique aléatoire : jamais vérifiée ici).
func passkeyTest() Passkey {
	p := Passkey{CredID: make([]byte, 32), ClePub: make([]byte, 77), Alg: -7, BE: true, Env: make([]byte, 60)}
	rand.Read(p.CredID)
	rand.Read(p.ClePub)
	rand.Read(p.Env)
	return p
}

// inscrire : un compte complet créé directement (sans cérémonie) ; rend h et le jeton d'une
// session récente, et ce que l'appareil a envoyé.
func (b *banc) inscrire(t testing.TB, pseudo string) ([16]byte, [32]byte, NouveauCompte) {
	t.Helper()
	var h [16]byte
	rand.Read(h[:])
	var tok [32]byte
	nc := nouveauCompteTest(pseudo)
	err := b.s.tx(func(tx *sql.Tx) error {
		var err error
		tok, err = b.s.creerCompteTx(tx, h, nc, passkeyTest(), optionsTest, b.clk.Now())
		return err
	})
	if err != nil {
		t.Fatalf("création du compte %s : %v", pseudo, err)
	}
	return h, tok, nc
}

// ouvertureTest : une connexion réussie (jeton de session).
type ouvertureTest struct{ Jeton [32]byte }

// connecter : une nouvelle session (récente) du compte h, sans cérémonie.
func (b *banc) connecter(h [16]byte) (ouvertureTest, error) {
	var o ouvertureTest
	err := b.s.tx(func(tx *sql.Tx) error {
		var err error
		o.Jeton, err = b.s.creerSessionTx(tx, h, optionsTest, b.clk.Now())
		return err
	})
	return o, err
}

// session : la session du jeton.
func (b *banc) session(t testing.TB, j [32]byte) Courante {
	t.Helper()
	c, err := b.s.Session(j)
	if err != nil {
		t.Fatal(err)
	}
	return c
}

// notes : noms des fichiers de la file des comptes effacés.
func (b *banc) notes(t *testing.T) []string {
	t.Helper()
	e, err := os.ReadDir(b.s.supprimes)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		t.Fatal(err)
	}
	var n []string
	for _, f := range e {
		n = append(n, f.Name())
	}
	return n
}

// exigerNote : le compte h est dans la file des comptes effacés.
func (b *banc) exigerNote(t *testing.T, h [16]byte) {
	t.Helper()
	if !slices.Contains(b.notes(t), hex.EncodeToString(h[:])) {
		t.Fatal("compte effacé absent de la file")
	}
}

func (b *banc) nComptes(t *testing.T) int {
	t.Helper()
	var n int
	if err := b.db.QueryRow(`SELECT count(*) FROM comptes`).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func (b *banc) nSessions(t *testing.T) int {
	t.Helper()
	var n int
	if err := b.db.QueryRow(`SELECT count(*) FROM sessions`).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

// fichiers : base et WAL lus en entier.
func (b *banc) fichiers(t *testing.T) []byte {
	t.Helper()
	var out []byte
	for _, f := range []string{b.chemin, b.chemin + "-wal"} {
		c, err := os.ReadFile(f)
		if err != nil && !errors.Is(err, os.ErrNotExist) {
			t.Fatal(err)
		}
		out = append(out, c...)
	}
	return out
}

func unhex(t *testing.T, s string) []byte {
	t.Helper()
	b, err := hex.DecodeString(s)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

// Passkey retirée ou clé de récupération renouvelée : l'autre session se ferme si cette clé l'a ouverte, sinon elle
// reste ; celle qui retire la clé reste.
func TestCleRetireeFermeLAutre(t *testing.T) {
	b := nouveauBanc(t)
	h, _, _ := b.inscrire(t, "Leo")
	volee, aR := passkeyTest(), alea32()
	if err := b.s.tx(func(tx *sql.Tx) error { return insererPasskeyTx(tx, h, volee, b.clk.Now()) }); err != nil {
		t.Fatal(err)
	}
	A := nouvelAppareil()
	site, err := b.s.ouvrir(h, entree{cred: b.credsDe(t, h)[0], o: OptionsSession{Site: true}}, b.clk.Now())
	if err != nil {
		t.Fatal(err)
	}
	sienne := b.credsDe(t, h)[0]
	c := b.session(t, site.Jeton)
	renouveler := func() error { return b.s.RecupRenouveler(c, alea32(), [60]byte{}) }
	retirer := func() error { return b.s.PasskeysRetirer(c, volee.CredID) }
	parCle := func() (Ouverture, error) { return b.recupAvec(t, h, aR, A) }
	parPasskey := func() (Ouverture, error) { return b.s.ouvrir(h, entree{cred: volee.CredID, e: A.e()}, b.clk.Now()) }
	for i, x := range []struct {
		ouvrir func() (Ouverture, error)
		retire func() error
		reste  bool
	}{{parPasskey, renouveler, true}, {parCle, renouveler, false}, {parPasskey, retirer, false}} {
		b.deux(t, site.Jeton, sienne)
		if _, err := b.db.Exec(`UPDATE comptes SET cle=0`); err != nil {
			t.Fatal(err)
		}
		app, err := x.ouvrir()
		if err != nil {
			t.Fatal(err)
		}
		if err := x.retire(); err != nil {
			t.Fatal(err)
		}
		if b.ouverte(app.Jeton) != x.reste || !b.ouverte(site.Jeton) {
			t.Fatal(i, ": mauvaise session fermée")
		}
	}
}

// appareilTest : un appareil (clé ECDSA P-256) qui signe les défis comme le site.
type appareilTest struct{ k *ecdsa.PrivateKey }

func nouvelAppareil() appareilTest {
	k, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	return appareilTest{k}
}

func (a appareilTest) e() [32]byte {
	pub, _ := a.k.PublicKey.Bytes()
	return sha256.Sum256(pub)
}

func (a appareilTest) signer(defi [32]byte) Appareil {
	var x Appareil
	pub, _ := a.k.PublicKey.Bytes()
	copy(x.Cle[:], pub)
	d := sha256.Sum256(append(append([]byte{}, domaineAppareil...), defi[:]...))
	r, s, _ := ecdsa.Sign(rand.Reader, a.k, d[:])
	r.FillBytes(x.Sig[:32])
	s.FillBytes(x.Sig[32:])
	return x
}
