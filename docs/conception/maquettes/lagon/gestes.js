// Gestes de l'iPhone : l'écran suit le doigt, garde son élan et se rattrape en mouvement. En Flutter :
// CupertinoPageRoute pour le retour, SpringSimulation (mêmes amorti et réponse) pour le reste.

// Un ressort, en courbe toute faite : « v » est la vitesse du doigt (px/s) vers l'arrivée, « reste » le chemin qui reste (px).
function elan(reste, v = 0, amorti = 1, reponse = .34) {
  if (fige()) return { duration: 0 };
  const w = 2 * Math.PI / reponse, v0 = Math.max(-2500, Math.min(2500, v)) / Math.max(1, Math.abs(reste)), wd = w * Math.sqrt(1 - amorti * amorti);
  const e = (t) => amorti < 1 ? Math.exp(-amorti * w * t) * (Math.cos(wd * t) + (amorti * w - v0) / wd * Math.sin(wd * t)) : (1 + (w - v0) * t) * Math.exp(-w * t);
  const fin = reponse * 1.7, l = Array.from({ length: 41 }, (_, i) => i === 40 ? 1 : +(1 - e(fin * i / 40)).toFixed(4));
  return { duration: fin * 1000, easing: `linear(${l})` };
}
// Où le geste s'arrêterait tout seul.
const portee = (v) => v * .099;
// Au bord, ça résiste au lieu de bloquer.
const resiste = (d, max) => d * max * .55 / (max + .55 * Math.abs(d));
// La vitesse du doigt sur les 80 dernières millisecondes.
const allure = () => { const l = []; return { note: (t, x) => { l.push([t, x]); while (l.length > 2 && t - l[0][0] > 80) l.shift(); }, v: (t) => { const a = l[0], b = l.at(-1); return !b || t - b[0] > 80 || b[0] === a[0] ? 0 : (b[1] - a[1]) / (b[0] - a[0]) * 1000; } }; };
// Suivre un doigt jusqu'au lâcher.
function suis(e0, bouge, lache) {
  const m = (e) => e.pointerId === e0.pointerId && bouge(e), f = (e) => { if (e.pointerId !== e0.pointerId) return; arrete(); lache(e); };
  const arrete = () => { removeEventListener("pointermove", m); for (const n of ["pointerup", "pointercancel"]) removeEventListener(n, f); };
  addEventListener("pointermove", m); for (const n of ["pointerup", "pointercancel"]) addEventListener(n, f);
  return arrete;
}
const avale = (x) => { x.glissee = true; setTimeout(() => (x.glissee = false)); };
// Tirer une ligne sur le côté : le fond dit ce qui va se passer, l'action part au lâcher. Un côté sans action résiste.
const tireLigne = (x, r, e0, actes) => { const k = x.el.offsetWidth / x.el.getBoundingClientRect().width, c = $(".vuf", r); let d = 0, sens = 0;
  suis(e0, (e) => { if (x.trie) return; const dx = (e.clientX - e0.clientX) * k, dy = Math.abs(e.clientY - e0.clientY) * k, l = Math.abs(dx), v = dx > 0 ? "g" : "d"; if (!sens && (l < 8 || dy > l)) return; sens = 1; d = Math.sign(dx) * (actes[v] ? Math.min(120, l) + resiste(Math.max(0, l - 120), 40) : resiste(l, 24)); c.style.transform = `translateX(${d}px)`; r.dataset.vers = actes[v] ? v : ""; r.classList.toggle("pret", Math.abs(d) > 72); },
    (e) => { if (!sens) return; avale(x); const f = Math.abs(d) > 72 && e.type === "pointerup" && actes[d > 0 ? "g" : "d"]; c.animate([{ transform: `translateX(${d}px)` }, { transform: "none" }], elan(d, 0, .9)); c.style.transform = ""; r.classList.remove("pret"); if (f) f(); }); };

// Tirer une fenêtre vers le bas la ferme, comme toucher à côté. Une fenêtre qui attend une réponse résiste et revient.
function tireFeuille(x, e0) {
  const f = e0.target.closest(".feuille"); if (!f || e0.target.closest("input,textarea,.curseur")) return;
  for (let n = e0.target; n !== f; n = n.parentElement) if (getComputedStyle(n).touchAction === "none") return;
  const k = x.el.offsetWidth / x.el.getBoundingClientRect().width, H = f.offsetHeight + 8, voile = $$(".voile", x.el).at(-1), tenue = $("[data-reste]", x.el), a = allure();
  const pose = () => new DOMMatrix(getComputedStyle(f).transform).m42; let d0 = pose(), d, pris;
  if (d0 > 1) { pris = true; f.getAnimations().forEach((n) => n.cancel()); f.style.animation = "none"; f.style.transform = `translateY(${d0}px)`; }
  x.fenetreTiree = pris; a.note(e0.timeStamp, e0.clientY * k); let y0 = e0.clientY; d = d0;
  suis(e0, (e) => {
    const dy = (e.clientY - y0) * k, dx = (e.clientX - e0.clientX) * k;
    if (x.trie) return;
    if (!pris) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 9) return; if (pris === false) return;
      pris = Math.abs(dy) > Math.abs(dx) && (dy > 0 ? f.scrollTop <= 0 : f.scrollHeight <= f.clientHeight + 1); if (!pris) return;
      x.fenetreTiree = true; clearTimeout(x.appui); y0 = e.clientY; d0 = 0; f.style.animation = "none"; return;
    }
    a.note(e.timeStamp, e.clientY * k); d = d0 + dy; if (d < 0) d = resiste(d, 60); else if (tenue) d = resiste(d, 120);
    f.style.transform = `translateY(${d}px)`; voile.style.animation = "none"; voile.style.opacity = Math.min(1, 1 - d / H);
  }, (e) => {
    x.fenetreTiree = false; if (!pris) return; const v = a.v(e.timeStamp);
    if (e.type === "pointerup" && !tenue && d + portee(v) > H * .4 && v > -50) { x.jet = elan(H - d, v); voile.click(); x.jet = null; }
    avale(x); if (f.parentNode !== x.el || !d) return;
    f.style.transform = voile.style.opacity = ""; const o = elan(d, d > 0 ? -v : v); f.animate([{ transform: `translateY(${d}px)` }, { transform: "none" }], o); voile.animate([{ opacity: Math.min(1, 1 - d / H) }, { opacity: 1 }], { duration: o.duration, easing: "ease-out" });
  });
}

// Glisser depuis le bord gauche revient en arrière : l'écran d'avant est dessous. Rien n'est quitté tant que le geste n'est pas allé au bout.
function tireRetour(x, e0) {
  const b = $(".ecran [data-va][data-r]", x.el), hote = x.el.parentNode, z = x.el.getBoundingClientRect(), k = x.el.offsetWidth / z.width, W = x.el.offsetWidth, a = allure();
  let g = x.bord, non; if (!g && (!b || (e0.clientX - z.left) * k > 22 || $(".feuille,.menu,.vision,.prisevue", x.el))) return false;
  let p0 = 0, p = 0, x0 = e0.clientX; const pose = (n) => hote.style.setProperty("--gp", p = n);
  if (g) { p0 = +getComputedStyle(hote).getPropertyValue("--gp"); g.anim.onfinish = null; g.anim.cancel(); pose(p0); }
  a.note(e0.timeStamp, e0.clientX * k);
  suis(e0, (e) => {
    const dx = (e.clientX - x0) * k;
    if (!g) {
      if (non || Math.max(Math.abs(dx), Math.abs(e.clientY - e0.clientY) * k) < 9) return;
      if (dx < Math.abs(e.clientY - e0.clientY) * k) return void (non = true);
      x0 = e.clientX; document.activeElement?.blur(); g = x.bord = { b, vue: x.dessous(b.dataset.va) }; hote.style.setProperty("--W", W + "px"); x.el.classList.add("glissant"); return pose(0);
    }
    a.note(e.timeStamp, e.clientX * k); pose(Math.max(0, Math.min(1, p0 + dx / W)));
  }, (e) => {
    if (!g) return; const v = a.v(e.timeStamp), va = e.type === "pointerup" && p * W + v * .3 > W * .45, but = +va; avale(x);
    g.anim = hote.animate([{ "--gp": p }, { "--gp": but }], elan((but - p) * W, va ? v : -v)); pose(but);
    g.anim.onfinish = () => { x.bord = null; x.glissee = false; if (va) { x.net = true; g.b.click(); x.net = false; } g.vue.remove(); x.el.classList.remove("glissant"); hote.style.removeProperty("--gp"); };
  });
  return true;
}

// Une demande qui vient d'arriver suit le doigt vers le haut, puis se range.
function tireDem(x, e0) {
  const p = e0.target.closest(".demd"); if (!p) return;
  const k = x.el.offsetWidth / x.el.getBoundingClientRect().width, a = allure(); let pris, d = 0;
  suis(e0, (e) => {
    const v = (e0.clientY - e.clientY) * k; if (!pris && Math.abs(v) < 8) return; pris = true;
    a.note(e.timeStamp, v); d = v < 0 ? resiste(v, 24) : v; p.style.transform = `translateY(${-d}px)`; p.style.opacity = 1 - Math.max(0, d) / 90;
  }, (e) => {
    if (!pris) return; avale(x); const v = a.v(e.timeStamp);
    if (e.type === "pointerup" && v > -50 && d + portee(v) > 24) return x.rangeDem();
    p.animate([{ transform: p.style.transform, opacity: p.style.opacity }, { transform: "none", opacity: 1 }], elan(d, -v, .85)); p.style.transform = p.style.opacity = "";
  });
}

// Le logo des quatre pages : S en tête de la barre, son point dit le réseau ; grand S en points derrière.
const petitS = () => { const coupe = horsLigne || maille; return `<span class="zs ${coupe ? "coupe" : ""}" role="img" aria-label="Shhgone, ${coupe ? "hors réseau" : "en ligne"}">${LOGO}</span>`; };
const grandS = () => `<i class="grands" aria-hidden="true"></i>`;
// Tirer la page vers le bas dessine le S ; lâché une fois fini, il vérifie les nouveaux messages.
function tireS(x, e0) {
  const n = $(".ecran>.nappe", x.el), l = n && $(".defile", n); if (!$(".zb", n || x.el) || !l || l.scrollTop > 0 || !l.contains(e0.target) || e0.target.closest(".fenetre,.feuille,input")) return;
  const k = x.el.offsetWidth / x.el.getBoundingClientRect().width; let s, d = 0, non;
  suis(e0, (e) => {
    const dx = (e.clientX - e0.clientX) * k, dy = (e.clientY - e0.clientY) * k; if (non) return;
    if (!s) { if (Math.hypot(dx, dy) < 10) return; if (dy < Math.abs(dx) * 1.5) return void (non = true); x.tireS = true; clearTimeout(x.appui); s = document.createElement("div"); s.className = "zt"; s.innerHTML = LOGO; n.before(s); }
    d = Math.max(0, resiste(dy - 10, 300)); n.style.transform = `translateY(${d}px)`; s.style.setProperty("--t", Math.min(1, d / 64));
  }, (e) => {
    if (!s) return; avale(x); x.tireS = false; const fini = d >= 64 && e.type === "pointerup";
    const rentre = (de) => { n.animate([{ transform: `translateY(${de}px)` }, { transform: "none" }], elan(de)); n.style.transform = ""; s.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: "forwards" }).onfinish = () => s.remove(); };
    if (!fini) return rentre(d);
    navigator.vibrate?.(8); s.classList.add("va"); n.animate([{ transform: `translateY(${d}px)` }, { transform: "translateY(64px)" }], elan(d - 64)); n.style.transform = "translateY(64px)"; setTimeout(() => rentre(64), 700);
  });
}

// Une seule entrée pour ces deux gestes ; sur un vrai doigt, le défilement attend quand on tire la fenêtre.
function gestes(x) {
  x.el.addEventListener("pointerdown", (e) => { if (e.isPrimary && !e.button && tireRetour(x, e) === false) { tireFeuille(x, e); tireDem(x, e); tireS(x, e); } }, true);
  x.el.addEventListener("touchmove", (e) => { if (x.fenetreTiree || x.bord || x.tireS) e.cancelable && e.preventDefault(); }, { passive: false });
}
