"use strict";
// Création de compte et connexion, dans le même langage que l'ouverture (script.js, chargé avant : $, $$, Face, ETAT, LISTE, TRACE, P, cede).
// Un parcours = un état (s) et des écrans ; chaque écran est redessiné depuis l'état. window.montreP pose un écran précis pour les captures.
{
// La clé de récupération : 8 groupes de 4 (proposé le 25 décembre ; le code en fait encore 7, 27 caractères). Exemple fixe.
const CLE = ["K7QF", "3MWX", "9RTB", "H2VN", "6PDZ", "4CSA", "7YEP", "X5NG"], NC = 32, PRIS = ["lina", "max", "awa", "noe", "hugo"];
const pic = (d, c = "") => `<svg class="pic ${c}" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const COCHE = pic('<path d="M5 12.500l4.500 4.500L19 7.500"/>'), CROIX = pic('<path d="M6.500 6.500l11 11M17.500 6.500l-11 11"/>'), RETOUR = pic('<path d="M14.500 5.500 8 12l6.500 6.500"/>');
const LOGO = `<svg class="lg" viewBox="0 0 100 100" aria-hidden="true"><path d="${TRACE}"/><circle cx="23.500" cy="78" r="5.600"/></svg>`;
const CLAVIER = `<div class="clav" role="group" aria-label="Clavier du téléphone (simulé)">${["1234567890", "azertyuiop", "qsdfghjklm", "wxcvbn_"].map((r, i) => `<div>${[...r].map((k) => `<button data-k="${k}">${k}</button>`).join("")}${i === 3 ? `<button class="eff" data-k="eff" aria-label="Effacer">${pic('<path d="M9 6h9.500a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H9l-5.500-6z"/><path d="M12 9.500l5 5M17 9.500l-5 5"/>')}</button>` : ""}</div>`).join("")}</div>`;
// Un état sous un champ : une pastille avec son signe (bon, faux, info, cherche). Sans texte, rien.
const ALERTE = pic('<path d="M12 6.500v6.500M12 17v.01"/>'), RESEAU = pic('<path d="M4 9.500a12 12 0 0 1 16 0M7.500 13.500a7 7 0 0 1 9 0M12 17.500v.01M4.500 4l15 16"/>');
const etat = (type, texte, signe) => `<p class="dit2" role="status">${texte ? `<span class="signal ${type}"><i>${signe}</i>${texte}</span>` : ""}</p>`;
const CADENAS = pic('<rect x="5.500" y="10.500" width="13" height="9" rx="2.500"/><path d="M8.500 10.500V8a3.500 3.500 0 0 1 7 0v2.500"/>'), HORLOGE = pic('<circle cx="12" cy="12" r="8"/><path d="M12 7.500V12l3 2"/>'), COPIER = pic('<rect x="8.500" y="8.500" width="11" height="11" rx="2.500"/><path d="M5.500 15.500a1.500 1.500 0 0 1-1-1.500V6.500a2 2 0 0 1 2-2H14a1.500 1.500 0 0 1 1.500 1"/>'), GARDER = pic('<path d="M12 4v10.500M7.500 10.500L12 15l4.500-4.500M5 19.500h14"/>');
const MARQUE = `<svg class="marque" viewBox="0 0 100 100" aria-hidden="true"><path pathLength="1" d="${TRACE}"/><circle cx="23.500" cy="78" r="5.600"/></svg>`;
const PHOTO = PORTRAIT2;
const LOGO2 = `<svg class="lg2" viewBox="0 0 100 100" aria-hidden="true"><path d="${TRACE}"/><circle cx="23.500" cy="78" r="5.600"/></svg>`;
// Les règles du nom de compte (conception du compte §23, COMPTE-12).
const forme = (n) => /[^A-Za-z0-9_]/.test(n) ? "Seulement lettres, chiffres et _" : n[0] === "_" ? "Commence par une lettre ou un chiffre" : n.length > 24 ? "Trop long : 24 caractères au plus" : "";
const VIDE = (() => { const [a, b] = LISTE.split('<div class="rangs">'), fin = b.slice(b.indexOf('<div class="plus'));
  return a.replace(/<div class="cherche.*?<\/div>\n/s, "").replace(/<div class="filtres.*?<\/div>\n/s, "") + `<div class="neant"><i>${pic('<path d="M12 6v12M6 12h12"/>')}</i><h4>Ajoute ton premier contact</h4><p>Par son nom de compte, ou en scannant son QR code.</p><div><button class="bt plein">Chercher un nom</button><button class="bt">Scanner un QR code</button></div></div>` + fin.replace(/<div class="plus.*?<\/div>\n/s, ""); })();

// Le rond, le même que sur l'écran verrouillé. Création : il porte le logo, qui prend sa couleur quand le nom est libre. Connexion : une silhouette, puis la photo du compte dès que la personne est reconnue.
// Son anneau avance d'un cran par étape, puis il rejoint la photo dans la barre de l'app.
function Moi(el, marque) {
  el.insertAdjacentHTML("beforeend", `<div class="scene"><div class="champ"><i>@</i><span class="lettres"></span><u></u></div><ol class="grav">${CLE.map((_, i) => `<li><small>${i + 1}</small><b></b></li>`).join("")}</ol><div class="qui"><svg class="anneau" viewBox="0 0 120 120" aria-hidden="true">${"<circle/>".repeat(4).replace(/<circle\/>/g, (() => { let n = 0; return () => `<circle cx="60" cy="60" r="57" pathLength="100" stroke-dasharray="20 80" stroke-dashoffset="${-(n++ * 25 + 2.5)}"/>`; })())}<circle class="quete" cx="60" cy="60" r="57" pathLength="100" stroke-dasharray="22 78"/></svg><i class="onde"></i><div class="disque"><i class="plein2"></i><svg class="personne" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="18.500" r="7.500"/><path d="M9.500 41c1.200-8 7-12 14.500-12s13.300 4 14.500 12"/></svg>${marque ? MARQUE : `<span class="portrait">${PHOTO}<b>H</b></span>`}</div></div></div>`);
  const c = el.lastElementChild; c.classList.toggle("marquee", !!marque); const lettres = $(".lettres", c), champ = $(".champ", c), cases = $$(".grav li", c), crans = $$(".anneau circle:not(.quete)", c), m = $(".qui", c), calme = () => matchMedia("(prefers-reduced-motion:reduce)").matches;
  let nom = "", tir = 0;
  // Seule la lettre qui vient d'être tapée s'anime.
  const ecris = (n) => { let k = 0; while (k < n.length && n[k] === nom[k]) k++; while (lettres.children.length > k) lettres.lastChild.remove(); for (const l of n.slice(k)) lettres.insertAdjacentHTML("beforeend", `<b>${l}</b>`);
    nom = n; champ.style.fontSize = `${Math.min(24, 420 / Math.max(n.length, 1))}px`; c.classList.toggle("nommee", !!n); };
  const grave = (g, ici) => cases.forEach((li, i) => { li.lastChild.textContent = g[i] || ""; li.classList.toggle("ici4", i === ici); li.classList.toggle("tue", ici >= 0 && i !== ici && (!g[i] || g[i] === "••••")); });
  const rejoue = (cl) => { if (calme()) return; c.classList.remove(cl); void c.offsetWidth; c.classList.add(cl); };
  return { c, ecris, grave, refuse: () => rejoue("refuse"), onde: () => rejoue("battu"),
    // La clé se révèle : chaque groupe cherche ses lettres, puis se fixe.
    revele(g, fin) { cancelAnimationFrame(tir); if (calme()) { grave(g, -1); return fin?.(); } const A = "ABCDEFGHJKMNPQRSTVWXYZ23456789", t0 = performance.now(); grave([], -1);
      const pas = (t) => { let reste = false; cases.forEach((li, i) => { const u = t - t0 - 380 - i * 110; if (u < 0) { reste = true; return; } const fixe = Math.floor(u / 95); if (fixe < g[i].length) reste = true; li.lastChild.textContent = [...g[i]].map((l, k) => k < fixe ? l : A[Math.floor(Math.random() * A.length)]).join(""); }); if (reste) tir = requestAnimationFrame(pas); else fin?.(); }; tir = requestAnimationFrame(pas); },
    stop() { cancelAnimationFrame(tir); },
    pose({ etat = "", vue = "", y = 236, d = 132, pas = -1, cache = false }) { c.dataset.etat = etat; c.dataset.vue = vue; m.style.setProperty("--y", `${y}px`); m.style.setProperty("--d", d / 132); c.classList.toggle("cache", cache); crans.forEach((x, i) => x.classList.toggle("fait", i <= pas)); c.classList.toggle("sanspas", pas < 0); },
    // Le rond s'envole jusqu'à la photo de la barre.
    envol(cible) { if (calme()) return; const a = m.getBoundingClientRect(), b = cible.getBoundingClientRect(), z = el.getBoundingClientRect().width / 390, D = Number(m.style.getPropertyValue("--d")); cible.animate([{ scale: .4, opacity: 0 }, { scale: .4, opacity: 0, offset: .72 }, { scale: 1.22, opacity: 1, offset: .86 }, { scale: 1, opacity: 1 }], { duration: 960, easing: "ease-out" });
      const x = (b.x + b.width / 2 - a.x - a.width / 2) / z / D, y = (b.y + b.height / 2 - a.y - a.height / 2) / z / D, f = 40 / 132 / D; $(".anneau", c).animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: "forwards" }); return $(".disque", c).animate([{ transform: "none", opacity: 1 }, { transform: "scale(1.12)", opacity: 1, offset: .25, easing: "cubic-bezier(.6,0,.25,1)" }, { transform: `translate(${x}px,${y}px) scale(${f})`, opacity: 1, offset: .92 }, { transform: `translate(${x}px,${y}px) scale(${f})`, opacity: 0 }], { duration: 760, fill: "forwards" }); } };
}

const REGLES = [
  ['<circle cx="12" cy="8.500" r="3.500"/><path d="M5 19.500c.8-3.800 3.500-5.500 7-5.500s6.200 1.700 7 5.500"/>', "15 ans ou plus", "L'âge minimum pour créer un compte."],
  ['<rect x="5.500" y="10.500" width="13" height="9" rx="2.500"/><path d="M8.500 10.500V8a3.500 3.500 0 0 1 7 0v2.500"/>', "Tes messages sont à toi", "Nous ne pouvons pas les lire."],
  ['<circle cx="12" cy="12" r="8"/><path d="M6.500 6.500l11 11"/>', "Rien d'illégal", "Ni harcèlement, ni usurpation."],
  ['<circle cx="8.500" cy="12" r="3.500"/><path d="M12 12h8M17 12v3"/>', "Ta clé, ta responsabilité", "Sans elle ni passkey, le compte est perdu."],
  ['<circle cx="12" cy="12" r="8"/><path d="M12 7.500V12l3 2"/>', "13 mois sans venir", "Le compte est effacé."],
];
const SECOURS = `<div class="garde">${pic('<path d="M12 3.500l7 2.800v5.200c0 4.300-2.900 7.400-7 9-4.100-1.600-7-4.700-7-9V6.300z"/><path d="M12 8.500v4M12 15.500v.01"/>')}<p><b>Nous ne l'avons pas.</b> Sans elle ni ta passkey, ton compte est perdu.</p></div>`;
const ECRANS = {
  // Création, 1 : l'âge et les conditions, une seule case.
  accord: { pas: 0, rond: () => ({ y: 226, d: 140, pas: 0 }), html: (s) => `<h2>Avant de commencer</h2>
    <div class="accord ${s.age ? "accepte" : ""}"><button class="coche" role="checkbox" aria-checked="${s.age}" data-a="age"><i>${COCHE}</i><span>J'ai 15 ans ou plus et j'accepte les conditions d'utilisation</span></button>
    <button class="lire" data-a="lire">Lire les conditions${pic('<path d="M9.500 6l6 6-6 6"/>')}</button></div>
    <button class="bt plein bas0" data-a="suivant" ${s.age ? "" : "disabled"}>Suivant</button>` },
  // Création, 2 : le nom de compte, tapé dans son champ et vérifié pendant la frappe.
  nom: { pas: 1, retour: "accord", clavier: 1, rond: (s) => ({ etat: s.etatNom === "libre" ? "allumee" : s.etatNom && s.etatNom !== "cherche" && s.etatNom !== "hors" ? "faux" : "", vue: "champ", y: 172, d: 112, pas: 1 }), html: (s) => { const e = s.etatNom, t = { cherche: "Vérification…", libre: "Il est à toi", pris: "Déjà pris", hors: "Pas de réseau, on vérifiera après" }[e] || e, non = s.annule && e === "libre";
    return `<h2>Choisis ton nom</h2>${non ? etat("faux", "Passkey annulée, touche Suivant", ALERTE) : e ? etat(e === "libre" ? "bon" : e === "cherche" || e === "hors" ? "" : "faux", t, e === "libre" ? COCHE : e === "cherche" ? '<em class="rond"></em>' : e === "hors" ? RESEAU : ALERTE) : '<ul class="permis" aria-label="Caractères permis"><li><b>Aa</b>lettres</li><li><b>09</b>chiffres</li><li><b>_</b></li></ul>'}
    <button class="bt plein bas" data-a="creer" ${e === "libre" ? "" : "disabled"}>Suivant</button>`; } },
  // Création, 3 : la clé de récupération, montrée une fois.
  cle: { pas: 2, retour: "nom", rond: () => ({ etat: "allumee", vue: "cle", y: 157, d: 76, pas: 2 }), html: (s) => `<h2>Ta clé de récupération</h2><div class="deuxp"><button class="bt" data-a="copie">${s.copie ? COCHE + "Copiée" : COPIER + "Copier"}</button><button class="bt" data-a="enreg">${s.enreg ? COCHE + "Enregistrée" : GARDER + "Enregistrer…"}</button></div>${SECOURS}<button class="bt plein bas0" data-a="notee">Je l'ai notée</button>` },
  // Création, 4 : un groupe à retaper ; le compte n'existe qu'après « Terminer ».
  verif: { pas: 3, clavier: 2, retour: "cle", rond: (s) => ({ etat: s.errV ? "allumee faux" : "allumee", vue: "groupe", y: 157, d: 76, pas: 3 }), html: (s) => `<h2>Tape le groupe ${s.groupe}</h2><div class="rangee">${s.errV ? etat("faux", "Ce n'est pas ce groupe", ALERTE) : ""}<button class="revoir" data-a="revoir">Revoir la clé</button></div><button class="bt plein bas" data-a="terminer" ${s.saisie.length === 4 ? "" : "disabled"}>Terminer</button>` },
  // Connexion, 1 : le même écran que le verrou. Ce téléphone connaît déjà le compte : photo et nom tout de suite. Sinon, une silhouette, et la fenêtre du téléphone propose la passkey trouvée.
  entrer: { pas: -1, med: (s) => ({ qui: s.connu ? "connu" : "inconnu", visage: s.connu ? 1 : 0 }), rond: () => ({ cache: true, etat: "connue", y: 318, d: 120 }), html: (s) => `<button class="visage" data-a="entrer" aria-label="${s.rate ? "Face ID, réessayer" : "Face ID"}" ${s.scan || !s.connu ? "disabled" : ""}></button>${s.connu ? AUTRE.replace('data-a="autre"', 'data-a="change"') : ""}` },
  // Aucune passkey ici : rien à scanner, donc pas de Face ID. La clé de récupération, ou le réseau s'il manque.
  sans: { pas: -1, med: (s) => ({ qui: s.hors ? "reseau" : "cle", visage: 0 }), rond: () => ({ cache: true, y: 318, d: 120 }), html: (s) => s.hors ? `<h2 class="grand2">Pas de réseau</h2><p class="phrase">Ce téléphone ne connaît pas encore ton compte. <span class="uni">Connecte-toi</span> à Internet pour le retrouver.</p><button class="bt plein bas0" data-a="reessaie">Réessayer</button>`
    : `<h2 class="grand2">Retrouve ton compte</h2><p class="phrase">Sans passkey sur ce téléphone, utilise ta clé de récupération.</p><button class="bt plein bas1" data-a="aveccle">Taper ma clé</button><button class="bt bas0" data-a="nouveau">Créer un compte</button>` },
  // Connexion par la clé de récupération, tapée au verso.
  saisie: { pas: -1, clavier: 2, retour: "sans", rond: (s) => ({ etat: s.errC ? "faux" : s.cle.length === NC ? "bonne" : "", vue: "cle", y: 157, d: 76 }), html: (s) => `<h2>Tape ta clé</h2><div class="rangee">${s.errC ? etat("faux", s.errC, ALERTE) : `<button class="revoir" data-a="colle">${COPIER}Coller</button>`}</div><button class="bt plein bas" data-a="continuer" ${s.cle.length === NC ? "" : "disabled"}>Continuer</button>` },
  // Nouveau téléphone : la demande part vers un téléphone déjà connu du compte (D42-119).
  attente: { pas: -1, rond: () => ({ cache: true, y: 300, d: 120 }), html: (s) => { const a = s.attente;
    return `<div class="deuxtel ${a === "ok" ? "ok" : a === "refus" ? "refus" : ""}"><i>${a === "refus" ? CROIX : a === "ok" ? COCHE : "<b></b>"}</i><u><b></b><b></b><b></b></u><i class="neuf">${a === "ok" ? COCHE : LOGO2}</i></div><h2 class="grand2">${{ ok: "Accès confirmé", refus: "Demande refusée" }[a] || "Confirme sur ton autre téléphone"}</h2><p class="phrase">${a === "ok" ? "Ton compte s'ouvre." : a === "refus" ? "Tu pourras refaire une demande à partir du 27 décembre." : a === "hors" ? "Pas de réseau. La demande reprendra dès son retour." : "Tu ne l'as plus ? Ton compte s'ouvrira ici le 28 décembre."}</p>${a === "ok" ? "" : `<button class="bt bas0" data-a="retour">${a === "refus" ? "Retour" : "Annuler"}</button>`}`; } },
  // Après une entrée par la clé : une passkey sur ce téléphone.
  passkey2: { pas: -1, rond: () => ({ etat: "connue", y: 236, d: 132 }), html: (s) => `<h2 class="grand2">La prochaine fois,<br>un regard suffit</h2>${s.annule ? `${etat("faux", "Passkey annulée", ALERTE)}<button class="bt plein bas0" data-a="creer2">Créer la passkey</button>` : ""}` },
};

function Parcours(el, sorte, opt) {
  const debut = sorte === "creation" ? "accord" : "entrer";
  el.innerHTML = `<div class="liste"></div><div class="rideau par"><div class="fd"></div>${ETAT}<button class="ret" data-a="retour" aria-label="Retour">${RETOUR}</button>${sorte === "creation" ? "" : LOGO}<div class="pas" role="progressbar" aria-label="Étape" aria-valuemin="1" aria-valuemax="4"></div><div class="e"></div>${CLAVIER}</div>`;
  let s; const k = Moi(el, sorte === "creation"), med = Accueil($(".rideau", el), { c: 0 });
  // La photo, le nom et Face ID suivent l'écran ; leur arrivée se joue une fois.
  let tMed = 0; const bas = (o = {}) => { const d = ECRANS[s.ecran]; if (!d.med) return med({ o: 0 }); const m = d.med(s); med({ ...m, ...o, a: s.montree || calme() ? 1e9 : performance.now() - tMed, ...(m.qui === "inconnu" ? { vie: 0, nomme: o.ok || 0 } : {}) }); };
  // La fenêtre du téléphone (iOS ou Android) qui enregistre la passkey : elle n'est pas à nous, elle est seulement imitée ici.
  el.insertAdjacentHTML("beforeend", `<div class="sys" inert><div class="fen" role="dialog" aria-label="Fenêtre du téléphone"><button class="ferme" data-a="ferme" aria-label="Fermer">${CROIX}</button><div class="sf"></div><h3>Enregistrer une passkey ?</h3><p>Pour <b>@hugom</b>, sur ce téléphone.</p><button class="bt plein" data-a="ok">Continuer</button></div></div>`);
  const sys = $(".sys", el), visage = Face($(".sf", sys), { c: 0 }); let apresSys = null;
  const demande = (nom) => { s.deux = false; $("h3", sys).textContent = "Enregistrer une passkey ?"; $(".fen p", sys).innerHTML = `Pour <b>${nom}</b>, sur ce téléphone.`; };
  const propose = () => { $("h3", sys).textContent = "Se connecter ?"; $(".fen p", sys).innerHTML = "Avec la passkey de <b>@hugom</b>"; };
  // L'essentiel des conditions, en cinq lignes ; le texte complet reste à écrire et à faire relire.
  el.insertAdjacentHTML("beforeend", `<div class="sys" inert><div class="fen" role="dialog" aria-label="Conditions d'utilisation"><button class="ferme" data-a="compris" aria-label="Fermer">${CROIX}</button><h3>L'essentiel</h3><ul class="regles">${REGLES.map(([d, t, p]) => `<li><i>${pic(d)}</i><span><b>${t}</b>${p}</span></li>`).join("")}</ul><button class="bt plein" data-a="compris">J'ai compris</button></div></div>`);
  const cgu = el.lastElementChild, ouvre = (f, o) => { f.inert = !o; f.classList.toggle("la", o); };
  const fenetre = (apres) => { apresSys = apres; ouvre(sys, !!apres); $(".bt", sys).disabled = false; visage(); };
  const liste = $(".liste", el), r = $(".rideau", el), e = $(".e", r), clav = $(".clav", r), ret = $(".ret", r), pas = $$(".pas i", r), calme = () => matchMedia("(prefers-reduced-motion:reduce)").matches;
  let vol = null, vu = "", minuteurs = [], image = 0;
  const neuf = () => ({ ecran: debut, nom: "", age: false, etatNom: "", saisie: "", errV: false, cle: "", errC: "", scan: null, connu: true, rate: false, re: 1, attente: "attend", hors: false, annule: false, deux: false, copie: false, enreg: false, groupe: 1 + crypto.getRandomValues(new Uint8Array(1))[0] % 8 });
  const plus = (f, ms) => minuteurs.push(setTimeout(f, calme() ? Math.min(ms, 250) : ms)), arrete = () => { minuteurs.forEach(clearTimeout); minuteurs = []; cancelAnimationFrame(image); k.stop(); };
  const dessine = () => {
    const d = ECRANS[s.ecran], h = d.html(s); if (h !== vu) { const meme = e.dataset.e === s.ecran; e.className = meme ? "e meme" : "e"; e.dataset.e = s.ecran; e.innerHTML = vu = h; }
    k.c.classList.remove("finie"); k.pose(d.rond(s)); k.ecris(s.nom);
    if (s.ecran === "verif") k.grave(CLE.map((g, i) => i === s.groupe - 1 ? s.saisie : "••••"), s.groupe - 1); else if (s.ecran === "saisie") k.grave(CLE.map((g, i) => s.cle.slice(i * 4, i * 4 + 4)), s.cle.length === NC ? -1 : Math.floor(s.cle.length / 4)); else if (s.ecran === "cle" && s.montree) k.grave(CLE, -1);
    if (!s.scan) bas(s.rate ? { ko: 1, re: s.re } : {});
    r.classList.toggle("clavier", !!d.clavier); clav.classList.toggle("maj", d.clavier === 2); clav.inert = !d.clavier;
    ret.hidden = !d.retour; pas.hidden = d.pas < 0; pas.ariaValueNow = d.pas + 1;
  };
  const vierge = () => VIDE.replace(photo(), `<span class="photo neutre"><b>${(s.nom || "h")[0].toUpperCase()}</b></span>`);
  // Change d'écran : l'ancien s'efface, le nouveau monte.
  const x = { opt,
    va(id, patch = {}, net = false) { const sens = id === ECRANS[s.ecran].retour ? -1 : 1; arrete(); Object.assign(s, patch, { ecran: id, scan: null });
      if (net || calme()) { dessine(); return auto(); } e.className = "e sort"; e.style.setProperty("--sens", sens); plus(() => { dessine(); e.className = "e entre"; auto(); }, 170); },
    // Face ID : le pictogramme regarde, puis devient la coche (ou la croix).
    regarde(ok, apres, face = bas) { const ici = face === bas; if (ici) { s.scan = "vie"; dessine(); } const t0 = performance.now(); let lu = false;
      const pasA = (t) => { const u = calme() ? 2440 : t - t0, v = P(u, 1800, 640, droit); if (u >= 1800 && !lu) { lu = true; if (ici && ok) { s.scan = "ok"; dessine(); } else if (!ok) k.refuse(); } face({ t: Math.min(u, 1800), vie: P(u, 0, 300, droit), ok: ok ? v : 0, ko: ok ? 0 : v, x: ok ? 0 : secoue(u - 1870) }); if (u < 2440) image = requestAnimationFrame(pasA); else plus(apres, 520); }; image = requestAnimationFrame(pasA); },
    arrive(vide) { arrete(); liste.innerHTML = vide ? vierge() : opt.hors ? LISTE.replace("<h3>Discussions</h3>", '<h3>Discussions</h3><small class="horsl">Hors ligne</small>') : LISTE; liste.style.visibility = ""; s.de = s.ecran; s.ecran = "fin"; if (calme()) { r.hidden = true; k.c.classList.add("finie"); return; } k.pose({ ...ECRANS[s.de].rond(s), etat: vide ? "allumee" : "connue", vue: "", cache: false }); vol = k.envol($(".onglets .photo", liste)); plus(() => k.c.classList.add("finie"), 780); r.classList.add("part"); liste.classList.add("vient"); plus(() => { r.hidden = true; r.classList.remove("part"); liste.classList.remove("vient"); }, 420); },
    joue() { arrete(); fenetre(null); k.c.getAnimations({ subtree: true }).forEach((a) => a instanceof CSSAnimation || a instanceof CSSTransition || a.cancel()); vol = null; vu = ""; s = neuf(); s.connu = !(opt.neuf || opt.sanspk); tMed = performance.now(); r.hidden = false; r.classList.remove("part"); liste.innerHTML = ""; dessine(); if (!calme()) e.className = "e entre"; auto(); },
    montre(id, patch = {}) { arrete(); fenetre(null); k.c.getAnimations({ subtree: true }).forEach((a) => a instanceof CSSAnimation || a instanceof CSSTransition || a.cancel()); vol = null; vu = ""; s = { ...neuf(), montree: true, ...patch }; if (id === "fin" || id === "vide") { r.hidden = true; k.c.classList.add("finie"); liste.innerHTML = id === "vide" ? vierge() : LISTE; return; } r.hidden = false; s.ecran = id; dessine(); if (patch.fenetre) { if (id === "entrer") propose(); else demande("@hugom"); fenetre(() => {}); } if (patch.scan) bas({ t: 900, vie: patch.scan === "vie" ? 1 : 0, ok: patch.scan === "ok" ? 1 : 0 }); },
  };
  const verifie = () => { const n = s.nom, f = forme(n); minuteurs.forEach(clearTimeout); minuteurs = []; s.annule = false; s.etatNom = f || (n.replace(/_/g, "").length < 2 ? "" : "cherche"); dessine(); if (s.etatNom === "cherche") plus(() => { s.etatNom = opt.hors ? "hors" : PRIS.includes(n.toLowerCase()) ? "pris" : "libre"; dessine(); }, 520); };
  const suite = () => opt.neuf ? x.va("attente", { attente: "attend" }) : s.parCle ? x.va("passkey2") : x.arrive(false);
  const ACT = {
    retour() { const d = ECRANS[s.ecran]; if (s.ecran === "attente") return x.va(s.parCle ? "saisie" : "entrer", { attente: "attend" }); if (d.retour) x.va(d.retour, { saisie: "", errV: false }); },
    suivant() { x.va("nom"); }, lire() { ouvre(cgu, true); }, compris() { ouvre(cgu, false); },
    age() { s.age = !s.age; dessine(); },
    creer() { s.annule = false; dessine(); demande("@" + s.nom); k.c.classList.remove("refuse"); fenetre(() => x.va("cle")); },
    ferme() { cancelAnimationFrame(image); fenetre(null); if (s.ecran === "entrer") return x.va("sans", { hors: false }); s.annule = true; dessine(); },
    ok() { $(".bt", sys).disabled = true; const f = apresSys; x.regarde(true, () => {
      // Certains téléphones demandent une deuxième confirmation pour chiffrer les données (conception du compte, écran 2 bis).
      if (opt.deux && !s.deux) { s.deux = true; $("h3", sys).textContent = "Utiliser ta passkey ?"; $(".fen p", sys).textContent = "Une deuxième fois, pour chiffrer tes données."; return fenetre(f); }
      s.deux = false; fenetre(null); f?.(); }, visage); },
    copie() { s.copie = true; dessine(); }, enreg() { s.enreg = true; dessine(); }, notee() { s.montree = true; x.va("verif", { saisie: "", errV: false }); }, revoir() { x.va("cle"); },
    terminer() { if (s.saisie !== CLE[s.groupe - 1]) { k.refuse(); s.errV = true; s.saisie = ""; return dessine(); } x.arrive(true); },
    // Téléphone connu : Face ID ouvre sur place, avec ou sans réseau. Téléphone neuf : le téléphone cherche une passkey ; s'il n'en a pas, on passe à la clé sans montrer Face ID.
    entrer() { s.rate = false; s.parCle = false;
      if (s.connu) return x.regarde(!opt.echoue, () => { if (opt.echoue) { s.scan = null; s.rate = true; s.re = 0; dessine(); const t0 = performance.now(), pasR = (t) => { s.re = calme() ? 1 : P(t - t0, 0, 520, droit); if (s.ecran !== "entrer" || !s.rate) return; bas({ ko: 1, re: s.re }); if (s.re < 1) image = requestAnimationFrame(pasR); }; image = requestAnimationFrame(pasR); return; } x.arrive(false); });
      if (opt.hors || opt.sanspk) return x.va("sans", { hors: !!opt.hors });
      propose(); fenetre(() => { s.scan = "ok"; dessine(); const t0 = performance.now(), pasB = (t) => { const v = calme() ? 1 : P(t - t0, 0, 760, droit); bas({ ok: v }); if (v < 1) image = requestAnimationFrame(pasB); else plus(() => x.va("attente", { attente: "attend" }), 700); }; image = requestAnimationFrame(pasB); }); },
    change() { x.va("entrer", { connu: false }); }, reessaie() { if (!opt.hors) x.va("entrer", { connu: false }); }, nouveau() { $("#creation").scrollIntoView({ behavior: calme() ? "auto" : "smooth" }); },
    aveccle() { x.va("saisie", { cle: "", errC: "" }); },
    colle() { const juste = CLE.join(""); s.cle = opt.fausse && !s.dejaFausse ? juste.slice(0, 9) + "0" + juste.slice(10) : juste; s.errC = ""; dessine(); },
    continuer() { if (opt.inconnue && s.cle === CLE.join("")) { k.refuse(); s.errC = "Cette clé n'ouvre aucun compte"; return dessine(); } if (s.cle !== CLE.join("")) { s.dejaFausse = true; k.refuse(); s.errC = "Un groupe est mal recopié"; return dessine(); } if (opt.hors) { s.errC = "Pas de réseau, réessaie plus tard"; return dessine(); } s.parCle = true; suite(); },
    creer2() { s.annule = false; dessine(); demande("@hugom"); fenetre(() => x.arrive(false)); },
  };
  // À l'arrivée sur un écran : ce qui se lance tout seul.
  const auto = () => {
    if (s.ecran === "entrer") plus(() => { if (s.ecran === "entrer" && !s.scan) ACT.entrer(); }, 1250);
    if (ECRANS[s.ecran].med && !calme()) { tMed = performance.now(); const pasM = () => { if (!s.scan) bas(); if (!s.scan && performance.now() - tMed < 1150) image = requestAnimationFrame(pasM); }; pasM(); }
    if (s.ecran === "passkey2") plus(ACT.creer2, 900);
    if (s.ecran === "cle" && !s.montree) k.revele(CLE, () => { s.montree = true; });
    if (s.ecran === "attente" && s.attente === "attend") plus(() => { if (opt.hors) { s.attente = "hors"; dessine(); return plus(function encore() { if (opt.hors) return plus(encore, 600); s.attente = "attend"; dessine(); auto(); }, 600); } if (opt.refus) { s.attente = "refus"; return dessine(); } s.attente = "ok"; dessine(); plus(() => s.parCle ? x.va("passkey2") : x.arrive(false), 1300); }, 4200);
  };
  el.addEventListener("click", (ev) => { const b = ev.target.closest("button"); if (!b || b.disabled) return;
    if (b.dataset.a) return ACT[b.dataset.a]?.(); const k = b.dataset.k; if (!k) return;
    if (s.ecran === "nom") { s.nom = k === "eff" ? s.nom.slice(0, -1) : (s.nom + k).slice(0, 32); verifie(); }
    else if (s.ecran === "verif") { if (k === "_") return; s.errV = false; s.saisie = k === "eff" ? s.saisie.slice(0, -1) : (s.saisie + k.toUpperCase()).slice(0, 4); dessine(); }
    else if (s.ecran === "saisie") { if (k === "_") return; s.errC = ""; s.cle = k === "eff" ? s.cle.slice(0, -1) : (s.cle + k.toUpperCase()).slice(0, NC); dessine(); } });
  x.joue(); return x;
}

const racine = document.documentElement, q = new URLSearchParams(location.search), tous = {};
for (const bloc of $$(".bloc")) {
  const sorte = bloc.id, opt = {}, l = tous[sorte] = [];
  $$(".telp", bloc).forEach((el, i) => { if (q.get("d") && !(q.get("p") === sorte && +q.get("d") === i + 1)) return; if (q.get("p")) el.closest(".direction").classList.add("vue"); l[i + 1] = Parcours(el, sorte, opt); });
  $$("[data-o]", bloc).forEach((b) => b.onclick = () => { opt[b.dataset.o] = !opt[b.dataset.o]; b.setAttribute("aria-pressed", opt[b.dataset.o]); });
  $("[data-rejoue]", bloc).onclick = () => l.forEach((x) => x.joue());
}
window.Parcours = Parcours;
window.montreP = (sorte, i, id, patch, opt = {}) => { const x = tous[sorte][i]; for (const k in x.opt) delete x.opt[k]; Object.assign(x.opt, opt); x.montre(id, patch); };
window.joueP = (sorte, i, opt = {}) => { const x = tous[sorte][i]; for (const k in x.opt) delete x.opt[k]; Object.assign(x.opt, opt); x.joue(); };
}
