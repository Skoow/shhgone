const $ = (s, e = document) => e.querySelector(s), $$ = (s, e = document) => [...e.querySelectorAll(s)];
const racine = document.documentElement;
const ic = (n) => `<svg class="ic" viewBox="0 0 256 256" aria-hidden="true">${ICONES[n]}</svg>`;
const coche = (e) => `<svg class="co ${e === "lu" ? "lu" : ""}" viewBox="0 0 19 12" role="img" aria-label="${{ envoye: "Envoyé", recu: "Reçu", lu: "Lu" }[e]}">${e === "envoye" ? '<path d="m5 6.4 3.4 3.4L15 2.4"/>' : '<path d="m1.2 6.4 3.4 3.4 6.6-7.4M9 9.5l.4.3L17 2.4"/>'}</svg>`;
const TEINTE = { lina: 8, max: 255, awa: 340, noe: 165, sarah: 312, moi: 212, papa: 140, ines24: 195, karim7: 280 }, NOMS = { lina: "Lina", max: "Max", awa: "Awa", noe: "Noé", sarah: "Sarah", moi: "Hugo", papa: "Papa", ines24: "Inès", karim7: "Karim" };
const av = (k, c = "") => k === "famille" ? `<span class="av grp ${c}">${av("papa")}${av("sarah")}</span>`
  : k === "notes" ? `<span class="av note ${c}">${ic("note-pencil")}</span>` : `<span class="av ${c}"><img src="${soieDe(k, TEINTE[k])}" alt=""><b>${NOMS[k][0]}</b></span>`;
const COMPTE = { lina: "lina", max: "max34", awa: "awa", noe: "noer", sarah: "sarahb", moi: "hugom" };
const nommes = (x) => [...new Set([x.l, x.m].filter(Boolean))].map((e) => emo(e)).join("") + (x.l && x.l === x.m ? "<b>2</b>" : "");
const BARRE = `<div class="etat" aria-hidden="true"><span>18:06</span><svg viewBox="0 0 66 13"><path d="M0 9h3v4H0zM5 6h3v7H5zM10 3h3v10h-3zM15 0h3v13h-3zM24 4.4a10 10 0 0 1 14 0l-1.6 1.7a7.6 7.6 0 0 0-10.8 0zM27.300 7.700a5.300 5.300 0 0 1 7.400 0L31 11.600z"/><rect x="43" y=".5" width="20" height="12" rx="3.500" fill="none" stroke="currentColor" opacity=".5"/><rect x="45" y="2.500" width="14" height="8" rx="1.800"/></svg></div>`;

// Photo d'exemple : un lac de montagne au couchant, calculé couche par couche (aucune image extérieure).
const paysage = memo("paysage", () => { const w = 696, h = 492, z = toileNeuve(w, h), c = z.getContext("2d"), g = c.createLinearGradient(0, 0, 0, h * .66); [[0, "#33508A"], [.42, "#8C7FB0"], [.72, "#F0A58C"], [1, "#FFD9A6"]].forEach(([o, k]) => g.addColorStop(o, k)); c.fillStyle = g; c.fillRect(0, 0, w, h);
  const s = c.createRadialGradient(w * .66, h * .5, 4, w * .66, h * .5, w * .42); s.addColorStop(0, "#FFF7DCff"); s.addColorStop(.07, "#FFE9B8e0"); s.addColorStop(.3, "#FFC98A55"); s.addColorStop(1, "#FFC98A00"); c.fillStyle = s; c.fillRect(0, 0, w, h);
  const bruit = (x, n) => { let v = 0, a = 1, f = 1; for (let i = 0; i < 6; i++) { const p = x * f + n * 37, k = Math.floor(p), r = p - k, q = r * r * (3 - 2 * r), m = (j) => { const y = Math.sin((j + n * 11) * 127.1) * 43758.5453; return y - Math.floor(y); }; v += a * (m(k) * (1 - q) + m(k + 1) * q); a *= .5; f *= 2.1; } return v / 2; };
  const eau = h * .64; [["#A98FA9", .40, .20, 3.2], ["#7F769C", .47, .22, 4], ["#565E86", .53, .2, 5], ["#2F4066", .585, .16, 7]].forEach(([k, y, a, f], i) => { const d = c.createLinearGradient(0, h * (y - .1), 0, eau); d.addColorStop(0, k); d.addColorStop(1, i < 3 ? "#E3A794" : "#22335A"); c.fillStyle = d; c.beginPath(); c.moveTo(0, eau); for (let x = 0; x <= w; x += 2) c.lineTo(x, h * (y + a * .5) - bruit(x / w * f, i + 2) * h * a); c.lineTo(w, eau); c.fill(); });
  c.save(); c.translate(0, eau); c.scale(1, -.56); c.globalAlpha = .82; c.filter = "blur(2.2px)"; c.drawImage(z, 0, 0, w, eau, 0, -eau, w, eau); c.restore(); const v = c.createLinearGradient(0, eau, 0, h); v.addColorStop(0, "#1C2F5522"); v.addColorStop(1, "#0C1B38cc"); c.fillStyle = v; c.fillRect(0, eau, w, h);
  for (let i = 0; i < 260; i++) { const y = eau + 3 + (i / 260) ** 1.5 * (h - eau), p = (y - eau) / (h - eau), q = Math.sin(i * 12.9) * 43758.5, u = q - Math.floor(q); c.fillStyle = `rgba(255,222,178,${.42 * (1 - p) * u})`; const l = 12 + 60 * p * u; c.fillRect(w * .66 - l / 2 + Math.sin(i * 7.7) * (14 + 60 * p), y, l, 1.3); }
  return z.toDataURL("image/jpeg", .9); });
const scene = `<img class="vue" src="${paysage}" alt="Photo : lac de montagne au coucher du soleil">`;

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

const hauteurs = (n, g) => Array.from({ length: n }, (_, i) => .12 + .88 * Math.abs(Math.sin(i * 1.7 + g) * Math.cos(i * 0.63 + g * 2)) * (.5 + .5 * Math.sin((i + .5) / n * Math.PI)));
// La voix se lit comme un ruban : épais quand elle porte, fin comme un fil dans les silences.
const trace = (h) => { const n = h.length, x = (i) => (i / (n - 1) * 200).toFixed(1), cote = (s, l) => l.map((i, k) => { if (!k) return `L${x(i)} ${(17 + s * h[i] * 15).toFixed(1)}`; const p = l[k - 1], m = ((+x(p) + +x(i)) / 2).toFixed(1); return `C${m} ${(17 + s * h[p] * 15).toFixed(1)} ${m} ${(17 + s * h[i] * 15).toFixed(1)} ${x(i)} ${(17 + s * h[i] * 15).toFixed(1)}`; }).join(""), I = h.map((_, i) => i); return "M0 17" + cote(-1, I) + cote(1, I.reverse()) + "Z"; };
const onde = (n, g) => { const h = hauteurs(n, g); return `<div class="onde" data-h="${h.map((x) => x.toFixed(2))}"><svg viewBox="0 0 200 34" preserveAspectRatio="none"><path d="${trace(h)}"/></svg><svg class="lu" viewBox="0 0 200 34" preserveAspectRatio="none"><path d="${trace(h)}"/></svg></div>`; };
const emo = (r) => `<img src="img/${r}.webp" alt="${EMO[r]}">`, EMO = { coeur: "Cœur", rire: "Rire", pouce: "Pouce levé", surpris: "Surpris", triste: "Triste", feu: "Feu" };
const bulle = (moi, corps, h, o = {}) => `<div class="b ${moi ? "moi" : ""} ${o.c || ""}" ${o.id ? `data-id="${o.id}"` : ""} ${o.l ? `data-l="${o.l}"` : ""} ${o.m ? `data-m="${o.m}"` : ""}><div class="peau">${corps}<div class="pied">${h}${moi ? coche(o.e || "lu") : ""}</div>${o.r ? `<span class="mince"><i style="--duree:${o.r}s;--deja:${((o.de || 1) - 1) * o.r}s"></i></span>` : ""}</div>${o.l || o.m ? `<span class="reaction">${nommes(o)}</span>` : ""}</div>`;
// Le bord du message s'ouvre autour de la réaction : une encoche aux angles adoucis, tracée à la taille du message.
function encoche(b) {
  const p = b.querySelector(".peau"), q = b.querySelector(".reaction"); b.classList.toggle("reac", !!q);
  p.style.minWidth = "";
  if (!q) { p.style.clipPath = ""; p.style.removeProperty("--g"); p.style.removeProperty("--d"); return; }
  const moi = b.classList.contains("moi"); p.style.minWidth = q.offsetWidth + (moi ? 116 : 100) + "px";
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
  return `<svg class="code" viewBox="0 0 ${n} ${n}" role="img" aria-label="QR code avec le logo de Shhgone" style="color:#16181d" fill="currentColor">${s}<image href="${signeS(320, ["#1FA3AF", "#0E7F8D", "#5B3BD6", "#E08A55"])}" x="${c - 5.4}" y="${c - 5.4}" width="10.8" height="10.8"/></svg>`; };

let demandes = [["ines24", "Inès"], ["karim7", "Karim"]];
let themeApp = "lagon", enLigne = true, nomMoi = "Hugo", dou = "contacts";
const nuitOn = () => racine.classList.contains("nuit");
const vignettes = (choisi, a) => Object.entries(THEMES).map(([k, { n }]) => `<button role="radio" aria-checked="${k === choisi}" data-a="${a}" data-t="${k}"><span class="vi" data-teint="${k}" style="background-image:url(${fond(k, nuitOn())})"><i></i><i></i><i></i><em>${ic("check")}</em></span>${n}</button>`).join("");
const ECRANS = {
  ouverture: () => `<div class="ouv ecran"><div class="rideau"></div><p class="marque" aria-hidden="true">${[..."shhgone"].map((l, i) => `<i style="--i:${i}">${l}</i>`).join("")}</p><button class="ouvrir" data-a="ouvrir" aria-label="Ouvrir avec Face ID"><span>${ic("user-focus")}</span></button><canvas role="img" aria-label="Shhgone"></canvas></div>`,
  discussions: () => `<div class="ecran"><div class="tete"><h1>Discussions</h1><button class="rond" aria-label="Demandes de contact" data-a="demandes">${ic("bell")}<span class="past" ${demandes.length ? "" : "hidden"}>${demandes.length}</span></button></div><div class="nappe"><div class="cherche">${ic("magnifying-glass")}Rechercher</div>
    <div class="defile"><div class="liste">${rangees.map(rangee).join("")}</div></div></div></div>`,
  appels: () => `<div class="ecran"><div class="tete"><h1>Appels</h1></div><div class="nappe"><div class="defile"><div class="liste">${[["lina", "Lina", "phone-incoming", "Entrant, 12 min", "17:20", "phone"], ["max", "Max", "phone-outgoing", "Sortant, 3 min", "14:05", "video-camera"], ["sarah", "Sarah", "phone-x", "Manqué", "Hier", "phone"], ["famille", "Famille", "users-three", "Groupe, 41 min", "Dim.", "video-camera"], ["noe", "Noé", "phone-incoming", "Entrant, 8 min", "Sam.", "phone"]].map(([k, n, i, t, h, b]) => `<button class="li" ${k === "lina" ? 'data-va="appel"' : ""}>${av(k)}<span class="m"><b>${n}</b><span>${ic(i)}<span>${t}, ${h}</span></span></span><span class="rond" style="color:var(--action)">${ic(b)}</span></button>`).join("")}</div></div></div></div>`,
  contacts: () => `<div class="ecran"><div class="tete"><h1>Contacts</h1><button class="rond" data-va="profil" data-dou="contacts" aria-label="Mon QR code">${ic("qr-code")}</button></div><div class="nappe"><div class="defile"><div class="liste">${[["awa", "Awa"], ["lina", "Lina", 1], ["max", "Max", 1], ["noe", "Noé"], ["sarah", "Sarah", 1]].map(([k, n, v]) => `<button class="li">${av(k)}<span class="m"><b>${n}${v ? ic("seal-check!") : ""}</b><span>@${COMPTE[k]}</span></span></button>`).join("")}</div></div></div></div>`,
  profil: () => `<div class="ecran profil"><div class="tete"><button class="rond" data-va="${dou}" data-r="1" aria-label="Retour">${ic("caret-left")}</button><h1>Mon profil</h1></div><div class="nappe"><div class="defile">
    <div class="carte">${av("moi")}<label><input value="${nomMoi}" aria-label="Nom affiché" maxlength="40" enterkeyhint="done">${ic("pencil-simple")}</label><p>@${COMPTE.moi}<button data-a="infonom" aria-label="À quoi sert chaque nom">i</button></p>${codeQR()}</div>
    <div class="deux"><button data-a="">${ic("link")}Mon lien</button><button class="p" data-a="">${ic("scan")}Scanner</button></div></div></div></div>`,
  reglages: () => { const i = (ico, t, on, a = "") => `<button role="switch" aria-checked="${on}" data-a="${a || "bascule"}">${ic(ico)}<span>${t}</span><i class="int"></i></button>`, l = (ico, t, v) => `<button>${ic(ico)}<span>${t}</span><small>${v}</small>${ic("caret-right")}</button>`;
    return `<div class="ecran"><div class="tete"><h1>Réglages</h1></div><div class="nappe"><div class="defile bas"><div class="gr"><button data-va="profil" data-dou="reglages">${av("moi")}<span><b class="nommoi"></b><br><small>@${COMPTE.moi}</small></span>${ic("qr-code")}${ic("caret-right")}</button></div>
    <div class="gr">${i("eye-slash", "Mode strict", false)}${l("magnifying-glass", "Me trouver", "Par nom de compte")}${i("eye", "Être vu en ligne", enLigne, "enligne")}${i("shield-check", "Masquer mon IP en appel", true)}</div>
    <div class="gr">${i("moon", "Thème nuit", racine.classList.contains("nuit"), "nuit")}<button data-va="apparence">${ic("palette")}<span>Thème</span><small>${THEMES[themeApp].n}</small>${ic("caret-right")}</button></div>
    <div class="gr">${l("user-focus", "Verrou de l'app", "Face ID")}${l("lifebuoy", "Clé de récupération", "")}</div></div></div></div>`; },
  apparence: () => `<div class="ecran"><div class="tete"><button class="rond" data-va="reglages" data-r="1" aria-label="Retour">${ic("caret-left")}</button><h1>Thème</h1></div><div class="nappe"><div class="defile bas"><div class="vignettes" role="radiogroup" aria-label="Thème de l'app">${vignettes(themeApp, "theme")}</div></div></div></div>`,
  conversation: () => `<div class="ecran"><div class="ctete"><button class="rond" data-va="discussions" data-r="1" aria-label="Retour">${ic("caret-left")}</button><button class="qui" data-a="fiche">${av("lina", "")}<span><b>Lina${ic("seal-check!")}</b>${enLigne ? "<small>En ligne à 18:06</small>" : ""}</span></button><button class="rond" data-va="appel" aria-label="Appel vocal">${ic("phone!")}</button><button class="rond" data-va="appel" data-video="1" aria-label="Appel vidéo">${ic("video-camera!")}</button></div>
    <div class="fil"><span class="jour">Aujourd'hui</span>
    ${bulle(0, "Tu arrives vers quelle heure ce soir ?", "18:01")}${bulle(1, "Vers 20 h, je prends le dessert", "18:02", { r: 3600, de: .36 })}
    ${bulle(1, scene, "18:02", { c: "photo suite", l: "coeur", r: 3600, de: .72 })}
    ${bulle(0, `<div class="voc"><button data-a="ecoute" aria-label="Écouter">${ic("play!")}</button>${onde(30, 1)}<button class="vit" data-a="vitesse">1×</button></div>`, "18:05")}
    ${bulle(0, "Parfait, merci !", "18:05", { c: "suite", m: "rire", r: 3600, de: .93 })}${bulle(0, "Le code de la porte : 4817", "18:06", { id: "secret", r: 9 })}</div>
    <div class="saisie"><button class="rond" data-a="joindre" aria-label="Joindre">${ic("plus")}</button><label class="champ"><input placeholder="Message" aria-label="Message" enterkeyhint="send"><button class="rond" data-a="photo" aria-label="Appareil photo">${ic("camera")}</button></label><button class="rond fort" data-a="micro" aria-label="Message vocal">${ic("microphone!")}</button></div></div>`,
  appel: () => { const t = (i, n, a, p) => `<button data-a="${a}" ${p === undefined ? "" : `aria-pressed="${p}"`}><span>${ic(i)}</span>${n}</button>`;
    return `<div class="ecran appel"><h1>Lina${ic("seal-check!")}</h1><p class="chrono">${ic("lock-simple!")}<time>02:14</time></p><div class="voixrond"><canvas aria-hidden="true"></canvas>${av("lina")}</div>
    <div class="touches">${t("speaker-high!", "Haut-parleur", "touche", false)}${t("microphone!", "Micro", "coupe", false)}${t("video-camera!", "Caméra", "camera", false)}${t("user-plus", "Ajouter", "")}<button class="fin" data-va="conversation" data-r="1" aria-label="Raccrocher"><span>${ic("phone-x!")}Raccrocher</span></button></div></div>`; },
};
const ONGLETS = [["appels", "phone", "Appels"], ["discussions", "chat-circle-dots", "Discussions"], ["contacts", "users", "Contacts"], ["reglages", "gear-six", "Réglages"]];

// Le bouton d'action reste au même endroit sur les trois écrans ; seul ce qu'il crée change.
const ACTION = { discussions: ["plus", "Nouvelle discussion", "nouveau"], appels: ["phone-plus", "Nouvel appel", "ferme"], contacts: ["user-plus", "Ajouter un contact", "ajoutc"] };

// Image vidéo d'exemple : une personne hors mise au point (aucune photo d'une vraie personne).
const portrait = (q) => { const l = q === "l"; return `<svg viewBox="0 0 390 844" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><filter id="fl${q}" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="${l ? 15 : 17}"/></filter><linearGradient id="fg${q}" x2=".4" y2="1"><stop stop-color="${l ? "#E9C9A8" : "#9FB6C4"}"/><stop offset="1" stop-color="${l ? "#7A4B42" : "#2C4252"}"/></linearGradient></defs><rect width="390" height="844" fill="url(#fg${q})"/><g filter="url(#fl${q})"><rect x="${l ? 20 : 250}" y="90" width="120" height="300" fill="${l ? "#FFF3DC" : "#E6F1F5"}"/><circle cx="${l ? 330 : 60}" cy="190" r="30" fill="#FFD9A0"/><circle cx="${l ? 300 : 110}" cy="280" r="17" fill="#FFC27A"/><path d="${l ? "M96 700C70 380 130 230 200 230S330 380 304 700Z" : "M118 330C110 230 160 205 202 205S292 230 282 330Z"}" fill="#2E1D1C"/><path d="M-20 900C-10 640 110 590 200 590S400 640 410 900Z" fill="${l ? "#C64D5E" : "#1D6E76"}"/><path d="M165 480H235V620Q200 650 165 620Z" fill="#B97F66"/><ellipse cx="200" cy="395" rx="76" ry="104" fill="#DDA486"/><ellipse cx="180" cy="370" rx="40" ry="62" fill="#EFC0A0"/><path d="${l ? "M122 380C120 270 160 262 205 262S282 280 280 390C262 320 220 300 190 302S136 330 122 380Z" : "M124 350C118 250 170 242 204 242S290 256 278 350C264 300 236 290 200 290S140 300 124 350Z"}" fill="#2E1D1C"/></g></svg>`; };

class App {
  constructor(hote, depart, theme) {
    this.conv = theme; this.minuteries = [];
    hote.innerHTML = `<div class="app"><div class="fondec"></div><canvas class="entete" aria-hidden="true"></canvas>${BARRE}<div class="corps" style="display:contents"></div></div>`;
    this.el = $(".app", hote); this.corps = $(".corps", hote);
    this.el.addEventListener("click", (e) => this.clic(e));
    this.el.addEventListener("contextmenu", (e) => { const b = e.target.closest(".b"); if (b) { e.preventDefault(); this.menu(b); } });
    this.el.addEventListener("pointerdown", (e) => { const b = e.target.closest(".b"); clearTimeout(this.appui); if (b && !e.target.closest("button")) { this.appui = setTimeout(() => this.menu(b), 420); this.glisse(b, e); } });
    this.el.addEventListener("dblclick", (e) => { const b = e.target.closest(".b"); if (b && !e.target.closest("button")) this.reagit(b, "coeur"); });
    for (const n of ["pointerup", "pointermove", "pointercancel"]) this.el.addEventListener(n, (e) => { if (n !== "pointermove" || Math.abs(e.movementY) > 3) clearTimeout(this.appui); });
    this.el.addEventListener("input", (e) => { if (e.target.closest(".profil")) nomMoi = e.target.value.trim() || nomMoi; else this.bouton(); });
    this.el.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches("input")) e.target.closest(".profil") ? e.target.blur() : this.envoie(); });
    this.phase = 0; this.va(depart); $$(".nappe,.fil,.b", this.el).forEach((b) => (b.style.animation = "none"));
  }
  plus(f, ms) { this.minuteries.push(setTimeout(f, ms)); }
  teinte(force) { const t = (["conversation", "appel"].includes(this.nom) && this.conv) || themeApp; if (this.el.dataset.teint === t && !force) return; this.el.dataset.teint = t; $(".fondec", this.el).style.backgroundImage = `url(${fond(t, nuitOn())})`; this.entete(this.phase); }
  // La soie de l'en-tête glisse d'un pas à chaque changement d'écran, puis s'arrête.
  entete(p) {
    const cv = $(".entete", this.el); if (!window.Soie) return; if (!cv.width || cv.dataset.l !== "" + cv.offsetWidth) { cv.dataset.l = cv.offsetWidth; cv.width = cv.offsetWidth * 2; cv.height = cv.offsetHeight * 2; }
    const l = cv.offsetWidth / cv.offsetHeight; Soie.peins(cv, [{ ligne: (u) => [-l * 1.15 + u * l * 2.4, .1 - .5 * Math.cos(u * 3.4 - .5) + .2 * Math.sin(u * 7 + p * .6), .2 * Math.sin(u * 5 + p)], larg: (u) => .2 + .24 * u, tors: (u) => 1.1 * Math.sin(u * 7 + 1 + p), galbe: .3, fils: 30, pal: sombre(this.el.dataset.teint), ombre: .26 }], { ech: cv.height / 2 });
  }
  glisseSoie() { const de = this.phase, a = de + 1.1, t0 = performance.now(); cancelAnimationFrame(this.rs); if (matchMedia("(prefers-reduced-motion:reduce)").matches) return; const im = (t) => { const k = Math.min(1, (t - t0) / 900); this.phase = de + (a - de) * (1 - (1 - k) ** 3); this.entete(this.phase); if (k < 1) this.rs = requestAnimationFrame(im); }; this.rs = requestAnimationFrame(im); }
  // La photo de la personne glisse d'un écran à l'autre au lieu de disparaître.
  vole(de, vers) {
    if (!de || !vers) return; const z = this.el.getBoundingClientRect(), k = this.el.offsetWidth / z.width, r = vers.getBoundingClientRect(), a = { x: (de.r.x - z.x) * k, y: (de.r.y - z.y) * k, l: de.r.width * k }, b = { x: (r.x - z.x) * k, y: (r.y - z.y) * k, l: r.width * k };
    const c = de.n; c.classList.add("vol"); c.style.cssText += `;--t:${b.l}px;left:${b.x}px;top:${b.y}px`; this.el.append(c); vers.style.visibility = "hidden";
    c.animate([{ transform: `translate(${a.x - b.x}px,${a.y - b.y}px) scale(${a.l / b.l})` }, { transform: "none" }], { duration: 420, easing: "cubic-bezier(.2,.8,.2,1)" }).finished.finally(() => { vers.style.visibility = ""; c.remove(); });
  }
  va(nom, { retour, video, de } = {}) {
    this.minuteries.forEach(clearTimeout); this.minuteries = []; cancelAnimationFrame(this.raf); clearInterval(this.sec); this.joue = null;
    const av0 = this.nom; this.nom = nom; this.el.dataset.ecran = nom; if (av0) this.glisseSoie(); this.ferme(); this.teinte(); this.sig?.fin(); this.sig = null; $$(".vol", this.el).forEach((x) => x.remove());
    const onglet = ONGLETS.some((o) => o && o[0] === nom);
    const ac = ACTION[nom];
    this.corps.innerHTML = ECRANS[nom]() + (ac ? `<button class="plus" data-a="${ac[2]}" aria-label="${ac[1]}">${ic(ac[0])}</button>` : "") + (onglet ? `<nav class="onglets">${ONGLETS.map((o) => `<button data-va="${o[0]}" ${o[0] === nom ? 'aria-current="page"' : ""}>${ic(o[0] === nom ? o[1] + "!" : o[1])}${o[2]}</button>`).join("")}<i class="filet"></i></nav>` : "");
    if (de) { $(".ecran", this.el).classList.add("fondu"); this.vole(de, $(nom === "appel" ? ".voixrond .av" : ".ctete .av", this.el)); }
    if (retour) $(".ecran", this.el).classList.add("retour");
    const k = ONGLETS.findIndex((o) => o[0] === nom), n = $(".onglets", this.el); if (n) { const w = 100 / 4; n.style.setProperty("--x", (this.ong ?? k) * w + "%"); n.offsetWidth; n.classList.toggle("vers", k > (this.ong ?? k)); n.style.setProperty("--x", k * w + "%"); this.ong = k; }
    if (nom === "ouverture") { const o = $(".ouv", this.el); this.sig = signature($("canvas", o), $(".rideau", o), () => o.remove()); }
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
        const o = $(".ouv", this.el); if (o.classList.contains("scan")) return; o.classList.add("scan"); this.sig.scan();
        this.plus(() => { o.classList.replace("scan", "ok"); $(".ouvrir span", o).innerHTML = ic("check"); }, 620);
        this.plus(() => { const s = this.sig; this.sig = null; this.el.append(o); this.va("discussions"); $(".nappe", this.el).style.animation = "none"; o.classList.add("part"); s.part(); }, 840);
      },
      nouveau: () => this.feuille(`<h2>Nouveau</h2><div class="tuiles">${this.tuiles([["chat-circle-dots!", "Discussion"], ["users-three", "Groupe"], ["qr-code", "Scanner"]])}</div>`),
      ajoutc: () => this.feuille(`<h2>Ajouter un contact</h2><div class="tuiles">${this.tuiles([["qr-code", "Scanner"], ["magnifying-glass", "Nom de compte"], ["link", "Mon lien"]])}</div>`),
      fiche: () => this.feuille(`<div class="fiche">${av("lina")}<h2>Lina${ic("seal-check!")}<small>@lina</small></h2></div><h3>Thème de cette discussion</h3><div class="vignettes rang" role="radiogroup" aria-label="Thème de cette discussion"><button role="radio" aria-checked="${!this.conv}" data-a="themec" data-t=""><span class="vi" data-teint="${themeApp}" style="background-image:url(${fond(themeApp, nuitOn())})"><i></i><i></i><i></i><em>${ic("check")}</em></span>Celui de l'app</button>${vignettes(this.conv, "themec")}</div><button class="ligne" role="switch" aria-checked="${!!this.deux}" data-a="deux"><span>Le même chez Lina</span><i class="int"></i></button>`),
      theme: () => { themeApp = b.dataset.t; this.coche(b); apps.forEach((x) => x.teinte()); },
      themec: () => { this.conv = b.dataset.t || null; this.coche(b); this.teinte(); },
      deux: () => { this.deux = !this.deux; b.setAttribute("aria-checked", this.deux); if (this.deux) this.dit("Lina pourra accepter ou garder le sien"); },
      enligne: () => { enLigne = !enLigne; b.setAttribute("aria-checked", enLigne); apps.forEach((x) => { const q = $(".ctete .qui small", x.el); if (q) q.hidden = !enLigne; }); if (!enLigne) this.dit("Tu ne vois plus non plus quand les autres sont en ligne"); },
      reac: () => { const x = this.cible; this.ferme(); this.reagit(x, b.dataset.e); },
      repondre: () => { const x = this.cible; this.ferme(); this.repond(x); },
      infonom: () => this.feuille(`<h2>Deux noms</h2><dl><dt>Nom affiché</dt><dd>Celui que tes contacts voient. Tu le changes quand tu veux ; il reste chiffré.</dd><dt>Nom de compte</dt><dd>Unique. C'est lui qu'on cherche pour te trouver.</dd></dl>`),
      sansrep: () => $(".cite", this.el)?.remove(),
      demandes: () => this.feuille(`<h2>Demandes de contact</h2>${demandes.map(([k, n]) => `<div class="dem" data-k="${k}">${av(k)}<span class="m"><b>${n}</b><span>@${k}</span></span><button class="rond non" data-a="refuse" aria-label="Refuser ${n}">${ic("x")}</button><button class="rond oui" data-a="accepte" aria-label="Accepter ${n}">${ic("check")}</button></div>`).join("") || `<p class="vide">Aucune demande</p>`}`),
      accepte: () => this.repondDemande(b, true), refuse: () => this.repondDemande(b, false),
      annule: () => { demandes = this.avantDem; $(".dit", this.el)?.remove(); this.compte(); if ($(".feuille h2", this.el)) $("[data-a=demandes]", this.el)?.click(); },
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
  repondDemande(b, oui) {
    const l = b.closest(".dem"), k = l.dataset.k, n = $("b", $(".m", l)).textContent; this.avantDem = demandes; demandes = demandes.filter((d) => d[0] !== k);
    l.classList.add(oui ? "oui" : "non"); l.style.height = l.offsetHeight + "px"; this.plus(() => { l.style.height = 0; l.style.opacity = 0; }, oui ? 380 : 60); this.plus(() => { l.remove(); if (!demandes.length) this.ferme(); }, oui ? 680 : 360);
    this.compte(); this.dit(oui ? `${n} est dans tes contacts` : "Demande refusée", !oui);
  }
  compte() { const q = $(".tete .past", this.el); if (q) { q.hidden = !demandes.length; q.textContent = demandes.length; } }
  coche(b) { $$("[role=radio]", b.parentNode).forEach((x) => x.setAttribute("aria-checked", x === b)); }
  dit(t, retour) { $(".dit", this.el)?.remove(); this.el.insertAdjacentHTML("beforeend", `<div class="dit" role="status">${t}${retour ? `<button data-a="annule">Annuler</button>` : ""}</div>`); const d = $(".dit", this.el); setTimeout(() => d.remove(), retour ? 5000 : 3200); }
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
  // Un message qui s'en va s'effile : ses fils se séparent et partent l'un après l'autre.
  efface(b) {
    if (!b?.isConnected) return; const p = $(".peau", b), H = p.offsetHeight, n = Math.ceil(H / 3), calme = matchMedia("(prefers-reduced-motion:reduce)").matches;
    if (!calme) for (let i = 0; i < n; i++) { const f = p.cloneNode(true), g = Math.abs(Math.sin(i * 12.98) * 43758.5) % 1; f.classList.add("brin"); f.style.cssText = `width:${p.offsetWidth}px;clip-path:inset(${i * 3}px 0 ${Math.max(0, H - i * 3 - 3)}px 0);transform-origin:100% ${i * 3 + 1.5}px`; b.append(f); f.animate([{ transform: "none", opacity: 1 }, { transform: `translateX(${8 + g * 14}px) scaleY(.45)`, opacity: .9, offset: .35 }, { transform: `translate(${130 + g * 150}px,${(g - .5) * 26}px) scale(.5,.12)`, opacity: 0 }], { duration: 620 + g * 260, delay: g * 220, easing: "cubic-bezier(.5,0,.75,.6)", fill: "both" }); }
    p.style.visibility = "hidden"; $(".reaction", b)?.remove(); this.plus(() => { b.style.height = b.offsetHeight + "px"; b.offsetHeight; b.classList.add("plie"); b.style.height = 0; }, calme ? 0 : 900); this.plus(() => b.remove(), calme ? 320 : 1230);
  }
  bouton() { const i = $(".champ input", this.el), f = $(".saisie .fort", this.el), t = !!i.value.trim(); if ((f.dataset.a === "envoie") === t) return; f.dataset.a = t ? "envoie" : "micro"; f.innerHTML = ic(t ? "paper-plane-right!" : "microphone!"); f.setAttribute("aria-label", t ? "Envoyer" : "Message vocal"); }
  ajoute(corps) {
    const f = $(".fil", this.el), q = $(".cite .citation", this.el); if (q) { corps = q.outerHTML + corps; $(".cite", this.el).remove(); }
    f.insertAdjacentHTML("beforeend", bulle(1, corps, "18:07", { e: "envoye" }));
    f.scrollTo({ top: f.scrollHeight, behavior: "smooth" }); const nb = f.lastElementChild; nb.classList.add("part"); const p = $(".pied", nb), x = (e) => { $(".co", p).outerHTML = coche(e); };
    this.plus(() => x("recu"), 900); this.plus(() => x("lu"), 2300);
  }
  envoie() { const i = $(".champ input", this.el), t = i.value.trim(); if (!t) return; const s = document.createElement("span"); s.textContent = t; i.value = ""; this.bouton(); this.ajoute(s.outerHTML); }
  micro() {
    const s = $(".saisie", this.el), t0 = performance.now(); this.avant = s.innerHTML;
    s.innerHTML = `<button class="rond" data-a="stop" aria-label="Annuler">${ic("trash")}</button><div class="enreg"><time>0:00</time>${onde(26, 3)}</div><button class="rond fort" data-a="stop" data-ok="1" aria-label="Envoyer">${ic("paper-plane-right!")}</button>`;
    const tr = $$(".onde path", s), niv = Array(40).fill(.06); let der = 0;
    const tic = (t) => { this.raf = requestAnimationFrame(tic); if (t - der < 70) return; der = t; niv.shift(); niv.push(voix(t)); const d = trace(niv.map((x, i) => x * Math.min(1, (39 - i) / 4 + .15))); tr.forEach((x) => x.setAttribute("d", d)); $("time", s).textContent = "0:" + String(Math.floor((t - t0) / 1000)).padStart(2, "0"); };
    this.raf = requestAnimationFrame(tic); $("[data-ok]", s).onclick = (e) => { e.stopPropagation(); this.stop(); this.ajoute(`<div class="voc"><button data-a="ecoute" aria-label="Écouter">${ic("play!")}</button>${onde(30, 5)}</div>`); };
  }
  stop() { cancelAnimationFrame(this.raf); $(".saisie", this.el).innerHTML = this.avant; }
  ecoute(b) {
    const o = $(".onde", b.parentNode), lu = $(".lu", o), tr = $$("path", o), h0 = o.dataset.h.split(",").map(Number); if (this.joue === b) { this.joue = null; b.innerHTML = ic("play!"); return; }
    if (this.joue) this.joue.innerHTML = ic("play!"); this.joue = b; b.innerHTML = ic("pause!"); let p = 0, av = performance.now();
    const tic = (t) => {
      const v = parseFloat(($(".vit", b.parentNode)?.textContent || "1").replace(",", ".")); p += (t - av) / 9000 * v; av = t; const tete = p * h0.length, fini = p >= 1 || this.joue !== b;
      lu.style.clipPath = `inset(0 ${fini ? 100 : 100 - p * 100}% 0 0)`; const d = trace(fini ? h0 : h0.map((h, i) => Math.min(1, h * (1 + Math.max(0, 1 - Math.abs(i - tete) / 4) * (voix(t + i * 60) - .2))))); tr.forEach((x) => x.setAttribute("d", d));
      if (!fini) requestAnimationFrame(tic); else if (this.joue === b) { this.joue = null; b.innerHTML = ic("play!"); }
    }; requestAnimationFrame(tic);
  }
  appel() {
    let s = 134; this.sec = setInterval(() => { s++; $("time", this.el).textContent = `0${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; }, 1000);
    const cv = $(".voixrond canvas", this.el), n = [0, 0, 0]; cv.width = cv.height = 640; const T = Math.PI * 2, pal = nacre(this.el.dataset.teint);
    // La soie entoure la personne et suit sa voix.
    const tic = (t) => { n.forEach((x, i) => (n[i] += (voix(t - i * 110) - x) * .14)); const s = t / 1000; if (window.Soie && cv.offsetWidth) Soie.peins(cv, [0, 1].map((k) => ({ ligne: (u) => { const a = u * T + s * (k ? -.16 : .22), r = .71 + .045 * k + n[k] * .06 * Math.sin(a * 3 + s * 2.2 + k) + .022 * Math.sin(a * 2 - s); return [r * Math.cos(a), r * Math.sin(a), .16 * Math.sin(a * 2 + s + k * 2)]; }, larg: (u) => .05 + .075 * n[k] + .03 * Math.sin(u * T * 2 + s), tors: (u) => u * T + s * .5 + k * 1.6, galbe: .3, fils: 16, pal: [pal[k ? 2 : 0], pal[1], pal[k ? 3 : 2], pal[k ? 2 : 0]], ombre: .3 })), { ech: 320 }); this.raf = requestAnimationFrame(tic); }; this.raf = requestAnimationFrame(tic);
  }
  camera() {
    const e = $(".appel", this.el), b = $("[data-a=camera]", e), on = e.classList.toggle("video"); b.setAttribute("aria-pressed", on);
    if (on) e.insertAdjacentHTML("afterbegin", `<div class="vfond">${portrait("l")}</div><div class="moimeme">${portrait("m")}</div>`); else $$(".vfond,.moimeme", e).forEach((x) => x.remove());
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
function nuit(v) { racine.classList.toggle("nuit", v); const b = $(".choix .nuit"); b.innerHTML = ic(v ? "sun" : "moon"); b.setAttribute("aria-label", v ? "Passer en clair" : "Passer en nuit"); $$("[data-a=nuit]").forEach((x) => x.setAttribute("aria-checked", v)); apps.forEach((x) => x.teinte(true)); }
$(".choix .nuit").onclick = () => nuit(!racine.classList.contains("nuit"));
nuit(false);
document.fonts.ready.then(() => $$(".fil .b").forEach(encoche));
