package adminui

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"strings"
	"testing"
	"time"
)

// maintenant : heure fixe des essais d'entretien.
var maintenant = time.Unix(1_800_000_000, 0)

func ilYa(d time.Duration) int64 { return maintenant.Add(-d).Unix() }

const commitTest = "0123456789abcdef0123456789abcdef01234567"

// ecrireEntretien : fichier d'état dans un dossier temporaire, rendu par son chemin.
func ecrireEntretien(t *testing.T, contenu string) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), "entretien.json")
	if err := os.WriteFile(p, []byte(contenu), 0o644); err != nil {
		t.Fatal(err)
	}
	return p
}

func sysJSON(ecrit int64, maj, secu int, reboot bool, retard int) string {
	return fmt.Sprintf(`{"ecrit":%d,"maj":%d,"maj_securite":%d,"redemarrage":%t,"retard":%d}`, ecrit, maj, secu, reboot, retard)
}

// depJSON : section des dépendances ; failles : objets JSON séparés par des virgules.
func depJSON(lu bool, controle int64, failles string) string {
	return fmt.Sprintf(`{"ecrit":%d,"lu":%t,"date_controle":%d,"commit":"%s","ecosystemes":[`+
		`{"nom":"go","paquets":42,"failles":0,"toutes":true},{"nom":"npm","paquets":12,"failles":0,"toutes":false},`+
		`{"nom":"crates","paquets":240,"failles":1,"toutes":true}],"failles":[%s]}`, ilYa(time.Minute), lu, controle, commitTest, failles)
}

func faille(avis string, jusqua int64) string {
	return fmt.Sprintf(`{"eco":"crates","paquet":"crypto-bigint","version":"0.5.5","avis":"%s","gravite":"","accepte_jusqua":%d}`, avis, jusqua)
}

// complet : un fichier tout vert, modifiable section par section.
func complet(sauv, dep, sys, deps string) string {
	if sauv == "" {
		sauv = fmt.Sprintf(`{"ecrit":%d,"tentative":%d,"reussie":true,"derniere_reussite":%d}`, ilYa(2*time.Hour), ilYa(2*time.Hour), ilYa(2*time.Hour))
	}
	if dep == "" {
		dep = fmt.Sprintf(`{"ecrit":%d,"date":%d,"version":"1.4.2","commit":"%s","reussi":true,"retour_arriere":false,"retour_auto":false}`,
			ilYa(48*time.Hour), ilYa(48*time.Hour), commitTest)
	}
	if sys == "" {
		sys = sysJSON(ilYa(10*time.Minute), 0, 0, false, 0)
	}
	if deps == "" {
		deps = depJSON(true, ilYa(5*time.Hour), "")
	}
	return fmt.Sprintf(`{"v":1,"sauvegarde":%s,"deploiement":%s,"systeme":%s,"dependances":%s}`, sauv, dep, sys, deps)
}

func niveaux(e Entretien) [6]string {
	return [6]string{e.Sauvegarde.Niveau, e.Deploiement.Niveau, e.Systeme.Niveau, e.Redemarrage.Niveau,
		e.Service.Niveau, e.Dependances.Niveau}
}

func tousNeutres(t *testing.T, e Entretien) {
	t.Helper()
	for i, n := range niveaux(e) {
		if n != NivNeutre {
			t.Fatalf("point %d : niveau %q au lieu de « neutre » (%+v)", i, n, e)
		}
	}
}

// Non configuré, absent, trop gros, illisible : tout « inconnu » (neutre), rien n'échoue.
func TestEntretienAbsentOuInvalide(t *testing.T) {
	e := LireEntretien("", maintenant)
	if e.Fichier != "non_configure" {
		t.Fatalf("vide : %q", e.Fichier)
	}
	tousNeutres(t, e)
	e = LireEntretien(filepath.Join(t.TempDir(), "absent.json"), maintenant)
	if e.Fichier != "absent" {
		t.Fatalf("absent : %q", e.Fichier)
	}
	tousNeutres(t, e)
	e = LireEntretien(t.TempDir(), maintenant) // un dossier : illisible
	if e.Fichier != "invalide" {
		t.Fatalf("dossier : %q", e.Fichier)
	}
	gros := `{"v":1` + strings.Repeat(" ", MaxEntretien) + `}`
	if e = LireEntretien(ecrireEntretien(t, gros), maintenant); e.Fichier != "invalide" {
		t.Fatalf("trop gros : %q", e.Fichier)
	}
	tousNeutres(t, e)
	fut := maintenant.Add(time.Hour).Unix()
	beaucoup := strings.TrimSuffix(strings.Repeat(faille("RUSTSEC-2026-0387", 0)+",", maxFailles+1), ",")
	mauvais := map[string]string{
		"pas du JSON":        `{"v":1,`,
		"version 2":          `{"v":2}`,
		"sans version":       `{}`,
		"champ inconnu":      `{"v":1,"adresse":"198.51.100.7"}`,
		"champ inconnu sous": strings.Replace(complet("", "", "", ""), `"reussie":true`, `"reussie":true,"compte":"debian"`, 1),
		"objet en trop":      `{"v":1}{"v":1}`,
		"tableau":            `[1]`,
		"date future":        complet(fmt.Sprintf(`{"ecrit":%d,"tentative":0,"reussie":true,"derniere_reussite":0}`, fut), "", "", ""),
		"date négative":      complet(fmt.Sprintf(`{"ecrit":%d,"tentative":-1,"reussie":true,"derniere_reussite":0}`, ilYa(time.Hour)), "", "", ""),
		"ecrit nul":          complet(`{"ecrit":0,"tentative":0,"reussie":true,"derniere_reussite":0}`, "", "", ""),
		"type faux":          complet(fmt.Sprintf(`{"ecrit":%d,"tentative":0,"reussie":"oui","derniere_reussite":0}`, ilYa(time.Hour)), "", "", ""),
		"commit court":       strings.Replace(complet("", "", "", ""), `"commit":"`+commitTest+`","reussi"`, `"commit":"abc","reussi"`, 1),
		"version piégée":     strings.Replace(complet("", "", "", ""), `"1.4.2"`, `"<script>"`, 1),
		"sécurité > total":   complet("", "", sysJSON(ilYa(time.Minute), 1, 2, false, 0), ""),
		"nombre énorme":      complet("", "", sysJSON(ilYa(time.Minute), 99999999, 0, false, 0), ""),
		"retard -2":          complet("", "", sysJSON(ilYa(time.Minute), 0, 0, false, -2), ""),
		"paquet piégé":       complet("", "", "", depJSON(true, ilYa(time.Hour), strings.Replace(faille("X-1", 0), "crypto-bigint", "<b>x", 1))),
		"avis piégé":         complet("", "", "", depJSON(true, ilYa(time.Hour), faille(`a\"b`, 0))),
		"gravité inconnue":   complet("", "", "", depJSON(true, ilYa(time.Hour), strings.Replace(faille("X-1", 0), `"gravite":""`, `"gravite":"TERRIBLE"`, 1))),
		"écosystème inconnu": complet("", "", "", depJSON(true, ilYa(time.Hour), strings.Replace(faille("X-1", 0), `"crates"`, `"pypi"`, 1))),
		"écosystème doublé":  complet("", "", "", strings.Replace(depJSON(true, ilYa(time.Hour), ""), `"nom":"npm"`, `"nom":"go"`, 1)),
		"trop de failles":    complet("", "", "", depJSON(true, ilYa(time.Hour), beaucoup)),
	}
	for nom, c := range mauvais {
		e := LireEntretien(ecrireEntretien(t, c), maintenant)
		if e.Fichier != "invalide" {
			t.Errorf("%s : accepté (%q)", nom, e.Fichier)
			continue
		}
		tousNeutres(t, e)
	}
}

// Tout vert.
func TestEntretienVert(t *testing.T) {
	e := LireEntretien(ecrireEntretien(t, complet("", "", "", "")), maintenant)
	if e.Fichier != "lu" {
		t.Fatalf("fichier %q", e.Fichier)
	}
	for i, n := range niveaux(e) {
		if n != NivOK {
			t.Fatalf("point %d : %q (%+v)", i, n, e)
		}
	}
	if e.Deploiement.Version != "1.4.2" || e.Deploiement.Commit != commitTest || e.Deploiement.Etat != "reussi" {
		t.Fatalf("déploiement %+v", e.Deploiement)
	}
	if e.Sauvegarde.Etat != "reussie" || e.Sauvegarde.Reussite != ilYa(2*time.Hour) {
		t.Fatalf("sauvegarde %+v", e.Sauvegarde)
	}
	if e.Dependances.Etat != "aucune" || len(e.Dependances.Ecosystemes) != 3 || e.Dependances.Ecosystemes[2].Paquets != 240 {
		t.Fatalf("dépendances %+v", e.Dependances)
	}
}

// Exception datée à plus de 2 ans (faute de frappe) : seules les dépendances sont inconnues.
func TestEntretienExceptionTropLoin(t *testing.T) {
	e := LireEntretien(ecrireEntretien(t, complet("", "", "", depJSON(true, ilYa(time.Hour),
		faille("X-1", maintenant.Add(3*366*24*time.Hour).Unix())))), maintenant)
	if e.Fichier != "lu" || e.Sauvegarde.Etat != "reussie" || e.Dependances.Niveau != NivNeutre || len(e.Dependances.Failles) != 0 {
		t.Fatalf("%q, sauvegarde %+v, dépendances %+v", e.Fichier, e.Sauvegarde, e.Dependances)
	}
}

// Sauvegarde : âge et réussite (une par jour : orange après 26 h, rouge après 50 h ou échec).
func TestEntretienSauvegarde(t *testing.T) {
	sauv := func(reussie bool, tentative, reussite int64) string {
		return fmt.Sprintf(`{"ecrit":%d,"tentative":%d,"reussie":%t,"derniere_reussite":%d}`, tentative, tentative, reussie, reussite)
	}
	cas := []struct {
		nom, contenu, niveau, etat string
	}{
		{"récente", sauv(true, ilYa(25*time.Hour), ilYa(25*time.Hour)), NivOK, "reussie"},
		{"un passage manqué", sauv(true, ilYa(30*time.Hour), ilYa(30*time.Hour)), NivAttention, "ancienne"},
		{"deux passages manqués", sauv(true, ilYa(51*time.Hour), ilYa(51*time.Hour)), NivGrave, "ancienne"},
		{"dernier essai raté", sauv(false, ilYa(time.Hour), ilYa(25*time.Hour)), NivGrave, "echec"},
		{"jamais réussie", sauv(true, ilYa(time.Hour), 0), NivGrave, "aucune"},
	}
	for _, c := range cas {
		e := LireEntretien(ecrireEntretien(t, complet(c.contenu, "", "", "")), maintenant)
		if e.Sauvegarde.Niveau != c.niveau || e.Sauvegarde.Etat != c.etat {
			t.Errorf("%s : %+v", c.nom, e.Sauvegarde)
		}
	}
}

// Mise en ligne : réussie, retour arrière voulu, échec avec ou sans retour automatique.
func TestEntretienDeploiement(t *testing.T) {
	dep := func(reussi, retour, auto bool) string {
		return fmt.Sprintf(`{"ecrit":%d,"date":%d,"version":"preprod","commit":"%s","reussi":%t,"retour_arriere":%t,"retour_auto":%t}`,
			ilYa(time.Hour), ilYa(time.Hour), commitTest, reussi, retour, auto)
	}
	cas := []struct {
		contenu, niveau, etat string
	}{
		{dep(true, false, false), NivOK, "reussi"},
		{dep(true, true, false), NivOK, "retour_arriere"},
		{dep(false, false, true), NivAttention, "echec_retour_fait"},
		{dep(false, false, false), NivGrave, "echec"},
	}
	for _, c := range cas {
		e := LireEntretien(ecrireEntretien(t, complet("", c.contenu, "", "")), maintenant)
		if e.Deploiement.Niveau != c.niveau || e.Deploiement.Etat != c.etat || e.Deploiement.Version != "preprod" {
			t.Errorf("%s : %+v", c.contenu, e.Deploiement)
		}
	}
}

// Système : paquets en attente, redémarrage, retard ; section trop vieille : inconnu.
func TestEntretienSysteme(t *testing.T) {
	e := LireEntretien(ecrireEntretien(t, complet("", "", sysJSON(ilYa(20*time.Minute), 3, 1, true, 2), "")), maintenant)
	if e.Systeme.Niveau != NivAttention || e.Systeme.Etat != "en_attente" || e.Systeme.Maj != 3 || e.Systeme.MajSecurite != 1 {
		t.Fatalf("système %+v", e.Systeme)
	}
	if e.Redemarrage.Niveau != NivAttention || e.Redemarrage.Etat != "oui" {
		t.Fatalf("redémarrage %+v", e.Redemarrage)
	}
	if e.Service.Niveau != NivAttention || e.Service.Retard != 2 {
		t.Fatalf("service %+v", e.Service)
	}
	if e = LireEntretien(ecrireEntretien(t, complet("", "", sysJSON(ilYa(time.Minute), 0, 0, false, -1), "")), maintenant); e.Service.Niveau != NivNeutre || e.Systeme.Niveau != NivOK {
		t.Fatalf("retard inconnu : %+v %+v", e.Service, e.Systeme)
	}
	e = LireEntretien(ecrireEntretien(t, complet("", "", sysJSON(ilYa(3*time.Hour), 0, 0, false, 0), "")), maintenant)
	if e.Systeme.Etat != "inconnu" || e.Redemarrage.Niveau != NivNeutre || e.Service.Niveau != NivNeutre {
		t.Fatalf("vieux : %+v %+v %+v", e.Systeme, e.Redemarrage, e.Service)
	}
	// Horloge : synchronisée, non (grave : les apps se fient à l'heure du serveur), illisible ou trop vieille.
	for _, c := range []struct {
		champ string
		age   time.Duration
		want  EntHorloge
	}{
		{`,"horloge":true`, time.Minute, EntHorloge{NivOK, "oui"}},
		{`,"horloge":false`, time.Minute, EntHorloge{NivGrave, "non"}},
		{`,"horloge":null`, time.Minute, EntHorloge{NivNeutre, "inconnu"}},
		{``, time.Minute, EntHorloge{NivNeutre, "inconnu"}},
		{`,"horloge":true`, 3 * time.Hour, EntHorloge{NivNeutre, "inconnu"}},
	} {
		sys := strings.TrimSuffix(sysJSON(ilYa(c.age), 0, 0, false, 0), "}") + c.champ + "}"
		if e := LireEntretien(ecrireEntretien(t, complet("", "", sys, "")), maintenant); e.Fichier != "lu" || e.Horloge != c.want {
			t.Errorf("%q : %s %+v", c.champ, e.Fichier, e.Horloge)
		}
	}
}

// Dépendances (OSV) : aucune faille, faille ouverte (rouge), acceptée avant sa date de réexamen
// (vert, « acceptée jusqu'au »), acceptée mais date passée (rouge), OSV injoignable (orange,
// jamais rouge à tort ; rouge seulement pour une faille ouverte du dernier contrôle réussi),
// contrôle trop vieux (orange).
func TestEntretienDependances(t *testing.T) {
	demain := maintenant.Add(24 * time.Hour).Truncate(24 * time.Hour).Unix()
	aujourdhui := maintenant.Truncate(24 * time.Hour).Unix()
	hier := maintenant.Add(-24 * time.Hour).Truncate(24 * time.Hour).Unix()
	recent := ilYa(5 * time.Hour)
	cas := []struct {
		nom, contenu, niveau, etat string
	}{
		{"aucune", depJSON(true, recent, ""), NivOK, "aucune"},
		{"ouverte", depJSON(true, recent, faille("RUSTSEC-2026-0001", 0)), NivGrave, "failles"},
		{"acceptée", depJSON(true, recent, faille("RUSTSEC-2026-0387", demain)), NivOK, "acceptees"},
		{"acceptée jusqu'à aujourd'hui", depJSON(true, recent, faille("RUSTSEC-2026-0387", aujourdhui)), NivOK, "acceptees"},
		{"acceptation dépassée", depJSON(true, recent, faille("RUSTSEC-2026-0387", hier)), NivGrave, "failles"},
		{"une ouverte, une acceptée", depJSON(true, recent, faille("RUSTSEC-2026-0387", demain)+","+faille("GHSA-abcd-efgh-ijkl", 0)), NivGrave, "failles"},
		{"injoignable", depJSON(false, 0, ""), NivAttention, "injoignable"},
		// Dernier essai raté : les failles du dernier contrôle réussi restent rouges, les seules
		// acceptées ne rendent pas le vert (on ne sait pas s'il y en a de nouvelles).
		{"essai raté, faille ouverte connue", depJSON(false, recent, faille("X-1", 0)), NivGrave, "failles"},
		{"essai raté, faille acceptée connue", depJSON(false, recent, faille("RUSTSEC-2026-0387", demain)), NivAttention, "injoignable"},
		{"essai raté, rien de connu", depJSON(false, recent, ""), NivAttention, "injoignable"},
		{"ancien", depJSON(true, ilYa(4*24*time.Hour), ""), NivAttention, "ancien"},
		{"ancien avec faille ouverte", depJSON(true, ilYa(4*24*time.Hour), faille("X-1", 0)), NivGrave, "failles"},
	}
	for _, c := range cas {
		e := LireEntretien(ecrireEntretien(t, complet("", "", "", c.contenu)), maintenant)
		rate := strings.HasPrefix(c.nom, "essai raté") || c.nom == "injoignable"
		if e.Fichier != "lu" || e.Dependances.Niveau != c.niveau || e.Dependances.Etat != c.etat || e.Dependances.EssaiRate != rate {
			t.Errorf("%s : %q %+v", c.nom, e.Fichier, e.Dependances)
		}
	}
	e := LireEntretien(ecrireEntretien(t, complet("", "", "", depJSON(true, recent, faille("RUSTSEC-2026-0387", demain)))), maintenant)
	f := e.Dependances.Failles
	if len(f) != 1 || !f[0].Acceptee || f[0].AccepteJusqua != demain || f[0].Paquet != "crypto-bigint" || f[0].Avis != "RUSTSEC-2026-0387" {
		t.Fatalf("faille acceptée : %+v", f)
	}
}

// Le serveur ne voit rien de plus : la réponse ne porte que des nombres, des booléens et des
// chaînes de formes fixes (niveaux, états, version, commit, noms et versions de paquets publics,
// identifiants d'avis). Le type est vérifié champ par champ : une chaîne ajoutée plus tard fait
// échouer ce test.
func TestEntretienQueDesFormesFixes(t *testing.T) {
	permises := map[string]*regexp.Regexp{
		"Fichier": regexp.MustCompile(`^(lu|absent|invalide|non_configure)$`),
		"Niveau":  regexp.MustCompile(`^(ok|attention|grave|neutre)$`),
		"Etat":    regexp.MustCompile(`^[a-z_]{2,24}$`),
		"Version": regexp.MustCompile(`^(|[A-Za-z0-9][A-Za-z0-9.+_~-]{0,63})$`),
		"Commit":  regexp.MustCompile(`^(|[0-9a-f]{40})$`),
		// Actions (D42-72) : empreinte d'image d'une Release signée.
		"Empreinte": regexp.MustCompile(`^(|sha256:[0-9a-f]{64})$`),
		"Nom":       regexp.MustCompile(`^(go|npm|crates)$`),
		"Eco":       regexp.MustCompile(`^(go|npm|crates)$`),
		"Paquet":    regexp.MustCompile(`^[A-Za-z0-9@][A-Za-z0-9@/._+~-]{0,213}$`),
		"Avis":      regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._:-]{1,63}$`),
		"Gravite":   regexp.MustCompile(`^(|LOW|MODERATE|MEDIUM|HIGH|CRITICAL)$`),
	}
	var voir func(nom string, v reflect.Value)
	voir = func(nom string, v reflect.Value) {
		switch v.Kind() {
		case reflect.Struct:
			for i := 0; i < v.NumField(); i++ {
				voir(v.Type().Field(i).Name, v.Field(i))
			}
		case reflect.Slice:
			for i := 0; i < v.Len(); i++ {
				voir(nom, v.Index(i))
			}
		case reflect.Map:
			t.Errorf("table non prévue : %s", nom)
		case reflect.String:
			re := permises[nom]
			if re == nil || !re.MatchString(v.String()) {
				t.Errorf("chaîne non prévue : %s = %q", nom, v.String())
			}
		case reflect.Bool, reflect.Int64:
		default:
			t.Errorf("type non prévu : %s (%s)", nom, v.Kind())
		}
	}
	deps := depJSON(true, ilYa(time.Hour), faille("RUSTSEC-2026-0387", 0)+
		`,{"eco":"npm","paquet":"@scope/paquet","version":"1.2.3-beta.1","avis":"GHSA-abcd-efgh-ijkl","gravite":"HIGH","accepte_jusqua":0}`+
		`,{"eco":"go","paquet":"golang.org/x/net","version":"v0.30.0","avis":"GO-2026-1234","gravite":"","accepte_jusqua":0}`)
	for _, c := range []string{complet("", "", "", ""), complet("", "", sysJSON(ilYa(time.Minute), 3, 1, true, 2), deps)} {
		e := LireEntretien(ecrireEntretien(t, c), maintenant)
		if e.Fichier != "lu" {
			t.Fatalf("fichier %q", e.Fichier)
		}
		voir("", reflect.ValueOf(e))
	}
	voir("", reflect.ValueOf(LireEntretien("", maintenant)))
	// Avec les résultats des boutons d'action (D42-72).
	act := fmt.Sprintf(`,"actions":{"ecrit":%d,"site":{"etat":"pret","debut":%d,"fin":%d,"refus":0,"version":"1.5.0","empreinte":"sha256:%064x"},`+
		`"systeme":{"etat":"reussie","debut":%d,"fin":%d,"refus":0,"paquets":3,"redemarrage":true}}}`,
		ilYa(time.Minute), ilYa(time.Hour), ilYa(time.Hour), 9, ilYa(time.Hour), ilYa(time.Hour))
	c := complet("", "", "", "")
	e := LireEntretien(ecrireEntretien(t, c[:len(c)-1]+act), maintenant)
	if e.Fichier != "lu" || e.Actions.Site.Etat != "pret" {
		t.Fatalf("actions : %q %+v", e.Fichier, e.Actions)
	}
	voir("", reflect.ValueOf(e))
}

// Route : GET /api/entretien, jeton exigé (refus uniforme sans lui), fichier relu à chaque
// demande.
func TestEntretienRoute(t *testing.T) {
	p := ecrireEntretien(t, complet("", "", "", ""))
	b := nouveauBanc()
	b.h = New(Config{TokenHash: sha256.Sum256([]byte(jeton)), State: func() (State, error) { return State{}, nil },
		EntretienFile: p, Now: func() time.Time { return maintenant }})
	ref := b.faire(req{method: "GET", path: "/api/nimporte"})
	sans := b.faire(req{method: "GET", path: "/api/entretien"})
	if sans.Code != ref.Code || sans.Body.String() != ref.Body.String() {
		t.Fatalf("sans jeton : %d %q", sans.Code, sans.Body.String())
	}
	w := b.faire(req{method: "GET", path: "/api/entretien", hdr: [][2]string{bon()}})
	var e Entretien
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &e) != nil || e.Fichier != "lu" || e.Sauvegarde.Niveau != NivOK {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	if err := os.WriteFile(p, []byte(`{"v":1,"x":1}`), 0o644); err != nil {
		t.Fatal(err)
	}
	w = b.faire(req{method: "GET", path: "/api/entretien", hdr: [][2]string{bon()}})
	if json.Unmarshal(w.Body.Bytes(), &e) != nil || e.Fichier != "invalide" {
		t.Fatalf("relu : %s", w.Body.String())
	}
	if w := b.faire(req{method: "POST", path: "/api/entretien", hdr: [][2]string{bon()}}); w.Code != ref.Code {
		t.Fatalf("POST : %d", w.Code)
	}
}

// Fichier écrit par les vrais scripts de la machine (deploy/entretien.sh, dependances.sh avec une
// fausse API OSV sur les dépendances de ce dépôt, noter_deploiement après un échec avec retour
// automatique) : le serveur l'accepte tel quel. Si la forme écrite par les scripts change, ce
// fichier doit être régénéré, et ce test dit si le serveur suit.
func TestEntretienFichierDesScripts(t *testing.T) {
	p := filepath.Join("testdata", "entretien-scripts.json")
	b, err := os.ReadFile(p)
	if err != nil {
		t.Fatal(err)
	}
	var brut struct {
		Deploiement struct {
			Date int64 `json:"date"`
		} `json:"deploiement"`
	}
	if err := json.Unmarshal(b, &brut); err != nil || brut.Deploiement.Date == 0 {
		t.Fatalf("fixture : %v", err)
	}
	now := time.Unix(brut.Deploiement.Date+60, 0)
	e := LireEntretien(p, now)
	if e.Fichier != "lu" || e.Sauvegarde.Etat != "reussie" || e.Deploiement.Etat != "echec_retour_fait" ||
		e.Systeme.Etat != "en_attente" || e.Systeme.MajSecurite != 1 || e.Redemarrage.Etat != "oui" || e.Service.Etat != "inconnu" {
		t.Fatalf("%+v", e)
	}
	d := e.Dependances
	if d.Etat != "acceptees" || d.EssaiRate || len(d.Ecosystemes) != 3 || len(d.Failles) == 0 {
		t.Fatalf("dépendances : %+v", d)
	}
	for _, f := range d.Failles {
		if !f.Acceptee || f.Avis != "RUSTSEC-2026-0387" || f.Gravite != "HIGH" {
			t.Fatalf("faille : %+v", f)
		}
	}
	// Après la date de réexamen (11 décembre 2026, jour compris) : rouge.
	if e := LireEntretien(p, time.Date(2026, 12, 12, 0, 0, 1, 0, time.UTC)); e.Fichier != "lu" || e.Dependances.Etat != "failles" {
		t.Fatalf("après réexamen : %q %+v", e.Fichier, e.Dependances)
	}
}
