// --p (0 à 1) sur chaque [data-p] : « pin » = avancée dans une section épinglée, sinon traversée de l'écran.
const calme = matchMedia("(prefers-reduced-motion: reduce)").matches;
const suivis = [...document.querySelectorAll("[data-p]")];
const ecoutes = [];
function mesure() {
  const H = innerHeight;
  for (const e of suivis) {
    const r = e.getBoundingClientRect();
    let p = e.dataset.p === "pin" ? -r.top / Math.max(1, r.height - H) : (H - r.top) / (H + r.height);
    p = Math.max(0, Math.min(1, p));
    if (e._p !== p) { e._p = p; e.style.setProperty("--p", p.toFixed(4)); }
  }
  for (const f of ecoutes) f();
}
if (!calme) {
  let prevu = false;
  const demande = () => { if (!prevu) { prevu = true; requestAnimationFrame(() => { prevu = false; mesure(); }); } };
  addEventListener("scroll", demande, { passive: true });
  addEventListener("resize", demande);
  addEventListener("load", demande);
  mesure();
}
// Ce qui entre dans l'écran reçoit .la (une seule fois).
const vus = new IntersectionObserver((l) => { for (const x of l) if (x.isIntersecting) { x.target.classList.add("la"); vus.unobserve(x.target); } }, { rootMargin: "0px 0px -12% 0px" });
document.querySelectorAll("[data-vu]").forEach((e) => vus.observe(e));

// Le trait : une courbe qui passe par tous les [data-ancre], dessinée à mesure qu'on descend ; le point en est la tête.
const racine = document.documentElement, page = document.querySelector(".page"), trait = page.querySelector(".trait"), point = page.querySelector(".point");
let pts = [], longs = [], quand = [], total = 0;
function construis() {
  const o = page.getBoundingClientRect(), H = innerHeight;
  pts = [...page.querySelectorAll("[data-ancre]")].filter((e) => e.offsetParent !== null || getComputedStyle(e).position === "fixed").map((e) => {
    const r = e.getBoundingClientRect(); return { e, x: r.left + r.width / 2 - o.left, y: r.top + r.height / 2 - o.top, droit: e.dataset.ancre === "droit" };
  });
  let d = `M${pts[0].x} ${pts[0].y}`; longs = [0]; quand = [0];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], plat = Math.abs(b.y - a.y) < 2;
    if (b.droit) d += `L${b.x} ${b.y}`;
    else {
      const k = Math.max(40, (b.y - a.y) * .5), m = Math.min(160, innerWidth * .11), suite = pts[i + 1], aPlat = a.droit && i > 1 && Math.abs(pts[i - 2].y - a.y) < 2, bPlat = suite && suite.droit && Math.abs(suite.y - b.y) < 2;
      const c1 = aPlat ? [a.x + Math.sign(a.x - pts[i - 2].x) * Math.min(70, m), a.y] : [a.x, a.y + k];
      const c2 = b.e.dataset.ancre === "h" ? [b.x - Math.min(220, k * 1.2), b.y] : bPlat ? [b.x - Math.sign(suite.x - b.x) * Math.min(m, k), b.y] : [b.x, b.y - k];
      d += `C${c1[0]} ${c1[1]} ${c2[0]} ${c2[1]} ${b.x} ${b.y}`;
    }
    trait.setAttribute("d", d); longs.push(trait.getTotalLength());
    quand.push(Math.max(quand[i - 1] + (plat ? Math.abs(b.x - a.x) * .9 : 1), b.y - H * .56));
  }
  total = longs[longs.length - 1];
  const max = racine.scrollHeight - H, fin = quand[quand.length - 1];
  if (fin > max - 4) quand = quand.map((q) => q * (max - 4) / fin);
  trait.style.strokeDasharray = total;
  avance();
}
function avance() {
  if (!total) return;
  let L = total;
  if (!calme) {
    const s = scrollY; let i = 1;
    while (i < quand.length - 1 && quand[i] < s) i++;
    const t = Math.max(0, Math.min(1, (s - quand[i - 1]) / Math.max(1, quand[i] - quand[i - 1])));
    L = longs[i - 1] + t * (longs[i] - longs[i - 1]);
  }
  trait.style.strokeDashoffset = total - L;
  const p = trait.getPointAtLength(L);
  point.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px)`;
  for (let i = 1; i < pts.length; i++) {
    const oui = L >= longs[i] - .5 && !(calme && pts[i].e.classList.contains("bout"));
    if (pts[i].oui !== oui) { pts[i].oui = oui; pts[i].e.classList.toggle("passe", oui); }
  }
  const fini = L >= total - .5, sig = page.querySelector(".signe");
  if (!racine.classList.contains("intro") || racine.classList.contains("pret")) point.style.setProperty("--e", fini ? (sig.offsetWidth * .15 / 18).toFixed(2) : L < 1 ? gros() : 1);
}
const gros = () => (parseFloat(getComputedStyle(page.querySelector("h1")).fontSize) * .135 / 18).toFixed(2);
ecoutes.push(avance);
let attente; addEventListener("resize", () => { clearTimeout(attente); attente = setTimeout(construis, 120); });
addEventListener("load", construis);

// Ouverture : le point écrit « Shhgone », le mot reste un instant, puis le point l'efface et rejoint le titre.
async function ouverture() {
  await document.fonts.ready; construis();
  if (!racine.classList.contains("intro")) return;
  const grand = document.querySelector(".grand"), g = grand.getBoundingClientRect(), o = page.getBoundingClientRect();
  const y = g.top + g.height * .74 - o.top, x0 = g.left - o.left - g.height * .16, x1 = g.right - o.left + g.height * .05, e = g.height * .16 / 18;
  const ici = (x) => `translate(${x}px,${y}px)`, doux = "cubic-bezier(.6,0,.2,1)", joues = [];
  let saute = false; const stop = () => { saute = true; joues.forEach((a) => a.finish()); };
  addEventListener("scroll", stop, { once: true, passive: true });
  const joue = (el, images, duree) => { const a = el.animate(images, { duration: saute ? 0 : duree, easing: doux, fill: "forwards" }); joues.push(a); return a.finished; };
  point.style.setProperty("--e", e); point.style.transform = ici(x0);
  point.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 250 });
  await new Promise((r) => setTimeout(r, saute ? 0 : 350));
  const cache = "inset(-.2em 100% -.2em -.1em)", montre = "inset(-.2em -.1em -.2em -.1em)";
  await Promise.all([joue(point, [{ transform: ici(x0) }, { transform: ici(x1) }], 850), joue(grand, [{ clipPath: cache }, { clipPath: montre }], 850)]);
  await new Promise((r) => setTimeout(r, saute ? 0 : 650));
  await Promise.all([joue(point, [{ transform: ici(x1) }, { transform: ici(x0) }], 700), joue(grand, [{ clipPath: montre }, { clipPath: cache }], 700)]);
  racine.classList.add("pret"); point.style.setProperty("--e", gros());
  const a = pts[0]; await joue(point, [{ transform: ici(x0) }, { transform: `translate(${a.x}px,${a.y}px)` }], 800);
  joues.forEach((j) => j.cancel()); removeEventListener("scroll", stop); avance();
}
ouverture();

// QR de démonstration (motif fixe, ne mène nulle part).
{
  const q = document.querySelector(".qrcode"); let g = 41, d = "";
  const alea = () => (g = g * 16807 % 2147483647) / 2147483647;
  const coin = (x, y) => `M${x} ${y}h7v7h-7zM${x + 1} ${y + 1}v5h5v-5zM${x + 2} ${y + 2}h3v3h-3z`;
  for (let y = 0; y < 25; y++) for (let x = 0; x < 25; x++) {
    if ((x < 8 && y < 8) || (x > 16 && y < 8) || (x < 8 && y > 16)) continue;
    if (alea() < .47) d += `M${x} ${y}h1v1h-1z`;
  }
  q.innerHTML = `<path fill-rule="evenodd" d="${coin(0, 0) + coin(18, 0) + coin(0, 18) + d}"/>`;
}

// La scène des deux téléphones : chaque [data-de] reçoit sa propre avancée (--p) et .on tant qu'il est à l'écran.
const scene = document.querySelector(".scene"), plateau = scene.querySelector(".plateau");
const parties = [...plateau.querySelectorAll("[data-de]")].map((e) => ({ e, de: +e.dataset.de, a: +e.dataset.a, debut: +(e.dataset.debut || e.dataset.de) }));
const chronos = [...plateau.querySelectorAll(".chrono")];
let h0 = -1;
function joue() {
  const P = scene._p || 0, h = Math.min(1, P / .04);
  if (h !== h0) { h0 = h; plateau.style.setProperty("--h", h.toFixed(4)); }
  for (const x of parties) {
    const on = P >= x.de && P < x.a;
    if (on !== x.on) { x.on = on; x.e.classList.toggle("on", on); }
    if (on && !calme) x.e.style.setProperty("--p", Math.max(0, Math.min(1, (P - x.debut) / (x.a - x.debut))).toFixed(4));
  }
  const s = Math.max(0, Math.round((P - .87) * 300));
  for (const c of chronos) c.textContent = "00:" + String(s).padStart(2, "0");
}
ecoutes.push(joue);
if (calme) { addEventListener("scroll", () => { const r = scene.getBoundingClientRect(); scene._p = Math.max(0, Math.min(1, -r.top / (r.height - innerHeight))); joue(); }, { passive: true }); plateau.style.setProperty("--h", 1); joue(); }
else mesure();
