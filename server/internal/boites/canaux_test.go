package boites

import (
	"bytes"
	"crypto/rand"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/blob"
	"github.com/skoow/shhdrop/server/internal/segments"
	"github.com/skoow/shhdrop/server/internal/store"
)

// canalTest : un canal et les jetons de ses membres ; e est connue de tous, retirés compris.
type canalTest struct {
	b           *banc
	e           [32]byte
	id          [16]byte
	n, v        uint64
	chef, autre [32]byte // administrateurs
	membre      [32]byte
	retire      [32]byte
	lien        [32]byte
	cles        [][32]byte // de publication : chef, autre
}

func (c *canalTest) au(j [32]byte) Acces { return Acces{c.e, &j} }

func bloc(n int) []byte { b := make([]byte, n); rand.Read(b); return b }

func remise(numero uint32) []byte {
	r := bloc(tailleRemise)
	binary.BigEndian.PutUint32(r[1216:], numero)
	return r
}

// corpsPose : numero 0 : sans colis ; neuf : avec fiche et clé de remise numéro 1.
func corpsPose(j [32]byte, administre, neuf bool, numero uint32) []byte {
	l := lecteur(j)
	g := byte(0)
	var b []byte
	if neuf {
		g |= poseNouveau
		b = append(bloc(tailleFicheCanal), remise(1)...)
	}
	taille := tailleColis
	if administre {
		g |= poseAdministre
		taille = tailleColisAdmin
	}
	if numero > 0 {
		g |= poseColis
		b = append(binary.BigEndian.AppendUint32(b, numero), bloc(taille)...)
	}
	return append(append(l[:], g), b...)
}

// cles : clés de publication ; aucune : une, au hasard.
func corpsChangement(n, v uint64, retires [][32]byte, poses [][]byte, jeton []byte, cles ...[32]byte) []byte {
	b := binary.BigEndian.AppendUint64(binary.BigEndian.AppendUint64(nil, n), v)
	b = append(binary.BigEndian.AppendUint16(b, tailleBlocCanal), bloc(tailleBlocCanal)...)
	b = append(b, byte(len(retires)))
	for _, j := range retires {
		l := lecteur(j)
		b = append(b, l[:]...)
	}
	b = append(b, byte(len(poses)))
	for _, p := range poses {
		b = append(b, p...)
	}
	if cles == nil {
		cles = [][32]byte{alea32()}
	}
	b = append(b, byte(len(cles)))
	for _, c := range cles {
		b = append(b, c[:]...)
	}
	return append(b, jeton...)
}

// changer : avis suivant ; neuve : clé suivante.
func (c *canalTest) changer(j [32]byte, neuve bool, retires [][32]byte, poses ...[]byte) error {
	v := c.v
	if neuve {
		v++
	}
	_, err := c.b.s.ChangerCanal(c.au(j), corpsChangement(c.n+1, v, retires, poses, nil, c.cles...))
	if err == nil {
		c.n, c.v = c.n+1, v
	}
	return err
}

func (c *canalTest) demander(j [32]byte) error {
	l := lecteur(j)
	return c.b.s.DemanderEntree(append(append(append(c.lien[:len(c.lien):len(c.lien)], l[:]...), bloc(tailleDemandeCanal)...), jeton()...))
}

func (c *canalTest) poserLien(j [32]byte, fin uint32) error {
	h := empreinteLien(c.lien)
	return c.b.s.PoserLien(c.au(j), append(binary.BigEndian.AppendUint32(h[:], fin), bloc(tailleBlocCanal)...))
}

func (c *canalTest) entrer(t testing.TB, j [32]byte, administre bool) {
	t.Helper()
	if err := c.demander(j); err != nil {
		t.Fatal(err)
	}
	if err := c.changer(c.chef, false, nil, corpsPose(j, administre, true, 1)); err != nil {
		t.Fatal(err)
	}
}

// nouveauCanal : deux administrateurs, un abonné, et un autre retiré (avis 5, clé 2).
func nouveauCanal(t testing.TB) *canalTest {
	t.Helper()
	c := &canalTest{b: nouveauBanc(t), e: alea32(), chef: alea32(), autre: alea32(), membre: alea32(), retire: alea32(), lien: alea32(), n: 1, v: 1, cles: [][32]byte{alea32(), alea32()}}
	_, c.id = deriver(c.e)
	if _, err := c.b.s.ChangerCanal(c.au(c.chef), corpsChangement(1, 1, nil, [][]byte{corpsPose(c.chef, true, true, 0)}, jeton(), c.cles...)); err != nil {
		t.Fatal(err)
	}
	if err := c.poserLien(c.chef, 0); err != nil {
		t.Fatal(err)
	}
	c.entrer(t, c.autre, true)
	c.entrer(t, c.membre, false)
	c.entrer(t, c.retire, false)
	if err := c.changer(c.chef, true, [][32]byte{c.retire}, corpsPose(c.autre, true, false, 1)); err != nil {
		t.Fatal(err)
	}
	return c
}

// etat : tout ce que la base garde du canal, pour prouver qu'un refus n'a rien changé.
func (c *canalTest) etat(t testing.TB) string {
	t.Helper()
	var s string
	if err := c.b.db.QueryRow(`SELECT (SELECT group_concat(hex(l) || curseur || administre) FROM lecteurs) || (SELECT hex(avis) || n || '.' || v || ifnull(hex(lien), '') FROM canaux)
		|| (SELECT group_concat(numero || '.' || servi || hex(remise) || ifnull(hex(reponses), '')) FROM abonnes) || ifnull((SELECT group_concat(hex(colis)) FROM colis), '')
		|| ifnull((SELECT group_concat(hex(l)) FROM demandes_canal), '') || (SELECT rang || fermee FROM boites)`).Scan(&s); err != nil {
		t.Fatal(err)
	}
	return s
}

// compte : les octets comptés sont ceux d'un service rouvert sur la même base.
func (c *canalTest) compte(t testing.TB) {
	t.Helper()
	if a, b := c.b.s.Octets(), c.b.service(t, 1<<40).Octets(); a != b {
		t.Fatalf("octets : %d comptés, %d relus", a, b)
	}
}

func (c *canalTest) lire(j [32]byte, quoi byte, apres ...byte) ([]byte, error) {
	return c.b.s.LireCanal(c.au(j), append([]byte{quoi}, apres...))
}

var zero32, zero8 = make([]byte, 32), make([]byte, 8)

// gestes : chaque geste d'un canal, avec des octets bien formés.
func (c *canalTest) gestes(j [32]byte) (chefs, tous map[string]func() error) {
	s, a := c.b.s, c.au(j)
	l := lecteur(c.membre)
	lireQuoi := func(quoi byte, apres []byte) func() error {
		return func() error { _, err := c.lire(j, quoi, apres...); return err }
	}
	chefs = map[string]func() error{
		"publier": func() error { _, err := s.deposer(a, depot(), trames(1), nil); return err },
		"changer": func() error {
			_, err := s.ChangerCanal(a, corpsChangement(c.n+1, c.v, [][32]byte{c.membre}, nil, jeton()))
			return err
		},
		"remettre": func() error {
			return s.RemettreCles(a, append(append(binary.BigEndian.AppendUint64(nil, c.v), 1), corpsPose(c.membre, false, false, 1)...))
		},
		"lien":      func() error { return s.PoserLien(a, nil) },
		"refuser":   func() error { return s.RefuserDemande(a, l[:]) },
		"manquants": lireQuoi(LireManquants, zero32),
		"fiches":    lireQuoi(LireFiches, zero32),
		"remises":   lireQuoi(LireRemises, zero32),
		"demandes":  lireQuoi(LireDemandes, zero8),
		"réponses":  lireQuoi(LireReponses, zero8),
		"fermer":    func() error { return s.Fermer(c.id, j) },
	}
	tous = map[string]func() error{
		"lire":      lireQuoi(LireCanal, nil),
		"répondre":  func() error { return s.Repondre(a, bloc(tailleReponses)) },
		"remise":    func() error { return s.PoserRemise(a, append(binary.BigEndian.AppendUint64(nil, 0), remise(9)...)) },
		"quitter":   func() error { return s.QuitterCanal(a, c.cles[1][:]) },
		"s'abonner": func() error { _, _, _, _, err := s.abonner(c.id, j); return err },
	}
	return chefs, tous
}

// Une app d'abonné modifiée ne fait rien de ce qui revient aux administrateurs ; un retiré, plus rien du tout ; et ce
// qui vaut pour une boîte à deux ou un groupe ne vaut pas ici.
func TestCanalDroits(t *testing.T) {
	c := nouveauCanal(t)
	s := c.b.s
	avant := c.etat(t)
	chefs, _ := c.gestes(c.membre)
	for nom, f := range chefs {
		if err := f(); !errors.Is(err, ErrBoite) {
			t.Errorf("abonné, %s : %v", nom, err)
		}
	}
	for quoi, j := range map[string][32]byte{"retiré": c.retire, "inconnu": alea32()} {
		chefs, tous := c.gestes(j)
		for _, m := range []map[string]func() error{chefs, tous} {
			for nom, f := range m {
				if err := f(); !errors.Is(err, ErrBoite) {
					t.Errorf("%s, %s : %v", quoi, nom, err)
				}
			}
		}
	}
	for _, j := range [][32]byte{c.membre, c.chef} {
		a := c.au(j)
		refus := map[string]error{}
		_, refus["liste de groupe"] = s.Lister(a, 9, []Membre{inscrit(j, true)}, jeton())
		_, refus["boîte à deux"] = s.Creer(c.e, [][32]byte{j}, jeton())
		_, refus["écriture seule"] = s.Deposer(c.e, depot(), trames(1))
		_, refus["point"] = s.poserPoint(a, point(3, 1))
		refus["place"] = s.PrendrePlace(a, lecteur(alea32()))
		_, refus["acquitter"] = s.Acquitter(c.id, j, 1)
		for nom, err := range refus {
			if !errors.Is(err, ErrBoite) {
				t.Errorf("%s : %v", nom, err)
			}
		}
		if err := s.relayerVolatil(a, trame(true), nil); !errors.Is(err, ErrRequete) {
			t.Errorf("volatile : %v", err)
		}
	}
	if c.etat(t) != avant {
		t.Fatal("le canal a changé")
	}
	c.compte(t)
}

// Les commandes d'un canal sur un groupe ne donnent rien.
func TestCanalPasSurUnGroupe(t *testing.T) {
	g := nouveauGroupe(t)
	c := &canalTest{b: g.b, e: g.e, id: g.id, n: 1, v: 1, cles: [][32]byte{alea32(), alea32()}}
	chefs, tous := c.gestes(g.chef)
	for _, nom := range []string{"changer", "remettre", "lien", "refuser", "fiches"} {
		if err := chefs[nom](); !errors.Is(err, ErrBoite) {
			t.Errorf("%s : %v", nom, err)
		}
	}
	for _, nom := range []string{"lire", "répondre", "remise", "quitter"} {
		if err := tous[nom](); !errors.Is(err, ErrBoite) {
			t.Errorf("%s : %v", nom, err)
		}
	}
}

func TestCanalCreation(t *testing.T) {
	c := &canalTest{b: nouveauBanc(t), e: alea32(), chef: alea32(), autre: alea32()}
	seul := corpsPose(c.chef, true, true, 0)
	for nom, x := range map[string][]byte{
		"à deux":         corpsChangement(1, 1, nil, [][]byte{seul, corpsPose(c.autre, true, true, 0)}, jeton()),
		"un autre":       corpsChangement(1, 1, nil, [][]byte{corpsPose(c.autre, true, true, 0)}, jeton()),
		"sans chef":      corpsChangement(1, 1, nil, [][]byte{corpsPose(c.chef, false, true, 0)}, jeton()),
		"avis 2":         corpsChangement(2, 1, nil, [][]byte{seul}, jeton()),
		"clé 2":          corpsChangement(1, 2, nil, [][]byte{seul}, jeton()),
		"sans personne":  corpsChangement(1, 1, nil, nil, jeton()),
		"avis hors bloc": append(make([]byte, 16), 0, 1, 7, 0, 0),
		"vide":           nil,
	} {
		if _, err := c.b.s.ChangerCanal(c.au(c.chef), x); !errors.Is(err, ErrRequete) {
			t.Errorf("%s : %v", nom, err)
		}
	}
	if len(c.b.depenses) != 0 {
		t.Fatal("jeton dépensé pour rien")
	}
	if _, err := c.b.s.ChangerCanal(c.au(c.chef), corpsChangement(1, 1, nil, [][]byte{seul}, nil)); !errors.Is(err, ErrJeton) {
		t.Fatal(err)
	}
	if n := c.b.compter(t, `SELECT count(*) FROM boites`); n != 0 {
		t.Fatal("créé sans jeton")
	}
	c.b.s.budget = poidsCanal
	if _, err := c.b.s.ChangerCanal(c.au(c.chef), corpsChangement(1, 1, nil, [][]byte{seul}, jeton())); !errors.Is(err, ErrPleine) || c.b.s.Octets() != 0 {
		t.Fatal(err, c.b.s.Octets())
	}
}

// Deux administrateurs à la fois : un seul passe. Clé neuve : tous les administrateurs l'ont, ou rien ne change.
func TestCanalChangements(t *testing.T) {
	c := nouveauCanal(t)
	s := c.b.s
	avant := c.etat(t)
	essai := func(j [32]byte, n, v uint64, retires [][32]byte, poses ...[]byte) error {
		_, err := s.ChangerCanal(c.au(j), corpsChangement(n, v, retires, poses, nil))
		return err
	}
	seul := corpsPose(c.autre, true, false, 1)
	for nom, x := range map[string]struct{ err, voulu error }{
		"avis déjà pris":        {essai(c.autre, c.n, c.v, nil), ErrPerime},
		"avis sauté":            {essai(c.autre, c.n+2, c.v, nil), ErrPerime},
		"clé d'avant":           {essai(c.chef, c.n+1, c.v-1, nil), ErrRequete},
		"clé sautée":            {essai(c.chef, c.n+1, c.v+2, nil, seul), ErrRequete},
		"administrateur oublié": {essai(c.chef, c.n+1, c.v+1, nil), ErrRequete},
		"sans demande":          {essai(c.chef, c.n+1, c.v, nil, corpsPose(alea32(), false, true, 1)), ErrRequete},
		"déjà membre":           {essai(c.chef, c.n+1, c.v, nil, corpsPose(c.membre, false, true, 1)), ErrRequete},
		"inconnu nommé":         {essai(c.chef, c.n+1, c.v, nil, corpsPose(alea32(), true, false, 0)), ErrRequete},
		"inconnu retiré":        {essai(c.chef, c.n+1, c.v, [][32]byte{alea32()}), ErrRequete},
		"colis périmé":          {essai(c.chef, c.n+1, c.v, nil, corpsPose(c.membre, false, false, 7)), ErrPerime},
		"plus d'administrateur": {essai(c.chef, c.n+1, c.v, [][32]byte{c.chef, c.autre}), ErrRequete},
		"retiré et posé":        {essai(c.chef, c.n+1, c.v, [][32]byte{c.membre}, corpsPose(c.membre, false, false, 1)), ErrRequete},
	} {
		if !errors.Is(x.err, x.voulu) {
			t.Errorf("%s : %v", nom, x.err)
		}
	}
	if c.etat(t) != avant {
		t.Fatal("le canal a changé")
	}
	// L'un retire l'autre : il ne peut plus rien, et le lien qu'il connaît ne mène plus nulle part.
	if err := c.changer(c.autre, true, [][32]byte{c.chef}); err != nil {
		t.Fatal(err)
	}
	if err := essai(c.chef, c.n+1, c.v, nil); !errors.Is(err, ErrBoite) {
		t.Error(err)
	}
	if _, err := s.OuvrirLien(c.lien[:]); !errors.Is(err, ErrBoite) {
		t.Error("lien :", err)
	}
	c.compte(t)
}

func TestCanalBornes(t *testing.T) {
	c := nouveauCanal(t)
	// Rempli d'un coup jusqu'au dernier siège.
	if _, err := c.b.db.Exec(`WITH RECURSIVE i(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM i WHERE x < ?)
		INSERT INTO lecteurs(boite, l, curseur) SELECT ?, randomblob(32), 0 FROM i`, AbonnesMax-4, c.id[:]); err != nil {
		t.Fatal(err)
	}
	if _, err := c.b.db.Exec(`INSERT INTO abonnes(boite, l, numero, servi, remise, fiche) SELECT boite, l, 1, 2, zeroblob(1284), zeroblob(254)
		FROM lecteurs WHERE l NOT IN (SELECT l FROM abonnes)`); err != nil {
		t.Fatal(err)
	}
	c.entrer(t, alea32(), false)
	enTrop := alea32()
	if err := c.demander(enTrop); err != nil {
		t.Fatal(err)
	}
	if err := c.changer(c.chef, false, nil, corpsPose(enTrop, false, true, 1)); !errors.Is(err, ErrRequete) {
		t.Error("membre de trop :", err)
	}
	// Administrateurs.
	if _, err := c.b.db.Exec(`UPDATE lecteurs SET administre=1 WHERE l IN (SELECT l FROM lecteurs WHERE administre=0 AND l<>? LIMIT ?)`, l32(c.membre), AdministrateursMax-2); err != nil {
		t.Fatal(err)
	}
	if err := c.changer(c.chef, false, nil, corpsPose(c.membre, true, false, 1)); !errors.Is(err, ErrRequete) {
		t.Error("administrateur de trop :", err)
	}
	// Demandes.
	for c.b.compter(t, `SELECT count(*) FROM demandes_canal`) < DemandesMax {
		if err := c.demander(alea32()); err != nil {
			t.Fatal(err)
		}
	}
	n := len(c.b.depenses)
	if err := c.demander(alea32()); !errors.Is(err, ErrPleine) || len(c.b.depenses) != n {
		t.Error("demande de trop :", err)
	}
	if err := c.demander(enTrop); err != nil {
		t.Error("demande refaite :", err)
	}
}

func l32(j [32]byte) []byte { l := lecteur(j); return l[:] }

// Clés : chacun reçoit la sienne, la prend, et pose la clé de remise suivante ; un nouveau téléphone redevient manquant.
func TestCanalRemise(t *testing.T) {
	c := nouveauCanal(t)
	s := c.b.s
	manquants := func() (ls [][]byte) {
		t.Helper()
		o, err := c.lire(c.chef, LireManquants, zero32...)
		if err != nil {
			t.Fatal(err)
		}
		for ; len(o) > 0; o = o[33+tailleRemise:] {
			ls = append(ls, o[:32])
		}
		return ls
	}
	if m := manquants(); len(m) != 1 || !bytes.Equal(m[0], l32(c.membre)) {
		t.Fatalf("manquants : %x", m)
	}
	remettre := func(v uint64, numero uint32) error {
		return s.RemettreCles(c.au(c.chef), append(append(binary.BigEndian.AppendUint64(nil, v), 1), corpsPose(c.membre, false, false, numero)...))
	}
	poser := func(lu uint64, numero uint32) error {
		return s.PoserRemise(c.au(c.membre), append(binary.BigEndian.AppendUint64(nil, lu), remise(numero)...))
	}
	for x, n := range map[[32]byte]int{{}: 2, lecteur(c.membre): 3, lecteur(c.chef): 2, lecteur(c.retire): 2} {
		if o, err := c.lire(c.chef, LireRemises, x[:]...); err != nil || len(o) != n*(33+tailleRemise) {
			t.Error("remises :", n, len(o), err)
		}
	}
	if err := remettre(1, 1); !errors.Is(err, ErrPerime) {
		t.Error("ancienne clé :", err)
	}
	if err := remettre(2, 5); err != nil || len(manquants()) != 1 {
		t.Error("colis d'une autre clé de remise :", err)
	}
	if err := remettre(2, 1); err != nil || len(manquants()) != 0 {
		t.Fatal(err)
	}
	o, err := c.lire(c.membre, LireCanal)
	if err != nil {
		t.Fatal(err)
	}
	if n, v, num := binary.BigEndian.Uint64(o), binary.BigEndian.Uint64(o[8:]), binary.BigEndian.Uint32(o[16:]); n != c.n || v != 2 || num != 1 || o[20] != 0 {
		t.Fatal(n, v, num, o[20])
	}
	if len(o) != 24+2*32+tailleBlocCanal+2*(10+tailleColis) {
		t.Fatal("colis :", len(o))
	}
	// La clé 2 attend encore : la perdre est refusé.
	if err := poser(1, 2); !errors.Is(err, ErrPerime) {
		t.Error(err)
	}
	if err := poser(2, 2); err != nil || len(manquants()) != 0 || c.b.compter(t, `SELECT count(*) FROM colis WHERE l=?`, l32(c.membre)) != 0 {
		t.Error(err)
	}
	if err := poser(2, 2); !errors.Is(err, ErrRequete) {
		t.Error("même numéro :", err)
	}
	if err := poser(0, 3); err != nil || len(manquants()) != 1 {
		t.Error("nouveau téléphone :", err)
	}
	if err := remettre(2, 3); err != nil {
		t.Fatal(err)
	}
	// Un abonné qui n'ouvre plus l'app : ClesGardees colis au plus.
	for range ClesGardees + 3 {
		if err := c.changer(c.chef, true, nil, corpsPose(c.autre, true, false, 1), corpsPose(c.membre, false, false, 3)); err != nil {
			t.Fatal(err)
		}
	}
	if n := c.b.compter(t, `SELECT count(*) FROM colis WHERE l=?`, l32(c.membre)); n != ClesGardees {
		t.Error("colis gardés :", n)
	}
	if o, err := c.lire(c.membre, LireCanal); err != nil || len(o) > 1<<16 {
		t.Error(len(o), err)
	}
	c.compte(t)
}

// Rien d'avant l'entrée ; rien sur qui a lu ; un abonné relit 7 jours.
func TestCanalPublications(t *testing.T) {
	c := nouveauCanal(t)
	s := c.b.s
	publier := func() {
		t.Helper()
		if _, err := s.deposer(c.au(c.chef), depot(), trames(1), nil); err != nil {
			t.Fatal(err)
		}
	}
	publier()
	tard := alea32()
	c.entrer(t, tard, false)
	publier()
	lire := func(j [32]byte) []uint64 {
		t.Helper()
		x := c.b.ouvrir(t, 20, toujours)
		x.envoyer(t, msgAbonner(Abonnement{Boite: c.id, Lecture: j}))
		rangs, _ := x.recevoirTrames(t, c.id, 2-len(rangsAvant(t, c, j)), true)
		x.envoyer(t, msgLu(c.id, j, 2))
		x.envoyer(t, msgFermer([16]byte{9}, c.id, alea32())) // l'accusé est traité avant ce refus
		x.lire(t)
		return rangs
	}
	for range 2 {
		if r := lire(c.membre); len(r) != 2 {
			t.Error("abonné :", r)
		}
		if r := lire(tard); len(r) != 1 || r[0] != 2 {
			t.Error("dernier entré :", r)
		}
	}
	c.b.clk.Add(JoursTrames * 24 * time.Hour)
	if err := s.Purger(c.b.clk.Now()); err != nil || c.b.compter(t, `SELECT count(*) FROM trames`) != 0 {
		t.Error("gardées :", err)
	}
	c.compte(t)
}

// rangsAvant : rangs sous le curseur du lecteur.
func rangsAvant(t testing.TB, c *canalTest, j [32]byte) []struct{} {
	return make([]struct{}, c.b.compter(t, `SELECT curseur FROM lecteurs WHERE l=?`, l32(j)))
}

func TestCanalDemandesEtLien(t *testing.T) {
	c := nouveauCanal(t)
	s := c.b.s
	if o, err := s.OuvrirLien(c.lien[:]); err != nil || len(o) != tailleBlocCanal {
		t.Fatal(err)
	}
	if err := c.demander(c.membre); !errors.Is(err, ErrRequete) {
		t.Error("déjà membre :", err)
	}
	a, b := alea32(), alea32()
	for _, j := range [][32]byte{a, b} {
		if err := c.demander(j); err != nil {
			t.Fatal(err)
		}
	}
	o, err := c.lire(c.autre, LireDemandes, zero8...)
	if err != nil || len(o) != 2*(40+tailleDemandeCanal) || !bytes.Equal(o[8:40], l32(a)) {
		t.Fatal(len(o), err)
	}
	if o, err = c.lire(c.autre, LireDemandes, o[:8]...); err != nil || len(o) != 40+tailleDemandeCanal {
		t.Error("suite :", len(o), err)
	}
	if err := s.RefuserDemande(c.au(c.chef), l32(a)); err != nil {
		t.Fatal(err)
	}
	if err := c.changer(c.chef, false, nil, corpsPose(a, false, true, 1)); !errors.Is(err, ErrRequete) {
		t.Error("refusée puis acceptée :", err)
	}
	// Un même lien pour deux canaux.
	d := nouveauCanalSur(t, c.b)
	d.lien = c.lien
	if err := d.poserLien(d.chef, 0); !errors.Is(err, ErrRequete) {
		t.Error("lien d'un autre canal :", err)
	}
	h := uint32(s.heure())
	if err := c.poserLien(c.chef, h); !errors.Is(err, ErrRequete) {
		t.Error("lien déjà fini :", err)
	}
	if err := c.poserLien(c.chef, h+1); err != nil {
		t.Fatal(err)
	}
	c.b.clk.Add(time.Hour)
	if err := c.demander(alea32()); !errors.Is(err, ErrBoite) {
		t.Error("lien fini :", err)
	}
	c.b.clk.Add(JoursDemande * 24 * time.Hour)
	if err := s.Purger(c.b.clk.Now()); err != nil {
		t.Fatal(err)
	}
	if n := c.b.compter(t, `SELECT (SELECT count(*) FROM demandes_canal) + (SELECT count(*) FROM canaux WHERE lien IS NOT NULL)`); n != 1 { // celui de d
		t.Error("reste :", n)
	}
	c.compte(t)
}

// nouveauCanalSur : canal d'un seul administrateur, avec son lien.
func nouveauCanalSur(t testing.TB, b *banc) *canalTest {
	t.Helper()
	c := &canalTest{b: b, e: alea32(), chef: alea32(), lien: alea32(), n: 1, v: 1, cles: [][32]byte{alea32(), alea32()}}
	_, c.id = deriver(c.e)
	if _, err := b.s.ChangerCanal(c.au(c.chef), corpsChangement(1, 1, nil, [][]byte{corpsPose(c.chef, true, true, 0)}, jeton())); err != nil {
		t.Fatal(err)
	}
	if err := c.poserLien(c.chef, 0); err != nil {
		t.Fatal(err)
	}
	return c
}

// Un bloc par membre, remplacé ; les administrateurs ne relisent que ce qui a changé.
func TestCanalReponses(t *testing.T) {
	c := nouveauCanal(t)
	s := c.b.s
	lire := func(apres []byte) []byte {
		t.Helper()
		o, err := c.lire(c.chef, LireReponses, apres...)
		if err != nil {
			t.Fatal(err)
		}
		return o
	}
	for range 2 {
		if err := s.Repondre(c.au(c.membre), bloc(tailleReponses)); err != nil {
			t.Fatal(err)
		}
	}
	o := lire(zero8)
	if len(o) != 40+tailleReponses || !bytes.Equal(o[8:40], l32(c.membre)) {
		t.Fatal(len(o))
	}
	if len(lire(o[:8])) != 0 {
		t.Error("relu sans changement")
	}
	if err := s.Repondre(c.au(c.membre), bloc(7)); !errors.Is(err, ErrRequete) {
		t.Error(err)
	}
	c.b.clk.Add(JoursDemande * 24 * time.Hour)
	if err := s.Purger(c.b.clk.Now()); err != nil || len(lire(zero8)) != 0 {
		t.Error("gardées :", err)
	}
}

// Quitter efface le membre ; fermer efface tout, et chacun l'apprend ; un canal jamais utilisé vit comme un autre, puis
// s'efface.
func TestCanalFins(t *testing.T) {
	c := nouveauCanal(t)
	s := c.b.s
	if err := s.Repondre(c.au(c.membre), bloc(tailleReponses)); err != nil {
		t.Fatal(err)
	}
	e := nouveauCanal(t)
	if err := errors.Join(e.poserLien(e.chef, 0), e.b.s.QuitterCanal(e.au(e.autre), e.cles[1][:])); err != nil {
		t.Fatal(err)
	}
	if _, err := e.b.s.OuvrirLien(e.lien[:]); !errors.Is(err, ErrBoite) {
		t.Error("lien d'avant le départ d'un administrateur :", err)
	}
	if err := e.b.s.QuitterCanal(e.au(e.chef), e.cles[0][:]); !errors.Is(err, ErrRequete) {
		t.Error("dernier administrateur parti :", err)
	}
	if err := s.QuitterCanal(c.au(c.membre), nil); err != nil {
		t.Fatal(err)
	}
	if n := c.b.compter(t, `SELECT (SELECT count(*) FROM lecteurs WHERE l=?1) + (SELECT count(*) FROM abonnes WHERE l=?1) + (SELECT count(*) FROM colis WHERE l=?1)`, l32(c.membre)); n != 0 {
		t.Error("traces :", n)
	}
	// Sa fiche attend l'avis suivant, pour les seuls administrateurs.
	partis := func(veut byte, n int) {
		t.Helper()
		o, err := c.lire(c.chef, LireCanal)
		if err != nil || o[20] != veut || c.b.compter(t, `SELECT count(*) FROM partis`) != n {
			t.Errorf("partis : %d, %v", o[20], err)
		}
	}
	partis(3, 1)
	c.compte(t)
	if o, err := c.lire(c.chef, LireFiches, zero32...); err != nil || len(o) != 3*(33+tailleFicheCanal) {
		t.Error("fiches :", len(o), err)
	}
	if err := c.changer(c.chef, false, [][32]byte{c.membre}); err != nil {
		t.Fatal(err)
	}
	partis(1, 0)
	if err := c.changer(c.chef, false, [][32]byte{c.membre}); !errors.Is(err, ErrRequete) {
		t.Error("retiré deux fois :", err)
	}
	c.entrer(t, c.membre, false)
	if err := s.QuitterCanal(c.au(c.membre), nil); err != nil {
		t.Fatal(err)
	}
	c.entrer(t, c.membre, false) // revenu avant l'avis suivant
	partis(1, 0)
	c.compte(t)
	d := nouveauCanalSur(t, c.b)
	c.b.clk.Add((JoursVide + 1) * 24 * time.Hour)
	if err := s.Purger(c.b.clk.Now()); err != nil {
		t.Fatal(err)
	}
	if _, err := d.lire(d.chef, LireCanal); err != nil {
		t.Error("canal sans publication effacé :", err)
	}
	if err := c.demander(alea32()); err != nil {
		t.Fatal(err)
	}
	if err := s.Fermer(c.id, c.autre); err != nil {
		t.Fatal(err)
	}
	if _, err := c.lire(c.autre, LireCanal); !errors.Is(err, ErrFermee) {
		t.Error(err)
	}
	if n := c.b.compter(t, `SELECT (SELECT count(*) FROM canaux) + (SELECT count(*) FROM abonnes) + (SELECT count(*) FROM colis) + (SELECT count(*) FROM demandes_canal)`); n != 2 { // ceux de d
		t.Error("reste :", n)
	}
	c.compte(t)
	c.b.clk.Add((JoursBoite + 1) * 24 * time.Hour)
	if err := s.Purger(c.b.clk.Now()); err != nil || s.Octets() != 0 || c.b.compter(t, `SELECT (SELECT count(*) FROM boites) + (SELECT count(*) FROM abonnes)`) != 0 {
		t.Error("purge :", err, s.Octets())
	}
}

// Fichier d'un canal : un administrateur l'envoie, chacun le lit sans accusé, aucun abonné ne l'efface.
func TestCanalFichiers(t *testing.T) {
	c := nouveauCanal(t)
	f := &bancF{banc: c.b, st: &blob.Store{Dir: t.TempDir() + "/fichiers"}, max: 1 << 41}
	f.ouvrirFichiers(t)
	s := f.s
	if _, err := s.CreerFichier(c.e, c.membre, id16(), 1, JoursMedia); !errors.Is(err, ErrBoite) {
		t.Error("envoyé par un abonné :", err)
	}
	if _, err := s.CreerFichier(c.e, c.chef, id16(), MorceauxCanal+1, JoursMedia); !errors.Is(err, ErrRequete) {
		t.Error("trop grand :", err)
	}
	id := id16()
	if _, err := s.CreerFichier(c.e, c.chef, id, 1, JoursMedia, f.jetons(1)...); err != nil {
		t.Fatal(err)
	}
	if _, err := s.OuvrirFichier(c.id, c.membre, id); !errors.Is(err, ErrFichier) {
		t.Error("lu avant la fin :", err)
	}
	if err := s.RecevoirSegment(id, 0, make([]byte, segments.SegmentSize(1, 0))); err != nil {
		t.Fatal(err)
	}
	lire := func(j [32]byte) error {
		if x, err := s.OuvrirFichier(c.id, j, id); err != nil || !x.Pret || x.Lecteur != lecteur(j) {
			return fmt.Errorf("%w : %+v", err, x)
		}
		r, err := s.LireSegment(t.Context(), id, lecteur(j), 0)
		if err == nil {
			r.Close()
		}
		return err
	}
	for _, j := range [][32]byte{c.membre, c.autre, c.chef} {
		if err := lire(j); err != nil {
			t.Error(err)
		}
	}
	for _, j := range [][32]byte{c.membre, c.retire} {
		if err := s.FinirFichier(c.id, j, id); !errors.Is(err, ErrFichier) {
			t.Error("effacé par un abonné :", err)
		}
	}
	if _, err := s.LireSegment(t.Context(), id, lecteur(c.retire), 0); !errors.Is(err, ErrFichier) {
		t.Error("lu par un retiré :", err)
	}
	if err := s.FinirFichier(c.id, c.autre, id); err != nil {
		t.Error("l'autre administrateur :", err)
	}
	if err := lire(c.membre); !errors.Is(err, ErrFichier) {
		t.Error(err)
	}
}

func msgCanal(typ byte, e, j [32]byte, corps []byte) []byte {
	return msgMembre(j, append(append(append([]byte{typ}, make([]byte, 16)...), e[:]...), corps...))
}

func msgSansMembre(typ byte, corps []byte) []byte {
	return append(append([]byte{typ}, make([]byte, 16)...), corps...)
}

// Par la connexion : fermé sans le réglage ; un retiré est coupé aussitôt ; un abonné reste.
func TestCanalParLaConnexion(t *testing.T) {
	c := nouveauCanal(t)
	lim := Limites{Demande: sansPlafond, Depot: toujours, Octets: octetsLibres, Message: libres, Point: toujours, Jeton: toujours}
	ferme := c.b.ouvrirLim(t, 2, lim)
	for _, m := range [][]byte{msgCanal(DemLireCanal, c.e, c.membre, []byte{0}), msgSansMembre(DemOuvrirLien, c.lien[:])} {
		ferme.envoyer(t, m)
		if r := ferme.lire(t); !bytes.Equal(r, EnrRefusDe([16]byte{}, RefusRequete)) {
			t.Fatalf("ouvert sans SHH_CANAUX : %x", r)
		}
	}
	lim.Canaux = true
	abonne := func(j [32]byte) *client {
		x := c.b.ouvrirLim(t, 10, lim)
		x.envoyer(t, msgAbonner(Abonnement{Boite: c.id, Lecture: j}))
		x.lire(t)
		return x
	}
	reste, part := abonne(c.autre), abonne(c.membre)
	chef := c.b.ouvrirLim(t, 10, lim)
	chef.envoyer(t, msgCanal(DemChangerCanal, c.e, c.chef, corpsChangement(c.n+1, c.v, [][32]byte{c.membre}, nil, nil)))
	if r := chef.lire(t); !bytes.Equal(r, EnrResultatDe([16]byte{}, c.id[:])) {
		t.Fatalf("%x", r)
	}
	part.fermeture(t, CodeTropLent)
	chef.envoyer(t, msgMembre(c.chef, msgDeposer(id16(), c.e, trames(1))))
	if r := reste.lire(t); r[0] != EnrTrame {
		t.Fatalf("%x", r[0])
	}
	// Chaque demande, par la connexion.
	chef.lire(t)
	nouveau := alea32()
	l := lecteur(nouveau)
	for _, m := range [][]byte{
		msgSansMembre(DemOuvrirLien, c.lien[:]),
		msgSansMembre(DemDemanderEntree, append(append(append(c.lien[:len(c.lien):len(c.lien)], l[:]...), bloc(tailleDemandeCanal)...), jeton()...)),
		msgCanal(DemRefuserDemande, c.e, c.chef, l[:]),
		msgCanal(DemLireCanal, c.e, c.chef, append([]byte{LireFiches}, zero32...)),
		msgCanal(DemRemettreCles, c.e, c.chef, append(binary.BigEndian.AppendUint64(nil, c.v), 0)),
		msgCanal(DemPoserRemise, c.e, c.chef, append(make([]byte, 8), remise(2)...)),
		msgCanal(DemRepondre, c.e, c.chef, bloc(tailleReponses)),
		msgCanal(DemPoserLien, c.e, c.chef, nil),
	} {
		chef.envoyer(t, m)
		if r := chef.lire(t); r[0] != EnrResultat {
			t.Errorf("%#02x : %x", m[33], r)
		}
	}
	// Mal formé : refusé, sans rien fermer.
	for typ := byte(DemChangerCanal); typ <= DemPoserLien; typ++ {
		chef.envoyer(t, msgCanal(typ, c.e, c.chef, []byte{99}))
		if r := chef.lire(t); !bytes.Equal(r, EnrRefusDe([16]byte{}, RefusRequete)) {
			t.Errorf("%#02x : %x", typ, r)
		}
	}
}

// Une messagerie.db au schéma 6, sans table de canaux, s'ouvre, garde ses lignes et reçoit les tables.
func TestBaseDAvantLesCanaux(t *testing.T) {
	chemin := t.TempDir() + "/messagerie.db"
	db, err := store.Ouvrir(chemin, 6, schemaBoites+schemaFichiers+schemaBase, schemaGroupes, schemaPointAdministre)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO boites(boite, v, cree, dernier, rang, trou, epoque) VALUES(zeroblob(16), zeroblob(32), 1, 1, 0, 0, 0)`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	if db, err = OuvrirBase(chemin); err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var n int
	if err := db.QueryRow(`SELECT count(*) FROM boites WHERE canal=0`).Scan(&n); err != nil || n != 1 {
		t.Fatal(n, err)
	}
}

// plein : canal de AbonnesMax membres, chacun avec ses réponses ; rend les empreintes des abonnés ajoutés.
func plein(bm *testing.B) (*canalTest, [][32]byte) {
	c := nouveauCanalSur(bm, nouveauBanc(bm))
	js := make([][32]byte, AbonnesMax-2)
	if err := c.b.s.tx(func(tx *store.Tx) error {
		for i := range js {
			js[i] = alea32()
			l := lecteur(js[i])
			if err := ajouterMembre(tx, etat{id: c.id}, pose{l: l, fiche: bloc(tailleFicheCanal), remise: remise(1)}, 0); err != nil {
				return err
			}
			if _, err := tx.Exec(`UPDATE abonnes SET marque=?, reponses=? WHERE l=?`, i+1, bloc(tailleReponses), l[:]); err != nil {
				return err
			}
		}
		_, err := tx.Exec(`UPDATE canaux SET marque=?`, len(js))
		return err
	}); err != nil {
		bm.Fatal(err)
	}
	return c, js
}

// BenchmarkCanal : chaque demande, sur un canal plein.
func BenchmarkCanal(bm *testing.B) {
	c, js := plein(bm)
	s, chef := c.b.s, c.au(c.chef)
	lot := append(binary.BigEndian.AppendUint64(nil, 1), 48)
	for _, j := range js[:48] {
		lot = append(lot, corpsPose(j, false, false, 1)...)
	}
	lire := func(j [32]byte, quoi byte, apres []byte) func(int) error {
		return func(int) error { _, err := c.lire(j, quoi, apres...); return err }
	}
	numeros := map[int]uint32{}
	for _, x := range []struct {
		nom string
		f   func(i int) error
	}{
		{"changer", func(int) error { return c.changer(c.chef, false, nil) }},
		{"remettre-48", func(int) error {
			return s.RemettreCles(chef, append(binary.BigEndian.AppendUint64(nil, c.v), lot[8:]...))
		}},
		{"lire", lire(js[0], LireCanal, nil)},
		{"manquants", lire(c.chef, LireManquants, zero32)},
		{"suspendre-rendre", func(int) error {
			return errors.Join(s.SuspendreCanal(c.cles[0], alea32(), 1, texteScelle()), s.TrancherCanal(c.id, false))
		}},
		{"fiches", lire(c.chef, LireFiches, zero32)},
		{"remises", lire(c.chef, LireRemises, l32(js[0]))},
		{"reponses-debut", lire(c.chef, LireReponses, zero8)},
		{"reponses-rien", lire(c.chef, LireReponses, binary.BigEndian.AppendUint64(nil, EpoqueMax))},
		{"remise", func(i int) error {
			i %= len(js)
			numeros[i]++
			return s.PoserRemise(c.au(js[i]), append(make([]byte, 8), remise(1+numeros[i])...))
		}},
		{"repondre", func(i int) error { return s.Repondre(c.au(js[i%len(js)]), bloc(tailleReponses)) }},
		{"lien", func(int) error { return c.poserLien(c.chef, 0) }},
		{"ouvrir-lien", func(int) error { _, err := s.OuvrirLien(c.lien[:]); return err }},
		{"demander-refuser", func(i int) error {
			j := alea32()
			if err := c.demander(j); err != nil {
				return err
			}
			return s.RefuserDemande(chef, l32(j))
		}},
	} {
		bm.Run(x.nom, func(bm *testing.B) {
			i := 0
			for bm.Loop() {
				if err := x.f(i); err != nil {
					bm.Fatal(err)
				}
				i++
			}
		})
	}
	bm.Run("quitter", func(bm *testing.B) {
		if bm.N > len(js) {
			bm.Skip("plus d'abonnés")
		}
		for range bm.N {
			if err := s.QuitterCanal(c.au(js[0]), nil); err != nil {
				bm.Fatal(err)
			}
			js = js[1:]
		}
	})
}

// Le serveur ne voit rien : les blocs du moteur (canal-v1.json) passent par toutes les demandes ; ni nom du canal, ni
// pseudo, ni clé, ni secret, ni jeton sur le disque.
func TestCanalLeServeurNeVoitRien(t *testing.T) {
	var v struct {
		Secret  string
		Scelles map[string]string
	}
	vecteurs(t, "canal-v1.json", &v)
	x := map[string][]byte{}
	for nom, h := range v.Scelles {
		x[nom] = unhex(t, h)
	}
	c := &canalTest{b: nouveauBanc(t), e: alea32(), chef: alea32(), membre: alea32(), lien: [32]byte(x["jeton_lien"]), n: 1, v: 1, cles: [][32]byte{alea32(), alea32()}}
	s, jetonChef, jetonEntree := c.b.s, []byte("jeton-du-createur"), []byte("jeton-du-demandeur")
	pose := func(j [32]byte, administre, colis byte) []byte {
		b := append(append(l32(j), administre|poseNouveau|colis*poseColis), x["fiche"]...)
		if b = append(b, x["remise"]...); colis == 1 {
			b = append(binary.BigEndian.AppendUint32(b, 1), x["colis"]...)
		}
		return b
	}
	changement := func(n uint64, p, jeton []byte) []byte {
		b := binary.BigEndian.AppendUint64(binary.BigEndian.AppendUint64(nil, n), 1)
		b = append(binary.BigEndian.AppendUint16(b, uint16(len(x["avis"]))), x["avis"]...)
		return append(append(append(append(append(b, 0, 1), p...), 1), c.cles[0][:]...), jeton...)
	}
	h := empreinteLien(c.lien)
	demande := append(append(append(bytes.Clone(c.lien[:]), l32(c.membre)...), x["demande"]...), jetonEntree...)
	for i, f := range []func() error{
		func() error {
			_, err := s.ChangerCanal(c.au(c.chef), changement(1, pose(c.chef, 1, 0), jetonChef))
			return err
		},
		func() error { return s.PoserLien(c.au(c.chef), append(append(h[:], 0, 0, 0, 0), x["accueil"]...)) },
		func() error { return s.DemanderEntree(demande) },
		func() error {
			_, err := s.ChangerCanal(c.au(c.chef), changement(2, pose(c.membre, 0, 1), nil))
			return err
		},
		func() error { return s.Repondre(c.au(c.membre), x["reponses"]) },
	} {
		if err := f(); err != nil {
			t.Fatal(i, err)
		}
	}
	var chemin string
	if err := c.b.db.QueryRow(`SELECT file FROM pragma_database_list WHERE name='main'`).Scan(&chemin); err != nil {
		t.Fatal(err)
	}
	var disque []byte
	for _, suffixe := range []string{"", "-wal"} {
		b, err := os.ReadFile(chemin + suffixe)
		if err != nil {
			t.Fatal(err)
		}
		disque = append(disque, b...)
	}
	if !bytes.Contains(disque, x["colis"]) {
		t.Fatal("colis introuvable : le balayage ne prouve rien")
	}
	for quoi, y := range map[string][]byte{"nom du canal": []byte("Club de lecture"), "pseudo": []byte("membre2"), "secret": unhex(t, v.Secret),
		"clé du canal": x["k"], "secret des administrateurs": x["a"], "écriture": c.e[:], "jeton d'un membre": c.membre[:], "jeton du chef": c.chef[:],
		"jeton du lien": c.lien[:], "jeton de création": jetonChef, "jeton d'entrée": jetonEntree} {
		for _, forme := range [][]byte{y, []byte(hex.EncodeToString(y)), []byte(base64.RawStdEncoding.EncodeToString(y)), []byte(base64.RawURLEncoding.EncodeToString(y))} {
			if bytes.Contains(disque, forme) {
				t.Error("sur le disque du serveur :", quoi)
			}
		}
	}
}
