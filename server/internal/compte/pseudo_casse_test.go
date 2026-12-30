package compte

import (
	"testing"
)

// Un seul nom quelle que soit la casse, et rien d'autre (D42-183) : « l1na » et « li_na » sont
// d'autres noms que « Lina ». 3 caractères au moins pour un nom choisi maintenant (D42-188).
func TestNomSansCasse(t *testing.T) {
	b := nouveauBanc(t)
	h, j, _ := b.inscrire(t, "Lina")
	_, autre, _ := b.inscrire(t, "zoe")
	for p, libre := range map[string]bool{"lina": false, "LINA": false, "l1na": true, "Llna": true, "li_na": true, "lina2": true} {
		if l, err := b.s.PseudoVerifier(b.session(t, autre), []byte(canonServeur(p)), []byte(p)); err != nil || l != libre {
			t.Errorf("%s : libre %v, attendu %v (%v)", p, l, libre, err)
		}
	}
	if err := b.s.ChangerPseudo(b.session(t, autre), []byte(canonServeur("l1na")), []byte("l1na")); err != nil {
		t.Fatal("nom qui se ressemble refusé :", err)
	}
	// La casse seule ne compte pas comme un changement ; un autre nom, si.
	if err := b.s.ChangerPseudo(b.session(t, j), []byte(canonServeur("LiNa")), []byte("LiNa")); err != nil {
		t.Fatal(err)
	}
	var jour int64
	if err := b.db.QueryRow(`SELECT pseudo_jour FROM comptes WHERE h=?`, h[:]).Scan(&jour); err != nil || jour != 0 {
		t.Fatal("casse comptée :", jour, err)
	}
	if err := b.s.ChangerPseudo(b.session(t, j), []byte(canonServeur("li_na")), []byte("li_na")); err != nil {
		t.Fatal(err)
	}
	if err := b.db.QueryRow(`SELECT pseudo_jour FROM comptes WHERE h=?`, h[:]).Scan(&jour); err != nil || jour == 0 {
		t.Fatal("changement non compté :", jour, err)
	}
	for p, ok := range map[string]bool{"al": false, "a1": false, "Ana": true, "a_b": true} {
		if PseudoChoisi([]byte(canonServeur(p)), []byte(p)) != ok {
			t.Errorf("%s : choisi %v", p, !ok)
		}
		if !PseudoExactForme([]byte(p)) {
			t.Errorf("%s : nom déjà pris refusé", p)
		}
	}
}

// canonServeur : p_canon qu'envoie l'app pour ce nom.
func canonServeur(p string) string {
	c, _ := CanonPseudo([]byte(p))
	return string(c)
}
