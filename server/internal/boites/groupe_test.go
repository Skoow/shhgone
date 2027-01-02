package boites

import (
	"crypto/rand"
	"encoding/binary"
	"errors"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/store"
)

// groupe : boîte de groupe et les jetons de ses membres (conception
// 2026-12-31-boites-de-groupe-design.md) ; e est connue de tous, retirés compris.
type groupe struct {
	b                     *banc
	e                     [32]byte
	id                    [16]byte
	chef, membre, retiree [32]byte
}

func inscrit(j [32]byte, administre bool) Membre { return Membre{lecteur(j), administre} }

func (g *groupe) au(j [32]byte) Acces { return Acces{g.e, &j} }

func (g *groupe) lister(j [32]byte, epoque uint64, ms ...Membre) error {
	_, err := g.b.s.Lister(g.au(j), epoque, ms, nil)
	return err
}

// nouveauGroupe : un administrateur, un membre, et un troisième retiré à l'époque 2.
func nouveauGroupe(t testing.TB) *groupe {
	t.Helper()
	g := &groupe{b: nouveauBanc(t), e: alea32(), chef: alea32(), membre: alea32(), retiree: alea32()}
	l := []Membre{inscrit(g.chef, true), inscrit(g.membre, false), inscrit(g.retiree, false)}
	id, err := g.b.s.Lister(g.au(g.chef), 1, l, jeton())
	if err != nil {
		t.Fatal(err)
	}
	g.id = id
	if err := g.lister(g.chef, 2, l[:2]...); err != nil {
		t.Fatal(err)
	}
	return g
}

func depot() (d [16]byte) { rand.Read(d[:]); return d }

// etat : tout ce que la base garde de la boîte, pour prouver qu'un refus n'a rien changé.
func (g *groupe) etat(t testing.TB) int {
	t.Helper()
	return g.b.compter(t, `SELECT (SELECT sum(rang*1000000 + epoque*10000 + fermee*1000 + groupe*100) FROM boites) +
		(SELECT count(*)*10 + sum(administre) + sum(curseur)*100000 FROM lecteurs) + (SELECT count(*) FROM trames) + (SELECT count(*) FROM morceaux_point)`)
}

// Un membre retiré garde S_conv, donc l'écriture de la boîte, et son ancien jeton : aucun ne sert
// plus, et rien ne lui dit que la boîte existe.
func TestGroupeRetireNePeutPlusRien(t *testing.T) {
	g := nouveauGroupe(t)
	b := g.b
	if _, err := b.s.deposer(g.au(g.membre), depot(), trames(2), nil); err != nil {
		t.Fatal(err)
	}
	if _, err := b.s.poserPoint(g.au(g.membre), point(3, 1)); err != nil {
		t.Fatal(err)
	}
	avant := g.etat(t)
	for nom, a := range map[string]Acces{"écriture seule": {Ecriture: g.e}, "ancien jeton": g.au(g.retiree), "jeton inventé": g.au(alea32())} {
		j := alea32()
		if a.Membre != nil {
			j = *a.Membre
		}
		refus := map[string]error{}
		_, refus["déposer"] = b.s.deposer(a, depot(), trames(1), nil)
		_, refus["volatile"] = b.s.Verifier(a)
		_, refus["point ancien ou inventé"] = b.s.poserPoint(a, point(9, 9))
		_, _, refus["lire le point"] = b.s.LirePoint(a, 0)
		_, refus["liste"] = b.s.Lister(a, 3, []Membre{inscrit(j, true)}, jeton())
		refus["place"] = b.s.PrendrePlace(a, lecteur(alea32()))
		refus["fermer"] = b.s.Fermer(g.id, j)
		_, refus["acquitter"] = b.s.Acquitter(g.id, j, 2)
		_, _, _, _, refus["lire"] = b.s.abonner(g.id, j)
		for quoi, err := range refus {
			if !errors.Is(err, ErrBoite) {
				t.Errorf("%s, %s : %v", nom, quoi, err)
			}
		}
	}
	// L'ancienne façon de remplacer les lecteurs, avec l'écriture seule.
	if _, err := b.s.Creer(g.e, [][32]byte{g.retiree}, jeton()); !errors.Is(err, ErrBoite) {
		t.Error("lecteurs remplacés :", err)
	}
	if apres := g.etat(t); apres != avant {
		t.Fatal("la boîte a changé :", avant, apres)
	}
}

// Un membre en place, app modifiée : ni liste, ni fermeture, ni ancienne liste rejouée.
func TestGroupeMembreNAdministrePas(t *testing.T) {
	g := nouveauGroupe(t)
	if err := g.lister(g.membre, 3, inscrit(g.membre, true)); !errors.Is(err, ErrBoite) {
		t.Error("liste d'un membre :", err)
	}
	if err := g.b.s.Fermer(g.id, g.membre); !errors.Is(err, ErrBoite) {
		t.Error("fermée par un membre :", err)
	}
	if err := g.lister(g.chef, 1, inscrit(g.chef, true), inscrit(g.retiree, false)); !errors.Is(err, ErrPerime) {
		t.Error("ancienne liste :", err)
	}
	for nom, l := range map[string][]Membre{"vide": {}, "sans administrateur": {inscrit(g.membre, false)}, "trop": slices.Repeat([]Membre{inscrit(g.chef, true)}, MaxLecteurs+1)} {
		if err := g.lister(g.chef, 3, l...); !errors.Is(err, ErrRequete) {
			t.Error(nom, err)
		}
	}
	if err := g.b.s.Fermer(g.id, g.chef); err != nil {
		t.Fatal(err)
	}
	if _, err := g.b.s.deposer(g.au(g.membre), depot(), trames(1), nil); !errors.Is(err, ErrFermee) {
		t.Fatal(err)
	}
}

// Rôle changé : l'ancien administrateur envoie lui-même la liste qui le rétrograde. Une empreinte
// déclarée par un autre membre ne lui retire pas son rôle.
func TestGroupeChangementDAdministrateur(t *testing.T) {
	g := nouveauGroupe(t)
	if err := g.lister(g.chef, 3, inscrit(g.chef, false), inscrit(g.membre, true), inscrit(g.membre, false)); err != nil {
		t.Fatal(err)
	}
	if err := g.lister(g.chef, 4, inscrit(g.chef, true)); !errors.Is(err, ErrBoite) {
		t.Fatal("rétrogradé, il administre encore :", err)
	}
	if err := g.lister(g.membre, 4, inscrit(g.chef, false), inscrit(g.membre, true)); err != nil {
		t.Fatal(err)
	}
}

// Deux retraits en même temps : la liste de la dernière époque gagne, dans les deux ordres, et une
// même liste envoyée deux fois est la même.
func TestGroupeDeuxRetraits(t *testing.T) {
	for _, inverse := range []bool{false, true} {
		g := nouveauGroupe(t)
		autre := alea32()
		chefs := []Membre{inscrit(g.chef, true), inscrit(autre, true)}
		if err := g.lister(g.chef, 3, append(chefs, inscrit(g.membre, false), inscrit(g.retiree, false))...); err != nil {
			t.Fatal(err)
		}
		un := func() error { return g.lister(g.chef, 4, append(chefs, inscrit(g.retiree, false))...) }
		deux := func() error { return g.lister(autre, 5, chefs...) }
		if inverse {
			if err := deux(); err != nil {
				t.Fatal(err)
			}
			if err := un(); !errors.Is(err, ErrPerime) {
				t.Fatal(err)
			}
		} else if err := errors.Join(un(), deux()); err != nil {
			t.Fatal(err)
		}
		if err := deux(); err != nil {
			t.Fatal("liste renvoyée :", err)
		}
		if n := g.b.compter(t, `SELECT count(*) FROM lecteurs`); n != 2 {
			t.Fatal(n, "membres")
		}
	}
}

// Un nouveau membre lit depuis ce que l'administrateur avait lu en envoyant la liste : un changement de clés arrivé
// entre-temps lui dit que le point posé ensuite est déjà dépassé.
func TestGroupeListeDepuisLectureDuChef(t *testing.T) {
	g := nouveauGroupe(t)
	if _, err := g.b.s.deposer(g.au(g.membre), depot(), trames(5), nil); err != nil {
		t.Fatal(err)
	}
	if _, err := g.b.s.Acquitter(g.id, g.chef, 2); err != nil {
		t.Fatal(err)
	}
	for i, attendu := range []uint64{2, 4} {
		acces := alea32()
		if err := g.lister(g.chef, uint64(3+i), inscrit(g.chef, true), inscrit(acces, false)); err != nil {
			t.Fatal(err)
		}
		if c, _, _, _, err := g.b.s.abonner(g.id, acces); err != nil || c != attendu {
			t.Fatal(c, "au lieu de", attendu, err)
		}
		if err := g.b.s.tx(func(tx *store.Tx) error {
			_, err := tx.Exec(`UPDATE boites SET trou=4`)
			return err
		}); err != nil {
			t.Fatal(err)
		}
	}
}

// L'invité échange le jeton d'accès contre le sien ; celui qui l'a invité ne peut plus s'en servir. Il lit tout depuis
// l'invitation : une entrée arrivée avant la sienne lui dit que le point qu'il a lu est dépassé. Ce que l'âge a effacé
// n'est pas un trou pour lui.
func TestGroupePrendreSaPlace(t *testing.T) {
	g := nouveauGroupe(t)
	acces, sien := alea32(), alea32()
	if err := g.lister(g.chef, 3, inscrit(g.chef, true), inscrit(acces, false)); err != nil {
		t.Fatal(err)
	}
	if _, err := g.b.s.deposer(g.au(g.chef), depot(), trames(3), nil); err != nil {
		t.Fatal(err)
	}
	if err := g.b.s.PrendrePlace(g.au(acces), lecteur(sien)); err != nil {
		t.Fatal(err)
	}
	if c, _, _, _, err := g.b.s.abonner(g.id, sien); err != nil || c != 0 {
		t.Fatal("place de l'invitation :", c, err)
	}
	if err := g.b.s.PrendrePlace(g.au(acces), lecteur(alea32())); !errors.Is(err, ErrBoite) {
		t.Fatal("jeton d'accès encore bon :", err)
	}
	if _, err := g.b.s.deposer(g.au(sien), depot(), trames(1), nil); err != nil {
		t.Fatal(err)
	}
	if n := g.b.compter(t, `SELECT sum(administre)*10 + count(*) FROM lecteurs`); n != 12 {
		t.Fatal(n)
	}
	acces, sien = alea32(), alea32()
	if err := g.lister(g.chef, 4, inscrit(g.chef, true), inscrit(acces, false)); err != nil {
		t.Fatal(err)
	}
	if err := g.b.s.tx(func(tx *store.Tx) error {
		_, err := tx.Exec(`UPDATE boites SET rang=9, trou=7`)
		return err
	}); err != nil {
		t.Fatal(err)
	}
	if err := g.b.s.PrendrePlace(g.au(acces), lecteur(sien)); err != nil {
		t.Fatal(err)
	}
	if c, _, _, _, err := g.b.s.abonner(g.id, sien); err != nil || c != 7 {
		t.Fatal("place après l'effacement par l'âge :", c, err)
	}
}

// Une liste partie avant l'entrée d'un invité porte encore son jeton d'accès : il garde sa place, avec le rôle qu'elle
// dit. Une liste sans lui l'écarte, et l'oublie.
func TestGroupePlaceGardee(t *testing.T) {
	g := nouveauGroupe(t)
	acces, sien := alea32(), alea32()
	lister := func(epoque uint64, l ...Membre) {
		t.Helper()
		if err := g.lister(g.chef, epoque, append(l, inscrit(g.chef, true))...); err != nil {
			t.Fatal(err)
		}
	}
	lister(3, inscrit(acces, false))
	if err := g.b.s.PrendrePlace(g.au(acces), lecteur(sien)); err != nil {
		t.Fatal(err)
	}
	lister(4, inscrit(acces, true))
	if _, err := g.b.s.deposer(g.au(sien), depot(), trames(1), nil); err != nil {
		t.Fatal("écarté :", err)
	}
	if n := g.b.compter(t, `SELECT sum(administre)*10 + count(*) FROM lecteurs`); n != 22 {
		t.Fatal(n)
	}
	lister(5)
	lister(6, inscrit(acces, false))
	if _, err := g.b.s.deposer(g.au(sien), depot(), trames(1), nil); !errors.Is(err, ErrBoite) {
		t.Fatal("retiré, encore là :", err)
	}
}

// Une boîte à deux ne devient jamais un groupe, et ne connaît pas les demandes au nom d'un membre.
func TestGroupeEtBoiteADeuxSeparees(t *testing.T) {
	b := nouveauBanc(t)
	l := alea32()
	e, _ := b.boite(t, l, alea32())
	a := Acces{e, &l}
	_, err := b.s.deposer(a, depot(), trames(1), nil)
	_, liste := b.s.Lister(a, 1, []Membre{inscrit(l, true)}, jeton())
	for _, err := range []error{err, liste, b.s.PrendrePlace(a, alea32())} {
		if !errors.Is(err, ErrBoite) {
			t.Error(err)
		}
	}
	b.deposer(t, e, trames(1))
}

// Création : un seul jeton « demande », et jamais sans.
func TestGroupeCreation(t *testing.T) {
	b := nouveauBanc(t)
	chef := alea32()
	a := Acces{alea32(), &chef}
	if _, err := b.s.Lister(a, 0, []Membre{inscrit(chef, true)}, nil); !errors.Is(err, ErrJeton) {
		t.Fatal(err)
	}
	if _, err := b.s.Lister(a, 0, []Membre{inscrit(alea32(), true)}, jeton()); !errors.Is(err, ErrRequete) {
		t.Fatal("groupe que son créateur n'administre pas :", err)
	}
	j := jeton()
	for range 2 { // réponse perdue
		if _, err := b.s.Lister(a, 0, []Membre{inscrit(chef, true)}, j); err != nil {
			t.Fatal(err)
		}
	}
	if len(b.depenses) != 1 {
		t.Fatal(b.depenses)
	}
}

// Par la connexion : un retiré est coupé et refusé ; chaque membre a son seau de dépôts.
func TestGroupeParLaConnexion(t *testing.T) {
	g := nouveauGroupe(t)
	pris := map[[16]byte]int{}
	seau := func(x [16]byte) (func(), bool) { pris[x]++; return func() {}, pris[x] <= 2 }
	c := g.b.ouvrirLim(t, 64, Limites{Demande: sansPlafond, Depot: toujours, Octets: octetsLibres, Message: seau, Point: toujours, Jeton: toujours})
	d := g.b.ouvrir(t, 64, toujours)
	d.envoyer(t, msgAbonner(Abonnement{g.id, g.membre, 0}))
	d.lire(t)
	for i, j := range [][32]byte{g.membre, g.membre, g.membre, g.chef} {
		c.envoyer(t, msgMembre(j, msgDeposer(depot(), g.e, trames(1))))
		attendu := byte(EnrAccuse)
		if i == 2 {
			attendu = EnrRefus
		}
		if r := c.lire(t); r[0] != attendu {
			t.Fatal(i, r[0])
		}
	}
	c.envoyer(t, msgDeposer(depot(), g.e, trames(1)))
	if r := c.lire(t); r[0] != EnrRefus || r[17] != RefusBoite {
		t.Fatal("dépôt avec l'écriture seule :", r)
	}
	c.envoyer(t, msgMembre(g.chef, msgListe(depot(), g.e, 3, []Membre{inscrit(g.chef, true)}, nil)))
	if r := c.lire(t); r[0] != EnrResultat {
		t.Fatal(r[0], r[17])
	}
	select {
	case <-d.ferme:
	case <-time.After(5 * time.Second):
		t.Fatal("retiré encore abonné")
	}
	for nom, m := range map[string][]byte{"au nom d'un membre, deux fois": msgMembre(g.chef, msgMembre(g.chef, msgLirePoint(depot(), g.e))),
		"lu": msgMembre(g.chef, msgLu(g.id, g.chef, 1)), "vide": msgMembre(g.chef, nil), "liste sans membre": msgListe(depot(), g.e, 3, []Membre{inscrit(g.chef, true)}, nil),
		"rôle inconnu": msgMembre(g.chef, func() []byte {
			m := msgListe(depot(), g.e, 3, []Membre{inscrit(g.chef, true)}, nil)
			m[len(m)-3] = 2
			return m
		}())} {
		if _, err := LireDemande(m); !errors.Is(err, ErrProtocole) {
			t.Error(nom, err)
		}
	}
}

// Base du schéma de départ : boîtes à deux et leur point gardés tels quels.
func TestBaseVersion4(t *testing.T) {
	p := filepath.Join(t.TempDir(), "messagerie.db")
	db, err := store.Ouvrir(p, 4, schemaBoites+schemaFichiers+schemaBase)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO boites(boite, v, cree, dernier, rang, trou, epoque) VALUES(zeroblob(16), zeroblob(32), 1, 1, 0, 0, 7);
		INSERT INTO lecteurs(boite, l, curseur) VALUES(zeroblob(16), zeroblob(32), 0);
		INSERT INTO morceaux_point(boite, epoque, i, point) VALUES(zeroblob(16), 7, 0, zeroblob(65536))`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	if db, err = OuvrirBase(p); err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var n int
	if err := db.QueryRow(`SELECT count(*) FROM boites b JOIN lecteurs l USING(boite) JOIN morceaux_point m USING(boite, epoque)
		WHERE groupe=0 AND l.administre=0 AND m.administre=point_administre`).Scan(&n); err != nil || n != 1 {
		t.Fatal(n, err)
	}
}

// Attaque : un membre qui change de jeton pour repartir d'un compteur neuf. Le sien le suit, et rien ne bouge
// si la place est refusée.
func TestGroupeCompteurSuitLaPlace(t *testing.T) {
	g := nouveauGroupe(t)
	var suivis [][2][16]byte
	c := g.b.ouvrirLim(t, 10, Limites{Demande: sansPlafond, Depot: toujours, Octets: octetsLibres, Message: libres, Point: toujours, Jeton: toujours,
		Suivre: func(avant, apres [16]byte) { suivis = append(suivis, [2][16]byte{avant, apres}) }})
	neuf := lecteur(alea32())
	for _, attendu := range []byte{EnrResultat, EnrRefus} {
		c.envoyer(t, msgMembre(g.membre, msgPlace(depot(), g.e, neuf)))
		if r := c.lire(t); r[0] != attendu {
			t.Fatalf("%#x", r[0])
		}
	}
	if len(suivis) != 1 || suivis[0] != [2][16]byte{seauMembre(lecteur(g.membre)), seauMembre(neuf)} {
		t.Fatal(suivis)
	}
}

// Attaque : une trame volatile, comptée dans aucun seau, serait recopiée à 200 connexions. Aucune app n'en
// envoie dans un groupe : refusée, rien n'est remis.
func TestGroupeSansVolatile(t *testing.T) {
	g := nouveauGroupe(t)
	c, d := g.b.ouvrir(t, 64, toujours), g.b.ouvrir(t, 64, toujours)
	d.envoyer(t, msgAbonner(Abonnement{g.id, g.membre, 0}))
	d.lire(t)
	c.envoyer(t, msgMembre(g.chef, msgVolatil(g.e, tramePalier(1, true))))
	if r := c.lire(t); r[0] != EnrRefus || r[17] != RefusTrame {
		t.Fatal(r[0], r[17])
	}
	c.envoyer(t, msgMembre(g.chef, msgDeposer(depot(), g.e, trames(1))))
	if r := d.lire(t); r[0] != EnrTrame || binary.BigEndian.Uint64(r[17:]) != 1 {
		t.Fatal("volatile remise :", r[:25])
	}
}
