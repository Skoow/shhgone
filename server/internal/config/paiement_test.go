package config

import (
	"maps"
	"strings"
	"testing"
)

// paiementOK : configuration complète et valide. D42-52 : aucun prestataire (aucune vente) ;
// SHH_PAIEMENT=1 n'ouvre que les pass, les jetons, les accès offerts et la révocation à la main.
func paiementOK() map[string]string {
	return map[string]string{"SHH_DATA_DIR": "/d", "SHH_ORIGIN": "https://shhgone.com", "SHH_PAIEMENT": "1", "SHH_TVA": "france"}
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
	env(t, paiementOK())
	c, err := FromEnv()
	if err != nil {
		t.Fatal(err)
	}
	if p := c.Pay; !c.Paiement || p != (Paiement{TVA: "france"}) {
		t.Fatalf("%+v", p)
	}
	// Franchise ; bac à sable.
	for _, kv := range []map[string]string{
		avec(paiementOK(), "SHH_TVA", "franchise"),
		avec(paiementOK(), "SHH_PAIEMENT_ESSAI", "1"),
	} {
		env(t, kv)
		c, err := FromEnv()
		if err != nil || !c.Paiement || c.Pay.Essai != (kv["SHH_PAIEMENT_ESSAI"] == "1") {
			t.Errorf("%v : %+v %v", kv, c.Pay, err)
		}
	}
}

func TestPaiementRefus(t *testing.T) {
	cas := map[string]map[string]string{
		"sans origine":     sans(paiementOK(), "SHH_ORIGIN"),
		"sans TVA":         sans(paiementOK(), "SHH_TVA"),
		"TVA inconnue":     avec(paiementOK(), "SHH_TVA", "OSS"),
		"SHH_PAIEMENT=oui": avec(paiementOK(), "SHH_PAIEMENT", "oui"),
		"essai=2":          avec(paiementOK(), "SHH_PAIEMENT_ESSAI", "2"),
	}
	for nom, kv := range cas {
		env(t, kv)
		if _, err := FromEnv(); err == nil {
			t.Errorf("%s accepté", nom)
		}
	}
	// Désactivé mais complet : accepté, rien d'actif.
	env(t, avec(paiementOK(), "SHH_PAIEMENT", "0"))
	if c, err := FromEnv(); err != nil || c.Paiement {
		t.Error(c.Paiement, err)
	}
}

// D42-44 : la crypto, seul moyen, n'est pas vendue sous le régime OSS (une seule preuve de
// localisation) : SHH_PAIEMENT=1 avec SHH_TVA=oss est refusé au démarrage, avec un message qui
// nomme la cause, plutôt qu'un paiement « activé » qui ne vend rien. Paiement désactivé : « oss »
// reste une valeur connue, acceptée.
func TestPaiementOSSRefuse(t *testing.T) {
	env(t, avec(paiementOK(), "SHH_TVA", "oss"))
	_, err := FromEnv()
	if err == nil || !strings.Contains(err.Error(), "SHH_TVA=oss") {
		t.Fatal("SHH_PAIEMENT=1 avec SHH_TVA=oss :", err)
	}
	env(t, avec(avec(paiementOK(), "SHH_TVA", "oss"), "SHH_PAIEMENT_ESSAI", "1"))
	if _, err := FromEnv(); err == nil {
		t.Fatal("oss accepté en essai")
	}
	env(t, avec(avec(paiementOK(), "SHH_TVA", "oss"), "SHH_PAIEMENT", "0"))
	if c, err := FromEnv(); err != nil || c.Paiement || c.Pay.TVA != "oss" {
		t.Fatal("oss, paiement désactivé :", c.Pay, err)
	}
}

// D42-52 : aucune variable de prestataire n'est lue. Le seul moyen de vendre serait un
// prestataire ; la configuration n'en a plus aucun champ (Paiement : Essai et TVA seulement),
// et SHH_PAIEMENT=1 complet donne exactement cette configuration, sans rien d'autre.
func TestPaiementSansPrestataire(t *testing.T) {
	env(t, paiementOK())
	c, err := FromEnv()
	if err != nil || !c.Paiement || c.Pay != (Paiement{TVA: "france"}) {
		t.Fatal(c.Pay, err)
	}
}
