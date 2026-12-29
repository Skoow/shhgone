package config

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/x509"
	"encoding/base64"
	"errors"
	"fmt"
	"os"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

// appsFromEnv : identifiants des apps natives (plus tard, conception du compte par passkey §6.5,
// §10.1), pour les fichiers d'association que le site sert (/.well-known/apple-app-site-association,
// /.well-known/assetlinks.json) : sans eux, ces chemins répondent 404 comme une page inconnue.
// Vides par défaut ; vérifiés même compte désactivé.
//
//   - SHH_APPLE_APP_IDS : « TEAMID.identifiant.de.l.app », séparés par des virgules (TEAMID : 10
//     caractères A-Z0-9) ;
//   - SHH_ANDROID_APP_PACKAGE : nom du paquet Android (com.exemple.app) ;
//   - SHH_ANDROID_APP_SHA256 : empreintes SHA-256 du certificat de signature, « AA:BB:… » (32
//     octets en hexadécimal majuscule séparés par « : »), séparées par des virgules ; exigé avec
//     le paquet, et l'inverse ;
//   - SHH_APP_VERSION_MIN : version minimale de l'app, « majeure.mineure.correctif » (1 à 5
//     chiffres chacun, ex. 1.4.0) ; l'API refuse une app qui annonce une version plus ancienne
//     (D42-155). Vide ou 0.0.0 : aucune exigence.
func appsFromEnv(c *Config) error {
	if v := os.Getenv("SHH_APPLE_APP_IDS"); v != "" {
		for _, id := range strings.Split(v, ",") {
			if !appleIDRe.MatchString(id) {
				return fmt.Errorf("SHH_APPLE_APP_IDS invalide (TEAMID.identifiant, séparés par des virgules): %q", id)
			}
			c.AppleAppIDs = append(c.AppleAppIDs, id)
		}
	}
	c.AndroidPaquet = os.Getenv("SHH_ANDROID_APP_PACKAGE")
	if c.AndroidPaquet != "" && !paquetRe.MatchString(c.AndroidPaquet) {
		return fmt.Errorf("SHH_ANDROID_APP_PACKAGE invalide (com.exemple.app): %q", c.AndroidPaquet)
	}
	if v := os.Getenv("SHH_ANDROID_APP_SHA256"); v != "" {
		for _, fp := range strings.Split(v, ",") {
			if !empreinteRe.MatchString(fp) {
				return fmt.Errorf("SHH_ANDROID_APP_SHA256 invalide (32 octets « AA:BB:… » en majuscules): %q", fp)
			}
			c.AndroidEmpreintes = append(c.AndroidEmpreintes, fp)
		}
	}
	if (c.AndroidPaquet == "") != (len(c.AndroidEmpreintes) == 0) {
		return fmt.Errorf("SHH_ANDROID_APP_PACKAGE et SHH_ANDROID_APP_SHA256 vont ensemble")
	}
	if v := os.Getenv("SHH_APP_VERSION_MIN"); v != "" {
		m := versionRe.FindStringSubmatch(v)
		if m == nil {
			return fmt.Errorf("SHH_APP_VERSION_MIN invalide (majeure.mineure.correctif, ex. 1.4.0): %q", v)
		}
		for i := range c.AppVersionMin {
			c.AppVersionMin[i], _ = strconv.Atoi(m[i+1])
		}
	}
	return nil
}

// attestationFromEnv, après comptesFromEnv et appsFromEnv. SHH_ATTESTATION : 0 (défaut), « mesure »
// (vérifie et compte, ne refuse rien) ou « exigee », qui refuse de démarrer si une plateforme manque.
// SHH_PLAY_CLE_FILE et SHH_PLAY_CLE_PUBLIQUE : clés de réponse de la Play Console, ensemble.
func attestationFromEnv(c *Config) error {
	switch v := os.Getenv("SHH_ATTESTATION"); v {
	case "", "0":
	case "mesure", "exigee":
		c.Attestation = v
	default:
		return fmt.Errorf("SHH_ATTESTATION invalide (0, mesure ou exigee): %q", v)
	}
	var err error
	if c.PlayCleFile, err = secretFile("SHH_PLAY_CLE_FILE", c.DataDir); err != nil {
		return err
	}
	if v := os.Getenv("SHH_PLAY_CLE_PUBLIQUE"); v != "" {
		der, _ := base64.StdEncoding.DecodeString(v)
		k, _ := x509.ParsePKIXPublicKey(der)
		var ok bool
		if c.PlayClePublique, ok = k.(*ecdsa.PublicKey); !ok || c.PlayClePublique.Curve != elliptic.P256() {
			return errors.New("SHH_PLAY_CLE_PUBLIQUE invalide (clé de vérification de la Play Console, en base64)")
		}
	}
	if (c.PlayCleFile == "") != (c.PlayClePublique == nil) {
		return errors.New("SHH_PLAY_CLE_FILE et SHH_PLAY_CLE_PUBLIQUE vont ensemble")
	}
	if c.Attestation != "" && !c.Comptes {
		return errors.New("SHH_ATTESTATION exige SHH_COMPTES=1")
	}
	if c.Attestation == "exigee" && (c.AppleAppIDs == nil || c.AndroidPaquet == "" || c.PlayCleFile == "") {
		return errors.New("SHH_ATTESTATION=exigee exige SHH_APPLE_APP_IDS, SHH_ANDROID_APP_PACKAGE, SHH_ANDROID_APP_SHA256, SHH_PLAY_CLE_FILE et SHH_PLAY_CLE_PUBLIQUE")
	}
	return nil
}

// telephoneFromEnv, après attestationFromEnv : bannissement du téléphone, sans effet tant que
// SHH_ATTESTATION n'est pas « exigee ». SHH_DEVICECHECK_CLE_FILE (clé .p8) et SHH_DEVICECHECK_CLE_ID (son
// identifiant, 10 caractères) vont ensemble ; l'équipe est celle de SHH_APPLE_APP_IDS.
// SHH_PLAY_COMPTE_FILE : compte de service autorisé à écrire le rappel d'appareil.
func telephoneFromEnv(c *Config) (err error) {
	if c.DeviceCheckCleFile, err = secretFile("SHH_DEVICECHECK_CLE_FILE", c.DataDir); err != nil {
		return err
	}
	if c.PlayCompteFile, err = secretFile("SHH_PLAY_COMPTE_FILE", c.DataDir); err != nil {
		return err
	}
	c.DeviceCheckCleID = os.Getenv("SHH_DEVICECHECK_CLE_ID")
	if (c.DeviceCheckCleFile == "") != (c.DeviceCheckCleID == "") {
		return errors.New("SHH_DEVICECHECK_CLE_FILE et SHH_DEVICECHECK_CLE_ID vont ensemble")
	}
	if c.DeviceCheckCleID != "" {
		if !cleAppleRe.MatchString(c.DeviceCheckCleID) {
			return fmt.Errorf("SHH_DEVICECHECK_CLE_ID invalide (10 caractères A-Z0-9): %q", c.DeviceCheckCleID)
		}
		if len(c.AppleAppIDs) == 0 || slices.ContainsFunc(c.AppleAppIDs, func(id string) bool { return id[:10] != c.AppleAppIDs[0][:10] }) {
			return errors.New("SHH_DEVICECHECK_CLE_FILE exige SHH_APPLE_APP_IDS, d'une seule équipe")
		}
	}
	if c.PlayCompteFile != "" && (c.AndroidPaquet == "" || c.PlayCleFile == "") {
		return errors.New("SHH_PLAY_COMPTE_FILE exige SHH_ANDROID_APP_PACKAGE et SHH_PLAY_CLE_FILE")
	}
	return nil
}

var (
	cleAppleRe  = regexp.MustCompile(`^[A-Z0-9]{10}$`)
	appleIDRe   = regexp.MustCompile(`^[A-Z0-9]{10}\.[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$`)
	paquetRe    = regexp.MustCompile(`^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$`)
	versionRe   = regexp.MustCompile(`^([0-9]{1,5})\.([0-9]{1,5})\.([0-9]{1,5})$`)
	empreinteRe = regexp.MustCompile(`^[0-9A-F]{2}(:[0-9A-F]{2}){31}$`)
)
