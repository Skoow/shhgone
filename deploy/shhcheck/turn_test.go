package main

import (
	"crypto/hmac"
	"crypto/sha1" //nolint:gosec // identifiants temporaires de TURN : HMAC-SHA1 imposé par le protocole
	"encoding/base64"
	"errors"
	"io"
	"net"
	"net/netip"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/pion/stun/v3"
	"github.com/pion/turn/v4"
)

const secretTest = "0123456789abcdef0123456789abcdef"

// identifiants : ceux que calcule le serveur Go (internal/api/turn.go).
func identifiants(secret string, exp time.Time) (string, string) {
	return identifiantsAvec(secret, exp, "00112233445566778899aabbccddeeff")
}

// identifiantsAvec : alea = 32 chiffres hex, étiquette de siège (16) puis aléa (16).
func identifiantsAvec(secret string, exp time.Time, alea string) (string, string) {
	nom := strconv.FormatInt(exp.Unix(), 10) + ":" + alea
	m := hmac.New(sha1.New, []byte(secret))
	m.Write([]byte(nom))
	return nom, base64.StdEncoding.EncodeToString(m.Sum(nil))
}

func ecrireSecret(t *testing.T, contenu string, mode os.FileMode) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), "turn.secret")
	// Chmod après l'écriture : le mode exact, sans l'umask du processus.
	if err := os.WriteFile(p, []byte(contenu), mode); err != nil || os.Chmod(p, mode) != nil {
		t.Fatal(err)
	}
	return p
}

func TestPublique(t *testing.T) {
	for s, attendu := range map[string]bool{
		"203.0.113.9": true, "8.8.8.8": true, "192.0.2.2": true,
		"10.1.2.3": false, "172.16.0.1": false, "192.168.1.1": false, "127.0.0.1": false, "169.254.1.1": false,
		"100.64.0.1": false, "198.18.0.1": false, "0.0.0.0": false, "224.0.0.1": false, "255.255.255.255": false,
		"::1": false, "2001:db8::1": false, "::ffff:10.0.0.1": false,
	} {
		if got := publique(netip.MustParseAddr(s)); got != attendu {
			t.Errorf("publique(%s) = %v", s, got)
		}
	}
}

func TestLireConfTurn(t *testing.T) {
	bon := ecrireSecret(t, secretTest+"\n", 0o440) // comme deploy.sh (relais du groupe 65532)
	defaut := func() (netip.Addr, error) { return netip.MustParseAddr("203.0.113.9"), nil }
	prive := func() (netip.Addr, error) { return netip.MustParseAddr("10.0.0.5"), nil }
	poser := func(kv map[string]string) {
		for _, k := range []string{"SHH_TURN_SECRET_FILE", "SHH_TURN_IP", "SHH_TURN_PORT", "SHH_TURN_PORTS", "SHH_TURN_ALLOCATIONS", "SHH_TURN_PAR_IP", "SHH_TURN_PAR_NOM", "SHH_TURN_KBPS", "SHH_TURN_KBPS_TOTAL"} {
			t.Setenv(k, kv[k])
		}
	}
	poser(map[string]string{"SHH_TURN_SECRET_FILE": bon})
	c, err := lireConfTurn(defaut)
	if err != nil || c.secret != secretTest || c.ip.String() != "203.0.113.9" || c.port != 3478 || c.min != 49160 || c.max != 49999 || c.allocations != 200 || c.parIP != 24 || c.parNom != 10 || c.octetsSecond != 312500 || c.total == nil || c.total.octetsSecond != 150000*1000/8 {
		t.Fatalf("défauts : %+v %v", c, err)
	}
	for nom, cas := range map[string]struct {
		env    map[string]string
		defaut func() (netip.Addr, error)
		err    string
	}{
		"adresse privée détectée":         {map[string]string{"SHH_TURN_SECRET_FILE": bon}, prive, "pas une adresse publique"},
		"IPv6":                            {map[string]string{"SHH_TURN_SECRET_FILE": bon, "SHH_TURN_IP": "2001:db8::1"}, defaut, "IPv4"},
		"secret absent":                   {map[string]string{}, defaut, "illisible"},
		"secret lisible par tous":         {map[string]string{"SHH_TURN_SECRET_FILE": ecrireSecret(t, secretTest, 0o644)}, defaut, "0400"},
		"secret modifiable par le groupe": {map[string]string{"SHH_TURN_SECRET_FILE": ecrireSecret(t, secretTest, 0o460)}, defaut, "0400"},
		"secret court":                    {map[string]string{"SHH_TURN_SECRET_FILE": ecrireSecret(t, "court", 0o600)}, defaut, "32 à 128"},
		"plage trop petite":               {map[string]string{"SHH_TURN_SECRET_FILE": bon, "SHH_TURN_PORTS": "50000-50003"}, defaut, "SHH_TURN_PORTS"},
		"plage avec l'écoute":             {map[string]string{"SHH_TURN_SECRET_FILE": bon, "SHH_TURN_PORTS": "3000-4000"}, defaut, "SHH_TURN_PORTS"},
		"débit absurde":                   {map[string]string{"SHH_TURN_SECRET_FILE": bon, "SHH_TURN_KBPS": "5"}, defaut, "SHH_TURN_KBPS"},
		"débit total absurde":             {map[string]string{"SHH_TURN_SECRET_FILE": bon, "SHH_TURN_KBPS_TOTAL": "999"}, defaut, "SHH_TURN_KBPS_TOTAL"},
		"allocations absurdes":            {map[string]string{"SHH_TURN_SECRET_FILE": bon, "SHH_TURN_ALLOCATIONS": "1"}, defaut, "SHH_TURN_ALLOCATIONS"},
		"part par adresse nulle":          {map[string]string{"SHH_TURN_SECRET_FILE": bon, "SHH_TURN_PAR_IP": "0"}, defaut, "SHH_TURN_PAR_IP"},
		"part par siège illisible":        {map[string]string{"SHH_TURN_SECRET_FILE": bon, "SHH_TURN_PAR_NOM": "dix"}, defaut, "SHH_TURN_PAR_NOM"},
	} {
		poser(cas.env)
		_, err := lireConfTurn(cas.defaut)
		if err == nil || !strings.Contains(err.Error(), cas.err) {
			t.Errorf("%s : %v", nom, err)
		}
		if err != nil && strings.Contains(err.Error(), secretTest) {
			t.Errorf("%s : le message cite le secret", nom)
		}
	}
	// Adresse privée donnée explicitement : acceptée (réseau privé voulu, banc d'essai).
	poser(map[string]string{"SHH_TURN_SECRET_FILE": bon, "SHH_TURN_IP": "192.168.1.2"})
	if c, err := lireConfTurn(defaut); err != nil || c.ip.String() != "192.168.1.2" {
		t.Fatalf("SHH_TURN_IP privée : %v %v", c.ip, err)
	}
	// Adresse donnée : prise telle quelle, sans détection.
	poser(map[string]string{"SHH_TURN_SECRET_FILE": bon, "SHH_TURN_IP": "198.51.100.7"})
	if c, err := lireConfTurn(prive); err != nil || c.ip.String() != "198.51.100.7" {
		t.Fatalf("SHH_TURN_IP : %v %v", c.ip, err)
	}
}

// Seules les allocations de ce relais sont joignables : son adresse, sa plage ; jamais Internet.
func TestPermis(t *testing.T) {
	c := &confTurn{ip: netip.MustParseAddr("203.0.113.9"), min: 49160, max: 49999}
	for s, attendu := range map[string]bool{
		"203.0.113.9:49160": true, "203.0.113.9:49999": true, "[::ffff:203.0.113.9]:49200": true,
		"203.0.113.9:443": false, "203.0.113.9:22": false, "203.0.113.9:3478": false, "203.0.113.9:50000": false,
		"8.8.8.8:5000": false, "8.8.8.8:49200": false, "10.0.0.1:5000": false, "127.0.0.1:49170": false, "172.30.53.2:8080": false,
	} {
		if got := c.permis(netip.MustParseAddrPort(s)); got != attendu {
			t.Errorf("permis(%s) = %v", s, got)
		}
	}
}

type faussePrise struct {
	net.PacketConn
	envoyes int
}

func (f *faussePrise) WriteTo(p []byte, _ net.Addr) (int, error) {
	f.envoyes += len(p)
	return len(p), nil
}

// Débit : au-delà du seau (une seconde de débit), les paquets sont jetés ; il se remplit au fil du temps.
func TestConnBridee(t *testing.T) {
	c := &confTurn{ip: netip.MustParseAddr("203.0.113.9"), min: 49160, max: 49999, octetsSecond: 10_000}
	f := &faussePrise{}
	now := time.Unix(1_700_000_000, 0)
	b := &connBridee{PacketConn: f, c: c, compte: &atomic.Int64{}, jetons: 10_000, maintien: func() time.Time { return now }}
	vers := &net.UDPAddr{IP: net.ParseIP("203.0.113.9"), Port: 49200}
	p := make([]byte, 1000)
	for i := 0; i < 15; i++ {
		if n, err := b.WriteTo(p, vers); n != 1000 || err != nil {
			t.Fatal(n, err)
		}
	}
	if f.envoyes != 10_000 {
		t.Fatalf("envoyés : %d, attendu 10 000", f.envoyes)
	}
	now = now.Add(500 * time.Millisecond)
	for i := 0; i < 10; i++ {
		_, _ = b.WriteTo(p, vers)
	}
	if f.envoyes != 15_000 {
		t.Fatalf("après 0,5 s : %d, attendu 15 000", f.envoyes)
	}
	// Destination interdite : jetée, sans consommer le débit.
	now = now.Add(time.Second)
	_, _ = b.WriteTo(p, &net.UDPAddr{IP: net.ParseIP("10.0.0.1"), Port: 5000})
	_, _ = b.WriteTo(p, &net.UDPAddr{IP: net.ParseIP("8.8.8.8"), Port: 49200})
	_, _ = b.WriteTo(p, &net.UDPAddr{IP: net.ParseIP("203.0.113.9"), Port: 22})
	if f.envoyes != 15_000 {
		t.Fatalf("destination interdite envoyée : %d", f.envoyes)
	}
}

// demarrer : relais réel sur la boucle locale (qui tient lieu d'adresse publique ici).
func demarrer(t *testing.T, allocations int, parIP ...int) (confTurn, string) {
	return demarrerAvec(t, allocations, func(c *confTurn) {
		if len(parIP) == 1 {
			c.parIP = parIP[0]
		}
	})
}

func demarrerAvec(t *testing.T, allocations int, regler func(*confTurn)) (confTurn, string) {
	t.Helper()
	l, err := net.ListenPacket("udp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := l.LocalAddr().(*net.UDPAddr).Port
	l.Close()
	c := confTurn{secret: secretTest, ip: netip.MustParseAddr("127.0.0.1"), port: port, min: 40000, max: 40100, allocations: allocations, parIP: 100, parNom: 100, octetsSecond: 1 << 20}
	regler(&c)
	srv, err := serveurTurn(c, "127.0.0.1")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { srv.Close() })
	return c, net.JoinHostPort("127.0.0.1", strconv.Itoa(port))
}

func client(t *testing.T, adresse, nom, mdp string) *turn.Client {
	t.Helper()
	conn, err := net.ListenPacket("udp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	cl, err := turn.NewClient(&turn.ClientConfig{TURNServerAddr: adresse, STUNServerAddr: adresse, Username: nom, Password: mdp, Realm: realmTurn, Conn: conn, LoggerFactory: silence(), RTO: 200 * time.Millisecond})
	if err != nil {
		t.Fatal(err)
	}
	if err := cl.Listen(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { cl.Close(); conn.Close() })
	return cl
}

// De bout en bout : deux participants, chacun son allocation, échangent par le relais ; mauvais
// identifiants et identifiants échus refusés ; plafond d'allocations ; aucune sortie hors de la plage.
func TestRelaisDeBoutEnBout(t *testing.T) {
	_, adresse := demarrer(t, 3)
	nom, mdp := identifiants(secretTest, time.Now().Add(time.Hour))

	a := client(t, adresse, nom, mdp)
	b := client(t, adresse, nom, mdp)
	ra, err := a.Allocate()
	if err != nil {
		t.Fatal("allocation A :", err)
	}
	defer ra.Close()
	rb, err := b.Allocate()
	if err != nil {
		t.Fatal("allocation B :", err)
	}
	defer rb.Close()
	if p := ra.LocalAddr().(*net.UDPAddr).Port; p < 40000 || p > 40100 {
		t.Fatalf("port relayé hors plage : %d", p)
	}
	// A écrit vers l'allocation de B (la bibliothèque crée la permission) ; B lit.
	if _, err := rb.WriteTo([]byte("ouvre"), ra.LocalAddr()); err != nil {
		t.Fatal(err)
	}
	if _, err := ra.WriteTo([]byte("bonjour"), rb.LocalAddr()); err != nil {
		t.Fatal(err)
	}
	buf := make([]byte, 64)
	_ = rb.SetReadDeadline(time.Now().Add(3 * time.Second))
	for {
		n, from, err := rb.ReadFrom(buf)
		if err != nil {
			t.Fatal("rien reçu par le relais :", err)
		}
		if string(buf[:n]) == "bonjour" {
			if from.String() != ra.LocalAddr().String() {
				t.Fatalf("expéditeur vu : %v, attendu l'allocation de A %v", from, ra.LocalAddr())
			}
			break
		}
	}

	// Contrôle d'exploitation de deploy.sh : le relais répond en STUN ; un port muet, non.
	if err := stunMain(adresse); err != nil {
		t.Fatal("stun :", err)
	}
	muet, _ := net.ListenPacket("udp4", "127.0.0.1:0")
	defer muet.Close()
	if err := stunMain(muet.LocalAddr().String()); err == nil {
		t.Fatal("stun : un port muet passe le contrôle")
	}

	// Une destination de la machine hors plage (ici un port local qui écoute) ne reçoit rien.
	cible, err := net.ListenPacket("udp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer cible.Close()
	_, _ = ra.WriteTo([]byte("rebond"), cible.LocalAddr())
	_ = cible.SetReadDeadline(time.Now().Add(700 * time.Millisecond))
	if n, _, err := cible.ReadFrom(buf); err == nil {
		t.Fatalf("un port de la machine hors plage a reçu %q", buf[:n])
	}

	// Plafond : 3 allocations ; la troisième passe, la quatrième est refusée.
	c3 := client(t, adresse, nom, mdp)
	r3, err := c3.Allocate()
	if err != nil {
		t.Fatal("troisième allocation :", err)
	}
	defer r3.Close()
	// Audit du 5 décembre : une autre allocation du relais (même adresse, donc même permission)
	// n'atteint pas B tant que B ne lui a pas écrit ; A, si.
	if _, err := r3.WriteTo([]byte("intrus"), rb.LocalAddr()); err != nil {
		t.Fatal(err)
	}
	if _, err := ra.WriteTo([]byte("encore"), rb.LocalAddr()); err != nil {
		t.Fatal(err)
	}
	_ = rb.SetReadDeadline(time.Now().Add(1500 * time.Millisecond))
	for {
		n, from, err := rb.ReadFrom(buf)
		if err != nil {
			t.Fatal("rien reçu de A :", err)
		}
		if string(buf[:n]) == "intrus" || from.String() == r3.LocalAddr().String() {
			t.Fatalf("B a reçu %q d'une allocation à laquelle il n'a jamais écrit", buf[:n])
		}
		if string(buf[:n]) == "encore" {
			break
		}
	}
	c4 := client(t, adresse, nom, mdp)
	if r4, err := c4.Allocate(); err == nil {
		r4.Close()
		t.Fatal("quatrième allocation acceptée au-delà du plafond")
	}

	// Identifiants faux ou échus : refusés.
	faux := client(t, adresse, nom, "AAAAAAAAAAAAAAAAAAAAAAAAAAA=")
	if r, err := faux.Allocate(); err == nil {
		r.Close()
		t.Fatal("mot de passe faux accepté")
	}
	nomEchu, mdpEchu := identifiants(secretTest, time.Now().Add(-time.Minute))
	echu := client(t, adresse, nomEchu, mdpEchu)
	if r, err := echu.Allocate(); err == nil {
		r.Close()
		t.Fatal("identifiants échus acceptés")
	}
}

// Plafond par adresse d'origine : au-delà, refus ; une allocation rendue libère sa place.
func TestPlafondParOrigine(t *testing.T) {
	_, adresse := demarrer(t, 100, 2)
	nom, mdp := identifiants(secretTest, time.Now().Add(time.Hour))
	a := client(t, adresse, nom, mdp)
	ra, err := a.Allocate()
	if err != nil {
		t.Fatal(err)
	}
	b := client(t, adresse, nom, mdp)
	rb, err := b.Allocate()
	if err != nil {
		t.Fatal(err)
	}
	defer rb.Close()
	c := client(t, adresse, nom, mdp)
	if r, err := c.Allocate(); err == nil {
		r.Close()
		t.Fatal("troisième allocation de la même adresse acceptée")
	}
	// Rendue : la place se libère.
	ra.Close()
	a.Close()
	deadline := time.Now().Add(3 * time.Second)
	for {
		d := client(t, adresse, nom, mdp)
		r, err := d.Allocate()
		if err == nil {
			r.Close()
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("place jamais rendue :", err)
		}
		time.Sleep(100 * time.Millisecond)
	}
}

// Plafond par identifiant : un même nom ne prend pas plus de parNom allocations, même depuis
// plusieurs adresses (le nonce de la bibliothèque n'est pas lié à l'adresse).
func TestPlafondParNom(t *testing.T) {
	_, adresse := demarrerAvec(t, 100, func(c *confTurn) { c.parNom = 2 })
	nom, mdp := identifiants(secretTest, time.Now().Add(time.Hour))
	for i := 0; i < 2; i++ {
		r, err := client(t, adresse, nom, mdp).Allocate()
		if err != nil {
			t.Fatal(i, err)
		}
		defer r.Close()
	}
	if r, err := client(t, adresse, nom, mdp).Allocate(); err == nil {
		r.Close()
		t.Fatal("troisième allocation du même identifiant acceptée")
	}
	// Audit du 5 décembre : un nouvel identifiant du MÊME appareil (même étiquette, autre aléa)
	// partage le quota ; celui d'un autre appareil a le sien.
	meme, mdpM := identifiantsAvec(secretTest, time.Now().Add(2*time.Hour), "0011223344556677ffeeddccbbaa9988")
	if r, err := client(t, adresse, meme, mdpM).Allocate(); err == nil {
		r.Close()
		t.Fatal("identifiant redemandé par le même siège : quota multiplié")
	}
	autre, mdp2 := identifiantsAvec(secretTest, time.Now().Add(2*time.Hour), "8899aabbccddeeff0011223344556677")
	r, err := client(t, adresse, autre, mdp2).Allocate()
	if err != nil {
		t.Fatal("un autre siège est refusé :", err)
	}
	r.Close()
}

// Débit de tout le relais (audit du 5 décembre) : partagé entre les allocations.
func TestDebitTotal(t *testing.T) {
	now := time.Unix(1_700_000_000, 0)
	total := &seau{octetsSecond: 1500, jetons: 1500}
	c := &confTurn{ip: netip.MustParseAddr("203.0.113.9"), min: 49160, max: 49999, octetsSecond: 10_000, total: total}
	vers := &net.UDPAddr{IP: net.ParseIP("203.0.113.9"), Port: 49200}
	p := make([]byte, 1000)
	f1, f2 := &faussePrise{}, &faussePrise{}
	b1 := &connBridee{PacketConn: f1, c: c, compte: &atomic.Int64{}, jetons: 10_000, maintien: func() time.Time { return now }}
	b2 := &connBridee{PacketConn: f2, c: c, compte: &atomic.Int64{}, jetons: 10_000, maintien: func() time.Time { return now }}
	_, _ = b1.WriteTo(p, vers)
	_, _ = b2.WriteTo(p, vers)
	if f1.envoyes+f2.envoyes != 1000 {
		t.Fatalf("envoyés : %d + %d, attendu 1000 en tout (plafond global)", f1.envoyes, f2.envoyes)
	}
	now = now.Add(time.Second)
	_, _ = b2.WriteTo(p, vers)
	if f2.envoyes != 1000 {
		t.Fatalf("après 1 s : %d envoyés par la seconde allocation", f2.envoyes)
	}
	if (*seau)(nil).prendre(1<<30, now) != true {
		t.Fatal("sans plafond global : refusé")
	}
}

// demande : message STUN de la méthode donnée, avec ces attributs de 8 octets.
func demande(t *testing.T, methode stun.Method, attrs ...stun.AttrType) *stun.Message {
	t.Helper()
	m, err := stun.Build(stun.TransactionID, stun.NewType(methode, stun.ClassRequest))
	if err != nil {
		t.Fatal(err)
	}
	for _, a := range attrs {
		m.Add(a, []byte{0x80, 0, 0, 0, 0, 0, 0, 0})
	}
	m.WriteHeader()
	return m
}

// Le vrai relais passe chaque message par garde, en UDP et en TCP : une allocation avec EVEN-PORT
// reste sans réponse, une allocation simple (sans identifiant) reçoit un refus.
func TestRelaisGarde(t *testing.T) {
	_, adresse := demarrer(t, 4)
	for _, reseau := range []string{"udp4", "tcp4"} {
		c, err := net.Dial(reseau, adresse)
		if err != nil {
			t.Fatal(err)
		}
		defer c.Close()
		buf := make([]byte, 1500)
		if _, err := c.Write(demande(t, stun.MethodAllocate, stun.AttrEvenPort).Raw); err != nil {
			t.Fatal(err)
		}
		_ = c.SetReadDeadline(time.Now().Add(300 * time.Millisecond))
		if _, err := c.Read(buf); !isTimeout(err) {
			t.Errorf("%s : message interdit non jeté (%v)", reseau, err)
		}
		if _, err := c.Write(demande(t, stun.MethodAllocate).Raw); err != nil {
			t.Fatal(err)
		}
		_ = c.SetReadDeadline(time.Now().Add(5 * time.Second))
		if _, err := c.Read(buf); err != nil {
			t.Errorf("%s : aucune réponse à une allocation simple : %v", reseau, err)
		}
	}
}

// Liaison de canal hors de la plage relayée : jetée (mémoire du relais), dans la plage : acceptée.
func TestGardeChannelBind(t *testing.T) {
	c := &confTurn{min: 49160, max: 49999}
	pour := func(port int) []byte {
		m := demande(t, stun.MethodChannelBind)
		a := stun.XORMappedAddress{IP: net.ParseIP("203.0.113.9").To4(), Port: port}
		if err := a.AddToAs(m, stun.AttrXORPeerAddress); err != nil {
			t.Fatal(err)
		}
		m.WriteHeader()
		return m.Raw
	}
	if !c.garde(pour(49200)) {
		t.Fatal("liaison dans la plage jetée")
	}
	for _, p := range []int{1, 443, 49159, 50000, 65535} {
		if c.garde(pour(p)) {
			t.Fatalf("liaison vers le port %d acceptée", p)
		}
	}
	// Demande d'allocation avec EVEN-PORT ou RESERVATION-TOKEN : jetée ; sans : passe.
	alloc := func(attrs ...stun.AttrType) bool { return c.garde(demande(t, stun.MethodAllocate, attrs...).Raw) }
	if alloc(stun.AttrEvenPort) || alloc(stun.AttrReservationToken) || !alloc() {
		t.Fatal("EVEN-PORT ou RESERVATION-TOKEN mal filtré")
	}
	// ChannelData et octets quelconques : laissés à la bibliothèque.
	if !c.garde([]byte{0x40, 0x01, 0x00, 0x02, 1, 2}) || !c.garde([]byte{1}) {
		t.Fatal("ChannelData jeté")
	}
}

// fausseEcoute : une erreur d'Accept passagère, puis les connexions données, puis fermée.
type fausseEcoute struct {
	net.Listener
	erreur bool
	conns  chan net.Conn
}

func (f *fausseEcoute) Accept() (net.Conn, error) {
	if !f.erreur {
		f.erreur = true
		return nil, errors.New("too many open files")
	}
	if c, ok := <-f.conns; ok {
		return c, nil
	}
	return nil, net.ErrClosed
}

// Accept reprend après une erreur passagère, s'arrête à la fermeture ; au plus `max` connexions,
// toutes adresses confondues ; une connexion muette est abandonnée et sa place rendue.
func TestEcouteBornee(t *testing.T) {
	f := &fausseEcoute{conns: make(chan net.Conn, 4)}
	e := &ecouteBornee{Listener: f, c: &confTurn{}, max: 2, parIP: 9, inactif: 50 * time.Millisecond, par: map[string]int{}}
	pousser := func() net.Conn {
		a, b := net.Pipe()
		t.Cleanup(func() { a.Close() })
		f.conns <- b
		return a
	}
	pousser()
	pousser()
	c1, err := e.Accept()
	if err != nil {
		t.Fatal("aucune reprise après une erreur d'Accept :", err)
	}
	if _, err := e.Accept(); err != nil {
		t.Fatal(err)
	}
	troisieme := pousser()
	close(f.conns)
	if c, err := e.Accept(); !errors.Is(err, net.ErrClosed) {
		t.Fatalf("au-delà du plafond : %v %v", c, err)
	}
	_ = troisieme.SetReadDeadline(time.Now().Add(time.Second))
	if _, err := troisieme.Read(make([]byte, 1)); err != io.EOF {
		t.Fatal("connexion au-delà du plafond non fermée :", err)
	}
	fini := make(chan error, 1)
	go func() { _, err := c1.Read(make([]byte, 1)); fini <- err }()
	select {
	case err := <-fini:
		if !isTimeout(err) {
			t.Fatal("connexion muette :", err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("connexion muette jamais abandonnée")
	}
	c1.Close()
	if e.total != 1 {
		t.Fatalf("place non rendue : %d", e.total)
	}
}

// Inondation de connexions TCP muettes : au-delà du plafond, refusées ; une fois fermées,
// l'écoute TCP répond de nouveau.
func TestEcouteTCPBornee(t *testing.T) {
	_, adresse := demarrerAvec(t, 4, func(c *confTurn) { c.parIP = 3 }) // TCP : 8 au total, 3 par adresse
	var muettes []net.Conn
	for i := 0; i < 20; i++ {
		c, err := net.Dial("tcp4", adresse)
		if err != nil {
			t.Fatal(err)
		}
		muettes = append(muettes, c)
	}
	time.Sleep(300 * time.Millisecond)
	// Au-delà de 3 pour cette adresse : fermées par le relais.
	fermees := 0
	for _, c := range muettes {
		_ = c.SetReadDeadline(time.Now().Add(200 * time.Millisecond))
		if _, err := c.Read(make([]byte, 1)); err != nil && !isTimeout(err) {
			fermees++
		}
	}
	if fermees < 17 {
		t.Fatalf("connexions muettes refusées : %d, attendu au moins 17", fermees)
	}
	for _, c := range muettes {
		c.Close()
	}
	time.Sleep(200 * time.Millisecond)
	// Un Binding STUN en TCP passe de nouveau.
	c, err := net.Dial("tcp4", adresse)
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	req := stun.MustBuild(stun.TransactionID, stun.BindingRequest)
	if _, err := c.Write(req.Raw); err != nil {
		t.Fatal(err)
	}
	_ = c.SetReadDeadline(time.Now().Add(2 * time.Second))
	buf := make([]byte, 1500)
	n, err := c.Read(buf)
	if err != nil || n < 20 {
		t.Fatalf("pas de réponse STUN en TCP après l'inondation : %v", err)
	}
}

func isTimeout(err error) bool {
	var ne net.Error
	return errors.As(err, &ne) && ne.Timeout()
}

// Le filtre lit des octets venus de n'importe qui : jamais de panique, quel que soit le message.
func FuzzGarde(f *testing.F) {
	c := &confTurn{min: 49160, max: 49999}
	m, _ := stun.Build(stun.TransactionID, stun.BindingRequest)
	f.Add(m.Raw)
	f.Add([]byte{0x40, 0x01, 0x00, 0x02, 1, 2})
	f.Add([]byte{})
	f.Fuzz(func(t *testing.T, b []byte) {
		_ = c.garde(b)
	})
}

// D42-66 : une allocation est fermée par le relais à l'échéance de son identifiant (appel gratuit
// de 2 min), sans attendre sa durée de vie TURN : plus rien ne lui parvient et sa place est
// rendue ; une allocation à l'identifiant plus long continue.
func TestCoupureAEcheance(t *testing.T) {
	_, adresse := demarrer(t, 2)
	nomCourt, mdpCourt := identifiants(secretTest, time.Now().Add(2*time.Second))
	nom, mdp := identifiants(secretTest, time.Now().Add(time.Hour))
	ra, err := client(t, adresse, nomCourt, mdpCourt).Allocate()
	if err != nil {
		t.Fatal("allocation courte :", err)
	}
	defer ra.Close()
	rb, err := client(t, adresse, nom, mdp).Allocate()
	if err != nil {
		t.Fatal("allocation longue :", err)
	}
	defer rb.Close()
	recoit := func(dst, src net.PacketConn, mot string) bool {
		buf := make([]byte, 64)
		for range 5 {
			_, _ = dst.WriteTo([]byte("ouvre"), src.LocalAddr())
			_, _ = src.WriteTo([]byte(mot), dst.LocalAddr())
			_ = dst.SetReadDeadline(time.Now().Add(300 * time.Millisecond))
			for {
				n, _, err := dst.ReadFrom(buf)
				if err != nil {
					break
				}
				if string(buf[:n]) == mot {
					return true
				}
			}
		}
		return false
	}
	if !recoit(ra, rb, "avant") {
		t.Fatal("rien reçu avant l'échéance")
	}
	// Plafond de 2 atteint : une troisième allocation est refusée.
	c3 := client(t, adresse, nom, mdp)
	if r, err := c3.Allocate(); err == nil {
		r.Close()
		t.Fatal("troisième allocation acceptée au-delà du plafond")
	}
	time.Sleep(time.Until(time.Unix(time.Now().Add(2*time.Second).Unix(), 0).Add(1500 * time.Millisecond)))
	if recoit(ra, rb, "apres") {
		t.Fatal("l'allocation échue reçoit encore")
	}
	// Sa place est rendue : une nouvelle allocation passe ; la longue relaie toujours.
	r3, err := client(t, adresse, nom, mdp).Allocate()
	if err != nil {
		t.Fatal("place non rendue après l'échéance :", err)
	}
	defer r3.Close()
	if !recoit(r3, rb, "toujours") {
		t.Fatal("l'allocation longue ne relaie plus")
	}
}

func TestEcheanceNom(t *testing.T) {
	if e, ok := echeanceNom("1700000000:00ff"); !ok || e.Unix() != 1700000000 {
		t.Fatal(e, ok)
	}
	for _, n := range []string{"", "abc", "abc:00", "-5:00", "0:00", "1700000000"} {
		if _, ok := echeanceNom(n); ok {
			t.Fatal(n)
		}
	}
}

// Le dernier quart des places ne va qu'aux adresses qui n'en tiennent aucune : neuf adresses ne ferment pas les appels à tous.
func TestPlaceReservee(t *testing.T) {
	c := confTurn{allocations: 8}
	for _, x := range []struct {
		prises  int64
		siennes int
		ok      bool
	}{{5, 3, true}, {6, 1, false}, {6, 0, true}, {7, 0, true}, {8, 0, false}} {
		if c.placeLibre(x.prises, x.siennes) != x.ok {
			t.Error(x)
		}
	}
}
