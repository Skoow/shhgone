// Discussions : silence, archive, suppression, verrou, masquage. Tout reste sur le téléphone, l'autre n'en sait rien.
const archives = new Set(), verrous = new Set(), caches = new Set();
let codePrive = "", revele = false;
const range = (k) => partis.has(k) || archives.has(k) || caches.has(k);
OPT.verdisc = ["lock-simple", "Discussions verrouillées", ["Face ID", "Code", "Les deux"], 0, "Ce qu'il faut pour ouvrir une discussion que tu as verrouillée. Les deux : Face ID, puis le code."];
const PRIVE = `<p class="aide" hidden>La discussion disparaît partout : liste, contacts, appels, notifications. Ses appels ne sonnent pas. Pour la revoir, tape le code dans Rechercher, puis Entrée. Code oublié : il se change dans Réglages, avec Face ID.</p>`;

// Verrou : Face ID, code, ou les deux ; redemandé dès qu'on quitte la discussion.
const scanne = (x, f) => { x.el.insertAdjacentHTML("beforeend", `<div class="scan verre" role="status" aria-label="Face ID">${ic("user-focus")}</div>`); setTimeout(() => { $(".scan", x.el)?.remove(); f(); }, 820); };
function deverrouille(x, k) {
  const ouvre = () => { x.libre = k; x.va("conversation", { qui: k }); }, v = OPT.verdisc[3], code = () => saisirCode(x, NOMS[k], (c) => (c === x.codeDisc ? ouvre() : false), false, "discussions");
  v === 0 ? scanne(x, ouvre) : v === 1 ? code() : scanne(x, code);
}
// Glisser une discussion : à droite supprimer, à gauche archiver.
function glisseLigne(x, l, e0) {
  const k = x.el.offsetWidth / x.el.getBoundingClientRect().width, L = l.offsetWidth; let d = 0, p = null;
  const m = (e) => {
    const dx = (e.clientX - e0.clientX) * k; if (!p && (Math.abs(dx) < 9 || Math.abs(e.clientY - e0.clientY) * k > Math.abs(dx))) return; clearTimeout(x.appui);
    if (!p) { p = document.createElement("div"); p.className = "fondli"; p.innerHTML = `<span>${ic("trash")}</span><span>${ic(archives.has(l.dataset.q) ? "arrow-u-up-left" : "archive")}</span>`; l.before(p); p.append(l); }
    d = dx; l.style.transform = `translateX(${d}px)`; p.classList.toggle("sup", d < 0); p.classList.toggle("pret", Math.abs(d) > L * .32);
  };
  const fin = () => {
    for (const n of ["pointermove", "pointerup", "pointercancel"]) removeEventListener(n, n === "pointermove" ? m : fin); if (!p) return; x.glissee = true; setTimeout(() => (x.glissee = false));
    const part = Math.abs(d) > L * .32, vers = part ? Math.sign(d) * L : 0; l.style.transition = "transform .22s cubic-bezier(.2,.8,.2,1)"; l.style.transform = `translateX(${vers}px)`;
    setTimeout(() => { if (!part) { p.replaceWith(l); l.style.cssText = ""; return; } p.style.height = p.offsetHeight + "px"; p.offsetHeight; p.classList.add("ferme"); setTimeout(() => ACT[d < 0 ? "supdisc" : "archive"](x, { dataset: { k: l.dataset.q } }), 220); }, 220);
  };
  addEventListener("pointermove", m); addEventListener("pointerup", fin); addEventListener("pointercancel", fin);
}
const listeDe = (x, s) => classees().filter((l) => s.has(l[0])).map((l) => rangee(l, x)).join("");
Object.assign(ECRANS, { archives: (x) => page("Archivées", `<div class="liste">${listeDe(x, archives) || `<p class="rien">Aucune discussion</p>`}</div>`, "discussions") });
Object.assign(ACT, {
  menudisc(x, l) {
    x.ferme(); const k = x.disc = l.dataset.q, g = GROUPES[k], z = x.el.getBoundingClientRect(), r = l.getBoundingClientRect(), e = x.el.offsetWidth / z.width, L = [["push-pin" + (epingles.has(k) ? "!" : ""), epingles.has(k) ? "Désépingler" : "Épingler en haut", "epingledisc"], [x.muet[k] ? "bell" : "bell-slash", x.muet[k] ? "Remettre le son" : "Mettre en silence", "silence"], [verrous.has(k) ? "lock-simple-open!" : "lock-simple", verrous.has(k) ? "Retirer le verrou" : "Verrouiller", "verrou1"], caches.has(k) ? ["eye", "Ne plus cacher", "montre"] : ["eye-slash", "Cacher", "cache"], [archives.has(k) ? "arrow-u-up-left" : "archive", archives.has(k) ? "Désarchiver" : "Archiver", "archive"], g && ["sign-out", "Quitter le groupe", "quitterdisc"], ["trash", "Supprimer", "supdisc"]].filter((o) => o && (k !== "notes" || o[2] !== "silence"));
    x.el.insertAdjacentHTML("beforeend", `<div class="voile flou"></div><div class="menu verre mdisc">${L.map(([i, t, a]) => `<button class="${a === "supdisc" ? "d" : ""}" data-a="${a}" data-k="${k}">${ic(i)}${t}</button>`).join("")}</div>`); l.classList.add("tenue");
    const m = $(".menu", x.el), bas = (r.bottom - z.top) * e + 6, H = x.el.offsetHeight; m.style.top = (bas + m.offsetHeight < H - 12 ? bas : Math.max(56, (r.top - z.top) * e - m.offsetHeight - 6)) + "px";
  },
  epingledisc(x, b) { const k = b.dataset.k; epingles.delete(k) || epingles.add(k); relit(x); },
  silence(x, b) { x.muet[b.dataset.k] = !x.muet[b.dataset.k]; relit(x); },
  archive(x, b) { const k = b.dataset.k, on = !archives.has(k); archives[on ? "add" : "delete"](k); x.defais = () => archives[on ? "delete" : "add"](k); relit(x); x.dit(on ? "Discussion archivée" : "De retour dans la liste", true); },
  supdisc(x, b) { const k = b.dataset.k; partis.add(k); x.defais = () => partis.delete(k); relit(x); x.dit("Discussion supprimée", true); },
  quitterdisc(x, b) { x.qui = b.dataset.k; x.sur(`Quitter ${NOMS[x.qui]} ?`, "Tu n'y recevras plus rien. Tes messages s'effacent chez tout le monde.", "Quitter", "retire", "ferme"); },
  verrou1(x, b) {
    const k = b.dataset.k; if (verrous.has(k)) return scanne(x, () => { verrous.delete(k); relit(x); });
    const on = () => { verrous.add(k); x.va("discussions"); }; x.ferme();
    if (OPT.verdisc[3] && !x.codeDisc) return saisirCode(x, "Code des discussions", (c) => { x.codeDisc = c; on(); }, false, "discussions"); on();
  },
  cache(x, b) { const k = x.disc = b.dataset.k; if (codePrive) return ACT.cacheok(x); x.feuille(`<h2>Cacher ${NOMS[k]}${PI}</h2>${PRIVE}<div class="champl"><input data-s="prive" placeholder="Ton code secret" aria-label="Ton code secret" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="24"><span></span></div>${gros("Cacher", "cacheok", "", "disabled")}`); },
  cacheok(x) { const i = $("[data-s=prive]", x.el); if (i) codePrive = i.value.trim(); caches.add(x.disc); revele = false; x.va("discussions"); },
  montre(x, b) { caches.delete(b.dataset.k); x.va("discussions"); },
  codeprive(x) { scanne(x, () => { x.feuille(`<h2>Code des discussions cachées</h2><div class="champl"><input data-s="prive" placeholder="Nouveau code" aria-label="Nouveau code" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="24"><span></span></div>${gros("Enregistrer", "codepriveok", "", "disabled")}`); }); },
  codepriveok(x) { codePrive = $("[data-s=prive]", x.el).value.trim(); x.ferme(); },
});
SAISIE.prive = (x, i) => { const n = i.value.trim().length; i.nextElementSibling.textContent = n && n < 6 ? `encore ${6 - n}` : ""; $(".feuille .gros", x.el).disabled = n < 6; };
// Entrée dans la recherche : le bon code montre les discussions cachées ; un mauvais ne dit rien de plus qu'une recherche vide.
const chercheCode = (x, i) => { if (!codePrive || i.value.trim() !== codePrive) return i.blur(); i.value = ""; i.blur(); revele = true; relit(x); };
