const $ = (s, e = document) => e.querySelector(s), $$ = (s, e = document) => [...e.querySelectorAll(s)];
const racine = document.documentElement;
const ic = (n) => `<svg class="ic" viewBox="0 0 256 256" aria-hidden="true">${ICONES[n]}</svg>`;
const coche = (e) => `<svg class="co ${e === "lu" ? "lu" : ""}" viewBox="0 0 19 12" role="img" aria-label="${{ envoye: "Envoyé", recu: "Reçu", lu: "Lu" }[e]}">${e === "envoye" ? '<path d="m5 6.4 3.4 3.4L15 2.4"/>' : '<path d="m1.2 6.4 3.4 3.4 6.6-7.4M9 9.5l.4.3L17 2.4"/>'}</svg>`;
const TEINTE = { lina: "#FFD9DF", max: "#CFE0FF", awa: "#FFE7B5", noe: "#C9F0E7", sarah: "#E2D8FB", papa: "#D6EFCB", moi: "#BDE6E6", ines: "#FFD6C2" };
const av = (k, c = "") => k === "famille" ? `<span class="av grp ${c}"><img src="${AVATARS.papa}" alt=""><img src="${AVATARS.ines}" alt=""></span>`
  : k === "notes" ? `<span class="av note ${c}">${ic("note-pencil")}</span>` : `<span class="av ${c}" style="background:${TEINTE[k]}"><img src="${AVATARS[k]}" alt=""></span>`;
const COMPTE = { lina: "lina", max: "max34", awa: "awa", noe: "noer", sarah: "sarahb", moi: "hugom" };
const nommes = (x) => [...new Set([x.l, x.m].filter(Boolean))].map((e) => emo(e)).join("") + (x.l && x.l === x.m ? "<b>2</b>" : "");
const signe = (() => { const g = LOGO.match(/<path stroke-linecap="round" d="([^"]+)"/)[1]; const p = [...LOGO.matchAll(/<path d="([^"]+)" fill-opacity="([^"]+)"/g)];
  return `<g><path fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" d="${g}"/>${p.map((m) => `<path fill="currentColor" d="${m[1]}" fill-opacity="${m[2]}"/>`).join("")}</g>`; })();
const BARRE = `<div class="etat" aria-hidden="true"><span>18:06</span><svg viewBox="0 0 66 13"><path d="M0 9h3v4H0zM5 6h3v7H5zM10 3h3v10h-3zM15 0h3v13h-3zM24 4.4a10 10 0 0 1 14 0l-1.6 1.7a7.6 7.6 0 0 0-10.8 0zM27.300 7.700a5.300 5.300 0 0 1 7.400 0L31 11.600z"/><rect x="43" y=".5" width="20" height="12" rx="3.500" fill="none" stroke="currentColor" opacity=".5"/><rect x="45" y="2.500" width="14" height="8" rx="1.800"/></svg></div>`;

const scene = `<svg class="vue" viewBox="0 0 232 164" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Photo : coucher de soleil sur un lac"><defs><linearGradient id="ci" x2="0" y2="1"><stop stop-color="#6FA8DC"/><stop offset=".6" stop-color="#FFD3A8"/></linearGradient></defs><path fill="url(#ci)" d="M0 0h232v164H0z"/><circle cx="158" cy="74" r="19" fill="#FFF3D6"/><path fill="#5E7FA8" d="m0 92 44-38 30 25 34-41 46 48 28-20 50 30v20H0z"/><path fill="#3C5F86" d="M0 104h232v60H0z"/><path fill="#FFDDB5" opacity=".7" d="M134 110h48v3h-48zM142 120h32v3h-32zM128 131h60v3h-60zM146 142h26v3h-26z"/><path fill="#20364F" d="M0 164v-34l9-24 9 20 8-32 11 34 7-18 12 26 14 28zM232 164v-30l-9-26-9 24-9-16-12 28-10 20z"/></svg>`;

const rangees = [
  ["lina", "Lina", 1, "<span>Le code de la porte : 4817</span>", "18:06", 2],
  ["famille", "Famille", 0, "<span>Papa : on mange à 20 h</span>", "17:48", 5],
  ["max", "Max", 1, `${coche("lu")}<span>Le dossier est parti</span>`, "16:20", 0],
  ["awa", "Awa", 0, `${ic("camera")}<span>Photo à vue unique</span>`, "Hier", "sab"],
  ["noe", "Noé", 0, `${coche("recu")}<span>On se voit demain ?</span>`, "Hier", 0],
  ["sarah", "Sarah", 1, `${coche("envoye")}<span>Je t'envoie l'adresse</span>`, "Hier", 0],
  ["notes", "Notes pour moi", 0, "<span>Code du garage</span>", "Lun.", 0],
];
const rangee = ([k, n, v, t, h, nb]) => `<button class="li ${nb > 0 ? "nl" : ""}" ${k === "lina" ? 'data-va="conversation"' : ""}>${av(k)}<span class="m"><b>${n}${v ? ic("seal-check!") : ""}</b><span>${t}</span></span><span class="f">${h}${nb === "sab" ? `<span class="sab">${ic("hourglass-medium!")}5 j</span>` : nb ? `<span class="past">${nb}</span>` : ""}</span></button>`;

const hauteurs = (n, g) => Array.from({ length: n }, (_, i) => (0.2 + 0.8 * Math.abs(Math.sin(i * 1.7 + g) * Math.cos(i * 0.63 + g * 2))).toFixed(2));
const onde = (n, g) => `<div class="onde">${hauteurs(n, g).map((h) => `<i style="--h:${h}" data-h="${h}"></i>`).join("")}</div>`;
const emo = (r) => `<img src="img/${r}.webp" alt="${EMO[r]}">`, EMO = { coeur: "Cœur", rire: "Rire", pouce: "Pouce levé", surpris: "Surpris", triste: "Triste", feu: "Feu" };
const bulle = (moi, corps, h, o = {}) => `<div class="b ${moi ? "moi" : ""} ${o.c || ""}" ${o.id ? `data-id="${o.id}"` : ""} ${o.l ? `data-l="${o.l}"` : ""} ${o.m ? `data-m="${o.m}"` : ""}><div class="peau">${corps}<div class="pied">${h}${moi ? coche(o.e || "lu") : ""}</div>${o.r ? `<span class="mince"><i style="--duree:${o.r}s;--deja:${((o.de || 1) - 1) * o.r}s"></i></span>` : ""}</div>${o.l || o.m ? `<span class="reaction">${nommes(o)}</span>` : ""}</div>`;
// Le bord du message s'ouvre autour de la réaction : une encoche aux angles adoucis, tracée à la taille du message.
function encoche(b) {
  const p = b.querySelector(".peau"), q = b.querySelector(".reaction"); b.classList.toggle("reac", !!q);
  p.style.minWidth = "";
  if (!q) { p.style.clipPath = ""; p.style.removeProperty("--g"); p.style.removeProperty("--d"); return; }
  const moi = b.classList.contains("moi"); p.style.minWidth = q.offsetWidth + (moi ? 116 : 88) + "px";
  const W = p.offsetWidth, H = p.offsetHeight, R = Math.min(22, H / 2), g = 3, ph = q.offsetHeight, x0 = q.offsetLeft - g, x1 = x0 + q.offsetWidth + 2 * g, k = ph / 2 + g, cy = H - 18 + ph / 2, f = 7;
  const dy = H - f - cy, dx = Math.sqrt((k + f) ** 2 - dy * dy), tx = dx * k / (k + f), ty = cy + dy * k / (k + f), cg = x0 + k, cd = x1 - k, bg = Math.min(moi ? R : 6, cg - dx), bd = Math.min(moi ? 6 : R, W - cd - dx);
  p.style.clipPath = `path("M${R} 0H${W - R}A${R} ${R} 0 0 1 ${W} ${R}V${H - bd}A${bd} ${bd} 0 0 1 ${W - bd} ${H}H${cd + dx}A${f} ${f} 0 0 1 ${cd + tx} ${ty}A${k} ${k} 0 0 0 ${cd} ${cy - k}H${cg}A${k} ${k} 0 0 0 ${cg - tx} ${ty}A${f} ${f} 0 0 1 ${cg - dx} ${H}H${bg}A${bg} ${bg} 0 0 1 0 ${H - bg}V${R}A${R} ${R} 0 0 1 ${R} 0Z")`;
  // Le trait du minuteur se resserre alors vers le milieu de la place qui reste.
  p.style.setProperty(moi ? "--g" : "--d", (moi ? x1 + f : W - x0 + f) + "px");
}

const codeQR = () => { const { n, d } = QR; let s = ""; const c = n / 2;
  const oeil = (x, y) => (x < 7 && y < 7) || (x > n - 8 && y < 7) || (x < 7 && y > n - 8);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (d[y * n + x] === "1" && !oeil(x, y) && Math.hypot(x + .5 - c, y + .5 - c) > n * .165) s += `<circle cx="${x + .5}" cy="${y + .5}" r=".46"/>`;
  for (const [x, y] of [[0, 0], [n - 7, 0], [0, n - 7]]) s += `<path fill-rule="evenodd" d="M${x + 2} ${y}h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2zm0 1a1 1 0 0 0-1 1v3a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-3a1 1 0 0 0-1-1z"/><rect x="${x + 2}" y="${y + 2}" width="3" height="3" rx=".9"/>`;
  return `<svg class="code" viewBox="0 0 ${n} ${n}" role="img" aria-label="QR code avec le logo de Shhgone" style="color:#16181d" fill="currentColor">${s}<g transform="translate(${c - 3.35} ${c + 4.0}) scale(.26)">${signe}</g></svg>`; };

let themeApp = "lagon", enLigne = true, nomMoi = "Hugo", dou = "contacts";
const vignettes = (choisi, a) => Object.entries(THEMES).map(([k, n]) => `<button role="radio" aria-checked="${k === choisi}" data-a="${a}" data-t="${k}"><span class="vi" data-teint="${k}">${fond(k)}<i></i><i></i><i></i><em>${ic("check")}</em></span>${n}</button>`).join("");
const ECRANS = {
  ouverture: () => `<div class="ouv ecran"><canvas role="img" aria-label="Shhgone"></canvas><button class="ouvrir" data-a="ouvrir"><span>${ic("user-focus")}</span><b>Ouvrir avec Face ID</b></button></div>`,
  discussions: () => `<div class="ecran"><div class="tete"><h1>Discussions</h1><button class="rond" aria-label="2 demandes de contact" data-a="demandes">${ic("bell")}<span class="past">2</span></button></div><div class="cherche">${ic("magnifying-glass")}Rechercher</div>
    <div class="defile"><div class="liste">${rangees.map(rangee).join("")}</div></div></div>`,
  appels: () => `<div class="ecran"><div class="tete"><h1>Appels</h1></div><div class="defile"><div class="liste">${[["lina", "Lina", "phone-incoming", "Entrant, 12 min", "17:20", "phone"], ["max", "Max", "phone-outgoing", "Sortant, 3 min", "14:05", "video-camera"], ["sarah", "Sarah", "phone-x", "Manqué", "Hier", "phone"], ["famille", "Famille", "users-three", "Groupe, 41 min", "Dim.", "video-camera"], ["noe", "Noé", "phone-incoming", "Entrant, 8 min", "Sam.", "phone"]].map(([k, n, i, t, h, b]) => `<button class="li" ${k === "lina" ? 'data-va="appel"' : ""}>${av(k)}<span class="m"><b>${n}</b><span>${ic(i)}<span>${t}, ${h}</span></span></span><span class="rond" style="color:var(--action)">${ic(b)}</span></button>`).join("")}</div></div></div>`,
  contacts: () => `<div class="ecran"><div class="tete"><h1>Contacts</h1><button class="rond" data-va="profil" data-dou="contacts" aria-label="Mon QR code">${ic("qr-code")}</button></div><div class="defile"><div class="liste">${[["awa", "Awa"], ["lina", "Lina", 1], ["max", "Max", 1], ["noe", "Noé"], ["sarah", "Sarah", 1]].map(([k, n, v]) => `<button class="li">${av(k)}<span class="m"><b>${n}${v ? ic("seal-check!") : ""}</b><span>@${COMPTE[k]}</span></span></button>`).join("")}</div></div></div>`,
  profil: () => `<div class="ecran profil"><div class="tete"><button class="rond" data-va="${dou}" data-r="1" aria-label="Retour">${ic("caret-left")}</button><h1>Mon profil</h1></div><div class="defile">
    <div class="carte">${av("moi")}<label><input value="${nomMoi}" aria-label="Nom affiché" maxlength="40" enterkeyhint="done">${ic("pencil-simple")}</label><p>@${COMPTE.moi}<button data-a="infonom" aria-label="À quoi sert chaque nom">i</button></p>${codeQR()}</div>
    <div class="deux"><button data-a="">${ic("link")}Mon lien</button><button class="p" data-a="">${ic("scan")}Scanner</button></div></div></div>`,
  reglages: () => { const i = (ico, t, on, a = "") => `<button role="switch" aria-checked="${on}" data-a="${a || "bascule"}">${ic(ico)}<span>${t}</span><i class="int"></i></button>`, l = (ico, t, v) => `<button>${ic(ico)}<span>${t}</span><small>${v}</small>${ic("caret-right")}</button>`;
    return `<div class="ecran"><div class="tete"><h1>Réglages</h1></div><div class="defile bas"><div class="gr"><button data-va="profil" data-dou="reglages">${av("moi")}<span><b class="nommoi"></b><br><small>@${COMPTE.moi}</small></span>${ic("qr-code")}${ic("caret-right")}</button></div>
    <div class="gr">${i("eye-slash", "Mode strict", false)}${l("magnifying-glass", "Me trouver", "Par nom de compte")}${i("eye", "Être vu en ligne", enLigne, "enligne")}${i("shield-check", "Masquer mon IP en appel", true)}</div>
    <div class="gr">${i("moon", "Thème nuit", racine.classList.contains("nuit"), "nuit")}<button data-va="apparence">${ic("palette")}<span>Thème</span><small>${THEMES[themeApp]}</small>${ic("caret-right")}</button></div>
    <div class="gr">${l("user-focus", "Verrou de l'app", "Face ID")}${l("lifebuoy", "Clé de récupération", "")}</div></div></div>`; },
  apparence: () => `<div class="ecran"><div class="tete"><button class="rond" data-va="reglages" data-r="1" aria-label="Retour">${ic("caret-left")}</button><h1>Thème</h1></div><div class="defile bas"><div class="vignettes" role="radiogroup" aria-label="Thème de l'app">${vignettes(themeApp, "theme")}</div></div></div>`,
  conversation: () => `<div class="ecran"><div class="ctete"><button class="rond" data-va="discussions" data-r="1" aria-label="Retour">${ic("caret-left")}</button><button class="qui" data-a="fiche">${av("lina", "")}<span><b>Lina${ic("seal-check!")}</b>${enLigne ? "<small>En ligne à 18:06</small>" : ""}</span></button><button class="rond" data-va="appel" aria-label="Appel vocal">${ic("phone!")}</button><button class="rond" data-va="appel" data-video="1" aria-label="Appel vidéo">${ic("video-camera!")}</button></div>
    <div class="fil"><span class="jour">Aujourd'hui</span>
    ${bulle(0, "Tu arrives vers quelle heure ce soir ?", "18:01")}${bulle(1, "Vers 20 h, je prends le dessert", "18:02", { r: 3600, de: .36 })}
    ${bulle(1, scene, "18:02", { c: "photo suite", l: "coeur", r: 3600, de: .72 })}
    ${bulle(0, `<div class="voc"><button data-a="ecoute" aria-label="Écouter">${ic("play!")}</button>${onde(30, 1)}<button class="vit" data-a="vitesse">1×</button></div>`, "18:05")}
    ${bulle(0, "Parfait, merci !", "18:05", { c: "suite", m: "rire", r: 3600, de: .93 })}${bulle(0, "Le code de la porte : 4817", "18:06", { id: "secret", r: 9 })}</div>
    <div class="saisie"><button class="rond" data-a="joindre" aria-label="Joindre">${ic("plus")}</button><label class="champ"><input placeholder="Message" aria-label="Message" enterkeyhint="send"><button class="rond" data-a="photo" aria-label="Appareil photo">${ic("camera")}</button></label><button class="rond fort" data-a="micro" aria-label="Message vocal">${ic("microphone!")}</button></div></div>`,
  appel: () => { const t = (i, n, a, p) => `<button data-a="${a}" ${p === undefined ? "" : `aria-pressed="${p}"`}><span>${ic(i)}</span>${n}</button>`;
    return `<div class="ecran appel"><h1>Lina${ic("seal-check!")}</h1><p class="chrono">${ic("lock-simple!")}<time>02:14</time></p><div class="voixrond"><i style="--g:1.35"></i><i style="--g:.9"></i><i style="--g:.5"></i>${av("lina")}</div>
    <div class="touches">${t("speaker-high!", "Haut-parleur", "touche", false)}${t("microphone!", "Micro", "coupe", false)}${t("video-camera!", "Caméra", "camera", false)}${t("user-plus", "Ajouter", "")}<button class="fin" data-va="conversation" data-r="1" aria-label="Raccrocher"><span>${ic("phone-x!")}Raccrocher</span></button></div></div>`; },
};
const ONGLETS = [["appels", "phone", "Appels"], ["discussions", "chat-circle-dots", "Discussions"], ["contacts", "users", "Contacts"], ["reglages", "gear-six", "Réglages"]];

// Le bouton d'action reste au même endroit sur les trois écrans ; seul ce qu'il crée change.
const ACTION = { discussions: ["plus", "Nouvelle discussion", "nouveau"], appels: ["phone-plus", "Nouvel appel", "ferme"], contacts: ["user-plus", "Ajouter un contact", "ajoutc"] };

class App {
  constructor(hote, depart, theme) {
    this.conv = theme; this.minuteries = [];
    hote.innerHTML = `<div class="app"><div class="fondec"></div>${BARRE}<div class="corps" style="display:contents"></div></div>`;
    this.el = $(".app", hote); this.corps = $(".corps", hote);
    this.el.addEventListener("click", (e) => this.clic(e));
    this.el.addEventListener("contextmenu", (e) => { const b = e.target.closest(".b"); if (b) { e.preventDefault(); this.menu(b); } });
    this.el.addEventListener("pointerdown", (e) => { const b = e.target.closest(".b"); clearTimeout(this.appui); if (b && !e.target.closest("button")) { this.appui = setTimeout(() => this.menu(b), 420); this.glisse(b, e); } });
    this.el.addEventListener("dblclick", (e) => { const b = e.target.closest(".b"); if (b && !e.target.closest("button")) this.reagit(b, "coeur"); });
    for (const n of ["pointerup", "pointermove", "pointercancel"]) this.el.addEventListener(n, (e) => { if (n !== "pointermove" || Math.abs(e.movementY) > 3) clearTimeout(this.appui); });
    this.el.addEventListener("input", (e) => { if (e.target.closest(".profil")) nomMoi = e.target.value.trim() || nomMoi; else this.bouton(); });
    this.el.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches("input")) e.target.closest(".profil") ? e.target.blur() : this.envoie(); });
    this.va(depart); $(".ecran", this.el).style.animation = "none"; $$(".b", this.el).forEach((b) => (b.style.animation = "none"));
  }
  plus(f, ms) { this.minuteries.push(setTimeout(f, ms)); }
  teinte() { const t = (["conversation", "appel"].includes(this.nom) && this.conv) || themeApp; if (this.el.dataset.teint === t) return; this.el.dataset.teint = t; $(".fondec", this.el).innerHTML = fond(t); }
  // La photo de la personne glisse d'un écran à l'autre au lieu de disparaître.
  vole(de, vers) {
    if (!de || !vers) return; const z = this.el.getBoundingClientRect(), k = this.el.offsetWidth / z.width, r = vers.getBoundingClientRect(), a = { x: (de.r.x - z.x) * k, y: (de.r.y - z.y) * k, l: de.r.width * k }, b = { x: (r.x - z.x) * k, y: (r.y - z.y) * k, l: r.width * k };
    const c = de.n; c.classList.add("vol"); c.style.cssText += `;--t:${b.l}px;left:${b.x}px;top:${b.y}px`; this.el.append(c); vers.style.visibility = "hidden";
    c.animate([{ transform: `translate(${a.x - b.x}px,${a.y - b.y}px) scale(${a.l / b.l})` }, { transform: "none" }], { duration: 420, easing: "cubic-bezier(.2,.8,.2,1)" }).finished.finally(() => { vers.style.visibility = ""; c.remove(); });
  }
  va(nom, { retour, video, de } = {}) {
    this.minuteries.forEach(clearTimeout); this.minuteries = []; cancelAnimationFrame(this.raf); clearInterval(this.sec); this.joue = null;
    this.nom = nom; this.el.dataset.ecran = nom; this.ferme(); this.teinte(); this.sig?.fin(); this.sig = null; $$(".vol", this.el).forEach((x) => x.remove());
    const onglet = ONGLETS.some((o) => o && o[0] === nom);
    const ac = ACTION[nom];
    this.corps.innerHTML = ECRANS[nom]() + (ac ? `<button class="plus" data-a="${ac[2]}" aria-label="${ac[1]}">${ic(ac[0])}</button>` : "") + (onglet ? `<nav class="onglets">${ONGLETS.map((o) => `<button data-va="${o[0]}" ${o[0] === nom ? 'aria-current="page"' : ""}>${ic(o[0] === nom ? o[1] + "!" : o[1])}${o[2]}</button>`).join("")}</nav>` : "");
    if (de) { $(".ecran", this.el).classList.add("fondu"); this.vole(de, $(nom === "appel" ? ".voixrond .av" : ".ctete .av", this.el)); }
    if (retour) $(".ecran", this.el).classList.add("retour");
    $(".fondec", this.el).classList.toggle("anime", nom === "appel");
    if (nom === "ouverture") { const cv = $(".ouv canvas", this.el); this.sig = signature(cv, [cv.offsetWidth / 2, cv.offsetHeight * .86]); }
    if (nom === "conversation") { const f = $(".fil", this.el); $$(".b", f).forEach(encoche); f.scrollTop = f.scrollHeight; this.plus(() => this.efface($("[data-id=secret]", this.el)), 9000); }
    const nm = $(".nommoi", this.el); if (nm) nm.textContent = nomMoi;
    if (nom === "appel") { this.appel(); if (video) this.camera(); }
  }
  clic(e) {
    if (e.target.matches(".ouv canvas")) return this.sig?.rejoue();
    const b = e.target.closest("button"); if (e.target.closest(".voile")) return this.ferme(); if (!b) return;
    if (b.dataset.dou) dou = b.dataset.dou;
    if (b.dataset.va) { const im = ["conversation", "appel"].includes(b.dataset.va) && ($(".av", b) || $(".ctete .av,.voixrond .av", this.el)); return this.va(b.dataset.va, { retour: b.dataset.r, video: b.dataset.video, de: im && !b.dataset.video && im.offsetWidth ? { n: im.cloneNode(true), r: im.getBoundingClientRect() } : null }); }
    const a = b.dataset.a; if (!a) return;
    ({
      ouvrir: () => {
        const o = $(".ouv", this.el); if (o.classList.contains("scan")) return; o.classList.add("scan"); this.sig.passe("scan");
        this.plus(() => { o.classList.replace("scan", "ok"); $(".ouvrir span", o).innerHTML = ic("check"); $(".ouvrir b", o).textContent = "Ouvert"; }, 1200);
        this.plus(() => { const s = this.sig; this.sig = null; s.passe("ouvert"); this.el.append(o); this.va("discussions"); o.style.animation = ""; o.classList.add("part"); setTimeout(() => { s.fin(); o.remove(); }, 820); }, 1650);
      },
      nouveau: () => this.feuille(`<h2>Nouveau</h2><div class="tuiles">${this.tuiles([["chat-circle-dots!", "Discussion"], ["users-three", "Groupe"], ["qr-code", "Scanner"]])}</div>`),
      ajoutc: () => this.feuille(`<h2>Ajouter un contact</h2><div class="tuiles">${this.tuiles([["qr-code", "Scanner"], ["magnifying-glass", "Nom de compte"], ["link", "Mon lien"]])}</div>`),
      fiche: () => this.feuille(`<div class="fiche">${av("lina")}<h2>Lina${ic("seal-check!")}<small>@lina</small></h2></div><h3>Thème de cette discussion</h3><div class="vignettes rang" role="radiogroup" aria-label="Thème de cette discussion"><button role="radio" aria-checked="${!this.conv}" data-a="themec" data-t=""><span class="vi" data-teint="${themeApp}">${fond(themeApp)}<i></i><i></i><i></i><em>${ic("check")}</em></span>Celui de l'app</button>${vignettes(this.conv, "themec")}</div><button class="ligne" role="switch" aria-checked="${!!this.deux}" data-a="deux"><span>Le même chez Lina</span><i class="int"></i></button>`),
      theme: () => { themeApp = b.dataset.t; this.coche(b); apps.forEach((x) => x.teinte()); },
      themec: () => { this.conv = b.dataset.t || null; this.coche(b); this.teinte(); },
      deux: () => { this.deux = !this.deux; b.setAttribute("aria-checked", this.deux); if (this.deux) this.dit("Lina pourra accepter ou garder le sien"); },
      enligne: () => { enLigne = !enLigne; b.setAttribute("aria-checked", enLigne); apps.forEach((x) => { const q = $(".ctete .qui small", x.el); if (q) q.hidden = !enLigne; }); if (!enLigne) this.dit("Tu ne vois plus non plus quand les autres sont en ligne"); },
      reac: () => { const x = this.cible; this.ferme(); this.reagit(x, b.dataset.e); },
      repondre: () => { const x = this.cible; this.ferme(); this.repond(x); },
      infonom: () => this.feuille(`<h2>Deux noms</h2><dl><dt>Nom affiché</dt><dd>Celui que tes contacts voient. Tu le changes quand tu veux ; il reste chiffré.</dd><dt>Nom de compte</dt><dd>Unique. C'est lui qu'on cherche pour te trouver.</dd></dl>`),
      sansrep: () => $(".cite", this.el)?.remove(),
      demandes: () => this.feuille(`<h2>Demandes de contact</h2>${[["ines", "Inès", "ines24"], ["", "Karim", "karim7"]].map(([k, n, t]) => `<div class="li" style="padding:8px 0">${k ? av(k) : `<span class="av lettre">${n[0]}</span>`}<span class="m"><b>${n}</b><span>@${t}</span></span></div><div class="deux" style="margin-bottom:14px"><button data-a="ferme">Refuser</button><button class="p" data-a="ferme">Accepter</button></div>`).join("")}`),
      joindre: () => this.feuille(`<div class="tuiles">${this.tuiles([["image", "Photo"], ["camera", "Appareil"], ["file-pdf", "Fichier"], ["map-pin", "Position"], ["chart-bar", "Sondage"], ["user-circle-plus", "Contact"]])}</div><div class="duree"><p>${ic("timer")}Effacer après lecture</p><div class="seg" style="--k:1" role="radiogroup" aria-label="Effacer après lecture">${["Dès lu", "1 h", "1 jour", "7 jours"].map((d, i) => `<button role="radio" aria-checked="${i === 1}" data-a="duree" data-i="${i}">${d}</button>`).join("")}</div></div>`),
      duree: () => { b.parentNode.style.setProperty("--k", b.dataset.i); $$("button", b.parentNode).forEach((x) => x.setAttribute("aria-checked", x === b)); },
      ferme: () => this.ferme(),
      bascule: () => b.setAttribute("aria-checked", b.getAttribute("aria-checked") !== "true"),
      nuit: () => nuit(!racine.classList.contains("nuit")),
      ecoute: () => this.ecoute(b),
      vitesse: () => { b.textContent = { "1×": "1,5×", "1,5×": "2×", "2×": "1×" }[b.textContent]; },
      micro: () => this.micro(), envoie: () => this.envoie(), stop: () => this.stop(),
      touche: () => b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") !== "true"),
      coupe: () => { const c = b.getAttribute("aria-pressed") !== "true"; b.setAttribute("aria-pressed", c); b.innerHTML = `<span>${ic(c ? "microphone-slash!" : "microphone!")}</span>${c ? "Coupé" : "Micro"}`; },
      camera: () => this.camera(),
      suppr: () => { const x = this.cible; this.ferme(); this.efface(x); },
    })[a]?.();
  }
  coche(b) { $$("[role=radio]", b.parentNode).forEach((x) => x.setAttribute("aria-checked", x === b)); }
  dit(t) { $(".dit", this.el)?.remove(); this.el.insertAdjacentHTML("beforeend", `<div class="dit" role="status">${t}</div>`); const d = $(".dit", this.el); setTimeout(() => d.remove(), 3200); }
  // Une réaction par personne : la mienne ne remplace jamais celle de l'autre.
  reagit(b, e) { if (b.dataset.m === e) delete b.dataset.m; else b.dataset.m = e; $(".reaction", b)?.remove(); if (b.dataset.l || b.dataset.m) b.insertAdjacentHTML("beforeend", `<span class="reaction ${b.dataset.m ? "neuf" : ""}">${nommes({ l: b.dataset.l, m: b.dataset.m })}</span>`); encoche(b); const f = $(".fil", this.el); if (b === f.lastElementChild) f.scrollTop = f.scrollHeight; }
  glisse(b, e0) {
    const k = this.el.offsetWidth / this.el.getBoundingClientRect().width; let d = 0;
    const m = (e) => { const x = (e.clientX - e0.clientX) * k; if (!d && (x < 8 || Math.abs(e.clientY - e0.clientY) * k > x)) return; clearTimeout(this.appui); d = Math.max(0, Math.min(72, x * .7)); b.style.transform = `translateX(${d}px)`; b.style.setProperty("--g", Math.min(1, d / 44)); b.classList.add("tire"); };
    const fin = () => { removeEventListener("pointermove", m); removeEventListener("pointerup", fin); removeEventListener("pointercancel", fin); if (!d) return; b.animate([{ transform: `translateX(${d}px)` }, { transform: "none" }], { duration: 260, easing: "cubic-bezier(.2,.8,.2,1)" }); b.style.transform = ""; b.classList.remove("tire"); if (d > 44) this.repond(b); };
    addEventListener("pointermove", m); addEventListener("pointerup", fin); addEventListener("pointercancel", fin);
  }
  repond(b) { const c = $(".peau", b).cloneNode(true); $$(".pied,.citation", c).forEach((x) => x.remove()); this.cite = b.matches(".photo") ? "Photo" : $(".voc", c) ? "Message vocal" : c.textContent; this.citeDe = b.matches(".moi") ? "Vous" : "Lina"; $(".cite", this.el)?.remove(); $(".saisie", this.el).insertAdjacentHTML("beforebegin", `<div class="cite"><div class="citation"><b></b><span></span></div><button class="rond" data-a="sansrep" aria-label="Annuler la réponse">${ic("x")}</button></div>`); const z = $(".cite", this.el); $("b", z).textContent = this.citeDe; $("span", z).textContent = this.cite; $(".champ input", this.el)?.focus({ preventScroll: true }); }
  tuiles(l) { return l.map(([i, n], k) => `<button style="--i:${k}" data-a="ferme"><span>${ic(i)}</span>${n}</button>`).join(""); }
  feuille(h) { this.ferme(); this.el.classList.add("ouvert"); this.el.insertAdjacentHTML("beforeend", `<div class="voile"></div><div class="feuille">${h}</div>`); }
  ferme() { this.el.classList.remove("ouvert"); $$(".voile,.feuille,.menu", this.el).forEach((x) => x.remove()); }
  menu(b) {
    this.ferme(); this.cible = b; const z = this.el.getBoundingClientRect(), r = b.getBoundingClientRect(), k = this.el.offsetWidth / z.width, moi = b.classList.contains("moi");
    const l = [["arrow-bend-up-left", "Répondre", 0, "repondre"], ["push-pin", "Épingler"], ["trash", "Supprimer pour moi", 1], ["trash", "Supprimer pour les deux", 1]];
    this.el.insertAdjacentHTML("beforeend", `<div class="voile" style="background:#0b0d1433"></div><div class="menu" style="--ox:${moi ? "right" : "left"};${moi ? "right" : "left"}:14px;top:${Math.max(60, Math.min((r.bottom - z.top) * k + 6, this.el.offsetHeight - 290))}px"><div class="emos">${Object.keys(EMO).map((e, i) => `<button data-a="reac" data-e="${e}" style="--i:${i}">${emo(e)}</button>`).join("")}</div>${l.map(([i, t, d, a]) => `<button class="${d ? "d" : ""}" data-a="${a || (d ? "suppr" : "ferme")}">${ic(i)}${t}</button>`).join("")}</div>`);
  }
  efface(b) {
    if (!b?.isConnected) return; b.classList.add("efface");
    this.plus(() => { b.style.height = b.offsetHeight + "px"; b.classList.remove("efface"); b.style.visibility = "hidden"; b.offsetHeight; b.classList.add("plie"); b.style.height = 0; }, 1120); this.plus(() => b.remove(), 1500);
  }
  bouton() { const i = $(".champ input", this.el), f = $(".saisie .fort", this.el), t = !!i.value.trim(); if ((f.dataset.a === "envoie") === t) return; f.dataset.a = t ? "envoie" : "micro"; f.innerHTML = ic(t ? "paper-plane-right!" : "microphone!"); f.setAttribute("aria-label", t ? "Envoyer" : "Message vocal"); }
  ajoute(corps) {
    const f = $(".fil", this.el), q = $(".cite .citation", this.el); if (q) { corps = q.outerHTML + corps; $(".cite", this.el).remove(); }
    f.insertAdjacentHTML("beforeend", bulle(1, corps, "18:07", { e: "envoye" }));
    f.scrollTo({ top: f.scrollHeight, behavior: "smooth" }); const p = $(".pied", f.lastElementChild), x = (e) => { $(".co", p).outerHTML = coche(e); };
    this.plus(() => x("recu"), 900); this.plus(() => x("lu"), 2300);
  }
  envoie() { const i = $(".champ input", this.el), t = i.value.trim(); if (!t) return; const s = document.createElement("span"); s.textContent = t; i.value = ""; this.bouton(); this.ajoute(s.outerHTML); }
  micro() {
    const s = $(".saisie", this.el), t0 = performance.now(); this.avant = s.innerHTML;
    s.innerHTML = `<button class="rond" data-a="stop" aria-label="Annuler">${ic("trash")}</button><div class="enreg"><time>0:00</time>${onde(26, 3)}</div><button class="rond fort" data-a="stop" data-ok="1" aria-label="Envoyer">${ic("paper-plane-right!")}</button>`;
    const bs = $$(".onde i", s), niv = bs.map(() => .12); let der = 0;
    const tic = (t) => { this.raf = requestAnimationFrame(tic); if (t - der < 70) return; der = t; niv.shift(); niv.push(voix(t)); bs.forEach((b, i) => b.style.setProperty("--h", niv[i])); $("time", s).textContent = "0:" + String(Math.floor((t - t0) / 1000)).padStart(2, "0"); };
    this.raf = requestAnimationFrame(tic); $("[data-ok]", s).onclick = (e) => { e.stopPropagation(); this.stop(); this.ajoute(`<div class="voc"><button data-a="ecoute" aria-label="Écouter">${ic("play!")}</button>${onde(30, 5)}</div>`); };
  }
  stop() { cancelAnimationFrame(this.raf); $(".saisie", this.el).innerHTML = this.avant; }
  ecoute(b) {
    const bs = $$(".onde i", b.parentNode); if (this.joue === b) { this.joue = null; b.innerHTML = ic("play!"); return; }
    if (this.joue) this.joue.innerHTML = ic("play!"); this.joue = b; b.innerHTML = ic("pause!"); let p = 0, av = performance.now();
    const tic = (t) => {
      const v = parseFloat(($(".vit", b.parentNode)?.textContent || "1").replace(",", ".")); p += (t - av) / 9000 * v; av = t; const tete = p * bs.length, fini = p >= 1 || this.joue !== b;
      bs.forEach((x, i) => { const h = +x.dataset.h, d = Math.abs(i - tete); x.classList.toggle("lu", i < tete && p < 1); x.style.setProperty("--h", fini ? h : Math.min(1, h * (1 + Math.max(0, 1 - d / 5) * (voix(t + i * 60) - .35)))); });
      if (!fini) this.rafe = requestAnimationFrame(tic); else if (this.joue === b) { this.joue = null; b.innerHTML = ic("play!"); }
    }; requestAnimationFrame(tic);
  }
  appel() {
    let s = 134; this.sec = setInterval(() => { s++; $("time", this.el).textContent = `0${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; }, 1000);
    const ro = $$(".voixrond i", this.el), n = [0, 0, 0]; const tic = (t) => { ro.forEach((r, i) => { n[i] += (voix(t - (2 - i) * 90) - n[i]) * .16; r.style.setProperty("--n", n[i].toFixed(3)); r.style.setProperty("--r", (t / 60 + i * 50) % 360 + "deg"); }); this.raf = requestAnimationFrame(tic); }; this.raf = requestAnimationFrame(tic);
  }
  camera() {
    const e = $(".appel", this.el), b = $("[data-a=camera]", e), on = e.classList.toggle("video"); b.setAttribute("aria-pressed", on);
    if (on) e.insertAdjacentHTML("afterbegin", `<div class="vfond"><img src="${AVATARS.lina}" alt=""></div><div class="moimeme"><img src="${AVATARS.moi}" alt=""></div>`); else $$(".vfond,.moimeme", e).forEach((x) => x.remove());
  }
}
// Niveau d'une voix qui parle : syllabes rapides, pauses entre les phrases.
const voix = (t) => { const p = Math.sin(t / 900) + .5 * Math.sin(t / 370); return Math.max(.1, Math.min(1, (p > -.55 ? .55 : .05) + .32 * Math.sin(t / 83) + .22 * Math.sin(t / 37 + 1))); };

const apps = [];
const vApp = $(".v-app"), grand = matchMedia("(min-width:701px)").matches;
for (const [e, n, th] of [["ouverture", "Ouvrir l'app"], ["discussions", "Les discussions"], ["conversation", "Une conversation"], ["appel", "Un appel"], ["apparence", "Le thème de l'app"], ["conversation", "Une discussion en Pétale", "petale"], ["conversation", "Une discussion en Ardoise", "ardoise"], ["reglages", "Les réglages"]]) {
  vApp.insertAdjacentHTML("beforeend", `<div class="poste"><div class="tel"></div><p>${n}</p></div>`);
  if (grand || !apps.length) apps.push(new App(vApp.lastElementChild.firstElementChild, e, th));
}
function nuit(v) { racine.classList.toggle("nuit", v); const b = $(".choix .nuit"); b.innerHTML = ic(v ? "sun" : "moon"); b.setAttribute("aria-label", v ? "Passer en clair" : "Passer en nuit"); $$("[data-a=nuit]").forEach((x) => x.setAttribute("aria-checked", v)); }
$(".choix .nuit").onclick = () => nuit(!racine.classList.contains("nuit"));
nuit(false);
document.fonts.ready.then(() => $$(".fil .b").forEach(encoche));
