// Mes couleurs : bulles envoyées, bulles reçues, boutons, coches. Prêtes ou libres, par-dessus n'importe quel thème.
// Le texte passe tout seul en clair ou en foncé : aucun choix ne rend un message illisible.
const mesCouleurs = {};
const CIBLES = [["moi", "Envoyées"], ["recu", "Reçues"], ["bt", "Boutons"], ["lu", "Coches"]];
const PRETES = { Noir: "#1b1d26", Gris: "#69707f", Rouge: "#c62f45", Orange: "#d9661f", Jaune: "#f2c230", Vert: "#177a55", Turquoise: "#0c8c9b", Bleu: "#2563d9", Violet: "#6b3fd4", Rose: "#d63a8a" };

const canaux = (x) => [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16) / 255);
const lineaire = (x) => canaux(x).map((v) => (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4));
const contraste = (a, b) => { const l = (x) => { const [r, g, u] = lineaire(x); return .2126 * r + .7152 * g + .0722 * u + .05; }, m = l(a), n = l(b); return Math.max(m, n) / Math.min(m, n); };
const versOkl = (x) => { const [r, g, u] = lineaire(x), l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * u), m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * u), s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * u);
  const a = 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, b = .0259040371 * l + .7827717662 * m - .808675766 * s; return [.2104542553 * l + .793617785 * m - .0040720468 * s, Math.hypot(a, b), Math.atan2(b, a) * 180 / Math.PI]; };
const eclaire = (x, d) => { const [L, C, h] = versOkl(x); return okl(Math.max(0, Math.min(1, L + d)), C, h); };
const surCouleur = (x) => (contraste(x, "#ffffff") >= 4.5 || contraste(x, "#ffffff") > contraste(x, "#14162a") ? "#ffffff" : "#14162a");
// La même teinte, juste assez claire ou foncée pour se voir sur ce fond.
const lisible = (x, fondx, mini) => { const pas = contraste(fondx, "#ffffff") > contraste(fondx, "#000000") ? .03 : -.03; for (let i = 0; i < 30 && contraste(x, fondx) < mini; i++) x = eclaire(x, pas); return x; };
const degrade = (x) => [x, eclaire(x, surCouleur(x) === "#ffffff" ? -.08 : .04)];

const peinsCouleurs = (el, t) => {
  const { moi, recu, bt, lu } = mesCouleurs, n = nuitOn(), page = n ? "#12141f" : "#f4f5fb", s = (k, v) => (v ? el.style.setProperty(k, v) : el.style.removeProperty(k));
  const [m1, m2] = moi ? degrade(moi) : [], [b1, b2] = bt ? degrade(bt) : [], a = bt && lisible(bt, page, 4.5), sousLu = moi || okl(.5, THEMES[t].c, THEMES[t].h);
  s("--bu1", m1); s("--bu2", m2); s("--smoi", moi && surCouleur(moi)); s("--bt1", b1); s("--bt2", b2); s("--sbt", bt && surCouleur(bt)); s("--bta", a); s("--btsur", a && surCouleur(a));
  s("--rec", recu); s("--rect", recu && surCouleur(recu)); s("--lu", lu && lisible(lu, page, 3)); s("--lub", lu ? lisible(lu, sousLu, 3) : moi && lisible("#8fd0ff", moi, 3));
  el.classList.toggle("cbt", !!bt); el.classList.toggle("crec", !!recu);
};

const hsv = (h, s, v) => "#" + [5, 3, 1].map((n) => { const k = (n + h / 60) % 6; return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))).toString(16).padStart(2, "0"); }).join("");
let cible = "moi", libre3 = [265, .7, .85];
const nuancesDe = () => { const v = mesCouleurs[cible], prete = Object.values(PRETES).includes(v);
  return `<button role="radio" aria-checked="${!v}" data-a="teinteoui" data-c="" aria-label="Celle du thème"><i class="duth"></i></button>${Object.entries(PRETES).filter(([n]) => cible !== "lu" || n !== "Vert").map(([n, c]) => `<button role="radio" aria-checked="${v === c}" data-a="teinteoui" data-c="${c}" aria-label="${n}"><i style="background:${c}"></i></button>`).join("")}<button role="radio" aria-checked="${!!v && !prete}" data-a="teintelibre" aria-label="Choisir une autre couleur"><i class="arc"></i></button>`; };
const palette = () => `<div class="libre"><div class="carrec" style="--t:${libre3[0]};--x:${libre3[1]};--y:${1 - libre3[2]}"><i></i></div><input type="range" class="arcl" min="0" max="359" value="${libre3[0]}" aria-label="Teinte"></div>`;

ECRANS.couleurs = () => page("Mes couleurs", `<div class="apercu" inert>${bulle(0, "Tu arrives quand ?", "18:01")}${bulle(1, "Dans dix minutes", "18:02")}<div class="saisie"><span class="champ">Message</span><button class="rond fort">${ic("microphone!")}</button><button class="rond fort">${ic("paper-plane-right!")}</button></div></div>
  ${seg(CIBLES.map((c) => c[1]), CIBLES.findIndex((c) => c[0] === cible), "cible")}<div class="nuances" role="radiogroup" aria-label="Couleur">${nuancesDe()}</div><div class="zlibre"></div>`, "apparence");
const repeins = (x) => { apps.forEach((a) => a.teinte(true)); $(".nuances", x.el).innerHTML = nuancesDe(); };
Object.assign(ACT, {
  cible(x, b) { ACT.segm(x, b); cible = CIBLES[b.dataset.i][0]; $(".nuances", x.el).innerHTML = nuancesDe(); $(".zlibre", x.el).innerHTML = ""; },
  teinteoui(x, b) { if (b.dataset.c) mesCouleurs[cible] = b.dataset.c; else delete mesCouleurs[cible]; $(".zlibre", x.el).innerHTML = ""; repeins(x); },
  teintelibre(x) { const z = $(".zlibre", x.el); mesCouleurs[cible] = hsv(...libre3); repeins(x); z.innerHTML = palette(); const c = $(".carrec", z), r = $(".arcl", z);
    const pose3 = () => { c.style.setProperty("--t", libre3[0]); c.style.setProperty("--x", libre3[1]); c.style.setProperty("--y", 1 - libre3[2]); mesCouleurs[cible] = hsv(...libre3); repeins(x); };
    const vise = (e) => { const q = c.getBoundingClientRect(), k = (v) => Math.max(0, Math.min(1, v)); libre3[1] = k((e.clientX - q.left) / q.width); libre3[2] = 1 - k((e.clientY - q.top) / q.height); pose3(); };
    c.onpointerdown = (e) => { c.setPointerCapture(e.pointerId); vise(e); c.onpointermove = vise; }; c.onpointerup = c.onpointercancel = () => (c.onpointermove = null); r.oninput = () => { libre3[0] = +r.value; pose3(); }; z.scrollIntoView({ block: "end", behavior: "smooth" }); },
});
