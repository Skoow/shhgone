package api

import (
	"database/sql"
	"encoding/json"
	"go/ast"
	"path/filepath"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"
)

// corpsDuCode : chaque corps JSON que internal/api sait lire (struct à étiquettes json), rempli de s
// et de n selon le type des champs. Un corps neuf entre de lui-même dans les attaques.
func corpsDuCode(t *testing.T, s, n string) (out [][]byte) {
	t.Helper()
	nommes := map[string]ast.Expr{}
	var tous []*ast.StructType
	for _, sf := range serverSources(t) {
		if !strings.Contains(filepath.ToSlash(sf.path), "internal/api/") {
			continue
		}
		ast.Inspect(sf.f, func(x ast.Node) bool {
			switch x := x.(type) {
			case *ast.TypeSpec:
				nommes[x.Name.Name] = x.Type
			case *ast.StructType:
				tous = append(tous, x)
			}
			return true
		})
	}
	var valeur func(e ast.Expr, prof int) any
	remplir := func(st *ast.StructType, prof int) map[string]any {
		m := map[string]any{}
		for _, f := range st.Fields.List {
			if f.Tag == nil {
				continue
			}
			nom, _, _ := strings.Cut(reflect.StructTag(strings.Trim(f.Tag.Value, "`")).Get("json"), ",")
			if nom != "" && nom != "-" {
				m[nom] = valeur(f.Type, prof+1)
			}
		}
		return m
	}
	valeur = func(e ast.Expr, prof int) any {
		if prof > 6 {
			return nil
		}
		switch e := e.(type) {
		case *ast.StarExpr:
			return valeur(e.X, prof)
		case *ast.ArrayType:
			return []any{valeur(e.Elt, prof+1)}
		case *ast.StructType:
			return remplir(e, prof)
		case *ast.Ident:
			if d, ok := nommes[e.Name]; ok {
				return valeur(d, prof+1)
			}
			if strings.Contains(e.Name, "int") {
				return json.RawMessage(n)
			}
			if e.Name == "bool" {
				return true
			}
		}
		return s
	}
	for _, st := range tous {
		if m := remplir(st, 0); len(m) > 0 {
			out = append(out, mustJSON(m))
		}
	}
	if len(out) < 40 {
		t.Fatalf("%d corps trouvés", len(out))
	}
	return out
}

func lignes(t *testing.T, db *sql.DB, q string) (out []string) {
	t.Helper()
	rows, err := db.Query(q)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	for rows.Next() {
		var x string
		if err := rows.Scan(&x); err != nil {
			t.Fatal(err)
		}
		out = append(out, x)
	}
	return out
}

// Entrées piégées (injection SQL, chemins, balises, nombres hors bornes, caractères invisibles) dans
// chaque champ de chaque corps, sur chaque route, avec la session d'un compte : jamais d'erreur
// interne ni de détail dans la réponse, bases intactes, compte voisin inchangé.
func TestEntreesPiegees(t *testing.T) {
	e := newEnvTout(t)
	moi, voisin := e.inscrire(t, remoteA, "lea"), e.inscrire(t, remoteB, "zoe")
	etat := func() string {
		w := e.do(req{method: "GET", path: "/api/account", hdr: sess(voisin.session)})
		expect(t, w, 200, "")
		return w.Body.String()
	}
	const schema = `SELECT coalesce(sql, name) FROM sqlite_master ORDER BY name`
	avant, tables := etat(), [][]string{lignes(t, e.db, schema), lignes(t, e.cdb, schema)}

	b32 := strings.Repeat("A", 43)
	code := regexp.MustCompile(`^[a-z0-9_]{2,24}$`)
	vues := map[int]int{}
	for i, p := range [][2]string{
		{`x' OR '1'='1`, `-1`},
		{`zoe'; DROP TABLE comptes; --`, `9223372036854775807`},
		{`" UNION SELECT h FROM comptes --`, `0`},
		{`../../../../etc/passwd`, `1e400`},
		{`%2e%2e%2fcomptes.db` + "\x00", `4294967296`},
		{`<script>alert(1)</script>`, `1.5`},
		{"zoe\u202e\u200b\u0000", `-9223372036854775808`},
		{`$(id);` + "`id`" + `|id`, `"1"`},
		{b32, `1`},
		{strings.Repeat("a", 8000), `2147483648`},
	} {
		bodies := corpsDuCode(t, p[0], p[1])
		for _, r := range routesDuCode(t, "/api/") {
			envoyes := bodies
			if r.method == "GET" {
				envoyes = [][]byte{nil}
			}
			for _, b := range envoyes {
				e.clk.Add(50 * time.Millisecond)
				w := e.do(req{method: r.method, path: r.path, remote: remoteN(vues[0] % 60000), body: b, hdr: map[string]string{
					"X-Shh-Session": moi.session, "X-Shh-Access": b32, "X-Shh-Manage": b32, "X-Shh-Membre": b32,
					"X-Shh-Piece": b32[:22], "X-Shh-Pass": b32}})
				vues[0]++
				vues[w.Code]++
				if w.Code >= 500 && w.Code != 503 {
					t.Fatalf("%s %s (piège %d) %.200s : %d %s", r.method, r.path, i, b, w.Code, w.Body.String())
				}
				if w.Code >= 400 && w.Body.Len() > 0 {
					if m, _ := jsonOf(t, w)["error"].(string); !code.MatchString(m) {
						t.Fatalf("%s %s : détail dans l'erreur : %q", r.method, r.path, w.Body.String())
					}
				}
			}
		}
	}
	if vues[400] == 0 || vues[200]+vues[204] == 0 {
		t.Fatal("essais sans portée", vues)
	}
	t.Log("réponses par code (0 : total)", vues)

	if !slices.Equal(tables[0], lignes(t, e.db, schema)) || !slices.Equal(tables[1], lignes(t, e.cdb, schema)) {
		t.Fatal("tables changées")
	}
	for _, db := range []*sql.DB{e.db, e.cdb} {
		if l := lignes(t, db, `PRAGMA integrity_check`); !slices.Equal(l, []string{"ok"}) {
			t.Fatal(l)
		}
	}
	// La session de l'attaquant a tenu jusqu'au bout : les routes du compte ont bien été atteintes.
	expect(t, e.do(req{method: "GET", path: "/api/account", hdr: sess(moi.session)}), 200, "")
	if x := etat(); x != avant {
		t.Fatalf("compte voisin changé :\n%s\n%s", avant, x)
	}
}
