package config

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"encoding/base64"
	"strings"
	"testing"
)

// Identifiants des apps natives (conception du compte par passkey §6.5) : vides par défaut ;
// formes exactes ; le paquet Android et ses empreintes vont ensemble.
func TestAppsConfig(t *testing.T) {
	env(t, map[string]string{"SHH_DATA_DIR": "/d"})
	c, err := FromEnv()
	if err != nil || c.AppleAppIDs != nil || c.AndroidPaquet != "" || c.AndroidEmpreintes != nil {
		t.Fatal(c.AppleAppIDs, c.AndroidPaquet, err)
	}
	fp := strings.TrimSuffix(strings.Repeat("AB:", 32), ":")
	env(t, map[string]string{"SHH_DATA_DIR": "/d", "SHH_APPLE_APP_IDS": "ABCDE12345.com.shhgone.app,ZZZZZ99999.com.shhgone.beta",
		"SHH_ANDROID_APP_PACKAGE": "com.shhgone.app", "SHH_ANDROID_APP_SHA256": fp + "," + strings.Replace(fp, "AB", "01", 1)})
	c, err = FromEnv()
	if err != nil || len(c.AppleAppIDs) != 2 || c.AndroidPaquet != "com.shhgone.app" || len(c.AndroidEmpreintes) != 2 {
		t.Fatal(c, err)
	}
	for nom, kv := range map[string]map[string]string{
		"TEAMID court":             {"SHH_APPLE_APP_IDS": "ABCDE1234.com.x.app"},
		"TEAMID minuscules":        {"SHH_APPLE_APP_IDS": "abcde12345.com.x.app"},
		"sans identifiant":         {"SHH_APPLE_APP_IDS": "ABCDE12345"},
		"virgule finale":           {"SHH_APPLE_APP_IDS": "ABCDE12345.com.x.app,"},
		"paquet sans empreinte":    {"SHH_ANDROID_APP_PACKAGE": "com.x.app"},
		"empreinte sans paquet":    {"SHH_ANDROID_APP_SHA256": fp},
		"paquet en majuscules":     {"SHH_ANDROID_APP_PACKAGE": "Com.x", "SHH_ANDROID_APP_SHA256": fp},
		"empreinte minuscules":     {"SHH_ANDROID_APP_PACKAGE": "com.x", "SHH_ANDROID_APP_SHA256": strings.ToLower(fp)},
		"empreinte de 31 octets":   {"SHH_ANDROID_APP_PACKAGE": "com.x", "SHH_ANDROID_APP_SHA256": fp[3:]},
		"empreinte sans les « : »": {"SHH_ANDROID_APP_PACKAGE": "com.x", "SHH_ANDROID_APP_SHA256": strings.ReplaceAll(fp, ":", "")},
	} {
		kv["SHH_DATA_DIR"] = "/d"
		env(t, kv)
		if _, err := FromEnv(); err == nil {
			t.Errorf("%s accepté", nom)
		}
	}
}

// Version minimale de l'app (D42-155) : aucune par défaut ; trois nombres, rien d'autre.
func TestAppVersionMin(t *testing.T) {
	env(t, map[string]string{"SHH_DATA_DIR": "/d"})
	if c, err := FromEnv(); err != nil || c.AppVersionMin != ([3]int{}) {
		t.Fatal(c.AppVersionMin, err)
	}
	env(t, map[string]string{"SHH_DATA_DIR": "/d", "SHH_APP_VERSION_MIN": "1.04.99999"})
	if c, err := FromEnv(); err != nil || c.AppVersionMin != ([3]int{1, 4, 99999}) {
		t.Fatal(c.AppVersionMin, err)
	}
	for _, v := range []string{"1.4", "1.4.0.1", "v1.4.0", "1.4.0-beta", "1.4.100000", "1..0", " 1.4.0", "1.4.0\n", "-1.4.0"} {
		env(t, map[string]string{"SHH_DATA_DIR": "/d", "SHH_APP_VERSION_MIN": v})
		if _, err := FromEnv(); err == nil {
			t.Errorf("%q accepté", v)
		}
	}
}

// Bannissement du téléphone (D42-208) : éteint par défaut ; chaque plateforme se règle à part.
func TestTelephoneConfig(t *testing.T) {
	fp := strings.TrimSuffix(strings.Repeat("AB:", 32), ":")
	k, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	der, _ := x509.MarshalPKIXPublicKey(&k.PublicKey)
	lire := func(kv ...string) (Config, error) {
		m := map[string]string{"SHH_DATA_DIR": "/d", "SHH_APPLE_APP_IDS": "ABCDE12345.fr.exemple.app,ABCDE12345.fr.exemple.essai",
			"SHH_ANDROID_APP_PACKAGE": "fr.exemple.app", "SHH_ANDROID_APP_SHA256": fp,
			"SHH_PLAY_CLE_FILE": "/run/secrets/p", "SHH_PLAY_CLE_PUBLIQUE": base64.StdEncoding.EncodeToString(der)}
		for i := 0; i < len(kv); i += 2 {
			m[kv[i]] = kv[i+1]
		}
		env(t, m)
		return FromEnv()
	}
	if c, err := lire(); err != nil || c.DeviceCheckCleFile != "" || c.PlayCompteFile != "" {
		t.Fatal(c, err)
	}
	if c, err := lire("SHH_DEVICECHECK_CLE_FILE", "/run/secrets/a", "SHH_DEVICECHECK_CLE_ID", "CLE1234567"); err != nil ||
		c.DeviceCheckCleFile != "/run/secrets/a" || c.DeviceCheckCleID != "CLE1234567" || c.PlayCompteFile != "" {
		t.Fatal(c, err)
	}
	if c, err := lire("SHH_PLAY_COMPTE_FILE", "/run/secrets/g"); err != nil || c.PlayCompteFile != "/run/secrets/g" || c.DeviceCheckCleFile != "" {
		t.Fatal(c, err)
	}
	for nom, kv := range map[string][]string{
		"clé sans identifiant":    {"SHH_DEVICECHECK_CLE_FILE", "/run/secrets/a"},
		"identifiant sans clé":    {"SHH_DEVICECHECK_CLE_ID", "CLE1234567"},
		"identifiant mal formé":   {"SHH_DEVICECHECK_CLE_FILE", "/run/secrets/a", "SHH_DEVICECHECK_CLE_ID", "cle1234567"},
		"sans app iPhone":         {"SHH_DEVICECHECK_CLE_FILE", "/run/secrets/a", "SHH_DEVICECHECK_CLE_ID", "CLE1234567", "SHH_APPLE_APP_IDS", ""},
		"deux équipes":            {"SHH_DEVICECHECK_CLE_FILE", "/run/secrets/a", "SHH_DEVICECHECK_CLE_ID", "CLE1234567", "SHH_APPLE_APP_IDS", "ABCDE12345.a.b,ZZZZZ12345.a.b"},
		"clé dans les données":    {"SHH_DEVICECHECK_CLE_FILE", "/d/a", "SHH_DEVICECHECK_CLE_ID", "CLE1234567"},
		"sans clés Play":          {"SHH_PLAY_COMPTE_FILE", "/run/secrets/g", "SHH_PLAY_CLE_FILE", "", "SHH_PLAY_CLE_PUBLIQUE", ""},
		"sans app Android":        {"SHH_PLAY_COMPTE_FILE", "/run/secrets/g", "SHH_ANDROID_APP_PACKAGE", "", "SHH_ANDROID_APP_SHA256", ""},
		"compte dans les données": {"SHH_PLAY_COMPTE_FILE", "/d/g"},
	} {
		if _, err := lire(kv...); err == nil {
			t.Errorf("%s accepté", nom)
		}
	}
}

// Attestation de l'app (D42-155) : éteinte par défaut ; « exigee » incomplète refuse de démarrer.
func TestAttestationConfig(t *testing.T) {
	fp := strings.TrimSuffix(strings.Repeat("AB:", 32), ":")
	k, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	der, _ := x509.MarshalPKIXPublicKey(&k.PublicKey)
	complet := func() map[string]string {
		return map[string]string{"SHH_DATA_DIR": "/d", "SHH_COMPTES": "1", "SHH_COMPTES_CLE_FILE": "/run/secrets/c", "SHH_ORIGIN": "https://exemple.fr",
			"SHH_ATTESTATION": "exigee", "SHH_APPLE_APP_IDS": "ABCDE12345.fr.exemple.app", "SHH_ANDROID_APP_PACKAGE": "fr.exemple.app",
			"SHH_ANDROID_APP_SHA256": fp, "SHH_PLAY_CLE_FILE": "/run/secrets/p", "SHH_PLAY_CLE_PUBLIQUE": base64.StdEncoding.EncodeToString(der)}
	}
	env(t, complet())
	if c, err := FromEnv(); err != nil || c.Attestation != "exigee" || c.PlayCleFile != "/run/secrets/p" || !k.PublicKey.Equal(c.PlayClePublique) {
		t.Fatal(c, err)
	}
	for _, v := range []string{"", "0"} {
		env(t, map[string]string{"SHH_DATA_DIR": "/d", "SHH_ATTESTATION": v})
		if c, err := FromEnv(); err != nil || c.Attestation != "" {
			t.Fatal(c.Attestation, err)
		}
	}
	kv := complet()
	kv["SHH_ATTESTATION"] = "mesure"
	for _, n := range []string{"SHH_APPLE_APP_IDS", "SHH_PLAY_CLE_FILE", "SHH_PLAY_CLE_PUBLIQUE"} {
		kv[n] = ""
	}
	env(t, kv)
	if c, err := FromEnv(); err != nil || c.Attestation != "mesure" {
		t.Fatal(c.Attestation, err)
	}
	p384, _ := ecdsa.GenerateKey(elliptic.P384(), rand.Reader)
	der384, _ := x509.MarshalPKIXPublicKey(&p384.PublicKey)
	for nom, faux := range map[string][]string{
		"valeur inconnue":          {"SHH_ATTESTATION", "1"},
		"sans compte":              {"SHH_COMPTES", "0"},
		"sans iPhone":              {"SHH_APPLE_APP_IDS", ""},
		"sans Android":             {"SHH_ANDROID_APP_PACKAGE", "", "SHH_ANDROID_APP_SHA256", ""},
		"sans clé AES":             {"SHH_PLAY_CLE_FILE", ""},
		"sans clé publique":        {"SHH_PLAY_CLE_PUBLIQUE", ""},
		"clé publique illisible":   {"SHH_PLAY_CLE_PUBLIQUE", "AAAA"},
		"clé publique P-384":       {"SHH_PLAY_CLE_PUBLIQUE", base64.StdEncoding.EncodeToString(der384)},
		"clé AES dans les données": {"SHH_PLAY_CLE_FILE", "/d/p"},
		"mesure, une seule clé":    {"SHH_ATTESTATION", "mesure", "SHH_PLAY_CLE_FILE", ""},
	} {
		kv := complet()
		for i := 0; i < len(faux); i += 2 {
			kv[faux[i]] = faux[i+1]
		}
		env(t, kv)
		if _, err := FromEnv(); err == nil {
			t.Errorf("%s accepté", nom)
		}
	}
}
