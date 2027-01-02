"""Écrit lib/theme/traces.dart depuis les icônes de la maquette (Phosphor, MIT, et les nôtres)."""
import json, re, pathlib, subprocess
R = pathlib.Path(__file__).resolve().parents[2]
src = R / "docs/conception/maquettes/lagon/icones.js"
D = json.loads(subprocess.check_output(["node", "-e", "global.window={};eval(require(\"fs\").readFileSync(process.argv[1],\"utf8\"));console.log(JSON.stringify(window.ICONES))", str(src)]))
# Celles que les pages ajoutent, dont un groupe donne son trait à ses formes.
for nom, autre, svg in re.findall(r"^ICONES(?:\.(\w+)|\[\"([^\"]+)\"\]) = '(.*)';$", (src.parent / "pages.js").read_text(), re.M):
    D[nom or autre] = re.sub(r"<g([^>]*)>(.*?)</g>", lambda m: re.sub(r"<(\w+)", rf"<\1{m[1]}", m[2]), svg)
def cercle(a):
    x, y, r = (float(a[k]) for k in ("cx", "cy", "r"))
    return f"M{x-r:g},{y:g}a{r:g},{r:g},0,1,0,{2*r:g},0a{r:g},{r:g},0,1,0,{-2*r:g},0Z"
def rect(a):
    x, y, w, h, r = (float(a[k]) for k in ("x", "y", "width", "height", "rx"))
    c = lambda dx, dy: f"a{r:g},{r:g},0,0,1,{dx:g},{dy:g}"
    return f"M{x+r:g},{y:g}h{w-2*r:g}{c(r,r)}v{h-2*r:g}{c(-r,r)}h{2*r-w:g}{c(-r,-r)}v{2*r-h:g}{c(r,-r)}Z"
out, traits, pairs = [], [], []
for nom, svg in sorted(D.items()):
    if nom == "etincelle": continue  # le S : outils à part (logo)
    traces, au_trait = [], []
    for bal, attrs in re.findall(r"<(\w+)([^>]*?)/?>", svg):
        a = dict(re.findall(r'([\w-]+)="([^"]*)"', attrs))
        if "transform" in a: raise SystemExit(f"{nom} : transform non lu")
        d = a["d"] if bal == "path" else cercle(a) if bal == "circle" else rect(a)
        if "stroke" in a: au_trait.append(f"({a['stroke-width']}, '{d}')")
        else: traces.append(d)
    if au_trait: traits.append(f"  '{nom}': [{', '.join(au_trait)}],")
    if 'fill-rule="evenodd"' in svg: pairs.append(nom)
    out.append(f"  '{nom}': '{' '.join(traces)}',")
(R / "app/lib/theme/traces.dart").write_text("// Écrit par outils/icones.py : ne pas modifier à la main.\nconst traces = <String, String>{\n" + "\n".join(out) + "\n};\n\n// Ce qui se dessine au trait, et sa largeur, en plus des formes pleines.\nconst traits = <String, List<(double, String)>>{\n" + "\n".join(traits) + "\n};\n\n// Percées : un tracé dans l'autre fait un trou.\nconst percees = {" + ", ".join(f"'{n}'" for n in pairs) + "};\n")
print(len(out), "icônes")
