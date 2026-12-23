package salon

import (
	"encoding/binary"
	"errors"
	"slices"
	"testing"
)

// Salons à 20 places (D42-102) : sièges 0 à 19, lecteurs attendus sur 32 bits (tête
// de reprise depuis la version 4) ; une ligne de version 3 (attendus sur 16 bits, salons d'avant la mise à jour) est
// reprise puis récrite en entier au format courant.

// 20 places : le créateur au siège 0, 19 invités aux sièges 1 à 19, le 20ᵉ invité refusé
// (ErrFull). Une trame de la règle 1 du siège 0 attend les 19 autres (bits 1 à 19), une du
// siège 19 les sièges 0 à 18 ; une lecture du siège 19 retire son bit. Index repris à
// l'identique après un plantage (bits au-delà de 15 compris).
func TestVingtSieges(t *testing.T) {
	if nbSieges != 20 || SalonPlacesMax != 20 {
		t.Fatal("nbSieges :", nbSieges, SalonPlacesMax)
	}
	b := nouveauBancReprise(t)
	c := b.creer(t, 20)
	e0, g := b.entrerMembre(t, c, true)
	mbs := []Membre{g}
	for i := 1; i < 20; i++ {
		e, mb := b.entrerMembre(t, c, false)
		if int(e.Siege) != i {
			t.Fatalf("invité %d : siège %d", i, e.Siege)
		}
		mbs = append(mbs, mb)
	}
	if _, err := b.m.Rejoindre(c.acces, c.preuve, nil, "", false); !errors.Is(err, ErrFull) {
		t.Fatal("21ᵉ personne :", err)
	}
	tous := uint32(1)<<20 - 1
	de0 := b.recevoir(t, g, trameD(dDesLu, 1))
	de19 := b.recevoir(t, mbs[19], trameD(dDesLu, 2))
	if e, _ := entreeDe(g.salon, de0); e.attendus != tous&^1 {
		t.Fatalf("attendus de la trame du siège 0 : %b", e.attendus)
	}
	if e, _ := entreeDe(g.salon, de19); e.attendus != tous&^(1<<19) || e.siege != 19 {
		t.Fatalf("attendus de la trame du siège 19 : %b (siège %d)", e.attendus, e.siege)
	}
	b.lu(t, mbs[19], de0)
	b.lu(t, mbs[17], de0)
	if e, _ := entreeDe(g.salon, de0); e.attendus != tous&^(1|1<<17|1<<19) {
		t.Fatalf("attendus après deux lectures : %b", e.attendus)
	}
	b.passe(t)
	s := g.salon
	s.mu.Lock()
	index := slices.Clone(s.index)
	s.mu.Unlock()
	b2 := b.planter(t)
	s2 := b2.membreDe(t, e0).salon
	if !slices.Equal(s2.index, index) || occupes(s2) != 20 {
		t.Fatal("index ou sièges repris différents :", occupes(s2))
	}
}

// Ligne de version 3 (binaire d'avant les 20 places : attendus sur 16 bits dans les blocs de
// l'index) : reprise à l'identique, puis récrite dans la version courante (tête et TOUS les blocs) à la
// première passe ; reprise encore à l'identique après un second plantage.
func TestRepriseLigneV3(t *testing.T) {
	b := nouveauBancReprise(t)
	c := b.creer(t, 4)
	e0, g := b.entrerMembre(t, c, true)
	_, a := b.entrerMembre(t, c, false)
	b.entrerMembre(t, c, false)
	var seqs []uint64
	for i := range blocIndex + 3 { // deux blocs de l'index
		seqs = append(seqs, b.recevoir(t, g, trameD(dDesLu, i)))
	}
	b.lu(t, a, seqs[1])
	b.passe(t)
	s := g.salon
	s.mu.Lock()
	index := slices.Clone(s.index)
	s.mu.Unlock()
	k := cleDe(s)
	// Ligne récrite au format de la version 3 : octet de version, entrées de 32 octets.
	var env, etat []byte
	if err := b.db.QueryRow(`SELECT cle, etat FROM salons_reprise WHERE salon_id=?`, s.id).Scan(&env, &etat); err != nil {
		t.Fatal(err)
	}
	clair, err := ouvrir(k[:], adEtat, s.id, etat)
	if err != nil || clair[0] != versionTete {
		t.Fatal("tête :", err)
	}
	// Tête d'avant la version 5 : sans siege.expires.
	sous(s, func() {
		clair = s.encoderTeteVLocked(versionTete3, binary.BigEndian.Uint64(clair[5:13]),
			binary.BigEndian.Uint32(clair[1:5]), int(binary.BigEndian.Uint32(clair[17:21])),
			int(binary.BigEndian.Uint32(clair[21:25])))
	})
	if etat, err = sceller(k[:], adEtat, s.id, clair); err != nil {
		t.Fatal(err)
	}
	if _, err := b.db.Exec(`UPDATE salons_reprise SET etat=? WHERE salon_id=?`, etat, s.id); err != nil {
		t.Fatal(err)
	}
	for n := range nbBlocs(len(index), blocIndex) {
		var d []byte
		if err := b.db.QueryRow(`SELECT donnees FROM salons_reprise_blocs WHERE salon_id=? AND genre=? AND n=?`,
			s.id, genreIndex, n).Scan(&d); err != nil {
			t.Fatal(err)
		}
		c4, err := ouvrir(k[:], adBloc, adBlocID(s.id, genreIndex, n), d)
		if err != nil || len(c4)%tailleEntree != 0 {
			t.Fatal("bloc :", n, err, len(c4))
		}
		var c3 []byte
		for o := 0; o < len(c4); o += tailleEntree {
			x := c4[o : o+tailleEntree]
			if x[16] != 0 || x[17] != 0 {
				t.Fatal("attendus au-delà du siège 15 dans un salon de 4 places")
			}
			c3 = append(append(c3, x[:16]...), x[18:]...)
		}
		if d, err = sceller(k[:], adBloc, adBlocID(s.id, genreIndex, n), c3); err != nil {
			t.Fatal(err)
		}
		if _, err := b.db.Exec(`UPDATE salons_reprise_blocs SET donnees=? WHERE salon_id=? AND genre=? AND n=?`,
			d, s.id, genreIndex, n); err != nil {
			t.Fatal(err)
		}
	}
	b2 := b.planter(t)
	s2 := b2.membreDe(t, e0).salon
	if !slices.Equal(s2.index, index) {
		t.Fatal("ligne v3 : index repris différent")
	}
	b2.passe(t)
	if err := b2.db.QueryRow(`SELECT etat FROM salons_reprise WHERE salon_id=?`, s.id).Scan(&etat); err != nil {
		t.Fatal(err)
	}
	if clair, err := ouvrir(k[:], adEtat, s.id, etat); err != nil || clair[0] != versionTete {
		t.Fatal("tête non récrite dans la version courante :", err)
	}
	for n := range nbBlocs(len(index), blocIndex) {
		var d []byte
		if err := b2.db.QueryRow(`SELECT donnees FROM salons_reprise_blocs WHERE salon_id=? AND genre=? AND n=?`,
			s.id, genreIndex, n).Scan(&d); err != nil {
			t.Fatal(err)
		}
		if c4, err := ouvrir(k[:], adBloc, adBlocID(s.id, genreIndex, n), d); err != nil || len(c4)%tailleEntree != 0 ||
			len(c4)/tailleEntree != min(blocIndex, len(index)-n*blocIndex) {
			t.Fatal("bloc non récrit dans la version courante :", n, err, len(c4))
		}
	}
	b3 := b2.planter(t)
	if s3 := b3.membreDe(t, e0).salon; !slices.Equal(s3.index, index) {
		t.Fatal("après la récriture : index repris différent")
	}
}
