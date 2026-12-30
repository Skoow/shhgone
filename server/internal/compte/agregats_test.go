package compte

import (
	"reflect"
	"testing"
	"time"
)

// Agrégats des comptes pour le tableau de bord (conception §21.14.2). Que des
// entiers : aucun champ texte, aucune liste qui désigne un compte ; lus en direct dans
// comptes.db, compteurs depuis le démarrage en mémoire.

// entiersSeulement : chaque champ (récursivement) est un entier ou un tableau d'entiers.
func entiersSeulement(t *testing.T, ty reflect.Type, chemin string) {
	t.Helper()
	switch ty.Kind() {
	case reflect.Int, reflect.Int64:
	case reflect.Array:
		entiersSeulement(t, ty.Elem(), chemin+"[]")
	case reflect.Struct:
		for i := range ty.NumField() {
			entiersSeulement(t, ty.Field(i).Type, chemin+"."+ty.Field(i).Name)
		}
	default:
		t.Errorf("%s : %s (seuls des entiers)", chemin, ty)
	}
}

func TestAgregatsQueDesEntiers(t *testing.T) {
	entiersSeulement(t, reflect.TypeFor[AgregatsComptes](), "AgregatsComptes")

	b := nouveauBanc(t)
	h1, _, _ := b.inscrire(t, "aaa")
	b.clk.Add(40 * 24 * time.Hour)
	b.inscrire(t, "bbb")
	b.clk.Add(200 * 24 * time.Hour)
	h3, _, _ := b.inscrire(t, "ccc")
	// a : 240 j, b : 200 j, c : 0 j. a : une passkey liée à l'appareil (be = 0) et sans PRF.
	b.db.Exec(`UPDATE passkeys SET be=0 WHERE h=?`, h1[:])
	b.db.Exec(`DELETE FROM enveloppes WHERE cred_id IN (SELECT cred_id FROM passkeys WHERE h=?)`, h1[:])
	// Deux comptes bannis : bloqués, encore comptés jusqu'à leur effacement (D42-167).
	b.ban(t, b.compte(t, 1), 10)
	b.ban(t, b.compte(t, 2), 10)

	a, err := b.s.Agregats()
	if err != nil {
		t.Fatal(err)
	}
	// Plus de « Récents », « Confirmés » ni d'ancienneté (6 décembre, campagne d'essais, ADMIN-3).
	want := AgregatsComptes{Comptes: 5, Max: 100,
		Passkeys: 5, PasskeysPRF: 4, ComptesSansSynchro: 1,
		Bannis: 2, InscritsJour: 3, Inscrits7Jours: 3}
	if a != want {
		t.Fatalf("\n%+v\nattendu\n%+v", a, want)
	}
	// Le lendemain, puis 7 jours après : plus « aujourd'hui », puis plus « ces 7 jours ».
	b.clk.Add(24 * time.Hour)
	if a, _ = b.s.Agregats(); a.InscritsJour != 0 || a.Inscrits7Jours != 3 {
		t.Fatalf("lendemain : %+v", a)
	}
	b.clk.Add(6 * 24 * time.Hour)
	if a, _ = b.s.Agregats(); a.InscritsJour != 0 || a.Inscrits7Jours != 0 {
		t.Fatalf("7 jours après : %+v", a)
	}
	totaux := func(want ...int64) {
		t.Helper()
		crees, effaces, comptes, actifs := b.s.TotauxMois()
		if got := []int64{crees, effaces, comptes, actifs}; !reflect.DeepEqual(got, want) {
			t.Errorf("créés, effacés, comptes, actifs du mois : %v, attendu %v", got, want)
		}
	}
	// Suppression, effacement des inactifs.
	o, err := b.connecter(h3)
	if err != nil {
		t.Fatal(err)
	}
	b.db.Exec(`UPDATE comptes SET vu_mois=? WHERE h<>?`, moisDe(b.clk.Now().AddDate(0, -2, 0)), h3[:])
	totaux(0, 0, 5, 1)
	if err := b.s.Supprimer(b.session(t, o.Jeton)); err != nil {
		t.Fatal(err)
	}
	totaux(0, 1, 4, 0)
	b.clk.Add(15 * 31 * 24 * time.Hour)
	if n, err := b.s.Effacer(b.clk.Now()); err != nil || n != 4 {
		t.Fatal(n, err)
	}
	totaux(0, 5, 0, 0)
	a, _ = b.s.Agregats()
	if a.Suppressions != 1 || a.EffacesDernierPassage != 4 || a.Bannis != 2 || a.Comptes != 0 || a.Passkeys != 0 {
		t.Fatalf("%+v", a)
	}
}
