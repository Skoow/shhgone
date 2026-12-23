package salon

import (
	"slices"
	"testing"
)

// « Retirer pour tous » efface vraiment (décision du propriétaire du 6 décembre : un message
// retiré ne doit plus être nulle part) : l'auteur retire le message (0x02) et ses modifications
// (0x02, journal.ts apresRetrait côté site) ; le serveur vérifie l'auteur, écrase les
// emplacements (octets d'origine introuvables sous le dossier du serveur, base comprise), efface
// la pièce liée (fichier et ligne), et un absent ne reçoit jamais ces trames. La réaction d'un
// autre et la trame de retrait restent (elles ne portent pas le contenu du message).
func TestRetraitEffaceTout(t *testing.T) {
	b := nouveauBanc(t, 200)
	c := b.creer(t, 4)
	_, g := b.entrerMembre(t, c, true)
	_, r := b.entrerMembre(t, c, false)
	b.entrerMembre(t, c, false) // absent : ne se connecte qu'après
	s := g.salon
	piece := b.pretePiece(t, g, 1, false)
	msg := b.lier(t, g, dCinqMinutes, piece)
	modif := b.recevoir(t, g, trameD(dCinqMinutes, 2))
	reac := b.recevoir(t, r, trameD(dCinqMinutes, 3))
	retrait := b.recevoir(t, g, trameD(dCinqMinutes, 4))
	var bruts [][][]byte
	var empl []uint32
	for _, seq := range []uint64{msg, modif} {
		e, _ := entreeDe(s, seq)
		empl = append(empl, e.emplacement)
		bruts = append(bruts, tranches(brutEmplacement(t, s, e.emplacement)))
	}

	// Un autre siège ne retire rien (ni la trame de l'auteur, ni sa pièce).
	for _, seq := range []uint64{msg, modif} {
		if err := b.m.Retirer(r, seq); err != nil {
			t.Fatal(err)
		}
	}
	b.m.Tick()
	if !servie(t, s, msg) || !servie(t, s, modif) {
		t.Fatal("trame retirée par un autre que son auteur")
	}
	if f, l := b.surDisque(t, piece); !f || !l {
		t.Fatal("pièce effacée par un autre que son auteur")
	}

	for _, seq := range []uint64{msg, modif} {
		if err := b.m.Retirer(g, seq); err != nil {
			t.Fatal(err)
		}
	}
	b.m.Tick()
	for i, seq := range []uint64{msg, modif} {
		if servie(t, s, seq) || !effaceeSurDisque(t, s, seq, empl[i]) {
			t.Fatal("trame retirée encore servie ou lisible :", seq)
		}
		for _, x := range bruts[i] {
			if p := fichiersContiennent(t, b.dir, x); p != "" {
				t.Fatal("octets d'origine encore sur le disque :", seq, p)
			}
		}
	}
	if f, l := b.surDisque(t, piece); f || l {
		t.Fatalf("pièce gardée : fichier=%v ligne=%v", f, l)
	}
	// L'absent rattrape : ni le message ni sa modification, la réaction et le retrait oui.
	got := stockes(t, s, 0)
	if slices.Contains(got, msg) || slices.Contains(got, modif) || !slices.Contains(got, reac) || !slices.Contains(got, retrait) {
		t.Fatal("rattrapage de l'absent :", got)
	}
}
