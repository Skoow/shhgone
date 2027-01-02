package compte

import (
	"bytes"
	"database/sql"
	"encoding/hex"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/store"
)

func ouvrir(t *testing.T) (*sql.DB, string) {
	t.Helper()
	p := filepath.Join(t.TempDir(), "comptes.db")
	db, err := OuvrirBase(p)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	return db, p
}

func lignes(t *testing.T, db *sql.DB, q string, args ...any) []string {
	t.Helper()
	rs, err := db.Query(q, args...)
	if err != nil {
		t.Fatal(err)
	}
	defer rs.Close()
	var out []string
	for rs.Next() {
		var s string
		if err := rs.Scan(&s); err != nil {
			t.Fatal(err)
		}
		out = append(out, s)
	}
	return out
}

// Schéma exact de comptes.db (tables, colonnes, index), rien d'autre ; aucune colonne texte ; aucune colonne
// d'adresse, de mot de passe, de TOTP, de séquestre, d'AAGUID, de BS ni de date d'usage.
func TestSchemaComptes(t *testing.T) {
	db, _ := ouvrir(t)
	const wantMaster = "index:appareils_cred,index:appareils_e,index:bannis_h,index:bannis_p_exact,index:bannis_passkeys_id,index:comptes_p_exact," +
		"index:comptes_v_r,index:comptes_vu_mois,index:passkeys_h,index:sessions_h,index:sqlite_autoindex_comptes_1,table:a_effacer,table:appareils,table:attentes,table:bannis,table:bannis_passkeys,table:bans_leves," +
		"table:comptes,table:enveloppes,table:passkeys,table:permis_rendus,table:pseudos_liberes,table:sessions"
	// Annuaire : tables à part (internal/annuaire, TestRienDeSecretStocke).
	const wantAnnuaire = "index:annuaire_boite,index:annuaire_canon,index:annuaire_cle_recherche,index:annuaire_depenses_jour,index:annuaire_efface,index:annuaire_fin,index:annuaire_h,index:annuaire_ik,index:annuaire_jour_cle,index:annuaire_liens_boite,index:annuaire_liens_fin,index:annuaire_p_exact,index:annuaire_suggestions,index:demandes_jour," +
		"index:kp_dernier_recours,table:annuaire,table:annuaire_cles,table:annuaire_depenses,table:annuaire_liens,table:demandes,table:kp,table:kp_pris"
	if got := strings.Join(lignes(t, db, `SELECT type || ':' || name FROM sqlite_master WHERE name NOT LIKE 'annuaire%' AND name NOT LIKE 'kp%' AND name NOT LIKE 'demandes%'
		AND tbl_name NOT IN ('blocages', 'contestations', 'signalements', 'moments', 'signalements_moments', 'dossiers', 'messages_dossier', 'captures') AND type<>'trigger' ORDER BY 1`), ","); got != wantMaster {
		t.Fatalf("sqlite_master = %s\nattendu        %s", got, wantMaster)
	}
	if got := strings.Join(lignes(t, db, `SELECT type || ':' || name FROM sqlite_master WHERE name LIKE 'annuaire%' OR name LIKE 'kp%' OR name LIKE 'demandes%' ORDER BY 1`), ","); got != wantAnnuaire {
		t.Fatalf("sqlite_master (annuaire) = %s\nattendu %s", got, wantAnnuaire)
	}
	// Signalements et blocages (D42-208) : annuaire.TestBlocagesSansSecret.
	const wantBlocages = "blocages,blocages_compte,blocages_fin,blocages_id,blocages_identite,blocages_ouverts,contestations," +
		"signalements,signalements_auteur,signalements_blocage,signalements_id,signalements_jour,signalements_photos,sqlite_autoindex_signalements_1"
	if got := strings.Join(lignes(t, db, `SELECT name FROM sqlite_master WHERE tbl_name IN ('blocages', 'contestations', 'signalements') OR type='trigger' ORDER BY 1`), ","); got != wantBlocages {
		t.Fatalf("sqlite_master (blocages) = %s\nattendu %s", got, wantBlocages)
	}
	// « Nous contacter » : annuaire.TestDossiersSansSecret.
	const wantDossiers = "captures,captures_message,captures_moment,dossiers,dossiers_etat,dossiers_numero,messages_dossier,messages_dossier_h"
	if got := strings.Join(lignes(t, db, `SELECT name FROM sqlite_master WHERE tbl_name IN ('dossiers', 'messages_dossier', 'captures') ORDER BY 1`), ","); got != wantDossiers {
		t.Fatalf("sqlite_master (dossiers) = %s\nattendu %s", got, wantDossiers)
	}
	want := map[string]string{
		"comptes": "h:BLOB,p_exact:BLOB,pseudo_jour:INTEGER,v_r:BLOB,env_r:BLOB,gen_profil:INTEGER," +
			"gen_prive:INTEGER,cree_jour:INTEGER,vu_mois:INTEGER,cle:INTEGER,blob_profil:BLOB,blob_prive:BLOB,permis:INTEGER,permis_demandes:BLOB,permis_avant:BLOB",
		"passkeys":   "cred_id:BLOB,h:BLOB,cle_pub:BLOB,alg:INTEGER,be:INTEGER,etiquette:BLOB,ajoutee_mois:INTEGER,sign_count:INTEGER,seule:INTEGER",
		"enveloppes": "cred_id:BLOB,n:INTEGER,env:BLOB",
		"sessions": "t_v:BLOB,h:BLOB,cree_mois:INTEGER,expire_jour:INTEGER," +
			"cred:BLOB,site:INTEGER",
		"bannis":          "id:BLOB,debut_jour:INTEGER,motif:INTEGER,p_exact:BLOB,h:BLOB,telephones:INTEGER",
		"bans_leves":      "id:BLOB,reste:INTEGER",
		"bannis_passkeys": "cred_e:BLOB,id:BLOB,cle_pub:BLOB,alg:INTEGER,be:INTEGER",
		"pseudos_liberes": "p_exact:BLOB,fin_jour:INTEGER",
		// Appareil connu (D42-119) : clés publiques seulement, rien qui décrive l'appareil.
		"appareils": "h:BLOB,e:BLOB,coupe:INTEGER,ajoute_mois:INTEGER,att_mois:INTEGER,t_v:BLOB,cred:BLOB",
		"attentes":  "h:BLOB,geste:INTEGER,fin:INTEGER,par_cle:INTEGER,cred:BLOB",
		"a_effacer": "t_v:BLOB,supprime:INTEGER,lots:INTEGER",
		"annuaire": "id:BLOB,h:BLOB,p_exact:BLOB,jetable:INTEGER,fin_jour:INTEGER,cle_recherche:BLOB,ik:BLOB,cle_demandes:BLOB,cert_cle:BLOB,boite:BLOB,jour_cle:INTEGER," +
			"pseudo_affiche:TEXT,canon:TEXT,prolongee:INTEGER,mois:INTEGER,exercice:INTEGER,efface_jour:INTEGER",
		"kp":                "id:BLOB,n:INTEGER,kp:BLOB,dernier_recours:INTEGER",
		"kp_pris":           "id:BLOB,e:BLOB",
		"annuaire_cles":     "jour:INTEGER,sorte:INTEGER,sk:BLOB",
		"annuaire_depenses": "h:BLOB,jour:INTEGER",
		"annuaire_liens":    "boite:BLOB,e:BLOB,bloc:BLOB,fin:INTEGER",
		"demandes":          "boite:BLOB,n:INTEGER,jour:INTEGER,blob:BLOB",
	}
	interdits := []string{"e_", "email", "adresse", "mdp", "cle_profil", "totp", "recup_jour", "aaguid", "compteur",
		"bs", "vu_jour", "transport", "attestation", "ip", "heure", "pseudo_canon", "p_canon",
		"compte_des"}
	for table, w := range want {
		got := strings.Join(lignes(t, db, `SELECT name || ':' || type FROM pragma_table_info(?) ORDER BY cid`, table), ",")
		if got != w {
			t.Errorf("%s : %s\nattendu %s", table, got, w)
		}
		for _, c := range strings.Split(got, ",") {
			n, ty, _ := strings.Cut(c, ":")
			// Seule exception, pour les suggestions en tapant : le
			// pseudo des comptes « trouvables » de l'annuaire, en clair (TestPseudoClairTrouvableSeul).
			texte := table == "annuaire" && (n == "pseudo_affiche" || n == "canon")
			if ty != "BLOB" && ty != "INTEGER" && !(texte && ty == "TEXT") {
				t.Errorf("%s.%s : type %s (seuls BLOB et INTEGER)", table, n, ty)
			}
			for _, x := range interdits {
				if n == x || (strings.HasSuffix(x, "_") && strings.HasPrefix(n, x)) {
					t.Errorf("%s.%s : colonne interdite", table, n)
				}
			}
		}
	}
	if v := lignes(t, db, `PRAGMA user_version`); len(v) != 1 || v[0] != strconv.Itoa(VersionBase) {
		t.Fatalf("user_version = %v", v)
	}
	for p, w := range map[string]string{"secure_delete": "1", "journal_mode": "wal", "foreign_keys": "1", "temp_store": "2",
		"journal_size_limit": "0", "synchronous": "2"} {
		if v := lignes(t, db, "PRAGMA "+p); len(v) != 1 || v[0] != w {
			t.Errorf("PRAGMA %s = %v, attendu %s", p, v, w)
		}
	}
}

func TestComptesWithoutRowid(t *testing.T) {
	db, _ := ouvrir(t)
	for _, table := range []string{"passkeys", "sessions", "bannis", "bannis_passkeys", "annuaire", "kp"} {
		var v int
		if err := db.QueryRow("SELECT rowid FROM " + table).Scan(&v); err == nil || !strings.Contains(err.Error(), "rowid") {
			t.Errorf("%s a un rowid : %v", table, err)
		}
	}
}

// Les coffres hors de l'arbre de la clé (sinon chaque recherche d'un compte relit ceux de ses voisins), à des
// rowid au hasard : l'ordre des inscriptions n'est écrit nulle part.
func TestComptesRowidAuHasard(t *testing.T) {
	b := nouveauBanc(t)
	for _, p := range []string{"alice", "bob", "carole"} {
		b.inscrire(t, p)
	}
	var n int
	if err := b.db.QueryRow(`SELECT count(*) FROM comptes WHERE abs(rowid) > 1000`).Scan(&n); err != nil || n != 3 {
		t.Fatal(n, err)
	}
}

const (
	jour = 86400 * 20000 // 4 octobre 2024, minuit UTC
	mois = 1727740800    // 1er octobre 2024, minuit UTC
	p4k  = 4096 + 45     // coffre au palier 4 Kio
)

// colonnes de comptes, dans l'ordre du schéma.
var colsCompte = []string{"h", "p_exact", "pseudo_jour", "v_r", "env_r", "blob_profil", "gen_profil", "blob_prive",
	"gen_prive", "cree_jour", "vu_mois"}

// insCompte : une ligne comptes valide, colonne col remplacée par v (SQL) si col n'est pas vide.
func insCompte(db *sql.DB, h string, col, v string) error {
	vals := map[string]string{
		"h": "x'" + h + "'", "p_exact": "randomblob(32)", "pseudo_jour": itoa(jour), "v_r": "randomblob(32)",
		"env_r": "randomblob(60)", "blob_profil": "randomblob(" + itoa(p4k) + ")", "gen_profil": "1",
		"blob_prive": "randomblob(" + itoa(p4k) + ")", "gen_prive": "1", "cree_jour": itoa(jour),
		"vu_mois": itoa(mois),
	}
	if col != "" {
		vals[col] = v
	}
	var vs []string
	for _, c := range colsCompte {
		vs = append(vs, vals[c])
	}
	_, err := db.Exec(`INSERT INTO comptes(` + strings.Join(colsCompte, ",") + `) VALUES(` + strings.Join(vs, ",") + `)`)
	return err
}

func itoa(n int64) string { return strconv.FormatInt(n, 10) }

const h1 = "00112233445566778899aabbccddeeff"

// Dates au jour (multiple de 86 400) ou au mois (premier du mois, minuit UTC), jamais d'heure ;
// longueurs exactes des empreintes, enveloppes et coffres (paliers 4, 16, 64, 256 Kio).
func TestDatesAuJour(t *testing.T) {
	db, _ := ouvrir(t)
	if err := insCompte(db, h1, "", ""); err != nil {
		t.Fatal("compte valide refusé :", err)
	}
	refus := map[string][2]string{
		"cree_jour 86 401":        {"cree_jour", itoa(jour + 1)},
		"pseudo_jour négatif":     {"pseudo_jour", "-86400"},
		"vu_mois au 2 du mois":    {"vu_mois", itoa(mois + 86400)},
		"vu_mois à 1 h":           {"vu_mois", itoa(mois + 3600)},
		"h de 15":                 {"h", "x'00112233445566778899aabbccddee'"},
		"p_exact de 16":           {"p_exact", "randomblob(16)"},
		"p_exact NULL":            {"p_exact", "NULL"},
		"v_r de 31":               {"v_r", "randomblob(31)"},
		"v_r NULL":                {"v_r", "NULL"},
		"env_r de 59":             {"env_r", "randomblob(59)"},
		"env_r de 61":             {"env_r", "randomblob(61)"},
		"blob_profil hors palier": {"blob_profil", "randomblob(4096)"},
		"blob_prive hors palier":  {"blob_prive", "randomblob(" + itoa(p4k+1) + ")"},
		"blob_prive de 512 Kio":   {"blob_prive", "randomblob(" + itoa(524288+45) + ")"},
		"gen_profil négatif":      {"gen_profil", "-1"},
		"h texte":                 {"h", "'0011223344556677'"},
	}
	for nom, c := range refus {
		h := "ffeeddccbbaa99887766554433221100"
		if err := insCompte(db, h, c[0], c[1]); err == nil {
			t.Errorf("%s accepté", nom)
			db.Exec(`DELETE FROM comptes WHERE h=x'` + h + `'`)
		}
	}
	for _, palier := range []int64{4096, 16384, 65536, 262144} {
		h := "aa" + h1[2:]
		if err := insCompte(db, h, "blob_prive", "randomblob("+itoa(palier+45)+")"); err != nil {
			t.Errorf("palier %d refusé : %v", palier, err)
		}
		db.Exec(`DELETE FROM comptes WHERE h=x'` + h + `'`)
	}
	// v_r unique : la clé de récupération seule retrouve le compte.
	if _, err := db.Exec(`UPDATE comptes SET v_r=x'` + strings.Repeat("11", 32) + `'`); err != nil {
		t.Fatal(err)
	}
	if err := insCompte(db, "cc"+h1[2:], "v_r", "x'"+strings.Repeat("11", 32)+"'"); err == nil {
		t.Error("v_r en double accepté")
	}
}

// Passkeys : longueurs (cred_id 1 à 1 023, clé publique ≤ 1 024, libellé 64), algorithmes −7,
// −8, −257 seulement, mois d'ajout ; effacées avec le compte. Enveloppes : 60 octets, n de 0 à 3
// (4 par passkey), passkey existante, effacées avec la passkey (et donc avec le compte).
func TestPasskeysContraintes(t *testing.T) {
	db, _ := ouvrir(t)
	if err := insCompte(db, h1, "", ""); err != nil {
		t.Fatal(err)
	}
	ins := func(v ...string) error {
		_, err := db.Exec(`INSERT INTO passkeys(cred_id,h,cle_pub,alg,be,etiquette,ajoutee_mois) VALUES(` +
			strings.Join(v, ",") + `)`)
		return err
	}
	ok := []string{"randomblob(32)", "x'" + h1 + "'", "randomblob(77)", "-7", "1", "randomblob(64)", itoa(mois)}
	if err := ins(ok...); err != nil {
		t.Fatal("passkey valide refusée :", err)
	}
	for i, bads := range [][]string{{"randomblob(1024)", "x''", "'id'"}, {"x'" + strings.Repeat("00", 16) + "'"},
		{"randomblob(1025)", "x''"}, {"-35", "1", "-47", "-7.5"}, {"2", "-1"},
		{"randomblob(63)", "randomblob(65)"}, {itoa(mois + 86400), itoa(mois + 1)}} {
		for _, bad := range bads {
			v := append([]string(nil), ok...)
			v[i] = bad
			if err := ins(v...); err == nil {
				t.Errorf("passkeys : colonne %d = %s acceptée", i, bad)
			}
		}
	}
	for _, alg := range []string{"-8", "-257"} {
		v := append([]string(nil), ok...)
		v[3] = alg
		if err := ins(v...); err != nil {
			t.Errorf("algorithme %s refusé : %v", alg, err)
		}
	}
	v := append([]string(nil), ok...)
	v[0], v[5] = "x'"+strings.Repeat("ab", 1023)+"'", "NULL"
	if err := ins(v...); err != nil {
		t.Error("passkey sans libellé refusée :", err)
	}
	// Enveloppes de la passkey de 1 023 octets.
	cred := "x'" + strings.Repeat("ab", 1023) + "'"
	env := func(c, n, e string) error {
		_, err := db.Exec(`INSERT INTO enveloppes(cred_id,n,env) VALUES(` + c + `,` + n + `,` + e + `)`)
		return err
	}
	for n := range 4 {
		if err := env(cred, itoa(int64(n)), "randomblob(60)"); err != nil {
			t.Fatalf("enveloppe %d refusée : %v", n, err)
		}
	}
	for _, bad := range [][3]string{{cred, "4", "randomblob(60)"}, {cred, "-1", "randomblob(60)"},
		{cred, "0", "randomblob(60)"}, {cred, "1.5", "randomblob(60)"}, {cred, "'1'", "randomblob(60)"},
		{"randomblob(32)", "0", "randomblob(60)"}} {
		if err := env(bad[0], bad[1], bad[2]); err == nil {
			t.Errorf("enveloppe %v acceptée", bad[1:])
		}
	}
	if _, err := db.Exec(`DELETE FROM enveloppes WHERE cred_id=` + cred + ` AND n=3`); err != nil {
		t.Fatal(err)
	}
	for _, e := range []string{"randomblob(59)", "randomblob(61)", "NULL", "'x'"} {
		if err := env(cred, "3", e); err == nil {
			t.Errorf("enveloppe %s acceptée", e)
		}
	}
	if _, err := db.Exec(`DELETE FROM passkeys WHERE cred_id=` + cred); err != nil {
		t.Fatal(err)
	}
	if n := lignes(t, db, `SELECT count(*) FROM enveloppes`); n[0] != "0" {
		t.Error("enveloppes d'une passkey retirée restantes :", n)
	}
	v[0] = "x'01'"
	if err := ins(v...); err != nil {
		t.Fatal(err)
	}
	if err := env("x'01'", "0", "randomblob(60)"); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`DELETE FROM comptes WHERE h=x'` + h1 + `'`); err != nil {
		t.Fatal(err)
	}
	if n := lignes(t, db, `SELECT (SELECT count(*) FROM passkeys) || '/' || (SELECT count(*) FROM enveloppes)`); n[0] != "0/0" {
		t.Error("passkeys ou enveloppes d'un compte supprimé restantes :", n)
	}
}

func TestSessionsEtBannisContraintes(t *testing.T) {
	db, _ := ouvrir(t)
	if err := insCompte(db, h1, "", ""); err != nil {
		t.Fatal(err)
	}
	ins := func(v ...string) error {
		_, err := db.Exec(`INSERT INTO sessions(t_v,h,cree_mois,expire_jour,site) VALUES(` +
			strings.Join(v, ",") + `)`)
		return err
	}
	ok := []string{"randomblob(32)", "x'" + h1 + "'", itoa(mois), itoa(jour), "0"}
	if err := ins(ok...); err != nil {
		t.Fatal("session valide refusée :", err)
	}
	for i, bad := range []string{"randomblob(31)", "x'" + strings.Repeat("00", 16) + "'",
		itoa(mois + 86400), itoa(jour + 1), "NULL"} {
		v := append([]string(nil), ok...)
		v[i] = bad
		if err := ins(v...); err == nil {
			t.Errorf("session : colonne %d = %s acceptée", i, bad)
		}
	}
	if err := ins(ok...); err == nil {
		t.Error("deuxième session du même compte acceptée")
	}
	insB := func(v ...string) error {
		_, err := db.Exec(`INSERT INTO bannis(id,debut_jour,motif,p_exact) VALUES(` +
			strings.Join(v, ",") + `)`)
		return err
	}
	okB := []string{"x'0102030405060708'", itoa(jour), "10", "randomblob(32)"}
	for i, bad := range []string{"randomblob(9)", itoa(jour + 1), "0", "NULL"} {
		v := append([]string(nil), okB...)
		v[i] = bad
		if err := insB(v...); err == nil {
			t.Errorf("bannis : colonne %d = %s acceptée", i, bad)
		}
	}
	v := append([]string(nil), okB...)
	v[2] = "11"
	if err := insB(v...); err == nil {
		t.Error("motif 11 accepté")
	}
	if err := insB(okB...); err != nil {
		t.Fatal("bannissement valide refusé :", err)
	}
	if _, err := db.Exec(`UPDATE bannis SET h=randomblob(16)`); err == nil {
		t.Error("bannissement d'un compte inconnu accepté")
	}
	if _, err := db.Exec(`UPDATE bannis SET h=x'` + h1 + `'`); err != nil {
		t.Fatal(err)
	}
	insP := func(e, id string, cle ...string) error {
		if cle == nil {
			cle = []string{"randomblob(77)", "-8", "0"}
		}
		_, err := db.Exec(`INSERT INTO bannis_passkeys(cred_e,id,cle_pub,alg,be) VALUES(` + e + `,` + id + `,` +
			strings.Join(cle, ",") + `)`)
		return err
	}
	if insP("randomblob(31)", "x'0102030405060708'") == nil || insP("randomblob(32)", "x'0807060504030201'") == nil {
		t.Error("bannis_passkeys : empreinte courte ou bannissement inconnu acceptés")
	}
	// Clé publique, algorithme et BE : mêmes bornes que passkeys.
	for _, bad := range [][]string{{"x'01'", "NULL", "NULL"}, {"NULL", "-7", "1"}, {"x'01'", "-7", "NULL"},
		{"x''", "-7", "1"}, {"randomblob(1025)", "-7", "1"}, {"x'01'", "-35", "1"}, {"x'01'", "-7", "2"}} {
		if insP("randomblob(32)", "x'0102030405060708'", bad...) == nil {
			t.Errorf("bannis_passkeys : %v accepté", bad)
		}
	}
	if err := insP("randomblob(32)", "x'0102030405060708'"); err != nil {
		t.Fatal(err)
	}
	// Compte supprimé : ses sessions avec lui ; le bannissement reste, sans h.
	if _, err := db.Exec(`DELETE FROM comptes WHERE h=x'` + h1 + `'`); err != nil {
		t.Fatal(err)
	}
	if n := lignes(t, db, `SELECT count(*) FROM sessions`); n[0] != "0" {
		t.Errorf("sessions d'un compte supprimé restantes : %v", n)
	}
	if n := lignes(t, db, `SELECT count(*) FROM bannis WHERE h IS NULL`); n[0] != "1" {
		t.Errorf("bannissement après l'effacement du compte : %v", n)
	}
	// Levée : les empreintes des passkeys partent avec la ligne.
	if _, err := db.Exec(`DELETE FROM bannis`); err != nil {
		t.Fatal(err)
	}
	if n := lignes(t, db, `SELECT count(*) FROM bannis_passkeys`); n[0] != "0" {
		t.Errorf("empreintes gardées après la levée : %v", n)
	}
}

// La passe quotidienne tient l'écriture de comptes.db : elle ne lit que les clés périmées, jamais tous les comptes.
func TestClesPerimeesParIndex(t *testing.T) {
	db, _ := ouvrir(t)
	rows, err := db.Query("EXPLAIN QUERY PLAN "+sqlClesPerimees, 0, 1)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var plan string
	for rows.Next() {
		var a, b, c int
		var d string
		if err := rows.Scan(&a, &b, &c, &d); err != nil {
			t.Fatal(err)
		}
		plan += d + "\n"
	}
	if !strings.Contains(plan, "annuaire_jour_cle (jour_cle<?)") {
		t.Fatalf("plan : %s", plan)
	}
}

// Base d'une autre version : refusée sans y toucher ; droits et contenu de la base du même schéma gardés à la
// réouverture (store.Ouvrir).
func TestBaseAutreVersion(t *testing.T) {
	db, p := ouvrir(t)
	if err := insCompte(db, h1, "", ""); err != nil {
		t.Fatal(err)
	}
	db.Close()
	version := func(v int) {
		t.Helper()
		db, err := sql.Open("sqlite", "file:"+p)
		if err != nil {
			t.Fatal(err)
		}
		defer db.Close()
		if _, err := db.Exec("PRAGMA user_version=" + strconv.Itoa(v)); err != nil {
			t.Fatal(err)
		}
	}
	for _, v := range []int{1, 11, 23, VersionBase + 1} {
		version(v)
		avant, _ := os.ReadFile(p)
		if db, err := OuvrirBase(p); db != nil || !errors.Is(err, ErrBaseVersion) {
			t.Fatal("version", v, "acceptée :", err)
		}
		if apres, _ := os.ReadFile(p); !bytes.Equal(avant, apres) {
			t.Fatal("version", v, ": base touchée")
		}
	}
	version(VersionBase)
	db, err := OuvrirBase(p)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if n := lignes(t, db, `SELECT count(*) FROM comptes`); n[0] != "1" {
		t.Fatal("compte perdu à la réouverture", n)
	}
}

// Base au schéma 24 : ses identités restent, jamais prolongées.
func TestBaseVersion24(t *testing.T) {
	p := filepath.Join(t.TempDir(), "comptes.db")
	db, err := store.Ouvrir(p, 24, schemaComptes)
	if err != nil {
		t.Fatal(err)
	}
	insIdentite(t, db, [16]byte{1}, bytes.Repeat([]byte{2}, 32), 1, jour)
	db.Close()
	if db, err = OuvrirBase(p); err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if n := lignes(t, db, `SELECT count(*) FROM annuaire WHERE jetable=1 AND prolongee=0 AND mois=0`); n[0] != "1" {
		t.Fatal(n)
	}
	if _, err := db.Exec(`UPDATE annuaire SET prolongee=2`); err == nil {
		t.Fatal("deuxième prolongation acceptée")
	}
}

// Base au schéma 26 : une session de 2 h sans usage se ferme au lieu de durer ; les autres gardent leur échéance.
func TestBaseVersion26(t *testing.T) {
	p := filepath.Join(t.TempDir(), "comptes.db")
	db, err := store.Ouvrir(p, 26, schemaComptes, schemaProlongee, schemaEspace)
	if err != nil {
		t.Fatal(err)
	}
	if err := insCompte(db, h1, "", ""); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO sessions(t_v,h,cree_mois,expire_jour,persistante,site) SELECT randomblob(32), h, ?1, ?2, 0, 0
		FROM comptes UNION ALL SELECT randomblob(32), h, ?1, ?2, 1, 1 FROM comptes`, mois, jour); err != nil {
		t.Fatal(err)
	}
	db.Close()
	if db, err = OuvrirBase(p); err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if n := lignes(t, db, `SELECT site || '/' || expire_jour FROM sessions`); len(n) != 1 || n[0] != "1/"+itoa(jour) {
		t.Fatal(n)
	}
}

// insIdentite : entrée d'annuaire id avec un KeyPackage, un donné et une demande ; px nil : la
// première identité du compte id, sinon une identité ajoutée de ce pseudo.
func insIdentite(t *testing.T, db *sql.DB, id [16]byte, px []byte, jetable int, fin int64) {
	t.Helper()
	boite := alea32()
	var h, j, f any = id[:], nil, nil
	if px != nil {
		h, j, f = nil, jetable, fin
	}
	if _, err := db.Exec(`INSERT INTO annuaire(id, h, p_exact, jetable, fin_jour, ik, cle_demandes, cert_cle, boite, jour_cle)
			VALUES(?1, ?2, ?3, ?4, ?5, CAST(?1 || ?1 AS BLOB), zeroblob(1216), zeroblob(64), ?6, 0);
		INSERT INTO kp(id, n, kp, dernier_recours) VALUES(?1, 0, zeroblob(2432), 1);
		INSERT INTO kp_pris(id, e) VALUES(?1, zeroblob(32));
		INSERT INTO annuaire_liens(boite, e, bloc, fin) VALUES(?6, CAST(?1 || ?1 AS BLOB), zeroblob(80), ?7);
		INSERT INTO demandes(boite, n, jour, blob) VALUES(?6, 1, ?7, zeroblob(16384))`, id[:], h, px, j, f, boite[:16],
		// demande jamais échue pour l'horloge des tests
		int64(jour)*2); err != nil {
		t.Fatal(err)
	}
}

// Identité ajoutée : jamais rattachée à un compte ; pseudo, sorte et fin tous présents ; tous absents pour la
// première, dont l'id est le h du compte. Le compte effacé emporte la première, jamais une ajoutée.
func TestIdentitesContraintes(t *testing.T) {
	db, _ := ouvrir(t)
	if err := insCompte(db, h1, "", ""); err != nil {
		t.Fatal(err)
	}
	ins := func(id, h, px, jetable, fin string) error {
		_, err := db.Exec(`INSERT INTO annuaire(id, h, p_exact, jetable, fin_jour, ik, cle_demandes, cert_cle, boite, jour_cle)
			VALUES(` + strings.Join([]string{id, h, px, jetable, fin}, ",") + `, randomblob(32), zeroblob(1216), zeroblob(64), randomblob(16), 0)`)
		return err
	}
	h, id, e, fin := "x'"+h1+"'", "randomblob(16)", "randomblob(32)", itoa(jour)
	for _, c := range [][5]string{
		{id, h, "NULL", "NULL", "NULL"}, // id d'un autre
		{id, "NULL", "NULL", "NULL", "NULL"},
		{h, h, e, "1", fin}, // reliée à son compte
		{h, h, "NULL", "NULL", fin},
		{h, h, "NULL", "1", "NULL"},
		{h, h, e, "NULL", "NULL"},
		{id, "NULL", "NULL", "1", fin},
		{id, "NULL", e, "NULL", fin},
		{id, "NULL", e, "1", "NULL"},
		{id, "NULL", e, "2", fin},
		{id, "NULL", e, "1", itoa(jour + 1)},
		{id, "NULL", "randomblob(31)", "1", fin},
		{"randomblob(15)", "NULL", e, "1", fin},
	} {
		if err := ins(c[0], c[1], c[2], c[3], c[4]); err == nil {
			t.Errorf("%v accepté", c)
		}
	}
	px := "x'" + strings.Repeat("11", 32) + "'"
	if err := errors.Join(ins(h, h, "NULL", "NULL", "NULL"), ins(id, "NULL", px, "0", fin), ins(id, "NULL", e, "1", fin)); err != nil {
		t.Fatal(err)
	}
	if err := ins(id, "NULL", px, "1", fin); err == nil {
		t.Error("pseudo en double accepté")
	}
	if _, err := db.Exec(`DELETE FROM comptes`); err != nil {
		t.Fatal(err)
	}
	if n := lignes(t, db, `SELECT count(*) || ' ' || count(h) FROM annuaire`)[0]; n != "2 0" {
		t.Error("après l'effacement du compte :", n)
	}
}

// Chaque ancienne version monte jusqu'à celle d'aujourd'hui avec ses lignes, et finit au même schéma qu'une base neuve.
func TestBaseDeChaqueVersion(t *testing.T) {
	const schema = `SELECT type || name || coalesce(sql, '') FROM sqlite_schema ORDER BY 1`
	neuve, _ := ouvrir(t)
	attendu := lignes(t, neuve, schema)
	for k := 1; k < len(schemas); k++ {
		v := VersionBase - len(schemas) + k
		p := filepath.Join(t.TempDir(), "comptes.db")
		db, err := store.Ouvrir(p, v, schemas[:k]...)
		if err != nil {
			t.Fatal(v, err)
		}
		if err := insCompte(db, h1, "", ""); err != nil {
			t.Fatal(v, err)
		}
		h, _ := hex.DecodeString(h1)
		insIdentite(t, db, [16]byte(h), nil, 0, 0)
		insIdentite(t, db, [16]byte{1}, bytes.Repeat([]byte{2}, 32), 1, jour)
		if _, err := db.Exec(`INSERT INTO passkeys(cred_id, h, cle_pub, alg, be, ajoutee_mois) SELECT x'01', h, x'01', -7, 0, ? FROM comptes;
			INSERT INTO enveloppes VALUES(x'01', 0, zeroblob(60));
			INSERT INTO appareils(h, e, coupe, ajoute_mois, cred) SELECT h, zeroblob(32), 0, ?1, x'01' FROM comptes;
			INSERT INTO moments(m, id, sorte, morceaux, jour, empreinte, sig, fin, etat, motif)
				SELECT zeroblob(16), h, 1, 1, 1, zeroblob(32), zeroblob(64), 1, 1, 6 FROM comptes;
			INSERT INTO signalements_moments SELECT zeroblob(32), m, 6, 1 FROM moments`, mois); err != nil {
			t.Fatal(v, err)
		}
		const compter = `SELECT count(*) FROM comptes UNION ALL SELECT count(*) FROM passkeys UNION ALL SELECT count(*) FROM enveloppes
			UNION ALL SELECT count(*) FROM appareils UNION ALL SELECT count(*) FROM annuaire UNION ALL SELECT count(*) FROM kp
			UNION ALL SELECT count(*) FROM annuaire_liens UNION ALL SELECT count(*) FROM demandes
			UNION ALL SELECT sum(motif) FROM moments UNION ALL SELECT count(*) FROM signalements_moments JOIN moments USING(m)`
		avant := lignes(t, db, compter)
		db.Close()
		if db, err = OuvrirBase(p); err != nil {
			t.Fatal(v, err)
		}
		if n := lignes(t, db, compter); !slices.Equal(n, avant) {
			t.Errorf("version %d : %v lignes, %v avant", v, n, avant)
		}
		if l := lignes(t, db, schema); !slices.Equal(l, attendu) {
			t.Errorf("version %d : schéma différent d'une base neuve", v)
		}
		if n := lignes(t, db, `SELECT count(*) FROM annuaire WHERE h IS NULL AND efface_jour=? AND fin_jour=efface_jour AND exercice BETWEEN ? AND ?`,
			jour, Exercice(time.Now())-1, Exercice(time.Now()))[0]; n != "1" && v < 30 {
			t.Errorf("version %d : identité ajoutée sans l'exercice en cours", v)
		}
		if l := lignes(t, db, `SELECT * FROM pragma_integrity_check UNION ALL SELECT "table" FROM pragma_foreign_key_check`); !slices.Equal(l, []string{"ok"}) {
			t.Errorf("version %d : %v", v, l)
		}
		db.Close()
	}
}
