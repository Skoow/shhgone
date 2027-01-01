package config

import (
	"maps"
	"reflect"
	"strings"
	"testing"
)

func TestFromEnvSansDataDir(t *testing.T) {
	t.Setenv("SHH_DATA_DIR", "")
	if _, err := FromEnv(); err == nil {
		t.Fatal("erreur attendue sans SHH_DATA_DIR")
	}
}

func TestFromEnvDefauts(t *testing.T) {
	t.Setenv("SHH_DATA_DIR", "/tmp/x")
	t.Setenv("SHH_LISTEN", "")
	t.Setenv("SHH_STORAGE_MAX", "")
	c, err := FromEnv()
	if err != nil {
		t.Fatal(err)
	}
	if c.DataDir != "/tmp/x" || c.Listen != "127.0.0.1:8080" || c.StorageMaxBytes != 214748364800 { // 200 Gio (spec §24, §41.2)
		t.Fatalf("défauts inattendus: %+v", c)
	}
	if c.Now == nil || c.Now().IsZero() {
		t.Fatal("Now doit être renseigné")
	}
}

func TestFromEnvValeurs(t *testing.T) {
	t.Setenv("SHH_DATA_DIR", "/d")
	t.Setenv("SHH_LISTEN", "127.0.0.1:9")
	t.Setenv("SHH_STORAGE_MAX", "100")
	c, err := FromEnv()
	if err != nil || c.Listen != "127.0.0.1:9" || c.StorageMaxBytes != 100 {
		t.Fatalf("%+v %v", c, err)
	}
}

func TestFromEnvStorageMaxInvalide(t *testing.T) {
	t.Setenv("SHH_DATA_DIR", "/d")
	t.Setenv("SHH_STORAGE_MAX", "abc")
	if _, err := FromEnv(); err == nil {
		t.Fatal("erreur attendue")
	}
	t.Setenv("SHH_STORAGE_MAX", "-5")
	if _, err := FromEnv(); err == nil {
		t.Fatal("erreur attendue pour négatif")
	}
}

func TestFromEnvProxyEtStatique(t *testing.T) {
	t.Setenv("SHH_DATA_DIR", "/d")
	t.Setenv("SHH_BEHIND_PROXY", "")
	t.Setenv("SHH_STATIC_DIR", "")
	c, err := FromEnv()
	if err != nil || c.BehindProxy || c.StaticDir != "" {
		t.Fatalf("défauts: %+v %v", c, err)
	}
	t.Setenv("SHH_BEHIND_PROXY", "1")
	t.Setenv("SHH_STATIC_DIR", "/web/dist")
	c, err = FromEnv()
	if err != nil || !c.BehindProxy || c.StaticDir != "/web/dist" {
		t.Fatalf("valeurs: %+v %v", c, err)
	}
	t.Setenv("SHH_BEHIND_PROXY", "0")
	if c, err := FromEnv(); err != nil || c.BehindProxy {
		t.Fatalf("0: %+v %v", c, err)
	}
	for _, v := range []string{"true", "yes", "2", " 1"} {
		t.Setenv("SHH_BEHIND_PROXY", v)
		if _, err := FromEnv(); err == nil {
			t.Fatalf("%q accepté", v)
		}
	}
}

func TestOriginInvalide(t *testing.T) {
	for _, c := range []struct {
		v  string
		ok bool
	}{
		{"https://a.test/", false},
		{"https://a.test/x", false},
		{"ftp://a.test", false},
		{"http://a.test", false},
		{"https://a.test?x", false},
		{"https://user@a.test", false},
		{"https://a.test#x", false},
		{"https://a.test?", false},
		{"https://A.test", false},       // l'en-tête Origin est en minuscules
		{"HTTPS://a.test", false},       // idem
		{"https://a.test:443", false},   // le navigateur omet le port par défaut
		{"http://127.0.0.1:80", false},  // idem
		{"https://a.test:0", false},     // port hors limites
		{"https://a.test:65536", false}, // port hors limites
		{"https://a.test:08080", false}, // forme non canonique
		{"https://a.test:", false},
		{"https://a.test.", false},
		{"https://a..test", false},
		{"https://*.a.test", false},            // joker : il serait copié dans la CSP
		{"https://a.test;script-src", false},   // injection dans la CSP
		{"https://a.test wss://b.test", false}, // idem
		{"https://[::1]:8080", false},          // IPv6 : non pris en charge par la CSP (host-source)
		{"http://[::1]:8080", false},           // idem
		{"http://192.168.1.2:8080", false},     // http hors boucle locale
		{"https://", false},
		{"https:a.test", false},
		{"//a.test", false},
		{"a.test", false},
		{"https://shhdrop.app", true},
		{"https://shhdrop.app:8443", true},
		{"https://xn--bcher-kva.example", true},
		{"https://203.0.113.5", true},
		{"http://127.0.0.1:8080", true},
		{"http://localhost:5173", true},
		{"http://localhost", true},
	} {
		env(t, map[string]string{"SHH_DATA_DIR": "/d", "SHH_ORIGIN": c.v})
		got, err := FromEnv()
		if c.ok && (err != nil || got.Origin != c.v) {
			t.Errorf("SHH_ORIGIN=%q refusé : %v", c.v, err)
		}
		if !c.ok && err == nil {
			t.Errorf("SHH_ORIGIN=%q accepté", c.v)
		}
	}
}

// Compte (conception du compte par passkey) : désactivé par défaut, rien d'autre n'est exigé.
func TestComptesDefautDesactive(t *testing.T) {
	env(t, map[string]string{"SHH_DATA_DIR": "/d"})
	c, err := FromEnv()
	if err != nil {
		t.Fatal(err)
	}
	if c.Comptes || c.ComptesCleFile != "" || c.ComptesJour != 500 {
		t.Fatalf("défauts du compte : %+v %d", c.Comptes, c.ComptesJour)
	}
	env(t, map[string]string{"SHH_DATA_DIR": "/d", "SHH_COMPTES": "0"})
	if c, err := FromEnv(); err != nil || c.Comptes {
		t.Fatalf("SHH_COMPTES=0 : %v %v", c.Comptes, err)
	}
}

// comptesOK : configuration complète et valide avec SHH_COMPTES=1 (aucune variable d'e-mail).
func comptesOK() map[string]string {
	return map[string]string{
		"SHH_DATA_DIR": "/d", "SHH_ORIGIN": "https://shhgone.com",
		"SHH_COMPTES": "1", "SHH_COMPTES_CLE_FILE": "/run/secrets/shh_comptes_cle",
	}
}

func avec(kv map[string]string, k, v string) map[string]string {
	m := maps.Clone(kv)
	m[k] = v
	return m
}

// Fichiers de la messagerie : fermés par défaut, ouverts seulement avec SHH_COMPTES=1.
func TestFichiersMessagerie(t *testing.T) {
	for v, voulu := range map[string]bool{"": false, "0": false, "1": true} {
		env(t, avec(comptesOK(), "SHH_FICHIERS", v))
		if c, err := FromEnv(); err != nil || c.Fichiers != voulu {
			t.Errorf("SHH_FICHIERS=%q : %v %v", v, c.Fichiers, err)
		}
	}
}

// Moments publics : fermés par défaut, jamais sans les signalements ni les fichiers.
func TestMomentsConfig(t *testing.T) {
	signales := avec(comptesOK(), "SHH_SIGNALEMENTS", "1")
	ouverts := avec(signales, "SHH_FICHIERS", "1")
	for v, voulu := range map[string]bool{"": false, "0": false, "1": true} {
		env(t, avec(ouverts, "SHH_MOMENTS_PUBLICS", v))
		if c, err := FromEnv(); err != nil || c.Moments != voulu {
			t.Errorf("SHH_MOMENTS_PUBLICS=%q : %v %v", v, c.Moments, err)
		}
	}
	for _, m := range []map[string]string{avec(ouverts, "SHH_MOMENTS_PUBLICS", "oui"), avec(signales, "SHH_MOMENTS_PUBLICS", "1"),
		avec(avec(comptesOK(), "SHH_FICHIERS", "1"), "SHH_MOMENTS_PUBLICS", "1")} {
		env(t, m)
		if _, err := FromEnv(); err == nil {
			t.Error("accepté")
		}
	}
}

// Signalements et blocages : fermés par défaut, ouverts seulement avec SHH_COMPTES=1.
func TestSignalementsConfig(t *testing.T) {
	for v, voulu := range map[string]bool{"": false, "0": false, "1": true} {
		env(t, avec(comptesOK(), "SHH_SIGNALEMENTS", v))
		if c, err := FromEnv(); err != nil || c.Signalements != voulu {
			t.Errorf("SHH_SIGNALEMENTS=%q : %v %v", v, c.Signalements, err)
		}
	}
	for _, m := range []map[string]string{avec(comptesOK(), "SHH_SIGNALEMENTS", "oui"), {"SHH_SIGNALEMENTS": "1"}} {
		env(t, m)
		if _, err := FromEnv(); err == nil {
			t.Error("accepté :", m["SHH_SIGNALEMENTS"])
		}
	}
}

// Canaux : fermés par défaut, ouverts seulement avec SHH_COMPTES=1.
func TestCanauxConfig(t *testing.T) {
	for v, voulu := range map[string]bool{"": false, "0": false, "1": true} {
		env(t, avec(comptesOK(), "SHH_CANAUX", v))
		if c, err := FromEnv(); err != nil || c.Canaux != voulu {
			t.Errorf("SHH_CANAUX=%q : %v %v", v, c.Canaux, err)
		}
	}
	for _, m := range []map[string]string{avec(comptesOK(), "SHH_CANAUX", "oui"), {"SHH_CANAUX": "1"}} {
		env(t, m)
		if _, err := FromEnv(); err == nil {
			t.Error("accepté :", m["SHH_CANAUX"])
		}
	}
}

func TestComptesConfigValide(t *testing.T) {
	env(t, comptesOK())
	c, err := FromEnv()
	if err != nil {
		t.Fatal(err)
	}
	if !c.Comptes || c.ComptesCleFile != "/run/secrets/shh_comptes_cle" || c.ComptesJour != 500 {
		t.Fatalf("%v %q %d", c.Comptes, c.ComptesCleFile, c.ComptesJour)
	}
	// Tests du compte : localhost (les navigateurs refusent une adresse IP comme rp.id).
	env(t, avec(comptesOK(), "SHH_ORIGIN", "http://localhost:8080"))
	if c, err := FromEnv(); err != nil || RPID(c.Origin) != "localhost" {
		t.Fatal(err)
	}
}

// TestComptesJour : SHH_COMPTES_JOUR de 1 à 100 000 (plafond global, conception §7.2).
func TestComptesJour(t *testing.T) {
	for v, n := range map[string]int{"1": 1, "500": 500, "100000": 100000} {
		env(t, avec(comptesOK(), "SHH_COMPTES_JOUR", v))
		if c, err := FromEnv(); err != nil || c.ComptesJour != n {
			t.Errorf("%s : %d %v", v, c.ComptesJour, err)
		}
	}
	for _, v := range []string{"0", "100001", "010", "-1", "dix", " 5"} {
		env(t, avec(comptesOK(), "SHH_COMPTES_JOUR", v))
		if _, err := FromEnv(); err == nil {
			t.Errorf("SHH_COMPTES_JOUR=%q accepté", v)
		}
	}
}

// TestRPIDProduction : rp.id = hôte de SHH_ORIGIN (shhgone.com en production) ; jamais une
// adresse IP.
func TestRPIDProduction(t *testing.T) {
	for o, w := range map[string]string{"https://shhgone.com": "shhgone.com", "http://localhost:8080": "localhost",
		"https://a.b.example:8443": "a.b.example", "http://127.0.0.1:8080": "", "": "", "shhgone.com": ""} {
		if g := RPID(o); g != w {
			t.Errorf("RPID(%q) = %q, attendu %q", o, g, w)
		}
	}
	env(t, avec(comptesOK(), "SHH_ORIGIN", "http://127.0.0.1:8080"))
	if _, err := FromEnv(); err == nil || !strings.Contains(err.Error(), "rp.id") {
		t.Fatal("origine en adresse IP acceptée avec les comptes :", err)
	}
	// Sans compte, une origine en adresse IP reste permise.
	m := avec(comptesOK(), "SHH_ORIGIN", "http://127.0.0.1:8080")
	m["SHH_COMPTES"] = "0"
	env(t, m)
	if _, err := FromEnv(); err != nil {
		t.Fatal(err)
	}
}

func TestComptesConfigRefusee(t *testing.T) {
	sans := func(k string) map[string]string { m := comptesOK(); delete(m, k); return m }
	cas := map[string]map[string]string{
		"SHH_COMPTES=2":               {"SHH_DATA_DIR": "/d", "SHH_COMPTES": "2"},
		"SHH_COMPTES=true":            {"SHH_DATA_DIR": "/d", "SHH_COMPTES": "true"},
		"sans SHH_ORIGIN":             sans("SHH_ORIGIN"),
		"sans clé":                    sans("SHH_COMPTES_CLE_FILE"),
		"clé relative":                avec(comptesOK(), "SHH_COMPTES_CLE_FILE", "cle"),
		"clé dans SHH_DATA_DIR":       avec(comptesOK(), "SHH_COMPTES_CLE_FILE", "/d/cle"),
		"clé = SHH_DATA_DIR":          avec(comptesOK(), "SHH_COMPTES_CLE_FILE", "/d"),
		"clé sous SHH_DATA_DIR (..)":  avec(comptesOK(), "SHH_COMPTES_CLE_FILE", "/x/../d/sous/cle"),
		"clé sous SHH_DATA_DIR (..x)": avec(comptesOK(), "SHH_COMPTES_CLE_FILE", "/d/..x/cle"),
		"SHH_FICHIERS=2":              avec(comptesOK(), "SHH_FICHIERS", "2"),
		"fichiers sans comptes":       {"SHH_DATA_DIR": "/d", "SHH_FICHIERS": "1"},
		// Valeur fausse refusée même compte désactivé (comme SHH_ORIGIN).
		"jour faux, compte coupé": {"SHH_DATA_DIR": "/d", "SHH_COMPTES_JOUR": "0"},
	}
	for nom, kv := range cas {
		env(t, kv)
		if _, err := FromEnv(); err == nil {
			t.Errorf("%s accepté", nom)
		}
	}
}

// TestInterrupteurs : le compte (avec l'annuaire et la messagerie) exige SHH_ORIGIN (rp.id des
// passkeys, origine du WebSocket des boîtes) ; le relais des appels se lit sans lui.
func TestInterrupteurs(t *testing.T) {
	const o = "https://shhgone.com"
	tests := []struct {
		name, comptes, origin, relai, refus string
	}{
		{name: "rien"},
		{name: "compte seul", comptes: "1", origin: o},
		{name: "compte sans origine", comptes: "1", refus: "SHH_COMPTES=1 exige SHH_ORIGIN"},
		{name: "compte et relais", comptes: "1", origin: o, relai: "1"},
		{name: "relais seul", relai: "1"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			m := map[string]string{"SHH_DATA_DIR": "/d", "SHH_COMPTES": tt.comptes, "SHH_ORIGIN": tt.origin}
			if tt.comptes == "1" {
				m["SHH_COMPTES_CLE_FILE"] = "/run/secrets/shh_comptes_cle"
			}
			if tt.relai == "1" {
				m["SHH_TURN_URLS"], m["SHH_TURN_SECRET_FILE"] = "turn:turn.shhgone.com:3478", "/run/secrets/shh_turn"
			}
			env(t, m)
			c, err := FromEnv()
			if tt.refus != "" {
				if err == nil || !strings.Contains(err.Error(), tt.refus) {
					t.Fatalf("erreur = %v, attendu %q", err, tt.refus)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if c.Comptes != (tt.comptes == "1") || (len(c.TurnURLs) != 0) != (tt.relai == "1") {
				t.Fatalf("comptes %v, relais %v", c.Comptes, c.TurnURLs)
			}
		})
	}
}

// SHH_WEBAUTHN_ORIGINES_APPS : vide par défaut ; chaque origine exactement
// android:apk-key-hash:<43 caractères base64url> (conception du compte par passkey §6.2).
func TestOriginesApps(t *testing.T) {
	env(t, comptesOK())
	if c, err := FromEnv(); err != nil || c.WebAuthnOriginesApps != nil {
		t.Fatal(c.WebAuthnOriginesApps, err)
	}
	a := "android:apk-key-hash:" + strings.Repeat("A", 42) + "E"
	b := "android:apk-key-hash:" + strings.Repeat("_", 42) + "w"
	env(t, avec(comptesOK(), "SHH_WEBAUTHN_ORIGINES_APPS", a+","+b))
	if c, err := FromEnv(); err != nil || len(c.WebAuthnOriginesApps) != 2 || c.WebAuthnOriginesApps[1] != b {
		t.Fatal(c.WebAuthnOriginesApps, err)
	}
	for _, v := range []string{"android:apk-key-hash:", a + "A", a[:len(a)-1], a + ", " + b, a + ",", "https://shhgone.com",
		"android:apk-key-hash:" + strings.Repeat("A", 42) + "B", "ios:" + strings.Repeat("A", 43)} {
		env(t, avec(comptesOK(), "SHH_WEBAUTHN_ORIGINES_APPS", v))
		if _, err := FromEnv(); err == nil {
			t.Errorf("%q accepté", v)
		}
	}
}

// Variables de l'ancien service encore dans deploy/.env, justes ou fausses : ignorées, la mise à
// jour ne doit pas s'arrêter sur elles.
func TestAnciennesVariablesIgnorees(t *testing.T) {
	env(t, comptesOK())
	attendu, err := FromEnv()
	if err != nil {
		t.Fatal(err)
	}
	for _, k := range []string{"SHH_SALONS", "SHH_SALONS_MAX", "SHH_SALONS_CLE_FILE", "SHH_SALON_FRAMES_TOTAL", "SHH_WS_MAX",
		"SHH_WATCH_MAX", "SHH_PAIEMENT", "SHH_PAIEMENT_ESSAI", "SHH_TVA", "SHH_GRATUIT_PART", "SHH_SHARE_EGRESS_MAX"} {
		for _, v := range []string{"1", "/run/secrets/x", "faux"} {
			env(t, avec(comptesOK(), k, v))
			c, err := FromEnv()
			if c.Now, attendu.Now = nil, nil; err != nil || !reflect.DeepEqual(c, attendu) {
				t.Errorf("%s=%s : %v", k, v, err)
			}
		}
	}
}
