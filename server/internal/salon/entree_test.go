package salon

import (
	"bytes"
	"encoding/binary"
	"errors"
	"testing"
	"testing/synctest"

	"github.com/skoow/shhdrop/server/internal/share"
)

// Salon à entrée libre (entree.go ; conception 2026-12-08 §7.4).

func blobDesc(o byte) []byte { return bytes.Repeat([]byte{o}, TailleDescription) }

func cleRetourT(o byte) []byte { return bytes.Repeat([]byte{o}, TailleCleRetour) }

func colisT(o byte) []byte { return bytes.Repeat([]byte{o}, TailleColis) }

func dernierSeqDe(s *salon) uint64 {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.seq
}

// Dépôt et lecture : aucune au départ (no_description) ; taille fausse refusée ; R_d au-delà
// du dernier rang ou plus petit que le gardé : ErrStale (égal : accepté) ; le plus grand gagne ; 0x12
// diffusé avec R_d.
func TestDescriptionDepot(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c := b.creer(t, 4)
		_, g := b.entrerMembre(t, c, true)
		ea, a := b.entrerMembre(t, c, false)
		la := b.connecter(ea.Jeton, ea.Seq)
		synctest.Wait()
		if _, _, err := b.m.Description(a); !errors.Is(err, ErrSansDescription) {
			t.Fatal("aucune description :", err)
		}
		if err := b.m.DeposerDescription(g, 1, blobDesc(1)[1:]); !errors.Is(err, ErrBadRequest) {
			t.Fatal("taille fausse :", err)
		}
		seq := dernierSeqDe(g.salon)
		if err := b.m.DeposerDescription(g, seq+1, blobDesc(1)); !errors.Is(err, ErrStale) {
			t.Fatal("R_d au-delà du dernier rang :", err)
		}
		if err := b.m.DeposerDescription(g, seq-1, blobDesc(1)); err != nil {
			t.Fatal(err)
		}
		if err := b.m.DeposerDescription(a, seq-2, blobDesc(2)); !errors.Is(err, ErrStale) {
			t.Fatal("R_d périmé :", err)
		}
		// Même R_d (même époque) : remplacée, carnet à jour (profil publié après le dépôt, D42-113).
		if err := b.m.DeposerDescription(a, seq-1, blobDesc(2)); err != nil {
			t.Fatal("même R_d :", err)
		}
		if rd, d, _ := b.m.Description(g); rd != seq-1 || !bytes.Equal(d, blobDesc(2)) {
			t.Fatal("même R_d non remplacée")
		}
		if err := b.m.DeposerDescription(a, seq, blobDesc(3)); err != nil {
			t.Fatal(err)
		}
		if err := b.m.DeposerDescription(g, seq-1, blobDesc(1)); !errors.Is(err, ErrStale) {
			t.Fatal("R_d plus petit après un plus grand :", err)
		}
		rd, d, err := b.m.Description(g)
		if err != nil || rd != seq || !bytes.Equal(d, blobDesc(3)) {
			t.Fatal("lecture :", rd, err)
		}
		d[0] ^= 1 // copie : l'état gardé ne change pas
		if _, d2, _ := b.m.Description(g); !bytes.Equal(d2, blobDesc(3)) {
			t.Fatal("la lecture rend l'état lui-même")
		}
		synctest.Wait()
		l := de(la, 0x12)
		if len(l) != 3 || binary.BigEndian.Uint64(l[2].corps) != seq {
			t.Fatalf("0x12 : %v", l)
		}
		finir(t, la)
	})
}

// Cadence : 5 dépôts d'un coup, le sixième attend (description et clé de retour ensemble).
func TestDepotCadence(t *testing.T) {
	b := nouveauBanc(t, 200)
	c := b.creer(t, 4)
	_, g := b.entrerMembre(t, c, true)
	_, a := b.entrerMembre(t, c, false)
	for range 2 {
		b.entrerMembre(t, c, false)
	}
	seq := dernierSeqDe(g.salon)
	for i := range 5 {
		var err error
		if i%2 == 0 {
			err = b.m.DeposerCleRetour(g, cleRetourT(1))
		} else {
			err = b.m.DeposerDescription(g, seq-4+uint64(i), blobDesc(1))
		}
		if err != nil {
			t.Fatal(i, err)
		}
	}
	var at *Attente
	if err := b.m.DeposerCleRetour(g, cleRetourT(1)); !errors.As(err, &at) {
		t.Fatal("sixième dépôt :", err)
	}
	if err := b.m.DeposerCleRetour(a, cleRetourT(1)); err != nil {
		t.Fatal("autre siège :", err)
	}
	b.h.avancer(at.Retry)
	if err := b.m.DeposerCleRetour(g, cleRetourT(1)); err != nil {
		t.Fatal("après l'attente :", err)
	}
	if err := b.m.DeposerCleRetour(g, cleRetourT(1)); !errors.As(err, &at) {
		t.Fatal("un seul dépôt rendu :", err)
	}
}

// Plancher des trames : dans un salon v4, un nouvel arrivant est servi depuis R_d (il voit les
// Commits passés depuis la description) ; sans description (v3), depuis son annonce.
func TestPlancherDescription(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c := b.creer(t, 6)
		_, g := b.entrerMembre(t, c, true)
		rD := b.recevoir(t, g, trameD(0, 1))
		b.recevoir(t, g, trameD(0, 2))
		b.recevoir(t, g, trameD(dDesLu, 3)) // règle 1 : lecteurs attendus rangés
		// v3 : depuis l'annonce.
		e1 := b.entrer(t, c, false)
		l1 := b.connecter(e1.Jeton, 0)
		synctest.Wait()
		if l := de(l1, 0x0D); len(l) == 0 || l[0].seq != e1.Seq {
			t.Fatalf("v3, 0x0D : %v", l)
		}
		if len(de(l1, 0x01)) != 0 {
			t.Fatal("v3 : trames d'avant l'arrivée servies")
		}
		if err := b.m.DeposerDescription(g, rD, blobDesc(1)); err != nil {
			t.Fatal(err)
		}
		e2 := b.entrer(t, c, false)
		l2 := b.connecter(e2.Jeton, 0)
		synctest.Wait()
		if l := de(l2, 0x0D); len(l) == 0 || l[0].seq != rD {
			t.Fatalf("v4, 0x0D : %v", l)
		}
		if tr := de(l2, 0x01); len(tr) != 2 {
			t.Fatalf("v4 : trames depuis R_d : %d", len(tr))
		}
		// Un arrivant n'est jamais lecteur attendu d'un message d'avant son arrivée (règle
		// 1 à 3), même servi depuis R_d : rien n'attend sa lecture pour s'effacer.
		g.salon.mu.Lock()
		for _, e := range g.salon.index {
			if e.seq < e2.Seq && e.attendus&bitSiege(e2.Siege) != 0 {
				t.Errorf("trame %d : l'arrivant %d attendu", e.seq, e2.Siege)
			}
		}
		g.salon.mu.Unlock()
		finir(t, l1, l2)
	})
}

// Clés de retour, exclusion avec description et colis : l'exclu est refusé partout (403), le
// restant reçoit son colis, la description est celle du nouveau groupe, une description de
// l'ancien groupe ne la remplace jamais, les colis d'une rotation sans description sont oubliés.
func TestExclusionEntreeLibre(t *testing.T) {
	b := nouveauBanc(t, 200)
	c := b.creer(t, 6)
	_, g := b.entrerMembre(t, c, true)
	ea, a := b.entrerMembre(t, c, false)
	ex, x := b.entrerMembre(t, c, false)
	ez, z := b.entrerMembre(t, c, false)
	for _, mb := range []Membre{g, a, x} {
		if err := b.m.DeposerCleRetour(mb, cleRetourT(mb.siege+1)); err != nil {
			t.Fatal(err)
		}
	}
	if err := b.m.DeposerCleRetour(a, cleRetourT(1)[1:]); !errors.Is(err, ErrBadRequest) {
		t.Fatal("taille fausse :", err)
	}
	l, err := b.m.ClesRetour(share.Verifier(c.gestion))
	if err != nil || len(l) != 3 || l[1].Siege != ea.Siege || l[1].Nonce != ea.Nonce || !bytes.Equal(l[1].Cle, cleRetourT(ea.Siege+1)) {
		t.Fatal("clés de retour :", l, err)
	}
	if _, err := b.m.ClesRetour(share.Verifier(c.acces)); !errors.Is(err, ErrNotFound) {
		t.Fatal("clés de retour sans J_gestion :", err)
	}
	seq := dernierSeqDe(g.salon)
	if err := b.m.DeposerDescription(a, seq, blobDesc(1)); err != nil {
		t.Fatal(err)
	}
	n := invitation(c)
	req := reqExclure(c, n, siegeP(ex.Siege), &ex.Nonce, 1)
	req.Description, req.RD = blobDesc(9), seq
	// Colis pour l'exclu, ou sans description : requête refusée, rien de changé.
	mauvais := req
	mauvais.Colis = []Colis{{Siege: ex.Siege, Nonce: ex.Nonce, Blob: colisT(1)}}
	if err := b.m.Exclure(mauvais); !errors.Is(err, ErrBadRequest) {
		t.Fatal("colis de l'exclu :", err)
	}
	mauvais = reqExclure(c, n, siegeP(ex.Siege), &ex.Nonce, 1)
	mauvais.Colis = []Colis{{Siege: ea.Siege, Nonce: ea.Nonce, Blob: colisT(1)}}
	if err := b.m.Exclure(mauvais); !errors.Is(err, ErrBadRequest) {
		t.Fatal("colis sans description :", err)
	}
	mauvais = req
	mauvais.Colis = []Colis{{Siege: ea.Siege, Nonce: ea.Nonce, Blob: colisT(1)[1:]}}
	if err := b.m.Exclure(mauvais); !errors.Is(err, ErrBadRequest) {
		t.Fatal("colis de taille fausse :", err)
	}
	req.Colis = []Colis{
		{Siege: ea.Siege, Nonce: ea.Nonce, Blob: colisT(7)},
		{Siege: ez.Siege, Nonce: [16]byte{1}, Blob: colisT(8)}, // autre titulaire : ignoré
	}
	if err := b.m.Exclure(req); err != nil {
		t.Fatal(err)
	}
	for nom, err := range map[string]error{
		"description": func() error { _, _, e := b.m.Description(x); return e }(),
		"colis":       func() error { _, e := b.m.ColisDe(x); return e }(),
		"dépôt":       b.m.DeposerDescription(x, seq+5, blobDesc(1)),
		"clé":         b.m.DeposerCleRetour(x, cleRetourT(1)),
	} {
		if !errors.Is(err, ErrExcluded) {
			t.Errorf("exclu, %s : %v", nom, err)
		}
	}
	if k, err := b.m.ColisDe(a); err != nil || !bytes.Equal(k, colisT(7)) {
		t.Fatal("colis du restant :", err)
	}
	if _, err := b.m.ColisDe(z); !errors.Is(err, ErrSansColis) {
		t.Fatal("colis d'un autre titulaire :", err)
	}
	rot := exclusions(g.salon)[0].seq
	rd, d, err := b.m.Description(a)
	if err != nil || rd != seq || !bytes.Equal(d, blobDesc(9)) {
		t.Fatal("description du nouveau groupe :", rd, err)
	}
	// Nouvel arrivant : jamais servi avant la rotation, même avec un R_d plus ancien qu'elle.
	if p := g.salon.plancherTramesLocked(dernierSeqDe(g.salon) + 1); p != rot {
		t.Fatal("plancher après la rotation :", p, rot)
	}
	// Description de l'ancien groupe (R_d ≤ rang du 0x09) : refusée.
	if err := b.m.DeposerDescription(z, rot, blobDesc(4)); !errors.Is(err, ErrStale) {
		t.Fatal("description de l'ancien groupe :", err)
	}
	b.recevoir(t, a, trameD(0, 1))
	if err := b.m.DeposerDescription(a, dernierSeqDe(g.salon), blobDesc(5)); err != nil {
		t.Fatal("description du nouveau groupe :", err)
	}
	// Puis servi depuis la description courante.
	if p := g.salon.plancherTramesLocked(dernierSeqDe(g.salon) + 1); p != dernierSeqDe(g.salon) {
		t.Fatal("plancher avant la rotation :", p, rot)
	}
	// Rotation sans description (ancien client) : description et colis oubliés.
	if err := b.m.Exclure(reqExclure(c, invitation(c), nil, nil, 2)); err != nil {
		t.Fatal(err)
	}
	if _, _, err := b.m.Description(a); !errors.Is(err, ErrSansDescription) {
		t.Fatal("description après une rotation v3 :", err)
	}
	if _, err := b.m.ColisDe(a); !errors.Is(err, ErrSansColis) {
		t.Fatal("colis après une rotation v3 :", err)
	}
}

// Formes et borne d'une exclusion : deux colis pour un siège refusés ; un R_d au-delà du dernier
// rang est ramené au rang de la rotation, sinon plus aucun dépôt ne passerait.
func TestExclusionColisEtRd(t *testing.T) {
	b := nouveauBanc(t, 200)
	c := b.creer(t, 4)
	_, g := b.entrerMembre(t, c, true)
	ea, _ := b.entrerMembre(t, c, false)
	req := reqExclure(c, invitation(c), nil, nil, 1)
	req.Description, req.RD = blobDesc(1), 1<<40
	colis := Colis{Siege: ea.Siege, Nonce: ea.Nonce, Blob: colisT(7)}
	req.Colis = []Colis{colis, colis}
	if err := b.m.Exclure(req); !errors.Is(err, ErrBadRequest) {
		t.Fatal("deux colis pour un siège :", err)
	}
	req.Colis = req.Colis[:1]
	if err := b.m.Exclure(req); err != nil {
		t.Fatal(err)
	}
	if rd, _, err := b.m.Description(g); err != nil || rd != exclusions(g.salon)[0].seq {
		t.Fatal("R_d gardé :", rd, err)
	}
	b.recevoir(t, g, trameD(0, 1))
	if err := b.m.DeposerDescription(g, dernierSeqDe(g.salon), blobDesc(2)); err != nil {
		t.Fatal("dépôt suivant :", err)
	}
}

// Départ : clé de retour oubliée avec le siège ; fin du salon : description oubliée.
func TestEntreeOublieeAvecSiegeEtSalon(t *testing.T) {
	b := nouveauBanc(t, 200)
	c := b.creer(t, 4)
	_, g := b.entrerMembre(t, c, true)
	_, a := b.entrerMembre(t, c, false)
	if err := b.m.DeposerCleRetour(a, cleRetourT(1)); err != nil {
		t.Fatal(err)
	}
	if err := b.m.DeposerDescription(g, dernierSeqDe(g.salon), blobDesc(1)); err != nil {
		t.Fatal(err)
	}
	if err := b.m.Quitter(a); err != nil {
		t.Fatal(err)
	}
	if l, err := b.m.ClesRetour(share.Verifier(c.gestion)); err != nil || len(l) != 0 {
		t.Fatal("clé de retour d'un parti :", l, err)
	}
	s := g.salon
	if err := b.m.finir(s, RaisonDetruit); err != nil {
		t.Fatal(err)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.desc != nil || s.rD != 0 {
		t.Fatal("description gardée après la fin")
	}
}

// Plantage : description, R_d, clés de retour, colis et plancher des trames repris avec la
// ligne de reprise (chiffrés sous la clé de la conversation).
func TestEntreeReprise(t *testing.T) {
	b := nouveauBancReprise(t)
	c := b.creer(t, 4)
	e0, g := b.entrerMembre(t, c, true)
	ea, a := b.entrerMembre(t, c, false)
	ex, _ := b.entrerMembre(t, c, false)
	if err := b.m.DeposerCleRetour(a, cleRetourT(3)); err != nil {
		t.Fatal(err)
	}
	nv := invitation(c)
	req := reqExclure(c, nv, siegeP(ex.Siege), &ex.Nonce, 1)
	req.Description, req.RD = blobDesc(9), dernierSeqDe(g.salon)
	req.Colis = []Colis{{Siege: ea.Siege, Nonce: ea.Nonce, Blob: colisT(7)}}
	if err := b.m.Exclure(req); err != nil {
		t.Fatal(err)
	}
	b.recevoir(t, g, trameD(0, 1))
	rD := dernierSeqDe(g.salon)
	if err := b.m.DeposerDescription(g, rD, blobDesc(5)); err != nil {
		t.Fatal(err)
	}
	en, n := b.entrerMembre(t, nv, false) // servi depuis la description, avant son entrée
	trames := n.salon.sieges[en.Siege].trames
	if trames != rD {
		t.Fatal("plancher de l'arrivant :", trames, rD)
	}
	b.passe(t)
	b2 := b.planter(t)
	g2, a2 := b2.membreDe(t, e0), b2.membreDe(t, ea)
	if got := g2.salon.sieges[en.Siege].trames; got != trames {
		t.Fatal("plancher repris :", got, trames)
	}
	if r, d, err := b2.m.Description(g2); err != nil || r != rD || !bytes.Equal(d, blobDesc(5)) {
		t.Fatal("description reprise :", r, err)
	}
	if k, err := b2.m.ColisDe(a2); err != nil || !bytes.Equal(k, colisT(7)) {
		t.Fatal("colis repris :", err)
	}
	if l, err := b2.m.ClesRetour(share.Verifier(c.gestion)); err != nil || len(l) != 1 || !bytes.Equal(l[0].Cle, cleRetourT(3)) {
		t.Fatal("clés de retour reprises :", l, err)
	}
	// Une description de l'ancien groupe reste refusée après la reprise.
	if err := b2.m.DeposerDescription(a2, exclusions(g2.salon)[0].seq, blobDesc(4)); !errors.Is(err, ErrStale) {
		t.Fatal("description de l'ancien groupe après la reprise :", err)
	}
}
