// Les appels : toucher une ligne ouvre l'historique avec la personne, le bouton rond rappelle.
const AVANT = { lina: [["sortant", "26 min", "20:11", "Lundi"], ["manque", "", "12:40", "Lundi"], ["entrant", "3 min", "18:22", "24 décembre", 1]], max: [["entrant", "9 min", "9:05", "Mardi"], ["manque", "", "19:14", "22 décembre"]], awa: [["sortant", "14 min", "18:30", "Mardi", 1]] };
// Les appels plus anciens ne servent qu'aux fiches et à la liste des enregistrés.
const tousAppels = () => [...APPELS, ...Object.entries(AVANT).flatMap(([k, l]) => l.map(([s, t, h, j, v]) => [k, NOMS[k], s, t, h, j, v]))];
// Le sens, une vague qui s'allonge avec la durée (une bosse jusqu'à 5 min, quatre après une demi-heure), puis la durée.
const vagueDe = (t) => { const m = parseInt(t) * (/ h/.test(t) ? 60 : 1), n = m > 30 ? 4 : m > 14 ? 3 : m > 5 ? 2 : 1; return `<svg viewBox="0 0 ${n * 12 + 2} 10" preserveAspectRatio="xMinYMid slice" style="width:${n * 12 + 2}px" aria-hidden="true"><path d="M1 5${"q3-6 6 0t6 0".repeat(n)}"/></svg>`; };
const sensDe = (s, t) => `<span class="sa ${s}"><b>${SENS[s]}</b>${t ? vagueDe(t) + t : ""}</span>`;
// L'icône dit tout : téléphone ou caméra, et la flèche entre ou sort. Un manqué est rouge.
const icAppel = (s, v) => ic(`${v ? "video" : "phone"}-${s === "sortant" ? "outgoing" : "incoming"}!`), motAppel = (s, v) => `Appel${v ? " vidéo" : ""} ${s === "sortant" ? "sortant" : s === "manque" ? "manqué" : "entrant"}`;
const FILTRESA = [["Tous", () => true], ["Manqués", (a) => a[2] === "manque"], ["Enregistrés", (a) => ENREGA.has(a[5] + a[4])]];
ECRANS.appels = () => {
  const l = (videTout ? [] : filtreAppels === 2 ? tousAppels() : APPELS).filter(([k, , , , h, j]) => !caches.has(k) && !partis.has(k) && !APPELSOTES.has(j + h)), vus = l.filter(FILTRESA[filtreAppels][1]), rates = apercus.has("appels") ? 0 : l.filter(FILTRESA[1][1]).length;
  return `<div class="ecran"><div class="tete"><h1>Appels</h1></div><div class="nappe">${videTout ? "" : `<div class="filtres" role="tablist">${FILTRESA.map(([f], i) => `<button role="tab" aria-selected="${i === filtreAppels}" data-a="filtreappels" data-i="${i}">${f}${i === 1 && !filtreAppels ? nbFiltre(rates, "d") : ""}</button>`).join("")}</div>`}<div class="defile"><div class="liste appels">${vus.map(([k, n, s, t, h, jour, video], r) => `${jour === vus[r - 1]?.[5] ? "" : `<h3 class="titreg">${jour}</h3>`}<div class="li lia ${s === "manque" ? "rate" : ""} ${s === "manque" && rates ? "neuf" : ""}" data-q="${k}" data-h="${jour + h}">${filtreAppels === 2 ? pisteEnr(jour + h, t, NOMS[k], h, avs(k)) : `<button class="toucher" data-a="${s === "repond" ? "varep" : "histo"}" data-q="${k}" aria-label="${n}, ${motAppel(s, video)} à ${h} : ${s === "repond" ? "écouter le message" : "voir l'historique"}"></button>${avs(k)}<span class="m"><b>${n}</b>${sensDe(s, t)}</span><span class="apd"><button class="rappel ${s}" data-va="appel" data-q="${k}" ${video ? 'data-video="1"' : ""} aria-label="${motAppel(s, video)}. Rappeler ${n}">${icAppel(s, video)}</button><time>${h}</time></span>`}</div>`).join("") || (filtreAppels ? `<p class="rien">${filtreAppels === 1 ? "Aucun appel manqué" : "Aucun appel enregistré"}</p>` : vide("phone", "Aucun appel", "Audio ou vidéo, gratuits entre contacts.", "Voir mes contacts", 'data-va="contacts"'))}</div></div></div></div>`;
};
// L'appel manqué est sous les yeux : au bout d'une seconde, son nombre s'en va, ici comme sur l'onglet.
const vuAppels = (x) => { if (apercus.has("appels") || !$(".lia.rate", x.el)) return; x.plus(() => { if (x.nom !== "appels") return; apercus.add("appels"); const n = $(".nbf.d", x.el); if (n) x.sort(n, { opacity: 0, transform: "scale(.4)" }, T2); $$(".lia.neuf", x.el).forEach((e) => e.classList.remove("neuf")); }, 1400); };
// Tous les appels avec une personne, ou un groupe : les enregistrés d'abord, puis le reste.
const ligneEnr = (h, t, d) => `<div class="enrl" data-h="${h}" data-t="${t}" data-d="${d}">${pisteEnr(h, d, t)}</div>`;
ECRANS.histo = (x) => {
  const k = x.qui, l = [...APPELS.filter((a) => a[0] === k).map(([, , s, t, h, j, v]) => [s, t, h, j, v]), ...(AVANT[k] || [])].filter(([, , h, j]) => !APPELSOTES.has(j + h)), e = l.filter(([, , h, j]) => ENREGA.has(j + h));
  return page("Appels", `${hautFiche(k, GROUPES[k] && { sous: `${GROUPES[k].m.length} membres` })}
    ${e.length ? section(`Enregistrés<em>${e.length}</em>`, ...e.map(([, t, h, j]) => ligneEnr(j + h, `${j}, ${h}`, t))) : ""}
    ${section(`Tous les appels<em>${l.length}</em>`, ...l.map(([s, t, h, j, v]) => `<div class="deuxl hist"><span>${j}, ${h}${sensDe(s, t)}</span><i class="${s}" role="img" aria-label="${motAppel(s, v)}">${icAppel(s, v)}</i></div>`))}`, "appels");
};
ACT.histo = (x, b) => { x.qui = b.dataset.q; x.va("histo"); };
ACT.varep = (x, b) => { x.va("conversation", { qui: b.dataset.q }); const m = $$(".b:has(.repn)", x.el).pop(); if (m) x.montre(m); };
