// Position : une fois, ou en direct sur une carte. La carte vient de notre serveur (OpenStreetMap), jamais d'un tiers.
const rueH = ["M-20 96C90 70 180 118 420 84", "M-20 236C120 214 230 262 420 226", "M-20 372C90 356 260 398 420 360", "M-20 520C140 500 240 540 420 498", "M-20 668C120 640 280 690 420 650", "M-20 800C120 790 260 820 420 790"];
const rueV = ["M58-20C74 200 40 480 72 880", "M150-20C166 220 132 520 164 880", "M246-20C262 260 226 500 258 880", "M338-20C352 240 320 560 348 880"];
const PLAN = `<svg class="plan" viewBox="0 0 390 844" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect class="sol" width="390" height="844"/><path class="eau" d="M-20 592C90 560 170 640 260 604S380 560 420 574V640C360 628 320 664 250 676S80 640-20 668Z"/><path class="vert" d="M166 244C200 240 226 250 250 246L238 372C214 378 190 368 158 372ZM-10 700H64V800H-10ZM352 96 420 88V216L346 226Z"/><g class="petite"><path d="M-20 160H420M-20 304H150M250 304H420M-20 446H420M-20 734H420M104-20V880M200-20V240M200 380V880M296-20V880"/></g><g class="rue">${[...rueH, ...rueV].map((d) => `<path d="${d}"/>`).join("")}</g><path class="grande" d="M-20 470C110 440 210 330 420 300"/></svg>`;
const pointeur = (k, c = "") => `<span class="pin ${c}">${av(k)}</span>`;
// En direct : chacun décide pour soi. Partager la mienne propose à l'autre de partager la sienne ; la carte s'ouvre en touchant sa photo.
const etatDirect = (q) => ["", `${NOMS[q]} voit ta position, en attente de la sienne`, "Touche sa photo pour ouvrir la carte"][directs.get(q) || 0];
const ligneDirect = (q) => `<button class="ligne lignedirect" role="switch" aria-checked="${directs.has(q)}" data-a="direct" data-q="${q}"><span>Position en direct<small role="status">${etatDirect(q)}</small></span><i class="int"></i></button>`;
const refaitAv = (x, q) => { const h = $(".ctete .qui .av", x.el); if (h && x.qui === q) h.outerHTML = av(q); const f = $(".fiche>:first-child", x.el); if (f) { f.outerHTML = directs.get(q) === 2 ? `<button data-a="cartedirect" aria-label="Voir ${NOMS[q]} sur la carte">${av(q)}</button>` : av(q); const l = $(".lignedirect", x.el); l.setAttribute("aria-checked", directs.has(q)); $("small", l).textContent = etatDirect(q); } };
Object.assign(ACT, {
  touchefiche(x, e) { if (e.target.closest(".av") && directs.get(x.qui) === 2) ACT.cartedirect(x); else x.lafiche(); },
  direct(x, b) {
  const q = b.dataset.q; if (directs.has(q)) directs.delete(q); else { directs.set(q, 1); setTimeout(() => { if (directs.get(q) === 1) { directs.set(q, 2); refaitAv(x, q); } }, 2600); }
  if (b.matches(".lignedirect")) refaitAv(x, q); else b.setAttribute("aria-checked", directs.has(q));
  },
  position(x) { x.feuille(`<div class="minicarte">${PLAN}${pointeur("moi")}</div>${gros("Envoyer ce lieu", "envoiepos")}`); },
  envoiepos(x) { x.ferme(); x.ajoute(`<div class="lieu"><button class="minicarte" data-a="ouvrecarte" aria-label="Ouvrir la carte">${PLAN}${pointeur("moi")}</button></div>`, "riche"); },
  ouvrecarte(x) { carte(x, pointeur("moi")); },
  cartedirect(x) { const q = x.qui; x.ferme(); carte(x, pointeur("moi", "vivant") + pointeur(q, "vivant autre"), `<p class="piedcarte verre"><span><b>${NOMS[q]}</b><br>à 650 m, 9 min à pied</span><button data-a="arrete">Arrêter</button></p>`); },
  arrete(x) { directs.delete(x.qui); ACT.fermevision ? ACT.fermevision(x) : $(".vision", x.el).remove(); refaitAv(x, x.qui); },
});
function carte(x, pins, pied = "") {
  vision(x, `<div class="gcarte"><div class="monde">${PLAN}${pins}</div></div>${pied}`);
  $(".vision", x.el).classList.add("sombre0"); const m = $(".monde", x.el); let X = 0, Y = 0;
  $(".gcarte", x.el).onpointerdown = (e) => { const g = (v) => { X = Math.max(-90, Math.min(90, X + v.movementX)); Y = Math.max(-140, Math.min(140, Y + v.movementY)); m.style.transform = `translate(${X}px,${Y}px)`; }, f = () => { removeEventListener("pointermove", g); removeEventListener("pointerup", f); }; e.preventDefault(); addEventListener("pointermove", g); addEventListener("pointerup", f); };
}
