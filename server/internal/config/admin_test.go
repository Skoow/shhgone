package config

import "testing"

// Désactivé par défaut : sans SHH_ADMIN_LISTEN, rien.
func TestAdminDesactiveParDefaut(t *testing.T) {
	t.Setenv("SHH_DATA_DIR", "/d")
	t.Setenv("SHH_ADMIN_LISTEN", "")
	c, err := FromEnv()
	if err != nil || c.AdminListen != "" {
		t.Fatalf("attendu désactivé : %q %v", c.AdminListen, err)
	}
}

func TestAdminActive(t *testing.T) {
	t.Setenv("SHH_DATA_DIR", "/d")
	t.Setenv("SHH_ADMIN_LISTEN", "127.0.0.1:9191")
	c, err := FromEnv()
	if err != nil || c.AdminListen != "127.0.0.1:9191" {
		t.Fatalf("%+v %v", c.AdminListen, err)
	}
}

// Adresse : boucle locale seulement sans proxy déclaré ; jamais le port public.
func TestAdminAdresse(t *testing.T) {
	t.Setenv("SHH_DATA_DIR", "/d")
	for _, l := range []string{"0.0.0.0:9191", "192.168.1.2:9191", "9191", "127.0.0.1:8080", "localhost:8080"} {
		t.Setenv("SHH_ADMIN_LISTEN", l)
		if _, err := FromEnv(); err == nil {
			t.Fatalf("SHH_ADMIN_LISTEN %q accepté", l)
		}
	}
	// Derrière le proxy déclaré (conteneur de production) : l'adresse du réseau interne passe.
	t.Setenv("SHH_BEHIND_PROXY", "1")
	t.Setenv("SHH_TRUSTED_PROXY", "172.30.53.1/32")
	t.Setenv("SHH_LISTEN", "0.0.0.0:8080")
	t.Setenv("SHH_ADMIN_LISTEN", "172.30.53.2:9191")
	if c, err := FromEnv(); err != nil || c.AdminListen != "172.30.53.2:9191" {
		t.Fatal(err)
	}
}

// État d'entretien (D42-71) : lu seulement avec le tableau de bord ; chemin absolu exigé.
func TestAdminEntretienFile(t *testing.T) {
	t.Setenv("SHH_DATA_DIR", "/d")
	t.Setenv("SHH_ADMIN_LISTEN", "")
	t.Setenv("SHH_ENTRETIEN_FILE", "relatif")
	if c, err := FromEnv(); err != nil || c.EntretienFile != "" {
		t.Fatalf("sans tableau de bord : %q %v", c.EntretienFile, err)
	}
	t.Setenv("SHH_ADMIN_LISTEN", "127.0.0.1:9191")
	if _, err := FromEnv(); err == nil {
		t.Fatal("chemin relatif accepté")
	}
	t.Setenv("SHH_ENTRETIEN_FILE", "/run/entretien/./entretien.json")
	if c, err := FromEnv(); err != nil || c.EntretienFile != "/run/entretien/entretien.json" {
		t.Fatalf("%q %v", c.EntretienFile, err)
	}
	t.Setenv("SHH_ENTRETIEN_FILE", "")
	if c, err := FromEnv(); err != nil || c.EntretienFile != "" {
		t.Fatalf("vide : %q %v", c.EntretienFile, err)
	}
}

// Demandes d'action (D42-72) : lues seulement avec le tableau de bord ; chemin absolu exigé.
func TestAdminDemandesDir(t *testing.T) {
	t.Setenv("SHH_DATA_DIR", "/d")
	t.Setenv("SHH_ADMIN_LISTEN", "")
	t.Setenv("SHH_ENTRETIEN_FILE", "")
	t.Setenv("SHH_ENTRETIEN_DEMANDES", "relatif")
	if c, err := FromEnv(); err != nil || c.DemandesDir != "" {
		t.Fatalf("sans tableau de bord : %q %v", c.DemandesDir, err)
	}
	t.Setenv("SHH_ADMIN_LISTEN", "127.0.0.1:9191")
	if _, err := FromEnv(); err == nil {
		t.Fatal("chemin relatif accepté")
	}
	t.Setenv("SHH_ENTRETIEN_DEMANDES", "/run/demandes/")
	if c, err := FromEnv(); err != nil || c.DemandesDir != "/run/demandes" {
		t.Fatalf("%q %v", c.DemandesDir, err)
	}
}
