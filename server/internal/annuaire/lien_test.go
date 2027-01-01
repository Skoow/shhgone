package annuaire

import (
	"bytes"
	"errors"
	"strings"
	"testing"
	"time"
)

func (b *banc) poserLien(t testing.TB, e Ecriture, n byte) {
	t.Helper()
	if err := b.a.PoserLien(Boite(e.SBoite), e.SBoite, [32]byte{n}, blocDe(e, n)); err != nil {
		t.Fatal(err)
	}
}

// Bloc scellé d'un lien, reconnaissable : le serveur n'en lit rien.
func blocDe(e Ecriture, n byte) (b [TailleBloc]byte) {
	b[0], b[1], b[TailleBloc-1] = e.SBoite[0], e.SBoite[1], n
	return b
}

// Un lien ouvre une boîte introuvable une seule fois, 24 h au moins et 25 h au plus ; le même refus ensuite, jeton
// dépensé. Le serveur n'en garde que l'empreinte.
func TestLien(t *testing.T) {
	b := nouveauBanc(t)
	_, bob, _ := b.inscrit(t, "bob", Introuvable, 9)
	_, lea, _ := b.inscrit(t, "lea", Introuvable, 9)
	j := b.jetonsDe(t, b.compte(t, "moi"), Demande, 20)
	ouvre := func(quoi string, e Ecriture, n byte, attendu bool) {
		t.Helper()
		f, err := b.a.OuvrirLien([32]byte{n}, j[0])
		if err != nil || (f != nil) != attendu {
			t.Fatal(quoi, f, err)
		}
		if bloc := blocDe(e, n); attendu && (f.Boite != Boite(e.SBoite) || !bytes.Equal(f.Bloc, bloc[:]) || f.KP == nil) {
			t.Fatal(quoi, "bloc, boîte ou clé d'un autre")
		}
		j = j[1:]
	}
	ouvre("jamais posé", bob, 1, false)
	b.poserLien(t, bob, 1)
	b.poserLien(t, bob, 2)
	if b.compter(t, `SELECT count(*) FROM annuaire_liens WHERE e=?`, make([]byte, 32)) != 0 ||
		b.compter(t, `SELECT count(*) FROM annuaire_liens WHERE hex(e) LIKE '01000000%'`) != 0 {
		t.Fatal("jeton gardé tel quel")
	}
	// Le même jeton posé par une autre boîte ne change rien au lien.
	b.poserLien(t, lea, 1)
	ouvre("première personne", bob, 1, true)
	ouvre("deuxième personne", bob, 1, false)
	b.clk.Add(24*time.Hour - time.Second)
	b.jetonsNeufs(t, &j)
	ouvre("juste avant 24 h", bob, 2, true)
	b.poserLien(t, bob, 3)
	b.clk.Add(25 * time.Hour)
	b.jetonsNeufs(t, &j)
	ouvre("après 25 h", bob, 3, false)

	if err := b.a.PoserLien(Boite(bob.SBoite), lea.SBoite, [32]byte{4}, blocDe(lea, 4)); !errors.Is(err, ErrPreuve) {
		t.Fatal("secret d'une autre boîte :", err)
	}
	b.poserLien(t, Ecriture{SBoite: [32]byte{9}}, 4)
	if err := b.a.Purger(); err != nil {
		t.Fatal(err)
	}
	if n := b.compter(t, `SELECT count(*) FROM annuaire_liens`); n != 0 {
		t.Fatal(n, "liens échus ou d'une boîte inconnue gardés")
	}
}

// Jetons du jour, après un saut d'horloge.
func (b *banc) jetonsNeufs(t *testing.T, j *[][]byte) {
	t.Helper()
	*j = b.jetonsDe(t, b.compte(t, nom("jour", int(b.clk.Now().Unix()/jourS%100))), Demande, 5)
}

// Au plus LiensParBoite à la fois : le plus ancien s'efface. Le même posé deux fois (réponse perdue) ne compte qu'une
// fois.
func TestLiensBornes(t *testing.T) {
	b := nouveauBanc(t)
	_, bob, _ := b.inscrit(t, "bob", Introuvable, 9)
	for n := range byte(LiensParBoite + 1) {
		b.poserLien(t, bob, n)
		b.poserLien(t, bob, n)
		b.clk.Add(time.Hour)
	}
	if n := b.compter(t, `SELECT count(*) FROM annuaire_liens`); n != LiensParBoite {
		t.Fatal(n, "liens")
	}
	j := b.jetonsDe(t, b.compte(t, "moi"), Demande, 2)
	for n, attendu := range []bool{false, true} {
		if f, err := b.a.OuvrirLien([32]byte{byte(n)}, j[n]); err != nil || (f != nil) != attendu {
			t.Fatal(n, f, err)
		}
	}
}

// La fin du dernier lien encore valable, et de celui-là seul ; coupés, aucun ne s'ouvre plus. Ceux d'une autre boîte
// restent.
func TestEtatLien(t *testing.T) {
	b := nouveauBanc(t)
	_, bob, _ := b.inscrit(t, "bob", Introuvable, 9)
	_, lea, _ := b.inscrit(t, "lea", Introuvable, 9)
	j := b.jetonsDe(t, b.compte(t, "moi"), Demande, 4)
	etat := func(e Ecriture, couper, attendu bool) {
		t.Helper()
		fin, err := b.a.EtatLien(Boite(e.SBoite), e.SBoite, couper)
		reste := fin - b.clk.Now().Unix()
		if err != nil || (fin != 0) != attendu || attendu && (reste < 24*3600 || reste >= 25*3600) {
			t.Fatal(fin, reste, err)
		}
	}
	ouvre := func(n byte, attendu bool) {
		t.Helper()
		f, err := b.a.OuvrirLien([32]byte{n}, j[0])
		if j = j[1:]; err != nil || (f != nil) != attendu {
			t.Fatal(n, f, err)
		}
	}
	etat(bob, false, false)
	b.poserLien(t, bob, 1)
	b.poserLien(t, lea, 2)
	etat(bob, false, true)
	ouvre(1, true)
	etat(bob, false, false)
	b.poserLien(t, bob, 3)
	b.poserLien(t, bob, 4)
	if _, err := b.a.EtatLien(Boite(bob.SBoite), lea.SBoite, true); !errors.Is(err, ErrPreuve) {
		t.Fatal("secret d'une autre boîte :", err)
	}
	etat(bob, false, true)
	etat(bob, true, false)
	etat(Ecriture{SBoite: [32]byte{9}}, true, false)
	ouvre(3, false)
	ouvre(4, false)
	ouvre(2, true)
	b.poserLien(t, bob, 5)
	b.clk.Add(25 * time.Hour)
	etat(bob, false, false)
}

// Écriture ratée à l'ouverture : le lien et le jeton valent encore.
func TestLienRenduSiEcritureRatee(t *testing.T) {
	b := nouveauBanc(t)
	_, bob, _ := b.inscrit(t, "bob", Introuvable, 2)
	j := b.jetonsDe(t, b.compte(t, "moi"), Demande, 1)
	b.poserLien(t, bob, 1)
	ouvre := func() (*Fiche, error) {
		return b.a.OuvrirLien([32]byte{1}, j[0])
	}
	if _, err := b.db.Exec(`CREATE TRIGGER panne BEFORE INSERT ON kp_pris BEGIN SELECT RAISE(ABORT, 'panne'); END`); err != nil {
		t.Fatal(err)
	}
	if f, err := ouvre(); err == nil || errors.Is(err, ErrJeton) {
		t.Fatal(f, err)
	}
	if _, err := b.db.Exec(`DROP TRIGGER panne`); err != nil {
		t.Fatal(err)
	}
	if f, err := ouvre(); err != nil || f == nil {
		t.Fatal(f, err)
	}
}

// Identité supprimée : ses liens partent tout de suite. La purge suit l'index.
func TestLiensEffaces(t *testing.T) {
	b := nouveauBanc(t)
	h, e, _ := b.inscrit(t, "bob", Introuvable, 2)
	b.poserLien(t, e, 1)
	if err := b.a.EffacerEntree(b.courante(h)); err != nil {
		t.Fatal(err)
	}
	if n := b.compter(t, `SELECT count(*) FROM annuaire_liens`); n != 0 {
		t.Fatal(n, "liens gardés")
	}
	if p := plan(t, b.db, sqlLiensEchus, 0); !strings.Contains(p, "annuaire_liens_fin (fin<?)") {
		t.Fatal(p)
	}
}

// BenchmarkEtatLien : POST /api/requests/{boite}/links sans la pile HTTP, boîte à LiensParBoite.
func BenchmarkEtatLien(bm *testing.B) {
	b := nouveauBanc(bm)
	_, e, _ := b.inscrit(bm, "lea", Introuvable, 1)
	for n := range byte(LiensParBoite) {
		b.poserLien(bm, e, n)
	}
	for bm.Loop() {
		if fin, err := b.a.EtatLien(Boite(e.SBoite), e.SBoite, false); err != nil || fin == 0 {
			bm.Fatal(fin, err)
		}
	}
}

// BenchmarkPoserLien : POST /api/requests/{boite}/link sans la pile HTTP, boîte déjà à LiensParBoite.
func BenchmarkPoserLien(bm *testing.B) {
	b := nouveauBanc(bm)
	_, e, _ := b.inscrit(bm, "lea", Introuvable, 1)
	for n := range byte(LiensParBoite) {
		b.poserLien(bm, e, n)
	}
	bm.ResetTimer()
	for i := range bm.N {
		if err := b.a.PoserLien(Boite(e.SBoite), e.SBoite, [32]byte{1, byte(i), byte(i >> 8), byte(i >> 16)}, blocDe(e, 1)); err != nil {
			bm.Fatal(err)
		}
	}
}

// BenchmarkOuvrirLien : POST /api/links sans la pile HTTP, KeyPackage de dernier recours.
func BenchmarkOuvrirLien(bm *testing.B) {
	b := nouveauBanc(bm)
	_, e, _ := b.inscrit(bm, "lea", Introuvable, 1)
	j := b.jetonsDe(bm, b.compte(bm, "moi"), Demande, 20)
	n := 0
	for bm.Loop() {
		bm.StopTimer()
		b.poserLien(bm, e, byte(n))
		if _, err := b.db.Exec(`DELETE FROM annuaire_depenses`); err != nil {
			bm.Fatal(err)
		}
		bm.StartTimer()
		if f, err := b.a.OuvrirLien([32]byte{byte(n)}, j[n%len(j)]); err != nil || f == nil {
			bm.Fatal(f, err)
		}
		n++
	}
}
