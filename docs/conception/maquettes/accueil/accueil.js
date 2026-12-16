// Maquette de l'accueil : aucune requête réseau, aucune dépendance.
const root = document.documentElement;
root.classList.replace("no-js", "js");

const calm = matchMedia("(prefers-reduced-motion: reduce)");
const phone = matchMedia("(max-width: 899px)");
const stage = document.getElementById("stage");

// Sélecteur « Vous / Le serveur » : la pastille glisse (transitions.dev, tabs sliding).
const seg = stage.querySelector(".seg");
const pill = seg.querySelector(".seg-pill");
const views = [...seg.querySelectorAll("button")];

function placePill(animate) {
  const on = views.find((b) => b.getAttribute("aria-checked") === "true");
  if (!animate) pill.style.transition = "none";
  pill.style.transform = `translateX(${on.offsetLeft - 3}px)`;
  pill.style.width = `${on.offsetWidth}px`;
  if (!animate) {
    void pill.offsetWidth;
    pill.style.transition = "";
  }
}

// Seule la couche affichée est lue par les lecteurs d'écran.
function hideLayers(box, view) {
  for (const n of box.querySelectorAll(".plain")) n.setAttribute("aria-hidden", String(view === "serveur"));
  for (const n of box.querySelectorAll(".sealed")) n.setAttribute("aria-hidden", String(view !== "serveur"));
}
hideLayers(stage, "vous");

function setView(view) {
  if (stage.dataset.view === view) return;
  stage.dataset.view = view;
  hideLayers(stage, view);
  for (const b of views) b.setAttribute("aria-checked", String(b.dataset.view === view));
  placePill(true);
}

for (const b of views) b.addEventListener("click", () => setView(b.dataset.view));
seg.addEventListener("keydown", (e) => {
  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
  const next = stage.dataset.view === "vous" ? "serveur" : "vous";
  setView(next);
  views.find((b) => b.dataset.view === next).focus();
});
requestAnimationFrame(() => placePill(false));
addEventListener("resize", () => placePill(false));

document.querySelector("[data-show-server]").addEventListener("click", () => {
  setView(stage.dataset.view === "serveur" ? "vous" : "serveur");
  if (phone.matches) stage.scrollIntoView({ behavior: calm.matches ? "auto" : "smooth", block: "center" });
});

// La scène suit la section lue (ordinateur) : demande, minuteur, serveur, pièces jointes.
const scenes = [...document.querySelectorAll(".chap")];
const seen = new IntersectionObserver(
  (entries) => {
    if (phone.matches) return;
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      const state = e.target.dataset.etat;
      stage.dataset.state = state;
      setView(state === "server" ? "serveur" : "vous");
    }
  },
  { rootMargin: "-45% 0px -45% 0px" },
);
for (const s of scenes) seen.observe(s);

// Minuteur : la valeur de l'en-tête change sur place (transitions.dev, text swap soft).
const label = document.getElementById("timer-label");
function softSwap(el, next) {
  const prev = el.dataset.text ?? el.textContent;
  if (prev === next) return;
  el.dataset.text = next;
  clearTimeout(el._t);
  const out = Object.assign(document.createElement("span"), { className: "t-soft-old", textContent: prev });
  out.setAttribute("aria-hidden", "true");
  const inn = Object.assign(document.createElement("span"), { className: "t-soft-new", textContent: next });
  const w0 = el.getBoundingClientRect().width;
  el.classList.remove("is-swapping");
  el.replaceChildren(out, inn);
  const w1 = inn.getBoundingClientRect().width;
  el.style.width = `${w0}px`;
  void el.offsetWidth;
  el.classList.add("is-swapping");
  el.style.width = `${w1}px`;
  el._t = setTimeout(() => {
    el.classList.remove("is-swapping");
    el.style.removeProperty("width");
    el.textContent = next;
  }, 280);
}
const opts = [...stage.querySelectorAll(".opts button")];
for (const o of opts) {
  o.addEventListener("click", () => {
    for (const x of opts) x.setAttribute("aria-checked", String(x === o));
    softSwap(label, o.textContent);
  });
}

// « Dès lu » : le code de la porte se défait en points, puis la place se referme.
function vanish(m) {
  if (!m || !m.isConnected) return;
  if (calm.matches) return m.remove();
  const app = m.closest(".app");
  const a = app.getBoundingClientRect();
  const r = m.getBoundingClientRect();
  const dust = document.createElement("div");
  dust.className = "dust";
  dust.setAttribute("aria-hidden", "true");
  for (let k = 0; k < 22; k++) {
    const d = document.createElement("i");
    const t = k / 21;
    const s = 2 + (1 - t) * 3.5;
    d.style.cssText = `left:${r.left - a.left + 14 + t * (r.width - 28)}px;top:${r.top - a.top + r.height * (0.3 + 0.4 * ((k * 7) % 5) / 4)}px;--s:${s}px;--o:${0.95 - t * 0.6};--x:${18 + t * 46}px;--y:${-10 - ((k * 13) % 7) * 4}px;--d:${t * 260}ms`;
    dust.append(d);
  }
  app.append(dust);
  m.classList.add("gone");
  setTimeout(() => m.classList.add("fold"), 650);
  setTimeout(() => { m.remove(); dust.remove(); }, 1300);
}
const doorCode = document.getElementById("vanish");
new IntersectionObserver((entries, io) => {
  if (!entries.some((e) => e.isIntersecting)) return;
  io.disconnect();
  setTimeout(() => vanish(doorCode), 4200);
}, { threshold: 0.6 }).observe(doorCode);

// Téléphone : chaque section montre la scène qui la concerne (copie figée, hors lecture d'écran).
function buildSlots() {
  for (const slot of document.querySelectorAll(".slot")) slot.replaceChildren();
  if (!phone.matches) return;
  for (const slot of document.querySelectorAll(".slot")) {
    const state = slot.dataset.slot;
    if (state === "chat") continue;
    const copy = stage.cloneNode(true);
    copy.removeAttribute("id");
    copy.querySelectorAll("[id]").forEach((n) => n.removeAttribute("id"));
    copy.querySelector(".seg").remove();
    copy.dataset.state = state;
    copy.dataset.view = state === "server" ? "serveur" : "vous";
    copy.setAttribute("aria-hidden", "true");
    copy.inert = true;
    slot.append(copy);
  }
}
buildSlots();
phone.addEventListener("change", () => {
  buildSlots();
  if (!phone.matches) return;
  stage.dataset.state = "chat";
});

// Entrées : une fois par section, le titre, puis le texte, puis le reste.
const reveal = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      reveal.unobserve(e.target);
      e.target.classList.add("in");
    }
  },
  { rootMargin: "0px 0px -8% 0px" },
);
for (const box of document.querySelectorAll(".chap, .band, .close, .proof")) {
  box.querySelectorAll(".reveal").forEach((el, k) => {
    el.style.setProperty("--k", k);
    reveal.observe(el);
  });
}

// Bulles « i » : placées sous ou sur leur bouton, fermées au défilement.
for (const tip of document.querySelectorAll(".tip")) {
  const btn = document.querySelector(`[popovertarget="${tip.id}"]`);
  btn.setAttribute("aria-expanded", "false");
  btn.setAttribute("aria-controls", tip.id);
  tip.addEventListener("toggle", (e) => {
    const open = e.newState === "open";
    btn.setAttribute("aria-expanded", String(open));
    if (!open) return;
    tip.classList.add("placed");
    const b = btn.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    const left = Math.max(16, Math.min(b.left + b.width / 2 - t.width / 2, innerWidth - t.width - 16));
    const below = b.bottom + 10;
    tip.style.left = `${left}px`;
    tip.style.top = `${below + t.height < innerHeight - 16 ? below : b.top - t.height - 10}px`;
  });
}
addEventListener("scroll", () => {
  for (const tip of document.querySelectorAll(".tip:popover-open")) tip.hidePopover();
}, { passive: true });

// Pseudo : aperçu local seulement, rien n'est envoyé.
const pseudo = document.getElementById("pseudo");
const echo = document.getElementById("pseudo-echo");
pseudo.addEventListener("input", () => {
  echo.textContent = `@${pseudo.value.trim() || "…"}`;
});
