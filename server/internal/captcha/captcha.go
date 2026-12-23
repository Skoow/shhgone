// Package captcha fournit l'anti-robot ALTCHA adaptatif (spec §22).
//
// Format ALTCHA v1 (celui de altcha-lib-go v1.0.0, retirée le 14 décembre 2026 : revue
// docs/conception/revues/2026-12-14-revue-altcha-v2.md) : défi = hex(SHA-256(sel ‖ décimal(nombre))),
// signature = hex(HMAC-SHA-256(clé, défi)), avec crypto/sha256 et crypto/hmac. Le sel a un format fixe :
//
//	<24 hex aléatoires>.<16 hex liés à la connexion>.<niveau 0–3>?expires=<10 chiffres>&
//
// Le format fixe empêche de déplacer des chiffres entre le nombre et le sel (la chaîne
// hachée étant la même). Le niveau est la difficulté au moment de l'émission : un défi
// dont le niveau est inférieur de plus d'un cran au niveau actuel de la connexion est refusé, pour que la
// difficulté ne puisse pas être contournée en stockant des défis faciles à l'avance.
// Tout est en mémoire ; rien n'est lié à une adresse IP en clair. La clé de liaison est tirée
// au hasard et remplacée à minuit UTC, comme les clés du limiteur ; celle de la veille sert
// encore une heure (défis en vol, difficulté de la dernière heure), puis elle est effacée.
package captcha

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"math/big"
	"net/netip"
	"regexp"
	"strconv"
	"sync"
	"time"

	"github.com/skoow/shhdrop/server/internal/limits"
)

// Difficulté (décision du 26 novembre, §22 D4) : toujours exigée, niveau 0 « invisible »
// (20 000 au plus, 10 000 condensés en moyenne : environ 0,4 s sur un téléphone moyen, mesuré
// au navigateur ralenti 4 fois). Elle le reste pour parNiveau créations de la connexion dans
// l'heure, puis double à chaque tranche de parNiveau, jusqu'au niveau 3 (environ 3 s) : une
// personne ou un réseau partagé ne la voit jamais (décision du propriétaire, 22 décembre 2026).
const (
	baseMax    = 20000
	maxLevel   = 3
	parNiveau  = 10
	ttl        = 10 * time.Minute
	minFill    = 3 * time.Second
	window     = time.Hour
	maxPayload = 2048
	sweepEvery = time.Minute
)

// ErrInvalid : refus unique, quelle que soit la vérification qui a échoué.
var ErrInvalid = errors.New("anti-robot invalide")

// Le « & » final est le délimiteur du format v1 (altcha-lib-go ≥ 1.0.0) contre le
// raboutage du sel et du nombre (GO-2025-4239) ; le format strict ci-dessous le bloquait déjà.
var saltRe = regexp.MustCompile(`^[0-9a-f]{24}\.([0-9a-f]{16})\.([0-3])\?expires=([0-9]{10})&$`)

// algorithm : seul algorithme du format v1 émis et accepté.
const algorithm = "SHA-256"

// Challenge : défi servi par GET /api/captcha (mêmes champs JSON que le format ALTCHA v1).
type Challenge struct {
	Algorithm string `json:"algorithm"`
	Challenge string `json:"challenge"`
	MaxNumber int64  `json:"maxNumber"`
	Salt      string `json:"salt"`
	Signature string `json:"signature"`
}

// solution : preuve envoyée par le site, JSON en base64 (champs du format v1 ; `took` ignoré).
type solution struct {
	Algorithm string `json:"algorithm"`
	Challenge string `json:"challenge"`
	Number    int64  `json:"number"`
	Salt      string `json:"salt"`
	Signature string `json:"signature"`
}

// sign rend le défi et sa signature pour un sel complet (« & » final compris) et un nombre.
func (c *Captcha) sign(salt string, n int64) (challenge, signature string) {
	h := sha256.Sum256([]byte(salt + strconv.FormatInt(n, 10)))
	challenge = hex.EncodeToString(h[:])
	m := hmac.New(sha256.New, c.sigKey)
	m.Write([]byte(challenge))
	return challenge, hex.EncodeToString(m.Sum(nil))
}

type Captcha struct {
	sigKey []byte
	now    func() time.Time

	mu sync.Mutex
	// bindKey : clé de liaison du jour UTC bindDay (crypto/rand, jamais écrite) ; bindPrev :
	// celle de la veille jusqu'à prevUntil (minuit + window), nil ensuite.
	bindKey, bindPrev []byte
	bindDay           int64
	prevUntil         time.Time

	used      map[string]int64       // sel consommé → expiration (unix)
	creates   map[string][]time.Time // lien de connexion → créations de la dernière heure
	lastSweep time.Time
}

// New prend une clé aléatoire d'au moins 32 octets, générée au démarrage.
func New(hmacKey []byte, now func() time.Time) *Captcha {
	if len(hmacKey) < 32 {
		panic("captcha: clé trop courte")
	}
	return &Captcha{
		sigKey:  derive(hmacKey, "shhdrop altcha signature"),
		now:     now,
		bindKey: randomKey(),
		bindDay: utcDay(now()),
		used:    map[string]int64{},
		creates: map[string][]time.Time{},
	}
}

func randomKey() []byte {
	k := make([]byte, 32)
	if _, err := rand.Read(k); err != nil {
		panic(err) // crypto/rand ne renvoie pas d'erreur sous Linux
	}
	return k
}

// utcDay : jours UTC depuis 1970 (arrondi vers le bas, dates d'avant 1970 comprises).
func utcDay(t time.Time) int64 {
	u := t.Unix()
	d := u / 86400
	if u%86400 < 0 {
		d--
	}
	return d
}

// rotateLocked remplace la clé de liaison à minuit UTC et efface celle de la veille une heure
// plus tard (même règle que le limiteur : nouvelle clé aléatoire, l'ancienne effacée).
func (c *Captcha) rotateLocked(now time.Time) {
	if c.bindPrev != nil && !now.Before(c.prevUntil) {
		clear(c.bindPrev)
		c.bindPrev = nil
	}
	d := utcDay(now)
	if d == c.bindDay {
		return
	}
	clear(c.bindPrev)
	c.bindPrev = nil
	if d == c.bindDay+1 {
		c.bindPrev = c.bindKey
		c.prevUntil = time.Unix(d*86400, 0).Add(window)
	} else {
		clear(c.bindKey)
	}
	c.bindKey = randomKey()
	c.bindDay = d
}

func derive(key []byte, label string) []byte {
	h := hmac.New(sha256.New, key)
	h.Write([]byte(label))
	return h.Sum(nil)
}

// bindsLocked rend 16 hex liés à la connexion (/64 ou IPv4), sans révéler l'adresse, sous la
// clé du jour (cur) et sous celle de la veille tant qu'elle est gardée (prev, sinon "").
func (c *Captcha) bindsLocked(ip netip.Addr, now time.Time) (cur, prev string) {
	c.rotateLocked(now)
	p64, _ := limits.Prefixes(ip)
	cur = bindWith(c.bindKey, p64)
	if c.bindPrev != nil {
		prev = bindWith(c.bindPrev, p64)
	}
	return cur, prev
}

func bindWith(key []byte, p64 string) string {
	h := hmac.New(sha256.New, key)
	h.Write([]byte(p64))
	return hex.EncodeToString(h.Sum(nil)[:8])
}

// levelLocked : niveau de la connexion, selon ses créations de la dernière heure sous les deux clés.
func (c *Captcha) levelLocked(cur, prev string, now time.Time) int {
	n := c.recentLocked(cur, now)
	if prev != "" {
		n += c.recentLocked(prev, now)
	}
	return min(n/parNiveau, maxLevel)
}

// sweepLocked oublie les sels expirés et les créations de plus d'une heure (au plus une fois par minute).
func (c *Captcha) sweepLocked(now time.Time) {
	if now.Sub(c.lastSweep) < sweepEvery && !now.Before(c.lastSweep) {
		return
	}
	c.lastSweep = now
	for s, exp := range c.used {
		if now.Unix() >= exp {
			delete(c.used, s)
		}
	}
	for b := range c.creates {
		c.recentLocked(b, now)
	}
}

// recentLocked rend le nombre de créations de la dernière heure.
func (c *Captcha) recentLocked(b string, now time.Time) int {
	ts := c.creates[b]
	i := 0
	for i < len(ts) && now.Sub(ts[i]) >= window {
		i++
	}
	ts = ts[i:]
	if len(ts) == 0 {
		delete(c.creates, b)
	} else {
		c.creates[b] = ts
	}
	return len(ts)
}

// Challenge émet un défi lié à la connexion, valable ttl.
func (c *Captcha) Challenge(ip netip.Addr) (Challenge, error) {
	now := c.now()
	c.mu.Lock()
	b, bp := c.bindsLocked(ip, now)
	c.sweepLocked(now)
	level := c.levelLocked(b, bp, now)
	c.mu.Unlock()

	rnd := make([]byte, 12)
	if _, err := rand.Read(rnd); err != nil {
		return Challenge{}, err
	}
	maxNumber := int64(baseMax) << level
	n, err := rand.Int(rand.Reader, big.NewInt(maxNumber+1)) // 0 à maxNumber compris, comme la v1
	if err != nil {
		return Challenge{}, err
	}
	salt := hex.EncodeToString(rnd) + "." + b + "." + strconv.Itoa(level) +
		"?expires=" + strconv.FormatInt(now.Add(ttl).Unix(), 10) + "&"
	ch, sig := c.sign(salt, n.Int64())
	return Challenge{Algorithm: algorithm, Challenge: ch, MaxNumber: maxNumber, Salt: salt, Signature: sig}, nil
}

// RecordCreate compte une création réussie (levelLocked).
func (c *Captcha) RecordCreate(ip netip.Addr) {
	now := c.now()
	c.mu.Lock()
	defer c.mu.Unlock()
	b, _ := c.bindsLocked(ip, now)
	c.sweepLocked(now)
	// Heure arrondie à la minute supérieure (spec §36 S15) : rien de plus précis n'est gardé,
	// et une création compte toujours au moins une heure.
	at := now.Truncate(time.Minute)
	if at.Before(now) {
		at = at.Add(time.Minute)
	}
	c.creates[b] = append(c.creates[b], at)
}

// Verify accepte une solution une seule fois. shownAt est l'heure d'affichage de la page
// (venue d'un jeton signé). Toute erreur est ErrInvalid.
func (c *Captcha) Verify(payload string, ip netip.Addr, honeypot string, shownAt time.Time) error {
	now := c.now()
	if honeypot != "" || now.Sub(shownAt) < minFill || len(payload) > maxPayload {
		return ErrInvalid
	}
	raw, err := base64.StdEncoding.DecodeString(payload)
	if err != nil {
		return ErrInvalid
	}
	var p solution
	if json.Unmarshal(raw, &p) != nil || p.Algorithm != algorithm {
		return ErrInvalid
	}
	m := saltRe.FindStringSubmatch(p.Salt)
	if m == nil {
		return ErrInvalid
	}
	level, _ := strconv.Atoi(m[2])
	exp, _ := strconv.ParseInt(m[3], 10, 64)
	if now.Unix() >= exp || exp > now.Add(ttl).Unix() {
		return ErrInvalid
	}
	c.mu.Lock()
	b, bp := c.bindsLocked(ip, now)
	c.mu.Unlock()
	// Clé du jour, ou de la veille pour un défi émis avant minuit (ttl au plus).
	okCur := hmac.Equal([]byte(m[1]), []byte(b))
	okPrev := bp != "" && hmac.Equal([]byte(m[1]), []byte(bp))
	if !okCur && !okPrev {
		return ErrInvalid
	}
	// Le sel finit déjà par « & » (saltRe) : la v1 le hachait tel quel.
	wantCh, wantSig := c.sign(p.Salt, p.Number)
	if !hmac.Equal([]byte(wantCh), []byte(p.Challenge)) || !hmac.Equal([]byte(wantSig), []byte(p.Signature)) {
		return ErrInvalid
	}

	c.mu.Lock()
	defer c.mu.Unlock()
	b, bp = c.bindsLocked(ip, now)
	c.sweepLocked(now)
	// Un niveau de retard passe : un voisin de réseau a pu créer depuis l'émission du défi.
	if level+1 < c.levelLocked(b, bp, now) {
		return ErrInvalid
	}
	if _, dup := c.used[p.Salt]; dup {
		return ErrInvalid
	}
	c.used[p.Salt] = exp
	return nil
}
