// Écrit lib/essai/plan.dart : le plan dessiné de la maquette et ses trajets inventés, pour les essais seulement.
// NODE_PATH doit mener à Playwright. Usage : node outils/plan.cjs
const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
const racine = path.resolve(__dirname, "../..");
(async () => {
  const b = await chromium.launch(), p = await b.newPage();
  await p.goto("file://" + path.join(racine, "docs/conception/maquettes/lagon/index.html"));
  const d = await p.evaluate(() => {
    const s = new DOMParser().parseFromString(PLAN, "text/html").querySelector("svg"), q = (c) => [...s.querySelectorAll(c)], n = (e, a) => +e.getAttribute(a);
    const trace = (c) => q(c).map((e) => e.getAttribute("d")).join("");
    return {
      formes: { eau: trace(".eau"), vert: trace(".vert"), fin: trace(".fin path"), petite: trace(".petite path"), rail: trace(".rail"), bat: q(".bat rect").map((e) => `M${n(e, "x")} ${n(e, "y")}h${n(e, "width")}v${n(e, "height")}h${-n(e, "width")}z`).join(""), rue: trace(".rue path"), grande: trace(".grande") },
      mots: q("text[x]").map((e) => [e.getAttribute("class"), e.textContent, n(e, "x"), n(e, "y")]),
      noms: q("textPath").map((e) => [e.parentNode.getAttribute("class"), e.textContent, s.querySelector(e.getAttribute("href")).getAttribute("d"), parseFloat(e.getAttribute("startOffset")) / 100]),
      coins: COINS, rues: RUESN,
      trajets: Object.entries(TRAJETS).map(([k, t]) => [k, t.p.map((q) => [q[0], q[1], q[2], q[3], q[4]]), t.lieu, CONNUS[k], t.bat, t.coupes, t.res]),
      ou: Object.fromEntries(["papa", "sarah", "lina", "awa", "moi"].map((k) => [k, lieuDe(k).slice(0, 2)])),
    };
  });
  await b.close();
  const t = (s) => JSON.stringify(s).replace(/\$/g, "\\$"), f = (v) => +(+v).toFixed(1), pt = (l) => `[${l.map((q) => `(${f(q[0])}, ${f(q[1])})`).join(", ")}]`;
  const modes = { arret: "arret", marche: "marche", course: "course", velo: "velo", voiture: "voiture", train: "train" };
  fs.writeFileSync(path.join(racine, "app/lib/essai/plan.dart"), `// Écrit par outils/plan.cjs : ne pas modifier à la main.
// ignore_for_file: prefer_single_quotes
import '../modele/carte.dart';

const formes = <String, String>{
${Object.entries(d.formes).map(([k, v]) => `  '${k}': '${v}',`).join("\n")}
};
const mots = <(String, String, double, double)>[
${d.mots.map(([c, m, x, y]) => `  ('${c}', ${t(m)}, ${f(x)}, ${f(y)}),`).join("\n")}
];
const noms = <(String, String, String, double)>[
${d.noms.map(([c, m, q, o]) => `  ('${c}', ${t(m)}, '${q}', ${o}),`).join("\n")}
];
const coins = <(double, double, String, int)>[
${d.coins.map(([x, y, m, c]) => `  (${x}, ${y}, ${t(m)}, 0xFF${c.slice(1).toUpperCase()}),`).join("\n")}
];
const rues = <(String, List<(double, double)>)>[
${d.rues.map(([m, l]) => `  (${t(m)}, ${pt(l)}),`).join("\n")}
];
const places = <String, (double, double)>{
${Object.entries(d.ou).map(([k, q]) => `  '${k}': (${f(q[0])}, ${f(q[1])}),`).join("\n")}
};
const pas = <String, List<(double, double, double, Allure, String, String)>>{
${d.trajets.map(([k, p, lieu, connus]) => `  '${k}': [\n${p.map((q) => { const a = q[3] === "arret" || !q[3] ? lieu[q[0] + "," + q[1]] || "" : ""; return `    (${f(q[0])}, ${f(q[1])}, ${f(q[2])}, Allure.${modes[q[3]] || "arret"}, ${t(a)}, ${t(connus[a] || "")}),`; }).join("\n")}\n  ],`).join("\n")}
};
const tours = <(double, double)>${pt(d.trajets[0][1].find((q) => q[4])[4])};
const batteries = <String, List<(double, int)>>{
${d.trajets.map((x) => `  '${x[0]}': [${x[4].map((q) => `(${q[0]}, ${q[1]})`).join(", ")}],`).join("\n")}
};
const coupures = <(double, double)>[${d.trajets[0][5].map((q) => `(${q[0]}, ${q[1]})`).join(", ")}];
const reseaux = <String, List<(double, String)>>{
${d.trajets.map((x) => `  '${x[0]}': [${x[6].map((q) => `(${q[0]}, '${q[1]}')`).join(", ")}],`).join("\n")}
};
`);
})();
