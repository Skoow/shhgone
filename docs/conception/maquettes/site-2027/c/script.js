// Le tracé : la caméra suit une route. À la fin, elle prend de la hauteur, et la route était le S de Shhgone.
{
const route = $(".route"), vol = $(".vol"), plan = $(".plan"), groupe = $(".plan g"), bande = $(".bande"), axe = $(".axe"), haltes = $$(".halte"), arrivee = $(".arrivee"), N = haltes.length, PAS = N + 1.6;
bande.setAttribute("d", TRACE); axe.setAttribute("d", TRACE);
$(".h-serveur code").textContent = hexa(700);

// Le tracé, relevé une fois : position et cap, sans saut de tour.
const LONG = axe.getTotalLength(), K = 600, pts = Array.from({ length: K + 1 }, (_, i) => axe.getPointAtLength(i / K * LONG));
const caps = [Math.PI]; for (let i = 1; i <= K; i++) { let a = Math.atan2(pts[i].y - pts[i - 1].y, pts[i].x - pts[i - 1].x); while (a - caps[i - 1] > Math.PI) a -= 2 * Math.PI; while (a - caps[i - 1] < -Math.PI) a += 2 * Math.PI; caps.push(a); }
const lit = (l, s) => { const x = borne(s / LONG) * K, i = Math.min(K - 1, Math.floor(x)); return entreDeux(l[i], l[i + 1], x - i); }, xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
// Le cap est adouci : on entre dans un virage et on en sort sans à-coup.
const cap = (s) => { let t = 0; for (let i = -4; i <= 4; i++) t += lit(caps, borne(s + i * 1.4, 0, LONG)); return t / 9; };
const DEBUT = 5, FIN = LONG - 3, place = (i) => entreDeux(DEBUT, FIN, i / (N - 1));

let L = 0, H = 0, U = 0, haut = false, prevu = 0, ici = -1, temps = calme ? 1 : 0;
const poses = haltes.map((h, i) => { const s = place(i); return { x: lit(xs, s), y: lit(ys, s), a: cap(s) }; });
const mesure = () => { L = vol.clientWidth; H = vol.clientHeight; haut = L < 760 || L < H * .9; U = (haut ? H * 1.12 : L * 1.22) / ((FIN - DEBUT) / (N - 1)); vol.classList.toggle("en-haut", haut); plan.setAttribute("viewBox", `${-L / 2} ${-H / 2} ${L} ${H}`); };

const image = () => {
  prevu = 0; const total = route.offsetHeight - innerHeight; let v = borne(scrollY / total) * PAS; if (calme) v = v > N - .4 ? PAS : Math.round(v);
  // Un palier à chaque halte, puis la route.
  const n = Math.min(N - 1, Math.floor(v)), t = n === N - 1 ? 0 : lisse(.34, 1, v - n), s = entreDeux(place(n), place(Math.min(N - 1, n + 1)), t);
  const recul = lisse(N - .78, N + .25, v), efface = lisse(N + .2, N + 1, v), tourne = haut ? Math.PI / 2 : 0;
  const large = haut ? L / 86 : Math.min(H / 88, L / 112), fin = { x: haut ? 50 : 50, y: haut ? 58 : 50 };
  const k = U * Math.exp(Math.log(large / U) * recul) * (1 - (haut ? .46 : .3) * Math.sin(Math.PI * t)) * entreDeux(.86, 1, lisse(0, 1, temps)), a = entreDeux(cap(s) - tourne, 0, recul);
  const g = lisse(0, .8, recul), cx = entreDeux(lit(xs, s), fin.x, g), cy = entreDeux(lit(ys, s), fin.y, g), co = Math.cos(-a), si = Math.sin(-a);
  groupe.setAttribute("transform", `scale(${k.toFixed(4)}) rotate(${(-a * 57.29578).toFixed(3)}) translate(${(-cx).toFixed(4)} ${(-cy).toFixed(4)})`);
  bande.style.strokeWidth = entreDeux(Math.min(15, (haut ? L * 1.36 : H * .84) / U), 15, lisse(.1, .7, recul)).toFixed(3);
  haltes.forEach((h, i) => {
    const p = poses[i], dx = (p.x - cx) * k, dy = (p.y - cy) * k, X = dx * co - dy * si, Y = dx * si + dy * co, r = p.a - tourne - a, e = k / U, m = Math.hypot(L, H) * .5 * (1 + e);
    const vu = Math.hypot(X, Y) < m; h.classList.toggle("vue", vu); if (vu) h.style.transform = `translate(${X.toFixed(1)}px,${Y.toFixed(1)}px) rotate(${r.toFixed(4)}rad) scale(${e.toFixed(4)})`;
    h.style.setProperty("--m", (100 - 130 * lisse(i / N * .6, i / N * .6 + .4, efface)).toFixed(1) + "%"); h.classList.toggle("s-efface", efface > 0);
  });
  vol.style.setProperty("--loin", lisse(0, .3, recul).toFixed(3)); arrivee.style.opacity = lisse(.75, 1, efface); arrivee.style.visibility = efface > .7 ? "visible" : "hidden";
  $(".s-haut").classList.toggle("s-pose", scrollY > route.offsetHeight - 70);
};
const demande = () => (prevu ||= requestAnimationFrame(image));

// Au clavier, un lien posé sur la route y amène la caméra.
vol.addEventListener("focusin", (e) => { const i = haltes.indexOf(e.target.closest(".halte")); if (i >= 0) scrollTo(0, (i + .12) / PAS * (route.offsetHeight - innerHeight)); vol.scrollTop = vol.scrollLeft = 0; });
addEventListener("scroll", demande, { passive: true }); addEventListener("resize", () => { mesure(); demande(); });
mesure();
jourNuit((nuit) => { for (const i of $$("img[data-e]")) i.src = `ecrans/${i.dataset.e}${nuit ? "-nuit" : ""}.webp`; demande(); });
if (!calme) { const t0 = performance.now(), va = (t) => { temps = borne((t - t0) / 1400); demande(); if (temps < 1) requestAnimationFrame(va); }; requestAnimationFrame(va); }
}
