package compte

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"errors"
	"slices"
	"strings"
	"testing"
)

// Conception §21.5 : liste des pseudos réservés, sous leurs formes canoniques (squelette
// UTS #39 : « m » devient « rn »), exactement celles de constants.reserves de compte-v3.json.
func TestPseudoReserve(t *testing.T) {
	v := lireVecteursV3(t)
	var want []string
	for _, r := range v.Constants.Reserves {
		want = append(want, string(unhex(t, r.PCanonHex)))
	}
	if len(want) != 18 {
		t.Fatalf("%d réservés dans les vecteurs", len(want))
	}
	got := slices.Clone(reserves)
	slices.Sort(got)
	slices.Sort(want)
	if !slices.Equal(got, want) {
		t.Fatalf("reserves.txt = %q\nattendu       %q", got, want)
	}
	for _, w := range want {
		if _, err := clesTest(1).EmpreintePseudo([]byte(w)); !errors.Is(err, ErrPseudoReserve) {
			t.Errorf("%q : %v", w, err)
		}
	}
}

// interditsServeurVecteurs : vecteurs pseudo de compte-v3.json non réservés pour le moteur (liste
// commune reserves.txt) mais interdits par le serveur seul (interdits.txt) : « Admin2 » a un rôle
// à la fin (« bord adrnln », COMPTE-11, campagne d'essais du 6 décembre : « admin1 » refusé).
var interditsServeurVecteurs = map[string]bool{"non_reserve_suffixe": true}

// verifierInterditsServeurVecteurs : chaque exception est bien un vecteur non réservé pour le
// moteur, hors de reserves.txt, et refusé par interdits.txt (sinon l'exception est périmée).
func verifierInterditsServeurVecteurs(t *testing.T) {
	t.Helper()
	vus := 0
	for _, p := range lireVecteursV3(t).Pseudo {
		if !interditsServeurVecteurs[p.Label] {
			continue
		}
		vus++
		pc := string(unhex(t, p.PCanonHex))
		if p.Reserve || p.Error != "" || slices.Contains(reserves, pc) || !interdit(pc) {
			t.Errorf("%s : exception périmée (réservé %v, erreur %q, interdit %v)", p.Label, p.Reserve, p.Error, interdit(pc))
		}
	}
	if vus != len(interditsServeurVecteurs) {
		t.Errorf("exceptions trouvées dans les vecteurs : %d sur %d", vus, len(interditsServeurVecteurs))
	}
}

// Les p_canon des vecteurs pseudo sont acceptés (ou refusés comme réservés), et l'empreinte
// vaut HMAC-SHA-256(K_pseudo, « pseudo » ‖ 0 ‖ p_canon) ; même entrée, même empreinte.
func TestPseudoVecteurs(t *testing.T) {
	verifierInterditsServeurVecteurs(t)
	v := lireVecteursV3(t)
	c := clesTest(3)
	n, plusLong := 0, 0
	for _, p := range v.Pseudo {
		if p.Error != "" {
			continue
		}
		n++
		pc := unhex(t, p.PCanonHex)
		plusLong = max(plusLong, len(pc))
		e, err := c.EmpreintePseudo(pc)
		if p.Reserve || interditsServeurVecteurs[p.Label] {
			if !errors.Is(err, ErrPseudoReserve) {
				t.Errorf("%s : réservé accepté (%v)", p.Label, err)
			}
			continue
		}
		if err != nil {
			t.Errorf("%s : %v", p.Label, err)
			continue
		}
		m := hmac.New(sha256.New, c.Pseudo[:])
		m.Write(append([]byte("pseudo\x00"), pc...))
		if !bytes.Equal(e[:], m.Sum(nil)) {
			t.Errorf("%s : empreinte", p.Label)
		}
		if e2, _ := c.EmpreintePseudo(pc); e2 != e {
			t.Errorf("%s : empreinte instable", p.Label)
		}
		if e3, _ := clesTest(4).EmpreintePseudo(pc); e3 == e {
			t.Errorf("%s : autre clé, même empreinte", p.Label)
		}
	}
	if n < 20 {
		t.Fatalf("%d cas valides seulement", n)
	}
	// Pseudo en A-Z, a-z, 0-9 : un p_canon valide fait au plus 48 octets (24
	// caractères, « m » devenant « rn ») ; la borne du serveur (PseudoCanonMax) reste plus large.
	if plusLong < 2 || plusLong > PseudoCanonMax {
		t.Fatalf("p_canon le plus long des vecteurs : %d octets (borne %d)", plusLong, PseudoCanonMax)
	}
}

func TestEmpreintePseudoRefus(t *testing.T) {
	c := clesTest(5)
	for nom, pc := range map[string][]byte{
		"vide":           {},
		"nil":            nil,
		"513 octets":     []byte(strings.Repeat("a", PseudoCanonMax+1)),
		"UTF-8 invalide": {'a', 0xff, 'b'},
		"UTF-8 tronqué":  []byte("l\xc3"),
	} {
		if _, err := c.EmpreintePseudo(pc); !errors.Is(err, ErrPseudoCanon) {
			t.Errorf("%s : %v", nom, err)
		}
	}
	// Forme canonique : 2 à 48 octets, a-z sans i ni m, 2-9. (« adrnlnx » n'est plus ici : un rôle au
	// début du pseudo est refusé depuis COMPTE-11, campagne d'essais du 6 décembre ; « badrnlnton »
	// garde le rôle au milieu.)
	for _, ok := range []string{"ab", strings.Repeat("rn", 24), "lea", "badrnlnton", "z29"} {
		if _, err := c.EmpreintePseudo([]byte(ok)); err != nil {
			t.Errorf("%q refusé : %v", ok, err)
		}
	}
	for _, ko := range []string{"a", strings.Repeat("a", 49), "Lea", "LEA", "lia", "1ea", "0scar", "emma", "le a", "lé", "le-a", "le_a", "ｌｅａ", strings.Repeat("a", PseudoCanonMax)} {
		if _, err := c.EmpreintePseudo([]byte(ko)); !errors.Is(err, ErrPseudoCanon) {
			t.Errorf("%q : %v", ko, err)
		}
	}
	if PseudoCanonMax != 512 {
		t.Fatal("borne", PseudoCanonMax)
	}
}

// Rôles, marques, autorités et insultes refusés, sur la
// forme canonique du moteur (formes tirées de pseudo_canon : « m » → « rn », « 1 » et « i » → « l ») ;
// rôles et autorités en mot entier, marques et insultes aussi en sous-chaîne. Les mots courts
// ou ambigus (« nazi » dans « Nazim », « rapist » dans « therapist ») restent en mot entier.
func TestPseudoInterdits(t *testing.T) {
	c := clesTest(1)
	for _, p := range []string{
		"staff", "tearn", "root", "fondateur", "offlclal", "noreply", "postrnaster", "abuse", "securlty",
		"pollce", "gendarrnerle", "pharos", "gouvfr", "gouv",
		"shhgone", "leshhgoneofflclel", "shhdropsupport",
		"connard", "grosconnard", "salope", "encule", "nlquetarnere", "fuck", "motherfucker", "bltchx",
		"nazl", "raplst", "pute", "kkk", "l488",
		// COMPTE-11 (6 décembre) : rôles au début ou à la fin.
		"adrnlnl", "theadrnln", "supportteam", "support1", "rnoderateur2", "offlclelshh", "lesupport",
		// Revue Privixa (20 décembre) : mots qui imitent l'interface.
		"supprlrne", "cornptesupprlrne", "deleteduser", "lnconnu", "unknown", "anonyrne", "anonyrnous", "null",
		"undeflned", "tous", "everyone", "all", "personne", "self", "bot", "legal", "prlvacy", "drnca", "operator",
	} {
		if _, err := c.EmpreintePseudo([]byte(p)); !errors.Is(err, ErrPseudoReserve) {
			t.Errorf("%q accepté (%v)", p, err)
		}
	}
	for _, p := range []string{
		"lea", "constance", "dlspute", "badrnlnton", "technlque", "nazlrn", "scunthorpe", "theraplst",
		"cornputer", "grape", "rooted", "staffan", "pollces", "connaltre", "retardatalre", "shhg", "drop",
		"lesupportersduclub", "robot", "ballon", "tousslnt", "selfle", "nullard",
	} {
		if _, err := c.EmpreintePseudo([]byte(p)); err != nil {
			t.Errorf("%q refusé (%v)", p, err)
		}
	}
}

// Noms du service déguisés (décision du propriétaire, 28 décembre 2026) : chiffres pour des lettres,
// lettres doublées ou oubliées, une lettre d'écart avec Shhgone.
func TestPseudoDeguises(t *testing.T) {
	c := clesTest(1)
	refuse := func(p string) bool {
		canon, ok := CanonPseudo([]byte(p))
		if !ok {
			t.Fatalf("%q mal formé", p)
		}
		_, err := c.EmpreintePseudo(canon)
		return errors.Is(err, ErrPseudoReserve)
	}
	for _, p := range []string{
		"support", "Supp0rt", "5upport", "suppor7", "5upp0r7", "Suport", "Supportt", "su_pport", "Le_Suport", "suport24",
		"adm1n", "4dmin", "Addmin", "m0d3rateur", "0ff1c1el", "Oficiel", "offficiel",
		"Shhg0ne", "5hhgone", "shhg0n3", "Shgone", "Shhhgone", "shgone_aide", "Shhgon", "shhgome", "Shhqone", "hhgone",
		"5hhdrop", "Shdrop", "Aide", "4ide", "Service", "ServiceClient", "Assistance", "Equipe", "s3curite", "n4zi", "c0nn4rd",
	} {
		if !refuse(p) {
			t.Errorf("%q accepté", p)
		}
	}
	for _, p := range []string{
		"Lina", "Shone", "Sport", "Simone", "Gone", "Al", "Boot", "Nulle", "Lea75", "Max34", "karim7", "ines24", "Leo_54", "Aidez",
		"Serviceman", "Contessa", "Emma33", "Hugo2003", "Ashton", "Le_Supermarche", "Adele", "Admete",
	} {
		if refuse(p) {
			t.Errorf("%q refusé", p)
		}
	}
}

// interdits.txt : chaque ligne est « exact <forme> », « contient <forme> » ou « bord <forme> », forme canonique
// (minuscules, sans espace ni ponctuation ASCII, « i » déjà replié en « l ») ; aucune forme en double ; aucune forme
// « exact » n'est déjà dans reserves.txt (liste commune au moteur, à ne pas dédoubler ; une
// marque de reserves.txt peut être reprise en « contient »).
func TestListeInterdits(t *testing.T) {
	if len(interditsExacts) < 25 || len(interditsContient) < 20 {
		t.Fatal(len(interditsExacts), len(interditsContient))
	}
	vu := map[string]bool{}
	if len(interditsBord) < 5 {
		t.Fatal(len(interditsBord))
	}
	for i, f := range append(append(slices.Clone(interditsExacts), interditsContient...), interditsBord...) {
		if vu[f] || (i < len(interditsExacts) && slices.Contains(reserves, f)) || f == "" || strings.ToLower(f) != f || strings.ContainsAny(f, " .-_'i") {
			t.Errorf("forme %q", f)
		}
		vu[f] = true
	}
	if _, err := lireInterdits("exact a\nautre b\n"); err == nil {
		t.Fatal("ligne invalide acceptée")
	}
}
