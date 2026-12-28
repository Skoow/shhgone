// Famille : pas besoin d'un groupe. Chaque proche accepte d'entrer, choisit ce qu'il montre et voit qui partage quoi.
const PROCHES = new Map([["papa", ["À la maison", 63, 30, "il y a 2 min"]], ["sarah", ["En route", 28, 60, "arrive dans 12 min"]], ["max", ["Ne partage pas"]]]);
const LIEUX = { Maison: 1, École: 0, Travail: 0 }; let montre = false, secours = false;
const pinsFamille = () => [...PROCHES].filter(([, v]) => v[1]).map(([k, [, l, t]]) => `<span class="pin vivant" data-k="${k}" style="left:${l}%;top:${t}%">${av(k)}</span>`).join("") + (montre || secours ? `<span class="pin vivant" style="left:46%;top:46%">${av("moi")}</span>` : "");
const inter = (i, t, a, v, d = "") => `<button role="switch" aria-checked="${!!v}" data-a="${a}" ${d}>${ic(i)}<span>${t}</span><i class="int"></i></button>`;
ECRANS.famille = () => page(partagee() ? "Carte" : "Famille", `<button class="minicarte haute" data-a="cartefamille" aria-label="Agrandir la carte">${PLAN}${pinsFamille()}</button>
  ${secours ? gr(`<div class="aider">${ic("lifebuoy")}<span>Ta famille te voit</span><button class="sos envoye" data-a="finaide">Je vais bien</button></div>`) : `<button class="aideg" aria-label="Appel à l'aide : glisser, ou maintenir Entrée"><i>${ic("lifebuoy")}</i><span>Glisse pour appeler à l'aide</span></button>`}
  ${gr(...[...PROCHES].map(([k, [e, , , maj]]) => `<button data-a="proche" data-k="${k}">${av(k)}<span>${NOMS[k]}</span><small class="etatp">${e}${maj ? `<i>${maj}</i>` : ""}</small></button>`), rg("user-plus", "Ajouter un proche", "", "ajouteproche"))}${ENREG.length ? gr(rg("floppy-disk", "Trajets enregistrés", ENREG.length, "trajetsgardes")) : ""}
  ${section("Ce que je montre", inter("map-pin", "Ma position en direct", "montre", montre), inter("path", "Mon trajet, 72 h", "montretrajet", trajetMoi, montre ? "" : "disabled"), rg("bell", "Dire quand j'arrive", Object.keys(LIEUX).filter((l) => LIEUX[l]).join(", ") || "Jamais", "arrivees"))}`);
// Glisser jusqu'au bout : ni un appui par erreur, ni une question à lire en plein danger. Au clavier : maintenir Entrée.
window.tientSos = (x) => {
  const b = $(".aideg", x.el); if (!b) return; let x0 = null, part = 0, t; const va = (n) => { part = Math.max(0, Math.min(1, n)); b.style.setProperty("--p", part); }, appelle = () => { secours = true; navigator.vibrate?.(80); x.va("famille"); };
  const lache = () => { clearTimeout(t); if (x0 !== null && part > .92) { x0 = null; return appelle(); } x0 = null; b.classList.remove("tenu"); va(0); };
  b.onpointerdown = (e) => { if (!e.target.closest("i")) return; x0 = e.clientX; b.setPointerCapture(e.pointerId); b.classList.add("tenu"); }; b.onpointermove = (e) => { if (x0 !== null) va((e.clientX - x0) / (b.clientWidth - 60)); };
  b.onpointerup = lache; b.onpointercancel = () => { part = 0; lache(); }; b.onkeyup = b.onblur = lache; b.oncontextmenu = (e) => e.preventDefault(); b.onkeydown = (e) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); va(1); t = setTimeout(appelle, 1500); } };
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
  papa: { lieu: { "248,270": "12 rue des Tilleuls", "336,430": "Quai du Port", "128,160": "Piscine", "338,162": "Gare du Nord", "296,304": "Gare" }, cam: [[248, 374, "carrefour des Tilleuls", "ville"], [337, 371, "rue du Marché", "ville"], [155, 233, "avenue du Parc", "signal"], [296, 304, "gare", "ville"]],
    p: [[248, 270, T(0, 18, 6), "arret"], [248, 270, T(1, 8, 10), "velo"], [248, 374, T(1, 8, 17), "velo"], [337, 371, T(1, 8, 24), "velo"], [336, 430, T(1, 8, 31), "arret"], [336, 430, T(1, 17, 40), "velo"], [337, 371, T(1, 17, 47), "velo"], [248, 374, T(1, 17, 54), "velo"], [248, 270, T(1, 18, 2), "arret"],
      [248, 270, T(2, 9, 30), "marche"], [214, 296, T(2, 9, 37), "course"], [180, 300, T(2, 9, 42), "course"], [186, 350, T(2, 9, 50), "course"], [226, 352, T(2, 9, 57), "course"], [214, 296, T(2, 10, 6), "marche"], [248, 270, T(2, 10, 14), "arret"],
      [248, 270, T(2, 14, 0), "voiture"], [248, 240, T(2, 14, 1), "voiture"], [155, 233, T(2, 14, 5), "voiture"], [157, 160, T(2, 14, 8), "voiture"], [128, 160, T(2, 14, 11), "arret"], [128, 160, T(2, 15, 30), "voiture"], [157, 160, T(2, 15, 33), "voiture"], [155, 233, T(2, 15, 36), "voiture"], [248, 240, T(2, 15, 40), "voiture"], [248, 270, T(2, 15, 41), "arret"],
      [248, 270, T(3, 7, 48), "marche"], [250, 304, T(3, 7, 53), "marche"], [296, 304, T(3, 8, 0), "train"], [338, 162, T(3, 8, 26), "arret"], [338, 162, T(3, 16, 50), "train"], [296, 304, T(3, 17, 16), "arret"], [296, 304, T(3, 17, 22), "marche"], [250, 304, T(3, 17, 29), "marche"], [248, 270, T(3, 17, 34), "arret"], [248, 270, T(3, 18, 6)]] },
  sarah: { lieu: { "60,440": "3 rue du Lac", "152,374": "Lycée" }, cam: [[62, 372, "rue du Lac", "ville"], [64, 516, "pont", "signal"]],
    p: [[60, 440, T(0, 18, 6), "arret"], [60, 440, T(1, 7, 45), "voiture"], [62, 372, T(1, 7, 48), "voiture"], [152, 374, T(1, 7, 52), "arret"], [152, 374, T(1, 18, 10), "voiture"], [62, 372, T(1, 18, 14), "voiture"], [60, 440, T(1, 18, 17), "arret"],
      [60, 440, T(3, 17, 55), "velo"], [64, 516, T(3, 18, 1), "velo"], [109, 511, T(3, 18, 6)]] } };
// Caméras : lieux d'exemple dans la maquette. Chacune dit d'où elle vient : « ville », la liste publiée par la ville, avec sa date de mise à jour ;
// « signal », signalée par des contributeurs, jamais présentée comme certaine. Deux marques différentes sur le plan.
const CAM_MAJ = "3 nov.", SOURCE = { ville: `Ville, liste du ${CAM_MAJ}`, signal: "Signalée, non vérifiée" };
const attente = (m) => m < 60 ? `${Math.round(m)} min` : `${Math.floor(m / 60)} h ${String(Math.round(m % 60)).padStart(2, "0")}`;
// Trajets enregistrés : proche, dates, jours de la semaine.
const ENREG = [["sarah", "12 au 15 décembre", ["Sam.", "Dim.", "Lun.", "Mar."]]];
const quand = (t, j) => `${j[Math.floor(t / 1440)]} ${String(Math.floor(t / 60) % 24).padStart(2, "0")}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
const picto = (i, t) => `<svg x="${-t / 2}" y="${-t / 2}" width="${t}" height="${t}" viewBox="0 0 256 256">${ICONES[i]}</svg>`;
const proches = () => [...PROCHES].filter(([, v]) => v[0] !== "Pas encore accepté").map(([k]) => k);
SAISIE.trajet = (x, i) => { x.trajetJoue(false); x.trajetVa(+i.value); };
Object.assign(ACT, {
  // Sur la carte, quatre choses : le chemin entier en bleu pâle, le trait plein jusqu'au point, le point (un rond, le mode du tronçon dedans),
  // et les deux bouts : départ en rond creux, arrivée en vert si la personne s'est arrêtée. Un arrêt est un petit point plein. Le reste se lit
  // dans le panneau, en deux lignes courtes : le mode ou l'arrêt et sa durée, puis l'heure et le lieu. Les caméras ne s'affichent que si on les demande.
  trajet(x, b) {
    const k = b.dataset.k, g = ENREG[b.dataset.g], { p, cam, lieu } = TRAJETS[k], j = g ? g[2] : JOURS, n = p.length - 1, X = p.map((q) => q[0]), Y = p.map((q) => q[1]), calme = fige(), arrive = p[n - 1][3] === "arret";
    // Un passage : le moment où le point arrive devant la caméra, pas chaque minute où il y reste.
    const passages = cam.map(([cx, cy]) => p.flatMap((q, i) => q[0] === cx && q[1] === cy && !(i && p[i - 1][0] === cx && p[i - 1][1] === cy) ? [i] : []));
    // Longueur parcourue à chaque point, et durée de relecture de chaque tronçon : un arrêt dure le temps de le lire, un déplacement suit sa longueur.
    const L = [0]; for (let i = 0; i < n; i++) L.push(L[i] + Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]));
    const D = p.slice(0, n).map((q, i) => q[3] === "arret" ? 900 : Math.max(250, (L[i + 1] - L[i]) * 9)), d = `d="M${p.map((q) => q[0] + " " + q[1]).join("L")}"`;
    const haltes = [...new Set(p.slice(1, n).filter((q) => q[3] === "arret").map((q) => q[0] + " " + q[1]))].filter((c) => c !== p[n].slice(0, 2).join(" ") || !arrive);
    // Périodes : le dernier jour, son après-midi, ou tout. Le curseur part du moment où la période commence.
    const jour = Math.floor(p[n][2] / 1440) * 1440, uDe = (t) => { if (t <= p[0][2]) return 0; const i = p.findIndex((q, w) => w < n && p[w + 1][2] > t); return i + (t - p[i][2]) / (p[i + 1][2] - p[i][2]); }, DEBUTS = [uDe(jour), uDe(jour + 720), 0];
    x.ferme(); $$(".vision", x.el).forEach((v) => v.remove());
    carte(x, `<svg class="trace" viewBox="0 0 390 844" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><path ${d}/><path class="fait" ${d}/><circle class="depart" cx="${p[0][0]}" cy="${p[0][1]}" r="5"/>${haltes.map((c) => `<g class="halte" data-c="${c}" transform="translate(${c})"><circle r="14"/><circle r="4.5"/></g>`).join("")}${arrive ? `<g class="arrivee" transform="translate(${p[n][0]} ${p[n][1]})"><circle r="11"/>${picto("check", 13)}</g>` : ""}<g class="cams">${cam.map(([cx, cy, , src], i) => `<g class="cam ${src}" data-c="${i}" transform="translate(${cx} ${cy})"><circle r="14"/><circle r="8.5"/>${picto("security-camera", 11)}</g>`).join("")}</g></svg><span class="pin suivi" data-k="${k}"></span>`,
      `<p class="titrecarte verre">${g ? `Trajet enregistré<small>${g[1]}</small>` : `Trajet de ${NOMS[k]}<small>Alerte envoyée</small>`}</p><div class="piedtrajet verre"><div class="tq"><span><b></b><small class="tqh"></small></span><button class="info" data-a="infotrajet" data-k="${k}" aria-label="Ce que montre le trajet">i</button></div>${seg(g ? ["Dernier jour", "Après-midi", "Tout"] : ["Aujourd'hui", "Cet après-midi", "72 h"], 2, "trajetperiode").replace('class="seg"', 'class="seg trois tqp" aria-label="Période"')}<div class="tql"><button class="rond" data-a="trajetjoue" aria-label="Rejouer le trajet" ${calme ? "hidden" : ""}>${ic("play!")}</button><input type="range" class="curseur" min="0" max="${n}" step="0.05" value="${n}" data-s="trajet" aria-label="Moment du trajet"><button class="bt tqv" data-a="trajetvitesse" aria-label="Vitesse de lecture" ${calme ? "hidden" : ""}>1×</button></div><div class="tqb"><button class="bt" data-a="trajetcams" aria-pressed="false">${ic("security-camera")}Caméras<i>${cam.length}</i></button>${g ? gros(ic("export") + "Remettre", "trajetremet") : gros(ic("floppy-disk") + "Enregistrer", "trajetgarde", "", `data-k="${k}"`)}</div></div>`);
    const v = $(".vision", x.el), m = $(".monde", x.el), e = Math.max(m.offsetWidth / 390, m.offsetHeight / 844), pin = $(".suivi", m), cur = $(".curseur", x.el), px = (w) => (w - 195) * e + m.offsetWidth / 2, py = (w) => (w - 422) * e + m.offsetHeight / 2;
    const ecrit = (el, t) => { if (el.dataset.t !== t) { el.dataset.t = t; el.textContent = t; } }, heure = (t) => quand(Math.round(t), j), nomDe = (q) => lieu[q[0] + "," + q[1]];
    const fait = $(".trace .fait", m), cams = $$(".cam", m), titre = $(".tq b", x.el), ligne = $(".tqh", x.el), S = { u0: 0, vit: 1, cam: -1 }, long = (u) => { const i = Math.min(n - 1, Math.floor(u)); return L[i] + (L[i + 1] - L[i]) * (u - i); };
    x.trajetVa = (u, c = -1) => { u = Math.max(S.u0, Math.min(n, u)); S.u = u; S.cam = c; const i = Math.min(n - 1, Math.floor(u)), f = u - i, a = p[i], z = p[i + 1], arret = a[3] === "arret", fin = u === n, [ico, nom] = MODES[a[3]];
      pin.style.transform = `translate(${px(a[0] + (z[0] - a[0]) * f)}px,${py(a[1] + (z[1] - a[1]) * f)}px)`;
      if (pin.dataset.m !== a[3]) { pin.dataset.m = a[3]; pin.innerHTML = ic(ico); }
      if (!arret && S.seg !== i) pin.style.setProperty("--face", z[0] < a[0] ? -1 : 1); S.seg = i;
      v.classList.toggle("arrive", fin && arrive && c < 0); v.classList.toggle("surcam", c >= 0);
      // Le trait plein : du début de la période jusqu'au point.
      const l0 = long(S.u0), lg = long(u) - l0; fait.style.strokeDasharray = `${lg} 9999`; fait.style.strokeDashoffset = -l0; fait.style.display = lg > 0 ? "" : "none";
      const pres = passages.findIndex((l) => l.some((w) => Math.abs(w - u) < .12)), ici = c >= 0 ? c : pres >= 0 ? pres : S.tenu && performance.now() < S.tenu[1] ? S.tenu[0] : -1;
      cams.forEach((el, w) => { el.classList.toggle("ici", w === ici); el.classList.toggle("vue", passages[w].some((s) => s >= S.u0 - .001 && s <= u + .12)); });
      // Le panneau raconte l'instant : ce que fait la personne en gras, quand et où dessous.
      ecrit(titre, c >= 0 ? `${cam[c][3] === "signal" ? "Caméra signalée" : "Caméra"}, ${cam[c][2]}` : fin ? arrive ? `Arrivé à ${heure(a[2]).slice(-5)}` : "En route" : arret ? `Arrêté ${attente(z[2] - a[2])}` : nom);
      ecrit(ligne, c >= 0 ? `${heure(a[2])} · ${SOURCE[cam[c][3]]}` : fin ? arrive ? nomDe(a) : `${g ? heure(z[2]) : "Maintenant"} · ${nom}` : arret ? `${heure(a[2])} · ${nomDe(a)}` : heure(a[2] + (z[2] - a[2]) * f)); };
    // Relecture : le point repart du début de la période et avance tronçon par tronçon ; une caméra croisée reste allumée un instant.
    x.trajetJoue = (oui) => { S.joue = oui; v.classList.toggle("joue", oui); const bj = $("[data-a=trajetjoue]", x.el); bj.innerHTML = ic(oui ? "pause!" : "play!"); bj.setAttribute("aria-label", oui ? "Mettre en pause" : "Rejouer le trajet"); cancelAnimationFrame(x.raf); if (!oui) return;
      if (S.u >= n - .001) S.u = S.u0; let t0 = performance.now();
      const tic = (t) => { if (!S.joue || !x.el.contains(pin)) return; let u = S.u, r = Math.min(64, t - t0) * S.vit; t0 = t;
        while (r > 0 && u < n) { const i = Math.min(n - 1, Math.floor(u + 1e-9)), reste = (i + 1 - u) * D[i]; if (r < reste) { u += r / D[i]; break; } r -= reste; u = i + 1; const c = passages.findIndex((l) => l.includes(u)); if (c >= 0) S.tenu = [c, t + 1400]; }
        cur.value = u; x.trajetVa(u); if (u >= n) return x.trajetJoue(false); x.raf = requestAnimationFrame(tic); };
      x.raf = requestAnimationFrame(tic); };
    x.trajetPeriode = (i) => { S.u0 = DEBUTS[i]; S.tenu = null; const a = Math.floor(S.u0), f = S.u0 - a, dep = $(".depart", m); dep.setAttribute("cx", p[a][0] + (p[a + 1][0] - p[a][0]) * f); dep.setAttribute("cy", p[a][1] + (p[a + 1][1] - p[a][1]) * f); cur.min = S.u0; cur.value = S.u0; x.trajetVa(S.u0); if (!calme) x.trajetJoue(true); };
    x.trajetVitesse = (bv) => { S.vit = { 1: 2, 2: 4, 4: 1 }[S.vit]; bv.textContent = S.vit + "×"; };
    x.trajetCams = (bc) => { const oui = v.classList.toggle("cams"); bc.setAttribute("aria-pressed", oui); if (!oui && S.cam >= 0) x.trajetVa(S.u); };
    // Toucher un arrêt ou une caméra : le point y va, la ligne du panneau le raconte.
    $(".gcarte", x.el).onclick = (w) => { const c = w.target.closest(".cam"), h = w.target.closest(".halte"); if (!c && !h) return; x.trajetJoue(false); S.tenu = null;
      const l = c ? passages[c.dataset.c] : p.flatMap((q, i) => i < n && q[3] === "arret" && q[0] + " " + q[1] === h.dataset.c ? [i] : []), u = l.find((s) => s >= S.u0) ?? l[0]; cur.value = u; x.trajetVa(u, c ? +c.dataset.c : -1); };
    x.trajetVa(n); x.centre(px((Math.min(...X) + Math.max(...X)) / 2) / m.offsetWidth * 100, (py((Math.min(...Y) + Math.max(...Y)) / 2) - 10) / m.offsetHeight * 100);
  },
  trajetjoue(x) { x.trajetJoue(!$(".vision.joue", x.el)); },
  trajetperiode(x, b) { ACT.segm(x, b); x.trajetPeriode(+b.dataset.i); },
  trajetvitesse(x, b) { x.trajetVitesse(b); },
  trajetcams(x, b) { x.trajetCams(b); },
  infotrajet(x, b) { x.feuille(`<h2>Trajet, 72 h</h2><dl><dt>Ce que tu vois</dt><dd>En bleu pâle, tout le chemin de ${NOMS[b.dataset.k]} depuis 72 h. Le bleu plein et le point montrent où il en était au moment choisi, et comment : à pied, en courant, à vélo, en voiture. Train, tram et métro sont déduits : c'est approximatif. Un petit point : il s'est arrêté là. En vert : là où il est arrivé.</dd><dt>Adresses</dt><dd>Trouvées par ton téléphone, à partir de la position. Notre serveur ne les connaît pas.</dd><dt>Caméras</dt><dd>Rond plein : dans la liste publiée par la ville (données publiques, mise à jour le ${CAM_MAJ}). Rond en pointillé : signalée par des contributeurs, non vérifiée, elle n'existe peut-être pas. La liste peut être incomplète. Aucune image n'est accessible depuis l'app : seule la police peut les demander, et l'heure de passage l'aide à les retrouver.</dd><dt>Où c'est gardé</dt><dd>Chiffré, sur vos téléphones. Notre serveur ne peut pas le lire. Effacé après 72 h, sauf si tu l'enregistres.</dd></dl>`); },
  trajetgarde(x, b) { const k = b.dataset.k; x.feuille(`<h2>Enregistrer ce trajet ?</h2><dl><dd>Il reste sur ton téléphone, chiffré, après les 72 h. ${NOMS[k]} le saura. Tu pourras le remettre à la police.</dd></dl><div class="deux"><button class="p" data-a="trajetgardeoui" data-k="${k}">Enregistrer</button><button data-a="ferme">Annuler</button></div>`); },
  trajetgardeoui(x, b) { ENREG.unshift([b.dataset.k, "21 au 24 décembre", JOURS]); x.ferme(); const g = $("[data-a=trajetgarde]", x.el); g.classList.add("faitb"); g.innerHTML = ic("check") + "Enregistré"; g.dataset.a = ""; },
  trajetsgardes(x) { x.feuille(`<h2>Trajets enregistrés${PI}</h2><p class="aide" hidden>Gardés sur ton téléphone, chiffrés, jusqu'à ce que tu les supprimes. Le fichier se remet à la police, avec ta plainte.</p><div class="idl">${ENREG.map(([k, d], i) => `<div class="idr"><button class="li" data-a="trajet" data-k="${k}" data-g="${i}">${av(k)}<span class="m"><b>${NOMS[k]}</b><span>${d}</span></span></button><button class="idb" data-a="trajetjette" data-i="${i}" aria-label="Supprimer ce trajet">${ic("trash")}</button></div>`).join("")}</div>`); },
  trajetremet(x) { x.dit("Fichier prêt : choisis à qui le remettre", 0, 0, "export"); },
  trajetjette(x, b) { ENREG.splice(b.dataset.i, 1); x.ferme(); relit(x); if (ENREG.length) ACT.trajetsgardes(x); },
  // Côté personne suivie : qui voit mon trajet, toujours affiché ; j'arrête quand je veux, l'autre est prévenu.
  montretrajet(x, b) { trajetMoi = !trajetMoi; VOIENT.clear(); if (trajetMoi) proches().forEach((k) => VOIENT.add(k)); b.setAttribute("aria-checked", trajetMoi); if (trajetMoi) x.dit(quiVoit(), 0, 0, "path"); },
  quivoit(x) { x.feuille(`<h2>Ton trajet, 72 h${PI}</h2><p class="aide" hidden>Ils revoient ton chemin des 72 dernières heures, avec le mode de déplacement. Ton téléphone t'alerte à chaque fois que quelqu'un regarde. Gardé chiffré sur vos téléphones, jamais lisible par notre serveur, effacé après 72 h. Si tu arrêtes, la personne est prévenue.</p>${gr(...proches().map((k) => `<button role="switch" aria-checked="${VOIENT.has(k)}" data-a="voitlui" data-k="${k}">${av(k)}<span>${NOMS[k]}</span><i class="int"></i></button>`))}<div class="deux"><button class="p danger" data-a="trajetstop">Tout arrêter</button><button data-a="ferme">Fermer</button></div>`); },
  voitlui(x, b) { const k = b.dataset.k, vu = !VOIENT.delete(k); if (vu) VOIENT.add(k); else x.dit(`${NOMS[k]} ne voit plus ton trajet, et le sait`, 0, 0, "path"); b.setAttribute("aria-checked", vu); if (!VOIENT.size) return ACT.trajetstop(x); const v = $(".voit span", x.el); if (v) v.textContent = quiVoit(); },
  trajetstop(x) { trajetMoi = false; VOIENT.clear(); x.ferme(); relit(x); x.dit("Trajet arrêté. Tes proches sont prévenus.", 0, 0, "path"); },
});
