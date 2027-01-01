// Package compte : compte par passkey et clé de récupération, sans e-mail, pour la messagerie
// (conception docs/conception/specs/2026-11-22-compte-passkey-design.md). Le serveur ne reçoit
// jamais la sortie PRF d'une passkey, la clé de récupération ni la clé du compte : seulement les
// clés publiques des passkeys, des enveloppes chiffrées par l'appareil et l'empreinte v_r.
package compte

import (
	"crypto/hkdf"
	"crypto/hmac"
	"crypto/sha256"
	"fmt"
	"io"
	"os"
)

// Cles : sous-clés de K_serveur, HKDF-SHA-256 à sel vide (conception du compte §5.2, §21.2.2).
// K_pseudo (« shhdrop/v2/serveur/compte/pseudo », inchangée) ; graine Ed25519 de la clé qui signe
// les entrées de l'annuaire (« shhgone/v1/serveur/annuaire », messagerie étape 1, internal/annuaire).
// Les sous-clés email, mdp, totp et sequestre ont disparu avec l'e-mail (conception du compte par
// passkey §7.4) : perdre K_serveur perd l'unicité des pseudos et la clé de l'annuaire (les entrées
// déjà signées ne se vérifient plus), plus les comptes.
type Cles struct {
	Pseudo   [32]byte // p_exact
	Annuaire [32]byte // graine Ed25519 de l'annuaire
	// Signalements : empreintes de qui signale (annuaire/signalements.go).
	Signalements [32]byte
	// Canaux : graine de la clé HPKE qui ouvre, à un signalement, le bloc de l'auteur d'une publication (annuaire/canaux.go).
	Canaux [32]byte
}

// LireSecret : fichier ordinaire de 32 octets exactement, droits 0400 ou 0600, désigné par le réglage
// nom ; à effacer (clear) après usage. Messages pour l'exploitant : le chemin seulement.
func LireSecret(nom, chemin string) ([]byte, error) {
	k, err := LireFichierSecret(nom, chemin, 33)
	if err != nil {
		return nil, err
	}
	if len(k) != 32 {
		clear(k)
		return nil, fmt.Errorf("%s %s : exactement 32 octets attendus", nom, chemin)
	}
	if [32]byte(k) == [32]byte{} {
		return nil, fmt.Errorf("%s %s : clé nulle (32 zéros)", nom, chemin)
	}
	return k, nil
}

// LireFichierSecret : comme LireSecret, sans longueur imposée ; max octets lus au plus.
func LireFichierSecret(nom, chemin string, max int64) ([]byte, error) {
	f, err := os.Open(chemin)
	if err != nil {
		return nil, fmt.Errorf("%s %s illisible", nom, chemin)
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil || !st.Mode().IsRegular() {
		return nil, fmt.Errorf("%s %s : fichier ordinaire attendu", nom, chemin)
	}
	if st.Mode().Perm()&^0o600 != 0 {
		return nil, fmt.Errorf("%s %s : droits %o, attendu 0400 ou 0600 (chmod 0400)", nom, chemin, st.Mode().Perm())
	}
	b, err := io.ReadAll(io.LimitReader(f, max))
	if err != nil {
		return nil, fmt.Errorf("%s %s illisible", nom, chemin)
	}
	return b, nil
}

// LireCles lit K_serveur et en tire les sous-clés ; le tampon de K_serveur est effacé.
func LireCles(chemin string) (Cles, error) {
	k, err := LireSecret("SHH_COMPTES_CLE_FILE", chemin)
	if err != nil {
		return Cles{}, err
	}
	defer clear(k)
	var c Cles
	for _, sk := range []struct {
		dst       *[32]byte
		etiquette string
	}{{&c.Pseudo, "shhdrop/v2/serveur/compte/pseudo"}, {&c.Annuaire, "shhgone/v1/serveur/annuaire"},
		{&c.Signalements, "shhgone/v1/serveur/signalements"}, {&c.Canaux, "shhgone/v1/serveur/canaux"}} {
		d, err := hkdf.Key(sha256.New, k, nil, sk.etiquette, 32)
		if err != nil {
			return Cles{}, err
		}
		copy(sk.dst[:], d)
		clear(d)
	}
	return c, nil
}

// empreinte : HMAC-SHA-256(cle, etiquette ‖ 0x00 ‖ v).
func empreinte(cle []byte, etiquette string, v []byte) [32]byte {
	m := hmac.New(sha256.New, cle)
	m.Write([]byte(etiquette))
	m.Write([]byte{0})
	m.Write(v)
	return [32]byte(m.Sum(nil))
}
