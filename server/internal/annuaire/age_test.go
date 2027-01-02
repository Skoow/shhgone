package annuaire

import (
	"bytes"
	"encoding/json"
	"os"
	"testing"
	"time"
)

func TestAgeVecteurs(t *testing.T) {
	b, err := os.ReadFile("../../../engine/vectors/age-v1.json")
	if err != nil {
		t.Fatal(err)
	}
	var v struct {
		Graine string `json:"serveur_graine"`
		Cle    string `json:"serveur_cle"`
		IK     string `json:"ik"`
		Cas    []struct {
			Mois   uint32 `json:"mois"`
			Octets string `json:"octets"`
		} `json:"cas"`
	}
	if err := json.Unmarshal(b, &v); err != nil || len(v.Cas) != 3 {
		t.Fatal(len(v.Cas), err)
	}
	s := NouveauSignataire([32]byte(unhex(t, v.Graine)))
	if k := s.Publique(); !bytes.Equal(k[:], unhex(t, v.Cle)) {
		t.Fatal("clé")
	}
	for _, c := range v.Cas {
		if o := s.age([32]byte(unhex(t, v.IK)), c.Mois); !bytes.Equal(o, unhex(t, c.Octets)) {
			t.Errorf("mois %d : %x", c.Mois, o)
		}
	}
}

// Le mois de la première écriture reste ; une ik neuve repart de maintenant ; rien pour une jetable.
func TestAge(t *testing.T) {
	b := nouveauBanc(t)
	attendu := func(nom string, ik [32]byte, mois uint32) {
		t.Helper()
		o, err := b.a.Age(ik)
		var veut []byte
		if mois > 0 {
			veut = b.a.sig.age(ik, mois)
		}
		if err != nil || !bytes.Equal(o, veut) {
			t.Errorf("%s : %x, %v", nom, o, err)
		}
	}
	debut := moisDe(b.clk.Now())
	id, fixe := b.creer(t, "fixe", 0, b.jetonIdentite(t, "compte"))
	_, jetable := b.creer(t, "velo", 7, b.jetonIdentite(t, "autre"))
	attendu("fixe", fixe.IK, debut)
	attendu("jetable", jetable.IK, 0)
	attendu("inconnue", [32]byte{1}, 0)
	h := b.compte(t, "gina")
	x := nouvelleIdentite()
	ecrire := func(y identite) {
		t.Helper()
		if _, err := b.a.EcrireEntree(b.courante(h), y.ecriture("gina", Trouvable)); err != nil {
			t.Fatal(err)
		}
	}
	ecrire(x)
	attendu("compte", x.ik, debut)
	b.clk.Add(62 * 24 * time.Hour)
	b.payees(t)
	tard := moisDe(b.clk.Now())
	neuve := nouvelleIdentite().cleDu(b.a.jour())
	// Réécrite avec une clé de demandes neuve : même âge.
	suite := id.cleDu(b.a.jour())
	if _, err := b.a.EcrireIdentite(suite.dans(suite.ecriture("fixe", Trouvable), fixe.SBoite), b.jetonsDe(t, b.compte(t, "autre2"), Demande, 1)[0]); err != nil {
		t.Fatal(err)
	}
	attendu("fixe, réécrite", fixe.IK, debut)
	attendu("compte, plus tard", x.ik, debut)
	ecrire(neuve)
	attendu("clé neuve", neuve.ik, tard)
	attendu("ancienne clé", x.ik, 0)
	if debut == tard {
		t.Fatal("essai sans effet")
	}
	// Ligne sans mois : rien d'attesté, puis celui de l'écriture suivante.
	b.compter(t, `UPDATE annuaire SET mois=0 WHERE ik=? RETURNING 1`, neuve.ik[:])
	attendu("sans mois", neuve.ik, 0)
	ecrire(neuve)
	attendu("réécrite", neuve.ik, tard)
}

func BenchmarkAge(bm *testing.B) {
	b := nouveauBanc(bm)
	_, e := b.creer(bm, "fixe", 0, b.jetonIdentite(bm, "compte"))
	for bm.Loop() {
		if o, err := b.a.Age(e.IK); err != nil || o == nil {
			bm.Fatal(err)
		}
	}
}

func TestMoisDe(t *testing.T) {
	for s, m := range map[string]uint32{"1970-01-31T23:59:59Z": 0, "2026-12-31T23:59:59Z": 683, "2027-01-01T00:00:00Z": 684, "2027-01-01T00:30:00+01:00": 683} {
		x, err := time.Parse(time.RFC3339, s)
		if err != nil || moisDe(x) != m {
			t.Error(s, moisDe(x), err)
		}
	}
}
