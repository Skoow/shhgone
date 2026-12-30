package usage

import (
	"reflect"
	"testing"
)

func TestCompteurs(t *testing.T) {
	var c Counters
	if c.Snapshot() != (Snapshot{}) {
		t.Fatal("valeur zéro non nulle")
	}
	c.RefusDebit()
	c.RefusCapacite()
	c.RefusCapacite()
	c.Recu(10)
	c.Recu(5)
	c.Servi(7)
	c.IdentifiantsTurn()
	c.ErreurServeur(GroupeCompte)
	c.ErreurServeur(-1)
	c.ErreurServeur(NbGroupes)
	want := Snapshot{RefusDebit: 1, RefusCapacite: 2, OctetsRecus: 15, OctetsServis: 7, IdentifiantsTurn: 1,
		ErreursServeur: [NbGroupes]int64{1, 2}}
	if got := c.Snapshot(); got != want {
		t.Fatalf("%+v", got)
	}
}

// Rien par personne ni par conversation : les deux types ne portent que des entiers, ou des
// tableaux de taille fixe d'entiers (un par groupe de routes). Une table, une liste,
// une chaîne ou une date ajoutée plus tard fait échouer ce test.
func TestQueDesEntiers(t *testing.T) {
	entier := func(ty reflect.Type) bool { return ty.Kind() == reflect.Int64 || ty.String() == "atomic.Int64" }
	for _, ty := range []reflect.Type{reflect.TypeOf(Snapshot{}), reflect.TypeOf(Counters{})} {
		for i := 0; i < ty.NumField(); i++ {
			f := ty.Field(i)
			if !entier(f.Type) && !(f.Type.Kind() == reflect.Array && entier(f.Type.Elem())) {
				t.Errorf("%s.%s : %s (seuls des entiers sont permis)", ty.Name(), f.Name, f.Type)
			}
		}
	}
}
