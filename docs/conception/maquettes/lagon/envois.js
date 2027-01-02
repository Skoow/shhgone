// Plusieurs photos en un message, autorisations du téléphone, image d'une capture.
const PHOTOSG = [[0, 0], [60, 0], [140, 14], [200, 0], [285, 32], [320, 0], [100, 0]], MAXG = 20;
const imgT = (t) => `<img src="${paysage}" alt="" ${t ? `style="filter:hue-rotate(${t}deg)"` : ""}>`, mnG = (s) => `0:${String(s).padStart(2, "0")}`;
// Quatre vignettes au plus ; la dernière dit combien il en reste.
const groupeP = (l) => `<button class="grpp n${Math.min(4, l.length)}" data-a="voirgrp" data-l='${JSON.stringify(l)}' aria-label="${l.length} photos et vidéos">${l.slice(0, 4).map(([t, f], i) => `<span>${imgT(t)}${i === 3 && l.length > 4 ? `<b>+${l.length - 4}</b>` : f ? `<i>${ic("play!")}${mnG(f)}</i>` : ""}</span>`).join("")}</button>`;

const ACCES = [["bell", "Notifications", "Messages et appels", "notif"], ["microphone", "Micro", "Vocaux et appels", "micro"], ["camera", "Caméra", "Photos, appels, QR", "cam"], ["map-pin", "Position", "Carte et appel à l'aide", "pos"]];
// « refus » : déjà refusé une fois, le téléphone ne redemande plus ; seul son réglage peut le changer.
const acces = { notif: 0, micro: 0, cam: 0, pos: 0 };
const ligneAcces = ([i, t, s, k]) => `<div class="lacces" data-k="${k}">${ic(i)}<span>${t}<small>${s}</small></span>${acces[k] === 1 ? `<i class="ouiacc" role="img" aria-label="Autorisé">${ic("check")}</i>` : `<button class="bt" data-a="autorise" data-k="${k}">${acces[k] === "refus" ? "Réglages" : "Autoriser"}</button>`}</div>`;
ECRANS.acces = () => `<div class="ecran guidee accesp"><button class="passer" data-a="accesfin">Plus tard</button><h1>Accès au téléphone</h1><div class="gr">${ACCES.map(ligneAcces).join("")}</div>${gros(Object.values(acces).every((v) => v === 1) ? "Continuer" : "Tout autoriser", "accestout")}</div>`;

Object.assign(ACT, {
  galerie(x) { x.choixg = []; x.feuille(`<h2>Photos et vidéos</h2><div class="galg">${PHOTOSG.map(([t, f], i) => `<button data-a="choixg" data-i="${i}" role="checkbox" aria-checked="false" aria-label="${f ? "Vidéo" : "Photo"} ${i + 1}">${imgT(t)}${f ? `<i>${ic("play!")}${mnG(f)}</i>` : ""}<b></b></button>`).join("")}</div><div class="piedg"><input class="legende" data-s="legende" placeholder="Ajouter un mot" aria-label="Mot sous les images" maxlength="300" autocomplete="off">${gros("Choisir", "envoiegrp", "", "disabled")}</div>`); },
  choixg(x, b) {
    const i = +b.dataset.i, n = x.choixg.indexOf(i); if (n >= 0) x.choixg.splice(n, 1); else if (x.choixg.length < MAXG) x.choixg.push(i);
    $$(".galg button", x.el).forEach((z) => { const r = x.choixg.indexOf(+z.dataset.i); z.setAttribute("aria-checked", r >= 0); $("b", z).textContent = r >= 0 ? r + 1 : ""; });
    const g = $("[data-a=envoiegrp]", x.el), q = x.choixg.length; g.disabled = !q; g.textContent = q ? `Envoyer ${q}` : "Choisir";
  },
  envoiegrp(x) {
    const l = x.choixg.map((i) => PHOTOSG[i]), m = $("[data-s=legende]", x.el).value.trim(); if (l.length === 1) { ACT.image(x, { dataset: { i: PELLICULE.findIndex(([t]) => t === l[0][0]) } }); return; }
    x.ferme(); $(".prisevue", x.el)?.remove(); x.ajoute(groupeP(l) + (m ? `<p class="leg">${esc(m)}</p>` : ""), "photo" + (m ? " avecleg" : ""));
  },
  // Glisser d'une image à l'autre ; tout s'enregistre en une fois.
  voirgrp(x, b) {
    const l = JSON.parse(b.dataset.l), recu = !b.closest(".moi"); x.gardee = b.parentNode;
    vision(x, `<div class="suiteg">${l.map(([t, f]) => `<figure>${imgT(t)}${f ? lecteur(f) : ""}</figure>`).join("")}</div><p class="compteg"><b>1</b> sur ${l.length}</p>${recu ? `<button class="telg" data-a="enregistre">${ic("download-simple")}Tout enregistrer</button>` : ""}`);
    const s = $(".suiteg", x.el); s.onscroll = () => { $(".compteg b", x.el).textContent = Math.round(s.scrollLeft / s.clientWidth) + 1; };
  },
  // La demande du téléphone, puis la ligne cochée.
  autorise(x, b) { const k = b.dataset.k; if (acces[k] === "refus") x.dit("Réglages du téléphone ouverts", 0, 0, "gear-six"); acces[k] = 1; ACT.accesmaj(x); },
  accesmaj(x) {
    $$(".lacces", x.el).forEach((e) => { e.outerHTML = ligneAcces(ACCES.find((a) => a[3] === e.dataset.k)); }); if ($$(".lacces .bt", x.el).length) return;
    if (x.nom === "acces") $("[data-a=accestout]", x.el).textContent = "Continuer"; else if ($(".feuille .lacces", x.el)) setTimeout(() => x.ferme(), fige() ? 0 : 500);
  },
  accestout(x) { const k = Object.keys(acces).filter((k) => acces[k] !== 1); if (!k.length) return ACT.accesfin(x); k.forEach((q, i) => setTimeout(() => { acces[q] = 1; ACT.accesmaj(x); }, i * 260)); },
  accesfin(x) { x.va("guide"); },
  // À l'ouverture de l'app, ou au moment d'appeler : seulement ce qui manque.
  manque(x, ...k) { const l = ACCES.filter((a) => (k.length ? k.includes(a[3]) : 1) && acces[a[3]] !== 1); if (l.length) x.feuille(`<h2>${l.length > 1 ? "Accès manquants" : `${l[0][1]} : accès manquant`}</h2><div class="gr">${l.map(ligneAcces).join("")}</div>`); },
  microrefuse(x) { acces.micro = "refus"; ACT.manque(x, "micro"); },
  essaiacces(x) { Object.assign(acces, { notif: 0, micro: "refus", cam: 1, pos: 1 }); x.va("discussions"); setTimeout(() => ACT.manque(x), 500); },
  // Ce que donne une capture quand elle est interdite.
  essainoir(x) { x.el.insertAdjacentHTML("beforeend", `<button class="capnoire" data-a="finnoir" aria-label="Capture interdite. Fermer">${LOGO}</button>`); },
  finnoir(x) { $(".capnoire", x.el).remove(); },
});

// Plusieurs documents d'un coup : un seul, il s'ouvre avant l'envoi ; plusieurs partent dans un message.
const DOCS = [["Programme.pdf", "820 Ko"], ["Devis.pdf", "1,2 Mo"], ["Budget.xlsx", "96 Ko"], ["Plan du lac.png", "3,4 Mo"], ["Contrat.docx", "210 Ko"]];
Object.assign(ACT, {
  envoiedoc(x) { x.feuille(`<h2>Documents</h2><div class="gr docsg">${DOCS.map(([n, t], i) => `<button role="checkbox" aria-checked="false" data-a="choixdoc" data-i="${i}">${fichier(n)}<span>${n}<small>${t}</small></span><b>${ic("check")}</b></button>`).join("")}</div>${gros("Choisir", "envoiedocs", "", "disabled")}`); },
  choixdoc(x, b) { b.setAttribute("aria-checked", b.getAttribute("aria-checked") !== "true"); const n = $$(".docsg [aria-checked=true]", x.el).length, g = $("[data-a=envoiedocs]", x.el); g.disabled = !n; g.textContent = n > 1 ? `Envoyer ${n}` : n ? "Suivant" : "Choisir"; },
  envoiedocs(x) { const l = $$(".docsg [aria-checked=true]", x.el).map((b) => DOCS[b.dataset.i]); if (l.length === 1) return ACT.undoc(x); x.ferme(); x.ajoute(`<div class="docsm">${l.map(([n, t]) => docu(n, t)).join("")}</div>`, "fic"); },
});
