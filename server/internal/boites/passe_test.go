package boites

import (
	"bytes"
	"context"
	"crypto/rand"
	"errors"
	"slices"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"
)

func msgPasse(j [taillePasse]byte) []byte { return append([]byte{DemPasse}, j[:]...) }

// passesFaux : un laissez-passer vaut autant de minutes que son premier octet ; 0 : refusé, 255 : panne.
type passesFaux struct{ annonces, verifies atomic.Int64 }

func (p *passesFaux) AnnoncePasses() (AnnoncePasses, error) {
	return AnnoncePasses{Periode: p.annonces.Add(1), Kids: [3][32]byte{{1}, {2}, {3}}}, nil
}

func (p *passesFaux) VerifierPasse(j []byte) (time.Duration, error) {
	p.verifies.Add(1)
	switch j[0] {
	case 0:
		return 0, ErrJeton
	case 255:
		return 0, errors.New("panne")
	}
	return time.Duration(j[0]) * time.Minute, nil
}

func passeDe(minutes byte) []byte {
	var j [taillePasse]byte
	rand.Read(j[1:])
	j[0] = minutes
	return msgPasse(j)
}

func (b *banc) sousPasses(t *testing.T) (*client, *passesFaux) {
	t.Helper()
	p := &passesFaux{}
	return b.ouvrirLim(t, 10, Limites{Demande: sansPlafond, Depot: toujours, Octets: octetsLibres, Message: libres, Point: toujours, Jeton: toujours, Passes: p}), p
}

func (c *client) ouverte(t *testing.T, oui bool) {
	t.Helper()
	synctest.Wait()
	select {
	case <-c.ferme:
		if oui {
			t.Fatal("fermée", c.code)
		}
	default:
		if !oui {
			t.Fatal("encore ouverte")
		}
	}
}

// Rien avant le laissez-passer : tout autre message ferme en 4008 sans être traité, et le silence aussi, en 10 s
// (à une période de veille près).
func TestSansPasse(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t)
		l := alea32()
		e, id := b.boite(t, l)
		for _, m := range [][]byte{msgAbonner(Abonnement{Boite: id, Lecture: l}), msgDeposer([16]byte{1}, e, trames(1)), msgFermer([16]byte{1}, id, l), passeDe(0)} {
			c, _ := b.sousPasses(t)
			c.envoyer(t, m)
			c.fermeture(t, CodePasse)
			c.rien(t, 0)
		}
		if n := b.compter(t, `SELECT count(*) FROM trames`); n != 0 {
			t.Fatal("dépôt sans laissez-passer")
		}
		if n := b.compter(t, `SELECT count(*) FROM boites WHERE fermee=0`); n != 1 {
			t.Fatal("boîte fermée sans laissez-passer")
		}
		c, _ := b.sousPasses(t)
		time.Sleep(delaiPasse - time.Millisecond)
		c.ouverte(t, true)
		time.Sleep(periodeVeille)
		c.ouverte(t, false)
		c.fermeture(t, CodePasse)
	})
}

// Annonce des clés juste après la base, et de nouveau après chaque laissez-passer accepté.
func TestPasseAccepte(t *testing.T) {
	b := nouveauBanc(t)
	l := alea32()
	_, id := b.boite(t, l)
	c, p := b.sousPasses(t)
	attendu := enrPasses(AnnoncePasses{Periode: 1, Kids: [3][32]byte{{1}, {2}, {3}}})
	c.envoyer(t, passeDe(1))
	c.envoyer(t, msgAbonner(Abonnement{Boite: id, Lecture: l}))
	c.recevoirTrames(t, id, 0, true)
	if len(attendu) != 101 || !bytes.Equal(attendu[:5], []byte{EnrPasses, 0, 0, 0, 1}) || c.base == nil || p.annonces.Load() != 2 || c.passes[4] != 2 {
		t.Fatalf("%x %d", attendu, p.annonces.Load())
	}
}

// La connexion se ferme à la fin du dernier laissez-passer présenté ; un nouveau la prolonge, un faux la ferme, une
// panne du serveur aussi, sans la dire faute du laissez-passer.
func TestPasseEchu(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t)
		c, _ := b.sousPasses(t)
		c.envoyer(t, passeDe(30))
		time.Sleep(29 * time.Minute)
		c.ouverte(t, true)
		c.envoyer(t, passeDe(60))
		time.Sleep(59 * time.Minute)
		c.ouverte(t, true)
		time.Sleep(time.Minute + periodeVeille)
		c.fermeture(t, CodePasse)

		for _, x := range []struct {
			m    byte
			code int
		}{{0, CodePasse}, {255, CodeInterne}} {
			c, _ = b.sousPasses(t)
			c.envoyer(t, passeDe(30))
			c.envoyer(t, passeDe(x.m))
			c.fermeture(t, x.code)
		}
	})
}

// Un laissez-passer, une connexion : présenté ailleurs, il ferme la première ; remplacé, il est oublié ; et la fin de
// l'ancienne connexion ne libère pas la place de la nouvelle.
func TestPasseUneConnexion(t *testing.T) {
	b := nouveauBanc(t)
	m := passeDe(60)
	// Une réponse lue : le laissez-passer est pris.
	presenter := func(c *client, m []byte) {
		c.envoyer(t, m)
		c.envoyer(t, msgLirePoint([16]byte{1}, alea32()))
		c.lire(t)
	}
	a, _ := b.sousPasses(t)
	presenter(a, m)
	c, _ := b.sousPasses(t)
	presenter(c, m)
	a.fermeture(t, CodeArret)
	d, _ := b.sousPasses(t)
	presenter(d, m)
	c.fermeture(t, CodeArret)
	presenter(d, passeDe(60))
	f, _ := b.sousPasses(t)
	presenter(f, m)
	d.envoyer(t, msgLirePoint([16]byte{1}, alea32()))
	d.lire(t)
	d.Fermer(CodeFin, "")
	f.Fermer(CodeFin, "")
	<-d.fini
	<-f.fini
	if len(b.s.passes) != 0 {
		t.Fatal(len(b.s.passes), "empreintes gardées")
	}
}

// Cinquante connexions présentent le même laissez-passer à la fois : une seule reste, et elle sert.
func TestPasseEnParallele(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t)
		m := passeDe(60)
		var l []*client
		for range 50 {
			c, _ := b.sousPasses(t)
			l = append(l, c)
		}
		for _, c := range l {
			go func() { c.entree <- m }()
		}
		synctest.Wait()
		var reste []*client
		for _, c := range l {
			select {
			case <-c.ferme:
			default:
				reste = append(reste, c)
			}
		}
		if len(reste) != 1 || len(b.s.passes) != 1 {
			t.Fatal(len(reste), "connexions,", len(b.s.passes), "empreintes")
		}
		reste[0].envoyer(t, msgLirePoint([16]byte{1}, alea32()))
		reste[0].lire(t)
	})
}

// Demandes de l'adresse épuisées : le laissez-passer n'est pas vérifié. Sans Limites.Passes : jamais ouverte.
func TestPasseLimites(t *testing.T) {
	b := nouveauBanc(t)
	p := &passesFaux{}
	lim := Limites{Demande: func(int) bool { return false }, Depot: toujours, Octets: octetsLibres, Message: libres, Point: toujours, Jeton: toujours, Passes: p}
	c := b.ouvrirLim(t, 1, lim)
	c.envoyer(t, passeDe(60))
	c.fermeture(t, CodeTropLent)
	if p.verifies.Load() != 0 {
		t.Fatal("vérifié")
	}
	f := &faux{entree: make(chan []byte), sortie: make(chan []byte), ferme: make(chan struct{})}
	if err := b.s.Servir(context.Background(), f, Limites{Demande: sansPlafond}); err == nil || f.code != CodeInterne {
		t.Fatal(err, f.code)
	}
}

func TestLirePasse(t *testing.T) {
	m := passeDe(3)
	d, err := LireDemande(m)
	if err != nil || d.Type != DemPasse || !bytes.Equal(d.Jeton, m[1:]) {
		t.Fatal(d, err)
	}
	for _, x := range [][]byte{m[:len(m)-1], append(slices.Clone(m), 0), m[:1]} {
		if _, err := LireDemande(x); !errors.Is(err, ErrProtocole) {
			t.Fatal(len(x), err)
		}
	}
}
