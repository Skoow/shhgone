// Les couleurs d'un thème créé : bulles envoyées, bulles reçues, boutons, coches. Prêtes ou libres.
// Le texte passe tout seul en clair ou en foncé : aucun choix ne rend un message illisible.
let mesCouleurs = {};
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
const melange = (a, b, k) => { const m = canaux(a), n = canaux(b); return "#" + m.map((v, i) => Math.round(255 * (v + (n[i] - v) * k)).toString(16).padStart(2, "0")).join(""); };
// Un choix : c, la couleur ; d, la fin du dégradé (rien : unie) ; i, l'intensité. Pâle, la couleur se fond dans la page. Le texte est
// celui, clair ou foncé, qui se lit le mieux d'un bout à l'autre ; s'il manque un peu de contraste, la couleur bouge juste assez.
const rendu = ({ c, d, i = 100 }, page) => { let l = [c, d || c].map((x) => melange(page, x, i / 100)); const note = (t) => Math.min(...[0, .25, .5, .75, 1].map((k) => contraste(melange(...l, k), t))), t = note("#ffffff") >= 4.5 || note("#ffffff") > note("#14162a") ? "#ffffff" : "#14162a";
  for (let n = 0; n < 40 && note(t) < 4.5; n++) l = l.map((x) => eclaire(x, t === "#ffffff" ? -.02 : .02)); return [...l, t]; };

// Coches « Vu » : vertes ; jaunes quand la bulle est déjà verte. Toujours lisibles sur leur fond.
const cocheAuto = (bulle) => { const [, C, h] = versOkl(bulle); return C > .04 && Math.abs((h + 360) % 360 - 155) < 35 ? "#ffd66b" : "#74f0a0"; };
const peinsCouleurs = (el, t) => {
  habits(t).forEach(([k, v]) => (v ? el.style.setProperty(k, v) : el.style.removeProperty(k))); el.classList.toggle("fimage", THEMES[t].fd === "image");
  const { moi, recu, bt, lu } = THEMES[t].mes || {}, page = nuitOn() ? "#08090c" : "#eceef3", s = (k, v) => (v ? el.style.setProperty(k, v) : el.style.removeProperty(k));
  const [m1, m2, mt] = moi ? rendu(moi, page) : [], [r1, r2, rt] = recu ? rendu(recu, page) : [], [b1, b2, b3] = bt ? rendu(bt, page) : [], a = bt && lisible(b1, page, 4.5), sousLu = m1 || okl(.5, THEMES[t].c, THEMES[t].h);
  s("--bu1", m1); s("--bu2", m2); s("--smoi", mt); s("--rec", r1); s("--rec2", r2); s("--rect", rt);
  s("--bt1", b1); s("--bt2", b2); s("--sbt", b3); s("--bta", a); s("--btsur", a && surCouleur(a)); s("--plein", bt && `linear-gradient(155deg,${b1},${b2})`); s("--surp", b3);
  const fondCo = melange(sousLu, "#000000", .25), premiere = lu ? lu.c : cocheAuto(sousLu), deux = lisible(premiere, fondCo, lu ? 3 : 4.5);
  s("--lub", deux); s("--lub3", lu ? eclaire(deux, .13) : "#8cff66"); s("--lu", lu && lisible(lu.c, page, 3));
  el.classList.toggle("mesbt", !!bt);
};

const hsv = (h, s, v) => "#" + [5, 3, 1].map((n) => { const k = (n + h / 60) % 6; return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))).toString(16).padStart(2, "0"); }).join("");
let cible = "moi", bout = "c", libre3 = [265, .7, .85];
const nuancesDe = () => { const v = mesCouleurs[cible]?.[bout], prete = Object.values(PRETES).includes(v);
  return `<button role="radio" aria-checked="${!v}" data-a="teinteoui" data-c="" aria-label="${cible === "lu" ? "Automatique" : "Celle du thème"}"><i class="duth"></i></button>${Object.entries(PRETES).map(([n, c]) => `<button role="radio" aria-checked="${v === c}" data-a="teinteoui" data-c="${c}" aria-label="${n}"><i style="background:${c}"></i></button>`).join("")}<button role="radio" aria-checked="${!!v && !prete}" data-a="teintelibre" aria-label="Choisir une autre couleur"><i class="arc"></i></button>`; };
const palette = () => `<div class="libre"><div class="carrec" style="--t:${libre3[0]};--x:${libre3[1]};--y:${1 - libre3[2]}"><i></i></div><input type="range" class="arcl" min="0" max="359" value="${libre3[0]}" aria-label="Teinte"></div>`;
// Unie ou dégradé, puis l'intensité. Le dégradé a deux bouts : la palette règle celui qu'on a touché.
const piste = ({ c, d }) => `linear-gradient(90deg,#0000,${d ? melange(c, d, .5) : c})`;
const finesse = () => { const v = mesCouleurs[cible]; if (!v || cible === "lu") return "";
  return `<div class="finesse">${seg(["Unie", "Dégradé"], v.d ? 1 : 0, "genre")}${v.d ? `<div class="bouts" role="radiogroup" aria-label="Bout du dégradé" style="background:linear-gradient(90deg,${v.c},${v.d})">${[["c", "Début"], ["d", "Fin"]].map(([k, n]) => `<button role="radio" aria-checked="${bout === k}" data-a="bout" data-k="${k}"><i style="background:${v[k]}"></i>${n}</button>`).join("")}</div>` : ""}
  <label class="inten"><span>Pâle</span><input type="range" class="arcl" data-s="inten" min="8" max="100" value="${v.i ?? 100}" style="--piste:${piste(v)}" aria-label="Intensité"><span>Forte</span></label></div>`; };

const repeins = (x, tout = true) => { apps.forEach((a) => a.teinte(true)); $(".nuances", x.el).innerHTML = nuancesDe(); if (tout) $(".zfin", x.el).innerHTML = finesse(); };
const choisit = (c) => { const v = mesCouleurs[cible]; if (v) v[bout] = c; else mesCouleurs[cible] = { c, i: 100 }; };
SAISIE.inten = (x, i) => { mesCouleurs[cible].i = +i.value; repeins(x, false); };
Object.assign(ACT, {
  cible(x, b) { ACT.segm(x, b); cible = CIBLES[b.dataset.i][0]; bout = "c"; $(".zlibre", x.el).innerHTML = ""; repeins(x); },
  genre(x, b) { ACT.segm(x, b); const v = mesCouleurs[cible], [L, C, h] = versOkl(v.c); bout = "c"; if (+b.dataset.i) v.d ||= okl(Math.min(.8, L + .08), Math.max(C, .06), h + 45); else delete v.d; $(".zlibre", x.el).innerHTML = ""; repeins(x); },
  bout(x, b) { bout = b.dataset.k; $(".zlibre", x.el).innerHTML = ""; repeins(x); },
  teinteoui(x, b) { if (b.dataset.c) choisit(b.dataset.c); else { delete mesCouleurs[cible]; bout = "c"; } $(".zlibre", x.el).innerHTML = ""; repeins(x); },
  teintelibre(x) { const z = $(".zlibre", x.el); choisit(hsv(...libre3)); repeins(x); z.innerHTML = palette(); const c = $(".carrec", z), r = $(".arcl", z);
    const pose3 = () => { c.style.setProperty("--t", libre3[0]); c.style.setProperty("--x", libre3[1]); c.style.setProperty("--y", 1 - libre3[2]); choisit(hsv(...libre3)); repeins(x); };
    const vise = (e) => { const q = c.getBoundingClientRect(), k = (v) => Math.max(0, Math.min(1, v)); libre3[1] = k((e.clientX - q.left) / q.width); libre3[2] = 1 - k((e.clientY - q.top) / q.height); pose3(); };
    c.onpointerdown = (e) => { c.setPointerCapture(e.pointerId); vise(e); c.onpointermove = vise; }; c.onpointerup = c.onpointercancel = () => (c.onpointermove = null); r.oninput = () => { libre3[0] = +r.value; pose3(); }; z.scrollIntoView({ block: "end", behavior: "smooth" }); },
});

// Le vrai rendu d'une discussion, en petit : tout réglage d'apparence s'y voit tout de suite.
const apercu = () => `<div class="apercu" inert>${bulle(0, "On se voit quand ?", "18:01")}${bulle(1, "Dans dix minutes", "18:02")}<div class="saisie"><span class="champ">Message</span><button class="rond fort">${ic("microphone!")}</button></div></div>`;
// Les polices sont dans l'app : aucune n'est téléchargée, et iPhone et Android affichent exactement les mêmes.
const POLICES = [["Shhgone", "Texte"], ["Nette", "Nette"], ["Moderne", "Moderne"], ["Ronde", "Ronde"], ["Très lisible", "Lisible"]];

// Un thème créé : fd, le fond (uni, degrade, dessins, image) ; h et c, la teinte et sa force ; mes, les couleurs des bulles ; police ; n, le nom.
const mien = (k) => k.startsWith("m_"), FEUILLEP = document.head.appendChild(document.createElement("style"));
const inscrit = () => { FEUILLEP.textContent = Object.entries(THEMES).filter(([k]) => mien(k) || k === "essai").map(([k, t]) => { t.v = (t.h + 340) % 360; for (const n of [true, false]) delete reserve[`f${k}${n}`]; return `[data-teint=${k}]{--h:${t.h};--c:${t.c}}`; }).join(""); };
const FONDS = [["uni", "Uni"], ["degrade", "Dégradé"], ["dessins", "Dessins"], ["image", "Photo"]], SOIES = [["mur1", 250], ["mur2", 20], ["mur3", 165], ["mur4", 320], ["mur5", 75]];
const soieMur = (i) => soieDe(...SOIES[i], 800);
const degradeFond = (i, { h, c }) => { const k = (d, l) => nuitOn() ? `oklch(${l ? 25 : 13}% ${(c * .5).toFixed(3)} ${h + d})` : `oklch(${l ? 95 : 85}% ${(c * .6).toFixed(3)} ${h + d})`;
  return [`linear-gradient(${k(0, 1)},${k(0)})`, `linear-gradient(155deg,${k(-25, 1)},${k(50)})`, `radial-gradient(120% 70% at 0 0,${k(60)},#0000),radial-gradient(120% 70% at 100% 100%,${k(-60)},#0000),${k(0, 1)}`, `linear-gradient(${k(0)},${k(-70, 1)} 55%,${k(-110)})`][i]; };
// Le fond et la police d'un thème, pour l'app comme pour sa vignette. Une image reçoit toujours un voile : le texte s'y lit partout.
const habits = (t) => { const T = THEMES[t], f = T.fd || (dessins ? "dessins" : "uni"), voile = nuitOn() ? `rgb(8 9 12/${20 + T.voile * .75}%)` : `rgb(242 243 248/${T.voile}%)`, p = T.police && POLICES[T.police][1];
  return [["--motif", f === "dessins" ? motifDe(t) : "linear-gradient(#0000,#0000)"], ["--fondp", f === "degrade" ? degradeFond(T.g, T) : f === "image" ? `linear-gradient(${voile},${voile}),url(${T.photo || soieMur(T.soie)}) center/cover` : null], ["--pt", p], ["--px", p]]; };
// La couleur dominante d'une image donne la teinte du thème : tout s'accorde sans rien régler.
const teinteImage = (src) => new Promise((ok) => { const i = new Image(); i.onload = () => { const z = toileNeuve(16, 16), c = z.getContext("2d"); c.drawImage(i, 0, 0, 16, 16); const d = c.getImageData(0, 0, 16, 16).data; let a = 0, b = 0, s = 0;
  for (let n = 0; n < d.length; n += 4) { const [, C, h] = versOkl("#" + [0, 1, 2].map((k) => d[n + k].toString(16).padStart(2, "0")).join("")), r = h * Math.PI / 180; a += C * C * Math.cos(r); b += C * C * Math.sin(r); s += C; }
  ok({ h: Math.round(Math.atan2(b, a) * 180 / Math.PI + 360) % 360, c: Math.max(.02, Math.min(.17, s / 256 * 1.2)) }); }; i.src = src; });

ECRANS.apparence = () => page("Thème", `${apercu()}<div class="vignettes rang" role="radiogroup" aria-label="Thème de l'app">${vignettes(themeApp, "theme")}</div>
  ${gr(rg("plus", "Créer un thème", "", premium() ? "nouveautheme" : "@confort"), ...(mien(themeApp) ? [rg("pencil-simple", `Modifier « ${esc(THEMES[themeApp].n)} »`, "", "modiftheme"), `<button class="d" data-a="oteletheme">${ic("trash")}<span>Supprimer « ${esc(THEMES[themeApp].n)} »</span></button>`] : [`<button role="switch" aria-checked="${dessins}" data-a="dessins">${ic("image")}<span>Dessins en fond<small>${dessins ? "Derrière les messages" : "Fond uni"}</small></span><i class="int"></i></button>`]))}`);

// Créer un thème, une étape à la fois : le fond donne l'ambiance, la couleur s'y accorde, les bulles s'affinent, puis la police et le nom.
// L'aperçu et le bouton ne bougent pas ; le nom d'une étape n'apparaît qu'une fois atteinte, et la toucher y ramène.
const ETAPES = ["Fond", "Couleur", "Bulles", "Police", "Nom"]; let etape = 0, atteinte = 0, modele = null, pourQui = null;
const pisteF = () => `linear-gradient(90deg,oklch(62% .01 ${THEMES.essai.h}),oklch(62% .19 ${THEMES.essai.h}))`;
const choix = (a, l, i, n) => `<div class="motifs" role="radiogroup" aria-label="${n}">${l.map(([v, nom, style, dans = ""], k) => `<button role="radio" aria-checked="${v === i}" data-a="${a}" data-v="${v}" aria-label="${nom}" style="${style}">${dans}</button>`).join("")}</div>`;
const suiteFond = () => { const t = THEMES.essai;
  return { uni: () => "", degrade: () => choix("pg", ["Doux", "Diagonale", "Aurore", "Soir"].map((n, i) => [i, n, `background:${degradeFond(i, t)}`]), t.g, "Dégradé"), dessins: () => `<div class="passions" role="radiogroup" aria-label="Dessins">${Object.entries(AU_CHOIX).map(([k, n]) => `<button role="radio" aria-checked="${k === t.d}" data-a="pd" data-v="${k}"><i style="--motif:${memo(`e${k}`, () => embleme(k))}"></i>${n}</button>`).join("")}</div>`,
    image: () => `<div class="motifs"><label class="maphoto" style="${t.photo ? `background:url(${t.photo}) center/cover` : ""}"${t.photo ? " data-oui" : ""}><input type="file" accept="image/*" data-s="pphoto" aria-label="Choisir ma photo">${t.photo ? "" : ic("image")}</label>${SOIES.map((_, i) => `<button role="radio" aria-checked="${!t.photo && t.soie === i}" data-a="psoie" data-v="${i}" aria-label="Soie ${i + 1}" style="background:url(${soieMur(i)}) center/cover"></button>`).join("")}</div>
      <label class="inten"><span>Nette</span><input type="range" class="arcl" data-s="pvoile" min="0" max="80" value="${t.voile}" style="--piste:linear-gradient(90deg,#0000,var(--gris))" aria-label="Voile sur la photo"><span>Voilée</span></label>` }[t.fd](); };
const PANNEAUX = [
  () => `${seg(FONDS.map((f) => f[1]), FONDS.findIndex((f) => f[0] === THEMES.essai.fd), "pfond")}<div class="zfond">${suiteFond()}</div>`,
  () => `<label class="reglet"><span>Couleur</span><input type="range" class="arcl teintes360" data-s="pteinte" min="0" max="359" value="${THEMES.essai.h}"></label><label class="reglet"><span>Force</span><input type="range" class="arcl" data-s="pforce" min="1" max="19" value="${THEMES.essai.c * 100}" style="background:${pisteF()}"></label>`,
  () => `${seg(CIBLES.map((c) => c[1]), CIBLES.findIndex((c) => c[0] === cible), "cible")}<div class="nuances" role="radiogroup" aria-label="Couleur">${nuancesDe()}</div><div class="zlibre"></div><div class="zfin">${finesse()}</div>`,
  () => `<div class="polices" role="radiogroup" aria-label="Police">${POLICES.map(([n, f], i) => `<button role="radio" aria-checked="${i === THEMES.essai.police}" data-a="police" data-i="${i}" style="font-family:${f}"><span>Aa</span>${n}</button>`).join("")}</div>`,
  () => `<div class="champl"><input data-s="pnom" value="${esc(THEMES.essai.n)}" maxlength="24" placeholder="Nom du thème" aria-label="Nom du thème" autocomplete="off"></div>`,
];
const etapes = () => ETAPES.map((n, i) => `<button data-a="etape" data-i="${i}" ${i > atteinte ? `disabled aria-label="${n}"` : ""} ${i === etape ? 'aria-current="step"' : ""}>${i > atteinte ? "" : n}</button>`).join("");
const suiteB = () => (etape === ETAPES.length - 1 ? "Enregistrer" : "Continuer");
ECRANS.montheme = () => `<div class="ecran"><div class="tete"><button class="rond" data-a="etapeavant" aria-label="Retour">${ic("caret-left")}</button><h1>${modele ? "Modifier" : "Nouveau thème"}</h1><button class="rond hasard" data-a="hasard" aria-label="Au hasard">${ic("dice-five")}</button></div><div class="nappe">
  <div class="fixe">${apercu()}<div class="etapes">${etapes()}</div></div><div class="defile bas"><div class="panneau">${PANNEAUX[etape]()}</div></div><button class="continuer" data-a="suite">${suiteB()}</button></div></div>`;
const versEtape = (x, i) => { const sens = Math.sign(i - etape); etape = i; atteinte = Math.max(atteinte, i); cible = "moi"; bout = "c"; $(".etapes", x.el).innerHTML = etapes(); $(".continuer", x.el).textContent = suiteB(); $(".continuer", x.el).disabled = i === ETAPES.length - 1 && !THEMES.essai.n.trim(); const p = $(".panneau", x.el); p.innerHTML = PANNEAUX[i](); p.parentNode.scrollTop = 0; if (!fige()) p.animate([{ opacity: 0, transform: `translateX(${sens * 24}px)` }, {}], { duration: T3, easing: VITE }); };
const essaie = (x, p) => { Object.assign(THEMES.essai, p); inscrit(); x.teinte(true); };
const commence = (x, t, id, conv) => { modele = id; pourQui = conv ? x.qui : null; etape = 0; atteinte = id ? ETAPES.length - 1 : 0; THEMES.essai = structuredClone(t); mesCouleurs = THEMES.essai.mes; inscrit(); x.va("montheme"); };
const quitteEssai = (x) => { x.va(pourQui ? "conversation" : "apparence", { retour: 1 }); };
Object.assign(SAISIE, {
  pteinte(x, i) { essaie(x, { h: +i.value }); $("[data-s=pforce]", x.el).style.background = pisteF(); },
  pforce(x, i) { essaie(x, { c: i.value / 100 }); },
  pvoile(x, i) { essaie(x, { voile: +i.value }); },
  pnom(x, i) { THEMES.essai.n = i.value; $(".continuer", x.el).disabled = !i.value.trim(); },
  async pphoto(x, i) { if (!i.files[0]) return; const photo = URL.createObjectURL(i.files[0]); essaie(x, { photo, ...await teinteImage(photo) }); $(".zfond", x.el).innerHTML = suiteFond(); },
});
Object.assign(ACT, {
  theme(x, b) { themeApp = b.dataset.t; fondu(() => { apps.forEach((a) => a.teinte()); const l = b.parentNode, d = l.scrollLeft; x.net = true; relit(x); x.net = false; $(".vignettes", x.el).scrollLeft = d; }); },
  dessins(x, b) { dessins = !dessins; b.setAttribute("aria-checked", dessins); ligneSw(b, "Derrière les messages", "Fond uni", dessins); fondu(() => apps.forEach((a) => a.teinte(true))); },
  nouveautheme(x, b) { const de = THEMES[(b.dataset.conv && x.themes[x.qui]) || themeApp]; x.duoNeuf = !!b.dataset.duo; commence(x, { n: "", h: de.h, c: de.c, fd: "uni", d: "plage", g: 0, soie: 0, voile: 25, police: 0, mes: {} }, null, b.dataset.conv); },
  modiftheme(x) { commence(x, THEMES[themeApp], themeApp); },
  oteletheme(x) { const k = themeApp, t = THEMES[k], th = { ...x.themes }; delete THEMES[k]; themeApp = "minuit"; for (const q in x.themes) if (x.themes[q] === k) delete x.themes[q]; relit(x); x.defais = () => { THEMES[k] = t; themeApp = k; x.themes = th; }; x.dit(`« ${esc(t.n)} » supprimé`, true, 0, "trash"); },
  etape(x, b) { versEtape(x, +b.dataset.i); },
  etapeavant(x) { etape ? versEtape(x, etape - 1) : quitteEssai(x); },
  suite(x) { if (etape < ETAPES.length - 1) return versEtape(x, etape + 1); const k = modele || `m_${Date.now()}`; THEMES[k] = { ...THEMES.essai, n: THEMES.essai.n.trim() }; delete THEMES.essai; inscrit(); if (x.duoNeuf) { x.duoNeuf = false; quitteEssai(x); return ACT.memetheme(x, 0, k); } if (pourQui) { delete duos[pourQui]; x.themes[pourQui] = k; } else themeApp = k; quitteEssai(x); },
  async pfond(x, b) { ACT.segm(x, b); const fd = FONDS[b.dataset.i][0], t = THEMES.essai; essaie(x, { fd, ...(fd === "image" ? await teinteImage(t.photo || soieMur(t.soie)) : {}) }); $(".zfond", x.el).innerHTML = suiteFond(); },
  pg(x, b) { x.coche(b); essaie(x, { g: +b.dataset.v }); },
  pd(x, b) { x.coche(b); essaie(x, { d: b.dataset.v }); },
  async psoie(x, b) { x.coche(b); const soie = +b.dataset.v; essaie(x, { soie, photo: null, ...await teinteImage(soieMur(soie)) }); $(".zfond", x.el).innerHTML = suiteFond(); },
  police(x, b) { x.coche(b); essaie(x, { police: +b.dataset.i }); },
  hasard(x) { const k = Object.keys(AU_CHOIX), de = (n) => Math.floor(Math.random() * n); essaie(x, { fd: ["degrade", "dessins"][de(2)], h: de(360), c: (4 + de(15)) / 100, d: k[de(k.length)], g: de(4) }); versEtape(x, etape); },
  // Les épingles rangées restent ici jusqu'à la fin de leur temps ; en toucher une y ramène et la remet en haut.
  remetpin(x, b) { const q = x.qui, m = x.epinglees(q)[b.dataset.i]; x.ferme(); if (x.nom !== "conversation") x.va("conversation", { qui: q }); setTimeout(() => x.montre(m), 60); },
});

// Thème à deux : chacun propose, l'autre essaie en aperçu puis accepte ou refuse. Synchronisé, la fiche le dit ; désynchroniser rend à chacun le sien.
// PARTAGES : les thèmes déjà eus avec une personne, à reproposer. MONTHEME : mon thème d'avant, rendu à la fin.
const duos = {}, MONTHEME = {}, PARTAGES = { lina: ["petale", "ocean"] }, THEMEDE = { lina: "petale", sarah: "foret" }, sonTheme = (k) => THEMEDE[k] || "foret", nomT = (t) => `« ${esc(THEMES[t].n)} »`;
const ligneDuo = (x) => { const e = duos[x.qui]; return `<button class="ligne" data-a="memetheme" ${e === "att" ? "disabled" : ""}>${ic("users")}<span>Thème à deux</span>${e ? `<small class="etduo">${e === "ok" ? ic("check") + "Synchronisé" : "Proposé"}</small>` : ""}${ic("caret-right")}</button>`; };
const ligneSync = (x) => { const q = x.qui, e = duos[q]; return e || PARTAGES[q] ? `<button role="switch" class="deuxl syncl" aria-checked="${e === "ok"}" data-a="duosync">${ic("users")}<span>Thème synchronisé<small>${e === "ok" ? nomT(x.themes[q]) : e ? `En attente de ${NOMS[q]}` : "Chacun le sien"}</small></span><i class="int"></i></button>` : ""; };
const pose2 = (x, q, t) => { if (duos[q] !== "ok") MONTHEME[q] = x.essaiT?.q === q ? x.essaiT.avant : x.themes[q]; x.essaiT = null; duos[q] = "ok"; x.themes[q] = t; PARTAGES[q] = [t, ...(PARTAGES[q] || []).filter((k) => k !== t)]; const e = evt("palette", "Thème synchronisé", nomT(t)); if (x.qui !== q || x.nom !== "conversation") return x.filDe(q).insertAdjacentHTML("beforeend", e); fondu(() => x.teinte()); poseSys(x, e); };
// L'aperçu s'arrête si l'on quitte la discussion sans choisir : la carte redevient une proposition.
const finApercu = (x) => { const a = x.essaiT; if (!a) return; x.essaiT = null; x.themes[a.q] = a.avant; if (a.m.isConnected || x.fils[a.q]?.contains(a.m)) a.m.outerHTML = proposeTheme(a.q); };
Object.assign(ACT, {
  memetheme(x, b, neuf) { const q = x.qui, moi = neuf || (duos[q] === "ok" ? MONTHEME[q] : x.themes[q]) || themeApp, lui = sonTheme(q), l = (PARTAGES[q] || []).filter((t) => t !== moi && t !== lui && THEMES[t]), rd = (t, on, h) => `<button role="radio" aria-checked="${on}" data-a="duochoix" data-t="${t}" ${THEMES[t].photo ? "disabled" : ""}>${h}</button>`, photo = THEMES[moi].photo;
    x.feuille(`<h2>Thème à deux</h2><div class="duog" role="radiogroup" aria-label="Thème à proposer"><div class="duoth">${[[moi, neuf ? "Le nouveau" : "Le vôtre", "moi"], [lui, `Celui de ${NOMS[q]}`, q]].map(([t, n, k], i) => rd(t, photo ? i === 1 : !i, `<span class="duov">${vignette(t)}${av(k)}</span><span><b>${esc(THEMES[t].n)}</b><small>${n}</small></span>`)).join("")}</div>${l.length ? `<p class="etiq">Déjà partagés</p><div class="duol">${l.map((t) => rd(t, false, `${vignette(t)}<b>${esc(THEMES[t].n)}</b><i class="rad">${ic("check")}</i>`)).join("")}</div>` : ""}</div><button class="ligne" data-a="nouveautheme" data-conv="1" data-duo="1">${ic("palette")}<span>Créer un thème</span>${ic("caret-right")}</button>${gros(`Proposer à ${NOMS[q]}`, "proposetheme")}`); },
  duochoix(x, b) { $$(".duog [role=radio]", x.el).forEach((z) => z.setAttribute("aria-checked", z === b)); },
  proposetheme(x) { const q = x.qui, t = $(".duog [aria-checked=true]", x.el).dataset.t; if (duos[q] === "ok") ACT.desync(x, q); duos[q] = "att"; x.ferme(); x.dit(`${nomT(t)} proposé à ${NOMS[q]}`, 0, 0, "palette"); setTimeout(() => duos[q] === "att" && pose2(x, q, t), 3000); },
  desync(x, q) { delete duos[q]; x.themes[q] = MONTHEME[q]; fondu(() => x.teinte()); },
  // L'interrupteur de la fiche : allumé, il rend à chacun son thème ; éteint, il ouvre le choix d'un thème à proposer.
  duosync(x, b) { const q = x.qui, e = duos[q]; if (!e) return ACT.memetheme(x); if (e === "ok") { ACT.desync(x, q); poseSys(x, evt("palette", "Chacun son thème", "Désynchronisé par vous")); } else delete duos[q]; b.outerHTML = ligneSync(x); const s = $(".feuille .gr [data-a=themes] small", x.el); if (s) s.textContent = x.themes[q] ? THEMES[x.themes[q]].n : "Celui de l'app"; },
  duoessai(x, b) { const m = b.closest(".propt"), t = m.dataset.t; x.essaiT = { q: x.qui, m, avant: x.themes[x.qui] }; x.themes[x.qui] = t; fondu(() => { x.teinte(); $("p", m).innerHTML = `<b>Aperçu de ${nomT(t)}</b><small>Visible par vous seul</small>`; b.dataset.a = "duooui"; b.textContent = "Accepter"; }); },
  duooui(x, b) { const m = b.closest(".propt"), t = m.dataset.t; m.remove(); pose2(x, x.qui, t); },
  duonon(x, b) { const m = b.closest(".propt"), a = x.essaiT; x.sort(m, { opacity: 0 }); if (!a) return; x.essaiT = null; x.themes[a.q] = a.avant; fondu(() => x.teinte()); },
});
const proposeTheme = (k) => `<div class="sys propt" data-t="${sonTheme(k)}">${vignette(sonTheme(k))}<p><b>Thème ${nomT(sonTheme(k))}</b><small>Proposé par ${NOMS[k]}</small></p><div><button data-a="duonon">Refuser</button><button class="p" data-a="duoessai">Essayer</button></div></div>`;
// Les messages épinglés d'une discussion, en haut de la fiche : ce que dit le message, où il ira, le temps qui reste. Toucher y ramène.
const lignesPin = (x, q) => { x.filDe(q); const l = x.epinglees(q); return l.length ? gr(...l.map((b, i) => `<button class="deuxl pinl" data-a="remetpin" data-i="${i}">${ic("push-pin")}<span><b>${esc(x.resume(b))}</b><small>${notable(b) ? `Ensuite, dans ${b.matches(".mienne") ? "mes" : "ses"} notes` : `Épinglé par ${b.matches(".mienne") ? "moi" : NOMS[q]}`}</small></span>${dans(b.dataset.epin, 86400)}</button>`)) : ""; };
