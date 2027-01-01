// Les appels : toucher une ligne ouvre l'historique avec la personne, le bouton rond rappelle.
const AVANT = { lina: [["sortant", "26 min", "20:11", "Lundi"], ["manque", "", "12:40", "Lundi"], ["entrant", "3 min", "18:22", "24 décembre", 1]], max: [["entrant", "9 min", "9:05", "Mardi"], ["manque", "", "19:14", "22 décembre"]], awa: [["sortant", "14 min", "18:30", "Mardi", 1]] };
// Les appels plus anciens ne servent qu'aux fiches et à la liste des enregistrés.
const tousAppels = () => [...APPELS, ...Object.entries(AVANT).flatMap(([k, l]) => l.map(([s, t, h, j, v]) => [k, NOMS[k], s, t, h, j, v]))];
// Le sens, un tilde à sa couleur, puis la durée.
const TILDE = `<svg viewBox="0 0 16 8" aria-hidden="true"><path d="M1.500 5.500C3.500 1 6 1.500 8 4s4.500 3 6.500-1.500"/></svg>`;
const sensDe = (s, t) => `<span class="sa ${s}"><b>${SENS[s]}</b>${t ? TILDE + t : ""}</span>`;
// L'icône dit tout : téléphone ou caméra, et la flèche entre ou sort. Un manqué est rouge.
const icAppel = (s, v) => ic(`${v ? "video" : "phone"}-${s === "sortant" ? "outgoing" : "incoming"}!`), motAppel = (s, v) => `Appel${v ? " vidéo" : ""} ${s === "sortant" ? "sortant" : s === "manque" ? "manqué" : "entrant"}`;
const FILTRESA = [["Tous", () => true], ["Manqués", (a) => a[2] === "manque"], ["Enregistrés", (a) => ENREGA.has(a[5] + a[4])]];
ECRANS.appels = () => {
  const l = (videTout ? [] : filtreAppels === 2 ? tousAppels() : APPELS).filter(([k, , , , h, j]) => !caches.has(k) && !partis.has(k) && !APPELSOTES.has(j + h)), vus = l.filter(FILTRESA[filtreAppels][1]), rates = apercus.has("appels") ? 0 : l.filter(FILTRESA[1][1]).length;
  return `<div class="ecran"><h1 class="vhid">Appels</h1><div class="nappe">${videTout ? "" : `<div class="filtres" role="tablist">${FILTRESA.map(([f], i) => `<button role="tab" aria-selected="${i === filtreAppels}" data-a="filtreappels" data-i="${i}">${f}${i === 1 && !filtreAppels ? nbFiltre(rates, "d") : ""}</button>`).join("")}</div>`}<div class="defile"><div class="liste appels">${vus.map(([k, n, s, t, h, jour, video], r) => `${jour === vus[r - 1]?.[5] ? "" : `<h3 class="titreg">${jour}</h3>`}<div class="li lia ${s === "manque" ? "rate" : ""} ${s === "manque" && rates ? "neuf" : ""}" data-q="${k}" data-h="${jour + h}">${filtreAppels === 2 ? pisteEnr(jour + h, t, NOMS[k], h, avs(k)) : `<button class="toucher" data-a="${s === "repond" ? "varep" : "histo"}" data-q="${k}" aria-label="${n}, ${motAppel(s, video)} à ${h} : ${s === "repond" ? "écouter le message" : "voir l'historique"}"></button>${avs(k)}<span class="m"><b>${n}</b>${sensDe(s, t)}</span><span class="apd"><button class="rappel ${s}" data-va="appel" data-q="${k}" ${video ? 'data-video="1"' : ""} aria-label="${motAppel(s, video)}. Rappeler ${n}">${icAppel(s, video)}</button><time>${h}</time></span>`}</div>`).join("") || (filtreAppels ? `<p class="rien">${filtreAppels === 1 ? "Aucun appel manqué" : "Aucun appel enregistré"}</p>` : vide("phone", "Aucun appel", "Audio ou vidéo, gratuits entre contacts.", "Voir mes contacts", 'data-va="contacts"'))}</div></div></div></div>`;
};
// L'appel manqué est sous les yeux : au bout d'une seconde, son nombre s'en va, ici comme sur l'onglet.
const vuAppels = (x) => { if (apercus.has("appels") || !$(".lia.rate", x.el)) return; x.plus(() => { if (x.nom !== "appels") return; apercus.add("appels"); const n = $(".nbf.d", x.el); if (n && fige()) n.remove(); else if (n) n.animate({ opacity: 0, transform: "scale(.4)" }, { duration: T2, easing: "ease", fill: "forwards" }).finished.then(() => n.remove(), () => {}); $$(".lia.neuf", x.el).forEach((e) => e.classList.remove("neuf")); }, 1400); };
// Tous les appels avec une personne, ou un groupe : les enregistrés d'abord, puis le reste.
const ligneEnr = (h, t, d) => `<div class="enrl" data-h="${h}" data-t="${t}" data-d="${d}">${pisteEnr(h, d, t)}</div>`;
ECRANS.histo = (x) => {
  const k = x.qui, l = [...APPELS.filter((a) => a[0] === k).map(([, , s, t, h, j, v]) => [s, t, h, j, v]), ...(AVANT[k] || [])].filter(([, , h, j]) => !APPELSOTES.has(j + h)), e = l.filter(([, , h, j]) => ENREGA.has(j + h));
  return page("Appels", `${hautFiche(k, GROUPES[k] && { sous: `${GROUPES[k].m.length} membres` })}
    ${e.length ? section(`Enregistrés<em>${e.length}</em>`, ...e.map(([, t, h, j]) => ligneEnr(j + h, `${j}, ${h}`, t))) : ""}
    ${section(`Tous les appels<em>${l.length}</em>`, ...l.map(([s, t, h, j, v]) => `<div class="deuxl hist"><span>${j}${sensDe(s, t)}</span><i class="${s}" role="img" aria-label="${motAppel(s, v)}">${icAppel(s, v)}<time>${h}</time></i></div>`))}`, "appels");
};
ACT.histo = (x, b) => { x.qui = b.dataset.q; x.va("histo"); };
ACT.varep = (x, b) => { x.va("conversation", { qui: b.dataset.q }); const m = $$(".b:has(.repn)", x.el).pop(); if (m) x.montre(m); };
// Tenir l'onglet Appels : choisir plusieurs appels et les effacer, comme les discussions.
const appelsChoisis = (x) => $$(".tridisc .lia[aria-checked=true]", x.el).map((l) => l.dataset.h), nbAppels = (n) => `${n} appel${n > 1 ? "s" : ""}`;
Object.assign(ACT, {
  choisirappels(x) {
    if (x.nom !== "appels") x.va("appels"); x.ferme(); const l = $$(".lia", x.el); if (!l.length || $(".barchoix", x.el)) return;
    $(".ecran", x.el).classList.add("tridisc"); l.forEach((b) => { [...b.children].forEach((e) => (e.inert = true)); b.dataset.a = "cocheappel"; b.setAttribute("role", "checkbox"); b.setAttribute("aria-checked", false); b.insertAdjacentHTML("afterbegin", `<i class="coched">${ic("check")}</i>`); });
    $(".onglets", x.el).insertAdjacentHTML("afterend", `<div class="barchoix bardisc"><button data-a="findisc" aria-label="Terminer">${ic("x")}</button><b aria-live="polite"></b><button class="dang" data-a="suppappels" aria-label="Supprimer">${ic("trash")}</button></div>`);
    ACT.compteappels(x);
  },
  cocheappel(x, b) { b.setAttribute("aria-checked", b.getAttribute("aria-checked") !== "true"); ACT.compteappels(x); },
  compteappels(x) { const n = appelsChoisis(x).length; $(".bardisc b", x.el).textContent = n ? `${n} choisi${n > 1 ? "s" : ""}` : "Choisir"; $(".bardisc .dang", x.el).disabled = !n; },
  suppappels(x) { const l = appelsChoisis(x), n = l.length, e = l.filter((h) => ENREGA.has(h)).length; x.feuille(`<h2 class="une">Supprimer ${n > 1 ? nbAppels(n) : "cet appel"} ?</h2><div class="dessinf">${duo2("trash")}<p><b>${nbAppels(n)}${e ? `, ${e} enregistré${e > 1 ? "s" : ""}` : ""}</b>Sur ce téléphone seulement</p></div><div class="deux"><button data-a="ferme">Annuler</button><button class="p danger" data-a="videappels">Supprimer</button></div>`); },
  videappels(x) { appelsChoisis(x).forEach((h) => APPELSOTES.add(h)); x.ferme(); relit(x); },
});
