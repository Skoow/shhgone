package salon

import (
	"encoding/binary"
	"testing"
	"testing/synctest"
)

// Le compteur des messages expirés sans lecture suit une reprise du siège par rejoindre (même
// personne, nouvelle identité : le créateur reprend le siège 0) : 0x11 à son accueil.
func TestExpiresSuitLaReprise(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := bancCompte(t, palierPro(), nil)
		c, err := b.creerPour(compteTest(1), 4, DureeSalonMaxHeures)
		if err != nil {
			t.Fatal(err)
		}
		e0, _ := b.entrerMembre(t, c, true)
		finir(t, b.connecter(e0.Jeton, 0)) // créateur connecté une fois, puis absent
		_, a := b.entrerMembre(t, c, false)
		b.recevoir(t, a, trameD(dCinqMinutes, 1))
		b.recevoir(t, a, trameD(dCinqMinutes, 2))
		b.h.avancer(VieMessageMax)
		b.m.Tick()
		r := b.entrer(t, c, true) // reprise du siège 0 par rejoindre
		l := b.connecter(r.Jeton, r.Seq)
		synctest.Wait()
		if n, ok := enrExpires(t, l); !ok || n != 2 {
			t.Fatal("0x11 après la reprise :", n, ok)
		}
		finir(t, l)
	})
}

// Ligne de version 4 (d'avant le compteur par siège) : les lecteurs attendus encore portés par
// les entrées effacées à 24 h deviennent le compteur siege.expires (0x11 au retour), puis
// sont remis à zéro ; la ligne est récrite en version 5 à la passe suivante.
func TestRepriseLigneV4Expires(t *testing.T) {
	synctest.Test(t, repriseLigneV4Expires)
}

func repriseLigneV4Expires(t *testing.T) {
	b := nouveauBancReprise(t)
	palier := func([16]byte) (Palier, error) { return *palierPro(), nil }
	b.cfg.Palier, b.m.cfg.Palier = palier, palier
	c, err := b.creerPour(compteTest(1), 4, DureeSalonMaxHeures) // 7 jours : vit après 24 h
	if err != nil {
		t.Fatal(err)
	}
	e0, g := b.entrerMembre(t, c, true)
	ea, a := b.entrerMembre(t, c, false)
	finir(t, b.connecter(ea.Jeton, 0)) // connecté une fois (siège gardé), puis absent
	s := g.salon
	s1 := b.recevoir(t, g, trameD(dCinqMinutes, 1))
	s2 := b.recevoir(t, g, trameD(dCinqMinutes, 2))
	b.h.avancer(VieMessageMax)
	b.m.Tick()
	sous(s, func() {
		x := s.sieges[a.siege]
		if x == nil || x.expires != 2 {
			t.Fatal("pré-condition : compteur du siège absent")
		}
		x.expires = 0 // la ligne v4 ne le porte pas : il vient des entrées
	})
	b.passe(t)
	k := cleDe(s)
	var etat []byte
	if err := b.db.QueryRow(`SELECT etat FROM salons_reprise WHERE salon_id=?`, s.id).Scan(&etat); err != nil {
		t.Fatal(err)
	}
	clair, err := ouvrir(k[:], adEtat, s.id, etat)
	if err != nil {
		t.Fatal(err)
	}
	sous(s, func() {
		clair = s.encoderTeteVLocked(versionTete4, binary.BigEndian.Uint64(clair[5:13]),
			binary.BigEndian.Uint32(clair[1:5]), int(binary.BigEndian.Uint32(clair[17:21])),
			int(binary.BigEndian.Uint32(clair[21:25])))
	})
	if etat, err = sceller(k[:], adEtat, s.id, clair); err != nil {
		t.Fatal(err)
	}
	if _, err := b.db.Exec(`UPDATE salons_reprise SET etat=? WHERE salon_id=?`, etat, s.id); err != nil {
		t.Fatal(err)
	}
	var d []byte
	if err := b.db.QueryRow(`SELECT donnees FROM salons_reprise_blocs WHERE salon_id=? AND genre=? AND n=0`,
		s.id, genreIndex).Scan(&d); err != nil {
		t.Fatal(err)
	}
	bloc, err := ouvrir(k[:], adBloc, adBlocID(s.id, genreIndex, 0), d)
	if err != nil {
		t.Fatal(err)
	}
	marquees := 0
	for o := 0; o < len(bloc); o += tailleEntree {
		seq := binary.BigEndian.Uint64(bloc[o:])
		if seq == s1 || seq == s2 { // effacées : bit de l'absent, comme l'écrivait la version 4
			binary.BigEndian.PutUint32(bloc[o+16:], bitSiege(a.siege))
			marquees++
		}
	}
	if marquees != 2 {
		t.Fatal("pré-condition : entrées effacées dans le bloc :", marquees)
	}
	if d, err = sceller(k[:], adBloc, adBlocID(s.id, genreIndex, 0), bloc); err != nil {
		t.Fatal(err)
	}
	if _, err := b.db.Exec(`UPDATE salons_reprise_blocs SET donnees=? WHERE salon_id=? AND genre=? AND n=0`,
		d, s.id, genreIndex); err != nil {
		t.Fatal(err)
	}
	b2 := b.planter(t)
	r := b2.membreDe(t, e0).salon
	sous(r, func() {
		if x := r.sieges[a.siege]; x == nil || x.expires != 2 {
			t.Fatal("ligne v4 : compteur d'expiration non repris")
		}
		for _, e := range r.index {
			if e.efface() && e.attendus != 0 {
				t.Fatal("ligne v4 : lecteurs gardés sur une entrée effacée :", e.seq)
			}
		}
	})
	b2.passe(t)
	if err := b2.db.QueryRow(`SELECT etat FROM salons_reprise WHERE salon_id=?`, s.id).Scan(&etat); err != nil {
		t.Fatal(err)
	}
	if clair, err := ouvrir(k[:], adEtat, s.id, etat); err != nil || clair[0] != versionTete {
		t.Fatal("tête non récrite en version 5 :", err)
	}
}
