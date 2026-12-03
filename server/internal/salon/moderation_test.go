package salon

import (
	"errors"
	"testing"
	"testing/synctest"

	"github.com/skoow/shhdrop/server/internal/share"
)

// D42-77 : destruction par l'administration (lien collé ou salon signalé) : 0x05 raison 8
// (RaisonModere) chez tous les membres connectés, puis 1000 ; tout est effacé comme une
// destruction par le créateur ; une pierre tombale est posée pour ce seul salon (Modere vrai),
// jamais pour un autre salon ni pour un salon détruit par son créateur.
func TestModerationSalon(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c, signale, createur, autre := b.creer(t, 4), b.creer(t, 4), b.creer(t, 4), b.creer(t, 4)
		e0, g := b.entrerMembre(t, c, true)
		ea := b.entrer(t, c, false)
		s := g.salon
		l0, la := b.connecter(e0.Jeton, e0.Seq), b.connecter(ea.Jeton, ea.Seq)
		synctest.Wait()
		if b.m.Modere(c.acces) || b.m.Modere(aleatoire()) {
			t.Fatal("modéré avant toute destruction")
		}
		complet, err := b.m.DetruireAdmin(c.acces)
		if err != nil || !complet {
			t.Fatalf("DetruireAdmin : complet=%v, %v", complet, err)
		}
		finRecue(t, "créateur", l0, RaisonModere)
		finRecue(t, "invité", la, RaisonModere)
		b.toutEfface(t, s, nil, e0.Jeton, ea.Jeton)
		if _, err := b.m.Meta(c.acces); !errors.Is(err, ErrNotFound) {
			t.Fatal("Meta :", err)
		}
		if !b.m.Modere(c.acces) {
			t.Fatal("pierre tombale absente")
		}
		// Salon signalé détruit par sa ref (identifiant interne) : même pierre tombale.
		var id string
		if err := b.db.QueryRow(`SELECT id FROM salons WHERE access_v=?`, share.Verifier(signale.acces)).Scan(&id); err != nil {
			t.Fatal(err)
		}
		if _, err := b.m.DetruireAdminID(id); err != nil {
			t.Fatal(err)
		}
		if !b.m.Modere(signale.acces) {
			t.Fatal("salon signalé : pierre tombale absente")
		}
		// Destruction par le créateur : aucune pierre tombale (message ordinaire).
		if err := b.m.Detruire(createur.gestion, nil); err != nil {
			t.Fatal(err)
		}
		if b.m.Modere(createur.acces) || b.m.Modere(autre.acces) || b.m.Modere(c.gestion) || b.m.Modere(aleatoire()) {
			t.Fatal("pierre tombale d'un salon non modéré (oracle)")
		}
		// Lien inconnu : rien n'est posé, ErrNotFound.
		if _, err := b.m.DetruireAdmin(aleatoire()); !errors.Is(err, ErrNotFound) {
			t.Fatal(err)
		}
		var n int
		if err := b.db.QueryRow(`SELECT count(*) FROM moderations`).Scan(&n); err != nil || n != 2 {
			t.Fatal("pierres tombales :", n, err)
		}
	})
}
