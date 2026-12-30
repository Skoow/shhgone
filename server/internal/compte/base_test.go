package compte

import (
	"bytes"
	"database/sql"
	_ "embed"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/limits"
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

// Conception du compte par passkey §6.3 : schéma exact de comptes.db (tables, colonnes,
// index), rien d'autre ; aucune colonne texte ; aucune colonne d'adresse, de mot de passe, de
// TOTP, de séquestre, d'AAGUID, de BS ni de date d'usage. Schéma 4 : sign_count, compteur de
// signatures WebAuthn (refus d'un compteur qui recule, demande de l'audit du 25 novembre).
func TestSchemaComptes(t *testing.T) {
	db, _ := ouvrir(t)
	const wantMaster = "index:appareils_e,index:bannis_h,index:bannis_p_exact,index:bannis_passkeys_id,index:comptes_p_empreinte," +
		"index:comptes_v_r,index:passkeys_h,index:sessions_h,index:sessions_sid,index:sqlite_autoindex_appareils_1,table:appareils,table:bannis,table:bannis_passkeys,table:bans_leves," +
		"table:comptes,table:enveloppes,table:passkeys,table:pseudos_liberes,table:sessions"
	// Annuaire (schéma 12, messagerie étape 1) : tables à part (internal/annuaire, TestRienDeSecretStocke).
	const wantAnnuaire = "index:annuaire_boite,index:annuaire_canon,index:annuaire_cle_recherche,index:annuaire_fin,index:annuaire_h,index:annuaire_p_exact,index:annuaire_suggestions,index:demandes_appareil_t_v,index:demandes_jour," +
		"index:kp_dernier_recours,table:annuaire,table:annuaire_cles,table:annuaire_depenses,table:demandes,table:demandes_appareil,table:kp,table:kp_pris"
	if got := strings.Join(lignes(t, db, `SELECT type || ':' || name FROM sqlite_master WHERE name NOT LIKE 'annuaire%' AND name NOT LIKE 'kp%' AND name NOT LIKE 'demandes%' ORDER BY 1`), ","); got != wantMaster {
		t.Fatalf("sqlite_master = %s\nattendu        %s", got, wantMaster)
	}
	if got := strings.Join(lignes(t, db, `SELECT type || ':' || name FROM sqlite_master WHERE name LIKE 'annuaire%' OR name LIKE 'kp%' OR name LIKE 'demandes%' ORDER BY 1`), ","); got != wantAnnuaire {
		t.Fatalf("sqlite_master (annuaire) = %s\nattendu %s", got, wantAnnuaire)
	}
	want := map[string]string{
		"comptes": "h:BLOB,p_empreinte:BLOB,pseudo_jour:INTEGER,v_r:BLOB,env_r:BLOB,blob_profil:BLOB,gen_profil:INTEGER," +
			"blob_prive:BLOB,gen_prive:INTEGER,cree_jour:INTEGER,vu_mois:INTEGER,p_exact:BLOB,pseudo_jour2:INTEGER,pseudo_jour3:INTEGER,refus_fin:INTEGER",
		"passkeys":   "cred_id:BLOB,h:BLOB,cle_pub:BLOB,alg:INTEGER,be:INTEGER,etiquette:BLOB,ajoutee_mois:INTEGER,sign_count:INTEGER",
		"enveloppes": "cred_id:BLOB,n:INTEGER,env:BLOB",
		"sessions": "t_v:BLOB,sid:BLOB,h:BLOB,etiquette:BLOB,cree_mois:INTEGER,expire_jour:INTEGER,persistante:INTEGER," +
			"par_recup:INTEGER,cred:BLOB,e:BLOB",
		"bannis":          "id:BLOB,debut_jour:INTEGER,motif:INTEGER,salons_fermes:INTEGER,p_exact:BLOB,h:BLOB,telephones:INTEGER",
		"bans_leves":      "id:BLOB,reste:INTEGER",
		"bannis_passkeys": "cred_e:BLOB,id:BLOB,cle_pub:BLOB,alg:INTEGER,be:INTEGER",
		"pseudos_liberes": "p_empreinte:BLOB,fin_jour:INTEGER",
		// Appareil connu (schéma 15, D42-119) : clés publiques seulement, rien qui décrive l'appareil.
		"appareils": "h:BLOB,e:BLOB,cle_pub:BLOB,refuse:INTEGER,ajoute_mois:INTEGER,att_mois:INTEGER",
		"demandes_appareil": "h:BLOB,e:BLOB,cle_pub:BLOB,t_v:BLOB,sorte:INTEGER,cred_id:BLOB,persistante:INTEGER," +
			"etiquette:BLOB,fin_jour:INTEGER,accepte:INTEGER",
		"annuaire": "id:BLOB,h:BLOB,p_exact:BLOB,jetable:INTEGER,fin_jour:INTEGER,cle_recherche:BLOB,ik:BLOB,cle_demandes:BLOB,cert_cle:BLOB,boite:BLOB,jour_cle:INTEGER," +
			"pseudo_affiche:TEXT,canon:TEXT",
		"kp":                "id:BLOB,n:INTEGER,kp:BLOB,dernier_recours:INTEGER",
		"kp_pris":           "id:BLOB,e:BLOB",
		"annuaire_cles":     "jour:INTEGER,sorte:INTEGER,sk:BLOB",
		"annuaire_depenses": "h:BLOB,jour:INTEGER",
		"demandes":          "boite:BLOB,n:INTEGER,jour:INTEGER,blob:BLOB",
	}
	interdits := []string{"e_", "email", "adresse", "mdp", "cle_profil", "totp", "recup_jour", "aaguid", "compteur",
		"bs", "vu_jour", "transport", "attestation", "ip", "heure", "pseudo_canon", "p_canon",
		// Ancienneté retirée (6 décembre, campagne d'essais, réponse finale sur ADMIN-3).
		"compte_des"}
	// Bannissements : ni pseudo ni empreinte de pseudo (D42-61), ni identifiant de passkey en clair ; h
	// seulement tant que le compte bloqué existe (D42-167).
	for _, table := range []string{"bannis", "bannis_passkeys"} {
		for _, n := range []string{"p_empreinte", "cred_id"} {
			if colonne(db, table, n) {
				t.Errorf("%s.%s : colonne interdite", table, n)
			}
		}
	}
	for table, w := range want {
		got := strings.Join(lignes(t, db, `SELECT name || ':' || type FROM pragma_table_info(?) ORDER BY cid`, table), ",")
		if got != w {
			t.Errorf("%s : %s\nattendu %s", table, got, w)
		}
		for _, c := range strings.Split(got, ",") {
			n, ty, _ := strings.Cut(c, ":")
			// Seule exception (décision du propriétaire du 14 décembre, suggestions en tapant) : le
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
	if v := lignes(t, db, `PRAGMA user_version`); len(v) != 1 || v[0] != "23" {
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
	for _, table := range []string{"comptes", "passkeys", "sessions", "bannis", "bannis_passkeys", "annuaire", "kp"} {
		var v int
		if err := db.QueryRow("SELECT rowid FROM " + table).Scan(&v); err == nil || !strings.Contains(err.Error(), "rowid") {
			t.Errorf("%s a un rowid : %v", table, err)
		}
	}
}

const (
	jour = 86400 * 20000 // 4 octobre 2024, minuit UTC
	mois = 1727740800    // 1er octobre 2024, minuit UTC
	p4k  = 4096 + 45     // coffre au palier 4 Kio
)

// colonnes de comptes, dans l'ordre du schéma.
var colsCompte = []string{"h", "p_empreinte", "pseudo_jour", "v_r", "env_r", "blob_profil", "gen_profil", "blob_prive",
	"gen_prive", "cree_jour", "vu_mois"}

// insCompte : une ligne comptes valide, colonne col remplacée par v (SQL) si col n'est pas vide.
func insCompte(db *sql.DB, h string, col, v string) error {
	vals := map[string]string{
		"h": "x'" + h + "'", "p_empreinte": "randomblob(32)", "pseudo_jour": itoa(jour), "v_r": "randomblob(32)",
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
		"p_empreinte de 16":       {"p_empreinte", "randomblob(16)"},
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
		_, err := db.Exec(`INSERT INTO sessions(t_v,sid,h,etiquette,cree_mois,expire_jour,persistante,par_recup) VALUES(` +
			strings.Join(v, ",") + `)`)
		return err
	}
	ok := []string{"randomblob(32)", "randomblob(16)", "x'" + h1 + "'", "randomblob(64)", itoa(mois), itoa(jour), "1", "0"}
	if err := ins(ok...); err != nil {
		t.Fatal("session valide refusée :", err)
	}
	for i, bad := range []string{"randomblob(31)", "randomblob(17)", "x'" + strings.Repeat("00", 16) + "'", "randomblob(63)",
		itoa(mois + 86400), itoa(jour + 1), "2", "2"} {
		v := append([]string(nil), ok...)
		v[i] = bad
		if err := ins(v...); err == nil {
			t.Errorf("session : colonne %d = %s acceptée", i, bad)
		}
	}
	// Session sans étiquette : permise.
	v := append([]string(nil), ok...)
	v[3] = "NULL"
	if err := ins(v...); err != nil {
		t.Error("étiquette NULL refusée :", err)
	}
	insB := func(v ...string) error {
		_, err := db.Exec(`INSERT INTO bannis(id,debut_jour,motif,salons_fermes) VALUES(` +
			strings.Join(v, ",") + `)`)
		return err
	}
	okB := []string{"x'0102030405060708'", itoa(jour), "10", "0"}
	for i, bad := range []string{"randomblob(9)", itoa(jour + 1), "0", "-1"} {
		v := append([]string(nil), okB...)
		v[i] = bad
		if err := insB(v...); err == nil {
			t.Errorf("bannis : colonne %d = %s acceptée", i, bad)
		}
	}
	v = append([]string(nil), okB...)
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
			cle = []string{"NULL", "NULL", "NULL"}
		}
		_, err := db.Exec(`INSERT INTO bannis_passkeys(cred_e,id,cle_pub,alg,be) VALUES(` + e + `,` + id + `,` +
			strings.Join(cle, ",") + `)`)
		return err
	}
	if insP("randomblob(31)", "x'0102030405060708'") == nil || insP("randomblob(32)", "x'0807060504030201'") == nil {
		t.Error("bannis_passkeys : empreinte courte ou bannissement inconnu acceptés")
	}
	// Clé publique, algorithme et BE : tous les trois ou aucun ; mêmes bornes que passkeys.
	for _, bad := range [][]string{{"x'01'", "NULL", "NULL"}, {"NULL", "-7", "1"}, {"x'01'", "-7", "NULL"},
		{"x''", "-7", "1"}, {"randomblob(1025)", "-7", "1"}, {"x'01'", "-35", "1"}, {"x'01'", "-7", "2"}} {
		if insP("randomblob(32)", "x'0102030405060708'", bad...) == nil {
			t.Errorf("bannis_passkeys : %v accepté", bad)
		}
	}
	if err := insP("randomblob(32)", "x'0102030405060708'"); err != nil {
		t.Fatal(err)
	}
	if err := insP("randomblob(32)", "x'0102030405060708'", "randomblob(77)", "-8", "0"); err != nil {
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

// Base d'une version plus récente : refusée sans rien toucher ; fichiers en 0600 ; réouverture au
// même schéma : comptes gardés.
func TestBaseVersionEtDroits(t *testing.T) {
	db, p := ouvrir(t)
	if err := insCompte(db, h1, "", ""); err != nil {
		t.Fatal(err)
	}
	for _, f := range []string{p, p + "-wal"} {
		st, err := os.Stat(f)
		if err != nil {
			t.Fatal(err)
		}
		if st.Mode().Perm() != 0o600 {
			t.Errorf("%s : droits %o", filepath.Base(f), st.Mode().Perm())
		}
	}
	if _, err := db.Exec(`PRAGMA user_version=24`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	if db2, err := OuvrirBase(p); !errors.Is(err, ErrBasePlusRecente) {
		if db2 != nil {
			db2.Close()
		}
		t.Fatal("base plus récente acceptée :", err)
	}
	raw, _ := sql.Open("sqlite", "file:"+p)
	raw.Exec(`PRAGMA user_version=3`)
	raw.Close()
	os.Chmod(p, 0o644)
	db3, err := OuvrirBase(p)
	if err != nil {
		t.Fatal(err)
	}
	defer db3.Close()
	if n := lignes(t, db3, `SELECT count(*) FROM comptes`); n[0] != "1" {
		t.Fatal("compte perdu à la réouverture", n)
	}
	if st, _ := os.Stat(p); st.Mode().Perm() != 0o600 {
		t.Errorf("droits non resserrés : %o", st.Mode().Perm())
	}
}

// schema2 : comptes.db du compte par e-mail (version 2), refaite à la main.
const schema2 = `CREATE TABLE comptes(h BLOB PRIMARY KEY, e_canon BLOB NOT NULL, e_envoi BLOB NOT NULL,
  v_mdp BLOB NOT NULL, env_mdp BLOB NOT NULL, cle_profil BLOB NOT NULL, p_empreinte BLOB NOT NULL,
  pseudo_jour INTEGER NOT NULL, blob_profil BLOB NOT NULL, gen_profil INTEGER NOT NULL, blob_prive BLOB NOT NULL,
  gen_prive INTEGER NOT NULL, totp BLOB, totp_retrait_jour INTEGER, recup_jour INTEGER, cree_jour INTEGER NOT NULL,
  compte_des INTEGER NOT NULL, vu_mois INTEGER NOT NULL) WITHOUT ROWID;
CREATE UNIQUE INDEX comptes_e_canon ON comptes(e_canon);
CREATE TABLE sessions(t_v BLOB PRIMARY KEY, sid BLOB NOT NULL, h BLOB NOT NULL REFERENCES comptes(h) ON DELETE CASCADE,
  etiquette BLOB, cree_mois INTEGER NOT NULL, expire_jour INTEGER NOT NULL, persistante INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE bannis(id BLOB PRIMARY KEY, e_canon BLOB NOT NULL, debut_jour INTEGER NOT NULL, jusqu_jour INTEGER NOT NULL,
  actif INTEGER NOT NULL, motif INTEGER NOT NULL, salons_fermes INTEGER NOT NULL) WITHOUT ROWID;
CREATE UNIQUE INDEX bannis_e_canon ON bannis(e_canon);
PRAGMA user_version=2`

func base2(t *testing.T, avecCompte bool) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), "comptes.db")
	raw, err := sql.Open("sqlite", "file:"+p)
	if err != nil {
		t.Fatal(err)
	}
	defer raw.Close()
	if _, err := raw.Exec(schema2); err != nil {
		t.Fatal(err)
	}
	// Un bannissement sans compte (adresse bannie) : la base reste « sans compte ».
	if _, err := raw.Exec(`INSERT INTO bannis VALUES(randomblob(8), randomblob(32), 0, 86400, 1, 1, 0)`); err != nil {
		t.Fatal(err)
	}
	if avecCompte {
		if _, err := raw.Exec(`INSERT INTO comptes VALUES(randomblob(16), randomblob(32), randomblob(32), randomblob(32),
			randomblob(60), randomblob(60), randomblob(32), 0, x'00', 1, x'00', 1, NULL, NULL, NULL, 0, 0, 0)`); err != nil {
			t.Fatal(err)
		}
	}
	return p
}

// Conception du compte par passkey §15 : une base de schéma 2 sans compte est recréée au schéma 3.
func TestSchema2VideRecree(t *testing.T) {
	p := base2(t, false)
	db, err := OuvrirBase(p)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if v := lignes(t, db, `PRAGMA user_version`); v[0] != "23" {
		t.Fatal(v)
	}
	if c := lignes(t, db, `SELECT name FROM pragma_table_info('comptes') WHERE name='e_canon'`); len(c) != 0 {
		t.Fatal("colonne e_canon gardée")
	}
	if n := lignes(t, db, `SELECT count(*) FROM bannis`); n[0] != "0" {
		t.Fatal("bannissement par adresse gardé", n)
	}
	if err := insCompte(db, h1, "", ""); err != nil {
		t.Fatal(err)
	}
}

// Une base de schéma 2 qui contient un compte n'est jamais effacée : refus, base intacte.
func TestSchema2NonVideRefuse(t *testing.T) {
	p := base2(t, true)
	if db, err := OuvrirBase(p); !errors.Is(err, ErrBaseEmail) {
		if db != nil {
			db.Close()
		}
		t.Fatal("base de schéma 2 avec un compte acceptée :", err)
	}
	raw, _ := sql.Open("sqlite", "file:"+p)
	defer raw.Close()
	if n := lignes(t, raw, `SELECT count(*) FROM comptes`); n[0] != "1" {
		t.Fatal("compte touché", n)
	}
	if v := lignes(t, raw, `PRAGMA user_version`); v[0] != "2" {
		t.Fatal("version touchée", v)
	}
	if strings.Contains(ErrBaseEmail.Error(), p) {
		t.Fatal("chemin dans le message")
	}
}

// Migration 3 → 4 : colonne sign_count ajoutée en place, 0 pour les passkeys déjà
// enregistrées (gardées, comme leurs comptes) ; rejouée sans erreur.
func TestMigrationCompteur(t *testing.T) {
	b := nouveauBanc(t)
	h, _, _ := b.inscrire(t, "lea")
	if _, err := b.db.Exec(`ALTER TABLE passkeys DROP COLUMN sign_count`); err != nil {
		t.Fatal(err)
	}
	if _, err := b.db.Exec(`PRAGMA user_version=3`); err != nil {
		t.Fatal(err)
	}
	b.db.Close()
	db, err := OuvrirBase(b.chemin)
	if err != nil {
		t.Fatal("migration 3 → 4 :", err)
	}
	defer db.Close()
	if v := lignes(t, db, `PRAGMA user_version`); v[0] != "23" {
		t.Fatal(v)
	}
	var n int64
	if err := db.QueryRow(`SELECT sign_count FROM passkeys WHERE h=?`, h[:]).Scan(&n); err != nil || n != 0 {
		t.Fatal("passkey après migration :", n, err)
	}
	if _, err := db.Exec(`UPDATE passkeys SET sign_count=-1`); err == nil {
		t.Fatal("compteur négatif accepté")
	}
}

// Migration 5 → 6 (comptes sur mesure retirés, 26 novembre) : une base de préproduction qui a
// la table sur_mesure, avec une ligne et son nom, s'ouvre ; la table disparaît, son nom n'est
// plus dans les fichiers (base, WAL), comptes et passkeys sont gardés, et le schéma est celui
// d'une base neuve ; rejouée sans erreur.
func TestMigrationSansSurMesure(t *testing.T) {
	b := nouveauBanc(t)
	h, _, _ := b.inscrire(t, "lea")
	const nomSecret = "Nom-Donne-Par-Lexploitant"
	for _, q := range []string{`CREATE TABLE sur_mesure(h BLOB PRIMARY KEY REFERENCES comptes(h) ON DELETE CASCADE,
		salons INTEGER NOT NULL, places INTEGER NOT NULL, jours INTEGER NOT NULL, nom BLOB NOT NULL,
		depuis_jour INTEGER NOT NULL) WITHOUT ROWID`, `PRAGMA user_version=5`} {
		if _, err := b.db.Exec(q); err != nil {
			t.Fatal(q, err)
		}
	}
	if _, err := b.db.Exec(`INSERT INTO sur_mesure VALUES(?,2,50,30,?,0)`, h[:], []byte(nomSecret)); err != nil {
		t.Fatal(err)
	}
	b.db.Close()
	neuve, err := OuvrirBase(filepath.Join(t.TempDir(), "neuve.db"))
	if err != nil {
		t.Fatal(err)
	}
	schema := func(db *sql.DB) string {
		return strings.Join(lignes(t, db, `SELECT type || ':' || name || ':' || coalesce(sql,'') FROM sqlite_master ORDER BY name`), "\n")
	}
	want := schema(neuve)
	neuve.Close()
	for range 2 {
		db, err := OuvrirBase(b.chemin)
		if err != nil {
			t.Fatal("migration 5 → 6 :", err)
		}
		if v := lignes(t, db, `PRAGMA user_version`); v[0] != "23" {
			t.Fatal(v)
		}
		if got := schema(db); got != want {
			t.Fatalf("schéma migré :\n%s\nneuve :\n%s", got, want)
		}
		if n := lignes(t, db, `SELECT count(*) FROM comptes WHERE h=?`, h[:]); n[0] != "1" {
			t.Fatal("compte perdu")
		}
		if n := lignes(t, db, `SELECT count(*) FROM passkeys WHERE h=?`, h[:]); n[0] != "1" {
			t.Fatal("passkey perdue")
		}
		db.Close()
	}
	for _, f := range []string{b.chemin, b.chemin + "-wal"} {
		if c, err := os.ReadFile(f); err == nil && strings.Contains(string(c), nomSecret) {
			t.Fatalf("%s garde le nom", filepath.Base(f))
		}
	}
}

// Version 6 → 7 : colonne sessions.cred ajoutée en place, NULL pour les sessions existantes.
func TestMigrationCredSession(t *testing.T) {
	p := filepath.Join(t.TempDir(), "comptes.db")
	db, err := OuvrirBase(p)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`ALTER TABLE sessions DROP COLUMN cred`); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`PRAGMA user_version=6`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	db, err = OuvrirBase(p)
	if err != nil {
		t.Fatal("migration 6 → 7 :", err)
	}
	defer db.Close()
	if !colonne(db, "sessions", "cred") {
		t.Fatal("colonne cred absente")
	}
	if v := lignes(t, db, `PRAGMA user_version`); v[0] != "23" {
		t.Fatal(v)
	}
}

// Version 7 → 9 (D42-60, D42-61) : bannissements échus et suspendus effacés ; actifs rendus
// définitifs (passkeys : empreinte, clé publique, algorithme, BE ; plus d'empreinte de pseudo),
// leur compte effacé (passkeys, enveloppes, sessions) ; les autres comptes intacts ; schéma
// identique à celui d'une base neuve.
func TestMigrationBannisDefinitifs(t *testing.T) {
	p := filepath.Join(t.TempDir(), "comptes.db")
	db, err := OuvrirBase(p)
	if err != nil {
		t.Fatal(err)
	}
	for _, q := range []string{`DROP TABLE bannis_passkeys`, `DROP TABLE bannis`,
		`CREATE TABLE bannis(id BLOB PRIMARY KEY, h BLOB NOT NULL REFERENCES comptes(h) ON DELETE CASCADE,
			debut_jour INTEGER NOT NULL, jusqu_jour INTEGER NOT NULL, actif INTEGER NOT NULL, motif INTEGER NOT NULL,
			salons_fermes INTEGER NOT NULL) WITHOUT ROWID`,
		`CREATE UNIQUE INDEX bannis_h ON bannis(h)`, `PRAGMA user_version=7`} {
		if _, err := db.Exec(q); err != nil {
			t.Fatal(q, err)
		}
	}
	auj := jourDe(time.Now())
	hs := []string{h1, strings.Repeat("22", 16), strings.Repeat("33", 16), strings.Repeat("44", 16)}
	for i, h := range hs {
		if err := insCompte(db, h, "p_empreinte", "x'"+strings.Repeat(fmt.Sprintf("%02x", i+1), 32)+"'"); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(`INSERT INTO passkeys(cred_id,h,cle_pub,alg,be,ajoutee_mois) VALUES(?,x'`+h+`',x'01',-7,1,?)`,
			[]byte{byte(i), 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9}, mois); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(`INSERT INTO sessions(t_v,sid,h,cree_mois,expire_jour,persistante,par_recup)
			VALUES(randomblob(32),randomblob(16),x'`+h+`',?,?,0,0)`, mois, auj+jourS); err != nil {
			t.Fatal(err)
		}
	}
	// 0 : actif ; 1 : échu ; 2 : suspendu ; 3 : pas banni.
	for i, v := range []struct{ jusqu, actif int64 }{{auj + 365*jourS, 1}, {auj, 1}, {auj + 30*jourS, 0}} {
		if _, err := db.Exec(`INSERT INTO bannis VALUES(?,x'`+hs[i]+`',?,?,?,6,2)`, []byte{byte(i), 1, 1, 1, 1, 1, 1, 1},
			auj-10*jourS, v.jusqu, v.actif); err != nil {
			t.Fatal(err)
		}
	}
	db.Close()
	db, err = OuvrirBase(p)
	if err != nil {
		t.Fatal("migration 7 → 9 :", err)
	}
	defer db.Close()
	if v := lignes(t, db, `PRAGMA user_version`); v[0] != "23" {
		t.Fatal(v)
	}
	if got := schemaTexte(t, db); got != schemaNeuf(t) {
		t.Fatalf("schéma migré :\n%s\nneuve :\n%s", got, schemaNeuf(t))
	}
	got := lignes(t, db, `SELECT hex(id) || ' ' || debut_jour || ' ' || motif || ' ' || salons_fermes FROM bannis`)
	if len(got) != 1 || got[0] != "0001010101010101 "+strconv.FormatInt(auj-10*jourS, 10)+" 6 0" {
		t.Fatal(got)
	}
	e := empreinteCred([]byte{0, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9})
	if n := lignes(t, db, `SELECT count(*) FROM bannis_passkeys WHERE cred_e=? AND id=x'0001010101010101'
		AND cle_pub=x'01' AND alg=-7 AND be=1`, e[:]); n[0] != "1" ||
		lignes(t, db, `SELECT count(*) FROM bannis_passkeys`)[0] != "1" {
		t.Fatal("empreintes de passkeys :", n)
	}
	if got := lignes(t, db, `SELECT lower(hex(h)) FROM comptes ORDER BY h`); strings.Join(got, ",") != strings.Join(hs[1:], ",") {
		t.Fatal("comptes :", got)
	}
	for _, table := range []string{"passkeys", "sessions"} {
		if n := lignes(t, db, `SELECT count(*) FROM `+table+` WHERE h=x'`+h1+`'`); n[0] != "0" {
			t.Errorf("%s du compte banni gardées", table)
		}
		if n := lignes(t, db, `SELECT count(*) FROM `+table); n[0] != "3" {
			t.Errorf("%s des autres comptes : %v", table, n)
		}
	}
}

// schemaTexte : le texte exact du schéma (tables et index), pour comparer une base migrée à une
// base neuve.
func schemaTexte(t *testing.T, db *sql.DB) string {
	t.Helper()
	return strings.Join(lignes(t, db, `SELECT type || ':' || name || ':' || coalesce(sql,'') FROM sqlite_master ORDER BY name`), "\n")
}

// schemaSauf : schemaTexte sans la table nom.
func schemaSauf(t *testing.T, db *sql.DB, nom string) string {
	t.Helper()
	return strings.Join(lignes(t, db, `SELECT type || ':' || name || ':' || coalesce(sql,'') FROM sqlite_master
		WHERE name<>? ORDER BY name`, nom), "\n")
}

func schemaNeuf(t *testing.T) string {
	t.Helper()
	db, _ := ouvrir(t)
	return schemaTexte(t, db)
}

// Version 8 → 9 (D42-61) : l'empreinte du pseudo quitte les bannissements (colonne et index
// retirés, valeur absente des fichiers : le pseudo d'un banni redevient libre) ; bannissements et
// empreintes de passkeys gardés, sans clé publique (le compte est déjà effacé) : toujours refusées
// à l'inscription, jamais « banni » à la connexion ; schéma identique à celui d'une base neuve ;
// rejouée sans erreur.
func TestMigrationBannisSansPseudo(t *testing.T) {
	p := filepath.Join(t.TempDir(), "comptes.db")
	db, err := OuvrirBase(p)
	if err != nil {
		t.Fatal(err)
	}
	pe := []byte(strings.Repeat("Empreinte-Pseudo", 2)) // 32 octets, reconnaissables dans les fichiers
	cred := []byte("identifiant-de-passkey-bannie")
	e := empreinteCred(cred)
	for _, q := range []string{`DROP TABLE bannis_passkeys`, `DROP TABLE bannis`,
		`CREATE TABLE bannis(id BLOB PRIMARY KEY CHECK(typeof(id)='blob' AND length(id)=8),
			p_empreinte BLOB NOT NULL CHECK(typeof(p_empreinte)='blob' AND length(p_empreinte)=32),
			debut_jour INTEGER NOT NULL, motif INTEGER NOT NULL CHECK(motif BETWEEN 1 AND 10),
			salons_fermes INTEGER NOT NULL) WITHOUT ROWID`,
		`CREATE INDEX bannis_p_empreinte ON bannis(p_empreinte)`,
		`CREATE TABLE bannis_passkeys(cred_e BLOB PRIMARY KEY, id BLOB NOT NULL REFERENCES bannis(id) ON DELETE CASCADE) WITHOUT ROWID`,
		`CREATE INDEX bannis_passkeys_id ON bannis_passkeys(id)`,
		`ALTER TABLE comptes DROP COLUMN p_exact`, `PRAGMA user_version=8`} {
		if _, err := db.Exec(q); err != nil {
			t.Fatal(q, err)
		}
	}
	if _, err := db.Exec(`INSERT INTO bannis VALUES(x'0102030405060708',?,?,4,3)`, pe, jour); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO bannis_passkeys VALUES(?,x'0102030405060708')`, e[:]); err != nil {
		t.Fatal(err)
	}
	db.Close()
	neuve, _ := ouvrir(t)
	wantSauf := schemaSauf(t, neuve, "comptes")
	for range 2 {
		db, err := OuvrirBase(p)
		if err != nil {
			t.Fatal("migration 8 → 9 :", err)
		}
		if v := lignes(t, db, `PRAGMA user_version`); v[0] != "23" {
			t.Fatal(v)
		}
		// comptes.p_exact ajoutée en place (ALTER TABLE : texte du schéma différent, colonnes égales).
		if got := schemaSauf(t, db, "comptes"); got != wantSauf {
			t.Fatalf("schéma migré :\n%s\nneuve :\n%s", got, wantSauf)
		}
		if !colonne(db, "comptes", "p_exact") {
			t.Fatal("comptes.p_exact absente")
		}
		if got := lignes(t, db, `SELECT hex(id) || ' ' || debut_jour || ' ' || motif || ' ' || salons_fermes || ' ' || (p_exact IS NULL) FROM bannis`); len(got) != 1 ||
			got[0] != "0102030405060708 "+itoa(jour)+" 4 0 1" {
			t.Fatal(got)
		}
		if n := lignes(t, db, `SELECT count(*) FROM bannis_passkeys WHERE cred_e=? AND id=x'0102030405060708'
			AND cle_pub IS NULL AND alg IS NULL AND be IS NULL`, e[:]); n[0] != "1" {
			t.Fatal("empreinte de passkey :", n)
		}
		s, err := NewService(Config{DB: db, Cles: clesTest(1), Limites: limits.New(time.Now), Max: 10})
		if err != nil {
			t.Fatal(err)
		}
		if _, _, err := s.passkeyBannie(cred); !errors.Is(err, ErrIdentifiants) {
			t.Fatal("passkey bannie sans clé :", err)
		}
		if err := s.tx(func(tx *sql.Tx) error {
			b, err := credBannieTx(tx, cred)
			if err == nil && !b {
				err = errors.New("passkey bannie oubliée")
			}
			return err
		}); err != nil {
			t.Fatal(err)
		}
		db.Close()
	}
	for _, f := range []string{p, p + "-wal"} {
		if c, err := os.ReadFile(f); err == nil && strings.Contains(string(c), string(pe)) {
			t.Fatalf("%s garde l'empreinte du pseudo", filepath.Base(f))
		}
	}
}

// Version 10 → 11 (décision du propriétaire du 6 décembre, campagne d'essais, réponse finale sur
// ADMIN-3) : colonne comptes.compte_des (ancienneté) supprimée ; les comptes et leur cree_jour
// (qui sert ailleurs) restent ; colonnes identiques à celles d'une base neuve ; réouverture sans
// effet.
func TestMigrationAncienneteRetiree(t *testing.T) {
	p := filepath.Join(t.TempDir(), "comptes.db")
	db, err := OuvrirBase(p)
	if err != nil {
		t.Fatal(err)
	}
	if err := insCompte(db, h1, "", ""); err != nil {
		t.Fatal(err)
	}
	for _, q := range []string{`ALTER TABLE comptes ADD COLUMN compte_des INTEGER NOT NULL DEFAULT 0 CHECK(` + jourCheck("compte_des") + `)`,
		`UPDATE comptes SET compte_des=` + itoa(jour+86400), `PRAGMA user_version=10`} {
		if _, err := db.Exec(q); err != nil {
			t.Fatal(q, err)
		}
	}
	db.Close()
	neuve, _ := ouvrir(t)
	cols := `SELECT name || ':' || type FROM pragma_table_info('comptes') ORDER BY cid`
	want := strings.Join(lignes(t, neuve, cols), ",")
	for range 2 {
		db, err := OuvrirBase(p)
		if err != nil {
			t.Fatal("migration 10 → 11 :", err)
		}
		if v := lignes(t, db, `PRAGMA user_version`); v[0] != "23" {
			t.Fatal(v)
		}
		if colonne(db, "comptes", "compte_des") {
			t.Fatal("colonne compte_des gardée")
		}
		if got := strings.Join(lignes(t, db, cols), ","); got != want {
			t.Fatalf("colonnes migrées :\n%s\nneuve :\n%s", got, want)
		}
		if got := lignes(t, db, `SELECT lower(hex(h)) || ' ' || cree_jour FROM comptes`); len(got) != 1 ||
			got[0] != h1+" "+itoa(jour) {
			t.Fatal("compte ou cree_jour perdu :", got)
		}
		db.Close()
	}
}

// schema11 : comptes.db telle que la version publiée 1.0.7 la crée (sqlite_master, texte exact).
// À chaque version publiée qui change le schéma : garder aussi le sien.
//
//go:embed testdata/schema-11.sql
var schema11 string

// Version 19 → 20 (27 décembre 2026, attestation de l'app) : mêmes objets qu'une base neuve ; compte,
// session et appareil restent, l'appareil sans attestation, la session sans appareil.
func TestMigrationAttestation(t *testing.T) {
	db, p := ouvrir(t)
	if err := insCompte(db, h1, "", ""); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`DROP INDEX appareils_e; ALTER TABLE appareils DROP COLUMN att_mois; ALTER TABLE sessions DROP COLUMN e;
		INSERT INTO appareils(h, e, cle_pub, refuse, ajoute_mois) VALUES(unhex(?1), zeroblob(32), zeroblob(65), 0, 0);
		INSERT INTO sessions(t_v, sid, h, cree_mois, expire_jour, persistante, par_recup) VALUES(zeroblob(32), zeroblob(16), unhex(?1), 0, 0, 0, 0);
		PRAGMA user_version=19`, h1); err != nil {
		t.Fatal(err)
	}
	db.Close()
	db, err := OuvrirBase(p)
	if err != nil {
		t.Fatal(err)
	}
	if got := lignes(t, db, `SELECT a.att_mois || ' ' || (s.e IS NULL) FROM appareils a JOIN sessions s ON s.h = a.h`); len(got) != 1 || got[0] != "0 1" {
		t.Fatal(got)
	}
	neuve, _ := ouvrir(t)
	ddl := `SELECT sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY name`
	if got, want := lignes(t, db, ddl), lignes(t, neuve, ddl); !slices.Equal(got, want) {
		t.Fatalf("base migrée :\n%s\nneuve :\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
}

// Version 20 → 21 (29 décembre 2026, téléphone banni) : mêmes objets qu'une base neuve ; les
// bannissements restent, sans téléphone marqué.
func TestMigrationTelephones(t *testing.T) {
	db, p := ouvrir(t)
	if _, err := db.Exec(`DROP TABLE bans_leves; ALTER TABLE bannis DROP COLUMN telephones;
		INSERT INTO bannis(id, debut_jour, motif, salons_fermes) VALUES(x'0102030405060708', 0, 6, 0); PRAGMA user_version=20`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	db, err := OuvrirBase(p)
	if err != nil {
		t.Fatal(err)
	}
	if got := lignes(t, db, `SELECT motif || ' ' || telephones FROM bannis`); len(got) != 1 || got[0] != "6 0" {
		t.Fatal(got)
	}
	neuve, _ := ouvrir(t)
	ddl := `SELECT sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY name`
	if got, want := lignes(t, db, ddl), lignes(t, neuve, ddl); !slices.Equal(got, want) {
		t.Fatalf("base migrée :\n%s\nneuve :\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
}

// annuaire18 : tables de l'annuaire du schéma 18 (sqlite_master, texte exact).
//
//go:embed testdata/annuaire-18.sql
var annuaire18 string

// Versions 12 à 21 → 22 (29 décembre 2026, un seul nom quelle que soit la casse) : tables de l'annuaire recréées
// vides, mêmes objets qu'une base neuve ; le compte reste ; une entrée publiée ensuite est gardée
// par les ouvertures suivantes.
func TestMigrationAnnuaire(t *testing.T) {
	compte := func(db *sql.DB) string {
		t.Helper()
		return lignes(t, db, `SELECT (SELECT count(*) FROM comptes) || ' ' || (SELECT count(*) FROM annuaire) || ' ' ||
			(SELECT count(*) FROM kp) || ' ' || (SELECT count(*) FROM kp_pris) || ' ' || (SELECT count(*) FROM demandes) || ' ' ||
			(SELECT count(*) FROM annuaire_cles)`)[0]
	}
	neuve, _ := ouvrir(t)
	ddl := `SELECT sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY name`
	for _, v := range []string{"16", "18"} {
		db, p := ouvrir(t)
		if err := insCompte(db, h1, "", ""); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(`DROP TABLE demandes; DROP TABLE kp_pris; DROP TABLE kp; DROP TABLE annuaire; DROP TABLE annuaire_cles;` +
			annuaire18 + `PRAGMA user_version=` + v); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(`INSERT INTO annuaire(h, ik, cle_demandes, cert_cle, boite, jour_cle)
				VALUES(unhex(?1), zeroblob(32), zeroblob(1216), zeroblob(64), zeroblob(16), 0);
			INSERT INTO kp(h, n, kp, dernier_recours) VALUES(unhex(?1), 0, zeroblob(2432), 1);
			INSERT INTO kp_pris(h, e) VALUES(unhex(?1), zeroblob(32));
			INSERT INTO demandes(boite, n, jour, blob) VALUES(zeroblob(16), 1, 0, zeroblob(16384));
			INSERT INTO annuaire_cles(jour, sorte, sk) VALUES(0, 1, x'01')`, h1); err != nil {
			t.Fatal(err)
		}
		if v == "16" {
			if _, err := db.Exec(`ALTER TABLE annuaire RENAME COLUMN jour_cle TO jour`); err != nil {
				t.Fatal(err)
			}
		}
		db.Close()
		db, err := OuvrirBase(p)
		if err != nil {
			t.Fatal(v, err)
		}
		if got := compte(db); got != "1 0 0 0 0 0" || lignes(t, db, `PRAGMA user_version`)[0] != "23" {
			t.Fatal("après la migration depuis", v, ":", got)
		}
		if got, want := lignes(t, db, ddl), lignes(t, neuve, ddl); !slices.Equal(got, want) {
			t.Fatalf("base migrée depuis %s :\n%s\nneuve :\n%s", v, strings.Join(got, "\n"), strings.Join(want, "\n"))
		}
		insIdentite(t, db, [16]byte(unhex(t, h1)), nil, 0, 0)
		db.Close()
		if db, err = OuvrirBase(p); err != nil {
			t.Fatal(err)
		}
		if got := compte(db); got != "1 1 1 1 1 0" {
			t.Fatal("entrée du nouveau format effacée :", got)
		}
		db.Close()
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
			VALUES(?1, ?2, ?3, ?4, ?5, zeroblob(32), zeroblob(1216), zeroblob(64), ?6, 0);
		INSERT INTO kp(id, n, kp, dernier_recours) VALUES(?1, 0, zeroblob(2432), 1);
		INSERT INTO kp_pris(id, e) VALUES(?1, zeroblob(32));
		INSERT INTO demandes(boite, n, jour, blob) VALUES(?6, 1, ?7, zeroblob(16384))`, id[:], h, px, j, f, boite[:16],
		// demande jamais échue pour l'horloge des tests
		int64(jour)*2); err != nil {
		t.Fatal(err)
	}
}

// Identité ajoutée (conception 2026-12-25-identites §4.4) : jamais rattachée à un compte ; pseudo,
// sorte et fin tous présents ; tous absents pour la première, dont l'id est le h du compte. Le
// compte effacé emporte la première, jamais une ajoutée.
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

// Version 11 (1.0.7, la dernière publiée) → courante : lignes gardées, mêmes objets et mêmes
// colonnes qu'une base neuve, base intègre ; le compte migré sert ; rejouée sans effet.
func TestMigrationDepuisLaVersionPubliee(t *testing.T) {
	b := nouveauBanc(t)
	h, jeton, nc := b.inscrire(t, "lea")
	p := filepath.Join(t.TempDir(), "comptes.db")
	db, err := sql.Open("sqlite", "file:"+p+"?"+store.Pragmas)
	if err != nil {
		t.Fatal(err)
	}
	db.SetMaxOpenConns(1)
	if _, err := db.Exec(schema11 + `PRAGMA user_version=11`); err != nil {
		t.Fatal(err)
	}
	// Lignes d'un vrai compte, colonnes du schéma 11 seulement.
	if _, err := db.Exec(`ATTACH ? AS neuve`, b.chemin); err != nil {
		t.Fatal(err)
	}
	for _, table := range []string{"comptes", "passkeys", "enveloppes", "sessions"} {
		cols := strings.Join(lignes(t, db, `SELECT name FROM pragma_table_info(?) ORDER BY cid`, table), ",")
		if _, err := db.Exec(`INSERT INTO main.` + table + `(` + cols + `) SELECT ` + cols + ` FROM neuve.` + table); err != nil {
			t.Fatal(table, err)
		}
	}
	db.Close()
	b.db.Close()
	forme := func(db *sql.DB) string {
		return strings.Join(lignes(t, db, `SELECT m.type || ' ' || m.name || ' ' || coalesce((SELECT group_concat(name || ' ' || type || ' ' ||
			"notnull" || ' ' || coalesce(dflt_value,'') || ' ' || pk, ', ') FROM pragma_table_info(m.name)), '') FROM sqlite_master m ORDER BY m.name`), "\n")
	}
	neuve, _ := ouvrir(t)
	want := forme(neuve)
	for range 2 {
		db, err := OuvrirBase(p)
		if err != nil {
			t.Fatal(err)
		}
		if v := lignes(t, db, `PRAGMA user_version`); v[0] != itoa(VersionBase) {
			t.Fatal(v)
		}
		if v := lignes(t, db, `PRAGMA integrity_check`); v[0] != "ok" {
			t.Fatal(v)
		}
		if got := forme(db); got != want {
			t.Fatalf("base migrée :\n%s\nneuve :\n%s", got, want)
		}
		b.db = db
		b.relancer(t)
		c := b.session(t, jeton)
		if c.H != h {
			t.Fatal("session d'un autre compte")
		}
		var vr, envR []byte
		var refus int64
		if err := db.QueryRow(`SELECT v_r, env_r, refus_fin FROM comptes WHERE h=?`, h[:]).Scan(&vr, &envR, &refus); err != nil ||
			!bytes.Equal(vr, nc.VR[:]) || !bytes.Equal(envR, nc.EnvR[:]) || refus != 0 {
			t.Fatal("compte changé par la migration :", err, refus)
		}
		db.Close()
	}
}

// Version 22 → 23 (30 décembre 2026, ancien service retiré) : la table des pass payés part, empreintes
// comprises (fichier et WAL) ; le compte reste ; mêmes objets qu'une base neuve ; rejouée sans erreur.
func TestMigrationPassRetires(t *testing.T) {
	db, p := ouvrir(t)
	if err := insCompte(db, h1, "", ""); err != nil {
		t.Fatal(err)
	}
	q := strings.Repeat("Empreinte-De-Pass", 2)[:32]
	if _, err := db.Exec(`CREATE TABLE comptes_pass(q BLOB PRIMARY KEY, h BLOB NOT NULL REFERENCES comptes(h) ON DELETE CASCADE) WITHOUT ROWID;
		CREATE INDEX comptes_pass_h ON comptes_pass(h);
		INSERT INTO comptes_pass(q, h) VALUES(CAST(?1 AS BLOB), unhex(?2)); PRAGMA user_version=22`, q, h1); err != nil {
		t.Fatal(err)
	}
	db.Close()
	neuve, _ := ouvrir(t)
	ddl := `SELECT sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY name`
	for range 2 {
		db, err := OuvrirBase(p)
		if err != nil {
			t.Fatal(err)
		}
		if got, want := lignes(t, db, ddl), lignes(t, neuve, ddl); !slices.Equal(got, want) {
			t.Fatalf("base migrée :\n%s\nneuve :\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
		}
		if n := lignes(t, db, `SELECT count(*) FROM comptes`); n[0] != "1" {
			t.Fatal(n)
		}
		for _, f := range []string{p, p + "-wal"} {
			if c, err := os.ReadFile(f); err == nil && strings.Contains(string(c), q) {
				t.Fatalf("%s garde l'empreinte du pass", filepath.Base(f))
			}
		}
		db.Close()
	}
}
