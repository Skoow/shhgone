package config

import (
	"maps"
	"strings"
	"testing"
)

// paiementOK : configuration complète et valide. D42-52 : aucun prestataire (aucune vente) ;
// SHH_PAIEMENT=1 n'ouvre que les pass, les jetons, les accès offerts et la révocation à la main.
func paiementOK() map[string]string {
	return map[string]string{"SHH_DATA_DIR": "/d", "SHH_ORIGIN": "https://shhgone.com", "SHH_PAIEMENT": "1"}
}

func sans(kv map[string]string, ks ...string) map[string]string {
	m := maps.Clone(kv)
	for _, k := range ks {
		delete(m, k)
	}
	return m
}

func TestPaiementDefautDesactive(t *testing.T) {
	env(t, map[string]string{"SHH_DATA_DIR": "/d"})
	c, err := FromEnv()
	if err != nil || c.Paiement || c.Pay != (Paiement{}) {
		t.Fatalf("%v %+v %v", c.Paiement, c.Pay, err)
	}
}

func TestPaiementValide(t *testing.T) {
	for _, kv := range []map[string]string{paiementOK(), avec(paiementOK(), "SHH_PAIEMENT_ESSAI", "1")} {
		env(t, kv)
		c, err := FromEnv()
		if err != nil || !c.Paiement || c.Pay != (Paiement{Essai: kv["SHH_PAIEMENT_ESSAI"] == "1"}) {
			t.Errorf("%v : %+v %v", kv, c.Pay, err)
		}
	}
}

func TestPaiementRefus(t *testing.T) {
	cas := map[string]map[string]string{
		"sans origine":     sans(paiementOK(), "SHH_ORIGIN"),
		"SHH_PAIEMENT=oui": avec(paiementOK(), "SHH_PAIEMENT", "oui"),
		"essai=2":          avec(paiementOK(), "SHH_PAIEMENT_ESSAI", "2"),
	}
	for nom, kv := range cas {
		env(t, kv)
		if _, err := FromEnv(); err == nil {
			t.Errorf("%s accepté", nom)
		}
	}
	// Désactivé : accepté, rien d'actif.
	env(t, avec(paiementOK(), "SHH_PAIEMENT", "0"))
	if c, err := FromEnv(); err != nil || c.Paiement {
		t.Error(c.Paiement, err)
	}
}

// D42-53 : SHH_TVA a été retiré (franchise en base de TVA, aucun réglage). Toute ancienne valeur
// encore posée (franchise, france, oss ou autre), paiement activé ou non, fait refuser le
// démarrage avec un message qui dit de l'effacer ; vide (ancien compose.yaml) : sans effet.
func TestPaiementTVARetiree(t *testing.T) {
	for _, v := range []string{"franchise", "france", "oss", "x"} {
		for _, kv := range []map[string]string{avec(paiementOK(), "SHH_TVA", v),
			avec(avec(paiementOK(), "SHH_TVA", v), "SHH_PAIEMENT", "0"), {"SHH_DATA_DIR": "/d", "SHH_TVA": v}} {
			env(t, kv)
			_, err := FromEnv()
			if err != ErrTVARetiree || !strings.Contains(err.Error(), "effacer la ligne SHH_TVA") {
				t.Errorf("SHH_TVA=%s (%v) : %v", v, kv, err)
			}
		}
	}
	env(t, avec(paiementOK(), "SHH_TVA", ""))
	if _, err := FromEnv(); err != nil {
		t.Fatal("SHH_TVA vide :", err)
	}
}

// D42-52 : aucune variable de prestataire n'est lue. Le seul moyen de vendre serait un
// prestataire ; la configuration n'en a plus aucun champ (Paiement : Essai seulement), et
// SHH_PAIEMENT=1 complet donne exactement cette configuration, sans rien d'autre.
func TestPaiementSansPrestataire(t *testing.T) {
	env(t, paiementOK())
	c, err := FromEnv()
	if err != nil || !c.Paiement || c.Pay != (Paiement{}) {
		t.Fatal(c.Pay, err)
	}
}
