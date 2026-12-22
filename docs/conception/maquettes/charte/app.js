const $ = (s, e = document) => e.querySelector(s), $$ = (s, e = document) => [...e.querySelectorAll(s)];
const racine = document.documentElement;
const ic = (n) => `<svg class="ic" viewBox="0 0 256 256" aria-hidden="true">${ICONES[n]}</svg>`;
const coche = (e) => `<svg class="co ${e === "lu" ? "lu" : ""}" viewBox="0 0 19 12" role="img" aria-label="${{ envoye: "Envoyé", recu: "Reçu", lu: "Lu" }[e]}">${e === "envoye" ? '<path d="m5 6.4 3.4 3.4L15 2.4"/>' : '<path d="m1.2 6.4 3.4 3.4 6.6-7.4M9 9.5l.4.3L17 2.4"/>'}</svg>`;
const TEINTE = { lina: "#FFD9DF", max: "#CFE0FF", awa: "#FFE7B5", noe: "#C9F0E7", sarah: "#E2D8FB", papa: "#D6EFCB", moi: "#BDE6E6", ines: "#FFD6C2" };
const av = (k, c = "") => k === "famille" ? `<span class="av grp ${c}"><img src="${AVATARS.papa}" alt=""><img src="${AVATARS.ines}" alt=""></span>`
  : k === "notes" ? `<span class="av note ${c}">${ic("note-pencil")}</span>` : `<span class="av ${c}" style="background:${TEINTE[k]}"><img src="${AVATARS[k]}" alt=""></span>`;
const logo = LOGO.replace(/<path d="([^"]+)"/g, "<path d=\"$1\"");
const signe = (() => { const g = LOGO.match(/<path stroke-linecap="round" d="([^"]+)"/)[1]; const p = [...LOGO.matchAll(/<path d="([^"]+)" fill-opacity="([^"]+)"/g)];
  return `<g><path fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" d="${g}"/>${p.map((m) => `<path fill="currentColor" d="${m[1]}" fill-opacity="${m[2]}"/>`).join("")}</g>`; })();
const BARRE = `<div class="etat" aria-hidden="true"><span>18:06</span><svg viewBox="0 0 66 13"><path d="M0 9h3v4H0zM5 6h3v7H5zM10 3h3v10h-3zM15 0h3v13h-3zM24 4.4a10 10 0 0 1 14 0l-1.6 1.7a7.6 7.6 0 0 0-10.8 0zM27.300 7.700a5.300 5.300 0 0 1 7.400 0L31 11.600z"/><rect x="43" y=".5" width="20" height="12" rx="3.500" fill="none" stroke="currentColor" opacity=".5"/><rect x="45" y="2.500" width="14" height="8" rx="1.800"/></svg></div>`;

const scene = `<svg class="vue" viewBox="0 0 232 164" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Photo : coucher de soleil sur un lac"><defs><linearGradient id="ci" x2="0" y2="1"><stop stop-color="#6FA8DC"/><stop offset=".6" stop-color="#FFD3A8"/></linearGradient></defs><path fill="url(#ci)" d="M0 0h232v164H0z"/><circle cx="158" cy="74" r="19" fill="#FFF3D6"/><path fill="#5E7FA8" d="m0 92 44-38 30 25 34-41 46 48 28-20 50 30v20H0z"/><path fill="#3C5F86" d="M0 104h232v60H0z"/><path fill="#FFDDB5" opacity=".7" d="M134 110h48v3h-48zM142 120h32v3h-32zM128 131h60v3h-60zM146 142h26v3h-26z"/><path fill="#20364F" d="M0 164v-34l9-24 9 20 8-32 11 34 7-18 12 26 14 28zM232 164v-30l-9-26-9 24-9-16-12 28-10 20z"/></svg>`;

const rangees = [
  ["lina", "Lina", 1, `${ic("microphone!")}<span>Message vocal, 0:14</span>`, "18:06", 2],
  ["famille", "Famille", 0, "<span>Papa : on mange à 20 h</span>", "17:48", 5, "", 1],
  ["max", "Max_34", 1, `${coche("lu")}<span>Le dossier est parti</span>`, "16:20", 0, "", 1],
  ["awa", "Awa", 0, `${ic("camera")}<span>Photo à vue unique</span>`, "Hier", "sab"],
  ["noe", "Noé.R", 0, `${coche("recu")}<span>On se voit demain ?</span>`, "Hier", 0],
  ["sarah", "Sarah", 1, `${coche("envoye")}<span>Je t'envoie l'adresse</span>`, "Hier", 0],
  ["notes", "Notes pour moi", 0, "<span>Code du garage</span>", "Lun.", 0],
  ["ines", "Inès", 0, "<span>Merci beaucoup !</span>", "Lun.", 0],
];
const rangee = ([k, n, v, t, h, nb, c = "", epi]) => `<button class="li ${nb > 0 ? "nl" : ""} ${epi || k === "lina" ? "epi" : ""}" data-va="${k === "lina" ? "conversation" : ""}">${av(k, c)}<span class="m"><b>${n}${v ? ic("seal-check!") : ""}</b><span>${t}</span></span><span class="f">${h}${nb === "sab" ? `<span class="sab">${ic("hourglass-medium!")}5 j</span>` : nb ? `<span class="past">${nb}</span>` : ""}</span></button>`;

const hauteurs = (n, g) => Array.from({ length: n }, (_, i) => (0.2 + 0.8 * Math.abs(Math.sin(i * 1.7 + g) * Math.cos(i * 0.63 + g * 2))).toFixed(2));
const onde = (n, g) => `<div class="onde">${hauteurs(n, g).map((h) => `<i style="--h:${h}" data-h="${h}"></i>`).join("")}</div>`;
const reste = (s) => `<svg class="reste" viewBox="0 0 16 16" style="--duree:${s}s"><circle class="t" cx="8" cy="8" r="6"/><circle class="v" cx="8" cy="8" r="6"/></svg>`;
const bulle = (moi, corps, h, o = {}) => `<div class="b ${moi ? "moi" : ""} ${o.c || ""}" ${o.id ? `data-id="${o.id}"` : ""}>${corps}<div class="pied">${o.r ? reste(o.r) : ""}${h}${moi ? coche(o.e || "lu") : ""}</div>${o.reac ? `<span class="reaction">${o.reac}</span>` : ""}</div>`;

const codeQR = () => { const { n, d } = QR; let s = ""; const c = n / 2;
  const oeil = (x, y) => (x < 7 && y < 7) || (x > n - 8 && y < 7) || (x < 7 && y > n - 8);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (d[y * n + x] === "1" && !oeil(x, y) && Math.hypot(x + .5 - c, y + .5 - c) > n * .165) s += `<circle cx="${x + .5}" cy="${y + .5}" r=".46"/>`;
  for (const [x, y] of [[0, 0], [n - 7, 0], [0, n - 7]]) s += `<path fill-rule="evenodd" d="M${x + 2} ${y}h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2zm0 1a1 1 0 0 0-1 1v3a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-3a1 1 0 0 0-1-1z"/><rect x="${x + 2}" y="${y + 2}" width="3" height="3" rx=".9"/>`;
  return `<svg class="code" viewBox="0 0 ${n} ${n}" role="img" aria-label="QR code avec le logo de Shhgone" style="color:#16181d" fill="currentColor">${s}<g transform="translate(${c - 3.35} ${c + 4.0}) scale(.26)">${signe}</g></svg>`; };

const ECRANS = {
  ouverture: () => `<div class="ouv ecran"><div>${logo}<p>Vos messages ne restent pas.</p></div><button class="ouvrir" data-a="ouvrir"><span>${ic("user-focus")}</span><b>Ouvrir avec Face ID</b></button></div>`,
  discussions: () => `<div class="ecran"><div class="tete"><h1>Discussions</h1><button class="rond" aria-label="2 demandes de contact" data-a="demandes">${ic("bell")}<span class="past">2</span></button></div><div class="cherche">${ic("magnifying-glass")}Rechercher</div>
    <div class="defile"><div class="pins">${[["lina", "Lina", 2, ""], ["famille", "Famille", 5, ""], ["max", "Max_34", 0, ""], ["awa", "Awa", 0, ""]].map(([k, n, p, c]) => `<button data-va="${k === "lina" ? "conversation" : ""}">${av(k, c)}${n}${p ? `<span class="past">${p}</span>` : ""}</button>`).join("")}</div><div class="liste">${rangees.map(rangee).join("")}</div></div></div>`,
  appels: () => `<div class="ecran"><div class="tete"><h1>Appels</h1></div><div class="defile"><div class="liste">${[["lina", "Lina", "phone-incoming", "Entrant, 12 min", "18:20", "phone"], ["max", "Max_34", "phone-outgoing", "Sortant, 3 min", "14:05", "video-camera"], ["sarah", "Sarah", "phone-x", "Manqué", "Hier", "phone"], ["famille", "Famille", "users-three", "Groupe, 41 min", "Dim.", "video-camera"], ["noe", "Noé.R", "phone-incoming", "Entrant, 8 min", "Sam.", "phone"]].map(([k, n, i, t, h, b]) => `<button class="li" data-va="appel">${av(k)}<span class="m"><b>${n}</b><span>${ic(i)}<span>${t}, ${h}</span></span></span><span class="rond" style="color:var(--action)">${ic(b)}</span></button>`).join("")}</div></div></div>`,
  contacts: () => `<div class="ecran"><div class="tete"><h1>Contacts</h1></div><div class="defile"><div class="qr">${codeQR()}<div><b>Hugo.M</b><p>À scanner pour devenir contacts.</p><button class="pil">Scanner</button></div></div><div class="liste">${[["awa", "Awa"], ["ines", "Inès"], ["lina", "Lina", 1], ["max", "Max_34", 1], ["noe", "Noé.R"], ["sarah", "Sarah", 1]].map(([k, n, v]) => `<button class="li">${av(k)}<span class="m"><b>${n}${v ? ic("seal-check!") : ""}</b>${v ? "<span>Vérifié en personne</span>" : ""}</span></button>`).join("")}</div></div></div>`,
  reglages: () => { const i = (ico, t, on, a = "") => `<button role="switch" aria-checked="${on}" data-a="${a || "bascule"}">${ic(ico)}<span>${t}</span><i class="int"></i></button>`, l = (ico, t, v) => `<button>${ic(ico)}<span>${t}</span><small>${v}</small>${ic("caret-right")}</button>`;
    return `<div class="ecran"><div class="tete"><h1>Réglages</h1></div><div class="defile bas"><div class="gr"><button>${av("moi")}<span><b>Hugo.M</b><br><small>Visible par mes contacts</small></span>${ic("caret-right")}</button></div>
    <div class="gr">${i("eye-slash", "Mode strict", false)}${l("magnifying-glass", "Me trouver", "Par pseudo")}${i("eye", "Dernière connexion", true)}${i("shield-check", "Masquer mon IP en appel", true)}</div>
    <div class="gr">${i("moon", "Thème nuit", racine.classList.contains("nuit"), "nuit")}${l("paint-brush", "Fond des discussions", "")}</div>
    <div class="gr">${l("user-focus", "Verrou de l'app", "Face ID")}${l("lifebuoy", "Clé de récupération", "")}</div></div></div>`; },
  conversation: () => `<div class="ecran"><div class="ctete"><button class="rond" data-va="discussions" data-r="1" aria-label="Retour">${ic("caret-left")}</button><button class="qui">${av("lina", "")}<span><b>Lina${ic("seal-check!")}</b><small>En ligne à 18:06</small></span></button><button class="rond" data-va="appel" aria-label="Appel vocal">${ic("phone!")}</button><button class="rond" data-va="appel" data-video="1" aria-label="Appel vidéo">${ic("video-camera!")}</button></div>
    <div class="fil"><span class="jour">Aujourd'hui</span>
    ${bulle(0, "Tu arrives vers quelle heure ce soir ?", "18:01")}${bulle(1, "Vers 20 h, je prends le dessert", "18:02")}
    ${bulle(1, scene, "18:02", { c: "photo reac", reac: "❤️" })}
    ${bulle(0, `<div class="voc"><button data-a="ecoute" aria-label="Écouter">${ic("play!")}</button>${onde(30, 1)}<button class="vit" data-a="vitesse">1×</button></div>`, "18:05")}
    ${bulle(0, "Le code de la porte : 4817", "18:06", { id: "secret", r: 5 })}</div>
    <div class="saisie"><button class="rond" data-a="joindre" aria-label="Joindre">${ic("plus")}</button><label class="champ"><input placeholder="Message" aria-label="Message" enterkeyhint="send"><button class="rond" data-a="photo" aria-label="Appareil photo">${ic("camera")}</button></label><button class="rond fort" data-a="micro" aria-label="Message vocal">${ic("microphone!")}</button></div></div>`,
  appel: () => { const t = (i, n, a, p) => `<button data-a="${a}" ${p === undefined ? "" : `aria-pressed="${p}"`}><span>${ic(i)}</span>${n}</button>`;
    return `<div class="ecran appel"><h1>Lina${ic("seal-check!")}</h1><p class="chrono">${ic("lock-simple!")}<time>02:14</time></p><div class="voixrond"><i style="--g:1.35"></i><i style="--g:.9"></i><i style="--g:.5"></i>${av("lina")}</div>
    <div class="touches">${t("speaker-high!", "Haut-parleur", "touche", false)}${t("microphone!", "Micro", "coupe", false)}${t("video-camera!", "Caméra", "camera", false)}${t("user-plus", "Ajouter", "")}<button class="fin" data-va="conversation" data-r="1" aria-label="Raccrocher"><span>${ic("phone-x!")}Raccrocher</span></button></div></div>`; },
};
const ONGLETS = [["appels", "phone", "Appels"], ["discussions", "chat-circle-dots", "Discussions"], 0, ["contacts", "users", "Contacts"], ["reglages", "gear-six", "Réglages"]];

class App {
  constructor(hote, depart, fige) {
    this.fige = fige; this.minuteries = [];
    hote.innerHTML = `<div class="app"><div class="fondec"></div>${BARRE}<div class="corps" style="display:contents"></div></div>`;
    this.el = $(".app", hote); this.corps = $(".corps", hote);
    this.el.addEventListener("click", (e) => this.clic(e));
    this.el.addEventListener("contextmenu", (e) => { const b = e.target.closest(".b"); if (b) { e.preventDefault(); this.menu(b); } });
    this.el.addEventListener("pointerdown", (e) => { const b = e.target.closest(".b"); clearTimeout(this.appui); if (b && !e.target.closest("button")) this.appui = setTimeout(() => this.menu(b), 420); });
    for (const n of ["pointerup", "pointermove", "pointercancel"]) this.el.addEventListener(n, (e) => { if (n !== "pointermove" || Math.abs(e.movementY) > 3) clearTimeout(this.appui); });
    this.el.addEventListener("input", () => this.bouton());
    this.el.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches("input")) this.envoie(); });
    this.fondNeuf(); this.va(depart);
  }
  plus(f, ms) { this.minuteries.push(setTimeout(f, ms)); }
  fondNeuf() { $(".fondec", this.el).innerHTML = fond(racine.dataset.charte); }
  va(nom, { retour, video } = {}) {
    this.minuteries.forEach(clearTimeout); this.minuteries = []; cancelAnimationFrame(this.raf); clearInterval(this.sec); this.joue = null;
    this.nom = nom; this.el.dataset.ecran = nom;
    const onglet = ONGLETS.some((o) => o && o[0] === nom);
    this.corps.innerHTML = ECRANS[nom]() + (onglet ? `<nav class="onglets">${ONGLETS.map((o) => o ? `<button data-va="${o[0]}" ${o[0] === nom ? 'aria-current="page"' : ""}>${ic(o[0] === nom ? o[1] + "!" : o[1])}${o[2]}</button>` : `<button class="plus" data-a="nouveau" aria-label="Nouvelle discussion">${ic("plus")}</button>`).join("")}</nav>` : "");
    if (retour) $(".ecran", this.el).classList.add("retour");
    $(".fondec", this.el).classList.toggle("anime", nom === "ouverture" || nom === "appel");
    if (nom === "ouverture") $$(".logo .pts path", this.el).forEach((p, i) => p.style.setProperty("--k", i));
    if (nom === "conversation") { const f = $(".fil", this.el); f.scrollTop = f.scrollHeight; this.plus(() => this.efface($("[data-id=secret]", this.el)), 5200); }
    if (nom === "appel") { this.appel(); if (video) this.camera(); }
  }
  clic(e) {
    const b = e.target.closest("button"); if (e.target.closest(".voile")) return this.ferme(); if (!b) return;
    if (b.dataset.va) return this.va(b.dataset.va, { retour: b.dataset.r, video: b.dataset.video });
    const a = b.dataset.a; if (!a) return;
    ({
      ouvrir: () => { const o = $(".ouv", this.el); if (o.classList.contains("scan")) return; o.classList.add("scan"); this.plus(() => { o.classList.replace("scan", "ok"); $(".ouvrir span", o).innerHTML = ic("check"); $(".ouvrir b", o).textContent = "Ouvert"; }, 1300); this.plus(() => this.va("discussions"), 2050); },
      nouveau: () => this.feuille(`<h2>Nouveau</h2><div class="tuiles d">${this.tuiles([["chat-circle-dots!", "Discussion"], ["users-three", "Groupe"], ["qr-code", "Scanner"], ["link", "Inviter"]])}</div>`),
      demandes: () => this.feuille(`<h2>Demandes de contact</h2>${[["ines", "Inès", "On s'est vues chez Awa"], ["noe", "Noé.R", "C'est Noé, du travail"]].map(([k, n, t]) => `<div class="li" style="padding:8px 0">${av(k)}<span class="m"><b>${n}</b><span><span>${t}</span></span></span></div><div class="deux" style="margin-bottom:14px"><button data-a="ferme">Refuser</button><button class="p" data-a="ferme">Accepter</button></div>`).join("")}`),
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
  tuiles(l) { return l.map(([i, n], k) => `<button style="--i:${k}" data-a="ferme"><span>${ic(i)}</span>${n}</button>`).join(""); }
  feuille(h) { this.ferme(); this.el.classList.add("ouvert"); this.el.insertAdjacentHTML("beforeend", `<div class="voile"></div><div class="feuille">${h}</div>`); }
  ferme() { this.el.classList.remove("ouvert"); $$(".voile,.feuille,.menu", this.el).forEach((x) => x.remove()); }
  menu(b) {
    this.ferme(); this.cible = b; const z = this.el.getBoundingClientRect(), r = b.getBoundingClientRect(), k = this.el.offsetWidth / z.width, moi = b.classList.contains("moi");
    const l = [["arrow-bend-up-left", "Répondre"], ["push-pin", "Épingler"], ["trash", "Supprimer pour moi", 1], ["trash", "Supprimer pour les deux", 1]];
    this.el.insertAdjacentHTML("beforeend", `<div class="voile" style="background:#0b0d1433"></div><div class="menu" style="--ox:${moi ? "right" : "left"};${moi ? "right" : "left"}:14px;top:${Math.min((r.bottom - z.top) * k + 6, this.el.offsetHeight - 220)}px">${l.map(([i, t, d]) => `<button class="${d ? "d" : ""}" data-a="${d ? "suppr" : "ferme"}">${ic(i)}${t}</button>`).join("")}</div>`);
  }
  efface(b) {
    if (!b?.isConnected) return; b.classList.add("efface");
    this.plus(() => { b.style.height = b.offsetHeight + "px"; b.classList.remove("efface"); b.style.visibility = "hidden"; b.offsetHeight; b.classList.add("plie"); b.style.height = 0; }, 1120); this.plus(() => b.remove(), 1500);
  }
  bouton() { const i = $(".champ input", this.el), f = $(".saisie .fort", this.el), t = !!i.value.trim(); if ((f.dataset.a === "envoie") === t) return; f.dataset.a = t ? "envoie" : "micro"; f.innerHTML = ic(t ? "paper-plane-right!" : "microphone!"); f.setAttribute("aria-label", t ? "Envoyer" : "Message vocal"); }
  ajoute(corps) {
    const f = $(".fil", this.el); f.insertAdjacentHTML("beforeend", bulle(1, corps, new Date().toLocaleTimeString("fr", { hour: "2-digit", minute: "2-digit" }), { e: "envoye" }));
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
const vApp = $(".v-app");
for (const [e, n] of [["ouverture", "Ouvrir l'app"], ["discussions", "Les discussions"], ["conversation", "Une conversation"], ["appel", "Un appel"]]) {
  vApp.insertAdjacentHTML("beforeend", `<div class="poste"><div class="tel"></div><p>${n}</p></div>`);
}
const grand = matchMedia("(min-width:701px)").matches;
$$(".tel", vApp).forEach((t, i) => { if (grand || !i) apps.push(new App(t, ["ouverture", "discussions", "conversation", "appel"][i])); });

const TEXTES = {
  lagon: ["Lagon", "Une eau calme. Le bleu canard rassure sans agresser, l'abricot attire l'œil une seule fois par écran. Bulles pâles, texte foncé : la plus reposante à lire longtemps.", ["Canard", "Abricot", "Écume", "Brume", "Encre"], ["#0B6573", "#F4A259", "#C3E5E9", "#F1F7F8", "#10292F"], "Figtree"],
  pervenche: ["Pervenche", "Franche et joyeuse. Le bleu, couleur préférée du plus grand nombre, réveillé par un jaune soleil. Les points du logo deviennent le fond de l'app.", ["Pervenche", "Soleil", "Voile", "Papier", "Encre"], ["#4354DE", "#FFD84D", "#E9ECFD", "#F6F7FF", "#1A1C3B"], "Bricolage Grotesque et Onest"],
  horizon: ["Horizon", "Un paysage derrière la vitre. L'interface reste blanche et prune, et c'est le fond qui donne la couleur : soleil le jour, lune la nuit.", ["Prune", "Aurore", "Rosée", "Ciel", "Colline"], ["#2B2036", "#FF8F66", "#E4D3EA", "#BFD3F2", "#A97FB4"], "Hanken Grotesk"],
};
const clair = (h) => { const n = parseInt(h.slice(1), 16); return (n >> 16) * .3 + ((n >> 8) & 255) * .59 + (n & 255) * .11 > 150; };
let phoneSite;
function charte() {
  const t = racine.dataset.charte, [n, idee, noms, hex, police] = TEXTES[t];
  $(".v-charte").innerHTML = `<div class="idee"><h2>${n}</h2><p>${idee}</p></div><div class="grille">
    <div class="gx l"><h3>Couleurs</h3><div class="coul">${hex.map((h, i) => `<div style="background:${h};color:${clair(h) ? "#14161c" : "#fff"}"><b>${noms[i]}</b>${h}</div>`).join("")}</div></div>
    <div class="gx"><h3>Écriture</h3><div class="lettres">Shh, 20:47</div><p>${police}. Titres en gras, texte à 16 points et plus.</p></div>
    <div class="gx"><h3>Logo et icône</h3><div class="marque"><span class="appic"><svg viewBox="-1 -36 27 38">${signe}</svg></span>${logo}</div></div>
    <div class="gx"><h3>Où en est un message</h3><div class="etats"><div>${coche("envoye")}Envoyé</div><div>${coche("recu")}Reçu</div><div>${coche("lu")}Lu</div><div>${ic("hourglass-medium!")}Pas encore ouvert, 5 j restants</div></div></div>
    <div class="gx"><h3>Bulles et voix</h3><div class="mini">${bulle(0, `<div class="voc"><button aria-label="Écouter" class="j">${ic("play!")}</button>${onde(26, 1)}</div>`, "18:05")}${bulle(1, "Parfait, à tout à l'heure", "18:06")}</div></div>
    <div class="gx" style="grid-column:1/-1"><h3>Fond : le même partout, plus discret derrière le texte</h3><div class="trois"><div class="fondec anime">${fond(t, 1)}</div><div class="fondec" style="opacity:.55">${fond(t, 1)}</div><div class="fondec" style="opacity:.3">${fond(t, 1)}</div></div></div></div>`;
  const j = $(".v-charte .j"); j.onclick = () => App.prototype.ecoute.call(charteJoue, j);
  $(".v-site").innerHTML = `<div class="site"><div class="fondec anime">${fond(t, grand)}</div><nav>${logo}<a>Confidentialité</a><a>Fonctions</a><a>Aide</a></nav><div class="t"><h2>Vos messages ne restent pas.</h2><p>Lus, puis effacés, chez vous comme chez l'autre. Un pseudo suffit : ni numéro, ni e-mail.</p><span class="bt">Bientôt sur iPhone et Android</span></div><div class="tel"></div></div>`;
  phoneSite = new App($(".v-site .tel"), "conversation");
}
const charteJoue = { joue: null };
function nuit(v) { racine.classList.toggle("nuit", v); $(".choix .nuit").innerHTML = ic(v ? "sun" : "moon"); $(".choix .nuit").setAttribute("aria-label", v ? "Passer en clair" : "Passer en nuit"); $$('[data-a=nuit]').forEach((b) => b.setAttribute("aria-checked", v)); }
function direction(d) { racine.dataset.charte = d; $$("[data-dir]").forEach((b) => b.setAttribute("aria-checked", b.dataset.dir === d)); apps.forEach((a) => a.fondNeuf()); phoneSite?.va("ouverture"); charte(); history.replaceState(null, "", "#" + d); }
function vue(v) { document.body.dataset.vue = v; $$(".vues [data-vue]").forEach((b) => b.setAttribute("aria-checked", b.dataset.vue === v)); scrollTo(0, 0); }
$$("[data-dir]").forEach((b) => (b.onclick = () => direction(b.dataset.dir)));
$$(".vues [data-vue]").forEach((b) => (b.onclick = () => vue(b.dataset.vue)));
$(".choix .nuit").onclick = () => nuit(!racine.classList.contains("nuit"));
nuit(false); vue("app"); direction(TEXTES[location.hash.slice(1)] ? location.hash.slice(1) : "lagon");
