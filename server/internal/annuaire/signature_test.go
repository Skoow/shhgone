package annuaire

import (
	"bytes"
	"crypto/ed25519"
	"crypto/sha512"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"math/big"
	"os"
	"path/filepath"
	"testing"

	"github.com/skoow/shhdrop/server/internal/compte"
)

// vecteursDemande : sections de engine/vectors/demande-v3.json (produit par le moteur Rust,
// engine/salon/tests/demande.rs) qui concernent le serveur : entrées signées (graine du serveur
// des vecteurs), entrées refusées, clés de demandes certifiées et refusées.
type vecteursDemande struct {
	Constants struct {
		EtiquetteAnnuaire    string `json:"etiquette_annuaire"`
		EtiquetteCleDemandes string `json:"etiquette_cle_demandes"`
		TailleCleDemandes    int    `json:"taille_cle_demandes"`
		PseudoMax            int    `json:"pseudo_entree_max_octets"`
		RotationCleJours     uint32 `json:"rotation_cle_jours"`
		ValiditeCleJours     uint32 `json:"validite_cle_jours"`
		ToleranceJours       uint32 `json:"tolerance_jours"`
	} `json:"constants"`
	Entrees struct {
		Graine string `json:"serveur_graine"`
		Cle    string `json:"serveur_cle"`
		Cas    []struct {
			Label   string `json:"label"`
			Pseudo  string `json:"pseudo_hex"`
			IK      string `json:"ik"`
			Jour    uint32 `json:"jour"`
			Jetable bool   `json:"jetable"`
			Octets  string `json:"octets"`
		} `json:"cas"`
	} `json:"entrees"`
	RefusEntree []struct {
		Label  string `json:"label"`
		Octets string `json:"octets"`
		Error  string `json:"error"`
	} `json:"refus_entree"`
	Cles       []casCle `json:"cles_demandes"`
	RefusCle   []casCle `json:"refus_cle_demandes"`
	ClesJetons []struct {
		Label string `json:"label"`
		Sorte Sorte  `json:"sorte"`
		Jour  uint32 `json:"jour"`
		SPKI  string `json:"spki"`
		Sig   string `json:"sig"`
	} `json:"cles_jetons"`
}

// casCle : clé de demandes certifiée (ou non) jugée au jour auj ; Error vide : acceptée.
type casCle struct {
	Label       string `json:"label"`
	IK          string `json:"ik"`
	CleDemandes string `json:"cle_demandes"`
	Boite       string `json:"boite"`
	Jour        uint32 `json:"jour"`
	Sig         string `json:"sig"`
	Auj         uint32 `json:"auj"`
	Error       string `json:"error"`
}

func lireVecteurs(t testing.TB) vecteursDemande {
	t.Helper()
	b, err := os.ReadFile(filepath.Join("..", "..", "..", "engine", "vectors", "demande-v3.json"))
	if err != nil {
		t.Fatal(err)
	}
	var v vecteursDemande
	if err := json.Unmarshal(b, &v); err != nil {
		t.Fatal(err)
	}
	return v
}

func unhex(t testing.TB, s string) []byte {
	t.Helper()
	b, err := hex.DecodeString(s)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

// lireEntree : lecture de l'entrée signée telle que la fait le moteur (lire_entree_signee :
// longueur, champs, signature), sans la règle du pseudo, que le serveur applique avant de signer
// (compte.PseudoExactForme, EcrireEntree). Ici seulement : le serveur ne relit jamais une entrée.
func lireEntree(o []byte, cle ed25519.PublicKey) (pseudo []byte, ik [32]byte, jour uint32, ok bool) {
	if len(o) < 1 {
		return nil, ik, 0, false
	}
	l := int(o[0] &^ bitJetable)
	if l < 1 || l > PseudoMax || len(o) != 1+l+32+4+64 {
		return nil, ik, 0, false
	}
	pseudo = o[1 : 1+l]
	copy(ik[:], o[1+l:])
	jour = binary.BigEndian.Uint32(o[1+l+32:])
	sig := o[1+l+36:]
	if petitOrdre(sig[:32]) || !ed25519.Verify(cle, enonceEntree(pseudo, ik, jour, o[0]&bitJetable != 0), sig) {
		return nil, ik, 0, false
	}
	return pseudo, ik, jour, true
}

// Format exact du moteur (demande.rs, lire_entree_signee) : chaque cas de `entrees`, rejoué avec
// la graine du serveur du fichier, donne les mêmes octets (Ed25519 est déterministe), dont le
// pseudo non ASCII en NFC « Chloé ». Chaque cas de `refus_entree` : soit la signature ou le
// format sont faux, soit le pseudo signé est un de ceux que le serveur refuse de signer.
func TestEntreeSigneeVerifiable(t *testing.T) {
	v := lireVecteurs(t)
	if v.Constants.EtiquetteAnnuaire != EtiquetteAnnuaire || v.Constants.PseudoMax != PseudoMax {
		t.Fatal("constantes du moteur :", v.Constants)
	}
	s := NouveauSignataire([32]byte(unhex(t, v.Entrees.Graine)))
	pub := s.Publique()
	if hex.EncodeToString(pub[:]) != v.Entrees.Cle {
		t.Fatalf("clé du serveur %x, attendu %s", pub, v.Entrees.Cle)
	}
	chloe := false
	for _, c := range v.Entrees.Cas {
		p := unhex(t, c.Pseudo)
		ik := [32]byte(unhex(t, c.IK))
		got := s.entree(p, ik, c.Jour, c.Jetable)
		if hex.EncodeToString(got) != c.Octets {
			t.Errorf("%s : %x\nattendu %s", c.Label, got, c.Octets)
		}
		if _, _, _, ok := lireEntree(got, pub[:]); !ok {
			t.Errorf("%s : illisible", c.Label)
		}
		// « Chloé » en NFC : « é » précomposé (U+00E9), non ASCII.
		chloe = chloe || bytes.Equal(p, []byte("Chlo\u00e9"))
	}
	if !chloe {
		t.Fatal("vecteurs : pas de pseudo « Chloé »")
	}
	for _, c := range v.RefusEntree {
		if c.Error != "entree_invalide" {
			t.Fatalf("%s : %s", c.Label, c.Error)
		}
		o := unhex(t, c.Octets)
		p, _, _, ok := lireEntree(o, pub[:])
		if !ok {
			continue
		}
		// Signée pour de bon : EcrireEntree ne doit jamais la produire.
		if compte.PseudoExactForme(p) {
			t.Errorf("%s : pseudo %q signable", c.Label, p)
		}
	}
	// Bornes du format : 1 à 64 octets (entree seule ; EcrireEntree exige un pseudo de compte).
	for _, n := range []int{0, 65} {
		if compte.PseudoExactForme(bytes.Repeat([]byte("a"), n)) {
			t.Errorf("%d octets signables", n)
		}
	}
}

// Clés de jetons : Signataire.CleJetons refait les signatures de `cles_jetons` (graine du serveur
// des vecteurs), que le moteur vérifie (verifier_cle_jetons) avant d'utiliser une clé.
func TestCleJetonsVecteurs(t *testing.T) {
	v := lireVecteurs(t)
	if len(v.ClesJetons) == 0 {
		t.Fatal("vecteurs incomplets")
	}
	s := NouveauSignataire([32]byte(unhex(t, v.Entrees.Graine)))
	for _, c := range v.ClesJetons {
		if got := s.CleJetons(c.Sorte, c.Jour, unhex(t, c.SPKI)); hex.EncodeToString(got) != c.Sig {
			t.Errorf("%s : %x\nattendu %s", c.Label, got, c.Sig)
		}
	}
}

// Pseudos signés par EcrireEntree : exactement les pseudos de compte (A-Z, a-z, 0-9 et « _ »,
// 3 à 24) ; tout autre (blancs, contrôles, inversion de sens, étiquettes, non ASCII dont le serveur
// ne saurait pas vérifier la forme NFC) est refusé : le moteur n'a jamais à le refuser.
func TestPseudosSignes(t *testing.T) {
	for _, p := range []string{"lea", "Lea", "le_a", "Le_a2", "le__a", "lea_", "abcdefghijklmnopqrstuvwx"} {
		if !compte.PseudoExactForme([]byte(p)) {
			t.Errorf("%q refusé", p)
		}
	}
	for _, p := range []string{"", "a", " lea", "lea ", "le a", "lea\n", "le\x00a", "le\u202ea", "lea\U000E0041",
		"Chlo\u00e9", "Chloe\u0301", "abcdefghijklmnopqrstuvwxy", "-lea", "le-a", "ab", "_lea", "a__", "\xff\xfe"} {
		if compte.PseudoExactForme([]byte(p)) {
			t.Errorf("%q accepté", p)
		}
	}
}

// Certificat de la clé de demandes : Ed25519 de ik sur « shhgone/v4/cle-demandes » ‖ boîte ‖ jour ‖ clé
// (1 216 octets) ; mêmes verdicts que verifier_cle_demandes du moteur (verify_strict, puis âge)
// sur `cles_demandes` et `refus_cle_demandes`, plus les deux écarts connus entre ed25519.Verify
// et verify_strict : ik de petit ordre et R de petit ordre, que Go seul accepterait.
func TestCertCleRefuse(t *testing.T) {
	v := lireVecteurs(t)
	k := v.Constants
	if k.EtiquetteCleDemandes != EtiquetteCleDemandes || k.TailleCleDemandes != TailleCleDemandes ||
		k.RotationCleJours != RotationCleJours || k.ValiditeCleJours != ValiditeCleJours || k.ToleranceJours != ToleranceJours {
		t.Fatal("constantes du moteur :", k)
	}
	// Bien certifiées toutes ; acceptées ou périmées selon leur âge, comme dans le moteur.
	perimees := 0
	for _, c := range v.Cles {
		if !CleDemandesCertifiee(unhex(t, c.IK), [16]byte(unhex(t, c.Boite)), unhex(t, c.CleDemandes), c.Jour, unhex(t, c.Sig)) {
			t.Errorf("%s : certificat valide refusé", c.Label)
		}
		if c.Error != "" && c.Error != "cle_demandes_perimee" {
			t.Fatalf("%s : %s", c.Label, c.Error)
		}
		if cleRecente(c.Jour, c.Auj, ValiditeCleJours) != (c.Error == "") {
			t.Errorf("%s : âge mal jugé", c.Label)
		}
		if c.Error != "" {
			perimees++
		}
	}
	if len(v.Cles) < 8 || perimees < 4 || len(v.RefusCle) < 10 {
		t.Fatal("vecteurs incomplets")
	}
	vus := map[string]bool{}
	for _, c := range v.RefusCle {
		if c.Error != "cle_demandes_invalide" {
			t.Fatalf("%s : %s", c.Label, c.Error)
		}
		if CleDemandesCertifiee(unhex(t, c.IK), [16]byte(unhex(t, c.Boite)), unhex(t, c.CleDemandes), c.Jour, unhex(t, c.Sig)) {
			t.Errorf("%s : certificat accepté", c.Label)
		}
		vus[c.Label] = true
	}
	for _, l := range []string{"ik_petit_ordre", "certificat_version_2", "certificat_sans_jour", "certificat_sans_boite", "jour_autre", "boite_autre"} {
		if !vus[l] {
			t.Errorf("vecteurs : pas de cas %s", l)
		}
	}
	cle, boite, jour := unhex(t, v.Cles[0].CleDemandes), [16]byte(unhex(t, v.Cles[0].Boite)), v.Cles[0].Jour
	msg := append(binary.BigEndian.AppendUint32(append([]byte("shhgone/v4/cle-demandes"), boite[:]...), jour), cle...)

	// ik = point neutre, R = B, S = 1 : [S]B − [k]A = B pour tout message ; ed25519.Verify
	// l'accepte, verify_strict non.
	neutre := make([]byte, 32)
	neutre[0] = 1
	sig := append(bytes.Repeat([]byte{0x66}, 32), make([]byte, 32)...)
	sig[0], sig[32] = 0x58, 1
	if !ed25519.Verify(neutre, msg, sig) {
		t.Fatal("ed25519.Verify : la signature du point neutre devrait passer (écart à couvrir)")
	}
	if CleDemandesCertifiee(neutre, boite, cle, jour, sig) {
		t.Error("ik de petit ordre acceptée")
	}

	// Vraie clé, R = point neutre : S = k·a mod L, donc [S]B − [k]A = neutre = R.
	seed := bytes.Repeat([]byte{7}, 32)
	priv := ed25519.NewKeyFromSeed(seed)
	pub := priv.Public().(ed25519.PublicKey)
	hs := sha512.Sum512(seed)
	a := hs[:32]
	a[0] &= 248
	a[31] &= 127
	a[31] |= 64
	r := make([]byte, 32)
	r[0] = 1
	kh := sha512.Sum512(append(append(append([]byte{}, r...), pub...), msg...))
	l, _ := new(big.Int).SetString("7237005577332262213973186563042994240857116359379907606001950938285454250989", 10)
	s := new(big.Int).Mul(le(kh[:]), le(a))
	s.Mod(s, l)
	sig2 := append(r, versLE(s)...)
	if !ed25519.Verify(pub, msg, sig2) {
		t.Fatal("ed25519.Verify : R de petit ordre devrait passer (écart à couvrir)")
	}
	if CleDemandesCertifiee(pub, boite, cle, jour, sig2) {
		t.Error("R de petit ordre accepté")
	}
	// Tailles fausses : refus sans paniquer.
	good := v.Cles[0]
	if CleDemandesCertifiee(unhex(t, good.IK)[1:], boite, cle, jour, unhex(t, good.Sig)) ||
		CleDemandesCertifiee(unhex(t, good.IK), boite, cle, jour, unhex(t, good.Sig)[1:]) {
		t.Error("taille fausse acceptée")
	}
}

func le(b []byte) *big.Int {
	r := make([]byte, len(b))
	for i := range b {
		r[len(b)-1-i] = b[i]
	}
	return new(big.Int).SetBytes(r)
}

func versLE(x *big.Int) []byte {
	b := x.FillBytes(make([]byte, 32))
	for i, j := 0, 31; i < j; i, j = i+1, j-1 {
		b[i], b[j] = b[j], b[i]
	}
	return b
}

// Les 8 points de petit ordre, sous toutes leurs écritures (y non canonique, bit de signe) :
// refusés ; une clé ordinaire passe.
func TestPetitOrdre(t *testing.T) {
	if len(petitsOrdres) != 7 { // liste de libsodium (has_small_order)
		t.Fatal(len(petitsOrdres), "écritures")
	}
	for _, h := range petitsOrdres {
		for _, signe := range []byte{0, 0x80} {
			p := [32]byte(unhex(t, h))
			p[31] |= signe
			if !petitOrdre(p[:]) {
				t.Errorf("%x : non refusé", p)
			}
		}
	}
	pub := ed25519.NewKeyFromSeed(make([]byte, 32)).Public().(ed25519.PublicKey)
	if petitOrdre(pub) {
		t.Error("clé ordinaire refusée")
	}
}
