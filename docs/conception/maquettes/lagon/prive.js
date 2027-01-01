// Discussions : silence, archive, suppression, verrou, masquage. Tout reste sur le téléphone, l'autre n'en sait rien.
// effacees : discussions supprimées, sorties de la liste ; la personne reste dans les contacts et un message les fait revenir.
const archives = new Set(), effacees = new Set(), verrous = new Set(), caches = new Set();
let codePrive = "", revele = false;
const range = (k) => partis.has(k) || effacees.has(k) || archives.has(k) || caches.has(k);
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
// Modifier la liste : tenir l'onglet Discussions. Une colonne de ronds, une barre à la place des onglets, comme pour les messages.
const disCoches = (x) => $$(".tridisc .li[aria-checked=true]", x.el).map((l) => l.dataset.k);
Object.assign(ACT, {
  choisirdisc(x) {
    if (x.nom !== "discussions") x.va("discussions"); x.ferme(); const c = $(".ecran", x.el), l = $$(".liste .li[data-q]", c); if (!l.length || $(".barchoix", x.el)) return;
    c.classList.add("tridisc"); l.forEach((b) => { b.dataset.k = b.dataset.q; b.dataset.a = "cochedisc"; b.removeAttribute("data-va"); b.removeAttribute("data-q"); b.setAttribute("role", "checkbox"); b.classList.remove("nl"); b.setAttribute("aria-checked", false); b.insertAdjacentHTML("afterbegin", `<i class="coched">${ic("check")}</i>`); });
    $(".onglets", x.el).insertAdjacentHTML("afterend", `<div class="barchoix bardisc"><button data-a="findisc" aria-label="Terminer">${ic("x")}</button><b aria-live="polite"></b><button data-a="archdisc" aria-label="Archiver">${ic("archive")}</button><button class="dang" data-a="suppdisc" aria-label="Supprimer">${ic("trash")}</button></div>`);
    ACT.comptedisc(x);
  },
  findisc(x) { relit(x); },
  cochedisc(x, b) { b.setAttribute("aria-checked", b.getAttribute("aria-checked") !== "true"); ACT.comptedisc(x); },
  comptedisc(x) { const n = disCoches(x).length; $(".bardisc b", x.el).textContent = n ? `${n} choisie${n > 1 ? "s" : ""}` : "Choisir"; $$(".bardisc :is([data-a=archdisc],[data-a=suppdisc])", x.el).forEach((b) => (b.disabled = !n)); },
  archdisc(x) { const l = disCoches(x); l.forEach((k) => archives.add(k)); x.defais = () => l.forEach((k) => archives.delete(k)); relit(x); x.dit(l.length > 1 ? `${l.length} discussions archivées` : "Discussion archivée", true); },
  suppdisc(x) { const l = disCoches(x), n = l.length; x.feuille(`<h2 class="une">Supprimer ${n > 1 ? `${n} discussions` : "la discussion"} ?</h2><div class="dessinf">${duo2("trash")}<p><b>${n > 2 ? `${l.slice(0, 2).map((k) => NOMS[k]).join(", ")} et ${n - 2} autre${n > 3 ? "s" : ""}` : l.map((k) => NOMS[k]).join(" et ")}</b>Sur ce téléphone seulement</p></div><div class="deux"><button data-a="ferme">Annuler</button><button class="p danger" data-a="videdisc">Supprimer</button></div>`); },
});
Object.assign(ECRANS, { archives: (x) => page("Archivées", archives.size ? `<div class="enteteb archt"><span>${duo2("archive")}</span><h2>${archives.size} discussion${archives.size > 1 ? "s" : ""} rangée${archives.size > 1 ? "s" : ""}</h2><p>Un message reçu ${archives.size > 1 ? "les" : "la"} fait revenir.</p></div><div class="liste cartel">${classees().filter((l) => archives.has(l[0])).map((l) => `<div class="larch">${rangee(l, x)}<button data-a="archive" data-k="${l[0]}" aria-label="Remettre ${NOMS[l[0]]} dans Discussions">${ic("arrow-u-up-left")}</button></div>`).join("")}</div>` : `<div class="liste">${vide("archive", "Rien ici", "Glisser une discussion vers la gauche pour l'archiver. Elle revient au prochain message.", "Mes discussions", 'data-va="discussions" data-r="1"')}</div>`, "discussions") });
// Dans une discussion archivée : une barre fine le dit, et la remet dans la liste.
const barreArch = (k) => archives.has(k) ? `<div class="finb">${ic("archive")}<span>Discussion archivée</span><button class="p" data-a="remettre" data-k="${k}">Remettre</button></div>` : "";
// Une barre fine s'en va : elle remonte, puis la discussion reprend la place.
const retireBarre = (x, b) => { const f = $(".fil", x.el), h = parseFloat(getComputedStyle(f).paddingTop); glisseBarre(b); if (fige()) return; const d = h - parseFloat(getComputedStyle(f).paddingTop); if (d > 0) f.animate([{ paddingTop: h + "px" }, { paddingTop: h - d + "px" }], { duration: T2, easing: VITE }); };
const glisseBarre = (b) => { const c = b.cloneNode(true), p = b.parentNode; b.remove(); if (fige()) return; c.className += " part"; c.inert = true; p.append(c); c.animate([{}, { transform: "translateY(-14px)", opacity: 0 }], { duration: T1, easing: FILE, fill: "forwards" }).onfinish = () => c.remove(); };
Object.assign(ACT, {
  // Gestes rapides seulement. Un groupe ou un canal se quitte ; il ne se supprime pas. La discussion tenue reste nette au-dessus du voile.
  menudisc(x, l) {
    const k = l.dataset.q, g = GROUPES[k], ep = epingles.has(k), ve = verrous.has(k), cachee = caches.has(k), notes = k === "notes";
    x.appuiLong(l, [[ep ? "push-pin-slash" : "push-pin", ep ? "Retirer" : "Épingler", "epingledisc"], !notes && [x.muet[k] ? "bell" : "bell-slash", x.muet[k] ? "Son" : "Silence", "silence"], !notes && !cachee && ["tag", "Catégorie", "rangerdisc"]],
      [[ve ? "lock-simple-open" : "lock-simple", ve ? "Retirer le verrou" : "Verrouiller", "verrou1"], cachee ? ["eye", "Ne plus cacher", "decache"] : ["eye-slash", "Cacher", "cache"], g ? ["sign-out", g.canal ? "Quitter le canal" : "Quitter le groupe", "quitterdisc", 1] : ["trash", "Supprimer", "supdisc", 1]], { d: `data-k="${k}"` }); x.disc = k;
  },
  nettdisc(x, b) { x.qui = b.dataset.k; ACT.nettoyer(x); },
  epingledisc(x, b) { const k = b.dataset.k; epingles.delete(k) || epingles.add(k); relit(x); },
  silence(x, b) { x.muet[b.dataset.k] = !x.muet[b.dataset.k]; relit(x); },
  archive(x, b) { const k = b.dataset.k, on = !archives.has(k); archives[on ? "add" : "delete"](k); x.defais = () => archives[on ? "delete" : "add"](k); relit(x); x.dit(on ? "Discussion archivée" : "De retour dans la liste", true); },
  remettre(x, b) { archives.delete(b.dataset.k); retireBarre(x, b.closest(".finb")); x.dit("De retour dans la liste", 0, 0, "check"); },
  supappel(x, b) { const h = b.dataset.h; APPELSOTES.add(h); relit(x); },
  supdisc(x, b) { x.qui = b.dataset.k; ACT.nettoyer(x, 0, 1); },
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
    const k = b.dataset.k; caches.add(k); revele = false; x.va("discussions"); x.dit(directs.get(k) & 1 ? "Cachée. Votre position reste partagée" : "Cachée partout, sauf avec le code", 0, 0, "eye-slash");
  },
  decache(x, b) { const k = b.dataset.k; caches.delete(k); relit(x); },
  // Quatre cases, ou six au choix ; ensuite, toujours le nombre du code enregistré.
  codeprive(x, b) { x.acacher = b?.dataset.k; scanne(x, () => { x.feuille(`<h2>Code secret</h2><p class="aide">Pour revoir les discussions cachées, taper ce code dans Rechercher.</p><label class="codec"><input data-s="prive" inputmode="numeric" aria-label="Nouveau code" autocomplete="off"></label><button class="codel" data-a="codelong"></button>${gros("Enregistrer", "codepriveok", "", "disabled")}`); casesPrive(x, codePrive?.length || 4); $("[data-s=prive]", x.el).focus({ preventScroll: true }); }); },
  codelong(x) { casesPrive(x, $$(".codec i", x.el).length === 4 ? 6 : 4); $("[data-s=prive]", x.el).focus({ preventScroll: true }); },
  refermec(x) { revele = false; relit(x); },
  codepriveok(x) { codePrive = $("[data-s=prive]", x.el).value; const k = x.acacher; x.acacher = 0; if (k) return ACT.cache(x, { dataset: { k } }); x.ferme(); x.dit("Code enregistré"); },
});
const casesPrive = (x, n) => { const c = $(".codec", x.el), i = $("input", c); $$("i", c).forEach((z) => z.remove()); c.insertAdjacentHTML("beforeend", "<i></i>".repeat(n)); c.dataset.n = n; i.maxLength = n; $(".codel", x.el).textContent = n === 4 ? "Utiliser 6 chiffres" : "Utiliser 4 chiffres"; SAISIE.prive(x, i); };
SAISIE.prive = (x, i) => { const l = $$("i", i.parentNode), v = i.value.replace(/\D/g, "").slice(0, l.length), n = v.length; if (v !== i.value) i.value = v; l.forEach((c, k) => { c.classList.toggle("on", k < n); c.classList.toggle("ici", k === n); }); $(".feuille .gros", x.el).disabled = n < l.length; };
// Le bon code tapé dans la recherche puis validé au clavier montre les discussions cachées ; un mauvais ne se distingue pas d'une recherche vide.
const chercheCode = (x, i) => { if (!codePrive || i.value.trim() !== codePrive) return i.blur(); i.value = ""; i.blur(); revele = true; relit(x); };
