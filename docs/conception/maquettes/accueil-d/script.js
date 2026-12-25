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

// Ouverture : le titre s'écrit, vit, s'efface, puis se réécrit.
const ouverture = document.querySelector(".ouverture"), geante = ouverture.querySelector(".geante"), frappe = geante.querySelector(".frappe");
const lettres = [...frappe.textContent].map((c) => { const i = document.createElement("i"); i.textContent = c; return i; });
frappe.setAttribute("aria-label", frappe.textContent); frappe.textContent = "";
const curseur = document.createElement("i"); curseur.className = "curseur";
frappe.append(...lettres);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function vie() {
  if (calme) { lettres.forEach((l) => l.classList.add("v")); ouverture.classList.add("dite"); return; }
  for (;;) {
    frappe.classList.remove("finie"); await pause(450);
    for (const l of lettres) { l.classList.add("v"); l.after(curseur); await pause(l.textContent === " " ? 70 : 38); }
    await pause(500); frappe.classList.add("finie"); ouverture.classList.add("dite");
    geante.style.setProperty("--dv", "26s"); geante.style.setProperty("--v", 0); await pause(26000);
    geante.classList.add("balaye"); await pause(900);
    lettres.forEach((l) => l.classList.remove("v")); curseur.remove();
    geante.style.setProperty("--dv", "0s"); geante.style.setProperty("--v", 1);
    geante.style.transition = "none"; geante.classList.remove("balaye"); geante.offsetWidth; geante.style.transition = "";
  }
}
vie();

// Durée d'appel et message vu par le serveur, calés sur le défilement.
const chrono = document.querySelector(".chrono"), acteAppel = chrono.closest("[data-p]");
const brouille = document.querySelector(".brouille"), acteServeur = brouille.closest("[data-p]"), clair = brouille.dataset.clair;
const SIGNES = "A9fQ2xZk7Lw0RmT4cVb8YpJ3nHs6EdG1uKi5oXq+/";
let dernier = -1;
ecoutes.push(() => {
  const s = Math.round(Math.max(0, (acteAppel._p - .3)) * 60);
  chrono.textContent = "00:" + String(s).padStart(2, "0");
  const n = Math.round(Math.max(0, Math.min(1, (acteServeur._p - .3) / .28)) * clair.length);
  if (n === dernier) return; dernier = n;
  let code = ""; for (let i = 0; i < n; i++) code += SIGNES[(i * 17 + clair.charCodeAt(i)) % SIGNES.length];
  brouille.innerHTML = "<u>" + code + "</u>" + clair.slice(n);
});
if (calme) brouille.innerHTML = "<u>kT4x9Lw0RmQ2cVb8YpJ3nHs6EdG1uKi</u>";
if (!calme) mesure();
