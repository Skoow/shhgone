const $ = (s, e = document) => e.querySelector(s), $$ = (s, e = document) => [...e.querySelectorAll(s)];
const racine = document.documentElement;
// Mouvement : les durées et les courbes de style.css. Figé : mouvement réduit, ou « ?fixe » dans l'adresse (captures, tests).
const T1 = 120, T2 = 200, T3 = 300, VITE = "cubic-bezier(.22,1,.36,1)", FILE = "cubic-bezier(.4,0,1,1)";
if (/[?&]fixe\b/.test(location.search)) racine.classList.add("fixe");
const fige = () => racine.classList.contains("fixe") || matchMedia("(prefers-reduced-motion:reduce)").matches;
// Rien ne saute : après un changement, chaque élément gardé repart de sa place d'avant, les nouveaux apparaissent.
const glisseVers = (liste, change, cle = (e) => e) => {
  if (fige()) return change(); const avant = new Map(liste().map((e) => [cle(e), e.getBoundingClientRect()])); change();
  const l = liste().map((e) => [e, avant.get(cle(e)), e.getBoundingClientRect()]), k = l[0] ? l[0][0].offsetWidth / l[0][2].width || 1 : 1;
  for (const [e, a, r] of l) { if (!a) { if (avant.size) e.animate([{ opacity: 0 }, {}], { duration: T2 }); continue; } const x = (a.left - r.left) * k, y = (a.top - r.top) * k; const loin = Math.abs(y) > e.offsetHeight * 1.5; // une ligne qui en saute plusieurs ne se montre qu'en arrivant, pour ne pas passer sur les autres
    if (Math.abs(x) > .5 || Math.abs(y) > .5) e.animate([{ transform: `translate(${x}px,${y}px)`, opacity: +!loin }, { opacity: +!loin, offset: .3 }, { transform: "none", opacity: 1 }], { duration: T3, easing: VITE }); }
};
// Un changement qui repeint tout (jour ou nuit, thème) : fondu de la page par le navigateur quand il sait le faire, sinon tout de suite.
const fondu = (f) => { if (document.startViewTransition && !fige()) document.startViewTransition(f); else f(); };
const ic = (n) => `<svg class="ic" data-i="${n}" viewBox="0 0 256 256" aria-hidden="true">${ICONES[n]}</svg>`;
// Personne que j'ai confirmée moi-même : bouclier bleu sur sa photo ; rouge une fois perdu.
const PERDU = new Set(), OSES = new Set(), JETABLES = new Set(["ines24", "marie_d"]), JET = `<i class="jett">Jetable</i>`,
  // Le bouclier : bleu avec une coche, je l'ai reconnue ; rouge avec « ! », à reconfirmer ; rien, jamais confirmée. Au coin de la photo, ou après le nom s'il n'y a pas de photo.
  bouclier = (q) => { const p = PERDU.has(q); return VERIF.has(q) || p ? `<i class="bcl ${p ? "perdu" : ""}" aria-label="${p ? "Identité à revérifier" : "Identité vérifiée"}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.6 20.6 4.8v6.4c0 5.5-3.6 9.3-8.6 11.2-5-1.9-8.6-5.7-8.6-11.2V4.8z"/><path d="${p ? "M12 7v5.4M12 16.2v.1" : "m8 11.9 2.9 2.9 5.2-5.6"}"/></svg></i>` : ""; },
  avs = (q) => `<span class="avs">${av(q)}${bouclier(q)}</span>`;
// Envoyé, reçu, vu, et pour un message protégé seulement : ouvert (troisième coche, verte).
// Des coches entières, côte à côte ; à trois, un dégradé du bleu au vert.
const TRAIT = (x) => `<path d="m${x} 6.6 2.900 3.200 5.500-7.400"/>`;
// Trois coches : les deux de « Vu », puis une troisième de la même couleur, plus claire.
const troisCoches = () => `${TRAIT(1.2)}${TRAIT(10.2)}<g class="claire">${TRAIT(19.2)}</g>`;
const coche = (e) => e === "attente" ? `<svg class="co" viewBox="0 0 20 12" role="img" aria-label="Pas encore envoyé"><circle cx="9.500" cy="6" r="5"/><path d="M9.500 3v3.200l2 1.200"/></svg>` : e === "ouvert" ? `<svg class="co lu trois" viewBox="0 0 29 12" role="img" aria-label="Vu et ouvert">${troisCoches()}</svg>` : `<svg class="co ${{ lu: "lu", envoye: "une" }[e] || ""}" viewBox="${e === "envoye" ? "9 0 11 12" : "0 0 20 12"}" role="img" aria-label="${{ envoye: "Envoyé", recu: "Reçu", lu: "Vu" }[e]}">${e === "envoye" ? "" : TRAIT(1.2)}${TRAIT(10.2)}</svg>`;
const TEINTE = { lina: 62, max: 255, awa: 340, noe: 165, sarah: 312, moi: 212, papa: 140, ines24: 195, karim7: 280, leo_v: 45 }, NOMS = { lina: "Lina", leo_v: "Léo", max: "Max", awa: "Awa", noe: "Noé", sarah: "Sarah", moi: "Hugo", papa: "Papa", famille: "Famille", lac: "Week-end au lac", rando: "Rando", club: "Club photo", sorties: "Sorties nature", notes: "Notes pour moi", ines24: "Inès", karim7: "Karim" };
const GROUPES = { famille: { inv: true, m: ["moi", "papa", "max", "sarah"], a: ["moi"], d: [["marie_d", "Par le lien"], ["marius", "Retiré le 2 décembre"]] },
  rando: { inv: true, m: ["lina", "awa", "max"], a: ["lina"], d: [] },
  lac: { inv: true, m: ["moi", "lina", "noe", "awa", "ines24"], a: ["moi"], d: [], vie: 2, fin: Date.now() + 1.9 * 864e5 }, club: { m: ["sarah", "max", "awa", "lina", "noe", "moi"], a: ["sarah"], d: [], canal: 1 },
  sorties: { m: ["moi", "lina", "awa", "noe", "sarah"], a: ["moi"], d: [["karim7", "Par le lien"], ["ines24", "Par le lien"]], canal: 1 } };
// Un groupe à durée de vie s'efface chez tous à la fin ; l'anneau autour de son image montre ce qui lui reste.
const VIES = [["Toujours"], ["1 jour", 1], ["3 jours", 3], ["7 jours", 7], ["30 jours", 30]];
// Un compte à rebours vivant : l'élément porte sa fin (data-rebours). Une seule écriture partout : 5 h 42, 59 min, 45 s.
// Une durée s'écrit partout pareil : « 42 s », « 12 min », « 5 h 42 », puis « 2 jours » à partir d'un jour.
const rebours = (s) => { s = Math.max(0, Math.round(s)); const m = (s / 60 | 0) % 60, j = Math.ceil(s / 86400); return s < 60 ? `${s} s` : s < 3600 ? `${m} min` : s < 86400 ? `${s / 3600 | 0} h${m ? " " + String(m).padStart(2, "0") : ""}` : `${j} jour${j > 1 ? "s" : ""}`; };
const decompte = () => $$("[data-rebours]").forEach((e) => { e.textContent = rebours((e.dataset.rebours - Date.now()) / 1000); }); setInterval(decompte, 1000);
// Tout ce qui finit se montre pareil : un bouton en bas de la bulle, son mot seul au centre, son contour qui se vide comme celui de l'heure ;
// le temps qui reste s'écrit sous le bouton, à gauche, en face de l'heure du message.
const resteT = (fin) => rebours((fin - Date.now()) / 1000);
const encore = (fin, t = "Encore") => `<small class="rst">${t} <em data-rebours="${fin}">${resteT(fin)}</em></small>`;
const tempo = (t, a, fin, duree, i = "") => `<button class="dansb tempo" data-a="${a}" style="--duree:${duree}s;--deja:${Math.round((fin - Date.now()) / 1000 - duree)}s">${ANNEAU}<span>${i && ic(i)}${t}</span></button>${encore(fin)}`;
// Le temps qui reste, le même partout : une pastille à droite, dont le contour se vide (message, épingle, groupe, identité).
const dans = (fin, d) => `<span class="tps" style="--duree:${d}s;--deja:${Math.round((fin - Date.now()) / 1000 - d)}s"><em data-rebours="${fin}">${resteT(fin)}</em>${ANNEAU}</span>`;
const tempsGr = (g) => g?.fin ? `<span class="finit"> ${resteT(g.fin)}</span>` : "";
// Le trait du temps : groupe temporaire, identité jetable. Il se vide, puis passe au rouge vers la fin.
const anneau = (p) => `<svg class="${p < .15 ? "bout" : ""}" viewBox="0 0 52 52" aria-hidden="true"><rect x="1.500" y="1.500" width="49" height="49" rx="17"/><rect x="1.500" y="1.500" width="49" height="49" rx="17" pathLength="1" stroke-dasharray="${p.toFixed(3)} 1"/></svg>`;
// Identité jetable : le trait et son logo, de la même couleur. Chez l'autre, toujours entier : la date de fin n'est jamais dite.
const jeton = (p = 1, reste) => anneau(p) + `<i class="jl ${reste ? "jr" : ""}" role="img" aria-label="Identité jetable">${reste || ic("clock-countdown")}</i>`;
const directs = new Map([["sarah", 2], ["papa", 1]]); // position en direct : 1 = je partage la mienne, 2 = la personne partage la sienne, 3 = les deux
// Dans un canal, un membre ne voit que les administrateurs (D42-256) ; le nombre de membres, lui, se voit.
const seVoient = (g) => g.canal && !g.a.includes("moi") ? g.m.filter((k) => k === "moi" || g.a.includes(k)) : g.m;
const av = (k, c = "") => GROUPES[k] ? `<span class="av grp ${GROUPES[k].fin ? "vie" : ""} ${c}">${GROUPES[k].fin ? anneau(Math.max(0, Math.min(1, (GROUPES[k].fin - Date.now()) / (VIES[GROUPES[k].vie][1] * 864e5)))) : ""}<span class="ens">${[...seVoient(GROUPES[k])].sort((a, b) => (a === "moi") - (b === "moi")).slice(0, 2).map((m) => av(m)).join("")}</span></span>`
  : k === "notes" ? `<span class="av note ${c}">${ic("notebook")}</span>` : `<span class="av ${directs.get(k) & 2 ? "direct" : ""} ${JETABLES.has(k) ? "jet" : ""} ${c}"><img src="${k === "moi" && photoMoi || trameDe(k, TEINTE[k])}" alt="">${k === "moi" && photoMoi ? "" : `<b>${NOMS[k][0]}</b>`}${JETABLES.has(k) ? jeton() : ""}</span>`;
// Ma photo, une fois cadrée.
let photoMoi = "";
const COMPTE = { lina: "lina", max: "max34", awa: "awa", noe: "noer", papa: "papa_h", sarah: "sarahb", moi: "hugom" };
const nommes = (x) => [...new Set([x.l, x.m].filter(Boolean))].map((e) => emo(e)).join("") + (x.l && x.l === x.m ? "<b>2</b>" : "");
const BARRE = `<div class="etat" aria-hidden="true"><span>18:06</span><svg viewBox="0 0 66 13"><path d="M0 9h3v4H0zM5 6h3v7H5zM10 3h3v10h-3zM15 0h3v13h-3zM24 4.4a10 10 0 0 1 14 0l-1.6 1.7a7.6 7.6 0 0 0-10.8 0zM27.300 7.700a5.300 5.300 0 0 1 7.400 0L31 11.600z"/><rect x="43" y=".5" width="20" height="12" rx="3.500" fill="none" stroke="currentColor" opacity=".5"/><rect x="45" y="2.500" width="14" height="8" rx="1.800"/></svg></div>`;

// Photo d'exemple : un lac de montagne au couchant, calculé couche par couche (aucune image extérieure).
const paysage = memo("paysage", () => { const w = 696, h = 492, e = 3, z = toileNeuve(w * e, h * e), c = z.getContext("2d"), g = c.createLinearGradient(0, 0, 0, h * .66); c.scale(e, e); [[0, "#33508A"], [.42, "#8C7FB0"], [.72, "#F0A58C"], [1, "#FFD9A6"]].forEach(([o, k]) => g.addColorStop(o, k)); c.fillStyle = g; c.fillRect(0, 0, w, h);
  const s = c.createRadialGradient(w * .66, h * .5, 4, w * .66, h * .5, w * .42); s.addColorStop(0, "#FFF7DCff"); s.addColorStop(.07, "#FFE9B8e0"); s.addColorStop(.3, "#FFC98A55"); s.addColorStop(1, "#FFC98A00"); c.fillStyle = s; c.fillRect(0, 0, w, h);
  const bruit = (x, n) => { let v = 0, a = 1, f = 1; for (let i = 0; i < 6; i++) { const p = x * f + n * 37, k = Math.floor(p), r = p - k, q = r * r * (3 - 2 * r), m = (j) => { const y = Math.sin((j + n * 11) * 127.1) * 43758.5453; return y - Math.floor(y); }; v += a * (m(k) * (1 - q) + m(k + 1) * q); a *= .5; f *= 2.1; } return v / 2; };
  const eau = h * .64; [["#A98FA9", .40, .20, 3.2], ["#7F769C", .47, .22, 4], ["#565E86", .53, .2, 5], ["#2F4066", .585, .16, 7]].forEach(([k, y, a, f], i) => { const d = c.createLinearGradient(0, h * (y - .1), 0, eau); d.addColorStop(0, k); d.addColorStop(1, i < 3 ? "#E3A794" : "#22335A"); c.fillStyle = d; c.beginPath(); c.moveTo(0, eau); for (let x = 0; x <= w; x += .7) c.lineTo(x, h * (y + a * .5) - bruit(x / w * f, i + 2) * h * a); c.lineTo(w, eau); c.fill(); });
  c.save(); c.translate(0, eau); c.scale(1, -.56); c.globalAlpha = .82; c.filter = `blur(${2.2 * e}px)`; c.drawImage(z, 0, 0, w * e, eau * e, 0, -eau, w, eau); c.restore(); const v = c.createLinearGradient(0, eau, 0, h); v.addColorStop(0, "#1C2F5522"); v.addColorStop(1, "#0C1B38cc"); c.fillStyle = v; c.fillRect(0, eau, w, h);
  for (let i = 0; i < 260; i++) { const y = eau + 3 + (i / 260) ** 1.5 * (h - eau), p = (y - eau) / (h - eau), q = Math.sin(i * 12.9) * 43758.5, u = q - Math.floor(q); c.fillStyle = `rgba(255,222,178,${.42 * (1 - p) * u})`; const l = 12 + 60 * p * u; c.fillRect(w * .66 - l / 2 + Math.sin(i * 7.7) * (14 + 60 * p), y, l, 1.3); }
  return z.toDataURL("image/jpeg", .9); });
const vuePhoto = (src) => `<img class="vue" src="${src}" alt="Photo : lac de montagne au coucher du soleil">`, scene = vuePhoto(paysage);

const rangees = [
  ["lina", "Lina", 1, "<span>Le code de la porte : 4817</span>", "18:06", 6],
  ["papa", "Papa", 0, `${ic("map-pin")}<span>A vu ma position</span>`, "18:02", 1],
  ["famille", "Famille", 0, "<span>Papa : on mange à 20 h</span>", "17:48", 2],
  ["lac", "Week-end au lac", 0, "<span>Noé : je prends la tente</span>", "17:31", 0],
  ["max", "Max", 1, `${coche("lu")}<span>Le dossier est parti</span>`, "16:20", 0],
  ["awa", "Awa", 0, `${ic("camera")}<span>Photo à vue unique</span>`, "Hier", 1],
  ["club", "Club photo", 0, "<span>Sarah : sortie samedi à 9 h</span>", "Hier", 1],
  ["noe", "Noé", 0, `${coche("recu")}<span>On se voit demain ?</span>`, "Hier", 0],
  ["sarah", "Sarah", 1, `${coche("envoye")}<span>Je t'envoie l'adresse</span>`, "Dim.", "sab"],
  ["sorties", "Sorties nature", 0, `${coche("recu")}<span>Dimanche, départ à 9 h</span>`, "Sam.", 0],
  ["notes", "Notes pour moi", 0, "<span>Code du garage</span>", "Dim.", 0],
];
// Nouveautés déjà aperçues (discussions, « appels ») : leur fond coloré n'est plus là quand on revient sur la page.
const apercus = new Set();
// Discussions dont la dernière nouveauté vient de l'app elle-même (position regardée, téléphone changé…) : une autre couleur que les messages.
const SYSTEMES = new Set(["papa"]);
const vues = new Set(), partis = new Set();
// Ordre : épinglées, puis non lues, puis les autres ; dans chaque bloc, le dernier message envoyé ou reçu d'abord.
const epingles = new Set(["max"]), ordre = new Map(rangees.map(([k], i) => [k, -i]));
let suite = 0;
const remonte = (k) => { effacees.delete(k); ordre.set(k, ++suite); }, nonLus = ([k, , , , , nb]) => nb > 0 && !vues.has(k);
// Filtre de la liste des discussions : toutes, non lues, groupes.
let filtre = 0, filtreAppels = 0;
// Sans durée, un mot dit ce que l'appel est devenu.
const SENS = { entrant: "Entrant", sortant: "Sortant", manque: "Manqué", repond: "Répondeur", groupe: "Groupe" };
const APPELS = [["lina", "Lina", "entrant", "12 min", "17:20", "Aujourd'hui"], ["max", "Max", "sortant", "3 min", "14:05", "Aujourd'hui", 1], ["awa", "Awa", "manque", "", "21:12", "Hier"], ["sarah", "Sarah", "repond", "", "19:30", "Dimanche"], ["famille", "Famille", "groupe", "41 min", "11:02", "Dimanche", 1], ["noe", "Noé", "entrant", "8 min", "16:45", "Samedi"]];
const nbFiltre = (n, c = "") => (n ? `<b class="nbf ${c}" aria-label="${n} non lu${n > 1 ? "s" : ""}">${nbMax(n)}</b>` : "");
// Mes catégories : un nom et des discussions, personnes ou groupes ; deux se remplissent seules (auto). Rangées sur le téléphone, chiffrées ; ni les autres ni le serveur ne les connaissent.
const AUTOS = ["", "Conversations", "Groupes"], LISTES = [{ n: AUTOS[1], auto: 1, i: "chat-circle-dots", c: 0 }, { n: AUTOS[2], auto: 2, i: "users", c: 1 }, { n: "Travail", m: ["max", "noe"], i: "briefcase", c: 4 }, { n: "Amis", m: ["lina", "awa", "club"], i: "confetti", c: 6 }];
// Une icône et une couleur parmi huit : on la reconnaît sans lire. Aucun rouge, gardé au danger.
const COULEURSC = [["Bleu", 258], ["Violet", 300], ["Rose", 350], ["Orange", 52], ["Jaune", 92, 1, 76], ["Vert", 150], ["Turquoise", 195], ["Gris", 260, 0]];
const ICONESC = "house,users-three,heart,baby,confetti,briefcase,graduation-cap,book-open,buildings,laptop,soccer-ball,barbell,bicycle,mountains,tent,airplane,suitcase-rolling,train,car,music-notes,guitar,game-controller,film-slate,camera,paint-brush,first-aid-kit,hand-heart,handshake,paw-print,plant,flower,cooking-pot,fork-knife,coffee,wine,gift,shopping-bag,coins,scales,wrench,lightbulb,sun,star".split(",");
const teinteC = (c) => { const [, h, f = 1, l] = COULEURSC[c]; return `--ch:${h};--cc:${f}${l ? `;--cl:${l}%;--cs:#231a00` : ""}`; };
// Une discussion rangée dans deux catégories ne compte qu'une fois.
const dansFiltre = (l, i) => { const f = LISTES[i - 1]; return !f || (f.auto ? (f.auto === 2) === !!GROUPES[l[0]] : f.m.includes(l[0])); }, nlFiltres = (li) => rangees.filter((l) => li.some((i) => dansFiltre(l, i)) && visible(l)).reduce((s, l) => s + (vues.has(l[0]) || !(l[5] > 0) ? 0 : l[5]), 0);
const visible = (l) => l[0] !== "notes" && !range(l[0]) && (!IDS[idc].d || IDS[idc].d.includes(l[0]));
// La barre glisse. Un non lu dans une liste qui ne se voit pas s'annonce au bord, avec son nombre ; le toucher y mène.
const barreFiltres = () => `<div class="barref"><div class="filtres" role="tablist"><button role="tab" class="tousc" aria-selected="${!filtre}" data-a="filtre" data-i="0" ${filtre ? "" : 'aria-haspopup="dialog" aria-label="Tous. Toucher pour gérer les catégories"'}>Tous${ic("caret-down")}</button>${LISTES.map((l, n) => { const i = n + 1, nl = nlFiltres([i]), la = i === filtre; return `<button role="tab" class="cat" style="${teinteC(l.c)}" aria-selected="${la}" aria-label="${esc(l.n)}${nl ? `, ${nl} non lu${nl > 1 ? "s" : ""}` : ""}" data-a="filtre" data-i="${i}">${ic(l.i)}${la ? `<span>${esc(l.n)}</span>` : ""}${la ? "" : nbFiltre(nl)}</button>`; }).join("")}</div><button class="bordf g" data-a="bordf" data-s="-1" hidden></button><button class="bordf d" data-a="bordf" data-s="1" hidden></button></div>`;
const bordsFiltres = (x) => { const f = $(".barref .filtres", x.el); if (!f) return; const fait = () => { if (!f.offsetParent) return; if (f.scrollWidth > f.clientWidth) f.parentNode.classList.add("serre"); f.classList.toggle("deb", f.scrollLeft < 3); for (const [c, s] of [["g", -1], ["d", 1]]) { const loin = $$(".nbf", f).filter((n) => { const p = n.offsetLeft + n.offsetParent.offsetLeft - f.offsetLeft - f.scrollLeft; return s < 0 ? p < 0 : p + n.offsetWidth > f.clientWidth; }).map((n) => +n.parentNode.dataset.i), b = $(`.bordf.${c}`, f.parentNode), n = nlFiltres(loin); b.hidden = !n; b.innerHTML = s < 0 ? `${ic("caret-left")}<b>${nbMax(n)}</b>` : `<b>${nbMax(n)}</b>${ic("caret-right")}`; b.setAttribute("aria-label", `${n} non lus plus loin`); } }; f.onscroll = fait; const a = $("[aria-selected=true]", f); f.scrollLeft = Math.max(0, a.offsetLeft - f.offsetLeft - (f.clientWidth - a.offsetWidth) / 2); fait(); };
const filtree = (l) => dansFiltre(l, filtre) && (!IDS[idc].d || IDS[idc].d.includes(l[0]));
// Épinglées d'abord, puis de la plus récente à la plus ancienne : un message qui arrive remonte sa discussion.
const classees = () => [...rangees].sort((a, b) => epingles.has(b[0]) - epingles.has(a[0]) || ordre.get(b[0]) - ordre.get(a[0]));
// La ligne montre le dernier message encore vivant, avec son heure et son état.
// Ce qu'un message contient, quand ce n'est pas du texte : la même phrase dans la liste, l'épingle, la réponse et la recherche.
const sorteDe = (b) => { const a = (q) => $(".peau " + q, b); return b.matches(".prot") ? "Message protégé" : a(".repn") ? "Répondeur" : a(".voc") ? "Message vocal" : a(".rejoint,.rdvj") ? "On se rejoint" : a(".lieu") ? "Position" : a(".rdv") ? "Rendez-vous sûr" : a(".vue") ? "Photo" : a(".cartec") ? "Contact" : a(".docu")?.dataset.n || (a(".sond") ? "Sondage" : a(".unique") ? a(".unique b").textContent + " à vue unique" : ""); };
// Un compteur ne dépasse jamais deux chiffres, partout.
const nbMax = (n) => Math.min(n, 99);
const rangee = ([k, n, v, t, h, nb0], app) => { const fils = app.fils, br = app.brouillons[k]; if (fils[k] && !SYSTEMES.has(k)) { const b = $$(".b:not(.efface,[hidden])", fils[k]).filter((x) => !(x.dataset.fin < Date.now())).pop(); if (!b) { t = "<span>Aucun message</span>"; h = ""; } else if (b.dataset.neuf) { const c = $(".peau", b).cloneNode(true), e = $(".co", c)?.outerHTML || ""; $(".reaction", c)?.remove(); h = $(".pied span", c).textContent; $$(".pied,.citation,.mince", c).forEach((x) => x.remove()); t = e + `<span>${sorteDe(b) || c.innerHTML}</span>`; } else if (k === "lina" && !b.textContent.includes("4817")) t = `<span>${b.matches(".photo") ? "Photo" : $(".voc", b) ? "Message vocal" : $(".cartec", b) ? "Contact" : $(".peau", b).firstChild.textContent}</span>`; }
   const nb = vues.has(k) && nb0 !== "sab" ? 0 : nb0; let co = ""; t = t.replace(/^<svg class="co .*?<\/svg>/, (s) => { co = s; return ""; }); if (br || verrous.has(k)) co = ""; if (br) t = `<span class="brou">Brouillon : ${esc(br)}</span>`; return `<button class="li ${nb > 0 ? "nl" : ""} ${nb > 0 && !apercus.has(k) ? "neuf" : ""} ${nb > 0 && SYSTEMES.has(k) ? "syst" : ""}" data-va="conversation" data-q="${k}">${avs(k)}<span class="m"><b>${n}${app.muet[k] ? ic("bell-slash") : ""}${epingles.has(k) ? ic("push-pin!").replace('"ic"', '"ic epg"') : ""}</b><span>${verrous.has(k) ? `${ic("lock-simple")}<span>Verrouillée</span>` : t + co}</span></span><span class="f">${nb === "sab" ? `<span class="sab">${ic("hourglass-medium!")}5 j</span>` : nb ? `<span class="past">${nbMax(nb)}</span>` : "<i></i>"}<time>${h}</time></span></button>`; };

const hauteurs = (n, g) => Array.from({ length: n }, (_, i) => .12 + .88 * Math.abs(Math.sin(i * 1.7 + g) * Math.cos(i * 0.63 + g * 2)) * (.5 + .5 * Math.sin((i + .5) / n * Math.PI)));
// La voix se lit comme un ruban : épais quand elle porte, fin comme un fil dans les silences.
const trace = (h) => { const n = h.length, x = (i) => (i / (n - 1) * 200).toFixed(1), cote = (s, l) => l.map((i, k) => { if (!k) return `L${x(i)} ${(17 + s * h[i] * 15).toFixed(1)}`; const p = l[k - 1], m = ((+x(p) + +x(i)) / 2).toFixed(1); return `C${m} ${(17 + s * h[p] * 15).toFixed(1)} ${m} ${(17 + s * h[i] * 15).toFixed(1)} ${x(i)} ${(17 + s * h[i] * 15).toFixed(1)}`; }).join(""), I = h.map((_, i) => i); return "M0 17" + cote(-1, I) + cote(1, I.reverse()) + "Z"; };
const onde = (n, g) => { const h = hauteurs(n, g); return `<div class="onde" data-h="${h.map((x) => x.toFixed(2))}"><svg viewBox="0 0 200 34" preserveAspectRatio="none"><path d="${trace(h)}"/></svg><svg class="lu" viewBox="0 0 200 34" preserveAspectRatio="none"><path d="${trace(h)}"/></svg></div>`; };
const NOMSEMO = Object.fromEntries("1f602 joie,1f600 sourire,1f601 dents,1f604 rire,1f606 éclat de rire,1f605 sueur,1f923 mort de rire,1f642 content,1f609 clin d'œil,1f60a sourire doux,1f60c soulagé,1f607 ange,1f970 amoureux,1f60d yeux en cœur,1f929 émerveillé,1f618 bisou,1f60b miam,1f61d langue tirée,1f61c farceur,1f917 câlin,1f92d oups,1f92b chut,1f914 réfléchit,1f928 sceptique,1f913 intello,1f60e lunettes de soleil,1f973 fête,1f610 neutre,1f644 yeux au ciel,1f60f malin,1f62c grimace,1f633 gêné,1f62e surpris,1f97a suppliant,1f979 ému,1f972 larme de joie,1f622 triste,1f62d pleure,1f614 déçu,1f615 perplexe,1f971 bâille,1f634 dort,1f912 malade,1f922 écœuré,1f975 chaud,1f976 froid,1f631 peur,1f92f choqué,1f620 fâché,1f621 furieux,1f92c jurons,1f910 secret,1f608 diable,1f921 clown,1f47b fantôme,1f480 crâne,1f47d extraterrestre,1f916 robot,1f4a9 caca,1f44d pouce,1f44e pouce en bas,1f44c parfait,1f44f bravo,1f64c hourra,1f64f merci,1f91d accord,1faf6 cœur avec les mains,1f4aa force,270c-fe0f paix,1f91e doigts croisés,1f44b salut,270b main,1f44a poing,270a poing levé,1f918 rock,1f919 appelle-moi,1f90f petit,1f446 haut,1f447 bas,1f448 gauche,1f449 droite,1f440 yeux,2764 cœur rouge,1f9e1 cœur orange,1f49b cœur jaune,1f49a cœur vert,1f499 cœur bleu,1f49c cœur violet,1f5a4 cœur noir,1f90d cœur blanc,1f495 deux cœurs,1f498 cœur et flèche,1f494 cœur brisé,1f436 chien,1f431 chat,1f43b ours,1f98a renard,1f98b papillon,1f339 rose,1f33b tournesol,1f338 fleur,1f340 trèfle,1f332 sapin,1f30d terre,2600 soleil,1f319 lune,2b50 étoile,1f308 arc-en-ciel,1f327 pluie,26a1 éclair,2744 neige,1f525 feu,1f34e pomme,1f353 fraise,1f34c banane,1f354 burger,1f355 pizza,1f35f frites,1f37f pop-corn,1f366 glace,1f36a biscuit,1f370 gâteau,1f382 anniversaire,2615 café,1f37a bière,1f377 vin,1f942 santé,1f389 confettis,1f381 cadeau,1f4bc travail,1f393 études,1f3c6 coupe,26bd ballon,1f3ae jeu vidéo,1f3b5 musique,1f3a7 casque,1f3ac cinéma,1f4f7 photo,1f3e0 maison,1f697 voiture,1f6b2 vélo,2708 avion,1f680 fusée,1f6d2 courses,1f4f1 téléphone,1f4bb ordinateur,1f4de appel,1f511 clé,1f512 cadenas,1f513 cadenas ouvert,23f0 réveil,23f3 sablier,1f4c5 calendrier,1f4a1 idée,1f514 cloche,1f4b6 argent,1f48a médicament,1f4a3 bombe,2728 étincelles,1f4af cent,2705 validé,274c non,2753 question,2757 attention,1f6ab interdit,1f198 urgence,1f4a4 sommeil".split(",").map((l) => [l.slice(0, l.indexOf(" ")), l.slice(l.indexOf(" ") + 1)]));
const CASES = [["Visages", "1f602 1f600 1f601 1f604 1f606 1f605 1f923 1f642 1f609 1f60a 1f60c 1f607 1f970 1f60d 1f929 1f618 1f60b 1f61d 1f61c 1f917 1f92d 1f92b 1f914 1f928 1f913 1f60e 1f973 1f610 1f644 1f60f 1f62c 1f633 1f62e 1f97a 1f979 1f972 1f622 1f62d 1f614 1f615 1f971 1f634 1f912 1f922 1f975 1f976 1f631 1f92f 1f620 1f621 1f92c 1f910 1f608 1f921 1f47b 1f480 1f47d 1f916 1f4a9"], ["Gestes", "1f44d 1f44e 1f44c 1f44f 1f64c 1f64f 1f91d 1faf6 1f4aa 270c-fe0f 1f91e 1f44b 270b 1f44a 270a 1f918 1f919 1f90f 1f446 1f447 1f448 1f449 1f440"], ["Cœurs", "2764 1f9e1 1f49b 1f49a 1f499 1f49c 1f5a4 1f90d 1f495 1f498 1f494"], ["Nature", "1f436 1f431 1f43b 1f98a 1f98b 1f339 1f33b 1f338 1f340 1f332 1f30d 2600 1f319 2b50 1f308 1f327 26a1 2744 1f525"], ["À manger", "1f34e 1f353 1f34c 1f354 1f355 1f35f 1f37f 1f366 1f36a 1f370 1f382 2615 1f37a 1f377 1f942"], ["Tous les jours", "1f389 1f381 1f4bc 1f393 1f3c6 26bd 1f3ae 1f3b5 1f3a7 1f3ac 1f4f7 1f3e0 1f697 1f6b2 2708 1f680 1f6d2 1f4f1 1f4bb 1f4de 1f511 1f512 1f513 23f0 23f3 1f4c5 1f4a1 1f514 1f4b6 1f48a 1f4a3"], ["Signes", "2728 1f4af 2705 274c 2753 2757 1f6ab 1f198 1f4a4"]].map(([t, l]) => [t, l.split(" ")]).sort((a, b) => a[0].localeCompare(b[0], "fr"));
// Les groupes et ce qu'ils contiennent : par ordre alphabétique. Les visages restent rangés par humeur, du rire à la colère.
for (const [t, l] of CASES) if (t !== "Visages") l.sort((a, b) => NOMSEMO[a].localeCompare(NOMSEMO[b], "fr"));
const COURT = { pouce: "1f44d", coeur: "2764", rire: "1f602", surpris: "1f62e", triste: "1f622", merci: "1f64f", feu: "1f525" }, enSigne = (c) => String.fromCodePoint(...c.split("-").map((n) => parseInt(n, 16)));
const emo = (r) => { const c = COURT[r] || r.replace("emo/", ""); return `<img class="emo" data-c="${c}" src="data:image/svg+xml,${encodeURIComponent(DESSINS_EMO[c]).replace(/'/g, "%27")}" alt="${EMO[r] || enSigne(c)}">`; }, nomEmo = (c) => Object.keys(COURT).find((k) => COURT[k] === c) || "emo/" + c;
const caseEmo = (a, e) => `<button data-a="${a}" data-e="${e}" class="${FAVEMO.has(e) ? "fav" : ""}" aria-label="${NOMSEMO[COURT[e] || e.replace("emo/", "")]}">${emo(e)}</button>`;
const hautEmo = (a) => rapides(7).map((e) => caseEmo(a, e)).join("");
const grilleEmo = (a) => `<div class="emos tous" data-g="${a}"><h3>Favoris et plus utilisés<small>Appui long pour garder ou retirer</small></h3><div class="hautemo">${hautEmo(a)}</div>${CASES.map(([t, l]) => `<h3>${t}</h3>${l.map((c) => caseEmo(a, nomEmo(c))).join("")}`).join("")}</div>`;
const favEmo = (x, e) => { const g = $(".emos.tous", x.el), oui = !FAVEMO.delete(e); if (oui) { if (FAVEMO.size >= 7) return x.dit("7 favoris au plus", 0, 0, "star"); FAVEMO.add(e); } navigator.vibrate?.(8); $$(`[data-e="${e}"]`, g).forEach((b) => b.classList.toggle("fav", oui)); const h = $(".hautemo", g); glisseVers(() => [...h.children], () => { h.innerHTML = hautEmo(g.dataset.g); }, (b) => b.dataset.e); };
const morceaux = (m) => [...$(".peau", m).childNodes].filter((n) => n.nodeType === 3 || !n.matches(".pied,.dessous,.reaction,.de,.citation"));
// Dans un message, nos dessins remplacent ceux du téléphone, le même partout. Un émoji pas encore dessiné, ou d'une autre couleur de peau, reste celui du téléphone.
const TOUS_EMO = new Map(CASES.flatMap(([, l]) => l).map((c) => [enSigne(c.replace("-fe0f", "")), c])), RE_EMO = new RegExp(`(${[...TOUS_EMO.keys()].join("|")})\\ufe0f?(?![\\u{1f3fb}-\\u{1f3ff}\\u200d])`, "gu");
const dessineEmo = (h) => h.replace(/(<[^>]*>)|([^<]+)/g, (z, balise, t) => balise || t.replace(RE_EMO, (k, s) => emo("emo/" + TOUS_EMO.get(s)))), seulEmo = (h) => !h.replace(/<\/?span>/g, "").replace(RE_EMO, "").trim() && (h.match(RE_EMO) || []).length <= 3;
const avecEmo = (n) => n.nodeType === 3 ? n.data : n.matches?.("img") ? n.alt : [...n.childNodes].map(avecEmo).join(""), EMO = { pouce: "Pouce levé", coeur: "Cœur", rire: "Rire", surpris: "Surpris", triste: "Triste", merci: "Merci", feu: "Feu" };
// Les six réactions de devant : les plus utilisées d'abord. Compté sur le téléphone, jamais envoyé.
const USAGE = {}, DEPART = ["pouce", "coeur", "rire", "surpris", "triste", "merci"], FAVEMO = new Set(["coeur"]), rapides = (n = 6) => [...new Set([...FAVEMO, ...Object.keys(USAGE), ...DEPART, "emo/1f525"])].sort((a, b) => FAVEMO.has(b) - FAVEMO.has(a) || (USAGE[b] || 0) - (USAGE[a] || 0)).slice(0, n);
// La pastille Confort, à côté du nom ; jamais sur une identité jetable.
const SIGNALES = new Set(), CONFORTS = new Set(["sarah", "max"]), pastille = (k) => { const p = PERSO[k]?.p; return p == null || !(CONFORTS.has(k) || (k === "moi" && confortOn)) ? "" : `<i class="soutien" role="img" aria-label="Abonné à Confort" style="${fondPast(p)}">${LOGO}</i>`; };
// Confort : p, la couleur de la pastille ; n, le nom (m : 0 une couleur, 1 dégradé, 2 lettre par lettre) ; f, le fond du nom.
// La pastille est toujours notre S, jamais bleue comme le bouclier : rien ne doit ressembler à une vérification.
const TEINTES = [["Violet", "#6c4fe0"], ["Nuit", "#2f3f78"], ["Turquoise", "#0f8f8a"], ["Vert", "#1e8a55"], ["Or", "#e9ae3f"], ["Orange", "#d9661f"], ["Rouge", "#c62f45"], ["Framboise", "#b83a80"], ["Lilas", "#ab90ee"], ["Gris", "#69707f"], ["Bleu", "#2563d9"]];
const PERSO = { moi: { p: 0, n: null, f: null }, sarah: { p: 2, n: { m: 1, c: [2, 0] }, f: null }, max: { p: 0, n: { m: 2, c: [6, 3, 10] }, f: null } };
const encreSur = (c, mini = 4.5) => (contraste(c, "#ffffff") >= mini ? "#ffffff" : "#231a05"), fondPast = (i) => { const c = TEINTES[i][1]; return `background:linear-gradient(140deg,${eclaire(c, .06)},${eclaire(c, -.05)});color:${encreSur(c, 3)}`; };
const lettresDe = (n) => [...new Intl.Segmenter("fr").segment(n)].map((s) => s.segment);
// Chaque lettre a sa couleur, corrigée une à une : le nom se lit partout, de jour, de nuit et sur son fond.
const nomc = (k, n = NOMS[k]) => { const P = PERSO[k]; if (!P || !(P.n || P.f != null) || !(CONFORTS.has(k) || (k === "moi" && confortOn))) return k === "moi" ? esc(n) : n;
  const l = lettresDe(n), t = (i) => TEINTES[i]?.[1], fond = t(P.f), N = P.n, c = (i) => !N ? null : N.m === 2 ? t(N.c[i]) : N.m ? melange(t(N.c[0]), t(N.c[1]), l.length > 1 ? i / (l.length - 1) : 0) : t(N.c[0]);
  return `<span class="ncoul ${fond ? "surfond" : ""}" role="img" aria-label="${esc(n)}" ${fond ? `style="background:${fond};color:${encreSur(fond)}"` : ""}>${l.map((x, i) => { const v = c(i); return v ? `<i style="--nj:${lisible(v, fond || "#eceef3", 4.5)};--nn:${lisible(v, fond || "#23242b", 4.5)}">${esc(x)}</i>` : esc(x); }).join("")}</span>`; };
// `r` : durée après lecture (s) ; `de` : part qui reste. La fin est une heure fixe : rouvrir la discussion ne recharge rien.
const fine = (t) => t.replace(/ ([?!:;])/g, "\u202f$1");
const bulle = (moi, corps, h, o = {}) => `<div class="b ${moi ? "moi" : ""} ${o.c || ""} ${corps && seulEmo(corps) ? "geant" : ""}" ${o.r ? `data-r="${o.r}" data-fin="${Date.now() + o.r * (o.de ?? 1) * 1000}"` : ""} ${o.l ? `data-l="${o.l}"` : ""} ${o.m ? `data-m="${o.m}"` : ""} ${o.hr ? `data-hr="${o.hr}"` : ""} ${o.n ? `data-de="${o.n}"` : ""} ${o.rs ? `data-rs='${JSON.stringify(o.rs)}'` : ""}><div class="peau">${o.n ? `<b class="de" style="--t0:${TEINTE[o.n]}">${NOMS[o.n]}</b>` : ""}${dessineEmo(fine(corps))}${o.rs ? `<div class="dessous">${reacs(o.rs, /photo/.test(o.c))}` : ""}<div class="pied"><span>${o.s ? `${ic("hourglass-medium!")}${o.s}<i class="sep"></i>` : ""}${h}${moi && o.e !== "note" ? coche(o.e || "lu") : ""}${o.r ? ANNEAU : ""}</span></div>${o.rs ? "</div>" : ""}${o.l || o.m ? reaction(o) : ""}</div>${o.p ? EPI.replace("<i", `<i role="img" aria-label="Épinglé par ${NOMS[o.p]}"`) : ""}</div>`;
// Dans un groupe : la même vague, creusée dans le bas du message. Un émoji par sorte, avec le nombre de personnes. Toucher met ou enlève la même ; un appui long dit qui.
const reacs = (rs, photo, neuf) => { const RMAX = photo ? 4 : 6, l = rs.length > RMAX ? rs.slice(0, RMAX - 1) : rs; return `<div class="reacs ${rs.length > 4 ? "serre" : ""}">${l.map(([e, q]) => `<button data-a="reacmeme" data-e="${e}" aria-pressed="${q.includes("moi")}" class="${e === neuf ? "neuf" : ""}">${emo(e)}<b>${q.length}</b></button>`).join("")}${rs.length > RMAX ? `<button data-a="quireac" aria-label="Toutes les réactions"><b>+${rs.length - RMAX + 1}</b></button>` : ""}</div>`; };
// La réaction partage la pastille de l'heure : ni la bulle ni l'image ne changent de forme.
// La réaction : une vague entre dans la bulle, du côté du centre de l'écran ; le texte lui laisse la place.
const CALME = () => matchMedia("(prefers-reduced-motion:reduce)").matches, jetons = (d, e = "cubic-bezier(.2,1.25,.35,1)") => ({ duration: CALME() ? 0 : d, easing: e });
// Une réaction naît sur la bulle, et l'émoji bouge selon ce qu'il est. Rien d'autre ne bouge. Un pas : [moment, largeur, hauteur, degrés, x, y] ; le dernier
// revient toujours à sa place.
const GESTES = {
  gonfle: ["", 520, [.45, 1.6, 1.6], [.72, .88, .88]],
  bat: ["❤🧡💛💚💙💜🖤🤍💕🥰😍🫶", 1000, [.2, 1.75, 1.75], [.36, 1.35, 1.35], [.52, 1.7, 1.7], [.7, 1.3, 1.3]],
  brise: ["💔", 1000, [.2, 1.7, 1.7], [.4, 1.6, 1.6, -13], [.55, 1.5, 1.5, 9], [.75, 1.2, 1.1, 0, 0, 5]],
  rit: ["😂🤣😆😁😀😄😅😝😜🤡🤪🤭", 980, [.18, 1.6, 1.6], [.28, 1.6, 1.6, -16, 0, -2], [.4, 1.6, 1.6, 14, 0, 1], [.52, 1.55, 1.55, -12, 0, -2], [.64, 1.5, 1.5, 10, 0, 1], [.76, 1.4, 1.4, -5]],
  leve: ["👍✊💪👆🤞✌🤘🤙👌🤏🏆💯✅🥂🍺🍷", 900, [.28, 1.65, 1.65, -24, 0, -5], [.5, 1.55, 1.55, 9], [.7, 1.45, 1.45, -4]],
  baisse: ["👎👇", 900, [.24, 1.6, 1.6, 0, 0, -6], [.46, 1.65, 1.5, 0, 0, 6], [.66, 1.5, 1.5, 0, 0, -2]],
  montre: ["👉🔑📷", 900, [.22, 1.5, 1.5, 0, -6], [.4, 1.6, 1.6, 0, 5], [.56, 1.5, 1.5, 0, -4], [.74, 1.4, 1.4, 0, 3]],
  montreg: ["👈", 900, [.22, 1.5, 1.5, 0, 6], [.4, 1.6, 1.6, 0, -5], [.56, 1.5, 1.5, 0, 4], [.74, 1.4, 1.4, 0, -3]],
  bravo: ["👏🙌🤝🤗🎬", 980, [.18, 1.65, 1.65], [.3, 1.3, 1.3], [.42, 1.65, 1.65], [.54, 1.3, 1.3], [.66, 1.6, 1.6], [.8, 1.15, 1.15]],
  salue: ["👋✋🔔⏰📞📱", 1050, [.16, 1.55, 1.55], [.28, 1.55, 1.55, 22], [.42, 1.55, 1.55, -18], [.56, 1.5, 1.5, 18], [.7, 1.4, 1.4, -10]],
  salut: ["🙏😇😌🙂😊", 1000, [.24, 1.55, 1.55, 0, 0, -3], [.48, 1.6, 1.35, 0, 0, 5], [.72, 1.4, 1.4, 0, 0, -1]],
  pleure: ["😢😭😔🥺🥲🥹😞🤒🤢🌧", 1200, [.2, 1.55, 1.55, 0, 0, -3], [.42, 1.6, 1.4, -5, 0, 3], [.6, 1.5, 1.5, 4], [.78, 1.45, 1.3, -3, 0, 3]],
  sursaute: ["😮😱🤯😳👀❗❓🥶😬👻🐱", 850, [.18, 1.3, 1.9, 0, 0, -9], [.34, 1.8, 1.4, 0, 0, 3], [.5, 1.6, 1.7, 0, 0, -3], [.7, 1.4, 1.4]],
  gronde: ["😡😠🤬👊❌🚫🆘💣😈", 900, [.16, 1.65, 1.65], [.24, 1.65, 1.65, 0, -5], [.32, 1.65, 1.65, 0, 5], [.4, 1.65, 1.65, 0, -5], [.48, 1.6, 1.6, 0, 5], [.58, 1.55, 1.55, 0, -3], [.72, 1.4, 1.4]],
  flambe: ["🔥🥵🌶", 1100, [.16, 1.4, 1.8, 0, 0, -4], [.3, 1.65, 1.4, 3], [.44, 1.4, 1.75, -3, 0, -3], [.58, 1.6, 1.4, 3], [.74, 1.4, 1.55, -2, 0, -1]],
  saute: ["⚽🎉🎁🥳🎂🎮🍕🍔🍟🍎🍓🍌🍪🍿🍰🍦🐶🐻🦊", 950, [.18, 1.35, 1.6, -6, 0, -13], [.34, 1.7, 1.2, 0, 0, 3], [.5, 1.35, 1.5, 6, 0, -8], [.66, 1.5, 1.25, 0, 0, 2], [.8, 1.2, 1.25, 0, 0, -3]],
  tourne: ["☀🌻🌸❄⭐✨🌍🤩🍀⏳🌈", 1000, [.5, 1.7, 1.7, 200], [.78, 1.3, 1.3, 350], [.9, 1.1, 1.1, 366], [1, 1, 1, 360]],
  file: ["🚀✈🚗🚲💘⚡🛒", 900, [.01, .7, .7, 0, -24, 12], [.45, 1.65, 1.65, -8, 4, -7], [.68, 1.45, 1.45, 3, -2, 2]],
  vole: ["🦋💶", 1150, [.14, 1.5, 1.5, -8, 0, -7], [.26, .5, 1.5, -4, 0, -9], [.38, 1.5, 1.5, 6, 0, -5], [.5, .5, 1.5, 4, 0, -7], [.62, 1.45, 1.45, -4, 0, -3], [.74, .6, 1.3], [.86, 1.2, 1.2]],
  dort: ["😴💤🌙🥱", 1500, [.25, 1.5, 1.5, -7], [.5, 1.6, 1.35, -7, 0, 3], [.75, 1.4, 1.5, -7]],
  doute: ["🤔🤨😏😒🙄😐😕😎🤓😉😘🤫🤐", 1050, [.22, 1.55, 1.55, -13], [.45, 1.6, 1.6, -13, 0, -1], [.68, 1.5, 1.5, 9], [.84, 1.2, 1.2, 3]],
};
const gesteDe = (c) => { const s = enSigne(c).replace("\ufe0f", ""); return Object.values(GESTES).find(([l]) => l.includes(s)) || GESTES.gonfle; };
const arrive = (m) => {
  const i = $$(".reaction.neuf .emo", m).pop() || $(".reacs .neuf .emo", m); if (!i || CALME()) return; const [, duration, ...pas] = gesteDe(i.dataset.c), t = i.closest(".moi .reaction") ? 7 : i.closest(".reaction") ? -7 : 0;
  // Le geste se joue un peu vers l'intérieur de la bulle, pour ne jamais être coupé par son bord.
  const vue = ([offset, x, y, r = 0, dx = 0, dy = 0]) => ({ offset, transform: `translate(${dx + (x - 1) * t * 1.4}px,${dy}px) rotate(${r}deg) scale(${x},${y})`, easing: "ease-in-out" });
  i.animate([[0, 0, 0], ...pas, ...(pas.at(-1)[0] === 1 ? [] : [[1, 1, 1]])].map(vue), { delay: 160, duration, fill: "backwards" });
};
// Le ruban de la voix devient des points, emportés vers la gauche.
const effrite = (o, fini) => {
  const h = o.dataset.h.split(",").map(Number), W = o.offsetWidth, H = o.offsetHeight, c = document.createElement("canvas"), g = c.getContext("2d"), P = [], t0 = performance.now(), T = 520; c.width = W * 2; c.height = H * 2; c.style.cssText = "position:absolute;inset:0;width:100%;height:100%"; g.scale(2, 2); g.fillStyle = getComputedStyle(o).color;
  h.forEach((z, i) => { const x = (i + .5) / h.length * W, n = Math.max(1, Math.round(z * H * .8 / 4.4)); for (let k = 0; k < n; k++) P.push([x, H / 2 + (k - (n - 1) / 2) * 4.4, Math.random()]); }); $$("svg", o).forEach((x) => x.style.visibility = "hidden"); o.append(c);
  const tic = (t) => { const p = Math.min(1, (t - t0) / T); g.clearRect(0, 0, W, H); for (const [x, y, a] of P) { const f = Math.max(0, Math.min(1, p * 1.7 - x / W * .7)), e = f * f; g.globalAlpha = 1 - f; g.beginPath(); g.arc(x - e * (40 + a * 60), y + (a - .5) * e * 34, 1.7 * (1 - f * .5), 0, 7); g.fill(); } p < 1 ? requestAnimationFrame(tic) : fini(); }; requestAnimationFrame(tic);
};
const reaction = (o, neuf = "") => `<span class="reaction ${neuf}"><span data-a="reacmeme"><svg viewBox="0 0 10 10" preserveAspectRatio="none" aria-hidden="true"><path d="M0 0C0 3 10 .8 10 5S0 7 0 10Z"/></svg>${nommes(o)}</span></span>`;
// Le temps qui reste : le contour de l'heure se retire, dans le sens d'une montre.
const ESSAIS = 5, REPRISE = 6000;
const ANNEAU = '<svg class="mince" aria-hidden="true"><rect pathLength="1"/></svg>';
// La bulle à trois points grandit jusqu'au message, ancrée en bas à gauche : les points s'effacent pendant que le texte apparaît, déjà à sa
// place, et la discussion remonte en même temps.
const ouvreBulle = (f, d, pt, w0, h0) => {
  const p = $(".peau", d), H = p.offsetHeight, o = { duration: 460, easing: "cubic-bezier(.3,.9,.3,1)" }, bas = f.scrollHeight - f.scrollTop - f.clientHeight < H + 60;
  pt.className = "ecritb dedans"; pt.removeAttribute("role"); d.append(pt); pt.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: "forwards" }).onfinish = () => pt.remove();
  p.animate([{ clipPath: `inset(${H - h0}px ${p.offsetWidth - w0}px 0 0 round 22px 22px 22px 6px)`, color: "transparent" }, { color: "transparent", offset: .25 }, { clipPath: "inset(0 0 0 0 round 22px 22px 22px 6px)" }], o);
  [...p.children].forEach((c) => c.animate([{ opacity: 0 }, {}], { duration: 260, delay: 140, fill: "backwards" }));
  const m = d.animate([{ marginTop: parseFloat(getComputedStyle(d).marginTop) - (H - h0) + "px" }, {}], o); if (!bas) return;
  const suit = () => { f.scrollTop = f.scrollHeight; if (m.playState === "running") requestAnimationFrame(suit); }; suit();
};
// Quand un message s'efface : son temps, ou la fin de son épingle si elle vient après.
const finDe = (b) => b.matches(".epingle") && b.dataset.fin ? Math.max(b.dataset.fin, b.dataset.epin || 0) : +b.dataset.fin;
const pose = (b) => { const i = b.querySelector(".mince rect"); if (!i) return; const fin = finDe(b), r = fin > b.dataset.fin ? 86400 : +b.dataset.r; i.style.setProperty("--duree", r + "s"); i.style.setProperty("--deja", (fin - Date.now()) / 1000 - r + "s"); };
// Le code du profil : un contour se vide autour de lui, puis un autre code prend sa place.
const vieQR = (x) => { const v = $(".qrv", x.el), d = $(".qrd", x.el); let s = 60, g = 0; const tic = () => { if (!v.isConnected) return; if (!s) { s = 60; const c = $("span", v); c.innerHTML = codeQR(++g); if (!fige()) c.animate([{ opacity: 0, transform: "scale(.96)" }, {}], { duration: 420, easing: VITE }); } v.style.setProperty("--p", s / 60); $("b", d).textContent = s; s--; setTimeout(tic, 1000); }; tic(); };
const codeQR = (g = 0) => { const { n, d } = QR; let s = ""; const c = n / 2;
  const oeil = (x, y) => (x < 7 && y < 7) || (x > n - 8 && y < 7) || (x < 7 && y > n - 8);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if ((g ? Math.abs(Math.sin(x * 12.9 + y * 78.2 + g * 37.7) * 43758) % 1 > .5 : d[y * n + x] === "1") && !oeil(x, y) && Math.hypot(x + .5 - c, y + .5 - c) > n * .165) s += `<circle cx="${x + .5}" cy="${y + .5}" r=".46"/>`;
  for (const [x, y] of [[0, 0], [n - 7, 0], [0, n - 7]]) s += `<path fill-rule="evenodd" d="M${x + 2} ${y}h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2zm0 1a1 1 0 0 0-1 1v3a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-3a1 1 0 0 0-1-1z"/><rect x="${x + 2}" y="${y + 2}" width="3" height="3" rx=".9"/>`;
  return `<svg class="code" viewBox="0 0 ${n} ${n}" role="img" aria-label="QR code avec le logo de Shhgone" style="color:#16181d" fill="currentColor">${s}<image href="${logoImage("#0F1C44", "#4A6BEA")}" x="${c - 5.4}" y="${c - 5.4}" width="10.8" height="10.8"/></svg>`; };

// Deux tons : l'icône pleine, très claire, sous son trait.
const duo2 = (n) => `<i class="duo2" aria-hidden="true">${ic(n + "!")}${ic(n)}</i>`;
// Les demandes : un nombre sur l'onglet Contacts, puis, dans la page, sur le bouton qui les ouvre. Plus de demande, plus de nombre.
let notesNeuves = 1;
const nbNotes = () => notesNeuves ? `<b class="nb dnb" aria-label="${notesNeuves} nouvelle${notesNeuves > 1 ? "s" : ""} note${notesNeuves > 1 ? "s" : ""}">${notesNeuves}</b>` : "";
const nbDem = () => demandes.length ? `<b class="nb dnb" aria-label="${demandes.length} demande${demandes.length > 1 ? "s" : ""}">${demandes.length}</b>` : "";
// Une demande : accepter, refuser, bloquer. La même ligne dans la liste et quand elle arrive en direct.
const ligneDem = ([k, n, mot, fois], c = "") => `<div class="dem ${c}" data-k="${k}"><button class="p" data-a="voirdem">${av(k)}<span class="m"><b>${n}${GROUPES[k] ? "" : `<small>@${k}</small>`}${fois > 1 ? `<i class="fois" aria-label="${fois} demandes">×${fois}</i>` : ""}</b><span><span>${mot}</span></span></span></button><button class="rond oui" data-a="accepte" aria-label="Accepter ${n}">${ic("check")}</button>${fois > 1 ? `<button class="rond non d" data-a="bloque" data-k="${k}" aria-label="Bloquer ${n}">${ic("prohibit")}</button>` : `<button class="rond non" data-a="refuse" aria-label="Refuser ${n}">${ic("x")}</button>`}</div>`;
const choixDuree = (x) => `<div class="duree"><p>Effacer mes messages<button class="info" data-a="infoduree" aria-label="Fonctionnement">i</button></p><div class="seg" style="--k:${x.durees[x.qui] ?? 1}" role="radiogroup" aria-label="Effacer mes messages après lecture">${DUREES.map(([d], i) => `<button role="radio" aria-checked="${i === (x.durees[x.qui] ?? 1)}" data-a="duree" data-i="${i}">${d}</button>`).join("")}</div></div>`;
const communs = (q) => Object.keys(GROUPES).filter((k) => seVoient(GROUPES[k]).includes(q) && !partis.has(k) && rangees.some((l) => l[0] === k));
let demandes = [["rando", "Rando", "Proposé par Lina", 1, "lina"], ["ines24", "Inès", "On s'est vues chez Awa samedi, je te renvoie les photos du lac"], ["karim7", "Karim", "C'est Karim du club", 3]];
let themeApp = "minuit", dessins = true, enLigne = true, nomMoi = "Hugo", dou = "contacts";
const nuitOn = () => racine.classList.contains("nuit");
const vignette = (t) => `<span class="vi" data-teint="${t}" style="${habits(t).map(([k, v]) => `${k}:${v ?? "initial"}`).join(";")}"><i></i><i></i><i></i><em>${ic("check")}</em></span>`;
const pastilleSeule = `<i class="soutien">${LOGO}</i>`;
const vignettes = (choisi, a) => Object.keys(THEMES).filter((k) => k !== "essai").sort((a, b) => mien(b) - mien(a) || LIBRES.includes(b) - LIBRES.includes(a)).map((k) => { const ferme = !confortOn && !mien(k) && !LIBRES.includes(k); return `<button role="radio" aria-checked="${k === choisi}" ${ferme ? 'data-va="confort"' : `data-a="${a}"`} data-t="${k}">${vignette(k)}${ferme ? pastilleSeule : ""}${esc(THEMES[k].n)}</button>`; }).join("");
// À côté du nom, dans la fiche : l'état du code de sécurité, en toutes lettres ; à vérifier, il s'ouvre d'un toucher.
const VERIF = new Set(["lina", "max", "sarah"]);
const DISC = "[data-ecran=discussions] .li[data-q],[data-ecran=archives] .li[data-q]";
const injoignable = (k) => !!PRESENCE[k]?.[2]; // 1 : téléphone éteint ou sans réseau
// En ligne, dernière venue, ou hors ligne (rien depuis 7 jours, app retirée comprise) ; coupés pour tous si « Être vu en ligne » est coupé.
const DUREES = [["Dès lu", 30], ["1 h", 3600], ["1 jour", 86400], ["7 jours", 604800]];
const PRESENCE = { lina: [1, "En ligne"], max: [0, "Vu il y a 14 min"], awa: [0, "Hors ligne depuis hier"], noe: [0, "Vu hier à 21:40"], sarah: [0, "Vu il y a 3 h", 1], papa: [0, "Vu il y a 4 min"], ines24: [0, "Vu il y a 20 min"], _: 0 };
const presence = (k) => { const p = PERDU.has(k) ? [3, "À revérifier"] : GROUPES[k] ? [2, GROUPES[k].fin ? `<span>Encore ${resteT(GROUPES[k].fin)}</span>` : `<span>${GROUPES[k].m.length} membres</span>`] : PRESENCE[k]; return p && (enLigne || p[0] > 1) ? `<small class="${["", "la", "", "arec"][p[0]]}">${p[1]}</small>` : ""; };
// Photo prise avec l'appareil de l'app : la marque et l'heure de prise vivent sous l'image, jamais dessus.
const MARQUE = (h, q = "moi", j = "aujourd'hui", modif) => `<button class="trb pris ${modif ? "mod" : ""}" data-a="prisinfo" data-q="${q}" data-j="${j}" data-h="${h}">${ic("camera")}<i>Prise à l'instant</i></button>${modif ? `<span class="modp">Modifiée</span>` : ""}`;
const jour = (t) => `<span class="jour">${t}</span>`;
// Barre du haut (appel, vocal, appel entrant) : la photo, et dessus ce qui se passe.
const faceb = (k, i, cache) => `<span class="faceb">${cache ? `<span class="av anonyme">${ic("phone-incoming")}</span>` : av(k)}<i>${ic(i)}</i></span>`;
const VITESSES = ["1×", "1,5×", "2×", "0,5×"];
const VOCAL = (g) => `<div class="voc"><button data-a="ecoute" aria-label="Écouter">${ic("play!")}</button><button class="vit" data-a="vitesse" aria-label="Vitesse">1×</button>${onde(30, g)}<button class="lire" data-a="transcrit" aria-expanded="false" aria-label="Lire le vocal en texte"><i>Voix</i><i>Texte</i></button></div>`;
// Message reçu dans une autre langue : l'original, et un bouton qui le remplace par sa traduction.
const etranger = (o, t) => `<span class="trad" data-a="traduit">${t}</span><span class="orig" data-a="traduit">${o}</span><button class="trb lg" data-a="traduit" aria-label="Lire en anglais ou en français"><i><b>EN</b></i><i><b>FR</b></i></button>`;
// Le répondeur : un vocal comme un autre, son nom et sa durée au-dessus.
const repondeur = (d, g) => `<div class="repn"><i>${ic("voicemail")}</i><p><b>Répondeur</b><small>Message de ${d}</small></p></div>${VOCAL(g)}`;
// Hors de la conversation, le répondeur mène à son message : on l'écoute au même endroit que le reste.
// Quelqu'un d'un de mes groupes, pas dans mes contacts : une barre fine propose d'ajouter, de bloquer, ou se ferme : on se parle alors sans devenir contacts. Pas d'appel entre eux.
const HORSC = { ines24: "lac" };
const commune = new Set(), horsContact = (k) => HORSC[k] && !commune.has(k) ? `<div class="finb">${ic("users-three")}<span>Groupe commun</span><button data-a="bloqueh">Bloquer</button><button class="p" data-a="ajouter" data-k="${k}">Ajouter</button><button class="fx" data-a="fermecom" data-k="${k}" aria-label="Fermer et parler sans s'ajouter">${ic("x")}</button></div>` : "";
const FILS = {
  papa: () => jour("Aujourd'hui") + bulle(0, "Tu rentres dîner ?", "17:40", { r: 3600, de: .7 }) + bulle(1, "Oui, je pars à 18 h", "17:52", { r: 3600, de: .8 }) + bulle(0, `<div class="rdv recu rdvj"><b>${ic("handshake")}On se rejoint</b><span>Les deux positions en direct jusqu'à la rencontre, 1 h au plus</span><div><button data-a="rejointnon">Refuser</button><button class="p" data-a="rejointoui">Accepter</button></div></div>`, "18:00", { c: "riche" }) + evt("map-pin", "Papa a vu ma position", "À 18:02"),
  ines24: () => jour("Aujourd'hui") + bulle(0, "Salut, tu prends ta voiture samedi ?", "17:52", { r: 3600, de: .8 }),
  lina: () => jour("Aujourd'hui") + bulle(0, "Tu arrives vers quelle heure ce soir ?", "18:01", { r: 3600, de: .8 }) + bulle(1, "Vers 20 h, je prends le dessert", "17:31", { hr: "17:49,18:02", r: 3600, de: .36, c: "epingle parautre", p: "lina" }) + bulle(1, scene, "18:02", { c: "photo suite", l: "coeur", r: 3600, de: .72 })
    + bulle(0, VOCAL(1), "18:05") + bulle(0, "Parfait, merci !", "18:05", { c: "suite", m: "rire", r: 3600, de: .93 }) + bulle(0, carteC("zoe_m"), "18:05", { r: 3600, de: .92 }) + bulle(0, "Le code de la porte : 4817", "18:06", { r: 30, de: .45 }),
  famille: () => jour("Aujourd'hui") + bulle(1, "Je m'occupe du dessert", "17:40", { r: 3600, de: .6 }) + bulle(0, "J'apporte le pain", "17:44", { n: "max", r: 3600, de: .8, rs: [["coeur", ["papa", "moi"]], ["merci", ["sarah"]]] }) + bulle(0, sondage("Dimanche, on fait quoi ?", [["Le lac", 1, 1], ["Un ciné", 1], ["Rien du tout", 0]], 0, 0, 18, 4), "17:45", { n: "max" }) + bulle(0, "On mange à 20 h", "17:48", { n: "papa", r: 3600 }),
  lac: () => jour("Aujourd'hui") + evt("hourglass-medium", "Groupe éphémère", "effacé chez tous à la fin", { c: "temps" }) + bulle(0, "On part vendredi à 18 h ?", "17:20", { n: "lina", r: 86400, de: .9 }) + bulle(1, "Parfait pour moi", "17:24", { r: 86400, de: .9, rs: [["pouce", ["lina", "noe"]]] }) + bulle(0, "Je prends la tente", "17:31", { n: "noe", r: 86400, de: .95 }),
  sorties: () => jour("Samedi") + bulle(1, "Dimanche, départ à 9 h devant la mairie", "10:20", { e: "recu", r: 604800, de: .6 }),
  club: () => jour("Mardi") + bulle(0, "Qui vient samedi ?", "12:10", { n: "sarah", r: 604800, de: .5 }) + jour("Hier") + bulle(0, scene + MARQUE("18:39", "sarah", "hier"), "18:40", { c: "photo pris", r: 604800, de: .9, rs: [["coeur", ["max", "awa", "noe"]], ["emo/1f60d", ["moi", "lina"]]] }) + bulle(0, "Sortie samedi à 9 h, rendez-vous au ponton", "18:42", { n: "sarah", r: 604800, de: .9, rs: [["pouce", ["max", "moi"]], ["emo/1f389", ["noe"]], ["coeur", ["awa"]], ["emo/2600", ["lina"]]] }) + bulle(0, sondage("Covoiturage ?", [["Je conduis", 1], ["Je cherche une place", 2, 1], ["Je viens seul", 0]], 0, 0, 23, 6), "18:43", { n: "sarah" }),
  max: () => jour("Aujourd'hui") + bulle(0, scelle("face", "Le code du garage : 5520"), "15:58", { c: "prot", r: 86400, de: .7 }) + bulle(0, "Tu as pu l'envoyer ?", "16:12", { r: 3600, de: .1 }) + bulle(0, etranger("The client wants it before Friday, can you call him?", "Le client le veut avant vendredi, tu peux l'appeler ?"), "16:13", { r: 3600, de: .2 }) + bulle(0, etranger("He is free at 3 pm.", "Il est libre à 15 h."), "16:13", { c: "suite", r: 3600, de: .2 }) + bulle(0, docu("Devis.pdf", "2,4 Mo", "demande"), "16:14", { r: 3600, de: .3 }) + bulle(0, docu("Contrat.pdf", "1,1 Mo", "demande", 1), "16:15", { c: "suite" }) + bulle(0, docu("Visite.mov", "1,8 Go", "demande", 0, Date.now() + 5.7 * 36e5), "16:17", { c: "suite fic" }) + evt("hourglass-medium", "Chantier.mov", "Supprimé, non téléchargé", { c: "temps", b: `<button data-a="renvoiegros">Renvoyer</button>` }) + bulle(1, "Le dossier est parti", "16:20", { r: 3600, de: .3, l: "pouce" }),
  awa: () => jour("Hier") + bulle(0, unique("voc") + `<button class="couvre" data-a="ecouteune" aria-label="Écouter le vocal"></button>`, "21:10") + bulle(0, unique(1) + `<button class="couvre" data-a="unique" data-video="1" aria-label="Voir la vidéo"></button>`, "21:12") + bulle(0, UNIQUE + `<button class="couvre" data-a="unique" aria-label="Voir la photo"></button>`, "21:15") + evt("shield-check", "Capture bloquée", "la photo à vue unique", { k: "awa", c: "bien" }),
  noe: () => jour("Hier") + bulle(0, `<div class="rdv recu"><b>${ic("shield-check")}Rendez-vous sûr</b><span>Noé demande une veille jusqu'à 22:00</span><div><button data-a="veillenon">Je ne peux pas</button><button class="p" data-a="veille">Je veille</button></div></div>`.replace("sur lui ", ""), "20:40", { c: "riche" }) + bulle(0, scelle("face", "Le code de l'alarme : 7702", 0, "Où s'est-on rencontrés ?"), "20:48", { c: "prot" }) + bulle(1, "On se voit demain ?", "21:02", { e: "recu" }), sarah: () => jour("Dimanche") + evt("map-pin", "Sarah est arrivée", "à la maison, 18:32", { k: "sarah", c: "bien" }) + bulle(0, repondeur("0:18", 5), "18:52") + evt("hourglass-medium", "3 messages effacés", "sans être lus", { c: "temps", b: `<button data-a="renvoyer">Renvoyer</button>` }) + bulle(1, "Je t'envoie l'adresse", "19:30", { e: "envoye", s: "5 j" }) + proposeTheme("sarah"), notes: () => jour("Dimanche") + bulle(1, "Code du garage", "09:12", { e: "note" }) + bulle(1, listeNote("Week-end au lac", [["Tente", 1], ["Lampe"], ["Duvets"]]), "18:20", { e: "note" }) + bulle(1, VOCAL(1), "20:05", { e: "note" }) + jour("Hier") + bulle(0, "Ma nouvelle adresse : 12 rue du Lac", "18:40"),
};
const muetEn = (k) => GROUPES[k]?.canal && !GROUPES[k].a.includes("moi");
// Favoris : 5 au plus, sur une ligne en haut des contacts, dans l'ordre où on les a choisis ; rien si aucun.
const FAVORIS_MAX = 6;
const FAVORIS = new Set(["lina", "max", "sarah"]);
const favoris = () => { const l = [...FAVORIS].filter((k) => !partis.has(k) && !caches.has(k)); return l.length ? `<section class="favoris" aria-label="Favoris"><h3 class="titreg">Favoris</h3><div>${l.map((k) => `<button data-va="conversation" data-q="${k}">${av(k)}<span>${NOMS[k]}</span></button>`).join("")}</div></section>` : ""; };
const mesContacts = (q) => [["awa", "Awa"], ["lina", "Lina", 1], ["max", "Max", 1], ["noe", "Noé"], ["sarah", "Sarah", 1]].filter(([k, n]) => !partis.has(k) && !caches.has(k) && (sobre(n).startsWith(q) || COMPTE[k].startsWith(q))).map(([k, n, v]) => `<button class="li ct" data-va="conversation" data-q="${k}">${avs(k)}<span class="m"><b>${nomc(k, n)}${pastille(k)}</b><span>@${COMPTE[k]}</span></span></button>`).join("");
const sobre = (t) => t.toLowerCase().normalize("NFD").replace(/[^a-z0-9._]/g, "");
const ECRANS = {
  discussions: (x) => `<div class="ecran"><h1 class="vhid">Discussions</h1><div class="nappe"><div class="rech"><label class="cherche">${ic("magnifying-glass")}<input data-s="discus" enterkeyhint="search" placeholder="Rechercher" aria-label="Rechercher une conversation, un groupe, un message, un fichier ou un jour" autocomplete="off"></label><button class="notesr" data-a="mesnotes" aria-label="Mes notes, pour moi seul">${ic("notebook")}${nbNotes()}</button></div>${horsReseau()}${barreFiltres()}
    <div class="defile"><div class="liste">${!rienIci() && revele && caches.size ? `<section class="cachees" aria-label="Discussions cachées"><header>${duo2("eye-slash")}<b>Discussions cachées</b><button data-a="refermec">Masquer</button></header>${listeDe(x, caches)}</section>` : ""}${!rienIci() && archives.size ? `<button class="arch" data-va="archives">${ic("archive")}<b>Archivées</b><span class="rangv">${[...archives].slice(0, 3).map((k) => av(k)).join("")}</span><small>${archives.size}</small>${ic("caret-right")}</button>` : ""}${(rienIci() ? [] : classees()).filter((l) => l[0] !== "notes" && !range(l[0]) && filtree(l)).map((l) => rangee(l, x)).join("") || (rienIci() ? vide("chat-circle-dots", "Aucune discussion", "Les discussions s'affichent ici, puis s'effacent.", "Nouvelle discussion", 'data-a="nouveau"') : `<p class="rien">${filtre ? "Cette catégorie est vide" : "Aucune discussion"}</p>`)}</div><div class="resul"></div></div></div></div>`,
  contacts: () => `<div class="ecran"><h1 class="vhid">Contacts</h1><div class="nappe"><div class="rech"><label class="cherche">${ic("magnifying-glass")}<input data-s="contact" placeholder="Rechercher" aria-label="Rechercher ou ajouter un contact" autocapitalize="off" autocomplete="off" spellcheck="false"><small aria-live="polite"></small></label><button class="rond" data-va="profil" data-dou="contacts" aria-label="Mon QR code">${ic("qr-code")}</button><button class="rond ajc" data-a="demandes" aria-label="Demandes de contact">${ic("user-plus")}${nbDem()}</button></div><div class="defile">${!mesContacts("") ? `<div class="liste"></div>` + vide("users", "Ajouter un contact", "Saisir un nom de compte en haut, ou scanner un QR code.", "Scanner un code", 'data-va="profil" data-dou="contacts"') : moments() + favoris() + `<div class="liste">${mesContacts("")}</div>`}<div class="resul"></div></div></div></div>`,
  profil: () => `<div class="ecran profil"><div class="tete"><button class="rond" data-va="${dou}" data-r="1" aria-label="Retour">${ic("caret-left")}</button><h1>Mon profil</h1></div><div class="nappe"><div class="defile">
    <div class="carte"><label class="mapho" aria-label="Changer ma photo">${av("moi")}<i>${ic("camera")}</i><input type="file" accept="image/*" data-s="maphoto"></label><label><input value="${esc(nomMoi)}" aria-label="Nom affiché" maxlength="40" enterkeyhint="done"></label><p>@${COMPTE.moi}${astre("moi")}<button data-a="infonom" aria-label="À quoi sert chaque nom">i</button></p><div class="qrv"><span>${codeQR()}</span><svg aria-hidden="true"><rect pathLength="1"/><rect pathLength="1"/></svg></div><p class="qrd">${ic("arrows-clockwise")}Nouveau QR code<b></b></p></div>
    <button class="gros scanp" data-a="scanner">${ic("scan")}Scanner un code</button></div></div></div>`,
  conversation: (x) => `<div class="ecran conv"><div class="fil"></div><div class="ctete"><button class="rond verre" data-va="discussions" data-r="1" aria-label="Retour">${ic("caret-left")}</button><div class="quip"><button class="qui verre" data-a="fiche">${avs(x.qui)}<span><b>${nomc(x.qui)}${pastille(x.qui)}</b>${BLOQUEPAR.has(x.qui) ? "" : presence(x.qui)}</span></button>${boutonDirect(x.qui)}</div>${x.debut && x.reduit ? "" : x.qui === "notes" ? `<div class="paire verre"><button class="rond" data-a="cherchenote" aria-label="Rechercher dans mes notes">${ic("magnifying-glass")}</button></div>` : muetEn(x.qui) || BLOQUEPAR.has(x.qui) ? "" : `<div class="paire verre ${maille || HORSC[x.qui] ? "gris" : ""}"><button class="rond" ${HORSC[x.qui] ? 'data-a="pasappel"' : 'data-va="appel"'} aria-label="Appel vocal">${ic("phone!")}</button><button class="rond" ${HORSC[x.qui] ? 'data-a="pasappel"' : 'data-va="appel" data-video="1"'} aria-label="Appel vidéo">${ic("video-camera!")}</button></div>`}</div>${horsContact(x.qui) || barreArch(x.qui)}${maille || horsLigne ? horsReseau(x.qui) : ""}
    <div class="pose"><button class="descend rond verre"><b></b>${ic("caret-left")}</button>${muetEn(x.qui) || BLOQUEPAR.has(x.qui) || blocage ? `<p class="lecture verre">${blocage ? ic("prohibit") + `Bloqué jusqu'au ${blocage}` : BLOQUEPAR.has(x.qui) ? ic("prohibit") + "Vous avez été bloqué" : ic("megaphone-simple") + "Seuls les administrateurs écrivent"}</p></div></div>` : `<div class="saisie">${x.qui === "notes" ? `<button class="rond verre" data-a="listenote" data-neuve="1" aria-label="Nouvelle liste à cocher">${ic("list-checks")}</button>` : `<button class="rond verre" data-a="joindre" aria-label="Joindre">${ic("plus")}</button>`}<div class="barre verre"><label class="champ"><textarea rows="1" placeholder="Message" aria-label="Message" enterkeyhint="send"></textarea></label><button data-a="emojis" aria-label="Émojis" aria-expanded="false">${ic("smiley")}</button></div>${x.qui === "notes" ? "" : `<button class="rond verre ${loin(x.qui) ? "gris" : ""}" data-a="photo" aria-label="Appareil photo">${ic("camera")}</button>`}<button class="rond fort ${loin(x.qui) ? "gris" : ""}" data-a="micro" aria-label="Message vocal">${ic("microphone!")}</button></div></div></div>`}`,
  appel: (x) => { const t = (i, n, a, p) => `<button data-a="${a}" ${p === undefined ? "" : `aria-pressed="${p}"`}><span>${ic(i)}</span>${n}</button>`;
    return `<div class="ecran appel"><button class="rond reduit verre" data-a="reduire" aria-label="Réduire l'appel">${ic("arrows-in-simple")}</button><button class="rond cachec verre" data-a="cachecams" aria-pressed="false" aria-label="Cacher les petites caméras">${ic("oeil-cam")}${ic("oeil-cam-barre")}</button><button class="rond enrb verre" data-a="enrappel" aria-label="Enregistrer l'appel">${ic("record")}</button><p class="chf">${ic("lock-simple!")}Chiffré de bout en bout</p><h1>${NOMS[x.qui]}</h1><p class="chrono"><time></time></p>${ipVisible(x.qui)}<div class="voixrond"><canvas aria-hidden="true"></canvas>${avs(x.qui)}</div>
    <div class="touches verre cinq"><button class="poignee" data-a="plietouches" aria-label="Réduire ou montrer les boutons"></button>${t("speaker-high!", "Son", "hautp", !!x.hp)}${t("microphone!", "Micro", "coupe", false)}${t("video-camera!", "Caméra", "camera", false)}<button class="voixb" data-a="voix" aria-pressed="${(x.voix ||= voixDefaut) !== "Normale"}"><span>${ic("user-sound")}</span><em>${voixNom(x.voix)}</em></button>${t("user-plus", "Ajouter", "ajouteappel")}<button class="fin" data-fin="1" data-va="conversation" data-r="1" aria-label="Raccrocher"><span>${ic("phone-x!")}Raccrocher</span></button></div></div>`; },
};
const ONGLETS = [["appels", "phone", "Appels"], ["famille", "map-trifold", "Carte"], ["contacts", "users", "Contacts"], ["discussions", "chat-circle-dots", "Discussions"], ["reglages", "gear-six", "Réglages"]];

// Le bouton d'action reste au même endroit sur les trois écrans ; seul ce qu'il crée change.
// Écran vide : une image, une phrase, un seul bouton pour commencer.
const vide = (i, t, d, b, a) => `<div class="videe" style="--motif:${motifDe("ouverture")}"><span>${ic(i)}</span><b>${t}</b><p>${d}</p><button class="gros" ${a}>${b}</button></div>`;
// Sans réseau : un seul bandeau, au même endroit partout.
// Mode sans réseau : les téléphones proches relaient ; « Je vais bien » prévient la famille en un geste.
const horsReseau = (q) => maille ? `<div class="horsl maille" role="status">${ic("broadcast")}<span>${APORTEE.has(q) ? `Sans réseau. ${NOMS[q]} est à portée.` : "Sans réseau, par les téléphones proches"}</span><button class="info" data-a="infomaille" aria-label="Fonctionnement">i</button>${q ? "" : `<button class="bt" data-a="jevaisbien">Je vais bien</button>`}</div>` : horsLigne ? `<p class="horsl" role="status">${ic("wifi-slash")}Pas de réseau</p>` : "";
// Seul un message écrit s'épingle, et va dans les notes : ni photo, ni vidéo, ni fichier, ni vocal.
const notable = (b) => !secret(b) && !b.matches(".photo,.riche") && !$(".voc,.docu,.sond,.rdv,.tempo,.cartec,.minicarte,.listen", b);
// Mes notes : mes textes et mes vocaux, des listes à cocher, et ce que je garde en haut. Une note gardée laisse sa place marquée, et y revient.
const ligneNote = (t, on) => `<button role="checkbox" aria-checked="${!!on}" data-a="cochenote"><i class="rv">${ic("check")}</i><span>${t}</span></button>`;
const listeNote = (titre, l) => `<div class="listen">${titre ? `<b>${titre}</b>` : ""}${l.map(([t, on]) => ligneNote(t, on)).join("")}</div>`;
const gardeHaut = (f, b) => { if (b.matches(".tenueh")) { b.classList.remove("tenueh"); b.place?.isConnected ? b.place.replaceWith(b) : f.append(b); return; } b.place = document.createComment(""); b.before(b.place); if (!$(".enhaut", f)) f.insertAdjacentHTML("afterbegin", `<span class="jour enhaut">${ic("push-pin!")}En haut</span>`); ($$(".tenueh", f).at(-1) || $(".enhaut", f)).after(b); b.classList.add("tenueh"); };
const trieNotes = (x, q) => { const f = x.filDe("notes"); f.classList.toggle("trie", !!q); $(".vide", f)?.remove(); let n = 0; $$(".b", f).forEach((b) => { const oui = !q || plat(texteDe(b) + (b.dataset.nom || "")).includes(q); b.classList.toggle("horsq", !oui); n += oui; }); if (!n && q) f.insertAdjacentHTML("beforeend", `<p class="vide" role="status">Aucune note trouvée</p>`); };
const EPI = `<i class="epi"><svg viewBox="0 0 10 10" preserveAspectRatio="none" aria-hidden="true"><path d="M0 0C3 0 .8 10 5 10S7 0 10 0Z"/></svg>${ic("push-pin!")}</i>`;
const ACTION = { discussions: ["plus", "Nouvelle discussion", "nouveau"], appels: ["phone-plus", "Nouvel appel", "nvappel"] };

// Image vidéo d'exemple : une personne hors mise au point (aucune photo d'une vraie personne).
const portrait = (q) => { const l = q === "l"; return `<svg viewBox="0 0 390 844" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><filter id="fl${q}" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="${l ? 15 : 17}"/></filter><linearGradient id="fg${q}" x2=".4" y2="1"><stop stop-color="${l ? "#E9C9A8" : "#9FB6C4"}"/><stop offset="1" stop-color="${l ? "#7A4B42" : "#2C4252"}"/></linearGradient></defs><rect width="390" height="844" fill="url(#fg${q})"/><g filter="url(#fl${q})"><rect x="${l ? 20 : 250}" y="90" width="120" height="300" fill="${l ? "#FFF3DC" : "#E6F1F5"}"/><circle cx="${l ? 330 : 60}" cy="190" r="30" fill="#FFD9A0"/><circle cx="${l ? 300 : 110}" cy="280" r="17" fill="#FFC27A"/><path d="${l ? "M96 700C70 380 130 230 200 230S330 380 304 700Z" : "M118 330C110 230 160 205 202 205S292 230 282 330Z"}" fill="#2E1D1C"/><path d="M-20 900C-10 640 110 590 200 590S400 640 410 900Z" fill="${l ? "#C64D5E" : "#1D6E76"}"/><path d="M165 480H235V620Q200 650 165 620Z" fill="#B97F66"/><ellipse cx="200" cy="395" rx="76" ry="104" fill="#DDA486"/><ellipse cx="180" cy="370" rx="40" ry="62" fill="#EFC0A0"/><path d="${l ? "M122 380C120 270 160 262 205 262S282 280 280 390C262 320 220 300 190 302S136 330 122 380Z" : "M124 350C118 250 170 242 204 242S290 256 278 350C264 300 236 290 200 290S140 300 124 350Z"}" fill="#2E1D1C"/></g></svg>`; };

class App {
  attendus = new Set();
  constructor(hote, depart, theme, qui) {
    this.qui = qui || "lina"; this.themes = theme ? { [this.qui]: theme } : {}; this.retard = new Map(); this.brouillons = {}; this.fils = {}; this.durees = {}; this.muet = {}; this.minuteries = [];
    hote.innerHTML = `<div class="app crec"><div class="fondec"></div>${BARRE}<div class="corps" style="display:contents"></div></div><div class="fant" aria-hidden="true"></div>`;
    this.el = $(".app", hote); this.corps = $(".corps", hote); this.fant = $(".fant", hote); if (typeof gestes !== "undefined") gestes(this);
    this.el.addEventListener("click", (e) => this.touche(e) || this.clic(e));
    this.el.addEventListener("contextmenu", (e) => { const b = e.target.closest(".b"); const l = !b && e.target.closest(DISC); if (b || l) e.preventDefault(); if (b) this.menu(b); else if (l) ACT.menudisc(this, l); });
    // Une personne est agrandie : glisser le doigt sur les petites caméras change celle qu'on voit en grand.
    // Appui long sur les petites caméras : on déplace leur colonne où on veut. Sans appui long, glisser change la personne vue en grand.
    const PETITE = ".zoomee .caze:not(.zoom,.moivu)";
    this.el.addEventListener("pointerdown", (e) => { const z = e.target.closest(PETITE); if (!z) return; const c = z.parentNode, g = this.geste = { n: $$(PETITE, c).indexOf(z), x: e.clientX, y: e.clientY };
      g.t = setTimeout(() => { g.porte = true; c.classList.add("porte"); }, 350); });
    this.el.addEventListener("pointermove", (e) => { const g = this.geste; if (!g || !e.buttons) return; const mx = e.clientX - g.x, my = e.clientY - g.y, c = $(".cazes", this.el);
      if (g.porte) { this.glisseZ = Date.now(); g.lx = e.clientX; g.ly = e.clientY; c.style.setProperty("--dx", mx + "px"); c.style.setProperty("--dy", my + "px"); return; }
      if (Math.hypot(mx, my) < 10) return; clearTimeout(g.t); const z = document.elementFromPoint(e.clientX, e.clientY)?.closest(PETITE), n = z ? $$(PETITE, c).indexOf(z) : g.n; if (n !== g.n) { g.n = n; this.glisseZ = Date.now(); ACT.zoomcaze(this, z); } });
    // Lâchée, la colonne se range le long du bord le plus proche : à droite, à gauche, en haut ou en bas.
    const lache = () => { const g = this.geste; if (!g) return; clearTimeout(g.t); const c = $(".cazes", this.el); this.geste = null; if (!c) return; c.classList.remove("porte");
      if (g.porte && g.lx !== undefined) { this.glisseZ = Date.now(); const r = c.getBoundingClientRect(), fx = (g.lx - r.left) / r.width, fy = (g.ly - r.top) / r.height, d = [["d", 1 - fx], ["g", fx], ["h", fy], ["b", 1 - fy]].sort((a, b) => a[1] - b[1])[0][0]; c.dataset.bord = d; } c.style.removeProperty("--dx"); c.style.removeProperty("--dy"); };
    this.el.addEventListener("pointerup", lache); this.el.addEventListener("pointercancel", lache);
    this.el.addEventListener("pointerdown", (e) => { const b = e.target.closest(".b"); clearTimeout(this.appui); this.long = false; if (e.target.closest(".onglets [data-va=reglages]")) this.appui = setTimeout(() => { this.long = true; ACT.identites(this); }, 420); const tri = { discussions: "choisirdisc", appels: "choisirappels" }[e.target.closest(".onglets [data-va]")?.dataset.va]; if (tri) this.appui = setTimeout(() => { this.long = true; navigator.vibrate?.(8); ACT[tri](this); }, 420); const fl = e.target.closest("[data-a=filtre]"); if (fl?.dataset.i > 0) this.appui = setTimeout(() => { this.long = true; ACT.liste(this, fl); }, 420); if (e.target.closest(".reacs")) { const m = e.target.closest(".b"); this.appui = setTimeout(() => { this.long = true; ACT.quireac(this, m); }, 420); } if (e.target.closest(".trb.lg")) this.appui = setTimeout(() => { this.long = true; ACT.langues(this); }, 420); const em = e.target.closest(".emos.tous [data-e]"); if (em) this.appui = setTimeout(() => { this.long = true; favEmo(this, em.dataset.e); }, 420); const env = e.target.closest("[data-a=envoie],[data-a=envoiephoto],[data-a=envoievoc]"); if (env && !this.edite) this.appui = setTimeout(() => { this.long = true; ACT.protege(this, env.dataset.a); }, 420); if (e.target.closest("[data-a=micro]") && !horsPortee(this, "vocal")) { this.micro(); this.tient(e); } if (b && !e.target.closest("button")) { this.appui = setTimeout(() => this.menu(b), 420); this.glisse(b, e); } const pr = e.target.closest(".idg.pr"); if (pr) glisse(this, e, () => pr, true); const ct = e.target.closest(".li.ct"); if (ct) glisseContact(this, ct, e); const ap = e.target.closest(".appels .li"); if (ap && !e.target.closest(".seek")) glisseAppel(this, ap, e); const l = e.target.closest(DISC); if (l) { this.appui = setTimeout(() => { this.glissee = true; ACT.menudisc(this, l); }, 420); glisseLigne(this, l, e); } });
    for (const n of ["pointerup", "pointermove", "pointercancel"]) this.el.addEventListener(n, (e) => { if (n !== "pointermove" || Math.abs(e.movementY) > 3) clearTimeout(this.appui); });
    this.el.addEventListener("input", (e) => { if (e.target.closest(".profil") && !e.target.dataset.s) nomMoi = e.target.value.trim() || nomMoi; else if (e.target.dataset.s) SAISIE[e.target.dataset.s](this, e.target); else if (e.target.closest(".champ")) { this.bouton(); this.guette(e.target); } });
    this.el.addEventListener("keydown", (e) => { if (e.target.closest(".feuille") && e.target.matches("textarea")) return; if (e.key === "Enter" && e.target.matches("textarea")) { if (!e.shiftKey && !e.isComposing) { e.preventDefault(); this.envoie(); } } else if (e.key === "Enter" && e.target.matches("input")) e.target.dataset.s === "discus" ? chercheCode(this, e.target) : e.target.closest(".motc") ? $("button", e.target.parentNode).click() : e.target.blur(); });
    this.va(depart); document.addEventListener("visibilitychange", () => document.hidden && this.oublieLus()); $$(".nappe,.fil,.b", this.el).forEach((b) => (b.style.animation = "none"));
  }
  plus(f, ms) { this.minuteries.push(setTimeout(f, ms)); }
  teinte(force, el = this.el, nom = this.nom) { const t = nom === "montheme" ? "essai" : (["conversation", "appel", "groupe"].includes(nom) && this.themes[this.qui]) || themeApp; if (el.dataset.teint === t && !force) return; el.dataset.teint = t; const f = $(".fondec", el).style; f.backgroundImage = `url(${fond(t, nuitOn())})`; peinsCouleurs(el, t); }
  // Une discussion garde son contenu ; ce qui a expiré pendant l'absence n'est plus là.
  filDe(k) { return (this.fils[k] ??= (() => { const d = document.createElement("div"); d.className = k === "notes" ? "fil notes" : "fil"; d.innerHTML = FILS[k] && !BLOQUEPAR.has(k) ? FILS[k]() : ""; $$(".sond", d).forEach(compteS); if (k === "notes") gardeHaut(d, $(".b", d)); return d; })()); }
  ouvreFil() {
    const n = this.filDe(this.qui); $(".nonlus", n)?.remove();
    // Arrivée en bas, sur le dernier message. Si le premier message pas encore vu est plus haut que l'écran, une bulle flottante
    // « 2 messages non lus » le dit en haut et y remonte d'un toucher ; elle part dès qu'il a été vu.
    const nb = vues.has(this.qui) || SYSTEMES.has(this.qui) ? 0 : rangees.find((l) => l[0] === this.qui)?.[5], neuf = nb > 0 && $$(".b:not(.moi)", n).slice(-nb)[0], s = nb > 1 ? "s" : "";
    if (neuf) neuf.insertAdjacentHTML("beforebegin", sys(`${nb} message${s} non lu${s}`, "", "nonlus")); vues.add(this.qui);
    $$(".b", n).forEach((b) => { if (finDe(b) < Date.now() || b.matches(".efface,.plie")) b.remove(); else pose(b); }); $$(".b[data-de]", n).forEach((b) => { b.hidden = this.qui !== "notes" && bloquee(b.dataset.de); });
    const neuves = this.qui === "notes" && notesNeuves; if (this.qui === "notes") trieNotes(this, ""), notesNeuves = 0, n.onclick = (e) => { const b = e.target.closest(".b"); if (b && !this.glissee && !e.target.closest("button,a,.photo") && !$(".menu,.barchoix", this.el)) this.menu(b); }; $(".fil", this.el).replaceWith(n); n.scrollTop = $(".tenueh", n) && !neuves ? 0 : n.scrollHeight; n.dataset.ht = n.clientHeight;
    $(".monte", this.el)?.remove(); if (neuf) { n.insertAdjacentHTML("beforebegin", `<button class="monte">${ic("arrow-up")}${nb} message${s} non lu${s}</button>`); $(".monte", this.el).onclick = () => n.scrollTo({ top: $(".nonlus", n).offsetTop - 130, behavior: "smooth" }); }
    this.descente(n);
    this.veille = setInterval(() => { $$(".sond[data-t],.rdv.bien[data-t]", n).forEach((s) => (s.matches(".rdv") || s.dataset.t < Date.now()) && this.tenu(s)); $$(".b[data-fin]:not(.efface,.epingle)", n).forEach((b) => finDe(b) < Date.now() && this.efface(b)); $$(".b.epingle[data-epin]:not(.efface)", n).forEach((b) => b.dataset.epin < Date.now() && this.finEpingle(b)); }, 200);
  }
  epinglees(q = this.qui) { const l = this.fils[q] ? $$(".b.epingle:not(.efface)", this.fils[q]) : []; l.forEach((b) => { if (!b.dataset.epin) { b.dataset.epin = Date.now() + (b.matches(".mienne") ? 24 : 17) * 36e5; pose(b); } }); return l; }
  // Au bout des 24 h, le message quitte la discussion et entre dans les notes de qui a mis l'épingle, à gauche, sans jamais dire de qui il vient.
  finEpingle(b) {
    if (b.matches(".mienne") && notable(b)) {
      const c = b.cloneNode(true), f = this.filDe("notes");
      c.className = `b ${b.matches(".geant") ? "geant" : ""}`; Object.keys(c.dataset).forEach((k) => delete c.dataset[k]);
      $$(".epi,.reaction,.reacs,.co,.mince,.de", c).forEach((e) => e.remove());
      if ($$(".jour", f).at(-1)?.textContent !== "Aujourd'hui") f.insertAdjacentHTML("beforeend", jour("Aujourd'hui")); f.append(c); notesNeuves++; this.dit("Gardé dans mes notes", 0, 0, "notebook");
    }
    this.efface(b); }
  depingle(b) { b.classList.remove("epingle", "mienne", "parautre"); delete b.dataset.epin; $(".epi", b)?.remove(); pose(b); }
  // Plus bas que l'écran : un bouton rond ramène au dernier message, avec le nombre de non lus qui restent à voir.
  descente(n) {
    const b = $(".descend", this.el); if (!b) return;
    const vois = () => { const bas = n.scrollTop + n.clientHeight - 90, u = $(".nonlus", n); let nb = 0; for (let x = u?.nextElementSibling; x; x = x.nextElementSibling) nb += x.matches(".b:not(.moi)") && x.offsetTop > bas; b.classList.toggle("vu", n.scrollHeight - n.scrollTop - n.clientHeight > 24); const m = $(".monte", this.el); if (m && u) { if (u.offsetTop >= n.scrollTop + 60) m.remove(); else m.classList.add("vu"); } $("b", b).textContent = nb || ""; b.setAttribute("aria-label", nb ? `Aller en bas, ${nb} non lu${nb > 1 ? "s" : ""}` : "Aller en bas"); };
    n.onscroll = vois; b.onclick = () => n.scrollTo({ top: n.scrollHeight, behavior: "smooth" }); vois();
  }
  dessine(nom) {
    const k = ONGLETS.findIndex((o) => o[0] === nom), ac = ACTION[nom];
    return ECRANS[nom](this) + (ac ? `<button class="plus verre" data-a="${ac[2]}" aria-label="${ac[1]}">${ic(ac[0])}</button>` : "") + (k >= 0 ? `<nav class="onglets verre" style="--n:${ONGLETS.length}"><i class="goutte"></i>${ONGLETS.map((o, i) => `<button data-va="${o[0]}" ${i === k ? 'aria-current="page"' : ""} ${o[0] === "reglages" ? `aria-label="${o[2]}${ailleurs() ? `, ${ailleurs()} messages non lus sur les autres identités` : ""}"` : ""}>${o[0] === "appels" && k !== i && !videTout && !apercus.has("appels") ? `<b class="nb" aria-label="1 appel manqué">1</b>` : ""}${o[0] === "contacts" && k !== i ? nbDem() : ""}${o[0] === "reglages" ? idav(idc, 0, 1) : ic(i === k && ICONES[o[1] + "!"] ? o[1] + "!" : o[1]) + o[2]}</button>`).join("")}</nav>` : "");
  }
  // L'écran d'avant, montré sous le doigt pendant un retour depuis le bord : une image, rien n'y est vivant.
  dessous(nom) {
    const d = this.el.cloneNode(), a = this.el; d.classList.add("dessous"); d.inert = true; d.dataset.ecran = nom; d.style.cssText += `;left:${a.offsetLeft}px;top:${a.offsetTop}px;width:${a.offsetWidth}px;height:${a.offsetHeight}px`;
    d.innerHTML = `<div class="fondec"></div>${BARRE}${$(".barrec", this.el)?.outerHTML || ""}${this.dessine(nom)}`; a.before(d); this.teinte(true, d, nom); $(".onglets", d)?.style.setProperty("--k", ONGLETS.findIndex((o) => o[0] === nom));
    if (nom === "conversation") { const f = this.filDe(this.qui).cloneNode(true); $(".fil", d).replaceWith(f); f.scrollTop = f.scrollHeight; }
    const nm = $(".nommoi", d); if (nm) nm.innerHTML = nomc("moi", nomMoi); $$(".verre", d).forEach(Verre); return d;
  }
  va(nom, { retour, video, qui } = {}) {
    if (this.essaiT && (nom !== "conversation" || qui && qui !== this.essaiT.q)) finApercu(this);
    if (nom === "conversation" && qui && verrous.has(qui) && this.libre !== qui) return deverrouille(this, qui);
    if (nom === "appel" && maille) return this.dit("Pas d'appel sans réseau", 0, 0, "broadcast");
    if (this.nom === "conversation" && nom !== "conversation" && BLOQUEPAR.has(this.qui)) partis.add(this.qui);
    if (!["conversation", "appel", "groupe", "pave"].includes(nom)) this.libre = null; this.sort($(".dit", this.el), { opacity: 0 }, T1); if (!["discussions", "famille"].includes(nom)) revele = false;
    // Un vocal en lecture continue quand on change d'écran ; un appel le met en pause ; une seule écoute ou protégé, il s'arrête.
    if (this.joue) { const b = this.joue; if (["appel", "entrant"].includes(nom)) this.ecoute(b); if (this.nom === "conversation" && this.el.contains(b) && b.closest(".fil") && !b.closest(".prot,.msgouv")) this.voc = { b, qui: this.qui }; else if (!this.voc) this.joue = null; }
    this.vocal = null; $(".prisevue", this.el)?.remove(); this.minuteries.forEach(clearTimeout); this.minuteries = []; cancelAnimationFrame(this.raf); clearInterval(this.sec); clearInterval(this.veille); tonalite(nom === "entrant" ? "Sonnerie" : ""); if (this.nom === "conversation") { if ($(".tri", this.el)) ACT.finchoix(this); this.oublieLus(); const t = $(".champ textarea", this.el)?.value.trim(); if (t && !this.edite) this.brouillons[this.qui] = t; else delete this.brouillons[this.qui]; if (this.edite) this.finEdite(); } if (qui) { if (nom === "appel" && qui !== this.enCours) { this.debut = 0; this.preuve = null; } this.qui = qui; } if (nom === "conversation" && this.voc?.qui === this.qui) this.voc = null;
    const av0 = this.nom; if (av0 !== nom) (av0 === "discussions" ? rangees.map(([k]) => k) : [av0]).forEach((k) => apercus.add(k)); this.nom = nom; this.el.dataset.ecran = nom; this.ferme(); this.teinte();
    const neuf = av0 !== nom && !this.net, ko = ONGLETS.findIndex((o) => o[0] === av0), plein = (n) => ["appel", "entrant", "ouverture", "bienvenue", "pave", "verrouille", "dehors"].includes(n), vieux = neuf && av0 && !fige() && $(".ecran", this.el), page = vieux && $(":scope>.nappe,:scope>.fil", vieux), r0 = page && this.boite(page), haut0 = page && page.scrollTop, barres = vieux ? $$(".onglets,.plus", this.el) : []; if (page) $$(".defile", page).forEach((d) => (d.dataset.h = d.scrollTop));
    const k = ONGLETS.findIndex((o) => o[0] === nom);
    this.corps.innerHTML = this.dessine(nom);
    // On avance vers la droite, on revient vers la gauche ; d'un onglet à l'autre, dans le sens de la barre ; un appel grandit sur place.
    const ec = $(".ecran", this.el), sens = retour ? -1 : k >= 0 && ko >= 0 ? Math.sign(k - ko) : 1;
    if (neuf) { ec.classList.add("arrive"); ec.style.setProperty("--dx", plein(nom) || plein(av0) ? "0px" : sens * (k >= 0 && ko >= 0 ? 14 : 24) + "px"); ec.style.setProperty("--s0", plein(nom) ? 1.04 : plein(av0) ? .97 : 1); }
    if (page) this.quitte(vieux, page, r0, haut0, plein(nom) || plein(av0) ? 0 : sens); if (k < 0) barres.forEach((b) => this.sort(b, { opacity: 0 }, T1));
    const n = $(".onglets", this.el); if (n) { n.style.setProperty("--k", this.ong ?? k); n.offsetWidth; n.style.setProperty("--k", k); this.ong = k; if (neuf && ko < 0 && av0) n.classList.add("nv"); }
    $$(".rang>[aria-checked=true],.polices>[aria-checked=true],.motifs>[aria-checked=true]", this.el).forEach((b) => (b.parentNode.scrollLeft = b.offsetLeft - (b.parentNode.clientWidth - b.offsetWidth) / 2));
    $$(".verre", this.el).forEach(Verre);
    if (nom === "conversation") { this.ouvreFil(); const t = this.brouillons[this.qui], i = $(".champ textarea", this.el); if (t && i) { i.value = t; this.bouton(); } }
    finEnr(this, nom); if (nom === "appel") demandeEnr(this); if (nom === "discussions") bordsFiltres(this); if (nom === "famille") { tientSos(this); poseMini(this); } if (nom === "appels") vuAppels(this); if (nom === "profil") vieQR(this); if (nom === "ancienne") vieMaj(this); if (nom === "ouverture" || nom === "bienvenue") { entree(this); if (nom === "ouverture") envol(this, OPT.delai[3] === 4 ? "sans" : "verrou"); else if (!av0) envol(this, "premier"); }
    if (nom === "entrant") this.anneau(); if (this.raccroche) { this.raccroche = false; tonalite("Fin"); } if (nom === "guide") demoEfface(this); if (nom !== "dehors") $(".popa", this.el)?.remove();
    this.barrec();
    const nm = $(".nommoi", this.el); if (nm) nm.innerHTML = nomc("moi", nomMoi);
    if (nom === "appel") { this.salle0 = this.salle; this.salle = null; const encore = this.debut && this.filme; this.filme = false; this.appel(); if (encore) { this.camera(); this.sacamera(); } else if (video) { this.camera(); if (!this.salle && this.debut) { $(".moimeme", this.el).classList.add("pleine"); this.plus(() => { this.sacamera(); $(".moimeme", this.el)?.classList.remove("pleine"); }, 1500); } else $(".moimeme", this.el)?.classList.add("pleine"); } }
  }
  clic(e) {
    if (Date.now() < this.sourd) return;
    if (this.glissee) { this.glissee = false; return; }
    if (this.long) { this.long = false; return; }
    const vue = e.target.closest(".b.photo .vue"); if (vue) return this.gardee = vue.parentNode, vision(this, `<img src="${vue.src}" alt="${vue.alt}">${$(".lecv", vue.parentNode) ? `<div class="film"><i></i></div>` : ""}${marqueGrand(vue.closest(".b"))}${vue.closest(".moi") ? "" : `<button class="telg" data-a="enregistre">${ic("download-simple")}Télécharger</button>`}`, null, "", vue);
    const z = e.target.closest(".films .caze:not(.moivu)"); if (z) return Date.now() - this.glisseZ < 400 || ACT.zoomcaze(this, z);
    const jl = e.target.closest(".jl"), og = e.target.closest(".idg.ouverte"); const bc = e.target.closest(".feuille .bcl"); if (!e.target.closest(".jl,.mode,.bcl")) this.finbulle?.(); if (bc) return ACT.infobulle(this, bc);
    if (jl && !jl.closest(".ctete")) return ACT.infobulle(this, jl); if (og && !e.target.closest(".ida")) return idouvre(og, false);
    const b = e.target.closest("button,.info,[data-a=cocheappel]") || e.target.closest(".trad,.orig,.transc,.barrec"); if (e.target.closest(".voile")) { if ($("[data-reste]", this.el)) return; const perdue = this.prise && $(".choisie.instant", this.el); e.target.matches(".haut") ? this.fermeCarre() : this.ferme(); if (perdue) { this.prise = null; this.dit("Photo supprimée : elle n'était pas enregistrée", 0, 0, "trash"); } return; } if (!b) return;
    if (b.dataset.dou) dou = b.dataset.dou;
    if (b.dataset.fin === "1") { this.raccroche = true; this.debut = 0; this.reduit = false; this.voix = ""; this.preuve = null; this.attendus.clear(); }
    if (b.dataset.va) return this.va(b.dataset.va, { retour: b.dataset.r, video: b.dataset.video, qui: b.dataset.q });
    const a = b.dataset.a; if (!a) return;
    ({
      nouveau: () => this.feuille(`<h2>Nouveau</h2><div class="neufs">${[["nvdisc", "Discussion", "À deux", "chats-circle"], ["nvgroupe", "Groupe", "Tous écrivent", "users-three"], ["nvcanal", "Canal", "Vous publiez", "megaphone-simple"]].map(([a, n, t, i]) => `<button data-a="${a}">${duo2(i)}<b>${n}</b><small>${t}</small></button>`).join("")}</div>`),
      fiche: () => this.lafiche(),
      infoduree: () => this.feuille(`<h2>Effacer mes messages</h2>${dits([["eye", "Après lecture,", "le contour de l'heure montre le temps qui reste"], ["clock", "Jamais ouvert :", "effacé au bout de 7 jours"], ["hourglass-medium", "Sablier :", "l'autre téléphone est éteint, il effacera à son retour"]], "")}`),
      themes: () => { const q = this.qui, g = GROUPES[q]; this.feuille(`<h2>${g ? `Thème du ${g.canal ? "canal" : "groupe"}` : "Thème"}${g ? PI : ""}</h2>${g ? `<p class="aide" hidden>Choisi par les administrateurs, pour tous les membres.</p>` : ""}<div class="vignettes rang" role="radiogroup" aria-label="Thème de cette discussion"><button role="radio" aria-checked="${!this.themes[q]}" data-a="themec" data-t="">${vignette(g ? "minuit" : themeApp)}${g ? "Par défaut" : "Celui de l'app"}</button>${vignettes(this.themes[q], "themec")}</div>${COMPTE[q] ? ligneDuo(this) : ""}<button class="ligne" data-a="nouveautheme" data-conv="1">${ic("palette")}<span>Créer un thème</span>${ic("caret-right")}</button>`); },
      // Vert : on peut redemander à la personne. Sinon il faut la reconnaître soi-même : un Face ID ne prouve que le téléphone, et on ne le connaît pas.
      code: () => { const q = this.qui, n = NOMS[q]; this.feuille(VERIF.has(q) ? `${hautFiche(q, { sous: "Identité vérifiée", actes: [], coin: "" })}<dl><dd>Le téléphone n'a pas changé. En cas de doute, ou de demande d'argent ou de code, une vérification est conseillée.</dd></dl><br><button class="ligne" data-a="vrai">${ic("user-focus")}<span>Lui demander son visage<small>Ou son empreinte, jamais un code</small></span>${ic("caret-right")}</button><button class="ligne" data-a="question">${ic("chat-circle-dots")}<span>Lui poser une question<small>Réponse à évaluer</small></span>${ic("caret-right")}</button>` : `<h2>C'est bien ${n} ?</h2><p class="aide">${PERDU.has(q) ? `Nouveau téléphone. Identité à confirmer : ${n}.` : "À faire une seule fois."} Un bouclier bleu sera ensuite sur sa photo.</p><button class="ligne" data-a="verifok">${ic("qr-code")}<span>On est ensemble<small>Scanner son code</small></span>${ic("caret-right")}</button><button class="ligne" data-a="savoix">${ic("phone")}<span>On s'est parlé<small>${PERDU.has(q) ? "Ailleurs qu'ici, et c'est bien son nouveau téléphone" : "Voix ou visage reconnu"}</small></span>${ic("caret-right")}</button><button class="ligne" data-a="question">${ic("chat-circle-dots")}<span>On est à distance<small>Lui poser une question</small></span>${ic("caret-right")}</button>`); },
      savoix: () => { const n = NOMS[this.qui], ici = this.nom === "appel"; this.feuille(`<h2>Reconnaissez-vous ${n} ?</h2><p class="aide">${PERDU.has(this.qui) ? "Demandez-lui, par un autre moyen, si son téléphone a changé." : "Sa voix ou son visage."} Une voix s'imite : au moindre doute, mieux vaut poser une question.</p><div class="deux"><button class="p" data-a="verifok">Oui, c'est ${n}</button><button data-a="${ici ? "ferme" : "question"}">${ici ? "Pas sûr" : "Poser une question"}</button></div>`); },
      muet: () => { this.muet[this.qui] = !this.muet[this.qui]; b.setAttribute("aria-checked", !this.muet[this.qui]); },
      bloquer: () => this.sur(`Bloquer ${NOMS[this.qui]} ?`, "Les messages sont effacés des deux côtés. Cette personne ne peut plus écrire, avec aucune de ses identités, et voit qu'elle est bloquée.", "Bloquer", "bloqueoui"),
      bloqueoui: () => { BLOQUES.unshift([this.qui, new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "short" })]); partis.add(this.qui); this.va("discussions", { retour: 1 }); },
      quitter: () => this.sur(`Quitter ${NOMS[this.qui]} ?`, "Plus aucun message n'est reçu. Les messages envoyés restent jusqu'à la fin de leur minuteur." + (((g) => g.a.length === 1 && g.a[0] === "moi" && g.m[1] ? ` ${NOMS[g.m[1]]} devient administrateur.` : "")(GROUPES[this.qui])), "Quitter", "retire"),
      videdisc: () => { const l = disCoches(this); this.ferme(); l.forEach((k) => { this.qui = k; this.nettoie(); effacees.add(k); }); relit(this); this.dit(l.length > 1 ? `${l.length} discussions supprimées` : "Discussion supprimée", 0, 0, "trash"); },
      vide: () => { const q = this.qui, sup = b.dataset.sup; this.ferme(); this.nettoie(); if (!sup) return; effacees.add(q); relit(this); this.dit("Discussion supprimée", 0, 0, "trash"); },
      retire: () => { partis.add(this.qui); this.va("discussions", { retour: 1 }); },
      themec: () => { const q = this.qui, t = b.dataset.t || null, duo = duos[q] === "ok", nom = t ? THEMES[t].n : GROUPES[q] ? "Par défaut" : "Celui de l'app"; if (this.themes[q] === (t || undefined)) return; delete duos[q]; this.themes[q] = t; this.coche(b); const l = $(".gr [data-a=themes] small", this.el); if (l) l.textContent = nom; const z = $(".feuille [data-a=memetheme]", this.el); if (z) z.outerHTML = ligneDuo(this); fondu(() => this.teinte()); if (GROUPES[q]) { $(".etheme", this.filDe(q))?.remove(); poseSys(this, evt("palette", `Thème : ${esc(nom)}`, "choisi par vous", { c: "etheme" })); } else if (duo) this.dit(`${NOMS[q]} garde le thème commun`, 0, 0, "palette"); },
      reacmeme: () => { const m = b.closest(".b"); this.reagit(m, b.dataset.e || m.dataset.l || m.dataset.m); },
      quireac: () => ACT.quireac(this, b.closest(".b")),
      reac: () => { const x = this.cible; this.ferme(); this.reagit(x, b.dataset.e); },
      repondre: () => { const x = this.cible; this.ferme(); this.repond(x); },
      infonom: () => this.feuille(`<h2>Deux noms</h2>${dits([["user", "Nom affiché :", "ce que voient mes contacts"], ["magnifying-glass", "Nom de compte :", "unique, il sert à me trouver"]], "")}`),
      sansrep: () => $(".cite", this.el)?.remove(),
      demandes: () => this.demandes(),
      accepte: () => this.repondDemande(b, true), refuse: () => this.repondDemande(b, false),
      vocune: () => this.vocune(), vocpause: () => this.vocpause(),
      annule: () => { if (this.defais) { const fait = this.defais(); this.defais = null; $(".dit", this.el)?.remove(); return fait || relit(this); } },
      // L'appareil photo est déjà dans la barre ; un sondage n'a de sens qu'à plusieurs.
      joindre: () => this.feuille(`<div class="tuiles" style="--n:3">${this.tuiles(maille ? tuilesMaille(this) : [["image", "Photo, vidéo", "image"], ["file-pdf", "Document", "envoiedoc"], ["map-pin", "Position", "position"], ["user-circle-plus", "Contact", "contact"], ...(GROUPES[this.qui] ? [["chart-bar", "Sondage", "sondage"]] : []), ["shield-check", "Rendez-vous sûr", "rdv"]])}</div>`),
      contact: () => this.feuille(`<h2>Envoyer un contact</h2><div class="choixc">${["awa", "lina", "max", "noe", "sarah"].filter((k) => k !== this.qui && !partis.has(k) && !caches.has(k)).map((k) => `<button class="li" data-a="envoiec" data-k="${k}">${av(k)}<span class="m"><b>${NOMS[k]}</b><span>@${COMPTE[k]}</span></span></button>`).join("")}</div>`),
      envoiec: () => { const k = b.dataset.k; this.ferme(); this.ajoute(carteC(k, 1)); },
      duree: () => { this.durees[this.qui] = +b.dataset.i; b.parentNode.style.setProperty("--k", b.dataset.i); $$("button", b.parentNode).forEach((x) => x.setAttribute("aria-checked", x === b)); },
      ferme: () => this.ferme(),
      bascule: () => b.setAttribute("aria-checked", b.getAttribute("aria-checked") !== "true"),
      ecoute: () => { const x = b.closest(".b"); if (x && !x.matches(".moi,.prot") && !x.dataset.r) { x.dataset.r = 3600; x.dataset.fin = Date.now() + 3600e3; $(".pied>span", x).insertAdjacentHTML("beforeend", ANNEAU); pose(x); } this.ecoute(b); },
      vitesse: () => { b.textContent = VITESSES[(VITESSES.indexOf(b.textContent) + 1) % 4]; b.setAttribute("aria-label", `Vitesse ${b.textContent}`); },
      bjoue: () => { this.ecoute(this.voc.b); this.barrec(); },
      bstop: () => { const v = this.voc.b; if (this.joue === v) this.ecoute(v); v.place = 0; $(".lu", v.parentNode).style.clipPath = ""; this.voc = null; this.barrec(); },
      hautp: () => { this.hp = !this.hp; b.setAttribute("aria-pressed", this.hp); },
      micro: () => { if (!e.detail && !loin(this.qui)) this.micro(); }, envoie: () => { if (this.long) this.long = false; else this.envoie(); }, envoievoc: () => { if (this.long) this.long = false; else this.envoievoc(); }, stop: () => this.jette(),
      touche: () => b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") !== "true"),
      coupe: () => { const c = b.getAttribute("aria-pressed") !== "true"; b.setAttribute("aria-pressed", c); b.innerHTML = `<span>${ic(c ? "microphone-slash!" : "microphone!")}</span>${c ? "Coupé" : "Micro"}`; },
      camera: () => this.camera(),
      suppr: () => { const c = this.cible; if (this.qui !== "notes") return ACT.demandesup(this, [c]); this.ferme(); this.oteNotes([c]); },
      supprime: () => { const l = this.supl; this.ferme(); ACT.finchoix(this); l.forEach((x, i) => setTimeout(() => b.dataset.tous ? partout(this, x, !x.matches(".moi") && GROUPES[this.qui] && $(".de", x)?.textContent) : this.efface(x, true), i * 70)); },
      autres: () => this.feuille(grilleEmo("reac")),
      emojis: () => { const n = $(".emoclav", this.el), f = $(".fil", this.el), bas = f.scrollHeight - f.scrollTop - f.clientHeight < 40; b.setAttribute("aria-expanded", !n); if (n) { n.remove(); f.style.paddingBottom = ""; } else { $("textarea", this.el).blur(); $(".saisie", this.el).insertAdjacentHTML("afterend", `<div class="emoclav">${grilleEmo("emo")}</div>`); f.style.paddingBottom = parseFloat(getComputedStyle(f).paddingBottom) + 300 + "px"; } if (bas) f.scrollTop = f.scrollHeight; },
      emo: () => { USAGE[b.dataset.e] = (USAGE[b.dataset.e] || 0) + 1; const i = $(".champ textarea", this.el); i.setRangeText(enSigne((COURT[b.dataset.e] || b.dataset.e).replace("emo/", "")), i.selectionStart, i.selectionEnd, "end"); this.bouton(); },
      copiesel: () => { navigator.clipboard?.writeText(this.choix.texte).catch(() => {}); this.fait(b, "Copié", () => this.lache()); },
      copie: () => this.fait(b, "Copié", this.nom === "bienvenue" ? null : () => this.ferme()),
      // Épinglé 24 h : tant que l'épingle est là, le message reste ; à la fin, le bandeau et le message partent ensemble, et le bandeau ne mène
      // jamais dans le vide. Retirée avant, le message reprend son propre temps, et part aussitôt s'il est déjà passé. Un seul message à la fois.
      // Rien ne s'affiche en haut de la discussion : la bulle porte sa marque, et la fiche garde l'épingle, qui ramène au message.
      epingle: () => {
        const b = this.cible, deja = b.matches(".mienne"), a = $(".b.mienne", this.el); this.ferme(); if (!notable(b)) return;
        if (a) { a.classList.remove("mienne"); if (!a.matches(".parautre")) this.depingle(a); } if (deja) return;
        b.classList.add("epingle", "mienne"); delete b.dataset.epin; if (!$(".epi", b)) b.insertAdjacentHTML("beforeend", EPI); this.dit("Dans mes notes après 24 h", 0, 0, "notebook");
      },
      relance: () => this.relance(b.closest(".b"), 0),
      // Le message lui-même, avec ses coches, puis chaque étape à sa propre heure : sans réseau, elles peuvent être très éloignées.
      infos: () => { const x = this.cible, pin = x.matches(".epingle"), lu = !!$(".co.lu", x), h = $(".pied span", x).textContent.match(/\d\d:\d\d/)[0], [recu, vu] = (x.dataset.hr || `${h},${h}`).split(","), r = +x.dataset.r, et = (i, t, d, c = "") => `<li class="${c}"><i>${ic(i)}</i><b>${t}</b><span>${d}</span></li>`;
        const c = x.cloneNode(true); c.inert = true; c.classList.remove("vient", "part", "choisi"); c.removeAttribute("data-fin"); $$(".epi,.reaction,.reacs", c).forEach((e) => e.remove());
        this.feuille(`<h2>Infos</h2><div class="msginfo"></div><ul class="infos">${et("paper-plane-right", "Envoyé", h, "ok")}${et("check", "Reçu", recu, "ok")}${lu ? et("eye", "Lu", vu, "ok") : et("eye", "Lu", "Pas encore")}</ul>${pin || r ? `<ul class="infos fins">${pin ? et("push-pin", x.matches(".mienne") ? "Épinglé" : `Épinglé par ${NOMS[this.qui]}`, dans(+x.dataset.epin, 86400)) : ""}${pin && notable(x) ? et("notebook", x.matches(".mienne") ? "Ensuite, dans mes notes" : "Ensuite, dans ses notes", "") : r ? et("timer", "S'efface", lu ? dans(finDe(x), finDe(x) > x.dataset.fin ? 86400 : r) : `${rebours(r)} après lecture`) : ""}</ul>` : ""}`); $(".msginfo", this.el).append(c); },
      modifie: () => { const x = this.cible; this.ferme(); this.edite = x; x.classList.add("encours"); this.el.classList.add("edition"); $(".saisie .barre", this.el).insertAdjacentHTML("afterbegin", `<p class="edith">Modifier le message<button data-a="finedite">Annuler</button></p>`); const i = $(".champ textarea", this.el); i.value = morceaux(x).map(avecEmo).join(""); this.bouton(); i.focus({ preventScroll: true }); },
      // Touchée, la demande s'ouvre sur place : le mot entier, ou les membres du groupe. Rien ne couvre l'écran.
      voirdem: () => ACT.demande(this, b.closest(".dem").dataset.k),
      bloque: () => { const k = b.dataset.k; if (!GROUPES[k]) BLOQUES.unshift([k, new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "short" })]); this.repondDemande(b, false); },
      unique: () => vision(this, `<img src="${paysage}" alt="${b.dataset.video ? "Vidéo" : "Photo"} à vue unique">${marqueGrand(b.closest(".b"))}${b.dataset.video ? `<div class="film"><i></i></div>` : ""}`, b.closest(".b"), "Effacée en fermant"),
    })[a]?.();
    ACT[a]?.(this, b);
  }
  demandes() { const lot = (t, d) => d.length ? `<div class="lot"><h3>${t}</h3><div class="gr">${d.map((x) => ligneDem(x)).join("")}</div></div>` : "";
        this.feuille(`<h2>Demandes</h2>${lot("Des contacts", demandes.filter((d) => d[4])) + lot("Hors contacts", demandes.filter((d) => !d[4])) || vide("user-plus", "Aucune demande", "Les demandes de contact arrivent ici.", "Scanner un code", 'data-a="scanner"')}`); }
  repondDemande(b, oui) {
    const l = b.closest(".dem"), k = (l || b).dataset.k, n = demandes.find((d) => d[0] === k)[1]; demandes = demandes.filter((d) => d[0] !== k);
    if (!l) { this.ferme(); if (!oui && demandes.length) this.demandes(); }
    else { l.inert = true; l.classList.add(oui ? "oui" : "non"); } if (l) this.plus(() => replie(l, () => { l.remove(); if (!demandes.length) this.ferme(); }), oui ? 520 : 0);
    if (oui && GROUPES[k]) { GROUPES[k].m.push("moi"); nouvelle(k, jour("Aujourd'hui") + evt("users-three", "Bienvenue dans le groupe")); }
    this.compte(); if (oui) this.dit(GROUPES[k] ? `Groupe « ${n} » rejoint` : `${n} a été ajouté aux contacts`);
  }
  // Rangée : elle file vers l'onglet Contacts, ou vers son bouton dans la page ; sinon vers le haut.
  rangeDem() {
    const e = $(".demd", this.el), p = $(".ajc", this.el) || $(".onglets [data-va=contacts] .ic", this.el); if (!e) return; const r = e.getBoundingClientRect(), q = p?.getBoundingClientRect(), k = this.el.offsetWidth / this.el.getBoundingClientRect().width, la = q?.width && !$(".feuille", this.el);
    if (fige()) return e.remove(); e.animate([{ transform: e.style.transform || "none", opacity: 1 }, { transform: la ? `translate(${(q.left + q.width / 2 - r.left - r.width / 2) * k}px,${(q.top + q.height / 2 - r.top - r.height / 2) * k}px) scale(.2)` : "translateY(-110px)", opacity: la ? .3 : 0 }], { duration: T3, easing: VITE, fill: "forwards" }).onfinish = () => { e.remove(); if (la) p.animate([{ scale: 1 }, { scale: 1.09 }, { scale: 1 }], { duration: T3 }); };
  }
  compte() { $$(".ajc,.onglets [data-va=contacts]:not([aria-current])", this.el).forEach((e) => { $(".dnb", e)?.remove(); e.insertAdjacentHTML("afterbegin", nbDem()); }); }
  coche(b) { $$("[role=radio]", b.parentNode).forEach((x) => x.setAttribute("aria-checked", x === b)); }
  // Un petit mot prend la place du titre (ou du nom, dans une discussion), puis la lui rend : rien ne se pose par-dessus l'écran.
  // Le bouton touché répond lui-même : une coche (et un mot) à sa place, puis la suite.
  fait(b, mot, suite) { const h = b.innerHTML, fond = () => fige() || b.animate([{ opacity: .35 }, {}], { duration: T2 }); b.style.minWidth = b.offsetWidth + "px"; b.classList.add("faitb"); b.innerHTML = ic("check") + mot; fond(); setTimeout(() => { if (suite) return suite(); b.innerHTML = h; b.classList.remove("faitb"); b.style.minWidth = ""; fond(); }, 420); }
  dit(t, retour, appel, i) {
    $(".dit", this.el)?.remove(); this.el.insertAdjacentHTML("beforeend", `<div class="dit" role="status">${ic(i || (retour ? "x" : appel ? "key" : "check"))}<span>${t}</span>${retour ? `<button data-a="annule">Annuler</button>` : appel ? `<button data-va="appel">Appeler</button>` : ""}</div>`);
    const d = $(".dit", this.el); setTimeout(() => { if (!d.isConnected) return; d.classList.add("fin"); setTimeout(() => d.remove(), 260); }, retour || appel ? 5000 : 3000);
  }
  // Une réaction par personne : la mienne ne remplace jamais celle de l'autre.
  // Dans un groupe : un émoji à soi, choisi dans la liste, et autant de ceux déjà affichés qu'on veut.
  reagit(b, e) { USAGE[e] = (USAGE[e] || 0) + 1; if (GROUPES[this.qui]) { let rs = JSON.parse(b.dataset.rs || "[]"); const l = rs.find((z) => z[0] === e), deja = l?.[1].includes("moi"), ote = (q) => rs.forEach((z) => { if (z[0] === q) z[1] = z[1].filter((k) => k !== "moi"); }); if (deja) ote(e); else if (l) l[1].push("moi"); else { ote(b.dataset.mien); rs.push([e, ["moi"]]); b.dataset.mien = e; } rs = rs.filter((z) => z[1].length); b.dataset.rs = JSON.stringify(rs); $(".reacs", b)?.remove(); if (rs.length) { let bas = $(".dessous", b); if (!bas) { const pied = $(".pied", b); bas = document.createElement("div"); bas.className = "dessous"; pied.before(bas); bas.append(pied); } bas.insertAdjacentHTML("afterbegin", reacs(rs, b.matches(".photo"), deja ? "" : e)); } const f = $(".fil", this.el); if (b === f.lastElementChild) f.scrollTop = f.scrollHeight; if (!deja) arrive(b); return; }
    if (b.dataset.m === e) delete b.dataset.m; else b.dataset.m = e; this.poseReac(b, b.dataset.m); }
  poseReac(b, neuf) { $(".reaction", b)?.remove(); if (b.dataset.l || b.dataset.m) $(".peau", b).insertAdjacentHTML("beforeend", reaction(b.dataset, neuf ? "neuf" : "")); const f = b.parentNode; if (b === f.lastElementChild) f.scrollTop = f.scrollHeight; if (neuf) arrive(b); }
  recoit(b, e) { if (!b.isConnected || b.matches(".efface,[hidden]")) return; b.dataset.l = e; this.poseReac(b, e); }
  // Une note ne concerne que soi : elle part sans question, « Annuler » la ramène à sa place.
  oteNotes(l) {
    const r = l.map((b) => { const c = b.cloneNode(true), ici = document.createComment(""); c.classList.remove("choisi", "tire"); c.style.transform = ""; c.place = b.place; b.before(ici); this.efface(b, true); return [ici, c]; });
    this.dit(l.length > 1 ? `${l.length} notes supprimées` : "Note supprimée", true, 0, "trash"); this.defais = () => { r.forEach(([ici, c]) => ici.replaceWith(c)); return true; }; }
  // Dans les notes, glisser vers la droite supprime ; ailleurs, d'un côté ou de l'autre, on répond.
  glisse(b, e0) {
    const note = this.qui === "notes";
    const k = this.el.offsetWidth / this.el.getBoundingClientRect().width, a = allure(); let d = 0, x0 = 0, x1, s = 1;
    suis(e0, (e) => { const v = (e.clientX - e0.clientX) * k; if (!d) { if (Math.abs(v) < 8 || Math.abs(e.clientY - e0.clientY) * k > Math.abs(v)) return; if (note && v < 0) return clearTimeout(this.appui); s = Math.sign(v); b.classList.toggle("versg", s < 0); } const x = v * s; clearTimeout(this.appui); x0 ||= x - 1; a.note(e.timeStamp, v); x1 = x - x0; d = s * Math.max(.1, resiste(Math.max(0, x1), 130)); b.style.transform = `translateX(${d}px)`; b.style.setProperty("--g", Math.min(1, x1 / 56)); b.classList.add("tire"); },
      (e) => { if (note && Math.abs(e.clientX - e0.clientX) * k > 8) avale(this); if (!d) return; b.animate([{ transform: `translateX(${d}px)` }, { transform: "none" }], elan(d, -a.v(e.timeStamp), .8)); b.style.transform = ""; b.classList.remove("tire"); if (x1 > 56 && e.type === "pointerup") note ? this.oteNotes([b]) : this.repond(b); });
  }
  resume(b) { const c = $(".peau", b).cloneNode(true); $$(".pied,.citation,.reaction,.reacs,.trb,.orig,.de", c).forEach((x) => x.remove()); return sorteDe(b) || c.textContent.trim() || "Message"; }
  repond(b) { if (!$(".saisie", this.el)) return; this.cite = this.resume(b); this.citeDe = b.matches(".moi") ? "Vous" : NOMS[this.qui]; $(".cite", this.el)?.remove(); $(".saisie", this.el).insertAdjacentHTML("beforebegin", `<div class="cite"><div class="citation"><b></b><span></span></div><button class="rond" data-a="sansrep" aria-label="Annuler la réponse">${ic("x")}</button></div>`); const z = $(".cite", this.el); $("b", z).textContent = this.citeDe; $("span", z).textContent = this.cite; $(".champ textarea", this.el)?.focus({ preventScroll: true }); }
  sur(t, d, oui, a, non = "fiche") { this.feuille(`<h2>${fine(t)}</h2><dl><dd>${d}</dd></dl><div class="deux"><button data-a="${non}">Annuler</button><button class="p danger" data-a="${a}">${oui}</button></div>`); }
  tuiles(l) { return l.map(([i, n, a, r], k) => `<button style="--i:${k}" ${r ? `class="gris" data-a="pasmaille" data-r="${r}"` : `data-a="${a || "ferme"}"`}><span>${ic(i)}</span>${n}</button>`).join(""); }
  // Place d'un élément dans l'app, dans ses propres mesures (le téléphone peut être réduit à l'écran).
  boite(e) { const a = this.el.getBoundingClientRect(), r = e.getBoundingClientRect(), k = this.el.offsetWidth / a.width || 1; return { x: (r.left - a.left) * k, y: (r.top - a.top) * k, w: r.width * k, h: r.height * k }; }
  // Ce qui sort quitte l'app tout de suite et finit son mouvement dans un calque à part : on ne peut plus le toucher, et l'app est déjà dans son nouvel état.
  sort(e, vers, ms = T2, jet) {
    if (!e) return; if (fige() || !this.el.offsetWidth) return e.remove();
    const f = this.fant, a = this.el, c = e.isConnected && getComputedStyle(e), de = c ? { transform: c.transform, opacity: c.opacity } : {};
    f.className = a.className.replace(/\b(app|ouvert)\b/g, "") + " fant"; f.dataset.teint = a.dataset.teint; f.style.cssText = a.style.cssText + `;left:${a.offsetLeft}px;top:${a.offsetTop}px;width:${a.offsetWidth}px;height:${a.offsetHeight}px`;
    f.append(e); e.animate([de, vers], { duration: ms, easing: e.matches(".page") ? "linear" : FILE, ...jet, fill: "forwards" }).onfinish = () => e.remove();
  }
  // L'écran quitté : son contenu seul glisse et s'éteint, entre les barres du nouvel écran, qui ne bougent pas.
  quitte(ecran, page, r, haut, sens) {
    const H = this.el.offsetHeight, b = (s, bas) => { const e = $(s, this.el); return e ? this.boite(e)[bas ? "y" : "h"] + (bas ? 0 : this.boite(e).y) : bas ? H : 0; }, h = b(".ecran>.tete,.ctete"), bas = b(".onglets,.pose", 1);
    const w = document.createElement("div"), p = page.matches(".fil") ? page.cloneNode(true) : page; w.className = ecran.className.replace("arrive", "") + " page"; w.style.cssText = `top:${h}px;height:${bas - h}px`;
    p.style.cssText += `;position:absolute;left:${r.x}px;top:${r.y - h}px;width:${r.w}px;height:${r.h}px`; w.append(p); this.sort(w, { opacity: 0, transform: `translateX(${-sens * 16}px)` }, T1); p.scrollTop = haut; $$(".defile", p).forEach((d) => (d.scrollTop = +d.dataset.h || 0));
  }
  // Une feuille qui en remplace une autre ne redescend pas : son bord va de l'ancienne hauteur à la nouvelle.
  feuille(h) { h = h.replace(/ ([?!:])(?=[^<>]*<)/g, "\u00a0$1"); this.alafin = null; const a = $(".feuille", this.el), ha = a?.offsetHeight; if (a) { $(".voile:not(.flou,.haut)", this.el)?.remove(); a.remove(); } this.ferme(); this.el.classList.add("ouvert"); this.el.insertAdjacentHTML("beforeend", `<div class="voile ${a ? "suite" : ""}"></div><div class="feuille verre ${a ? "suite" : ""}">${h}${h.startsWith("<h2>") && !h.includes("data-reste") ? `<button class="croixf" data-a="fermer" aria-label="Fermer">${ic("x")}</button>` : ""}</div>`);
    if (!a || fige()) return; const n = $(".feuille", this.el), d = ha - n.offsetHeight; if (d > 0) this.sort(a, { opacity: 0, transform: `translateY(${d}px)` }, T1); else if (d) n.animate([{ transform: `translateY(${-d}px)` }, { transform: "none" }], { duration: T2, easing: VITE }); }
  ferme() { this.el.classList.remove("ouvert"); $$(".voile,.feuille,.menu", this.el).forEach((x) => x.matches(".feuille") ? this.sort(x, { transform: "translateY(calc(100% + 8px))" }, T2, this.jet) : x.matches(".menu") ? this.sort(x, { opacity: 0, transform: "scale(.96)" }, T1) : (!fige() && $(".porte", x)?.animate([{}, { transform: "translateY(var(--dy))", boxShadow: "none" }], { duration: T2, easing: VITE, fill: "forwards" }), this.sort(x, { opacity: 0 }))); const f = this.alafin; if (f) { this.alafin = null; setTimeout(f); } $(".carre", this.el)?.remove(); $$(":is(.b,.li).choisi", this.el).forEach((x) => x.classList.remove("choisi")); }
  // Le plus utilisé, Copier ou Télécharger, est à droite, près du pouce. Glisser la bulle d'un côté ou de l'autre répond.
  menu(b) {
    const moi = b.classList.contains("moi"), ecrit = $(".champ", this.el), texte = !b.matches(".photo") && !$(".voc,.cartec", b), mien = b.matches(".mienne"), notes = this.qui === "notes", tenue = b.matches(".tenueh");
    // Un message protégé ne se copie pas, ne s'épingle pas : on peut seulement le supprimer.
    const prot = b.matches(".prot"), haut = prot ? [] : [ecrit && !notes && ["arrow-bend-up-left", "Répondre", "repondre"], notable(b) && !notes && [mien ? "push-pin-slash" : "push-pin", mien ? "Retirer" : "Épingler", "epingle"], notes && [tenue ? "push-pin-slash" : "push-pin", tenue ? "Ne plus garder" : "Garder en haut", "enhaut"], ["check-circle", "Choisir", "choisirmsg"], $(".docu", b) || b.matches(".photo") ? telechargeable(b) && ["download-simple", "Télécharger", "telmsg"] : texte && !$(".unique", b) && ["copy", "Copier", "copie"]];
    const bas = [!prot && ecrit && !notes && moi && texte && !$(".co.lu", b) && ["pencil-simple", "Modifier", "modifie"], $(".listen", b) && ["pencil-simple", "Modifier", "listenote"], !prot && $(".voc", b) && ["pencil-simple", b.dataset.nom ? "Renommer" : "Nommer", "nommevoc"], !prot && moi && !notes && ["info", "Infos", "infos"], ["trash", notes ? "Supprimer" : "Effacer", "suppr", 1]];
    this.lache(); this.appuiLong(b, haut, bas, { droite: moi, emos: !notes }); this.cible = b;
  }
  // Un appui long, partout le même dessin : ce que l'on tient reste net et se soulève ; ses gestes tiennent dans une colonne étroite, l'icône puis son nom ; ce qui efface en dernier, en rouge.
  // L'élément ne se déplace que s'il manque de place ; un très long est coupé. Sa taille est prise hors de l'animation d'arrivée. Au retour, il reprend sa place.
  appuiLong(b, haut, bas, { droite, emos, d = "" } = {}) {
    this.ferme(); const r = { ...this.boite(b), w: b.offsetWidth, h: b.offsetHeight }, H = this.el.offsetHeight, g = ([i, t, a, rouge]) => `<button class="${rouge ? "d" : ""}" data-a="${a}" ${d}><i>${ic(i)}</i><span>${t}</span></button>`, l1 = [...haut, ...bas].filter(Boolean), cote = droite ? "dr" : "";
    this.el.insertAdjacentHTML("beforeend", `<div class="voile flou net"></div>${emos ? `<div class="menu emop ${cote}"><div class="emos">${rapides().map((e, i) => `<button data-a="reac" data-e="${e}" aria-label="Réagir ${e}" style="--i:${i}">${emo(e)}</button>`).join("")}<button data-a="autres" style="--i:6" aria-label="Réagir avec un autre émoji">${ic("plus")}</button></div></div>` : ""}<div class="menu mapp ${cote}">${l1.map(g).join("")}</div>`);
    const m = $(".mapp", this.el), e = $(".emop", this.el), he = e ? e.offsetHeight + 8 : 0, h = Math.min(r.h, H - 72 - he - m.offsetHeight - 16), y = Math.max(60 + he, Math.min(r.y, H - 12 - m.offsetHeight - 10 - h));
    const c = b.cloneNode(true); c.classList.add("porte"); c.classList.remove("vient", "part"); c.inert = true; c.style.cssText += `;left:${r.x}px;top:${y}px;width:${Math.ceil(r.w) + 1}px;height:${h}px;--dy:${r.y - y}px`; if (h < r.h) c.classList.add("coupe"); $(".voile.net", this.el).append(c); b.classList.add("choisi");
    if (e) e.style.top = y - he + "px"; m.style.top = y + h + 10 + "px"; if (!droite) m.style.setProperty("--mx", Math.max(8, r.x) + "px");
  }
  // Texte d'un message : deux touchers choisissent un mot, dont on tire les deux bouts ; trois, tout le message. Un seul bouton, Copier ; toucher ailleurs annule.
  touche(e) {
    if (e.timeStamp - this.tireA < 80) return true;
    const b = e.target.closest(".b"), t = this.tape, n = b && t?.b === b && e.timeStamp - t.t < 380 && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 26 ? t.n + 1 : 1; this.tape = { b, n, t: e.timeStamp, x: e.clientX, y: e.clientY };
    if (e.target.closest(".selc button")) return false; if (n < 3 && e.target.closest(".selc")) return true; const avant = !!this.choix; if (n === 1) this.lache();
    if (!b || e.target.closest("button,a") || b.matches(".prot,.photo,.rate") || $(".voc,.unique,.cartec", b)) return avant && !!b;
    if (n > 1) { const f = this.feuilles(b), N = f.at(-1)?.fin; if (N) { const i = n > 2 ? -1 : this.lettre(b, e.clientX, e.clientY), T = f.map((x) => x.t).join(""); let a = 0, z = N; if (i >= 0) { const mot = (k) => /[^\s.,;:!?…«»()"]/.test(T[k]); if (!mot(i)) return true; for (a = i; a && mot(a - 1);) a--; for (z = i + 1; z < N && mot(z);) z++; } this.choisit(b, a, z); } }
    return n > 1 || avant || !!($(".trb", b) && e.target.closest(".trad,.orig"));
  }
  // Le texte visible, morceau par morceau ; un émoji compte pour un signe.
  feuilles(b) {
    let n = 0; const l = [], va = (x) => { if (x.nodeType === 3 ? !x.data : x.matches("button") || !x.getClientRects().length) return; if (x.nodeType === 3 || x.matches(".emo")) { const t = x.nodeType === 3 ? x.data : "\ufffc"; l.push({ x, t, deb: n, fin: n += t.length }); } else [...x.childNodes].forEach(va); };
    morceaux(b).forEach(va); return l;
  }
  // Le signe le plus proche du doigt.
  lettre(b, x, y) {
    let m = [1e9, 0]; const r = document.createRange();
    for (const f of this.feuilles(b)) for (let i = f.deb; i < f.fin; i++) { if (f.x.nodeType === 3) { r.setStart(f.x, i - f.deb); r.setEnd(f.x, i - f.deb + 1); } const c = (f.x.nodeType === 3 ? r : f.x).getBoundingClientRect(), d = Math.max(0, c.top - y, y - c.bottom) * 9 + Math.abs(c.left + c.width / 2 - x); if (d < m[0]) m = [d, i]; }
    return m[1];
  }
  choisit(b, a, z) {
    // À la lettre près : jamais d'espace au bord, un mot de passe se copie exact.
    const T = this.feuilles(b).map((f) => f.t).join(""), vide = (k) => /[\s\u200b]/.test(T[k]); while (a < z && vide(a)) a++; while (z > a && vide(z - 1)) z--; if (a === z) return;
    this.lache(true); const c = this.choix = { b, a, z }; let t = "";
    for (const f of this.feuilles(b)) { const d = Math.max(a, f.deb) - f.deb, g = Math.min(z, f.fin) - f.deb; if (d >= g) continue; let x = f.x; t += x.nodeType === 3 ? f.t.slice(d, g) : enSigne(x.dataset.c); if (x.nodeType === 3) { x = x.splitText(d); x.splitText(g - d); } const m = document.createElement("mark"); x.before(m); m.append(x); }
    c.texte = t; const l = $$("mark", b); if (!l.length) return this.lache(); const R = b.getBoundingClientRect(), k = b.offsetWidth / R.width, p = l[0].getClientRects()[0], q = [...l.at(-1).getClientRects()].at(-1), X = (v) => (v - R.left) * k, Y = (v) => (v - R.top) * k;
    const s = $(".selc", b) || b.appendChild(Object.assign(document.createElement("div"), { className: "selc" })); if (!s.firstChild) { s.innerHTML = `<i data-b="a"></i><i data-b="z"><button data-a="copiesel">${ic("copy")}Copier</button></i>`; s.onpointerdown = (e) => this.tire(e); }
    const [i, j] = s.children, E = this.el.getBoundingClientRect(); i.style.cssText = `left:${X(p.left)}px;top:${Y(p.top)}px;height:${p.height * k}px`; j.style.cssText = `left:${X(q.right)}px;top:${Y(q.top)}px;height:${q.height * k}px`;
    // « Copier » pend au bout du choix, du côté où il y a la place.
    j.classList.toggle("ag", (E.right - q.right) * k < j.firstChild.offsetWidth + 12);
  }
  // Un bout suit le doigt et peut passer de l'autre côté.
  tire(e) {
    e.stopPropagation(); const i = e.target.closest("i"); if (!i) return; e.preventDefault(); const s = i.parentNode, { b, a, z } = this.choix, fixe = i.dataset.b === "a" ? z - 1 : a; let der = -1; s.classList.add("tire");
    const m = (e) => { const n = this.lettre(b, e.clientX, e.clientY - 14); if (n === der) return; der = n; this.choisit(b, Math.min(n, fixe), Math.max(n, fixe) + 1); }, fin = (f) => { if (Math.hypot(f.clientX - e.clientX, f.clientY - e.clientY) > 6) this.tireA = f.timeStamp; removeEventListener("pointermove", m); removeEventListener("pointerup", fin); removeEventListener("pointercancel", fin); s.classList.remove("tire"); };
    addEventListener("pointermove", m); addEventListener("pointerup", fin); addEventListener("pointercancel", fin);
  }
  lache(garde) { const c = this.choix; if (!c) return; $$("mark", c.b).forEach((m) => { const p = m.parentNode; m.replaceWith(...m.childNodes); p.normalize(); }); if (!garde) { $(".selc", c.b)?.remove(); this.choix = null; } }
  // Un message protégé déjà lu ne survit pas à la sortie de la discussion ou de l'app.
  oublieLus() { $$(".msgouv:not(.moi)", this.el).forEach((x) => x.remove()); }
  // Le message s'efface sur lui-même, de gauche à droite : effacé chez les deux. Pour moi seulement (doux) : il se replie.
  // Depuis la liste, la discussion n'est pas à l'écran : elle se vide d'un coup.
  // Nettoyer vide tout, messages, jours et événements : la discussion reste, ouverte et vide.
  nettoie() { const q = this.qui, f = this.filDe(q); vues.add(q); $(".monte", this.el)?.remove(); if (this.nom !== "conversation") { f.replaceChildren(); return relit(this); }
    $$(".b", f).reverse().forEach((b, i) => setTimeout(() => this.efface(b), Math.min(i * 90, 900))); $$(":scope>:not(.b)", f).forEach((e) => this.sort(e, { opacity: 0 })); }
  efface(b, doux) {
    if (!b?.isConnected || b.classList.contains("efface")) return; b.classList.add("efface"); const p = $(".peau", b), calme = fige(), ms = calme ? 0 : doux ? T1 : 520;
    if (doux && !calme) p.animate([{}, { opacity: 0, transform: "scale(.96)" }], { duration: T1, easing: FILE, fill: "forwards" });
    else if (!calme) { p.classList.add("passe"); const s = b.matches(".moi") ? 1 : -1; p.animate([{ maskPosition: s > 0 ? "100% 0" : "0% 0", transform: "none" }, { maskPosition: s > 0 ? "0% 0" : "100% 0", transform: `translateX(${s * 34}px)` }], { duration: ms, easing: "cubic-bezier(.4,0,.5,1)", fill: "forwards" }); }
    setTimeout(() => { p.style.visibility = "hidden"; b.style.height = b.offsetHeight + "px"; b.offsetHeight; b.classList.add("plie"); b.style.height = 0; }, ms); setTimeout(() => b.remove(), ms + 320);
  }
  // Le champ grandit avec le texte jusqu'à 30 % de la hauteur laissée libre par le clavier, puis il défile (une demi-ligne dépasse
  // pour le montrer) ; la discussion remonte d'autant.
  grandit(i) { const f = $(".fil", this.el), c = $(".conv", this.el), av = parseFloat(c.style.getPropertyValue("--gi")) || 0; i.style.height = "auto"; const libre = Math.min(this.el.offsetHeight, window.visualViewport?.height || 1e4), lignes = Math.max(2, Math.min(9, Math.floor((libre * .3 - 28) / 22))), h = Math.min(i.scrollHeight, lignes * 22 + 15), gi = Math.max(0, h - 30); i.style.height = h + "px"; c.style.setProperty("--gi", gi + "px"); if (gi !== av) f.scrollTop += gi - av; }
  bouton() { const i = $(".champ textarea", this.el), f = $(".saisie .fort", this.el), t = !!i.value.trim(); this.grandit(i); if ((f.dataset.a === "envoie") === t) return; f.dataset.a = t ? "envoie" : "micro"; f.innerHTML = ic(t ? "paper-plane-right!" : "microphone!"); f.setAttribute("aria-label", t ? "Envoyer" : "Message vocal"); }
  // Un sondage reste jusqu'à la fin du vote, un rendez-vous sûr jusqu'à « Tout va bien » ; leur temps ne part qu'à ce moment-là.
  // Un vote fini devient un résultat en texte. Le temps d'effacement part quand tout le monde a vu ce résultat (simulé).
  tenu(s) { const m = s.closest(".b"), r = this.duree(); delete s.dataset.t;
    const part = () => { if (!m.isConnected) return; const c = $(".co", m); if (c) { c.outerHTML = coche("lu"); m.classList.add("vient"); } m.dataset.r = r; m.dataset.fin = Date.now() + r * 1000; $(".mince", m) || $(".pied>span", m).insertAdjacentHTML("beforeend", ANNEAU); pose(m); };
    if (!s.matches(".sond")) return part();
    grandit($(".peau", m), () => { s.classList.remove("cache"); s.classList.add("fini"); const n = (b) => +$("em", b).textContent, l = $$("button", s), max = Math.max(1, ...l.map(n)); l.forEach((b) => { if (n(b) === max) b.classList.add("gagne"); }); $(":scope>small", s).innerHTML = ic("check") + "Terminé"; });
    setTimeout(part, 2300); }
  duree() { return DUREES[this.durees[this.qui] ?? 1][1]; }
  ajoute(corps, c = "") { if (this.doute(() => this.ajoute(corps, c))) return; if (!this.discret) sonne(this);
    const f = $(".fil", this.el), q = $(".cite .citation", this.el); if (q) { corps = q.outerHTML + corps; $(".cite", this.el).remove(); }
    f.insertAdjacentHTML("beforeend", bulle(1, corps, "18:07", { e: this.qui === "notes" ? "note" : horsLigne ? "attente" : "envoye", c }));
    f.scrollTo({ top: f.scrollHeight, behavior: "smooth" }); const nb = f.lastElementChild; nb.dataset.neuf = 1; nouvelle(this.qui, ""); nb.classList.add("part"); if (horsLigne && this.qui !== "notes") this.attend(nb, this.qui); else this.livre(nb, this.qui);
  }
  montre(b) { b.scrollIntoView({ block: "center", behavior: "smooth" }); $(".peau", b).animate([{ outlineColor: "transparent" }, { outlineColor: "var(--epingle)", offset: .2 }, { outlineColor: "var(--epingle)", offset: .6 }, { outlineColor: "transparent" }], { duration: 1500, delay: 200 }); }
  // Sans réseau : le message reste dans la discussion, son état dans la bulle. Il se relance seul 5 fois au plus, toutes les 30 s (6 s ici, pour
  // l'essai), puis attend ; la toucher le relance. Au retour du réseau, tout part sans attendre.
  attend(nb, qui, n = 0) { if (nb.matches(".efface")) return void this.retard.delete(nb); this.retard.set(nb, qui); $(".relance", nb)?.remove(); const fini = n >= ESSAIS; nb.classList.toggle("arret", fini);
    $(".pied", nb).insertAdjacentHTML("afterbegin", `<button class="relance" data-a="relance">${ic(fini ? "warning-circle!" : "arrow-clockwise")}${fini ? "Relancer" : "En attente"}</button>`); clearTimeout(nb.essai); if (!fini) nb.essai = setTimeout(() => this.relance(nb, n + 1), REPRISE); }
  relance(nb, n) { const qui = this.retard.get(nb); if (!qui) return; clearTimeout(nb.essai); nb.classList.remove("arret"); $(".relance", nb).innerHTML = `${ic("arrow-clockwise")}Envoi`; $(".relance", nb).classList.add("tourne");
    nb.essai = setTimeout(() => { if (horsLigne) return this.attend(nb, qui, n); this.retard.delete(nb); $(".relance", nb).remove(); $(".co", nb).outerHTML = coche("envoye"); this.livre(nb, qui); }, 900); }
  livre(nb, qui) { const f = nb.parentNode, duree = this.duree(), prot = nb.matches(".prot"), p = $(".pied", nb), x = (e) => { $(".co", p).outerHTML = coche(e); };
    if (qui === "notes" || qui !== "lina" && !GROUPES[qui]) return;
    setTimeout(() => x("recu"), 900); const montre = SW.vu[2] || nb.matches(".preuve:not(.qst)");
    // Vu : les coches bleuissent et l'anneau part au même instant. « Vu » coupé : ni l'un ni l'autre, l'anneau dirait qu'elle a lu.
    setTimeout(() => { if (montre) { x("lu"); nb.classList.add("vient"); } const part = (d = duree) => { if ($("[data-t]", nb)) return; nb.dataset.r = d; nb.dataset.fin = Date.now() + d * 1000; if (montre) { $(".pied>span", nb).insertAdjacentHTML("beforeend", ANNEAU); pose(nb); } }; if (prot || $(".unique", nb)) setTimeout(() => { x("ouvert"); nb.classList.add("msgouv"); prot ? part(LECTURE) : vueUne(nb); }, 2200); else if (!nb.matches(".preuve")) part(); }, 2300);
    // Dans un groupe : bleues, et l'anneau, quand tout le monde a vu.
    if (qui !== "lina") return;
    if (!this.aime && !prot && !$(".unique", nb)) { this.aime = 1; setTimeout(() => this.recoit(nb, "coeur"), 3100); }
    const ici = () => this.nom === "conversation" && this.qui === "lina", dire = (h) => { const q = $(".ctete .qui small", this.el); if (ici() && q) q.outerHTML = h; };
    clearTimeout(this.rep); clearTimeout(this.ecrit); $(".ecritb", f)?.remove();
    // Elle écrit : une petite bulle à trois points, à sa place ; le message s'ouvre à partir d'elle.
    this.ecrit = setTimeout(() => { if (!SW.ecrit[2]) return; f.insertAdjacentHTML("beforeend", `<div class="ecritb" role="status" aria-label="${NOMS.lina} écrit"><i></i><i></i><i></i></div>`); if (ici()) f.scrollTo({ top: f.scrollHeight, behavior: "smooth" }); }, 3300);
    this.rep = setTimeout(() => { dire(presence("lina")); if (ici()) sonne(this, true); const pt = $(".ecritb", f), w0 = pt?.offsetWidth, h0 = pt?.offsetHeight; pt?.remove(); f.insertAdjacentHTML("beforeend", bulle(0, "À tout de suite !", "18:07", { r: 3600 })); const d = f.lastElementChild; d.dataset.neuf = 1; remonte("lina"); if (pt && !fige()) ouvreBulle(f, d, pt, w0, h0); else d.classList.add("part"); if (!ici()) { rangees.find(([k]) => k === "lina")[5] = 1; vues.delete("lina"); apercus.delete("lina"); if (this.nom === "discussions" && !$(".voile,.trouve,.barchoix", this.el)) relit(this); } else { pose(d); f.scrollTo({ top: f.scrollHeight, behavior: "smooth" }); } }, 6000);
  }
  // Personne à reconfirmer : rien ne part sans un choix clair, une fois par changement.
  doute(f) { const q = this.qui, n = NOMS[q]; if (!PERDU.has(q) || OSES.has(q)) return false; this.retenu = f; this.feuille(`<h2>Est-ce encore ${n} ?</h2><p class="aide">Nouveau téléphone, identité non revérifiée. Une autre personne pourrait lire ces messages.</p><div class="deux"><button class="p" data-a="code">Vérifier</button><button data-a="quandmeme">Envoyer quand même</button></div>`); return true; }
  envoie() { if ($(".champ textarea", this.el).value.trim() && this.doute(() => this.envoie())) return; $(".guide", this.el)?.remove(); const i = $(".champ textarea", this.el), t = i.value.trim(); if (!t) return;
    const m = this.edite; if (m) { this.finEdite(); if ($(".co.lu", m)) return this.dit("Message déjà lu : il ne peut plus être modifié"); const v = morceaux(m); v[0].before(document.createRange().createContextualFragment(dessineEmo(fine(esc(t))))); v.forEach((z) => z.remove()); if (!$(".mod", m)) $(".pied span", m).insertAdjacentHTML("afterbegin", `<span class="mod">modifié</span>`); return; }
    i.value = ""; this.bouton(); this.ajoute(`<span>${citer(esc(t), this.qui)}</span>`); }
  finEdite() { this.edite?.classList.remove("encours"); this.edite = null; this.el.classList.remove("edition"); $(".edith", this.el)?.remove(); const i = $(".champ textarea", this.el); if (i) { i.value = ""; this.bouton(); } }
  // Un groupe n'a qu'une page ; une personne, sa fiche.
  lafiche() { if (GROUPES[this.qui]) return this.nom === "groupe" ? this.ferme() : this.va("groupe");
    const q = this.qui, ici = this.nom === "conversation", n = NOMS[q], notes = q === "notes", th = this.themes[q];
        this.feuille(`${hautFiche(q, notes ? { sous: "Pour soi seul", actes: [] } : HORSC[q] ? { actes: [["user-plus", "Ajouter", `data-a="ajouter" data-k="${q}"`]] } : ici ? { actes: [] } : {})}<div class="zcarte">${carteFiche(q)}</div>${HORSC[q] ? anciennete(q) : ""}${notes ? "" : choixDuree(this)}${lignesPin(this, q)}
          ${gr(notes ? "" : rg("bell", "Notifications", notifDe(this, q), "notifde"), COMPTE[q] ? ligneDirect(q) : "", rg("palette", "Thème", th ? THEMES[th].n : "Celui de l'app", "themes"), COMPTE[q] ? ligneSync(this) : "")}
          ${COMPTE[q] ? gr(rg("image", "Photos et fichiers", 3, "medias"), rg("users", "Groupes en commun", communs(q).length, "communs"), rg("shield-check", `C'est bien ${n} ?`, VERIF.has(q) ? "Oui, vérifié" : PERDU.has(q) ? "À refaire" : "Pas encore sûr", "code")) : ""}
          <div class="trio">${(notes ? [["broom", "Nettoyer", "nettoyer"]] : [...(ici ? [["broom", "Nettoyer", "nettoyer"]] : []), ["prohibit", "Bloquer", "bloquer"], ["flag", SIGNALES.has(this.qui) ? "Signalé" : "Signaler", "signaler"]]).map(([i, t, x]) => `<button class="${x === "nettoyer" ? "calme" : ""}" data-a="${x}" ${t === "Signalé" ? "disabled" : ""}>${ic(i)}${t}</button>`).join("")}</div>`); }
  // Vocal, dans la barre de saisie : jeter, le ruban de la voix avec sa durée dessous et l'œil « une seule écoute », pause, envoyer.
  // En pause, la barre devient grise, on se réécoute puis on reprend.
  micro(de) {
    if (this.joue) this.ecoute(this.joue); this.barrec();
    if ($(".emoclav", this.el)) $("[data-a=emojis]", this.el).click();
    const s = $(".saisie", this.el); this.avant = s.innerHTML;
    s.innerHTML = `<button class="rond verre jet" data-a="stop" aria-label="Supprimer">${ic("trash")}</button><div class="barre piste"><div class="voc"><button data-a="ecoute" aria-label="Écouter">${ic("play!")}</button>${onde(34, 3)}</div><time><b>0:00</b></time><button data-a="vocune" aria-pressed="false" aria-label="Une seule écoute">${UN}</button></div><button class="rond verre" data-a="vocpause" aria-label="Pause">${ic("pause!")}</button><button class="rond fort" data-a="envoievoc" data-ok="1" aria-label="Envoyer">${ic("paper-plane-right!")}</button>`;
    const v = this.vocal = $(".piste", s); v.niv = de?.niv || []; v.ms = de?.ms || 0; if (de?.une) this.vocune(); if (de) { this.heure(); this.fige(); } else this.prend();
  }
  heure() { const v = this.vocal, n = Math.floor(v.ms / 1000), z = `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`, t = $("time b", v); if (t.textContent !== z) t.textContent = z; }
  ruban(niv) { const o = $(".onde", this.vocal), d = trace(niv); o.dataset.h = niv.map((x) => x.toFixed(2)); $$("path", o).forEach((x) => x.setAttribute("d", d)); }
  prend() {
    const v = this.vocal; let der = 0, av = performance.now(); v.classList.remove("fige"); if (this.joue && v.contains(this.joue)) this.ecoute(this.joue); $(".lu", v).style.clipPath = "";
    const tic = (t) => { this.raf = requestAnimationFrame(tic); if (t - der < 45) return; der = t; v.ms += t - av; av = t; v.niv.push(voix(t)); v.style.setProperty("--n", v.niv.at(-1).toFixed(2)); this.ruban([...Array(34).fill(.06), ...v.niv].slice(-34)); this.heure(); };
    this.raf = requestAnimationFrame(tic);
  }
  fige() { const v = this.vocal, n = v.niv; cancelAnimationFrame(this.raf); v.classList.add("fige"); $("[data-a=ecoute]", v).place = 0; this.ruban(Array.from({ length: 34 }, (_, i) => n.length ? n[Math.floor(i * n.length / 34)] : .06)); }
  vocpause() { const v = this.vocal, f = v.matches(".fige"), b = $("[data-a=vocpause]", this.el); f ? this.prend() : this.fige(); b.innerHTML = ic(f ? "pause!" : "microphone!"); b.setAttribute("aria-label", f ? "Pause" : "Reprendre"); }
  vocune(on = !this.vocal.matches(".en1")) { this.vocal.classList.toggle("en1", on); $("[data-a=vocune]", this.el).setAttribute("aria-pressed", on); }
  // Au pouce : chaque bouton se choisit en glissant dessus. Lâcher ailleurs envoie.
  tient(e0) {
    const s = $(".saisie", this.el), v = this.vocal, une = $("[data-a=vocune]", s), jet = $(".jet", s), env = $("[data-ok]", s), pause = $("[data-a=vocpause]", s); let choix = env, long = false;
    const t = setTimeout(() => { long = true; s.classList.add("tenu"); }, 260), sur = (b, e, m = 10) => { const r = b.getBoundingClientRect(); return e.clientX > r.left - m && e.clientX < r.right + m && e.clientY > r.top - m && e.clientY < r.bottom + m; };
    const m = (e) => {
      if (!long) return; const c = sur(une, e, 4) ? une : sur(pause, e, 3) ? pause : e.clientX < v.getBoundingClientRect().left + v.offsetWidth * .4 ? jet : env; if (c === choix) return;
      choix = c; navigator.vibrate?.(8); this.vocune(c === une); s.classList.toggle("adieu", c === jet); pause.classList.toggle("vise", c === pause);
    };
    const fin = (e) => {
      clearTimeout(t); removeEventListener("pointermove", m); removeEventListener("pointerup", fin); removeEventListener("pointercancel", fin); s.classList.remove("tenu", "adieu"); pause.classList.remove("vise");
      if (e.type === "pointerup" && long && v.isConnected) (choix === une ? env : choix).click(); else if (long && this.vocal === v) this.vocune(false);
    };
    addEventListener("pointermove", m); addEventListener("pointerup", fin); addEventListener("pointercancel", fin);
  }
  envoievoc() { const corps = this.vocal.matches(".en1") ? unique("voc") : VOCAL(5) + (voixDefaut === "Normale" ? "" : VMOD); this.stop(); this.ajoute(corps); const b = $(".fil", this.el).lastElementChild; b.classList.remove("part"); $(".peau", b).animate({ transform: ["translateY(64px) scale(.86)", "none"], opacity: [0, 1] }, jetons(420)); }
  stop() { cancelAnimationFrame(this.raf); this.vocal = null; const s = $(".saisie", this.el); s.classList.remove("jete"); s.innerHTML = this.avant; if (!fige()) [...s.children].forEach((e) => e.animate(e.matches(".barre") ? [{ opacity: 0, transform: "scaleX(.94)" }, {}] : [{ opacity: 0, transform: "scale(.8)" }, {}], { duration: 380, easing: VITE })); }
  // Jeté : le ruban s'effrite et s'envole vers la corbeille. Au-delà de 3 s de voix, on peut le reprendre.
  jette() {
    const v = this.vocal, s = $(".saisie", this.el), de = { niv: v.niv, ms: v.ms, une: v.matches(".en1") }; if (v.parti) return; v.parti = 1; cancelAnimationFrame(this.raf); if (this.joue && v.contains(this.joue)) this.ecoute(this.joue);
    const fini = () => { if (this.vocal !== v) return; this.stop(); if (de.ms < 3000) return; this.dit("Vocal supprimé", true, 0, "trash"); this.defais = () => { if (this.nom !== "conversation" || this.vocal) return true; this.micro(de); const b = $("[data-a=vocpause]", this.el); b.innerHTML = ic("microphone!"); b.setAttribute("aria-label", "Reprendre"); return true; }; };
    if (CALME()) return fini(); s.classList.add("jete"); effrite($(".onde", v), fini);
  }
  // En haut de tous les écrans : l'appel réduit, sinon le vocal qu'on écoute depuis une autre discussion.
  barrec() {
    const vieille = $(".barrec", this.el), a = this.debut && this.reduit, v = !a && this.voc, plein = ["appel", "entrant", "ouverture", "bienvenue", "pave", "verrouille", "dehors"].includes(this.nom), k = a ? this.enCours : v?.qui;
    this.el.classList.toggle("enplus", !!(a || v) && !plein); if (!(a || v) || plein) return vieille?.remove();
    const h = `<button class="bqui" data-va="${a ? "appel" : "conversation"}" data-q="${k}" aria-label="${a ? "Revenir à l'appel" : "Revenir au vocal"}, ${NOMS[k]}">${faceb(k, a ? "phone!" : "microphone!")}<span><b>${NOMS[k]}</b><small><time></time></small></span></button>` + (a
      ? `<button class="rond" data-a="hautp" aria-pressed="${!!this.hp}" aria-label="Haut-parleur">${ic("speaker-high!")}</button><button class="rond ko" data-fin="1" data-va="${this.nom}" aria-label="Raccrocher">${ic("phone-x!")}</button>`
      : `<button class="rond" data-a="bjoue" aria-label="${this.joue ? "Pause" : "Écouter"}">${ic(this.joue ? "pause!" : "play!")}</button><button class="rond" data-a="bstop" aria-label="Arrêter">${ic("x")}</button><i class="bfait"></i>`), type = a ? "ap" : "vo";
    if (vieille?.dataset.t === type + k) { if (v) { const p = $("[data-a=bjoue]", vieille); p.innerHTML = ic(this.joue ? "pause!" : "play!"); p.setAttribute("aria-label", this.joue ? "Pause" : "Écouter"); } else $("[data-fin]", vieille).dataset.va = this.nom; }
    else { vieille?.remove(); this.corps.insertAdjacentHTML("beforebegin", `<div class="barrec ${type}" data-t="${type + k}" data-va="${a ? "appel" : "conversation"}" data-q="${k}">${h}</div>`); }
    if (a) this.chrono(); else this.avance();
  }
  avance() { const e = $(".barrec.vo", this.el), p = this.voc?.b.place || 0; if (!e) return; $(".bfait", e).style.transform = `scaleX(${p})`; $("time", e).textContent = `0:0${Math.ceil((1 - p) * 9)}`; }
  ecoute(b) {
    const lu = $(".onde .lu", b.parentNode); if (this.joue === b) { this.joue = null; b.innerHTML = ic("play!"); b.parentNode.classList.remove("lit"); return; }
    if (this.joue) { this.joue.innerHTML = ic("play!"); this.joue.parentNode.classList.remove("lit"); } this.joue = b; b.innerHTML = ic("pause!"); b.parentNode.classList.add("lit"); let p = b.place || 0, av = performance.now();
    const tic = (t) => {
      const v = parseFloat(($(".vit", b.parentNode)?.textContent || "1").replace(",", ".")); p += (t - av) / 9000 * v; av = t; const fini = p >= 1 || this.joue !== b; b.place = p >= 1 ? 0 : p; if (this.voc?.b === b) this.avance();
      lu.style.clipPath = `inset(0 ${100 - b.place * 100}% 0 0)`; // le son est déjà enregistré : le tracé ne bouge pas, seul le blanc avance
      if (!fini) requestAnimationFrame(tic); else if (this.joue === b) { this.joue = null; b.parentNode.classList.remove("lit"); b.innerHTML = ic("play!"); if (b.closest(".msgouv:not(.moi)")) vueUne(b.closest(".b")); if (this.voc?.b === b) { this.voc = null; this.barrec(); } }
    }; requestAnimationFrame(tic);
  }
  appel() {
    const neuf = !this.debut, seul = ["noe", "awa", "sarah"].includes(this.qui), g = GROUPES[this.qui]; this.reduit = false; this.enCours = this.qui;
    const l = !neuf && this.salle0 || g?.m.filter((k, i, m) => k !== "moi" && !bloquee(k) && !fache(k, m.slice(0, i))); this.anneau();
    if (l) {
      if (neuf) this.attendus = new Set(l); this.salle = l; if (!g) $("h1", this.el).textContent = `Appel à ${l.length + 1}`;
      const v = $(".voixrond", this.el); v.classList.add("salle"); v.insertAdjacentHTML("beforeend", `<div class="cazes">${l.map((k) => caze(k, this.attendus.has(k))).join("")}</div>`);
      if (neuf) $(".chrono", this.el).textContent = "Sonne…"; else this.chrono(); this.sonnent();
    } else if (seul && neuf) this.sonne();
    else { this.debut ||= Date.now(); this.chrono(); if (!VERIF.has(this.qui)) ($(".ipm", this.el) || $(".chrono", this.el)).insertAdjacentHTML("afterend", pastilleVrai(this)); }
    this.parle();
  }
  // Appel à plusieurs : une note par téléphone qui sonne. Chaque personne qui décroche emporte sa note ; le reste sonne plus bas, sous les voix.
  sonnent() {
    clearTimeout(this.att); const la = [...this.attendus].filter((k) => !injoignable(k)); if (!la.length) return tonalite();
    accord(la.length, !!this.debut); if (ton?.nom !== "Groupe") tonalite("Groupe");
    this.minuteries.push(this.att = setTimeout(() => {
      const k = la[0], c = $(`.caze[data-k="${k}"]`, this.el); this.attendus.delete(k); if (!this.debut) { this.debut = Date.now(); $(".chrono", this.el).innerHTML = "<time></time>"; this.chrono(); }
      if (c) { c.classList.remove("sonne"); $("small", c).textContent = ""; if (c.closest(".films")) c.insertAdjacentHTML("afterbegin", `<i class="vid">${portrait("l")}</i>`); } son("Arrivée", true); this.sonnent();
    }, 2800));
  }
  // À plusieurs, une personne parle : les mêmes nappes bleues qu'à deux, à la taille de sa case, au rythme de sa voix.
  parle() { let i = 0; const tic = () => { const l = $$(".caze:not(.sonne,.moivu)", this.el); l.forEach((c, j) => c.classList.toggle("parle", j === i % (l.length + 1))); i++; }; tic(); this.minuteries.push(setInterval(tic, 2200)); }
  chrono() { const m = () => { const s = Math.floor((Date.now() - this.debut) / 1000), t = $(".chrono time,.barrec time", this.el); if (t) t.textContent = `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; }; m(); this.sec = setInterval(m, 1000); }
  // Personne ne répond : l'app raccroche seule (30 s dans l'app, 9 s ici), puis on peut laisser un vocal.
  sonne() {
    const p = $(".chrono", this.el); p.textContent = injoignable(this.qui) ? "Ne sonne pas" : "Sonne…"; if (!injoignable(this.qui)) tonalite("Retour"); this.plus(() => { this.ferme(); tonalite("Fin"); p.textContent = "Pas de réponse"; $(".reduit", this.el).remove(); const t = $(".touches", this.el); t.className = "touches verre trois"; t.innerHTML = `<button class="ok" data-a="rappeler"><span>${ic("phone!")}</span>Rappeler</button><button class="voc3" data-a="laissevocal"><span>${ic("voicemail")}</span>Répondeur</button><button class="ko" data-va="conversation" data-r="1"><span>${ic("x")}</span>Fermer</button>`; $$(".sys.appelm", this.filDe(this.qui)).forEach((x) => x.remove()); this.filDe(this.qui).insertAdjacentHTML("beforeend", evt("phone-x", "Appel sans réponse", "18:07", { c: "stop appelm", b: `<button data-va="appel">Rappeler</button>` })); }, 9000);
  }
  anneau() {
    const cv = $(".voixrond canvas", this.el); cv.width = cv.height = 640;
    const c = cv.getContext("2d"), av = $(".voixrond .av", this.el), bloc = av.closest(".avs") || av, lettre = $("b,.ic", av), calme = matchMedia("(prefers-reduced-motion:reduce)").matches; let p = 0; const t0 = performance.now(), T = 1500, nappes = [0, 0, 0];
    const tic = (t) => {
      const sonne = this.nom === "entrant" || !(this.debut || this.enr), ms = t - t0, z = (ms % T) / T, but = calme ? .3 : sonne ? Math.exp(-z * 5) * Math.min(1, z * 14) : voix(t); p += (but - p) * (sonne ? 1 : .11);
      if (cv.offsetWidth) {
        const r = av.offsetWidth / cv.offsetWidth * 320; c.clearRect(0, 0, 640, 640); c.lineJoin = "round";
        // Sonnerie : deux halos discrets de la couleur de l'écran. Voix : trois nappes qui respirent avec elle.
        if (sonne) for (let i = 0; i < 2; i++) { const n = calme ? i : ms / T - i, f = calme ? (i + 1) / 3 : (n - Math.floor(n / 2) * 2) / 2; if (n < 0) continue; const e = 1 - (1 - f) ** 2; c.beginPath(); c.arc(320, 320, r + (300 - r) * e, 0, 7); c.fillStyle = `rgba(120,165,255,${.2 * (1 - f) ** 1.6})`; c.fill(); }
        else {
          c.save(); c.translate(320, 320); voile(c, nappes, calme ? .3 : p, r, t / 1000); c.restore();
        }
        if (!calme) { bloc.style.transform = `scale(${1 + p * (sonne ? .05 : .025)})`; if (lettre) lettre.style.transform = sonne ? `rotate(${Math.sin(z * 38) * 9 * Math.exp(-z * 6)}deg)` : ""; } this.el.style.setProperty("--p", p.toFixed(3)); }
      for (const z of $$(".caze:not(.moivu)", this.el)) {
        const v = z.matches(".parle") ? calme ? .3 : voix(t + z.offsetLeft * 9) : 0; z.niv = (z.niv || 0) + (v - (z.niv || 0)) * .13; z.style.setProperty("--p", z.niv.toFixed(3)); const cv1 = $("canvas", z); if (!cv1?.offsetWidth) continue;
        if (cv1.height !== 300) cv1.width = cv1.height = 300; const d = cv1.getContext("2d"); d.clearRect(0, 0, 300, 300); if (z.niv < .02) continue; z.nap ||= [0, 0, 0]; d.save(); d.translate(150, 150); d.scale(.57, .57); d.globalAlpha = Math.min(1, z.niv * 4); voile(d, z.nap, z.niv, 150, t / 1000); d.restore();
      }
      this.raf = requestAnimationFrame(tic); }; this.raf = requestAnimationFrame(tic);
  }
  camera() {
    if (this.salle) { const b = $("[data-a=camera]", this.el), on = b.getAttribute("aria-pressed") !== "true", c = $(".cazes", this.el); b.setAttribute("aria-pressed", on); c.classList.toggle("films", on); c.classList.remove("zoomee"); $$(".vid,.moivu", c).forEach((v) => v.remove()); if (on) { $$(".caze:not(.sonne)", c).forEach((z) => { z.classList.remove("zoom"); z.insertAdjacentHTML("afterbegin", `<i class="vid">${portrait("l")}</i>`); }); c.insertAdjacentHTML("beforeend", `<div class="caze moivu">${portrait("m")}<b>Vous</b></div>`); } return; }
    const e = $(".appel", this.el), b = $("[data-a=camera]", e), on = b.getAttribute("aria-pressed") !== "true"; b.setAttribute("aria-pressed", on); this.filme = on;
    if (on) e.insertAdjacentHTML("afterbegin", `<div class="moimeme">${portrait("m")}<button data-a="retourne" aria-label="Retourner la caméra">${ic("camera-rotate")}</button></div>`); else $(".moimeme", e)?.remove();
  }
  // Chacun allume la sienne : la caméra de l'autre n'allume jamais la tienne.
  sacamera() {
    const e = $(".appel", this.el); if (!e || this.salle || $(".vfond", e)) return; e.classList.add("video"); e.insertAdjacentHTML("afterbegin", `<div class="vfond">${portrait("l")}</div>`);
  }
}
// Trois nappes rondes, l'une dans l'autre : la voix les gonfle et les déforme, la plus grande en retard ; en silence, un simple bord.
const voile = (c, n, p, r, s) => { for (let k = 2; k >= 0; k--) {
  n[k] += (p - n[k]) * [.5, .22, .11][k]; const v = n[k], base = r + 6 + (k + 1) * 5 + v * (18 + k * 24), creux = v * (9 + k * 8); c.beginPath();
  for (let i = 0; i <= 120; i++) { const o = i / 60 * Math.PI, x = Math.min(r + 164, 314, base + creux * (.55 * Math.sin(o * 3 + s * (1.9 + k * .5) + k * 2.1) + .45 * Math.sin(o * 5 - s * (2.7 - k * .4) + k) + .3 * Math.sin(o * 2 - s * 1.3 + k * 4))); c.lineTo(Math.cos(o) * x, Math.sin(o) * x); }
  c.closePath(); c.fillStyle = `rgba(${["132,176,255", "104,152,250", "82,128,236"][k]},${[.42, .26, .16][k]})`; c.fill();
} };
const caze = (k, s) => `<div class="caze ${s ? "sonne" : ""}" data-k="${k}"><canvas aria-hidden="true"></canvas>${av(k)}<b>${NOMS[k]}</b><small>${s ? injoignable(k) ? "Ne sonne pas" : "Sonne…" : ""}</small></div>`;
// Niveau d'une voix qui parle : syllabes rapides, pauses entre les phrases.
const voix = (t) => { const p = Math.sin(t / 900) + .5 * Math.sin(t / 370); return Math.max(.1, Math.min(1, (p > -.55 ? .55 : .05) + .32 * Math.sin(t / 83) + .22 * Math.sin(t / 37 + 1))); };
// Clavier ouvert sur un téléphone : l'app prend la place qui reste ; en bas de la discussion, on y reste.
if (window.visualViewport) visualViewport.addEventListener("resize", () => { const v = visualViewport, t = $(".tel"), ouvert = innerWidth <= 700 && v.scale === 1 && innerHeight - v.height > 120; if (!t || typeof apps === "undefined") return; const bas = apps.map((x) => { const f = $(".conv>.fil", x.el); return f && f.scrollHeight - f.scrollTop - (f.dataset.ht || f.clientHeight) < 60 && f; }); t.style.height = ouvert ? v.height + "px" : ""; if (ouvert) scrollTo(0, 0); apps.forEach((x, n) => { const i = $(".champ textarea", x.el), f = $(".conv>.fil", x.el); if (i) x.grandit(i); if (bas[n]) f.scrollTop = f.scrollHeight; if (f) f.dataset.ht = f.clientHeight; }); });
