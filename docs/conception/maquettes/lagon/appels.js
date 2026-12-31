// Les appels : toucher une ligne ouvre l'historique avec la personne, le bouton rond rappelle.
const AVANT = { lina: [["sortant", "26 min", "20:11", "Lundi"], ["manque", "", "12:40", "Lundi"], ["entrant", "3 min", "18:22", "24 décembre", 1]], max: [["entrant", "9 min", "9:05", "Mardi"], ["manque", "", "19:14", "22 décembre"]], awa: [["sortant", "14 min", "18:30", "Mardi", 1]] };
// Les appels plus anciens ne servent qu'aux fiches et à la liste des enregistrés.
const tousAppels = () => [...APPELS, ...Object.entries(AVANT).flatMap(([k, l]) => l.map(([s, t, h, j, v]) => [k, NOMS[k], s, t, h, j, v]))];
// Le sens d'abord, puis un petit trait et la durée.
const sensDe = (s, t) => `<span class="sa ${s}"><b>${SENS[s]}</b>${t ? `<i></i>${t}` : ""}</span>`;
// L'icône dit tout : téléphone ou caméra, et la flèche entre ou sort. Un manqué est rouge.
const icAppel = (s, v) => ic(`${v ? "video" : "phone"}-${s === "sortant" ? "outgoing" : "incoming"}!`), motAppel = (s, v) => `Appel${v ? " vidéo" : ""} ${s === "sortant" ? "sortant" : s === "manque" ? "manqué" : "entrant"}`;
const FILTRESA = [["Tous", () => true], ["Manqués", (a) => a[2] === "manque"], ["Enregistrés", (a) => ENREGA.has(a[5] + a[4])]];
ECRANS.appels = () => {
  const l = (videTout ? [] : filtreAppels === 2 ? tousAppels() : APPELS).filter(([k, , , , h, j]) => !caches.has(k) && !partis.has(k) && !APPELSOTES.has(j + h)), vus = l.filter(FILTRESA[filtreAppels][1]), rates = apercus.has("appels") ? 0 : l.filter(FILTRESA[1][1]).length;
  return `<div class="ecran"><div class="tete"><h1>Appels</h1></div><div class="nappe">${videTout ? "" : `<div class="filtres" role="tablist">${FILTRESA.map(([f], i) => `<button role="tab" aria-selected="${i === filtreAppels}" data-a="filtreappels" data-i="${i}">${f}${i === 1 && !filtreAppels ? nbFiltre(rates, "d") : ""}</button>`).join("")}</div>`}<div class="defile"><div class="liste appels">${vus.map(([k, n, s, t, h, jour, video], r) => `${jour === vus[r - 1]?.[5] ? "" : `<h3 class="titreg">${jour}</h3>`}<div class="li lia ${s === "manque" ? "rate" : ""} ${s === "manque" && rates ? "neuf" : ""}" data-q="${k}" data-h="${jour + h}">${filtreAppels === 2 ? pisteEnr(jour + h, t, NOMS[k], h, avs(k)) : `<button class="toucher" data-a="histo" data-q="${k}" aria-label="${n}, ${motAppel(s, video)} à ${h} : voir l'historique"></button>${avs(k)}<span class="m"><b>${n}</b>${sensDe(s, t)}</span><time>${h}</time><button class="rappel ${s}" data-va="appel" data-q="${k}" ${video ? 'data-video="1"' : ""} aria-label="${motAppel(s, video)}. Rappeler ${n}">${icAppel(s, video)}</button>`}</div>`).join("") || (filtreAppels ? `<p class="rien">${filtreAppels === 1 ? "Aucun appel manqué" : "Aucun appel enregistré"}</p>` : vide("phone", "Aucun appel", "Audio ou vidéo, gratuits entre contacts.", "Voir mes contacts", 'data-va="contacts"'))}</div></div></div></div>`;
};
// L'appel manqué est sous les yeux : au bout d'une seconde, son nombre s'en va, ici comme sur l'onglet.
const vuAppels = (x) => { if (apercus.has("appels") || !$(".lia.rate", x.el)) return; x.plus(() => { if (x.nom !== "appels") return; apercus.add("appels"); const n = $(".nbf.d", x.el); if (n) x.sort(n, { opacity: 0, transform: "scale(.4)" }, T2); $$(".lia.neuf", x.el).forEach((e) => e.classList.remove("neuf")); }, 1400); };
// Tous les appels avec une personne, ou un groupe : les enregistrés d'abord, puis le reste.
const ligneEnr = (h, t, d) => `<div class="enrl" data-h="${h}" data-t="${t}" data-d="${d}">${pisteEnr(h, d, t)}</div>`;
ECRANS.histo = (x) => {
  const k = x.qui, l = [...APPELS.filter((a) => a[0] === k).map(([, , s, t, h, j, v]) => [s, t, h, j, v]), ...(AVANT[k] || [])].filter(([, , h, j]) => !APPELSOTES.has(j + h)), e = l.filter(([, , h, j]) => ENREGA.has(j + h));
  return page("Appels", `<div class="ficha"><span class="cadrea">${avs(k)}</span><h2>${nomc(k)}${pastille(k)}</h2><small>${l.length} appel${l.length > 1 ? "s" : ""}${e.length ? `, ${e.length} enregistré${e.length > 1 ? "s" : ""}` : ""}</small><div class="trio joindre3">${[["phone!", "Appeler", "appel"], ["chat-circle-dots!", "Message", "conversation"], ["video-camera!", "Vidéo", "appel", 1]].map(([i, t, v, d]) => `<button data-va="${v}" data-q="${k}" ${d ? 'data-video="1"' : ""}>${ic(i)}${t}</button>`).join("")}</div></div>
    ${e.length ? section("Enregistrés", ...e.map(([, t, h, j]) => ligneEnr(j + h, `${j}, ${h}`, t))) : ""}
    ${section("Tous les appels", ...l.map(([s, t, h, j, v]) => `<div class="deuxl hist"><span>${j}, ${h}${sensDe(s, t)}</span><i class="${s}" role="img" aria-label="${motAppel(s, v)}">${icAppel(s, v)}</i></div>`))}`, "appels");
};
ACT.histo = (x, b) => { x.qui = b.dataset.q; x.va("histo"); };
