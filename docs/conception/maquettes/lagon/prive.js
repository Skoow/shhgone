// Discussions : silence, archive, suppression, verrou, masquage. Tout reste sur le téléphone, l'autre n'en sait rien.
const archives = new Set(), verrous = new Set(), caches = new Set();
let codePrive = "", revele = false;
const range = (k) => partis.has(k) || archives.has(k) || caches.has(k);
OPT.verdisc = ["lock-simple", "Méthode d'ouverture", ["Face ID", "Code", "Face ID et code"], 0, "Méthode demandée pour ouvrir une discussion verrouillée."];

// Verrou : Face ID, code, ou les deux ; redemandé dès qu'on quitte la discussion.
// L'écran attend la réponse de Face ID.
const scanne = (x, f) => { x.el.insertAdjacentHTML("beforeend", `<div class="scan verre" role="status" aria-label="Face ID">${ic("user-focus")}</div>`); x.corps.inert = true; setTimeout(() => { $(".scan", x.el)?.remove(); x.corps.inert = false; f(); }, 820); };
function deverrouille(x, k) {
  const ouvre = () => { x.libre = k; x.va("conversation", { qui: k }); }, v = OPT.verdisc[3], code = () => saisirCode(x, NOMS[k], (c) => (c === x.codeDisc ? ouvre() : false), false, "discussions");
  v === 0 ? scanne(x, ouvre) : v === 1 ? code() : scanne(x, code);
}
const listeDe = (x, s) => classees().filter((l) => s.has(l[0])).map((l) => rangee(l, x)).join("");
// Une carte par ensemble, comme ailleurs ; « Remettre » ramène une discussion d'un toucher, sans attendre son prochain message.
Object.assign(ECRANS, { archives: (x) => page("Archivées", archives.size ? `<div class="enteteb archt"><span>${duo2("archive")}</span><h2>${archives.size} discussion${archives.size > 1 ? "s" : ""} rangée${archives.size > 1 ? "s" : ""}</h2><p>Un message reçu ${archives.size > 1 ? "les" : "la"} fait revenir.</p></div><div class="liste cartel">${classees().filter((l) => archives.has(l[0])).map((l) => `<div class="larch">${rangee(l, x)}<button data-a="archive" data-k="${l[0]}" aria-label="Remettre ${NOMS[l[0]]} dans Discussions">${ic("arrow-u-up-left")}</button></div>`).join("")}</div>` : `<div class="liste">${vide("archive", "Rien ici", "Glisser une discussion vers la gauche pour l'archiver. Elle revient au prochain message.", "Mes discussions", 'data-va="discussions" data-r="1"')}</div>`, "discussions") });
// Dans une discussion archivée : une barre fine le dit, et la remet dans la liste.
const barreArch = (k) => archives.has(k) ? `<div class="finb">${ic("archive")}<span>Discussion archivée</span><button class="p" data-a="remettre" data-k="${k}">Remettre</button></div>` : "";
// Une barre fine s'en va : elle remonte, puis la discussion reprend la place.
const retireBarre = (x, b) => { const f = $(".fil", x.el), h = parseFloat(getComputedStyle(f).paddingTop); glisseBarre(b); if (fige()) return; const d = h - parseFloat(getComputedStyle(f).paddingTop); if (d > 0) f.animate([{ paddingTop: h + "px" }, { paddingTop: h - d + "px" }], { duration: T2, easing: VITE }); };
const glisseBarre = (b) => { const c = b.cloneNode(true), p = b.parentNode; b.remove(); if (fige()) return; c.className += " part"; c.inert = true; p.append(c); c.animate([{}, { transform: "translateY(-14px)", opacity: 0 }], { duration: T1, easing: FILE, fill: "forwards" }).onfinish = () => c.remove(); };
Object.assign(ACT, {
  // Gestes rapides seulement. Un groupe ou un canal se quitte ; il ne se supprime pas. La discussion tenue reste nette au-dessus du voile.
  menudisc(x, l) {
    x.ferme(); const k = x.disc = l.dataset.q, g = GROUPES[k], r = x.boite(l), ep = epingles.has(k), arch = archives.has(k), ve = verrous.has(k), bt = ([i, t, a]) => `<button class="${a === "supdisc" ? "d" : ""}" data-a="${a}" data-k="${k}">${ic(i)}<span>${t}</span></button>`;
    const haut = [[ep ? "push-pin!" : "push-pin", ep ? "Désépingler" : "Épingler", "epingledisc"], k !== "notes" && [x.muet[k] ? "bell" : "bell-slash", x.muet[k] ? "Son" : "Silence", "silence"], [arch ? "tray" : "archive", arch ? "Remettre" : "Archiver", "archive"], k !== "notes" && !caches.has(k) && ["tag", "Catégorie", "rangerdisc"]].filter(Boolean);
    const bas = [[ve ? "lock-simple-open" : "lock-simple", ve ? "Retirer le verrou" : "Verrouiller", "verrou1"], caches.has(k) ? ["eye", "Ne plus cacher", "decache"] : ["eye-slash", "Cacher", "cache"], g ? ["sign-out", g.canal ? "Quitter le canal" : "Quitter le groupe", "quitterdisc"] : ["trash", "Supprimer", "supdisc"]];
    x.el.insertAdjacentHTML("beforeend", `<div class="voile flou net"></div><div class="menu verre mdisc"><div class="mhaut" style="--n:${haut.length}">${haut.map(bt).join("")}</div>${bas.map(bt).join("")}</div>`);
    const c = l.cloneNode(true); c.className = "li porte"; c.inert = true; c.style.cssText = `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px`; $(".voile.net", x.el).append(c);
    const m = $(".menu", x.el), sous = r.y + r.h + 10, H = x.el.offsetHeight, place = sous + m.offsetHeight < H - 12; m.style.top = (place ? sous : Math.max(56, r.y - m.offsetHeight - 10)) + "px"; m.style.setProperty("--oy", place ? "top" : "bottom");
  },
  nettdisc(x, b) { x.qui = b.dataset.k; ACT.nettoyer(x); },
  epingledisc(x, b) { const k = b.dataset.k; epingles.delete(k) || epingles.add(k); relit(x); },
  silence(x, b) { x.muet[b.dataset.k] = !x.muet[b.dataset.k]; relit(x); },
  archive(x, b) { const k = b.dataset.k, on = !archives.has(k); archives[on ? "add" : "delete"](k); x.defais = () => archives[on ? "delete" : "add"](k); relit(x); x.dit(on ? "Discussion archivée" : "De retour dans la liste", true); },
  remettre(x, b) { archives.delete(b.dataset.k); retireBarre(x, b.closest(".finb")); x.dit("De retour dans la liste", 0, 0, "check"); },
  supappel(x, b) { const h = b.dataset.h; APPELSOTES.add(h); relit(x); },
  supdisc(x, b) { const k = b.dataset.k; partis.add(k); x.defais = () => partis.delete(k); relit(x); x.dit("Discussion supprimée", true); },
  quitterdisc(x, b) { x.qui = b.dataset.k; x.sur(`Quitter ${NOMS[x.qui]} ?`, "Plus aucun message n'est reçu. Les messages envoyés restent jusqu'à la fin de leur minuteur.", "Quitter", "retire", "ferme"); },
  verrou1(x, b) {
    const k = b.dataset.k; if (verrous.has(k)) return scanne(x, () => { verrous.delete(k); relit(x); });
    const on = () => { verrous.add(k); x.va("discussions"); }; x.ferme();
    if (OPT.verdisc[3] && !x.codeDisc) return saisirCode(x, "Code des discussions", (c) => { x.codeDisc = c; on(); }, false, "discussions"); on();
  },
  // Cacher ne demande rien : le code, choisi une fois dans les réglages, sert à revoir. La ligne du menu est toujours là, code ou
  // pas : elle ne trahit pas qu'il y a des discussions cachées.
  cache(x, b) {
    if (!codePrive) return x.feuille(`<h2>D'abord, un code secret</h2><div class="dessinf">${duo2("eye-slash")}<p>Il sert à retrouver les discussions cachées. À choisir une seule fois.</p></div>${gros("Choisir mon code", "codeprive", "", `data-k="${b.dataset.k}"`)}`);
    const k = b.dataset.k; caches.add(k); revele = false; x.va("discussions"); x.dit(CERCLES.some((c) => c.m.includes(k)) ? "Cachée, mais toujours sur la Carte" : "Cachée partout, sauf avec le code", 0, 0, "eye-slash");
  },
  decache(x, b) { const k = b.dataset.k; caches.delete(k); relit(x); },
  // Un petit dessin montre où le code se tape : il s'écrit dans la recherche, et la discussion apparaît dessous.
  codeprive(x, b) { x.acacher = b?.dataset.k; scanne(x, () => { x.feuille(`<h2>Code secret</h2><div class="democ" role="img" aria-label="Le code se tape dans Rechercher, en haut de Discussions, puis se valide au clavier"><p>${ic("magnifying-glass")}<span></span><kbd>${ic("key-return")}</kbd></p><div>${duo2("eye-slash")}<span><i></i><i></i></span></div></div><div class="champl codes"><input data-s="prive" placeholder="Nouveau code" aria-label="Nouveau code, 4 à 12 lettres ou chiffres" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="12"><span>4 à 12 signes</span></div>${gros("Enregistrer", "codepriveok", "", "disabled")}`); }); },
  refermec(x) { revele = false; relit(x); },
  codepriveok(x) { codePrive = $("[data-s=prive]", x.el).value.toLowerCase(); const k = x.acacher; x.acacher = 0; if (k) return ACT.cache(x, { dataset: { k } }); x.ferme(); x.dit("Code enregistré"); },
});
// Lettres et chiffres seulement ; majuscule ou minuscule, c'est le même code : le clavier en met une tout seul au début de la recherche.
SAISIE.prive = (x, i) => { const v = i.value.replace(/[^\p{L}\p{N}]/gu, ""), n = v.length; if (v !== i.value) i.value = v; i.nextElementSibling.textContent = n < 4 ? (n ? `encore ${4 - n}` : "4 à 12 signes") : ""; $(".democ p span", x.el).textContent = "•".repeat(n); $(".democ", x.el).classList.toggle("ok", n > 3); $(".feuille .gros", x.el).disabled = n < 4; };
// Le bon code tapé dans la recherche puis validé au clavier montre les discussions cachées ; un mauvais ne se distingue pas d'une recherche vide.
const chercheCode = (x, i) => { if (!codePrive || i.value.trim().toLowerCase() !== codePrive) return i.blur(); i.value = ""; i.blur(); revele = true; relit(x); };
