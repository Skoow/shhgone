// Discussions : silence, archive, suppression, verrou, masquage. Tout reste sur le téléphone, l'autre n'en sait rien.
const archives = new Set(), verrous = new Set(), caches = new Set();
let codePrive = "", revele = false;
const range = (k) => partis.has(k) || archives.has(k) || caches.has(k);
OPT.verdisc = ["lock-simple", "Pour les ouvrir", ["Face ID", "Code", "Les deux"], 0, "Ce qu'il faut pour ouvrir une discussion que tu as verrouillée. Les deux : Face ID, puis le code."];

// Verrou : Face ID, code, ou les deux ; redemandé dès qu'on quitte la discussion.
// L'écran attend la réponse de Face ID.
const scanne = (x, f) => { x.el.insertAdjacentHTML("beforeend", `<div class="scan verre" role="status" aria-label="Face ID">${ic("user-focus")}</div>`); x.corps.inert = true; setTimeout(() => { $(".scan", x.el)?.remove(); x.corps.inert = false; f(); }, 820); };
function deverrouille(x, k) {
  const ouvre = () => { x.libre = k; x.va("conversation", { qui: k }); }, v = OPT.verdisc[3], code = () => saisirCode(x, NOMS[k], (c) => (c === x.codeDisc ? ouvre() : false), false, "discussions");
  v === 0 ? scanne(x, ouvre) : v === 1 ? code() : scanne(x, code);
}
const listeDe = (x, s) => classees().filter((l) => s.has(l[0])).map((l) => rangee(l, x)).join("");
Object.assign(ECRANS, { archives: (x) => page("Archivées", `<div class="liste">${listeDe(x, archives) || `<p class="rien">Aucune discussion</p>`}</div>`, "discussions") });
Object.assign(ACT, {
  menudisc(x, l) {
    x.ferme(); const k = x.disc = l.dataset.q, g = GROUPES[k], z = x.el.getBoundingClientRect(), r = l.getBoundingClientRect(), e = x.el.offsetWidth / z.width, L = [["push-pin" + (epingles.has(k) ? "!" : ""), epingles.has(k) ? "Désépingler" : "Épingler en haut", "epingledisc"], [x.muet[k] ? "bell" : "bell-slash", x.muet[k] ? "Remettre le son" : "Mettre en silence", "silence"], [verrous.has(k) ? "lock-simple-open!" : "lock-simple", verrous.has(k) ? "Retirer le verrou" : "Verrouiller", "verrou1"], caches.has(k) ? ["eye", "Ne plus cacher", "decache"] : ["eye-slash", "Cacher", "cache"], g && ["sign-out", "Quitter le groupe", "quitterdisc"], ["trash", "Supprimer", "supdisc"]].filter((o) => o && (k !== "notes" || o[2] !== "silence"));
    x.el.insertAdjacentHTML("beforeend", `<div class="voile flou"></div><div class="menu verre mdisc">${L.map(([i, t, a]) => `<button class="${a === "supdisc" ? "d" : ""}" data-a="${a}" data-k="${k}">${ic(i)}${t}</button>`).join("")}</div>`); l.classList.add("tenue");
    const m = $(".menu", x.el), bas = (r.bottom - z.top) * e + 6, H = x.el.offsetHeight; m.style.top = (bas + m.offsetHeight < H - 12 ? bas : Math.max(56, (r.top - z.top) * e - m.offsetHeight - 6)) + "px";
  },
  nettdisc(x, b) { x.qui = b.dataset.k; ACT.nettoyer(x); },
  epingledisc(x, b) { const k = b.dataset.k; epingles.delete(k) || epingles.add(k); relit(x); },
  silence(x, b) { x.muet[b.dataset.k] = !x.muet[b.dataset.k]; relit(x); },
  archive(x, b) { const k = b.dataset.k, on = !archives.has(k); archives[on ? "add" : "delete"](k); x.defais = () => archives[on ? "delete" : "add"](k); relit(x); x.dit(on ? "Discussion archivée" : "De retour dans la liste", true); },
  supappel(x, b) { const h = b.dataset.h; APPELSOTES.add(h); x.defais = () => APPELSOTES.delete(h); relit(x); x.dit("Appel supprimé", true); },
  supdisc(x, b) { const k = b.dataset.k; partis.add(k); x.defais = () => partis.delete(k); relit(x); x.dit("Discussion supprimée", true); },
  quitterdisc(x, b) { x.qui = b.dataset.k; x.sur(`Quitter ${NOMS[x.qui]} ?`, "Tu n'y recevras plus rien. Tes messages y restent jusqu'à la fin de leur minuteur.", "Quitter", "retire", "ferme"); },
  verrou1(x, b) {
    const k = b.dataset.k; if (verrous.has(k)) return scanne(x, () => { verrous.delete(k); relit(x); });
    const on = () => { verrous.add(k); x.va("discussions"); }; x.ferme();
    if (OPT.verdisc[3] && !x.codeDisc) return saisirCode(x, "Code des discussions", (c) => { x.codeDisc = c; on(); }, false, "discussions"); on();
  },
  // Cacher ne demande rien : le code, choisi une fois dans les réglages, sert à revoir. La ligne du menu est toujours là, code ou
  // pas : elle ne trahit pas qu'il y a des discussions cachées.
  cache(x, b) {
    if (!codePrive) return x.feuille(`<h2>Choisis d'abord un code</h2><p class="aide">Il servira à revoir tes discussions cachées. Tu le choisis une seule fois, dans Verrou de l'app.</p>${gros("Ouvrir le réglage", "ouvreverrou")}`);
    caches.add(b.dataset.k); revele = false; x.va("discussions"); x.dit("Cachée. Pour la revoir, tape ton code dans Rechercher");
  },
  ouvreverrou(x) { x.va("verrou"); },
  decache(x, b) { const k = b.dataset.k; caches.delete(k); relit(x); x.dit(`${NOMS[k]} est de retour dans la liste`, 0, 0, "eye"); },
  codeprive(x) { scanne(x, () => { x.feuille(`<h2>Mon code secret</h2><div class="champl"><input data-s="prive" placeholder="Nouveau code" aria-label="Nouveau code" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="24"><span></span></div>${gros("Enregistrer", "codepriveok", "", "disabled")}`); }); },
  codepriveok(x) { codePrive = $("[data-s=prive]", x.el).value.trim(); x.ferme(); x.dit("Code enregistré"); },
});
SAISIE.prive = (x, i) => { const n = i.value.trim().length; i.nextElementSibling.textContent = n && n < 6 ? `encore ${6 - n}` : ""; $(".feuille .gros", x.el).disabled = n < 6; };
// Le bon code tapé dans la recherche puis validé au clavier montre les discussions cachées ; un mauvais ne se distingue pas d'une recherche vide.
const chercheCode = (x, i) => { if (!codePrive || i.value.trim() !== codePrive) return i.blur(); i.value = ""; i.blur(); revele = true; relit(x); };
