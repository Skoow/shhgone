package annuaire

import (
	"errors"
	"sync"
	"testing"
)

// D42-278 : une clé d'identité n'est publiée que par une seule entrée, à qui la tient.

// copie : l'entrée publique de e (ik, clé de demandes, certificat), dans une boîte à soi.
func copie(e Ecriture, pseudo string) Ecriture {
	x := nouvelleIdentite().ecriture(pseudo, Trouvable)
	e.Pseudo, e.SBoite = []byte(pseudo), x.SBoite
	return e
}

// Recopier une entrée ne publie pas sa clé, que la vraie soit dans l'annuaire, pas encore, ou plus ; le vrai
// détenteur la publie toujours.
func TestEntreeRecopieeRefusee(t *testing.T) {
	b := nouveauBanc(t)
	lea, voleur := b.compte(t, "lea"), b.compte(t, "voleur")
	e := nouvelleIdentite().ecriture("lea", Trouvable)
	n := 0
	essai := func(quand string) {
		t.Helper()
		if _, err := b.a.EcrireEntree(b.courante(voleur), copie(e, "voleur")); !errors.Is(err, ErrRequete) {
			t.Errorf("%s, par un compte : %v", quand, err)
		}
		if _, _, err := b.a.CreerIdentite(copie(e, "voleuse"), 7, b.jetonIdentite(t, "emet"+pseudoN(n)), nil); !errors.Is(err, ErrRequete) {
			t.Errorf("%s, par une identité ajoutée : %v", quand, err)
		}
		n++
	}
	essai("avant elle")
	if _, err := b.a.EcrireEntree(b.courante(lea), e); err != nil {
		t.Fatal(err)
	}
	essai("après elle")
	if err := b.a.EffacerEntree(b.courante(lea)); err != nil {
		t.Fatal(err)
	}
	essai("une fois effacée")
	if _, err := b.a.EcrireEntree(b.courante(lea), e); err != nil {
		t.Fatal("la vraie ne revient pas :", err)
	}
	if n := b.compter(t, `SELECT count(*) FROM annuaire WHERE ik=?`, e.IK[:]); n != 1 {
		t.Fatal(n, "entrées")
	}
}

// Même qui tient la clé ne la publie que dans une entrée ; elle se reprend une fois la première effacée, et un
// autre téléphone ou une clé de demandes neuve réécrivent la même entrée.
func TestUneCleUneEntree(t *testing.T) {
	b := nouveauBanc(t)
	lea, autre := b.compte(t, "lea"), b.compte(t, "autre")
	id := nouvelleIdentite()
	e := id.ecriture("lea", Trouvable)
	if _, err := b.a.EcrireEntree(b.courante(lea), e); err != nil {
		t.Fatal(err)
	}
	if _, err := b.a.EcrireEntree(b.courante(autre), id.ecriture("autre", Trouvable)); !errors.Is(err, ErrClePrise) {
		t.Fatal("deux comptes, une clé :", err)
	}
	j := b.jetonIdentite(t, "emettrice")
	if _, _, err := b.a.CreerIdentite(id.ecriture("troisieme", Trouvable), 7, j, nil); !errors.Is(err, ErrClePrise) {
		t.Fatal("un compte et une identité ajoutée, une clé :", err)
	}
	if _, _, err := b.a.CreerIdentite(nouvelleIdentite().ecriture("troisieme", Trouvable), 7, j, nil); err != nil {
		t.Fatal("jeton dépensé par le refus :", err)
	}
	neuve := id.cleDu(jourBanc+1).ecriture("lea", Trouvable)
	if _, err := b.a.EcrireEntree(b.courante(lea), neuve); err != nil {
		t.Fatal("même compte, autre téléphone :", err)
	}
	// Supprimé puis recréé : la clé est libre tout de suite.
	if _, err := b.db.Exec(`DELETE FROM comptes WHERE h=?`, lea[:]); err != nil {
		t.Fatal(err)
	}
	lea = b.compte(t, "lea2")
	if _, err := b.a.EcrireEntree(b.courante(lea), id.ecriture("lea2", Trouvable)); err != nil {
		t.Fatal("compte recréé :", err)
	}
}

// Deux comptes à la fois : un seul l'a, l'autre est refusé.
func TestCourseUneCle(t *testing.T) {
	b := nouveauBanc(t)
	id := nouvelleIdentite()
	var g sync.WaitGroup
	errs := make([]error, 2)
	for i, nom := range []string{"lea", "autre"} {
		c, e := b.courante(b.compte(t, nom)), id.ecriture(nom, Trouvable)
		g.Go(func() { _, errs[i] = b.a.EcrireEntree(c, e) })
	}
	g.Wait()
	if (errs[0] == nil) == (errs[1] == nil) || !errors.Is(errors.Join(errs...), ErrClePrise) {
		t.Fatal(errs)
	}
}
