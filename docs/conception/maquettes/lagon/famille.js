// Famille : pas besoin d'un groupe. Chaque proche accepte d'entrer, choisit ce qu'il montre et voit qui partage quoi.
const PROCHES = new Map([["papa", ["À la maison", 63, 30, "il y a 2 min"]], ["sarah", ["En route, 12 min", 28, 60, "à l'instant"]], ["max", ["Ne partage pas"]]]);
const LIEUX = { Maison: 1, École: 0, Travail: 0 }; let montre = false, secours = false;
const pinsFamille = () => [...PROCHES].filter(([, v]) => v[1]).map(([k, [, l, t]]) => `<span class="pin vivant" data-k="${k}" style="left:${l}%;top:${t}%">${av(k)}</span>`).join("") + (montre || secours ? `<span class="pin vivant" style="left:46%;top:46%">${av("moi")}</span>` : "");
const inter = (i, t, a, v, d = "") => `<button role="switch" aria-checked="${!!v}" data-a="${a}" ${d}>${ic(i)}<span>${t}</span><i class="int"></i></button>`;
ECRANS.famille = () => page("Famille", `<button class="minicarte haute" data-a="cartefamille" aria-label="Agrandir la carte">${PLAN}${pinsFamille()}</button>
  ${gr(`<div class="aider">${ic("lifebuoy")}<span>Appel à l'aide<small>${secours ? "Ta famille te voit" : "Garde le doigt appuyé"}</small></span>${secours ? `<button class="sos envoye" data-a="finaide">Je vais bien</button>` : `<button class="sos" aria-label="Appel à l'aide, maintenir appuyé"><i></i><b>Aide</b></button>`}</div>`)}<p class="sousgr">Danger immédiat : appelle le 112</p>
  ${gr(...[...PROCHES].map(([k, [e, , , maj]]) => `<button data-a="proche" data-k="${k}">${av(k)}<span>${NOMS[k]}</span><small class="etatp">${e}${maj ? `<i>${maj}</i>` : ""}</small></button>`), rg("user-plus", "Ajouter un proche", "", "ajouteproche"))}${ENREG.length ? gr(rg("floppy-disk", "Trajets enregistrés", ENREG.length, "trajetsgardes")) : ""}
  ${section("Ce que je montre", inter("map-pin", "Ma position en direct", "montre", montre), inter("path", "Mon trajet, 72 h", "montretrajet", trajetMoi, montre ? "" : "disabled"), rg("bell", "Dire quand j'arrive", Object.keys(LIEUX).filter((l) => LIEUX[l]).join(", ") || "Jamais", "arrivees"))}`);
window.tientSos = (x) => {
  const b = $(".sos:not(.envoye)", x.el); if (!b) return; let t;
  const part = () => { if (b.classList.contains("tenu")) return; b.classList.add("tenu"); t = setTimeout(() => { secours = true; navigator.vibrate?.(80); x.va("famille"); }, 1500); }, lache = () => { clearTimeout(t); b.classList.remove("tenu"); };
  b.onpointerdown = part; b.onpointerup = b.onpointerleave = b.onpointercancel = b.onblur = b.onkeyup = lache; b.oncontextmenu = (e) => e.preventDefault(); b.onkeydown = (e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); part(); } };
};
Object.assign(ACT, {
  cartefamille(x) { carte(x, pinsFamille(), `<div class="piedcercle verre">${[...PROCHES].map(([k, [e, l, t, maj]]) => `<button ${l ? `data-a="centre" data-l="${l}" data-t="${t}"` : "disabled"}>${av(k)}<b>${NOMS[k]}</b><span class="etatp">${e}${maj ? `<i>${maj}</i>` : ""}</span></button>`).join("")}</div>`); },
  montre(x) { montre = !montre; if (!montre) { trajetMoi = false; VOIENT.clear(); } relit(x); },
  arrivees(x) { x.feuille(`<h2>Dire quand j'arrive</h2>${gr(...Object.keys(LIEUX).map((l) => inter("map-pin", l, "lieu", LIEUX[l], `data-l="${l}"`)))}<p class="sousgr">Ta famille est prévenue quand tu y es. Ton trajet reste privé.</p>${gros("C'est bon", "arriveesok")}`); },
  lieu(x, b) { const l = b.dataset.l; LIEUX[l] ^= 1; b.setAttribute("aria-checked", !!LIEUX[l]); },
  arriveesok(x) { x.va("famille"); },
  proche(x, b) { const k = b.dataset.k; x.feuille(`<div class="fiche">${av(k)}<h2>${NOMS[k]}<small>${PROCHES.get(k)[0]}</small></h2></div>${aTrajet(k) ? `<button class="ligne" data-a="trajet" data-k="${k}"><span>Trajet, 72 h</span><small>${ic("caret-right")}</small></button>` : ""}<button class="ligne d" data-a="retireproche" data-k="${k}"><span>Retirer de la famille</span></button>`); },
  retireproche(x, b) { PROCHES.delete(b.dataset.k); x.va("famille"); },
  ajouteproche(x) { const l = CONTACTS.filter((k) => !PROCHES.has(k) && !partis.has(k) && !caches.has(k)); x.feuille(`<h2>Ajouter un proche</h2>${l.length ? gr(...l.map((k) => `<button data-a="demandeproche" data-k="${k}">${av(k)}<span>${NOMS[k]}</span></button>`)) : `<p class="vide">Tous tes contacts y sont déjà</p>`}`); },
  demandeproche(x, b) { PROCHES.set(b.dataset.k, ["Pas encore accepté"]); x.va("famille"); },
  finaide(x) { secours = false; x.va("famille"); },
});

// Trajet des 72 dernières heures d'un proche qui partage sa position : gardé chiffré sur les téléphones, jamais lisible par le serveur,
// effacé après 72 h sauf enregistrement volontaire. Un point : x, y sur le plan, minutes depuis lundi 0 h, mode jusqu'au point suivant.
const MODES = { arret: ["map-pin", "Sur place"], marche: ["person-simple-walk", "À pied"], course: ["person-simple-run", "En courant"], velo: ["bicycle", "À vélo"], voiture: ["car", "En voiture"], train: ["train", "En train, approximatif"] };
const T = (j, h, m) => j * 1440 + h * 60 + m, JOURS = ["Lun.", "Mar.", "Mer.", "Jeu."];
const TRAJETS = {
  papa: { cam: [[248, 374, "carrefour des Tilleuls", "ville"], [337, 371, "rue du Marché", "ville"], [155, 233, "avenue du Parc", "signal"], [296, 304, "gare", "ville"]],
    p: [[248, 270, T(0, 18, 6), "arret"], [248, 270, T(1, 8, 10), "velo"], [248, 374, T(1, 8, 17), "velo"], [337, 371, T(1, 8, 24), "velo"], [336, 430, T(1, 8, 31), "arret"], [336, 430, T(1, 17, 40), "velo"], [337, 371, T(1, 17, 47), "velo"], [248, 374, T(1, 17, 54), "velo"], [248, 270, T(1, 18, 2), "arret"],
      [248, 270, T(2, 9, 30), "marche"], [214, 296, T(2, 9, 37), "course"], [180, 300, T(2, 9, 42), "course"], [186, 350, T(2, 9, 50), "course"], [226, 352, T(2, 9, 57), "course"], [214, 296, T(2, 10, 6), "marche"], [248, 270, T(2, 10, 14), "arret"],
      [248, 270, T(2, 14, 0), "voiture"], [248, 240, T(2, 14, 1), "voiture"], [155, 233, T(2, 14, 5), "voiture"], [157, 160, T(2, 14, 8), "voiture"], [128, 160, T(2, 14, 11), "arret"], [128, 160, T(2, 15, 30), "voiture"], [157, 160, T(2, 15, 33), "voiture"], [155, 233, T(2, 15, 36), "voiture"], [248, 240, T(2, 15, 40), "voiture"], [248, 270, T(2, 15, 41), "arret"],
      [248, 270, T(3, 7, 48), "marche"], [250, 304, T(3, 7, 53), "marche"], [296, 304, T(3, 8, 0), "train"], [338, 162, T(3, 8, 26), "arret"], [338, 162, T(3, 16, 50), "train"], [296, 304, T(3, 17, 16), "arret"], [296, 304, T(3, 17, 22), "marche"], [250, 304, T(3, 17, 29), "marche"], [248, 270, T(3, 17, 34), "arret"], [248, 270, T(3, 18, 6)]] },
  sarah: { cam: [[62, 372, "rue du Lac", "ville"], [64, 516, "pont", "signal"]],
    p: [[60, 440, T(0, 18, 6), "arret"], [60, 440, T(1, 7, 45), "voiture"], [62, 372, T(1, 7, 48), "voiture"], [152, 374, T(1, 7, 52), "arret"], [152, 374, T(1, 18, 10), "voiture"], [62, 372, T(1, 18, 14), "voiture"], [60, 440, T(1, 18, 17), "arret"],
      [60, 440, T(3, 17, 55), "velo"], [64, 516, T(3, 18, 1), "velo"], [109, 511, T(3, 18, 6)]] } };
// Caméras : lieux d'exemple dans la maquette. Chacune dit d'où elle vient : « ville », la liste publiée par la ville, avec sa date de mise à jour ;
// « signal », signalée par des contributeurs, jamais présentée comme certaine. Deux marques différentes sur le plan.
const CAM_MAJ = "3 nov.", SOURCE = { ville: `Ville, données publiques, mise à jour le ${CAM_MAJ}`, signal: "Signalée par des contributeurs, non vérifiée" };
const attente = (m) => m < 60 ? `${Math.round(m)} min` : `${Math.floor(m / 60)} h ${String(Math.round(m % 60)).padStart(2, "0")}`;
// Trajets enregistrés : proche, dates, jours de la semaine.
const ENREG = [["sarah", "12 au 15 décembre", ["Sam.", "Dim.", "Lun.", "Mar."]]];
const quand = (t, j) => `${j[Math.floor(t / 1440)]} ${String(Math.floor(t / 60) % 24).padStart(2, "0")}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
const picto = (i, t) => `<svg x="${-t / 2}" y="${-t / 2}" width="${t}" height="${t}" viewBox="0 0 256 256">${ICONES[i]}</svg>`;
const proches = () => [...PROCHES].filter(([, v]) => v[0] !== "Pas encore accepté").map(([k]) => k);
SAISIE.trajet = (x, i) => { x.trajetJoue(false); x.trajetVa(+i.value); };
Object.assign(ACT, {
  // Le chemin entier reste visible, pâle. Le trait plein et le point disent où la personne en était : au curseur, ou en relecture accélérée
  // depuis le départ de la période choisie. Le point porte le mode du tronçon et regarde dans le sens de la marche ; à l'arrêt, il dit
  // depuis quand et combien de temps. Une caméra s'allume quand le point passe devant, avec l'heure.
  trajet(x, b) {
    const k = b.dataset.k, g = ENREG[b.dataset.g], { p, cam } = TRAJETS[k], j = g ? g[2] : JOURS, n = p.length - 1, vus = new Set(), X = p.map((q) => q[0]), Y = p.map((q) => q[1]), calme = fige();
    // Un passage : le moment où le point arrive devant la caméra, pas chaque minute où il y reste.
    const passages = cam.map(([cx, cy]) => p.flatMap((q, i) => q[0] === cx && q[1] === cy && !(i && p[i - 1][0] === cx && p[i - 1][1] === cy) ? [i] : []));
    // Longueur parcourue à chaque point, et durée de relecture de chaque tronçon : un arrêt dure le temps de lire sa pastille, un déplacement suit sa longueur.
    const L = [0]; for (let i = 0; i < n; i++) L.push(L[i] + Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]));
    const D = p.slice(0, n).map((q, i) => q[3] === "arret" ? 900 : Math.max(250, (L[i + 1] - L[i]) * 9)), runs = [];
    let traits = "", faits = "", pastilles = "";
    for (let a = 0; a < n;) { const m = p[a][3]; let z = a; while (z < n && p[z][3] === m) z++;
      if (m === "arret") pastilles += `<circle class="halte" cx="${p[a][0]}" cy="${p[a][1]}" r="4.5"/>`;
      else { const d = `d="M${p.slice(a, z + 1).map((q) => q[0] + " " + q[1]).join("L")}"`; traits += `<path class="${m === "train" ? "flou" : ""}" ${d}/>`; if (m !== "train") faits += `<path class="fait" ${d}/>`; runs.push([a, z, m === "train"]);
        const lg = (q) => L[q + 1] - L[q]; let i = a; for (let q = a; q < z; q++) if (lg(q) > lg(i) + .5) i = q; const c = `${(p[i][0] + p[i + 1][0]) / 2} ${(p[i][1] + p[i + 1][1]) / 2}`; if (!vus.has(c)) { vus.add(c); pastilles += `<g class="mo" transform="translate(${c})"><circle r="9.5"/>${picto(MODES[m][0], 12)}</g>`; } }
      a = z; }
    // Périodes : le dernier jour, son après-midi, ou tout. Le curseur part du moment où la période commence.
    const jour = Math.floor(p[n][2] / 1440) * 1440, uDe = (t) => { if (t <= p[0][2]) return 0; const i = p.findIndex((q, w) => w < n && p[w + 1][2] > t); return i + (t - p[i][2]) / (p[i + 1][2] - p[i][2]); }, DEBUTS = [uDe(jour), uDe(jour + 720), 0];
    x.ferme(); $$(".vision", x.el).forEach((v) => v.remove());
    carte(x, `<svg class="trace" viewBox="0 0 390 844" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${traits}${faits}${pastilles}${cam.map(([cx, cy, , src], i) => `<g class="cam ${src}" data-c="${i}" transform="translate(${cx} ${cy})"><circle r="12"/>${picto("security-camera", 16)}<text y="-17"></text></g>`).join("")}</svg><span class="pin suivi" data-k="${k}"><i class="nez"></i><span class="mob"></span><b class="tqa" hidden></b></span>`,
      `<p class="titrecarte verre">${g ? `Trajet enregistré<small>${g[1]}</small>` : `Trajet de ${NOMS[k]}<small>72 h</small>`}</p><div class="piedtrajet verre"><div class="tq">${av(k)}<span><b>${NOMS[k]}</b><small class="tqh"></small></span><span class="tqm"></span></div>${seg(g ? ["Dernier jour", "Après-midi", "Tout"] : ["Aujourd'hui", "Cet après-midi", "72 h"], 2, "trajetperiode").replace('class="seg"', 'class="seg trois tqp" aria-label="Période"')}<div class="tql"><button class="rond" data-a="trajetjoue" aria-label="Rejouer le trajet" ${calme ? "hidden" : ""}>${ic("play!")}</button><input type="range" class="curseur" min="0" max="${n}" step="0.05" value="${n}" data-s="trajet" aria-label="Moment du trajet"><button class="bt tqv" data-a="trajetvitesse" aria-label="Vitesse de lecture" ${calme ? "hidden" : ""}>1×</button></div><div class="tqe"><small>${quand(p[0][2], j)}</small><small>${g ? quand(p[n][2], j) : "Maintenant"}</small></div><p class="tqc">${ic("security-camera")}<span></span><button class="info" data-a="infotrajet" data-k="${k}" aria-label="Ce que montre le trajet">i</button></p>${g ? gros(ic("export") + "Remettre le fichier", "trajetremet") : gros(ic("floppy-disk") + "Enregistrer", "trajetgarde", "", `data-k="${k}"`)}</div>`);
    const v = $(".vision", x.el), m = $(".monde", x.el), e = Math.max(m.offsetWidth / 390, m.offsetHeight / 844), pin = $(".suivi", m), cur = $(".curseur", x.el), px = (w) => (w - 195) * e + m.offsetWidth / 2, py = (w) => (w - 422) * e + m.offsetHeight / 2;
    const ecrit = (e, t, html) => { if (e.dataset.t !== t) { e.dataset.t = t; e[html ? "innerHTML" : "textContent"] = t; } };
    const bases = $$(".trace path:not(.fait)", m), pleins = $$(".trace .fait", m), cams = $$(".cam", m), S = { u0: 0, vit: 1 }, nv = cam.filter((c) => c[3] === "ville").length, ns = cam.length - nv, long = (u) => { const i = Math.min(n - 1, Math.floor(u)); return L[i] + (L[i + 1] - L[i]) * (u - i); };
    x.trajetVa = (u) => { u = Math.max(S.u0, Math.min(n, u)); S.u = u; const i = Math.min(n - 1, Math.floor(u)), f = u - i, a = p[i], z = p[i + 1], arret = a[3] === "arret", [ico, nom] = MODES[a[3]];
      const pres = passages.findIndex((l) => l.some((w) => Math.abs(w - u) < .12)), c = pres >= 0 ? pres : S.tenu && performance.now() < S.tenu[1] ? S.tenu[0] : -1;
      pin.style.transform = `translate(${px(a[0] + (z[0] - a[0]) * f)}px,${py(a[1] + (z[1] - a[1]) * f)}px)`;
      if (pin.dataset.m !== a[3]) { pin.dataset.m = a[3]; $(".mob", pin).innerHTML = ic(ico); $(".tqm", x.el).innerHTML = ic(ico) + nom; }
      if (!arret && S.seg !== i) { pin.style.setProperty("--cap", Math.atan2(z[1] - a[1], z[0] - a[0]) * 180 / Math.PI + "deg"); pin.style.setProperty("--face", z[0] < a[0] ? -1 : 1); } S.seg = i;
      const t = $(".tqa", pin); if (t.hidden === arret) t.hidden = !arret; if (arret) ecrit(t, `${attente(z[2] - a[2])} · ${quand(a[2], j).slice(-5)}`);
      ecrit($(".tqh", x.el), u === n && !g ? "Maintenant" : quand(Math.round(a[2] + (z[2] - a[2]) * f), j));
      // Le trait plein : de début de période jusqu'au point. Le train, déduit, reste en pointillé : il fonce seulement une fois parcouru.
      const l0 = long(S.u0), lu = long(u); let q = 0; runs.forEach(([ra, rz, train], r) => { if (train) return bases[r].classList.toggle("passe", lu >= L[rz] - .01 && l0 <= L[ra] + .01); const de = Math.max(l0, L[ra]), lg = Math.min(lu, L[rz]) - de, t = pleins[q++]; const d = lg > 0 ? "" : "none"; if (t.style.display !== d) t.style.display = d; if (lg > 0) t.style.strokeDasharray = `${Math.max(0, lg)} 9999`; t.style.strokeDashoffset = L[ra] - de; });
      cams.forEach((d, w) => { d.classList.toggle("ici", w === c); d.classList.toggle("vue", passages[w].some((s) => s >= S.u0 - .001 && s <= u + .12)); });
      if (c >= 0) ecrit($("text", cams[c]), quand(p[passages[c].reduce((s, w) => Math.abs(w - u) < Math.abs(s - u) ? w : s)][2], j).slice(-5));
      const signal = c >= 0 && cam[c][3] === "signal";
      ecrit($(".tqc span", x.el), c < 0 ? `<b>${nv} caméra${nv > 1 ? "s" : ""} publiée${nv > 1 ? "s" : ""} par la ville${ns ? `, ${ns} signalée${ns > 1 ? "s" : ""}` : ""}</b>Touche une caméra : source et heure de passage` : `<b>${signal ? "Caméra signalée" : "Caméra"}, ${cam[c][2]}</b>Passage ${passages[c].map((w) => quand(p[w][2], j).toLowerCase()).join(", ")}<small>${SOURCE[cam[c][3]]}</small>`, 1); };
    // Relecture : le point repart du début de la période et avance tronçon par tronçon ; une caméra croisée garde son heure affichée un instant.
    x.trajetJoue = (oui) => { S.joue = oui; v.classList.toggle("joue", oui); const bj = $("[data-a=trajetjoue]", x.el); bj.innerHTML = ic(oui ? "pause!" : "play!"); bj.setAttribute("aria-label", oui ? "Mettre en pause" : "Rejouer le trajet"); cancelAnimationFrame(x.raf); if (!oui) return;
      if (S.u >= n - .001) S.u = S.u0; let t0 = performance.now();
      const tic = (t) => { if (!S.joue || !x.el.contains(pin)) return; let u = S.u, r = Math.min(64, t - t0) * S.vit; t0 = t;
        while (r > 0 && u < n) { const i = Math.min(n - 1, Math.floor(u + 1e-9)), reste = (i + 1 - u) * D[i]; if (r < reste) { u += r / D[i]; break; } r -= reste; u = i + 1; const c = passages.findIndex((l) => l.includes(u)); if (c >= 0) S.tenu = [c, t + 1400]; }
        cur.value = u; x.trajetVa(u); if (u >= n) return x.trajetJoue(false); x.raf = requestAnimationFrame(tic); };
      x.raf = requestAnimationFrame(tic); };
    x.trajetPeriode = (i) => { S.u0 = DEBUTS[i]; S.tenu = null; cur.min = S.u0; $(".tqe small", x.el).textContent = quand([jour, jour + 720, p[0][2]][i], j); cur.value = S.u0; x.trajetVa(S.u0); if (!calme) x.trajetJoue(true); };
    x.trajetVitesse = (bv) => { S.vit = { 1: 2, 2: 4, 4: 1 }[S.vit]; bv.textContent = S.vit + "×"; };
    $(".gcarte", x.el).onclick = (w) => { const c = w.target.closest(".cam"); if (!c) return; x.trajetJoue(false); S.tenu = null; const u = passages[c.dataset.c].find((s) => s >= S.u0) ?? passages[c.dataset.c][0]; cur.value = u; x.trajetVa(u); };
    x.trajetVa(n); x.centre(px((Math.min(...X) + Math.max(...X)) / 2) / m.offsetWidth * 100, (py((Math.min(...Y) + Math.max(...Y)) / 2) - 10) / m.offsetHeight * 100);
  },
  trajetjoue(x) { x.trajetJoue(!$(".vision.joue", x.el)); },
  trajetperiode(x, b) { ACT.segm(x, b); x.trajetPeriode(+b.dataset.i); },
  trajetvitesse(x, b) { x.trajetVitesse(b); },
  infotrajet(x, b) { x.feuille(`<h2>Trajet, 72 h</h2><dl><dt>Ce que tu vois</dt><dd>Le chemin de ${NOMS[b.dataset.k]} depuis 72 h, en clair. Le trait plein et le point montrent où il en était au moment choisi, et comment : à pied, en courant, à vélo, en voiture. Train, tram et métro sont déduits : c'est approximatif.</dd><dt>Caméras</dt><dd>Rond plein : dans la liste publiée par la ville, avec sa date. Rond en pointillé : signalée par des contributeurs, non vérifiée, elle n'existe peut-être pas. La liste peut être incomplète. Aucune image n'est accessible depuis l'app : seule la police peut les demander, et l'heure de passage l'aide à les retrouver.</dd><dt>Où c'est gardé</dt><dd>Chiffré, sur vos téléphones. Notre serveur ne peut pas le lire. Effacé après 72 h, sauf si tu l'enregistres.</dd></dl>`); },
  // Enregistrer : volontaire, pour le remettre à la police. La personne suivie le sait.
  trajetgarde(x, b) { const k = b.dataset.k; x.feuille(`<h2>Enregistrer ce trajet ?</h2><dl><dd>Il reste sur ton téléphone, chiffré, après les 72 h. ${NOMS[k]} le saura. Tu pourras le remettre à la police.</dd></dl><div class="deux"><button data-a="ferme">Annuler</button><button class="p" data-a="trajetgardeoui" data-k="${k}">Enregistrer</button></div>`); },
  trajetgardeoui(x, b) { ENREG.unshift([b.dataset.k, "21 au 24 décembre", JOURS]); x.ferme(); const g = $("[data-a=trajetgarde]", x.el); g.classList.add("faitb"); g.innerHTML = ic("check") + "Enregistré"; g.dataset.a = ""; },
  trajetsgardes(x) { x.feuille(`<h2>Trajets enregistrés${PI}</h2><p class="aide" hidden>Gardés sur ton téléphone, chiffrés, jusqu'à ce que tu les supprimes. Le fichier se remet à la police, avec ta plainte.</p><div class="idl">${ENREG.map(([k, d], i) => `<div class="idr"><button class="li" data-a="trajet" data-k="${k}" data-g="${i}">${av(k)}<span class="m"><b>${NOMS[k]}</b><span>${d}</span></span></button><button class="idb" data-a="trajetjette" data-i="${i}" aria-label="Supprimer ce trajet">${ic("trash")}</button></div>`).join("")}</div>`); },
  trajetremet(x) { x.dit("Fichier prêt : choisis à qui le remettre", 0, 0, "export"); },
  trajetjette(x, b) { ENREG.splice(b.dataset.i, 1); x.ferme(); relit(x); if (ENREG.length) ACT.trajetsgardes(x); },
  // Côté personne suivie : qui voit mon trajet, toujours affiché ; j'arrête quand je veux, l'autre est prévenu.
  montretrajet(x, b) { trajetMoi = !trajetMoi; VOIENT.clear(); if (trajetMoi) proches().forEach((k) => VOIENT.add(k)); b.setAttribute("aria-checked", trajetMoi); if (trajetMoi) x.dit(quiVoit(), 0, 0, "path"); },
  quivoit(x) { x.feuille(`<h2>Ton trajet, 72 h${PI}</h2><p class="aide" hidden>Ils revoient ton chemin des 72 dernières heures, avec le mode de déplacement. Gardé chiffré sur vos téléphones, jamais lisible par notre serveur, effacé après 72 h. Si tu arrêtes, la personne est prévenue.</p>${gr(...proches().map((k) => `<button role="switch" aria-checked="${VOIENT.has(k)}" data-a="voitlui" data-k="${k}">${av(k)}<span>${NOMS[k]}</span><i class="int"></i></button>`))}<div class="deux"><button data-a="ferme">Fermer</button><button class="p danger" data-a="trajetstop">Tout arrêter</button></div>`); },
  voitlui(x, b) { const k = b.dataset.k, vu = !VOIENT.delete(k); if (vu) VOIENT.add(k); else x.dit(`${NOMS[k]} ne voit plus ton trajet, et le sait`, 0, 0, "path"); b.setAttribute("aria-checked", vu); if (!VOIENT.size) return ACT.trajetstop(x); const v = $(".voit span", x.el); if (v) v.textContent = quiVoit(); },
  trajetstop(x) { trajetMoi = false; VOIENT.clear(); x.ferme(); relit(x); x.dit("Trajet arrêté. Tes proches sont prévenus.", 0, 0, "path"); },
});
