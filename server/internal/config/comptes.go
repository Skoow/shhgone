package config

import (
	"encoding/base64"
	"errors"
	"fmt"
	"net/netip"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// comptesFromEnv : SHH_COMPTES et ses variables (conception du compte par passkey §6.2, §7.2,
// §17). Une valeur posée est vérifiée même compte désactivé (erreur visible au démarrage) ; les variables obligatoires ne le sont qu'avec SHH_COMPTES=1. Aucun fichier
// n'est lu ici : la clé est lue par compte.LireCles.
func comptesFromEnv(c *Config) error {
	switch v := os.Getenv("SHH_COMPTES"); v {
	case "", "0":
	case "1":
		c.Comptes = true
	default:
		return fmt.Errorf("SHH_COMPTES invalide (0 ou 1): %q", v)
	}
	switch v := os.Getenv("SHH_FICHIERS"); v {
	case "", "0":
	case "1":
		if !c.Comptes {
			return errors.New("SHH_FICHIERS=1 exige SHH_COMPTES=1 (fichiers de la messagerie)")
		}
		c.Fichiers = true
	default:
		return fmt.Errorf("SHH_FICHIERS invalide (0 ou 1): %q", v)
	}
	switch v := os.Getenv("SHH_SIGNALEMENTS"); v {
	case "", "0":
	case "1":
		if !c.Comptes {
			return errors.New("SHH_SIGNALEMENTS=1 exige SHH_COMPTES=1")
		}
		c.Signalements = true
	default:
		return fmt.Errorf("SHH_SIGNALEMENTS invalide (0 ou 1): %q", v)
	}
	switch v := os.Getenv("SHH_CANAUX"); v {
	case "", "0":
	case "1":
		if !c.Comptes {
			return errors.New("SHH_CANAUX=1 exige SHH_COMPTES=1")
		}
		c.Canaux = true
	default:
		return fmt.Errorf("SHH_CANAUX invalide (0 ou 1): %q", v)
	}
	switch v := os.Getenv("SHH_MOMENTS_PUBLICS"); v {
	case "", "0":
	case "1":
		if !c.Signalements || !c.Fichiers { // un Moment prend la place d'un fichier
			return errors.New("SHH_MOMENTS_PUBLICS=1 exige SHH_SIGNALEMENTS=1 et SHH_FICHIERS=1")
		}
		c.Moments = true
	default:
		return fmt.Errorf("SHH_MOMENTS_PUBLICS invalide (0 ou 1): %q", v)
	}
	if v := os.Getenv("SHH_COMPTES_JOUR"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || !digits(v) || v[0] == '0' || n < 1 || n > 100000 {
			return fmt.Errorf("SHH_COMPTES_JOUR invalide (entier de 1 à 100000, comptes créés par jour): %q", v)
		}
		c.ComptesJour = n
	}
	if v := os.Getenv("SHH_WEBAUTHN_ORIGINES_APPS"); v != "" {
		for _, o := range strings.Split(v, ",") {
			if !origineAndroidOK(o) {
				return fmt.Errorf("SHH_WEBAUTHN_ORIGINES_APPS invalide (android:apk-key-hash:<43 caractères base64url>, séparées par des virgules, sans espace): %q", o)
			}
			c.WebAuthnOriginesApps = append(c.WebAuthnOriginesApps, o)
		}
	}
	var err error
	if c.ComptesCleFile, err = secretFile("SHH_COMPTES_CLE_FILE", c.DataDir); err != nil {
		return err
	}
	if !c.Comptes {
		return nil
	}
	switch {
	case c.Origin == "":
		return errors.New("SHH_COMPTES=1 exige SHH_ORIGIN (origine publique du site, ex. https://shhgone.com)")
	case c.ComptesCleFile == "":
		return errors.New("SHH_COMPTES=1 exige SHH_COMPTES_CLE_FILE (fichier de 32 octets aléatoires, 0400 ou 0600, hors de SHH_DATA_DIR)")
	}
	// rp.id de WebAuthn = hôte de SHH_ORIGIN : les navigateurs refusent
	// une adresse IP comme rp.id (conception du compte par passkey §17) ; les tests du compte
	// tournent sur localhost.
	if h := RPID(c.Origin); h == "" {
		return fmt.Errorf("SHH_COMPTES=1 : l'hôte de SHH_ORIGIN (%q) est l'identifiant des passkeys (rp.id) ; "+
			"une adresse IP ne peut pas l'être (localhost pour les tests)", c.Origin)
	}
	return nil
}

// RPID : hôte de l'origine (sans port), ou "" si c'est une adresse IP ou une origine vide. C'est
// l'identifiant WebAuthn des passkeys : le changer les rend toutes inutilisables.
func RPID(origin string) string {
	_, hp, ok := strings.Cut(origin, "://")
	if !ok || hp == "" {
		return ""
	}
	h := hp
	if i := strings.LastIndexByte(hp, ':'); i >= 0 {
		h = hp[:i]
	}
	if _, err := netip.ParseAddr(h); err == nil || h == "" {
		return ""
	}
	return h
}

// origineAndroidOK : android:apk-key-hash: suivi de l'empreinte SHA-256 du certificat de
// signature de l'app, en base64url sans bourrage (43 caractères, forme canonique).
func origineAndroidOK(o string) bool {
	h, ok := strings.CutPrefix(o, "android:apk-key-hash:")
	if !ok || len(h) != 43 {
		return false
	}
	b, err := base64.RawURLEncoding.DecodeString(h)
	return err == nil && len(b) == 32 && base64.RawURLEncoding.EncodeToString(b) == h
}

// secretFile : chemin absolu d'un fichier secret, hors de SHH_DATA_DIR (comparaison sur les
// chemins nettoyés ; les liens symboliques ne sont pas suivis) : le dossier de données est
// sauvegardé et peut être copié, la clé doit rester à part (conception §5.2, §21.13).
func secretFile(name, dataDir string) (string, error) {
	p, err := absDir(name, os.Getenv(name))
	if err != nil || p == "" {
		return p, err
	}
	if rel, err := filepath.Rel(dataDir, p); err == nil && rel != ".." && !strings.HasPrefix(rel, "../") {
		return "", fmt.Errorf("%s doit être hors de SHH_DATA_DIR : %q", name, p)
	}
	return p, nil
}
