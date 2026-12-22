package captcha

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/netip"
	"strconv"
	"strings"
	"testing"
	"time"
)

var t0 = time.Date(2026, 11, 4, 12, 0, 0, 0, time.UTC)

var (
	ipA = netip.MustParseAddr("2001:db8:1:2::1")
	ipB = netip.MustParseAddr("2001:db8:1:3::1")
)

func newCap(now *time.Time) *Captcha {
	return New(bytes.Repeat([]byte{9}, 32), func() time.Time { return *now })
}

// solve trouve le nombre par force brute, comme le ferait le widget.
func solve(t testing.TB, ch Challenge) int64 {
	t.Helper()
	for n := int64(0); n <= ch.MaxNumber; n++ {
		h := sha256.Sum256([]byte(ch.Salt + strconv.FormatInt(n, 10)))
		if hex.EncodeToString(h[:]) == ch.Challenge {
			return n
		}
	}
	t.Fatal("défi insoluble")
	return 0
}

func payload(ch Challenge, n int64) string {
	b, _ := json.Marshal(map[string]any{"algorithm": ch.Algorithm, "challenge": ch.Challenge,
		"number": n, "salt": ch.Salt, "signature": ch.Signature, "took": 1234})
	return base64.StdEncoding.EncodeToString(b)
}

func solved(t *testing.T, c *Captcha, ip netip.Addr) (Challenge, string) {
	t.Helper()
	ch, err := c.Challenge(ip)
	if err != nil {
		t.Fatal(err)
	}
	return ch, payload(ch, solve(t, ch))
}

func TestChallengeFormat(t *testing.T) {
	now := t0
	c := newCap(&now)
	ch, err := c.Challenge(ipA)
	if err != nil {
		t.Fatal(err)
	}
	if ch.Algorithm != "SHA-256" || ch.MaxNumber != 20000 || len(ch.Signature) != 64 {
		t.Fatalf("défi : %+v", ch)
	}
	if !strings.HasSuffix(ch.Salt, "?expires="+strconv.FormatInt(t0.Add(ttl).Unix(), 10)+"&") {
		t.Fatalf("expiration absente du sel : %q", ch.Salt)
	}
	// Signature recalculée ici, hors du code testé : hex(HMAC-SHA-256(clé, défi)).
	solve(t, ch)
	m := hmac.New(sha256.New, c.sigKey)
	m.Write([]byte(ch.Challenge))
	if ch.Signature != hex.EncodeToString(m.Sum(nil)) {
		t.Fatalf("signature : %+v", ch)
	}
}

// Vecteurs figés du format ALTCHA v1, relevés avec altcha-lib-go v1.0.0 (CreateChallenge : sel,
// Expires, Number, clé brute) avant son retrait le 14 décembre 2026 ; le premier est celui de la
// revue docs/conception/revues/2026-12-14-revue-altcha-v2.md §5. Le nouveau code a aussi été
// comparé à la v1.0.0 sur 108 combinaisons (sels, nombres de 0 à 2^62, négatifs, expirations) et
// 20 défis émis, vérifiés par VerifySolution de la v1 (test jetable, retiré avec le module).
func TestVecteursV1(t *testing.T) {
	for _, v := range []struct {
		cle, sel, defi, sig string
		n                   int64
	}{
		{"cle-d-essai", "000102030405060708090a0b.0011223344556677.3?expires=1800000000&",
			"9df6d2e3ce909011a9bf77661c0d08ad8145a14e1a098f42688c8cce1e13fbc7",
			"5808168c643d6810d1e18d1192b519b47cb210109341f58e59fb3ea3968ef75f", 12345},
		{"cle-d-essai", "ffffffffffffffffffffffff.0123456789abcdef.0?expires=9999999999&",
			"f858c718c3fc9246d65d8c944ed9fda07f6afd8d8008c669a31da73b8ab86cd1",
			"a9a6af496fed8113e0cf501abe0a7f24e5cde5daf95b03ca39a897d578a7ca90", 0},
		{"une autre cle de 32 octets......", "a1b2c3d4e5f60718293a4b5c.fedcba9876543210.6?expires=1000000000&",
			"e0c0ae90dcebc872358ee722da9a297544da05b1bae84181828b00613d322b68",
			"d55eaa716b82d38cd0b9e099cf651ccfec3af0c97a3c43c629cfbd5a638d086a", 1280000},
	} {
		c := &Captcha{sigKey: []byte(v.cle)}
		if d, s := c.sign(v.sel, v.n); d != v.defi || s != v.sig {
			t.Fatalf("%q %d : %s %s", v.sel, v.n, d, s)
		}
	}
	// Noms des champs JSON du défi, tels que la v1.0.0 les écrivait (lus par web/src/captcha/).
	j, _ := json.Marshal(Challenge{"SHA-256", "9df6", 1280000, "s?expires=1&", "5808"})
	if string(j) != `{"algorithm":"SHA-256","challenge":"9df6","maxNumber":1280000,"salt":"s?expires=1\u0026","signature":"5808"}` {
		t.Fatalf("JSON : %s", j)
	}
}

func TestVerifyOnce(t *testing.T) {
	now := t0
	c := newCap(&now)
	_, p := solved(t, c, ipA)
	now = t0.Add(5 * time.Second)
	if err := c.Verify(p, ipA, "", t0); err != nil {
		t.Fatalf("premier usage : %v", err)
	}
	if err := c.Verify(p, ipA, "", t0); !errors.Is(err, ErrInvalid) {
		t.Fatalf("deuxième usage : %v", err)
	}
}

func TestHoneypot(t *testing.T) {
	now := t0
	c := newCap(&now)
	_, p := solved(t, c, ipA)
	now = t0.Add(5 * time.Second)
	if err := c.Verify(p, ipA, "x", t0); !errors.Is(err, ErrInvalid) {
		t.Fatalf("piège rempli : %v", err)
	}
	// Le refus n'a pas consommé le défi.
	if err := c.Verify(p, ipA, "", t0); err != nil {
		t.Fatalf("après piège : %v", err)
	}
}

func TestTooFast(t *testing.T) {
	now := t0
	c := newCap(&now)
	_, p := solved(t, c, ipA)
	now = t0.Add(2999 * time.Millisecond)
	if err := c.Verify(p, ipA, "", t0); !errors.Is(err, ErrInvalid) {
		t.Fatalf("moins de 3 s : %v", err)
	}
	if err := c.Verify(p, ipA, "", now.Add(time.Second)); !errors.Is(err, ErrInvalid) {
		t.Fatalf("affichage dans le futur : %v", err)
	}
	now = t0.Add(3 * time.Second)
	if err := c.Verify(p, ipA, "", t0); err != nil {
		t.Fatalf("3 s pile : %v", err)
	}
}

func TestExpired(t *testing.T) {
	now := t0
	c := newCap(&now)
	_, p := solved(t, c, ipA)
	now = t0.Add(ttl)
	if err := c.Verify(p, ipA, "", t0); !errors.Is(err, ErrInvalid) {
		t.Fatalf("défi expiré : %v", err)
	}
}

func TestOtherClient(t *testing.T) {
	now := t0
	c := newCap(&now)
	_, p := solved(t, c, ipA)
	now = t0.Add(5 * time.Second)
	if err := c.Verify(p, ipB, "", t0); !errors.Is(err, ErrInvalid) {
		t.Fatalf("autre connexion : %v", err)
	}
	// Même /64 : accepté.
	if err := c.Verify(p, netip.MustParseAddr("2001:db8:1:2::ffff"), "", t0); err != nil {
		t.Fatalf("même /64 : %v", err)
	}
}

func TestOtherKey(t *testing.T) {
	now := t0
	c := newCap(&now)
	other := New(bytes.Repeat([]byte{1}, 32), func() time.Time { return now })
	_, p := solved(t, other, ipA)
	now = t0.Add(5 * time.Second)
	if err := c.Verify(p, ipA, "", t0); !errors.Is(err, ErrInvalid) {
		t.Fatalf("défi d'une autre clé : %v", err)
	}
}

func TestForged(t *testing.T) {
	now := t0
	c := newCap(&now)
	ch, err := c.Challenge(ipA)
	if err != nil {
		t.Fatal(err)
	}
	n := solve(t, ch)
	now = t0.Add(5 * time.Second)
	bad := []string{
		"", "%%%", base64.StdEncoding.EncodeToString([]byte("{")),
		payload(ch, n+1),
		payload(Challenge{Algorithm: "SHA-1", Challenge: ch.Challenge, Salt: ch.Salt, Signature: ch.Signature}, n),
		payload(Challenge{Algorithm: ch.Algorithm, Challenge: ch.Challenge, Salt: ch.Salt, Signature: strings.Repeat("0", 64)}, n),
		strings.Repeat("A", 10000),
	}
	// Déplacer un chiffre du nombre vers l'expiration (même chaîne hachée) : refusé.
	s := strconv.FormatInt(n, 10)
	if len(s) > 1 {
		shifted := ch
		shifted.Salt = ch.Salt + s[:1]
		m, _ := strconv.ParseInt(s[1:], 10, 64)
		if strconv.FormatInt(m, 10) == s[1:] {
			bad = append(bad, payload(shifted, m))
		}
	}
	// Sel sans le délimiteur « & » (ancien format, raboutable) : refusé.
	noDelim := ch
	noDelim.Salt = strings.TrimSuffix(ch.Salt, "&")
	bad = append(bad, payload(noDelim, n))
	// Défi recalculé avec un sel de notre choix (sans la clé) : refusé.
	forgedSalt := strings.Replace(ch.Salt, "?expires=", "x?expires=", 1)
	h := sha256.Sum256([]byte(forgedSalt + "1"))
	bad = append(bad, payload(Challenge{Algorithm: "SHA-256", Challenge: hex.EncodeToString(h[:]),
		Salt: forgedSalt, Signature: ch.Signature}, 1))
	for _, p := range bad {
		if err := c.Verify(p, ipA, "", t0); !errors.Is(err, ErrInvalid) {
			t.Fatalf("charge falsifiée acceptée : %q → %v", p, err)
		}
	}
	if err := c.Verify(payload(ch, n), ipA, "", t0); err != nil {
		t.Fatalf("vraie solution après les essais : %v", err)
	}
}

// creer compte n créations de ipA.
func creer(c *Captcha, n int) {
	for range n {
		c.RecordCreate(ipA)
	}
}

// Un voisin de réseau crée entre le défi et l'envoi : un niveau de retard passe.
func TestUnNiveauDeRetardPasse(t *testing.T) {
	now := t0
	c := newCap(&now)
	creer(c, 9)
	_, p := solved(t, c, ipA)
	creer(c, 1)
	now = t0.Add(5 * time.Second)
	if err := c.Verify(p, ipA, "", t0); err != nil {
		t.Fatal(err)
	}
}

func TestDifficulty(t *testing.T) {
	now := t0
	c := newCap(&now)
	// Invisible jusqu'à 10 créations dans l'heure, puis doublée par tranche de 10, trois fois au plus.
	for i := range 45 {
		w := int64(20000) << min(i/10, 3)
		ch, err := c.Challenge(ipA)
		if err != nil {
			t.Fatal(err)
		}
		if ch.MaxNumber != w {
			t.Fatalf("après %d créations : maxNumber = %d, attendu %d", i, ch.MaxNumber, w)
		}
		c.RecordCreate(ipA)
		now = now.Add(time.Second)
	}
	// Le plafond (niveau 3) se vérifie comme les autres : le format du sel l'accepte.
	ch, err := c.Challenge(ipA)
	if err != nil || !strings.Contains(ch.Salt, ".3?expires=") {
		t.Fatalf("niveau 3 : %+v %v", ch, err)
	}
	if err := c.Verify(payload(ch, solve(t, ch)), ipA, "", now.Add(-time.Minute)); err != nil {
		t.Fatalf("solution au niveau 3 : %v", err)
	}
	// Une autre connexion garde la difficulté de base.
	if ch, _ := c.Challenge(ipB); ch.MaxNumber != 20000 {
		t.Fatalf("autre connexion : %d", ch.MaxNumber)
	}
	// Une heure après la dernière création, tout est oublié.
	now = now.Add(time.Hour + time.Minute) // heures arrondies à la minute supérieure
	if ch, _ := c.Challenge(ipA); ch.MaxNumber != 20000 {
		t.Fatalf("après une heure : %d", ch.MaxNumber)
	}
}

// Un défi facile gardé pendant que la connexion monte de deux niveaux ne sert plus : la difficulté
// ne peut pas être contournée en stockant des défis à l'avance.
func TestStockpiledChallenge(t *testing.T) {
	now := t0
	c := newCap(&now)
	_, p1 := solved(t, c, ipA)
	_, p2 := solved(t, c, ipA)
	now = t0.Add(5 * time.Second)
	if err := c.Verify(p1, ipA, "", t0); err != nil {
		t.Fatal(err)
	}
	creer(c, 20)
	if err := c.Verify(p2, ipA, "", t0); !errors.Is(err, ErrInvalid) {
		t.Fatalf("défi trop facile accepté : %v", err)
	}
	ch, p3 := solved(t, c, ipA)
	if ch.MaxNumber != 20000<<2 {
		t.Fatalf("maxNumber = %d", ch.MaxNumber)
	}
	if err := c.Verify(p3, ipA, "", t0); err != nil {
		t.Fatalf("défi au bon niveau : %v", err)
	}
}

func TestUsedForgotten(t *testing.T) {
	now := t0
	c := newCap(&now)
	_, p := solved(t, c, ipA)
	now = t0.Add(5 * time.Second)
	if err := c.Verify(p, ipA, "", t0); err != nil {
		t.Fatal(err)
	}
	c.RecordCreate(ipA)
	now = t0.Add(2 * time.Hour)
	c.Challenge(ipB) // déclenche le nettoyage
	c.mu.Lock()
	defer c.mu.Unlock()
	if len(c.used) != 0 || len(c.creates) != 0 {
		t.Fatalf("mémoire non nettoyée : used=%d creates=%d", len(c.used), len(c.creates))
	}
}

func TestConcurrentSingleUse(t *testing.T) {
	now := t0
	c := newCap(&now)
	_, p := solved(t, c, ipA)
	now = t0.Add(5 * time.Second)
	res := make(chan error, 20)
	for i := 0; i < 20; i++ {
		go func() { res <- c.Verify(p, ipA, "", t0) }()
	}
	ok := 0
	for i := 0; i < 20; i++ {
		if <-res == nil {
			ok++
		}
	}
	if ok != 1 {
		t.Fatalf("%d usages acceptés", ok)
	}
}

// Spec §36 S15 : les heures gardées pour la difficulté sont arrondies à la minute
// (supérieure : une création compte au moins une heure) ; elles comptent toutes, même à quelques
// secondes d'écart.
func TestCreateTimesRoundedToMinute(t *testing.T) {
	now := t0.Add(17*time.Second + 300*time.Millisecond)
	c := newCap(&now)
	for i := 0; i < 30; i++ {
		c.RecordCreate(ipA)
		now = now.Add(time.Second)
	}
	c.mu.Lock()
	for _, ts := range c.creates {
		for _, x := range ts {
			if x.Unix()%60 != 0 || x.Nanosecond() != 0 {
				t.Errorf("heure non arrondie : %v", x)
			}
		}
	}
	c.mu.Unlock()
	if ch, _ := c.Challenge(ipA); ch.MaxNumber != 20000<<3 {
		t.Fatalf("difficulté après 30 créations : %d", ch.MaxNumber)
	}
	// 12:00:17 → 12:01 : comptée jusqu'à 13:01 (jamais moins d'une heure).
	now = t0.Add(time.Hour + 30*time.Second)
	if ch, _ := c.Challenge(ipA); ch.MaxNumber != 20000<<3 {
		t.Fatalf("oubliée avant une heure : %d", ch.MaxNumber)
	}
	now = t0.Add(time.Hour + time.Minute)
	if ch, _ := c.Challenge(ipA); ch.MaxNumber != 20000 {
		t.Fatalf("après l'heure : %d", ch.MaxNumber)
	}
}

// La clé de liaison à la connexion (HMAC tronqué
// du /64) est tirée au hasard et remplacée à minuit UTC, comme les clés du limiteur ; celle de
// la veille ne sert plus qu'une heure (défis en vol, difficulté de la dernière heure), puis elle
// est effacée. Sans cela, une lecture de la mémoire reliait toute liaison à son adresse IPv4 en
// essayant toutes les adresses, pendant toute la vie du processus.
func TestBindKeyRotatesAtMidnight(t *testing.T) {
	soir := time.Date(2026, 11, 4, 23, 59, 0, 0, time.UTC)
	now := soir
	c := newCap(&now)
	bindOf := func(ch Challenge) string { return saltRe.FindStringSubmatch(ch.Salt)[1] }
	ch1, err := c.Challenge(ipA)
	if err != nil {
		t.Fatal(err)
	}
	creer(c, 20)

	// 00:00:30 : nouvelle clé, nouvelle liaison pour la même connexion.
	now = soir.Add(90 * time.Second)
	ch2, err := c.Challenge(ipA)
	if err != nil {
		t.Fatal(err)
	}
	if bindOf(ch2) == bindOf(ch1) {
		t.Fatal("liaison inchangée après minuit UTC")
	}
	// La difficulté de la dernière heure est gardée (vingt créations : niveau 2).
	if ch2.MaxNumber != 20000<<2 {
		t.Fatalf("difficulté perdue à minuit : %d", ch2.MaxNumber)
	}
	creer(c, 10) // sous la nouvelle clé
	if ch, _ := c.Challenge(ipA); ch.MaxNumber != 20000<<3 {
		t.Fatalf("créations de part et d'autre de minuit : %d", ch.MaxNumber)
	}

	// Après 01:00 UTC : la clé de la veille est effacée.
	now = time.Date(2026, 11, 5, 1, 0, 1, 0, time.UTC)
	if _, err := c.Challenge(ipA); err != nil {
		t.Fatal(err)
	}
	c.mu.Lock()
	prev := c.bindPrev
	c.mu.Unlock()
	if prev != nil {
		t.Fatal("clé de la veille encore en mémoire après 01:00 UTC")
	}
	// Les clés de liaison ne viennent pas de la clé du processus : deux instances sur la même
	// clé ne lient pas la connexion de la même façon.
	other := newCap(&now)
	a, _ := c.Challenge(ipB)
	b, _ := other.Challenge(ipB)
	if bindOf(a) == bindOf(b) {
		t.Fatal("liaison déduite de la clé du processus")
	}
}

// Un défi émis juste avant minuit et résolu juste après est accepté (clé de la veille) ; un
// défi trop facile de la veille reste refusé.
func TestBindKeyPreviousDayAccepted(t *testing.T) {
	soir := time.Date(2026, 11, 4, 23, 59, 30, 0, time.UTC)
	now := soir
	c := newCap(&now)
	_, p := solved(t, c, ipA)
	_, facile := solved(t, c, ipA)
	now = soir.Add(time.Minute) // 00:00:30
	if err := c.Verify(p, ipA, "", soir.Add(-5*time.Second)); err != nil {
		t.Fatalf("défi de 23:59 refusé après minuit : %v", err)
	}
	if err := c.Verify(p, ipA, "", soir.Add(-5*time.Second)); !errors.Is(err, ErrInvalid) {
		t.Fatalf("défi rejoué : %v", err)
	}
	// Une autre connexion ne s'en sert pas.
	if err := c.Verify(facile, ipB, "", soir.Add(-5*time.Second)); !errors.Is(err, ErrInvalid) {
		t.Fatalf("autre connexion : %v", err)
	}
	creer(c, 20)
	if err := c.Verify(facile, ipA, "", soir.Add(-5*time.Second)); !errors.Is(err, ErrInvalid) {
		t.Fatalf("défi trop facile de la veille accepté : %v", err)
	}
}
