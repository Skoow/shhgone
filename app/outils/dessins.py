"""Écrit lib/theme/dessins.dart (fonds des conversations) et lib/theme/emojis.dart depuis la maquette."""
import json, math, re, pathlib, subprocess
R = pathlib.Path(__file__).resolve().parents[2]
M, T = R / "docs/conception/maquettes/lagon", R / "app/lib/theme"
TETE = "// Écrit par outils/dessins.py : ne pas modifier à la main.\n"
JS = """const fs=require("fs"),m=process.argv[1]+"/",lis=f=>fs.readFileSync(m+f,"utf8"),app=lis("app.js");global.window={};
eval(lis("emojis.js"));const ligne=n=>app.split("\\n").find(l=>l.startsWith("const "+n+" ="));
const [D,U,A,S,N,C]=new Function(lis("dessins.js").split("// Peint un dessin")[0]+lis("dessins.js").match(/const UNIVERS = {[^}]*};/)[0]+lis("dessins.js").match(/const CARREAU.*/)[0]+lis("dessins.js").match(/const AU_CHOIX.*/)[0]+ligne("NOMSEMO")+ligne("CASES")+app.split("\\n").find(l=>l.startsWith("for (const [t, l] of CASES)"))+"return [Object.assign({},...Object.values(DESSINS)),UNIVERS,AU_CHOIX,SIGNE,NOMSEMO,CASES]")();
console.log(JSON.stringify([D,U,A,S,N,C,window.DESSINS_EMO]))"""
D, U, CHOIX, SIGNE, NOMS, CASES, EMO = json.loads(subprocess.check_output(["node", "-e", JS, str(M)]))
dart = lambda s: json.dumps(s, ensure_ascii=False).replace("$", "\\$") if "'" in s else f"'{s}'"

teintes = re.findall(r"^  (\w+)\('", (T / "couleurs.dart").read_text(), re.M)
themes = [t for t in U if t in teintes or t in CHOIX]
utiles = dict.fromkeys(n for t in themes for n in U[t].split())
(T / "dessins.dart").write_text(TETE + "const univers = <String, String>{\n" + "".join(f"  '{t}': '{U[t]}',\n" for t in themes)
    + "};\n\n/// Les fonds proposés à qui crée son thème.\nconst auChoix = <String, String>{\n" + "".join(f"  '{k}': '{n}',\n" for k, n in CHOIX.items())
    + f"}};\n\nconst signe = '{SIGNE}';\n\nconst dessins = <String, String>{{\n" + "".join(f"  '{n}':\n      '{D[n]}',\n" for n in utiles) + "};\n")

def fois(a, b):
    return [a[0]*b[0]+a[2]*b[1], a[1]*b[0]+a[3]*b[1], a[0]*b[2]+a[2]*b[3], a[1]*b[2]+a[3]*b[3], a[0]*b[4]+a[2]*b[5]+a[4], a[1]*b[4]+a[3]*b[5]+a[5]]
def matrice(t):
    m = [1, 0, 0, 1, 0, 0]
    for f, v in re.findall(r"(\w+)\(([^)]*)\)", t or ""):
        v = [float(x) for x in re.split(r"[ ,]+", v.strip())]
        if f == "translate": m = fois(m, [1, 0, 0, 1, v[0], v[1] if len(v) > 1 else 0])
        elif f == "scale": m = fois(m, [v[0], 0, 0, v[-1], 0, 0])
        elif f == "rotate":
            c, s = math.cos(math.radians(v[0])), math.sin(math.radians(v[0])); x, y = v[1:] or (0, 0)
            m = fois(m, [c, s, -s, c, x-c*x+s*y, y-s*x-c*y])
        else: raise SystemExit(f)
    return m
def forme(b, a):
    n = lambda k: float(a[k])
    if b == "path": return a["d"]
    if b == "ellipse":
        x, y, r, s = n("cx"), n("cy"), n("rx"), n("ry")
        return f"M{x-r:g} {y:g}a{r:g} {s:g} 0 1 0 {2*r:g} 0a{r:g} {s:g} 0 1 0 {-2*r:g} 0z"
    x, y, w, h = n("x"), n("y"), n("width"), n("height"); r = min(n("rx"), w/2, h/2); c = lambda i, j: f"a{r:g} {r:g} 0 0 1 {i*r:g} {j*r:g}"
    return f"M{x+r:g} {y:g}h{w-2*r:g}{c(1,1)}v{h-2*r:g}{c(-1,1)}h{2*r-w:g}{c(-1,-1)}v{2*r-h:g}{c(1,-1)}z"
def lis(svg):
    pile, l = [[1, 0, 0, 1, 0, 0]], []
    for fin, b, attrs in re.findall(r"<(/?)(\w+)([^>]*)>", svg):
        a = dict(re.findall(r'([\w:-]+)="([^"]*)"', attrs))
        if b == "svg": continue
        if fin: pile.pop(); continue
        m = fois(pile[-1], matrice(a.get("transform")))
        if b == "g": pile.append(m); continue
        t = "" if m == [1, 0, 0, 1, 0, 0] else " ".join(f"{x:.4g}" for x in m)
        f, s = (a.get(k, "none").lstrip("#").replace("none", "") for k in ("fill", "stroke"))
        f, s = ("".join(2*c for c in x) if len(x) == 3 else x for x in (f, s))
        l.append(";".join([f, s, a.get("stroke-width", ""), a.get("opacity", ""), t, forme(b, a)]))
    return "|".join(l)
signe = lambda c: "".join(chr(int(x, 16)) for x in c.split("-") if x != "fe0f")
sortie = [TETE + "/// Nos émojis, par famille : le signe, son nom, son dessin.\nconst emojis = <String, Map<String, (String, String)>>{\n"]
for famille, l in CASES:
    sortie.append(f"  {dart(famille)}: {{\n" + "".join(f"    '{signe(c)}': (\n      {dart(NOMS[c])},\n      '{lis(EMO[c])}',\n    ),\n" for c in l) + "  },\n")
(T / "emojis.dart").write_text("".join(sortie) + "};\n")
print(len(themes), "fonds,", len(utiles), "dessins,", sum(len(l) for _, l in CASES), "émojis")
