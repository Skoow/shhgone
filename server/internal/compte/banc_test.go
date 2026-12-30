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

// optionsTest : session ouverte par un appareil sans clé connue des tests.
var optionsTest = OptionsSession{appareil: make([]byte, 32)}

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
		o.Jeton, err = b.s.creerSessionTx(tx, h, optionsTest, false, b.clk.Now())
		return err
	})
	return o, err
}

// connecterAncienne : session de plus, sans fermer les autres, comme celles ouvertes avant la
// règle d'un seul appareil (13 décembre), encore valides après la mise à jour.
func (b *banc) connecterAncienne(h [16]byte) (ouvertureTest, error) {
	var o ouvertureTest
	err := b.s.tx(func(tx *sql.Tx) error {
		var err error
		o.Jeton, err = b.s.insererSessionTx(tx, h, optionsTest, false, b.clk.Now())
		return err
	})
	return o, err
}

// session : la session du jeton.
func (b *banc) session(t *testing.T, j [32]byte) Courante {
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

// Audit du 29 novembre : fermer toutes les autres sessions exige une session récente (une seule :
// plus depuis le 5 décembre) ; une nouvelle clé de
// récupération ferme les sessions ouvertes par l'ancienne ; retirer une passkey ferme les
// sessions qu'elle a ouvertes (sauf la courante).
func TestSessionsAuditDu29(t *testing.T) {
	b := nouveauBanc(t)
	h, tok, _ := b.inscrire(t, "Zoe")
	o2, err := b.connecterAncienne(h)
	if err != nil {
		t.Fatal(err)
	}
	b.clk.Add(dureeRecente + time.Second) // plus récente
	c := b.session(t, tok)
	if err := b.s.FermerAutres(c); !errors.Is(err, ErrRecent) {
		t.Fatal("fermer les autres sans session récente :", err)
	}
	// Une seule autre session : permis sans session récente (5 décembre) ; plus ouverte ensuite.
	c2 := b.session(t, o2.Jeton)
	if err := b.s.FermerSession(c, c2.Sid); err != nil {
		t.Fatal("fermer une autre session :", err)
	}
	if _, err := b.s.Session(o2.Jeton); !errors.Is(err, ErrSession) {
		t.Fatal("session fermée encore ouverte :", err)
	}
	// Session ouverte par la clé de récupération, puis nouvelle clé depuis une autre session.
	var recup [32]byte
	if err := b.s.tx(func(tx *sql.Tx) error {
		var err error
		recup, err = b.s.insererSessionTx(tx, h, optionsTest, true, b.clk.Now())
		return err
	}); err != nil {
		t.Fatal(err)
	}
	b.s.rendreRecente(c, nil)
	c = b.session(t, tok)
	var vr [32]byte
	vr[0] = 7
	if err := b.s.RecupRenouveler(c, vr, [60]byte{}); err != nil {
		t.Fatal(err)
	}
	if _, err := b.s.Session(recup); !errors.Is(err, ErrSession) {
		t.Fatal("session de l'ancienne clé encore ouverte :", err)
	}
	if _, err := b.s.Session(tok); err != nil {
		t.Fatal("session courante fermée :", err)
	}
}

func TestRetraitPasskeyFermeSesSessions(t *testing.T) {
	b := nouveauBanc(t)
	h, tok, _ := b.inscrire(t, "Leo")
	cred2 := []byte("deuxieme-passkey-de-test")
	if _, err := b.db.Exec(`INSERT INTO passkeys(cred_id, h, cle_pub, alg, be, etiquette, ajoutee_mois, sign_count)
		SELECT ?, h, cle_pub, alg, be, etiquette, ajoutee_mois, 0 FROM passkeys WHERE h=?`, cred2, h[:]); err != nil {
		t.Fatal(err)
	}
	o2, err := b.connecterAncienne(h)
	if err != nil {
		t.Fatal(err)
	}
	b.s.lierPasskey(o2.Jeton, cred2) // session ouverte par la deuxième passkey
	// Session au lien perdu (redémarrage) : fermée aussi ; session d'une autre passkey : gardée.
	o3, err := b.connecterAncienne(h)
	if err != nil {
		t.Fatal(err)
	}
	o4, err := b.connecterAncienne(h)
	if err != nil {
		t.Fatal(err)
	}
	b.s.lierPasskey(o4.Jeton, []byte("une-autre-passkey"))
	// Lien gardé en base : il survit à un redémarrage (mémoire vidée).
	b.s.act.oublier(sha256.Sum256(o4.Jeton[:]))
	// Session d'avant la colonne (aucun lien, pas par la clé de récupération) : fermée.
	if _, err := b.db.Exec(`UPDATE sessions SET cred=NULL WHERE t_v=?`, func() []byte { x := sha256.Sum256(o3.Jeton[:]); return x[:] }()); err != nil {
		t.Fatal(err)
	}
	b.s.act.oublier(sha256.Sum256(o3.Jeton[:]))
	c := b.session(t, tok)
	b.s.rendreRecente(c, nil)
	c = b.session(t, tok)
	if err := b.s.PasskeysRetirer(c, cred2); err != nil {
		t.Fatal(err)
	}
	if _, err := b.s.Session(o2.Jeton); !errors.Is(err, ErrSession) {
		t.Fatal("session de la passkey retirée encore ouverte :", err)
	}
	if _, err := b.s.Session(o3.Jeton); !errors.Is(err, ErrSession) {
		t.Fatal("session au lien inconnu encore ouverte :", err)
	}
	if _, err := b.s.Session(o4.Jeton); err != nil {
		t.Fatal("session d'une autre passkey fermée :", err)
	}
	if _, err := b.s.Session(tok); err != nil {
		t.Fatal("session courante fermée :", err)
	}
}

// Un seul appareil par compte (décision du propriétaire du 13 décembre) : toute nouvelle
// connexion (passkey ou clé de récupération) ferme la session précédente ; l'ancien appareil
// reçoit 401 et efface ses données (web/src/account/session.svelte.ts, oublierFermee).
func TestUnSeulAppareilParCompte(t *testing.T) {
	b := nouveauBanc(t)
	h, tok, _ := b.inscrire(t, "Ines")
	o2, err := b.connecter(h)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := b.s.Session(tok); !errors.Is(err, ErrSession) {
		t.Fatal("première session encore ouverte après une nouvelle connexion :", err)
	}
	if _, err := b.s.Session(o2.Jeton); err != nil {
		t.Fatal("nouvelle session fermée :", err)
	}
	var recup [32]byte
	if err := b.s.tx(func(tx *sql.Tx) error {
		var err error
		recup, err = b.s.creerSessionTx(tx, h, optionsTest, true, b.clk.Now())
		return err
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := b.s.Session(o2.Jeton); !errors.Is(err, ErrSession) {
		t.Fatal("session encore ouverte après une connexion par la clé de récupération :", err)
	}
	if _, err := b.s.Session(recup); err != nil {
		t.Fatal("session de récupération fermée :", err)
	}
	var n int
	if err := b.db.QueryRow(`SELECT COUNT(*) FROM sessions WHERE h=?`, h[:]).Scan(&n); err != nil || n != 1 {
		t.Fatal("sessions du compte :", n, err)
	}
}

// appareilTest : un appareil (clé ECDSA P-256) qui signe les défis comme le site.
type appareilTest struct{ k *ecdsa.PrivateKey }

func nouvelAppareil() appareilTest {
	k, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	return appareilTest{k}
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
