// Position : une fois, ou en direct sur une carte. La carte vient de notre serveur (OpenStreetMap), jamais d'un tiers.
const rueH = ["M-20 96C90 70 180 118 420 84", "M-20 236C120 214 230 262 420 226", "M-20 372C90 356 260 398 420 360", "M-20 520C140 500 240 540 420 498", "M-20 668C120 640 280 690 420 650", "M-20 800C120 790 260 820 420 790"];
const rueV = ["M58-20C74 200 40 480 72 880", "M150-20C166 220 132 520 164 880", "M246-20C262 260 226 500 258 880", "M338-20C352 240 320 560 348 880"];
const NOMSRUES = [[rueH[3], "Rue des Tilleuls", "17%"], [rueH[1], "Quai du Port", "55%"], ["M-20 470C110 440 210 330 420 300", "Avenue de la Gare", "56%"], [rueH[4], "Rue du Lac", "50%"]];
const PLAN = `<svg class="plan" viewBox="0 0 390 844" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect class="sol" width="390" height="844"/><path class="eau" d="M-20 592C90 560 170 640 260 604S380 560 420 574V640C360 628 320 664 250 676S80 640-20 668Z"/><path class="vert" d="M166 244C200 240 226 250 250 246L238 372C214 378 190 368 158 372ZM-10 700H64V800H-10ZM352 96 420 88V216L346 226Z"/><g class="petite"><path d="M-20 160H420M-20 304H150M250 304H420M-20 446H420M-20 734H420M104-20V880M200-20V240M200 380V880M296-20V880"/></g><g class="rue">${[...rueH, ...rueV].map((d) => `<path d="${d}"/>`).join("")}</g><path class="grande" d="M-20 470C110 440 210 330 420 300"/>${NOMSRUES.map(([d, n, o], i) => `<path id="rue${i}" d="${d}" fill="none"/><text dy="4"><textPath href="#rue${i}" startOffset="${o}">${n}</textPath></text>`).join("")}</svg>`;
const ADR = { sarah: "14 rue des Tilleuls", lina: "3 quai du Port", papa: "27 avenue de la Gare" };
const pointeur = (k, c = "") => `<span class="pin ${c}" data-k="${k}">${av(k)}</span>`;
// En direct : chacun décide pour soi. Quand la personne partage la sienne, sa photo est cerclée et la carte est dans sa fiche.
const pins = (q) => pointeur(q, "vivant autre") + (directs.get(q) & 1 ? pointeur("moi", "vivant") : "");
// Où est chacun sur la carte dessinée, et quand sa position a été reçue.
const OU = { sarah: [28, 60, "à l'instant", "1,2 km"], lina: [62, 36, "il y a 1 min", "650 m"], papa: [63, 30, "il y a 2 min", "2,4 km"] }, ou = (q) => OU[q] || [44, 52, "il y a 3 min", "2 km"], deMoi = (q) => `${ou(q)[3]} de toi`;
const quiPartage = () => [...directs].filter(([, d]) => d & 2).map(([k]) => k);
// Dans l'en-tête de la conversation : le repère et ses ondes, tant que la personne partage sa position. Il ouvre la carte.
const boutonDirect = (q) => (directs.get(q) & 2 && !maille && !horsLigne ? `<button class="posdir" data-a="cartedirect" aria-label="${NOMS[q]} partage sa position, à ${deMoi(q)} : voir la carte">${ic("map-pin")}</button>` : "");
const carteFiche = (q) => (directs.get(q) & 2 ? `<button class="minicarte" data-a="cartedirect" aria-label="Agrandir la carte">${PLAN}${pins(q)}<span class="ou">À ${deMoi(q)}<i>${ou(q)[2]}</i></span></button>` : "");
const ligneDirect = (q) => `<button class="ligne lignedirect" role="switch" aria-checked="${!!(directs.get(q) & 1)}" data-a="direct" data-q="${q}"><span>Partager ma position</span><i class="int"></i></button>`;
const montreDirect = (x, q) => { const h = $(".ctete .qui .av", x.el); if (h && x.qui === q) { h.outerHTML = av(q); $(".posdir", x.el)?.remove(); $(".ctete .qui", x.el).insertAdjacentHTML("afterend", boutonDirect(q)); } const l = $(".lignedirect", x.el); if (l?.dataset.q !== q) return; l.setAttribute("aria-checked", !!(directs.get(q) & 1)); $(".fiche .av", x.el).outerHTML = av(q); $(".zcarte", x.el).innerHTML = carteFiche(q); };
const partage = (x, q, d) => { d ? directs.set(q, d) : directs.delete(q); montreDirect(x, q); };
Object.assign(ACT, {
  direct(x, b) {
    const q = b.dataset.q; partage(x, q, (directs.get(q) || 0) ^ 1); b.setAttribute("aria-checked", !!(directs.get(q) & 1));
    if (q === "lina" && directs.get(q) === 1) setTimeout(() => { if (directs.get(q) === 1) partage(x, q, 3); }, 2600);
  },
  position(x) { x.feuille(`<div class="minicarte">${PLAN}${pointeur("moi")}</div>${gros("Envoyer ce lieu", "envoiepos")}`); },
  envoiepos(x) { x.ferme(); x.ajoute(`<div class="lieu"><button class="minicarte" data-a="ouvrecarte" aria-label="Ouvrir la carte">${PLAN}${pointeur("moi")}</button></div>`, "riche"); },
  ouvrecarte(x) { carte(x, pointeur("moi")); },
  // Où elle est par rapport à moi : les deux points sur la carte, sa rue, et la distance. Mon point reste sur mon téléphone.
  cartedirect(x) { const q = x.qui, part = directs.get(q) & 1; carte(x, `<span class="pin vivant" data-k="${q}" style="left:${ou(q)[0]}%;top:${ou(q)[1]}%">${av(q)}</span>${part ? pointeur("moi", "vivant") : `<span class="pin ici" data-k="moi"><i></i><b>Toi</b></span>`}`, panneau(q, "fixe") + (part ? `<button class="finp verre" data-a="arrete">Ne plus partager ma position</button>` : "")); x.centre(ou(q)[0] / 2 + 25, ou(q)[1] / 2 + 27); },
  // Une seule carte pour tous ceux qui partagent leur position avec moi (ouverte depuis Contacts).
  cartetous(x) { const l = quiPartage(); carte(x, l.map((k) => `<span class="pin vivant" data-k="${k}" style="left:${ou(k)[0]}%;top:${ou(k)[1]}%">${av(k)}</span>`).join("") + ([...directs.values()].some((d) => d & 1) ? pointeur("moi", "vivant") : ""), `<div class="piedcercle verre">${l.length ? l.map((k) => `<button data-a="centre" data-l="${ou(k)[0]}" data-t="${ou(k)[1]}">${av(k)}<b>${NOMS[k]}</b><span class="etatp">à ${deMoi(k)}<i>${ou(k)[2]}</i></span></button>`).join("") : `<p>Personne ne partage sa position avec toi</p>`}</div>`); },
  centre(x, b) { x.centre(+b.dataset.l, +b.dataset.t); },
  // Guidage dans l'app, sans serveur : une flèche et la distance vers la personne, qui continue de bouger sur la carte.
  yaller(x, b) {
    const k = b.dataset.k, m = $(".monde", x.el), c = $(".adresse", x.el), p = $(`.pin[data-k="${k}"]`, m);
    if (!$('.pin[data-k="moi"]', m)) m.insertAdjacentHTML("beforeend", pointeur("moi", "vivant"));
    const moi = $('.pin[data-k="moi"]', m), pos = (e) => [e.offsetLeft, e.offsetTop];
    $(".plan", m).insertAdjacentHTML("afterend", `<svg class="trait" width="100%" height="100%"><line/></svg>`); const l = $(".trait line", m);
    c.classList.add("guide"); c.innerHTML = `<span class="fleche"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2 20 21 12 17 4 21Z"/></svg></span><span><b></b><small>${NOMS[k]}, ${ou(k)[2]}</small></span><button class="sec" data-a="plans" data-k="${k}">Plans</button><button class="sec" data-a="finguide" aria-label="Arrêter le guidage">${ic("x")}</button>`;
    let d = parseFloat(ou(k)[3].replace(",", ".")) * (ou(k)[3].includes("km") ? 1000 : 1);
    const tic = () => {
      if (!c.isConnected) return; const [ax, ay] = pos(moi), [bx, by] = pos(p);
      l.setAttribute("x1", ax); l.setAttribute("y1", ay); l.setAttribute("x2", bx); l.setAttribute("y2", by);
      $(".fleche .ic", c).style.rotate = Math.atan2(bx - ax, ay - by) * 180 / Math.PI + "deg";
      $("b", c).textContent = d >= 1000 ? (d / 1000).toFixed(1).replace(".", ",") + " km" : Math.round(d / 10) * 10 + " m";
      if (d > 80) { d *= .94; p.style.left = p.offsetLeft + (ax - bx) * .06 + "px"; p.style.top = p.offsetTop + (ay - by) * .06 + "px"; }
      setTimeout(tic, 1000);
    }; tic();
  },
  plans(x, b) { x.dit(`Itinéraire vers ${NOMS[b.dataset.k]} ouvert dans Plans`); },
  finguide(x) { $(".adresse", x.el)?.remove(); $(".trait", x.el)?.remove(); },
  arrete(x) { const q = x.qui; ACT.fermevision(x); partage(x, q, directs.get(q) & 2); },
});
const panneau = (k, c = "") => `<div class="adresse verre ${c}">${av(k)}<span><b>${NOMS[k]}<em>${ou(k)[2]}</em></b><small>${ADR[k] || "Adresse introuvable"}</small><i>à ${deMoi(k)}</i></span>${aTrajet(k) ? `<button class="sec" data-a="trajet" data-k="${k}" aria-label="Trajet des 72 dernières heures">${ic("path")}</button>` : ""}<button data-a="yaller" data-k="${k}">${ic("navigation-arrow")}Y aller</button></div>`;
function carte(x, reperes, pied = "") {
  vision(x, `<div class="gcarte"><div class="monde">${PLAN}${reperes}</div></div>${pied}`);
  $(".vision", x.el).classList.add("sombre0"); const m = $(".monde", x.el); let X = 0, Y = 0, bouge = 0;
  // Toucher le rond d'une personne : son adresse, et l'itinéraire dans l'app de cartes du téléphone.
  $(".gcarte", x.el).onclick = (e) => { const k = e.target.closest(".pin")?.dataset.k; if ($(".adresse:is(.guide,.fixe)", x.el)) return; $(".adresse", x.el)?.remove(); if (!k || k === "moi" || bouge > 6) return; $(".gcarte", x.el).insertAdjacentHTML("afterend", panneau(k)); }; const borne = () => { X = Math.max(-90, Math.min(90, X)); Y = Math.max(-140, Math.min(140, Y)); m.style.transform = `translate(${X}px,${Y}px)`; };
  // Toucher un proche dans la liste amène son repère au milieu de l'écran.
  x.centre = (l, t) => { X = 195 - (l * m.offsetWidth / 100 - 100); Y = 330 - (t * m.offsetHeight / 100 - 150); m.style.transition = `transform ${T3}ms ${VITE}`; borne(); };
  $(".gcarte", x.el).onpointerdown = (e) => { const g = (v) => { bouge += Math.abs(v.movementX) + Math.abs(v.movementY); m.style.transition = "none"; X += v.movementX; Y += v.movementY; borne(); }, f = () => { removeEventListener("pointermove", g); removeEventListener("pointerup", f); }; e.preventDefault(); bouge = 0; addEventListener("pointermove", g); addEventListener("pointerup", f); };
}
