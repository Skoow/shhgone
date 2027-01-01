package boites

import (
	"bytes"
	"encoding/binary"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/store"
)

func corpsLien(lien [32]byte, fin int64, seul byte) []byte {
	h := empreinteLien(lien)
	return append(append(binary.BigEndian.AppendUint32(append([]byte{1}, h[:]...), uint32(fin)), seul), bloc(tailleBlocCanal)...)
}

// garder : les seuls liens qui restent.
func (g *groupe) garder(j [32]byte, liens ...[32]byte) error {
	corps := []byte{0}
	for _, l := range liens {
		h := empreinteLien(l)
		corps = append(corps, h[:]...)
	}
	return g.b.s.poserLienGroupe(g.au(j), corps)
}

// poserLien : pour plusieurs, 7 jours.
func (g *groupe) poserLien(j, lien [32]byte) error { return g.poserFin(j, lien, g.b.s.heure()+7*24, 0) }

func (g *groupe) poserFin(j, lien [32]byte, fin int64, seul byte) error {
	return g.b.s.poserLienGroupe(g.au(j), corpsLien(lien, fin, seul))
}

var preuve = []byte("preuve")

func humain(p []byte) bool { return bytes.Equal(p, preuve) }

func corpsDemande(lien, j [32]byte, preuve []byte) []byte {
	l := lecteur(j)
	o := append(append(append([]byte{}, lien[:]...), l[:]...), bloc(tailleDemandeCanal)...)
	return append(append(binary.BigEndian.AppendUint16(o, uint16(len(preuve))), preuve...), jeton()...)
}

func (g *groupe) demander(lien, j [32]byte) error {
	return g.b.s.demanderGroupe(corpsDemande(lien, j, preuve), humain)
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
		attendre(t, nom+" pose", g.poserLien(j, lien), ErrBoite)
		attendre(t, nom+" supprime", g.garder(j), ErrBoite)
	}
	attendre(t, "lien absent", g.demander(lien, a), ErrBoite)
	attendre(t, "pose", g.poserLien(g.chef, lien), nil)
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
}

// Plusieurs liens à la fois, chacun supprimé seul ; 20 au plus ; 100 demandes en tout, par n'importe lequel.
func TestLiensGroupe(t *testing.T) {
	g := nouveauGroupe(t)
	l := make([][32]byte, LiensGroupe)
	for i := range l {
		l[i] = alea32()
		attendre(t, "pose", g.poserFin(g.chef, l[i], g.b.s.heure()+24*int64(1+i%2), byte(i%2)), nil)
	}
	attendre(t, "21e", g.poserLien(g.chef, alea32()), ErrRequete)
	attendre(t, "accueil refait", g.poserLien(g.chef, l[0]), nil)
	if o := g.b.s.octets.Load(); o != LiensGroupe*poidsLien {
		t.Error("octets", o)
	}
	attendre(t, "demande", g.demander(l[1], alea32()), nil)
	attendre(t, "place d'un lien servi", g.poserLien(g.chef, alea32()), nil)
	attendre(t, "liste de travers", g.b.s.poserLienGroupe(g.au(g.chef), make([]byte, 32)), ErrRequete)
	attendre(t, "trop longue", g.garder(g.chef, append(l, alea32())...), ErrRequete)
	attendre(t, "vide", g.b.s.poserLienGroupe(g.au(g.chef), nil), ErrRequete)
	for range 2 {
		attendre(t, "garde deux", g.garder(g.chef, l[0], l[2], alea32()), nil)
	}
	for i, j := range l {
		voulu := ErrBoite
		if i == 0 || i == 2 {
			voulu = nil
		}
		attendre(t, "accueil", g.accueil(j), voulu)
	}
	attendre(t, "servi, hors de la liste, reposé", g.poserLien(g.chef, l[1]), nil)
	attendre(t, "toujours mort", g.accueil(l[1]), ErrBoite)
	for i := range DemandesGroupe - 1 {
		attendre(t, "demande", g.demander(l[i%2*2], alea32()), nil)
	}
	attendre(t, "101e", g.demander(l[2], alea32()), ErrDemandes)
	attendre(t, "aucun", g.garder(g.chef), nil)
	attendre(t, "supprimé", g.accueil(l[0]), ErrBoite)
	if n := g.b.compter(t, `SELECT count(*) FROM demandes_groupe`); n != DemandesGroupe {
		t.Error("demandes perdues avec les liens", n)
	}
}

// Une base au schéma 11 garde son lien et la marque des demandes.
func TestLiensPosesRepris(t *testing.T) {
	g := nouveauGroupe(t)
	lien, a := alea32(), alea32()
	attendre(t, "pose", g.poserLien(g.chef, lien), nil)
	attendre(t, "demande", g.demander(lien, a), nil)
	if _, err := g.b.db.Exec(`UPDATE liens_groupe SET (lien, fin, seul, accueil)=(SELECT lien, fin, seul, accueil FROM liens_poses); DROP TABLE liens_poses;` + schemaLiensPoses); err != nil {
		t.Fatal(err)
	}
	attendre(t, "accueil", g.accueil(lien), nil)
	attendre(t, "refaite", g.demander(lien, a), nil)
	if o, err := g.demandes(g.chef, 1); err != nil || len(o) != 40+tailleDemandeCanal {
		t.Error(len(o), err)
	}
}

func TestLienGroupeDuree(t *testing.T) {
	g := nouveauGroupe(t)
	lien, h := alea32(), g.b.s.heure()
	for _, x := range []struct {
		fin  int64
		seul byte
	}{{0, 0}, {0, 1}, {h, 0}, {h + JoursLien*24 + 2, 0}, {h + JoursLienUnique*24 + 2, 1}, {h + 24, 2}} {
		attendre(t, "fin refusée", g.poserFin(g.chef, lien, x.fin, x.seul), ErrRequete)
	}
	attendre(t, "pour une personne, 7 jours", g.poserFin(g.chef, lien, h+JoursLienUnique*24+1, 1), nil)
	attendre(t, "30 jours", g.poserFin(g.chef, lien, h+JoursLien*24+1, 0), nil)
	attendre(t, "1 jour", g.poserFin(g.chef, lien, h+24, 0), nil)
	attendre(t, "demande", g.demander(lien, alea32()), nil)
	g.b.clk.Add(25 * time.Hour)
	avant := g.b.s.octets.Load()
	attendre(t, "fini", g.demander(lien, alea32()), ErrBoite)
	if err := g.b.s.Purger(g.b.clk.Now()); err != nil {
		t.Fatal(err)
	}
	if n := g.b.compter(t, `SELECT count(*) FROM liens_poses`); n != 0 || g.b.s.octets.Load() != avant-poidsLien {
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

// 100 demandes ; la suivante est refusée avant de prendre son jeton ; la fermeture rend tous les octets.
func TestLienGroupePlein(t *testing.T) {
	g := nouveauGroupe(t)
	lien, premier := alea32(), alea32()
	attendre(t, "pose", g.poserLien(g.chef, lien), nil)
	attendre(t, "première", g.demander(lien, premier), nil)
	for range DemandesGroupe - 1 {
		attendre(t, "demande", g.demander(lien, alea32()), nil)
	}
	avant := len(g.b.depenses)
	attendre(t, "101e", g.demander(lien, alea32()), ErrDemandes)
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

// Lien pour une personne : la première demande le consomme, refusée ou non ; le reposer ne le ranime pas.
func TestLienGroupePourUnePersonne(t *testing.T) {
	g := nouveauGroupe(t)
	lien, a, fin := alea32(), alea32(), g.b.s.heure()+24
	poser := func(l [32]byte, seul byte) error { return g.poserFin(g.chef, l, fin, seul) }
	attendre(t, "pose", poser(lien, 1), nil)
	attendre(t, "regardé", g.accueil(lien), nil)
	attendre(t, "déjà membre", g.demander(lien, g.membre), ErrRequete)
	attendre(t, "sans preuve", g.b.s.demanderGroupe(corpsDemande(lien, a, nil), humain), ErrReessayer)
	attendre(t, "demande", g.demander(lien, a), nil)
	fini := func(quoi string) {
		t.Helper()
		attendre(t, quoi+" : accueil", g.accueil(lien), ErrBoite)
		attendre(t, quoi+" : demande", g.demander(lien, alea32()), ErrBoite)
	}
	fini("servi")
	la := lecteur(a)
	attendre(t, "refus", g.b.s.repondreDemande(g.au(g.chef), la[:]), nil)
	fini("refusée")
	for seul := range byte(2) {
		attendre(t, "reposé", poser(lien, seul), nil)
		fini("reposé")
	}
	neuf := alea32()
	attendre(t, "neuf", poser(neuf, 1), nil)
	attendre(t, "par le neuf", g.demander(neuf, a), nil)
}

// Deux demandes ensemble sur un lien pour une personne : une seule passe.
func TestLienGroupeCourse(t *testing.T) {
	g := nouveauGroupe(t)
	for range 20 {
		lien := alea32()
		attendre(t, "pose", g.poserFin(g.chef, lien, g.b.s.heure()+24, 1), nil)
		const n = 8
		r, debut := make(chan error, n), make(chan struct{})
		// Toutes ont vu le lien vivant avant que la première écrive.
		var vues sync.WaitGroup
		vues.Add(n)
		attend := func([]byte) bool { vues.Done(); vues.Wait(); return true }
		for range n {
			go func() {
				<-debut
				r <- g.b.s.demanderGroupe(corpsDemande(lien, alea32(), preuve), attend)
			}()
		}
		close(debut)
		passees := 0
		for range n {
			switch err := <-r; {
			case err == nil:
				passees++
			case !errors.Is(err, ErrBoite):
				t.Fatal(err)
			}
		}
		if passees != 1 {
			t.Fatal(passees, "demandes sur un lien pour une personne")
		}
	}
}

// Preuve anti-robot : vérifiée avant le jeton, jamais pour un lien mort.
func TestLienGroupeAntiRobot(t *testing.T) {
	g := nouveauGroupe(t)
	lien, a, avant := alea32(), alea32(), len(g.b.depenses)
	vue := func([]byte) bool { t.Error("preuve prise pour un lien mort"); return true }
	attendre(t, "lien mort", g.b.s.demanderGroupe(corpsDemande(lien, a, preuve), vue), ErrBoite)
	attendre(t, "pose", g.poserLien(g.chef, lien), nil)
	attendre(t, "fausse", g.b.s.demanderGroupe(corpsDemande(lien, a, []byte("faux")), humain), ErrReessayer)
	attendre(t, "sans contrôle", g.b.s.demanderGroupe(corpsDemande(lien, a, preuve), nil), ErrReessayer)
	court := corpsDemande(lien, a, nil)[:64+tailleDemandeCanal+1]
	attendre(t, "coupée", g.b.s.demanderGroupe(court, humain), ErrRequete)
	if len(g.b.depenses) != avant {
		t.Error("jeton pris")
	}
}

// Un jeton de lien ne mène qu'à un groupe ou à un canal.
func TestLienGroupeUnique(t *testing.T) {
	g := nouveauGroupe(t)
	c := nouveauCanalSur(t, g.b)
	attendre(t, "lien d'un canal", g.poserLien(g.chef, c.lien), ErrRequete)
	lien, chef := alea32(), alea32()
	attendre(t, "pose", g.poserLien(g.chef, lien), nil)
	h := &groupe{b: g.b, e: alea32()}
	if _, err := h.b.s.Lister(h.au(chef), 1, []Membre{inscrit(chef, true)}, jeton()); err != nil {
		t.Fatal(err)
	}
	attendre(t, "lien d'un autre groupe", h.poserLien(chef, lien), ErrRequete)
	autre, a := alea32(), alea32()
	attendre(t, "pose", h.poserLien(chef, autre), nil)
	attendre(t, "demande", g.demander(lien, a), nil)
	attendre(t, "même jeton, autre groupe", h.demander(autre, a), ErrRequete)
}

// Par la connexion, canaux fermés.
func TestLienGroupeParLaConnexion(t *testing.T) {
	g := nouveauGroupe(t)
	c := g.b.ouvrirLim(t, 10, Limites{Demande: sansPlafond, Depot: toujours, Octets: octetsLibres, Message: libres, Point: toujours, Jeton: toujours, Humain: humain})
	lien, a := alea32(), alea32()
	l := lecteur(a)
	for i, m := range [][]byte{
		msgCanal(DemPoserLien, g.e, g.chef, corpsLien(lien, g.b.s.heure()+24, 0)),
		msgSansMembre(DemOuvrirLien, lien[:]),
		msgSansMembre(DemDemanderEntree, corpsDemande(lien, a, preuve)),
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
		msgCanal(DemPoserLien, g.e, g.membre, corpsLien(lien, g.b.s.heure()+24, 0)),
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
			if err := g.poserLien(g.chef, lien); err != nil {
				bm.Fatal(err)
			}
		}
	})
	if err := g.b.s.tx(func(tx *store.Tx) error {
		if _, err := tx.Exec(`INSERT INTO liens_groupe(boite, marque) VALUES(?,?)`, g.id[:], DemandesGroupe); err != nil {
			return err
		}
		for i := range DemandesGroupe - 1 {
			if _, err := tx.Exec(`INSERT INTO demandes_groupe(boite, l, marque, jour, demande) VALUES(?,?,?,?,?)`, g.id[:], bloc(32), i+1, g.b.s.jour(), bloc(tailleDemandeCanal)); err != nil {
				return err
			}
		}
		return nil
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
