// Deux côtés : une ligne sépare deux vérités du même moment. Défiler la fait passer d'une scène à l'autre ; on peut aussi la tirer.
{
const coulisse = Telephone($(".coulisse .tel")), { app, conv } = coulisse, scene = $(".scene"), zone = $(".trajet-l"), sections = $$(".scene>section"), N = sections.length;
const faces = sections.flatMap((s) => $$(".s-cote", s)), objet = (c, i) => $$(`[data-c=${c}] .objet`)[i];

// L'en-tête, dans la couleur de chaque face.
for (const f of faces) { const h = $("body>.s-haut").cloneNode(true); h.inert = true; h.setAttribute("aria-hidden", "true"); f.append(h); }

// Chaque écran est rendu par la vraie app, en coulisse, puis posé dans sa scène.
const H = { r: 3600 }, lac = vuePhoto(paysage), fil = () => jour("Aujourd'hui") + bulle(0, "Tu arrives vers quelle heure ce soir ?", "18:01", H) + bulle(1, "Vers 20 h, je prends le dessert", "18:02", H) + bulle(1, lac, "18:02", { c: "photo suite", l: "coeur", r: 3600 }) + bulle(0, "Parfait, merci !", "18:05", H) + bulle(0, "Le code de la porte : 4817", "18:06", H);
const pose = (c, i, dedans) => { const t = document.createElement("div"); t.className = "tel s-ecran"; t.inert = true; if (typeof dedans === "string") t.innerHTML = dedans; else { const a = dedans.cloneNode(true); t.append(a); } objet(c, i).replaceChildren(t); };
const ecran = (c, i, f) => { f(); pose(c, i, app.el); };
const fragment = (c, i, html) => { const d = document.createElement("div"); d.className = "app crec s-frag"; d.inert = true; d.dataset.ecran = "conversation"; d.innerHTML = `<div class="fondec"></div><div class="conv"><div class="fil">${html}</div></div>`; app.teinte(true, d, "conversation"); objet(c, i).classList.add("s-petit"); objet(c, i).replaceChildren(d); };
const identite = (n) => { idc = n; nomMoi = NOMS.moi = IDS[n].n; COMPTE.moi = IDS[n].p; };
const dessine = () => {
  app.teinte(true); videTout = false; identite(0);
  ecran("serveur", 0, () => conv("lina", fil)); pose("heure", 0, app.el); pose("serveur", 1, `<div class="serv-l">${blocs(7, 170)}</div>`);
  ecran("heure", 1, () => conv("lina", () => jour("Aujourd'hui"))); $(".etat span", objet("heure", 1)).textContent = "19:06";
  const photo = (marque) => bulle(0, lac + (marque ? MARQUE("18:22", "lina") : ""), "18:22", { c: "photo " + (marque ? "pris" : ""), r: 3600 }); fragment("photo", 0, photo(1)); fragment("photo", 1, photo(0));
  app.qui = "noe"; const q = (suite) => { const d = document.createElement("div"); d.innerHTML = maQuestion("Où s'est-on rencontrés ?", suite); return bulle(1, d.innerHTML, "18:43", { c: "prot", e: "recu" }); };
  fragment("protege", 0, q(`<p class="quest att">${ic("hourglass-medium")}En attente de sa réponse</p>`)); fragment("protege", 1, q(saReponse("Noé", "Au lac d'Annecy")));
  conv("lina", fil); ecran("jetable", 0, () => app.va("discussions")); ecran("jetable", 1, () => { identite(2); app.va("discussions"); }); identite(0);
  ecran("tout", 0, () => { app.va("compte"); ACT.toutsur(app); }); app.ferme();
  ecran("tout", 1, () => { videTout = true; app.va("discussions"); }); videTout = false; taille();
};
const taille = () => { const petit = innerWidth <= 900, h = innerHeight;
  for (const o of $$(".objet")) { const frag = o.classList.contains("s-petit"); o.style.setProperty("--ech", (frag ? petit ? Math.min(1.02, innerWidth / 360) : Math.min(1.75, innerWidth * .36 / 340) : petit ? Math.min(.92, innerWidth * .86 / 390) : Math.min(.96, (h - 48) / 844)).toFixed(4)); } };

// La phrase est vraiment chiffrée dans la page : une clé neuve à chaque frappe, jamais gardée.
const mot = $("#mot"), code = $(".cote-b code"); let essai = 0;
const chiffre = async () => { const n = ++essai, bloc = new Uint8Array(256); bloc.set(new TextEncoder().encode(mot.value).slice(0, 256)); const cle = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt"]), z = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: crypto.getRandomValues(new Uint8Array(12)) }, cle, bloc)); if (n === essai) code.textContent = Array.from(z.slice(0, 96), (x) => x.toString(16).padStart(2, "0")).join(""); };
if (crypto.subtle) { mot.oninput = chiffre; chiffre(); } else { mot.oninput = () => (code.textContent = hexa(96)); mot.oninput(); }

// Où est la ligne de chaque face, de 1 (à droite, rien ne se voit) à 0 (à gauche, tout est couvert), et son inclinaison.
const REPOS = [7, 0, -5, 0, 4, -8, 5, 0, 0], curseur = $("#ligne"), trait = $(".fil-l"), M = .16; let main = null, ici = -1, tire = false, prevu = 0, lu = -1, montre = calme ? 1 : 0;
const coupe = (f, x, angle) => {
  const W = scene.clientWidth, h = scene.clientHeight, e = Math.tan(angle * Math.PI / 180) * h / 2, c = entreDeux(-Math.abs(e) - 4, W + Math.abs(e) + 4, x);
  f.style.clipPath = x <= 0 ? "none" : `polygon(${(c + e).toFixed(1)}px 0,${W * 2}px 0,${W * 2}px ${h}px,${(c - e).toFixed(1)}px ${h}px)`; f.style.opacity = x >= 1 ? 0 : 1; return c;
};
const image = () => {
  prevu = 0; const total = zone.offsetHeight - innerHeight, brut = Math.min(N - .0001, borne(scrollY / total) * N), n = Math.floor(brut), q = brut - n;
  if (n !== ici) { ici = n; main = null; }
  // Entrée par la droite, repos au milieu, sortie par la gauche ; la scène suivante arrive juste derrière.
  const vient = n ? lisse(.02, M, q) : lisse(0, 1, montre), part = n === N - 1 ? lisse(.62, .98, q) : lisse(.76, .95, q), milieu = .5 - (innerWidth > 900 ? .02 : .006) * Math.sin(q * 9), petit = innerWidth <= 900, angle = (REPOS[n] * (1 - part) + (1 - vient) * 14) * (petit ? .28 : 1);
  if (part > 0) main = null; let x = entreDeux(entreDeux(1, main ?? milieu, calme ? 1 : vient), 0, calme ? (part > .5 ? 1 : 0) : part); let X = 0;
  faces.forEach((f, i) => {
    const s = Math.floor(i / 2), b = i % 2; f.classList.toggle("s-vive", Math.abs(s - n) < 2);
    if (s < n) { f.style.opacity = s === n - 1 && b ? 1 : 0; f.style.clipPath = "none"; }
    else if (s > n + 1 || (s === n + 1 && b)) f.style.opacity = 0;
    else if (s === n + 1) coupe(f, calme ? 1 : 1 - lisse(.84, 1, q), 12 * (1 - lisse(.84, 1, q)));
    else if (b) X = coupe(f, x, angle); else { f.style.clipPath = "none"; f.style.opacity = 1; }
  });
  trait.style.transform = `translateX(${X.toFixed(1)}px) rotate(${angle.toFixed(2)}deg)`; trait.style.opacity = x > .004 && x < .996 ? 1 : 0;
  const v = Math.round(X / scene.clientWidth * 100); if (v !== lu && document.activeElement !== curseur) curseur.value = lu = v;
  curseur.disabled = part > 0; $("body>.s-haut").classList.toggle("s-pose", scrollY > zone.offsetHeight - 70);
};
const demande = () => (prevu ||= requestAnimationFrame(image));

// Tirer la ligne : à la souris n'importe où sur la scène, au doigt par la poignée, au clavier par le curseur.
curseur.oninput = () => { main = curseur.value / 100; demande(); };
scene.addEventListener("pointerdown", (e) => { if (e.pointerType !== "mouse" || e.button || e.target.closest("a,textarea,button,input")) return; tire = true; scene.classList.add("s-tire"); e.preventDefault(); suit(e); });
const suit = (e) => { if (!tire) return; main = borne(e.clientX / innerWidth, .02, .98); demande(); };
addEventListener("pointermove", suit); for (const t of ["pointerup", "pointercancel"]) addEventListener(t, () => { tire = false; scene.classList.remove("s-tire"); });
// Au clavier, un lien dans une scène cachée y mène.
scene.addEventListener("focusin", (e) => { const s = e.target.closest("section"), i = sections.indexOf(s); if (i >= 0 && i !== ici) scrollTo(0, (i + .45) / N * (zone.offsetHeight - innerHeight)); scene.scrollLeft = scene.scrollTop = 0; });

addEventListener("scroll", demande, { passive: true }); addEventListener("resize", () => { taille(); demande(); });
jourNuit(() => { dessine(); demande(); for (const b of $$(".s-cote .s-jour")) b.innerHTML = $("body>.s-haut .s-jour").innerHTML; });
if (!calme) { const t0 = performance.now(), vas = (t) => { montre = borne((t - t0 - 250) / 1300); demande(); if (montre < 1) requestAnimationFrame(vas); }; requestAnimationFrame(vas); }
}
