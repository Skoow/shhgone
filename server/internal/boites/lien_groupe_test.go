package boites

import (
	"bytes"
	"encoding/binary"
	"errors"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/store"
)

func corpsLien(lien [32]byte, fin int64) []byte {
	h := empreinteLien(lien)
	return append(binary.BigEndian.AppendUint32(h[:], uint32(fin)), bloc(tailleBlocCanal)...)
}

func (g *groupe) poserLien(j, lien [32]byte, fin int64) error {
	return g.b.s.poserLienGroupe(g.au(j), corpsLien(lien, fin))
}

func (g *groupe) demander(lien, j [32]byte) error {
	l := lecteur(j)
	return g.b.s.demanderGroupe(append(append(append(lien[:len(lien):len(lien)], l[:]...), bloc(tailleDemandeCanal)...), jeton()...))
}

func (g *groupe) demandes(j [32]byte, apres uint64) ([]byte, error) {
	return g.b.s.lireDemandesGroupe(g.au(j), binary.BigEndian.AppendUint64([]byte{LireDemandes}, apres))
}

func (g *groupe) accueil(lien [32]byte) error {
	_, _, err := g.b.s.groupeParLien(g.b.s.lecture, lien)
	return err
}

func attendre(t testing.TB, quoi string, err, voulu error) {
	t.Helper()
	if !errors.Is(err, voulu) {
		t.Errorf("%s : %v, attendu %v", quoi, err, voulu)
	}
}

// Seuls les administrateurs posent le lien, lisent et refusent ; le lien ne donne aucun droit sur la boîte.
func TestLienGroupe(t *testing.T) {
	g := nouveauGroupe(t)
	lien, a := alea32(), alea32()
	for nom, j := range map[string][32]byte{"membre": g.membre, "retiré": g.retiree, "inconnu": alea32()} {
		attendre(t, nom+" pose", g.poserLien(j, lien, 0), ErrBoite)
	}
	attendre(t, "lien absent", g.demander(lien, a), ErrBoite)
	attendre(t, "pose", g.poserLien(g.chef, lien, 0), nil)
	attendre(t, "accueil", g.accueil(lien), nil)
	attendre(t, "déjà membre", g.demander(lien, g.membre), ErrRequete)
	for range 2 { // refaite : la même, avec une marque plus grande
		attendre(t, "demande", g.demander(lien, a), nil)
	}
	la := lecteur(a)
	for nom, j := range map[string][32]byte{"membre": g.membre, "demandeur": a} {
		_, err := g.demandes(j, 0)
		attendre(t, nom+" lit", err, ErrBoite)
		attendre(t, nom+" refuse", g.b.s.repondreDemande(g.au(j), la[:]), ErrBoite)
	}
	_, err := g.b.s.deposer(g.au(a), depot(), trames(1), nil)
	attendre(t, "demandeur dépose", err, ErrBoite)
	o, err := g.demandes(g.chef, 1)
	if err != nil || len(o) != 40+tailleDemandeCanal || o[7] != 2 || !bytes.Equal(o[8:40], la[:]) {
		t.Fatal(len(o), err)
	}
	lire := func(j [32]byte, taille int, voulu error) {
		t.Helper()
		o, err := g.b.s.reponseGroupe(j)
		attendre(t, "réponse", err, voulu)
		if len(o) != taille {
			t.Error("réponse de", len(o), "octets, attendu", taille)
		}
	}
	lire(a, 0, nil)
	// Acceptée : réponse gardée une fois dans la liste, jusqu'à ce que la personne prenne sa place.
	reponse := append(la[:len(la):len(la)], bloc(tailleReponseGroupe)...)
	attendre(t, "réponse avant la liste", g.b.s.repondreDemande(g.au(g.chef), reponse), ErrRequete)
	attendre(t, "liste", g.lister(g.chef, 3, inscrit(g.chef, true), inscrit(g.membre, false), inscrit(a, false)), nil)
	attendre(t, "réponse d'un membre", g.b.s.repondreDemande(g.au(g.membre), reponse), ErrBoite)
	lire(a, 0, nil)
	attendre(t, "réponse", g.b.s.repondreDemande(g.au(g.chef), reponse), nil)
	lire(a, tailleReponseGroupe, nil)
	if o, err = g.demandes(g.chef, 0); err != nil || len(o) != 0 {
		t.Fatal(len(o), err)
	}
	attendre(t, "place", g.b.s.PrendrePlace(g.au(a), lecteur(alea32())), nil)
	lire(a, 0, ErrBoite)
	if o := g.b.s.octets.Load(); o != poidsLien {
		t.Error("octets après l'entrée", o)
	}
	b := alea32()
	lb := lecteur(b)
	attendre(t, "demande", g.demander(lien, b), nil)
	attendre(t, "refus", g.b.s.repondreDemande(g.au(g.chef), lb[:]), nil)
	lire(b, 0, ErrBoite)
	// Remplacer coupe l'ancien ; retirer, le nouveau.
	autre := alea32()
	attendre(t, "remplace", g.poserLien(g.chef, autre, 0), nil)
	attendre(t, "ancien", g.demander(lien, b), ErrBoite)
	attendre(t, "nouveau", g.accueil(autre), nil)
	attendre(t, "retire", g.b.s.poserLienGroupe(g.au(g.chef), nil), nil)
	attendre(t, "retiré", g.accueil(autre), ErrBoite)
}

func TestLienGroupeDuree(t *testing.T) {
	g := nouveauGroupe(t)
	lien, h := alea32(), g.b.s.heure()
	for _, fin := range []int64{h, h + JoursLien*24 + 2} {
		attendre(t, "fin refusée", g.poserLien(g.chef, lien, fin), ErrRequete)
	}
	attendre(t, "30 jours", g.poserLien(g.chef, lien, h+JoursLien*24+1), nil)
	attendre(t, "1 jour", g.poserLien(g.chef, lien, h+24), nil)
	attendre(t, "demande", g.demander(lien, alea32()), nil)
	g.b.clk.Add(25 * time.Hour)
	attendre(t, "fini", g.demander(lien, alea32()), ErrBoite)
	if err := g.b.s.Purger(g.b.clk.Now()); err != nil {
		t.Fatal(err)
	}
	if n := g.b.compter(t, `SELECT count(*) FROM liens_groupe WHERE lien IS NOT NULL`); n != 0 {
		t.Error("lien fini gardé")
	}
	if n := g.b.compter(t, `SELECT count(*) FROM demandes_groupe`); n != 1 {
		t.Error("demande perdue avec le lien")
	}
	g.b.clk.Add(JoursDemande * 24 * time.Hour)
	if err := g.b.s.Purger(g.b.clk.Now()); err != nil {
		t.Fatal(err)
	}
	if n := g.b.compter(t, `SELECT count(*) FROM demandes_groupe`); n != 0 {
		t.Error("demande ancienne gardée")
	}
}

// 50 demandes ; la suivante est refusée avant de prendre son jeton ; la fermeture rend tous les octets.
func TestLienGroupePlein(t *testing.T) {
	g := nouveauGroupe(t)
	lien, premier := alea32(), alea32()
	attendre(t, "pose", g.poserLien(g.chef, lien, 0), nil)
	attendre(t, "première", g.demander(lien, premier), nil)
	for range DemandesGroupe - 1 {
		attendre(t, "demande", g.demander(lien, alea32()), nil)
	}
	avant := len(g.b.depenses)
	attendre(t, "51e", g.demander(lien, alea32()), ErrPleine)
	if len(g.b.depenses) != avant {
		t.Error("jeton pris")
	}
	attendre(t, "refaite", g.demander(lien, premier), nil)
	if o := g.b.s.octets.Load(); o != poidsLien+DemandesGroupe*tailleDemandeCanal {
		t.Error("octets", o)
	}
	attendre(t, "liste", g.lister(g.chef, 3, inscrit(g.chef, true), inscrit(premier, false)), nil)
	lp := lecteur(premier)
	attendre(t, "acceptée", g.b.s.repondreDemande(g.au(g.chef), append(lp[:], bloc(tailleReponseGroupe)...)), nil)
	attendre(t, "place libérée", g.demander(lien, alea32()), nil)
	attendre(t, "fermeture", g.b.s.Fermer(g.id, g.chef), nil)
	if o := g.b.s.octets.Load(); o != 0 || g.accueil(lien) == nil {
		t.Error("octets après la fermeture", o)
	}
}

// Un jeton de lien ne mène qu'à un groupe ou à un canal.
func TestLienGroupeUnique(t *testing.T) {
	g := nouveauGroupe(t)
	c := nouveauCanalSur(t, g.b)
	attendre(t, "lien d'un canal", g.poserLien(g.chef, c.lien, 0), ErrRequete)
	lien, chef := alea32(), alea32()
	attendre(t, "pose", g.poserLien(g.chef, lien, 0), nil)
	h := &groupe{b: g.b, e: alea32()}
	if _, err := h.b.s.Lister(h.au(chef), 1, []Membre{inscrit(chef, true)}, jeton()); err != nil {
		t.Fatal(err)
	}
	attendre(t, "lien d'un autre groupe", h.poserLien(chef, lien, 0), ErrRequete)
	autre, a := alea32(), alea32()
	attendre(t, "pose", h.poserLien(chef, autre, 0), nil)
	attendre(t, "demande", g.demander(lien, a), nil)
	attendre(t, "même jeton, autre groupe", h.demander(autre, a), ErrRequete)
}

// Par la connexion, canaux fermés.
func TestLienGroupeParLaConnexion(t *testing.T) {
	g := nouveauGroupe(t)
	c := g.b.ouvrirLim(t, 10, Limites{Demande: sansPlafond, Depot: toujours, Octets: octetsLibres, Message: libres, Point: toujours, Jeton: toujours})
	lien, a := alea32(), alea32()
	l := lecteur(a)
	for i, m := range [][]byte{
		msgCanal(DemPoserLien, g.e, g.chef, corpsLien(lien, 0)),
		msgSansMembre(DemOuvrirLien, lien[:]),
		msgSansMembre(DemDemanderEntree, append(append(append(lien[:len(lien):len(lien)], l[:]...), bloc(tailleDemandeCanal)...), jeton()...)),
		msgCanal(DemLireCanal, g.e, g.chef, binary.BigEndian.AppendUint64([]byte{LireDemandes}, 0)),
		msgSansMembre(DemOuvrirLien, append([]byte{1}, a[:]...)),
		msgCanal(DemRefuserDemande, g.e, g.chef, l[:]),
	} {
		c.envoyer(t, m)
		if r := c.lire(t); r[0] != EnrResultat {
			t.Errorf("%d : %x", i, r)
		}
	}
	for i, m := range [][]byte{
		msgCanal(DemPoserLien, g.e, g.membre, corpsLien(lien, 0)),
		msgCanal(DemPoserLien, g.e, g.chef, []byte{1}),
		msgCanal(DemLireCanal, g.e, g.chef, []byte{LireDemandes}),
		msgCanal(DemRefuserDemande, g.e, g.chef, []byte{1}),
		msgCanal(DemQuitterCanal, g.e, g.chef, nil),
	} {
		c.envoyer(t, m)
		if r := c.lire(t); !bytes.Equal(r, EnrRefusDe([16]byte{}, RefusRequete)) {
			t.Errorf("refus %d : %x", i, r)
		}
	}
}

func BenchmarkLienGroupe(bm *testing.B) {
	g := nouveauGroupe(bm)
	lien := alea32()
	bm.Run("poser", func(bm *testing.B) {
		for range bm.N {
			if err := g.poserLien(g.chef, lien, 0); err != nil {
				bm.Fatal(err)
			}
		}
	})
	if err := g.b.s.tx(func(tx *store.Tx) error {
		for i := range DemandesGroupe - 1 {
			if _, err := tx.Exec(`INSERT INTO demandes_groupe(boite, l, marque, jour, demande) VALUES(?,?,?,?,?)`, g.id[:], bloc(32), i+1, g.b.s.jour(), bloc(tailleDemandeCanal)); err != nil {
				return err
			}
		}
		_, err := tx.Exec(`UPDATE liens_groupe SET marque=?`, DemandesGroupe)
		return err
	}); err != nil {
		bm.Fatal(err)
	}
	j := alea32()
	attendre(bm, "demande", g.demander(lien, j), nil)
	for nom, f := range map[string]func() error{
		"ouvrir":   func() error { return g.accueil(lien) },
		"demander": func() error { return g.demander(lien, j) },
		"reponse":  func() error { _, err := g.b.s.reponseGroupe(j); return err },
		"lire":     func() error { _, err := g.demandes(g.chef, 0); return err },
	} {
		bm.Run(nom, func(bm *testing.B) {
			for range bm.N {
				if err := f(); err != nil {
					bm.Fatal(err)
				}
			}
		})
	}
}
