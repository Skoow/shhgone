package main

// Gardes du relais TURN autour de la bibliothèque :
//
//   - écoute TCP bornée (ecouteBornee) : pion arrête son écoute à la première erreur d'Accept (EMFILE
//     après une inondation) et n'a ni plafond ni délai d'inactivité. Ici Accept réessaie, connexions
//     plafonnées en tout et par adresse, fermées après 60 s de silence ;
//   - filtre des messages (garde) : ChannelBind hors de la plage relayée jeté (pion en accepte 16 383
//     par allocation, environ 550 octets chacune), EVEN-PORT et RESERVATION-TOKEN aussi (pion ouvre
//     jusqu'à 128 prises avant le contrôle de quota). Le reste passe.

import (
	"encoding/binary"
	"errors"
	"io"
	"net"
	"strings"
	"sync"
	"time"

	"github.com/pion/stun/v3"
)

// garde : vrai si le message (STUN ou ChannelData) peut aller à la bibliothèque.
func (c *confTurn) garde(b []byte) bool {
	if len(b) < 4 || b[0]&0xC0 != 0 || !stun.IsMessage(b) {
		return true // ChannelData, ou ce que la bibliothèque refusera d'elle-même
	}
	var m stun.Message
	m.Raw = append([]byte(nil), b...)
	if err := m.Decode(); err != nil {
		return true
	}
	if m.Type.Class != stun.ClassRequest {
		return true
	}
	switch m.Type.Method {
	case stun.MethodChannelBind:
		var a stun.XORMappedAddress
		if err := a.GetFromAs(&m, stun.AttrXORPeerAddress); err != nil {
			return false
		}
		return a.Port >= c.min && a.Port <= c.max
	case stun.MethodAllocate:
		return !m.Contains(stun.AttrEvenPort) && !m.Contains(stun.AttrReservationToken)
	}
	return true
}

// priseGardee : prise UDP d'écoute ; les messages refusés par garde sont jetés à la lecture.
type priseGardee struct {
	net.PacketConn
	c *confTurn
}

func (p *priseGardee) ReadFrom(b []byte) (int, net.Addr, error) {
	for {
		n, a, err := p.PacketConn.ReadFrom(b)
		if err != nil || p.c.garde(b[:n]) {
			return n, a, err
		}
	}
}

// ecouteBornee : écoute TCP bornée (voir l'en-tête du fichier).
type ecouteBornee struct {
	net.Listener
	c          *confTurn
	max, parIP int
	inactif    time.Duration
	mu         sync.Mutex
	total      int
	par        map[string]int
}

func (e *ecouteBornee) Accept() (net.Conn, error) {
	for {
		cn, err := e.Listener.Accept()
		if err != nil {
			if errors.Is(err, net.ErrClosed) {
				return nil, err
			}
			time.Sleep(20 * time.Millisecond) // EMFILE ou autre erreur passagère : on continue
			continue
		}
		k := origine(cn.RemoteAddr()).String()
		e.mu.Lock()
		if e.total >= e.max || e.par[k] >= e.parIP {
			e.mu.Unlock()
			cn.Close()
			continue
		}
		e.total++
		e.par[k]++
		e.mu.Unlock()
		return &connGardee{Conn: cn, c: e.c, inactif: e.inactif, rendre: func() {
			e.mu.Lock()
			e.total--
			if e.par[k]--; e.par[k] <= 0 {
				delete(e.par, k)
			}
			e.mu.Unlock()
		}}, nil
	}
}

// connGardee : connexion TCP découpée en messages (STUN, ou ChannelData complété à 4 octets,
// RFC 5766 §11.5) ; un message refusé par garde est retiré du flux, une connexion muette
// `inactif` est fermée.
type connGardee struct {
	net.Conn
	c       *confTurn
	inactif time.Duration
	once    sync.Once
	rendre  func()
	reste   []byte
}

func (g *connGardee) Read(p []byte) (int, error) {
	for len(g.reste) == 0 {
		_ = g.Conn.SetReadDeadline(time.Now().Add(g.inactif))
		var tete [4]byte
		if _, err := io.ReadFull(g.Conn, tete[:]); err != nil {
			return 0, err
		}
		l := int(binary.BigEndian.Uint16(tete[2:4]))
		if tete[0]&0xC0 == 0 {
			l += 16 // STUN : 20 octets d'en-tête au total
		} else if l%4 != 0 {
			l += 4 - l%4 // ChannelData sur TCP : complété à 4 octets
		}
		msg := make([]byte, 4+l)
		copy(msg, tete[:])
		if _, err := io.ReadFull(g.Conn, msg[4:]); err != nil {
			return 0, err
		}
		if g.c.garde(msg) {
			g.reste = msg
		}
	}
	n := copy(p, g.reste)
	g.reste = g.reste[n:]
	return n, nil
}

func (g *connGardee) Close() error {
	g.once.Do(g.rendre)
	return g.Conn.Close()
}

// parNom : allocations vivantes par appareil (RFC 5766 §6.2), même depuis plusieurs adresses. La clé
// est l'étiquette du nom : redemander des identifiants ne multiplie pas le quota.
type parNom struct {
	mu sync.Mutex
	n  map[string]int
}

func (p *parNom) nombre(nom string) int {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.n[etiquetteNom(nom)]
}

func (p *parNom) ajouter(nom string, d int) {
	p.mu.Lock()
	defer p.mu.Unlock()
	k := etiquetteNom(nom)
	if p.n[k] += d; p.n[k] <= 0 {
		delete(p.n, k)
	}
}

// etiquetteNom : les 16 premiers chiffres de l'aléa (tirés par le serveur de HMAC(secret, boîte), sans
// que le relais puisse la retrouver). Autre forme : le nom entier.
func etiquetteNom(nom string) string {
	_, a, ok := strings.Cut(nom, ":")
	if !ok || len(a) != 32 {
		return nom
	}
	return a[:16]
}
