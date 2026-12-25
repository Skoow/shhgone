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

// La scène épinglée : chaque [data-de] reçoit sa propre avancée (--p) et .on tant qu'il est à l'écran.
const scene = document.querySelector(".scene"), plateau = scene.querySelector(".plateau");
const parties = [...plateau.querySelectorAll("[data-de]")].map((e) => ({ e, de: +e.dataset.de, a: +e.dataset.a, debut: +(e.dataset.debut || e.dataset.de) }));
const chronos = [...plateau.querySelectorAll(".chrono")];
let h0 = -1;
function joue() {
  const P = scene._p || 0, h = Math.min(1, P / .1);
  if (h !== h0) { h0 = h; plateau.style.setProperty("--h", h.toFixed(4)); }
  for (const x of parties) {
    const on = P >= x.de && P < x.a;
    if (on !== x.on) { x.on = on; x.e.classList.toggle("on", on); }
    if (on && !calme) x.e.style.setProperty("--p", Math.max(0, Math.min(1, (P - x.debut) / (x.a - x.debut))).toFixed(4));
  }
  const s = Math.max(0, Math.round((P - .892) * 300));
  for (const c of chronos) c.textContent = "00:" + String(s).padStart(2, "0");
}
ecoutes.push(joue);
if (calme) { addEventListener("scroll", () => { const r = scene.getBoundingClientRect(); scene._p = Math.max(0, Math.min(1, -r.top / (r.height - innerHeight))); joue(); }, { passive: true }); joue(); }
else mesure();
