package boites

import (
	"bytes"
	"testing"
	"time"
)

// Une connexion qui ne lit plus ne prend qu'une petite part de la mémoire commune : les autres
// lisent toujours leur point de reprise.
func TestUneConnexionLenteNeBloquePasLesAutres(t *testing.T) {
	b := nouveauBanc(t)
	b.s.memoireMax = 10 * (TaillePoint + 200)
	l := alea32()
	e, _ := b.boite(t, l)
	e2, _ := b.boite(t, l)
	for _, x := range [][32]byte{e, e2} {
		if err := b.s.PoserPoint(x, point(1, 1)); err != nil {
			t.Fatal(err)
		}
	}
	lente := b.ouvrir(t, 0, toujours)
	for range 12 {
		lente.envoyer(t, msgLirePoint([16]byte{1}, e))
	}
	autre := b.ouvrir(t, 1, toujours)
	autre.envoyer(t, msgLirePoint([16]byte{2}, e2))
	if m := autre.lire(t); m[0] != EnrResultat {
		t.Fatalf("point refusé : %x ; mémoire tenue %d sur %d", m, b.s.memoire.Load(), b.s.memoireMax)
	}
}

// Lecteur retiré de la boîte : sa connexion ouverte est fermée, il ne reçoit plus rien ; un
// lecteur gardé continue.
func TestLecteurRetireDeconnecte(t *testing.T) {
	b := nouveauBanc(t)
	garde, retire := alea32(), alea32()
	e, id := b.boite(t, garde, retire)
	ouvrir := func(l [32]byte) *client {
		c := b.ouvrir(t, 10, toujours)
		c.envoyer(t, msgAbonner(Abonnement{Boite: id, Lecture: l}))
		c.lire(t) // 0x85
		return c
	}
	g, r := ouvrir(garde), ouvrir(retire)
	g.envoyer(t, msgCreer([16]byte{1}, e, [][32]byte{garde}, nil))
	if m := g.lire(t); !bytes.Equal(m, EnrResultatDe([16]byte{1}, id[:])) {
		t.Fatalf("remplacement : %x", m)
	}
	r.fermeture(t, CodeTropLent)
	if _, err := b.s.deposerRelayer(Acces{Ecriture: e}, id16(), trames(1), nil, libres); err != nil {
		t.Fatal(err)
	}
	if m := g.lire(t); m[0] != EnrTrame {
		t.Fatalf("lecteur gardé : %x", m[0])
	}
}

// Remplacer les lecteurs réécrit jusqu'à 200 lignes : compté comme un point.
func TestRemplacementCompte(t *testing.T) {
	b := nouveauBanc(t)
	l := alea32()
	e, _ := b.boite(t, l)
	lim := Limites{Demande: sansPlafond, Depot: toujours, Octets: octetsLibres, Message: libres, Point: func() bool { return false }, Jeton: toujours}
	c := b.ouvrirLim(t, 1, lim)
	c.envoyer(t, msgCreer([16]byte{1}, e, [][32]byte{l}, nil))
	if m := c.lire(t); !bytes.Equal(m, EnrRefusDe([16]byte{1}, RefusLimite)) {
		t.Fatalf("remplacement au-delà de la limite : %x", m)
	}
}

// Rouvrir un envoi ne le prolonge pas : seul un segment reçu garde sa place.
func TestEnvoiVideNonProlonge(t *testing.T) {
	f := bancFichiers(t)
	id := id16()
	if _, err := f.s.CreerFichier(f.e, f.a, id, 1, 1); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		f.clk.Add(FichierSansSegment / 2)
		_, _ = f.s.OuvrirFichier(f.boite, f.a, id)
		_, _ = f.s.CreerFichier(f.e, f.a, id, 1, 1)
	}
	f.clk.Add(time.Second)
	if err := f.s.PurgerFichiers(); err != nil {
		t.Fatal(err)
	}
	f.absent(t, id)
}
