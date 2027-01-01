package main

// Relais TURN des appels audio et vidéo de la messagerie (conception des appels,
// docs/conception/specs/2026-11-20-appels-design.md) : dans notre image, lancé par compose.yaml
// à chaque installation, sans rien à installer sur la machine ni chez les utilisateurs.
//
//	shhcheck turn
//
// Réglages (environnement) :
//
//	SHH_TURN_SECRET_FILE  secret partagé avec le serveur Go (32 à 128 caractères imprimables, fichier 0400/0600)
//	SHH_TURN_IP           adresse IPv4 publique de la machine ; vide : celle de la route par défaut
//	SHH_TURN_PORT         port d'écoute UDP et TCP (3478)
//	SHH_TURN_PORTS        plage des ports relayés, UDP (49160-49999)
//	SHH_TURN_ALLOCATIONS  allocations simultanées au plus, pour toute la machine (200)
//	SHH_TURN_PAR_IP       allocations simultanées au plus par adresse d'origine (24)
//	SHH_TURN_PAR_NOM      allocations simultanées au plus par appareil (10) : les 16 premiers
//	                      chiffres de l'aléa sont une étiquette de l'appareil, la même pour tous ses identifiants
//	SHH_TURN_KBPS         débit relayé au plus par allocation, en kbit/s (2500)
//	SHH_TURN_KBPS_TOTAL   débit relayé au plus pour tout le relais, en kbit/s (150000)
//
// Bibliothèque : github.com/pion/turn/v4 (version épinglée par go.mod et go.sum). Identifiants
// temporaires vérifiés par son LongTermTURNRESTAuthHandler : nom « <échéance>:<aléa> », mot de
// passe base64(HMAC-SHA1(secret, nom)), calculés par le serveur Go (internal/api/turn.go).
//
// Échéance (D42-66) : une allocation est fermée à l'échéance de l'identifiant qui l'a créée,
// même si la bibliothèque l'aurait laissée vivre jusqu'à sa durée de vie TURN (10 min,
// renouvelable) : un appel est coupé à 4 h au plus, quoi que fasse l'app.
//
// Ce qu'il ne fait jamais : écrire quoi que ce soit (aucun journal : le journaliseur de la
// bibliothèque est coupé), ni relayer vers autre chose que ses propres allocations. Tous les
// participants d'un appel passent par ce relais (politique « relais seulement » du site) : le
// correspondant d'une allocation est toujours une autre allocation, sur l'adresse du relais et
// dans sa plage. Le relais n'est donc ni un mandataire ouvert vers Internet, ni un rebond vers
// les services de la machine ou un réseau interne.

import (
	"errors"
	"fmt"
	"io"
	"net"
	"net/netip"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/pion/logging"
	"github.com/pion/stun/v3"
	"github.com/pion/turn/v4"
)

const realmTurn = "shhgone"

type confTurn struct {
	secret       string
	ip           netip.Addr
	port         int
	min, max     int
	allocations  int
	parIP        int
	parNom       int
	octetsSecond int
	// total : débit de tout le relais, partagé par les allocations ; nil : sans plafond global.
	total *seau
}

// seau : seau à jetons partagé (octets par seconde).
type seau struct {
	mu           sync.Mutex
	octetsSecond float64
	jetons       float64
	dernier      time.Time
}

// prendre : n octets pris au seau à l'instant t ; faux (rien pris) s'il n'y en a pas assez.
func (s *seau) prendre(n int, t time.Time) bool {
	if s == nil {
		return true
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.dernier.IsZero() {
		s.jetons = min(s.octetsSecond, s.jetons+t.Sub(s.dernier).Seconds()*s.octetsSecond)
	}
	s.dernier = t
	if s.jetons < float64(n) {
		return false
	}
	s.jetons -= float64(n)
	return true
}

// silence : journaliseur de la bibliothèque, coupé (adresses IP et noms ne sortent jamais).
func silence() logging.LoggerFactory {
	f := logging.NewDefaultLoggerFactory()
	f.DefaultLogLevel = logging.LogLevelDisabled
	f.Writer = io.Discard
	return f
}

// lireSecretTurn : même règle que le serveur Go (config.LireSecretTurn).
func lireSecretTurn(chemin string) (string, error) {
	fi, err := os.Lstat(chemin)
	if err != nil {
		return "", fmt.Errorf("SHH_TURN_SECRET_FILE illisible : %s", chemin)
	}
	// Lecture pour le groupe permise (0440, posé par deploy.sh : le relais, compte 65533, le
	// lit par le groupe 65532) ; écriture du groupe et tout droit des autres refusés.
	if !fi.Mode().IsRegular() || fi.Mode().Perm()&0o037 != 0 {
		return "", fmt.Errorf("SHH_TURN_SECRET_FILE doit être un fichier ordinaire en 0400, 0440, 0600 ou 0640 : %s", chemin)
	}
	b, err := os.ReadFile(chemin)
	if err != nil {
		return "", fmt.Errorf("SHH_TURN_SECRET_FILE illisible : %s", chemin)
	}
	s := strings.TrimRight(string(b), "\r\n")
	if len(s) < 32 || len(s) > 128 {
		return "", errors.New("SHH_TURN_SECRET_FILE : secret de 32 à 128 caractères attendu (valeur non affichée)")
	}
	for i := 0; i < len(s); i++ {
		if s[i] < 0x21 || s[i] > 0x7E {
			return "", errors.New("SHH_TURN_SECRET_FILE : caractères imprimables sans espace attendus (valeur non affichée)")
		}
	}
	return s, nil
}

// publique : adresse qu'un participant peut joindre (ni privée, ni locale, ni réservée).
// 192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24 (documentation) sont acceptées pour les tests.
func publique(a netip.Addr) bool {
	a = a.Unmap()
	return a.Is4() && a.IsGlobalUnicast() && !a.IsPrivate() &&
		!netip.MustParsePrefix("100.64.0.0/10").Contains(a) && !netip.MustParsePrefix("198.18.0.0/15").Contains(a)
}

// ipParDefaut : adresse source de la route par défaut (aucun paquet n'est envoyé).
func ipParDefaut() (netip.Addr, error) {
	c, err := net.Dial("udp4", "1.1.1.1:53")
	if err != nil {
		return netip.Addr{}, err
	}
	defer c.Close()
	ap, err := netip.ParseAddrPort(c.LocalAddr().String())
	if err != nil {
		return netip.Addr{}, err
	}
	return ap.Addr(), nil
}

func entierEnv(nom string, defaut, min, max int) (int, error) {
	v := os.Getenv(nom)
	if v == "" {
		return defaut, nil
	}
	n, err := strconv.Atoi(v)
	if err != nil || n < min || n > max {
		return 0, fmt.Errorf("%s invalide (entier de %d à %d) : %q", nom, min, max, v)
	}
	return n, nil
}

func lireConfTurn(defaut func() (netip.Addr, error)) (confTurn, error) {
	var c confTurn
	var err error
	if c.secret, err = lireSecretTurn(os.Getenv("SHH_TURN_SECRET_FILE")); err != nil {
		return c, err
	}
	if v := os.Getenv("SHH_TURN_IP"); v != "" {
		if c.ip, err = netip.ParseAddr(v); err != nil || !c.ip.Is4() {
			return c, fmt.Errorf("SHH_TURN_IP invalide (adresse IPv4) : %q", v)
		}
	} else {
		if c.ip, err = defaut(); err != nil {
			return c, fmt.Errorf("adresse publique introuvable (route par défaut) : poser SHH_TURN_IP : %w", err)
		}
		// Détectée et privée : machine derrière un routeur, les participants ne la joindraient
		// pas. Donnée explicitement (SHH_TURN_IP), elle est prise telle quelle (réseau privé
		// voulu, banc d'essai).
		if !publique(c.ip) {
			return c, fmt.Errorf("adresse %s : pas une adresse publique ; machine derrière un routeur ? poser SHH_TURN_IP (adresse publique) et rediriger les ports", c.ip)
		}
	}
	if c.port, err = entierEnv("SHH_TURN_PORT", 3478, 1, 65535); err != nil {
		return c, err
	}
	plage := os.Getenv("SHH_TURN_PORTS")
	if plage == "" {
		plage = "49160-49999"
	}
	a, b, ok := strings.Cut(plage, "-")
	c.min, _ = strconv.Atoi(a)
	c.max, _ = strconv.Atoi(b)
	if !ok || c.min < 1024 || c.max > 65535 || c.max-c.min < 15 || (c.port >= c.min && c.port <= c.max) {
		return c, fmt.Errorf("SHH_TURN_PORTS invalide (début-fin, au moins 16 ports, au-dessus de 1023, sans le port d'écoute) : %q", plage)
	}
	if c.allocations, err = entierEnv("SHH_TURN_ALLOCATIONS", 200, 2, 2000); err != nil {
		return c, err
	}
	if c.parIP, err = entierEnv("SHH_TURN_PAR_IP", 24, 1, 2000); err != nil {
		return c, err
	}
	// Par siège : 5 correspondants (appel à 6) en UDP et en TCP.
	if c.parNom, err = entierEnv("SHH_TURN_PAR_NOM", 10, 1, 2000); err != nil {
		return c, err
	}
	kbps, err := entierEnv("SHH_TURN_KBPS", 2500, 100, 100000)
	if err != nil {
		return c, err
	}
	c.octetsSecond = kbps * 1000 / 8
	// Débit de tout le relais (audit du 5 décembre) : plus d'allocations qu'avant (200 au lieu de
	// 60 : un seul appel à 6 relayé en prenait jusqu'à 60), mais le même débit total au plus
	// (150 Mbit/s, l'ancien 60 × 2,5 Mbit/s).
	total, err := entierEnv("SHH_TURN_KBPS_TOTAL", 150000, 1000, 10000000)
	if err != nil {
		return c, err
	}
	c.total = &seau{octetsSecond: float64(total) * 1000 / 8, jetons: float64(total) * 1000 / 8}
	return c, nil
}

// --- Relais : connexion bridée et bornée ------------------------------------------------------------

// connBridee : prise relayée d'une allocation. Paquets vers une destination interdite ou au-delà
// du débit : jetés sans bruit (UDP). Débit : seau de jetons en octets, rempli au fil du temps.
type connBridee struct {
	net.PacketConn
	c        *confTurn
	compte   *atomic.Int64
	ferme    sync.Once
	mu       sync.Mutex
	jetons   float64
	dernier  time.Time
	maintien func() time.Time
	// adresse : adresse relayée (clé dans ech) ; fin : minuteur de l'échéance de l'identifiant.
	adresse string
	ech     *echeances
	fin     *time.Timer
	// ecrits : ports (de la plage, sur l'adresse du relais) vers lesquels cette allocation a déjà
	// écrit. Seuls ceux-là peuvent lui écrire (ReadFrom) : la permission TURN ne vaut que par
	// adresse, et toutes les allocations partagent celle du relais (audit du 5 décembre).
	ecrits map[uint16]struct{}
}

// ecritsMax : correspondants retenus par allocation (une paire d'appel en a un ou deux, UDP et
// TCP ; marge pour les reprises ICE). Au-delà, les plus anciens ne sont pas oubliés : les
// nouveaux sont refusés, ce qu'ICE voit comme une paire morte.
const ecritsMax = 16

// echeances : prises relayées vivantes par adresse relayée, pour fermer chacune à l'échéance de
// l'identifiant de son allocation (en mémoire seulement).
type echeances struct {
	mu sync.Mutex
	m  map[string]*connBridee
}

func (e *echeances) noter(b *connBridee) {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.m[b.adresse] = b
}

func (e *echeances) retirer(b *connBridee) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.m[b.adresse] == b {
		delete(e.m, b.adresse)
	}
	if b.fin != nil {
		b.fin.Stop()
	}
}

// echeanceNom : échéance d'un identifiant temporaire « <échéance Unix>:<aléa> » (déjà vérifié
// par le gestionnaire d'authentification) ; faux si illisible.
func echeanceNom(nom string) (time.Time, bool) {
	t, _, ok := strings.Cut(nom, ":")
	if !ok {
		return time.Time{}, false
	}
	n, err := strconv.ParseInt(t, 10, 64)
	if err != nil || n <= 0 {
		return time.Time{}, false
	}
	return time.Unix(n, 0), true
}

// armer : la prise de l'adresse relayée est fermée à exp (aussitôt si exp est passée ; la
// bibliothèque efface alors l'allocation). Identifiant illisible : fermée aussitôt.
func (e *echeances) armer(adresse, nom string, now time.Time) {
	exp, ok := echeanceNom(nom)
	e.mu.Lock()
	b := e.m[adresse]
	if b != nil && ok && exp.After(now) {
		b.fin = time.AfterFunc(exp.Sub(now), func() { _ = b.Close() })
	}
	e.mu.Unlock()
	if b != nil && (!ok || !exp.After(now)) {
		_ = b.Close()
	}
}

// permis : destination joignable par le relais : une autre allocation de ce relais seulement
// (son adresse, un port de sa plage).
func (c *confTurn) permis(a netip.AddrPort) bool {
	return a.Addr().Unmap() == c.ip && int(a.Port()) >= c.min && int(a.Port()) <= c.max
}

// placeLibre : une allocation de plus, prises en tout et siennes pour cette adresse. Le dernier quart ne va qu'à une adresse qui n'en
// tient aucune : quelques adresses ne ferment pas les appels à tous.
func (c *confTurn) placeLibre(prises int64, siennes int) bool {
	total := int64(c.allocations)
	return prises < total-total/4 || prises < total && siennes == 0
}

// parOrigine : allocations vivantes par adresse d'origine (en mémoire seulement, jamais écrites ;
// une entrée disparaît avec sa dernière allocation).
type parOrigine struct {
	mu sync.Mutex
	n  map[netip.Addr]int
}

func origine(a net.Addr) netip.Addr {
	ap, err := netip.ParseAddrPort(a.String())
	if err != nil {
		return netip.Addr{}
	}
	return ap.Addr().Unmap()
}

func (p *parOrigine) nombre(a net.Addr) int {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.n[origine(a)]
}

func (p *parOrigine) ajouter(a net.Addr, d int) {
	p.mu.Lock()
	defer p.mu.Unlock()
	k := origine(a)
	if p.n[k] += d; p.n[k] <= 0 {
		delete(p.n, k)
	}
}

// Close : la prise rendue, l'allocation ne compte plus.
func (b *connBridee) Close() error {
	b.ferme.Do(func() {
		b.compte.Add(-1)
		if b.ech != nil {
			b.ech.retirer(b)
		}
	})
	return b.PacketConn.Close()
}

func (b *connBridee) WriteTo(p []byte, addr net.Addr) (int, error) {
	ap, err := netip.ParseAddrPort(addr.String())
	if err != nil || !b.c.permis(ap) {
		return len(p), nil
	}
	b.mu.Lock()
	t := b.maintien()
	if !b.dernier.IsZero() {
		b.jetons = min(float64(b.c.octetsSecond), b.jetons+t.Sub(b.dernier).Seconds()*float64(b.c.octetsSecond))
	}
	b.dernier = t
	passe := b.jetons >= float64(len(p)) && b.c.total.prendre(len(p), t)
	if passe {
		b.jetons -= float64(len(p))
	}
	if _, vu := b.ecrits[ap.Port()]; passe && !vu {
		if b.ecrits == nil {
			b.ecrits = map[uint16]struct{}{}
		}
		if len(b.ecrits) < ecritsMax {
			b.ecrits[ap.Port()] = struct{}{}
		}
	}
	b.mu.Unlock()
	if !passe {
		return len(p), nil
	}
	return b.PacketConn.WriteTo(p, addr)
}

// ReadFrom : seuls les paquets d'une allocation de ce relais à laquelle celle-ci a déjà écrit
// passent ; les autres sont jetés sans réponse (un tiers ne peut ni inonder une allocation ni
// repérer les appels en cours en balayant la plage). ICE refait ses vérifications : le premier
// paquet d'un correspondant arrivé avant le nôtre est simplement redemandé.
func (b *connBridee) ReadFrom(p []byte) (int, net.Addr, error) {
	for {
		n, addr, err := b.PacketConn.ReadFrom(p)
		if err != nil {
			return n, addr, err
		}
		ap, e := netip.ParseAddrPort(addr.String())
		if e != nil || !b.c.permis(ap) {
			continue
		}
		b.mu.Lock()
		_, ok := b.ecrits[ap.Port()]
		b.mu.Unlock()
		if ok {
			return n, addr, nil
		}
	}
}

// generateur : plage de ports de la bibliothèque, chaque prise enveloppée dans connBridee.
type generateur struct {
	turn.RelayAddressGeneratorPortRange
	c      *confTurn
	compte *atomic.Int64
	ech    *echeances
}

var errPlein = errors.New("relais plein")

// AllocatePacketConn : refus au-delà du plafond de la machine (compté ici, et non par la
// bibliothèque : son AllocationCount n'est pas sûr entre fils d'exécution).
func (g *generateur) AllocatePacketConn(network string, requestedPort int) (net.PacketConn, net.Addr, error) {
	if g.compte.Add(1) > int64(g.c.allocations) {
		g.compte.Add(-1)
		return nil, nil, errPlein
	}
	pc, addr, err := g.RelayAddressGeneratorPortRange.AllocatePacketConn(network, requestedPort)
	if err != nil {
		g.compte.Add(-1)
		return nil, nil, err
	}
	b := &connBridee{PacketConn: pc, c: g.c, compte: g.compte, jetons: float64(g.c.octetsSecond), maintien: time.Now, adresse: addr.String(), ech: g.ech}
	g.ech.noter(b)
	return b, addr, nil
}

// serveurTurn : écoute UDP et TCP sur ip:port ; rend le serveur (à fermer).
func serveurTurn(c confTurn, ecoute string) (*turn.Server, error) {
	udp, err := net.ListenPacket("udp4", net.JoinHostPort(ecoute, strconv.Itoa(c.port)))
	if err != nil {
		return nil, err
	}
	tcp, err := net.Listen("tcp4", net.JoinHostPort(ecoute, strconv.Itoa(c.port)))
	if err != nil {
		udp.Close()
		return nil, err
	}
	compte := &atomic.Int64{}
	ech := &echeances{m: map[string]*connBridee{}}
	gen := func() *generateur {
		return &generateur{c: &c, compte: compte, ech: ech, RelayAddressGeneratorPortRange: turn.RelayAddressGeneratorPortRange{
			RelayAddress: net.IP(c.ip.AsSlice()), Address: ecoute, MinPort: uint16(c.min), MaxPort: uint16(c.max),
		}}
	}
	// La bibliothèque demande aussi l'avis avant chaque permission : même règle que l'envoi.
	permission := func(_ net.Addr, peer net.IP) bool {
		a, ok := netip.AddrFromSlice(peer)
		return ok && a.Unmap() == c.ip
	}
	origines := &parOrigine{n: map[netip.Addr]int{}}
	noms := &parNom{n: map[string]int{}}
	log := silence()
	srv, err := turn.NewServer(turn.ServerConfig{
		Realm:         realmTurn,
		LoggerFactory: log,
		AuthHandler:   turn.LongTermTURNRESTAuthHandler(c.secret, log.NewLogger("turn")),
		// Plafond de toute la machine : au-delà, 486 (quota atteint), l'appel se dégrade.
		QuotaHandler: func(nom, _ string, src net.Addr) bool {
			siennes := origines.nombre(src)
			return c.placeLibre(compte.Load(), siennes) && siennes < c.parIP && noms.nombre(nom) < c.parNom
		},
		EventHandler: turn.EventHandler{
			OnAllocationCreated: func(src, _ net.Addr, _, nom, _ string, relais net.Addr, _ int) {
				origines.ajouter(src, 1)
				noms.ajouter(nom, 1)
				ech.armer(relais.String(), nom, time.Now())
			},
			OnAllocationDeleted: func(src, _ net.Addr, _, nom, _ string) {
				origines.ajouter(src, -1)
				noms.ajouter(nom, -1)
			},
		},
		PacketConnConfigs: []turn.PacketConnConfig{
			{PacketConn: &priseGardee{PacketConn: udp, c: &c}, RelayAddressGenerator: gen(), PermissionHandler: permission},
		},
		ListenerConfigs: []turn.ListenerConfig{
			{
				Listener:              &ecouteBornee{Listener: tcp, c: &c, max: 2 * c.allocations, parIP: c.parIP, inactif: 60 * time.Second, par: map[string]int{}},
				RelayAddressGenerator: gen(), PermissionHandler: permission,
			},
		},
	})
	if err != nil {
		udp.Close()
		tcp.Close()
		return nil, err
	}
	return srv, nil
}

func turnMain() error {
	c, err := lireConfTurn(ipParDefaut)
	if err != nil {
		return err
	}
	// Écoute sur toutes les adresses de la machine (réseau de l'hôte) : une machine louée a
	// parfois son adresse publique sur une interface et une adresse privée sur une autre.
	srv, err := serveurTurn(c, "0.0.0.0")
	if err != nil {
		return err
	}
	fmt.Fprintf(os.Stderr, "relais TURN : %s:%d, ports %d-%d\n", c.ip, c.port, c.min, c.max)
	s := make(chan os.Signal, 1)
	signal.Notify(s, syscall.SIGINT, syscall.SIGTERM)
	<-s
	return srv.Close()
}

// stunMain : contrôle d'exploitation (deploy.sh) : une requête STUN « Binding » en UDP vers
// addr doit recevoir une réponse de succès dans les 3 s. Aucun identifiant, rien d'écrit.
func stunMain(addr string) error {
	c, err := net.Dial("udp4", addr)
	if err != nil {
		return err
	}
	defer c.Close()
	req, err := stun.Build(stun.TransactionID, stun.BindingRequest)
	if err != nil {
		return err
	}
	if _, err := c.Write(req.Raw); err != nil {
		return err
	}
	_ = c.SetReadDeadline(time.Now().Add(3 * time.Second))
	buf := make([]byte, 1500)
	n, err := c.Read(buf)
	if err != nil {
		return fmt.Errorf("aucune réponse STUN de %s : %w", addr, err)
	}
	var rep stun.Message
	rep.Raw = buf[:n]
	if err := rep.Decode(); err != nil || rep.Type != stun.BindingSuccess || rep.TransactionID != req.TransactionID {
		return fmt.Errorf("réponse STUN inattendue de %s", addr)
	}
	return nil
}
