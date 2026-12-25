"use strict";
// Création de compte et connexion, dans le même langage que l'ouverture (script.js, chargé avant : $, $$, Face, ETAT, LISTE, TRACE, P, cede).
// Un parcours = un état (s) et des écrans ; chaque écran est redessiné depuis l'état. window.montreP pose un écran précis pour les captures.
{
// La clé de récupération : 27 caractères en 7 groupes (conception du compte §2.2). Exemple fixe.
const CLE = ["K7QF", "3MWX", "9RTB", "H2VN", "6PDZ", "4CSA", "7YE"], GROUPE = 3, PRIS = ["lina", "max", "awa", "noe", "hugo"];
const pic = (d, c = "") => `<svg class="pic ${c}" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const COCHE = pic('<path d="M5 12.500l4.500 4.500L19 7.500"/>'), CROIX = pic('<path d="M6.500 6.500l11 11M17.500 6.500l-11 11"/>'), RETOUR = pic('<path d="M14.500 5.500 8 12l6.500 6.500"/>');
const LOGO = `<svg class="lg" viewBox="0 0 100 100" aria-hidden="true"><path d="${TRACE}"/><circle cx="23.500" cy="78" r="5.600"/></svg>`;
const CLAVIER = `<div class="clav" role="group" aria-label="Clavier du téléphone (simulé)">${["1234567890", "azertyuiop", "qsdfghjklm", "wxcvbn-_"].map((r, i) => `<div>${[...r].map((k) => `<button data-k="${k}">${k}</button>`).join("")}${i === 3 ? `<button class="eff" data-k="eff" aria-label="Effacer">${pic('<path d="M9 6h9.500a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H9l-5.500-6z"/><path d="M12 9.500l5 5M17 9.500l-5 5"/>')}</button>` : ""}</div>`).join("")}</div>`;
const tuile = `<div class="tu2"></div>`;
// Les règles du nom de compte (conception du compte §23, COMPTE-12).
const forme = (n) => /[^A-Za-z0-9_-]/.test(n) ? "Seulement lettres, chiffres, - et _" : /^[-_]|[-_]$|[-_]{2}/.test(n) ? "- et _ seulement entre deux lettres ou chiffres" : n.length > 24 ? "Trop long : 24 caractères au plus" : "";
const clef = (g, vide = "") => `<ol class="clef">${g.map((x, i) => `<li${x ? "" : ' class="v"'}><small>${i + 1}</small><b>${x || vide}</b></li>`).join("")}</ol>`;
const VIDE = (() => { const [a, b] = LISTE.split('<div class="rangs">'), fin = b.slice(b.indexOf('<div class="plus'));
  return a.replace(/<div class="cherche.*?<\/div>\n/s, "").replace(/<div class="filtres.*?<\/div>\n/s, "") + `<div class="neant"><i>${pic('<path d="M12 6v12M6 12h12"/>')}</i><h4>Ajoute ton premier contact</h4><p>Par son nom de compte, ou en scannant son QR code.</p><div><button class="bt plein">Chercher un nom</button><button class="bt">Scanner un QR code</button></div></div>` + fin.replace(/<div class="plus.*?<\/div>\n/s, ""); })();

const ECRANS = {
  // Création, 1 : le nom de compte, vérifié pendant la frappe.
  nom: { pas: 0, clavier: 1, html: (s) => { const e = s.etatNom, t = { cherche: "Vérification…", libre: "Libre", pris: "Déjà pris", hors: "Pas de réseau : on vérifiera dès qu'il revient" }[e] || e || "Lettres, chiffres, - et _";
    return `<h2>Ton nom de compte</h2><p class="sous">Il sert à te trouver. Ton nom affiché se choisit après.</p>
    <div class="champ ${e === "libre" ? "bon" : e && e !== "cherche" && e !== "hors" ? "faux" : ""}"><b>@</b><span>${s.nom}</span><i class="car"></i>${e === "cherche" ? '<em class="rond"></em>' : e === "libre" ? COCHE : e && e !== "hors" ? CROIX : ""}</div>
    <p class="dit2 ${e === "libre" ? "bon" : e && e !== "cherche" && e !== "hors" ? "faux" : ""}" role="status">${t}</p>
    <button class="coche" role="checkbox" aria-checked="${s.age}" data-a="age"><i>${COCHE}</i>J'ai 15 ans ou plus</button>
    <button class="bt plein bas" data-a="creer" ${e === "libre" && s.age ? "" : "disabled"}>Créer avec Face ID</button>`; } },
  // Création, 2 : la passkey, par Face ID. Annuler ne crée rien et ne dit rien.
  passkey: { pas: 1, html: () => `<h2>Ta passkey</h2><p class="sous">Pas de mot de passe : ton téléphone te reconnaît.</p>${tuile}<p class="lib2">Face ID</p>` },
  // Création, 3 : la clé de récupération, montrée une fois.
  cle: { pas: 2, retour: "nom", html: (s) => `<h2>Ta clé de récupération</h2><p class="sous">Elle ouvre ton compte si tu perds ton téléphone. Nous ne l'avons pas : sans elle ni ta passkey, le compte est perdu.</p>${clef(CLE)}<button class="bt petit2" data-a="copie">${s.copie ? "Copiée" : "Copier"}</button><button class="bt plein bas0" data-a="notee">Je l'ai notée</button>` },
  // Création, 4 : un groupe à retaper ; le compte n'existe qu'après « Terminer ».
  verif: { pas: 3, clavier: 2, retour: "cle", html: (s) => `<h2>Tape le groupe n° ${GROUPE}</h2><p class="sous">Pour être sûr que ta clé est bien notée.</p><div class="cases ${s.errV ? "faux" : ""}">${[0, 1, 2, 3].map((i) => `<i${i === s.saisie.length ? ' class="ici2"' : ""}>${s.saisie[i] || ""}</i>`).join("")}</div><p class="dit2 ${s.errV ? "faux" : ""}" role="status">${s.errV ? "Ce n'est pas ce groupe. Regarde ta clé." : ""}</p><button class="lien" data-a="revoir">Revoir la clé</button><button class="bt plein bas" data-a="terminer" ${s.saisie.length === 4 ? "" : "disabled"}>Terminer</button>` },
  // Connexion, 1.
  entrer: { pas: -1, html: (s) => `${s.hors ? '<p class="bandeau" role="status">Pas de réseau</p>' : ""}${tuile}<h2 class="bas2">Entrer dans mon compte</h2><p class="sous bas2 ${s.msg ? "faux" : ""}" role="status">${s.msg || "Pas de mot de passe : ton téléphone te reconnaît."}</p><button class="bt plein bas1" data-a="entrer" ${s.scan === "vie" ? "disabled" : ""}>${s.msg || s.hors ? "Réessayer" : "Continuer avec Face ID"}</button><button class="bt bas0" data-a="aveccle">J'ai ma clé de récupération</button>` },
  // Connexion par la clé de récupération.
  saisie: { pas: -1, clavier: 2, retour: "entrer", html: (s) => { const g = CLE.map((x, i) => s.cle.slice(i * 4, i * 4 + 4)), plein = s.cle.length === 27;
    return `<h2>Ta clé de récupération</h2><p class="sous">27 caractères. Les tirets se mettent tout seuls.</p>${clef(g, "····")}<p class="dit2 ${s.errC ? "faux" : ""}" role="status">${s.errC}</p><button class="lien" data-a="colle">Coller</button><button class="bt plein bas" data-a="continuer" ${plein ? "" : "disabled"}>Continuer</button>`; } },
  // Nouveau téléphone : la demande part vers un téléphone déjà connu du compte (D42-119).
  attente: { pas: -1, html: (s) => s.attente === "refus"
    ? `<div class="deuxtel refus"><i>${CROIX}</i><u></u><i></i></div><h2 class="bas2">Demande refusée</h2><p class="sous bas2">Ton autre téléphone a refusé. Nouvelle demande possible le 27 décembre.</p><button class="bt bas0" data-a="retour">Retour</button>`
    : `<div class="deuxtel ${s.attente === "ok" ? "ok" : ""}"><i><b></b></i><u><b></b><b></b><b></b></u><i>${s.attente === "ok" ? COCHE : ""}</i></div><h2 class="bas2">${s.attente === "ok" ? "Accepté" : "En attente d'accord"}</h2><p class="sous bas2">${s.attente === "ok" ? "Ce téléphone entre dans ton compte." : "Accepte la demande sur ton autre téléphone. Tu ne l'as plus ? Ce téléphone entrera seul le 28 décembre."}</p><button class="bt bas0" data-a="retour" ${s.attente === "ok" ? "disabled" : ""}>Annuler</button>` },
  // Après la clé : une passkey sur ce téléphone, obligatoire (conception du compte §3.4).
  passkey2: { pas: -1, html: (s) => `${tuile}<h2 class="bas2">Crée une passkey ici</h2><p class="sous bas2">Ta clé t'a ouvert le compte. La passkey te reconnaîtra les prochaines fois.</p><button class="bt plein bas0" data-a="creer2" ${s.scan === "vie" ? "disabled" : ""}>Créer avec Face ID</button>` },
};

function Parcours(el, sorte, opt) {
  const debut = sorte === "creation" ? "nom" : "entrer";
  el.innerHTML = `<div class="liste"></div><div class="rideau par"><div class="fd"></div>${ETAT}<button class="ret" data-a="retour" aria-label="Retour">${RETOUR}</button>${LOGO}<div class="tr pas">${"<i></i>".repeat(4)}</div><div class="e"></div>${CLAVIER}</div>`;
  const liste = $(".liste", el), r = $(".rideau", el), e = $(".e", r), clav = $(".clav", r), ret = $(".ret", r), pas = $$(".pas i", r), calme = () => matchMedia("(prefers-reduced-motion:reduce)").matches;
  let s, face = null, minuteurs = [], image = 0;
  const neuf = () => ({ ecran: debut, nom: "", age: false, etatNom: "", saisie: "", errV: false, cle: "", errC: "", scan: null, msg: "", attente: "attend", hors: false, copie: false });
  const plus = (f, ms) => minuteurs.push(setTimeout(f, calme() ? Math.min(ms, 250) : ms)), arrete = () => { minuteurs.forEach(clearTimeout); minuteurs = []; cancelAnimationFrame(image); };
  const dessine = () => {
    const d = ECRANS[s.ecran]; e.className = "e"; e.dataset.e = s.ecran; e.innerHTML = d.html(s); face = $(".tu2", e) ? Face($(".tu2", e), { c: 0 }) : null; face?.({});
    r.classList.toggle("clavier", !!d.clavier); clav.classList.toggle("maj", d.clavier === 2); clav.inert = !d.clavier;
    ret.hidden = !d.retour; pas.forEach((i, j) => { i.parentNode.hidden = d.pas < 0; i.classList.toggle("ici3", j === d.pas); });
  };
  // Change d'écran : l'ancien s'efface, le nouveau monte.
  const x = { opt,
    va(id, patch = {}, net = false) { const sens = id === ECRANS[s.ecran].retour ? -1 : 1; arrete(); Object.assign(s, patch, { ecran: id, scan: null });
      if (net || calme()) { dessine(); return auto(); } e.className = "e sort"; e.style.setProperty("--sens", sens); plus(() => { dessine(); e.className = "e entre"; auto(); }, 170); },
    // Face ID : le pictogramme regarde, puis devient la coche (ou la croix).
    regarde(ok, apres) { s.scan = "vie"; const t0 = performance.now(), lib = $(".lib2", e); $("[data-a=entrer],[data-a=creer2]", e)?.setAttribute("disabled", "");
      const pasA = (t) => { const u = calme() ? 2400 : t - t0, v = P(u, 1800, 480, droit); face({ t: Math.min(u, 1800), vie: P(u, 0, 300, droit), ok: ok ? v : 0, ko: ok ? 0 : v, x: ok ? 0 : secoue(u - 1870) }); if (u < 2400) image = requestAnimationFrame(pasA); else { s.scan = ok ? "ok" : "ko"; plus(apres, 420); } }; image = requestAnimationFrame(pasA); },
    arrive(vide) { arrete(); liste.innerHTML = vide ? VIDE : LISTE; liste.style.visibility = ""; s.ecran = "fin"; if (calme()) { r.hidden = true; return; } r.classList.add("part"); liste.classList.add("vient"); plus(() => { r.hidden = true; r.classList.remove("part"); liste.classList.remove("vient"); }, 420); },
    joue() { arrete(); s = neuf(); s.hors = sorte === "connexion" && opt.hors; r.hidden = false; r.classList.remove("part"); liste.innerHTML = ""; dessine(); if (!calme()) e.className = "e entre"; auto(); },
    montre(id, patch = {}) { arrete(); s = { ...neuf(), ...patch }; if (id === "fin" || id === "vide") { r.hidden = true; liste.innerHTML = id === "vide" ? VIDE : LISTE; return; } r.hidden = false; s.ecran = id; dessine(); if (patch.scan) face({ t: 700, vie: patch.scan === "vie" ? 1 : 0, ok: patch.scan === "ok" ? 1 : 0, ko: patch.scan === "ko" ? 1 : 0 }); },
  };
  const verifie = () => { const n = s.nom, f = forme(n); minuteurs.forEach(clearTimeout); minuteurs = []; s.etatNom = f || (n.length < 2 ? "" : "cherche"); dessine(); if (s.etatNom === "cherche") plus(() => { s.etatNom = opt.hors ? "hors" : PRIS.includes(n.toLowerCase()) ? "pris" : "libre"; dessine(); }, 520); };
  const suite = () => opt.neuf ? x.va("attente", { attente: "attend" }) : s.parCle ? x.va("passkey2") : x.arrive(false);
  const ACT = {
    retour() { const d = ECRANS[s.ecran]; if (s.ecran === "attente") return x.va(s.parCle ? "saisie" : "entrer", { attente: "attend" }); if (d.retour) x.va(d.retour, { saisie: "", errV: false }); },
    age() { s.age = !s.age; dessine(); },
    creer() { x.va("passkey"); },
    copie() { s.copie = true; dessine(); }, notee() { x.va("verif", { saisie: "", errV: false }); }, revoir() { x.va("cle"); },
    terminer() { if (s.saisie !== CLE[GROUPE - 1]) { s.errV = true; s.saisie = ""; return dessine(); } x.arrive(true); },
    entrer() { if (opt.hors) { s.hors = true; s.msg = "Impossible de joindre Shhgone. Réessaie quand le réseau revient."; return dessine(); } s.msg = ""; s.hors = false; s.parCle = false; dessine(); x.regarde(!opt.sanspk, () => { if (opt.sanspk) { s.scan = null; s.msg = "Aucune passkey Shhgone sur ce téléphone. Utilise ta clé de récupération."; dessine(); return face({ ko: 1 }); } suite(); }); },
    aveccle() { x.va("saisie", { cle: "", errC: "", msg: "" }); },
    colle() { const juste = CLE.join(""); s.cle = opt.fausse && !s.dejaFausse ? juste.slice(0, 9) + "0" + juste.slice(10) : juste; s.errC = ""; dessine(); },
    continuer() { if (s.cle !== CLE.join("")) { s.dejaFausse = true; s.errC = "Clé mal recopiée : vérifie chaque groupe."; return dessine(); } if (opt.hors) { s.errC = "Pas de réseau. Réessaie quand il revient."; return dessine(); } s.parCle = true; suite(); },
    creer2() { dessine(); x.regarde(true, () => x.arrive(false)); },
  };
  // À l'arrivée sur un écran : ce qui se lance tout seul.
  const auto = () => {
    if (s.ecran === "passkey") x.regarde(true, () => x.va("cle"));
    if (s.ecran === "attente" && s.attente === "attend") plus(() => { if (opt.refus) { s.attente = "refus"; return dessine(); } s.attente = "ok"; dessine(); plus(() => s.parCle ? x.va("passkey2") : x.arrive(false), 1300); }, 4200);
  };
  el.addEventListener("click", (ev) => { const b = ev.target.closest("button"); if (!b || b.disabled) return;
    if (b.dataset.a) return ACT[b.dataset.a]?.(); const k = b.dataset.k; if (!k) return;
    if (s.ecran === "nom") { s.nom = k === "eff" ? s.nom.slice(0, -1) : (s.nom + k).slice(0, 32); verifie(); }
    else if (s.ecran === "verif") { if (/[-_]/.test(k)) return; s.errV = false; s.saisie = k === "eff" ? s.saisie.slice(0, -1) : (s.saisie + k.toUpperCase()).slice(0, 4); dessine(); }
    else if (s.ecran === "saisie") { if (/[-_]/.test(k)) return; s.errC = ""; s.cle = k === "eff" ? s.cle.slice(0, -1) : (s.cle + k.toUpperCase()).slice(0, 27); dessine(); } });
  x.joue(); return x;
}

const racine = document.documentElement, q = new URLSearchParams(location.search), tous = {};
for (const bloc of $$(".bloc")) {
  const sorte = bloc.id, opt = {}, l = tous[sorte] = [];
  $$(".telp", bloc).forEach((el, i) => { if (q.get("d") && !(q.get("p") === sorte && +q.get("d") === i + 1)) return; if (q.get("p")) el.closest(".direction").classList.add("vue"); l[i + 1] = Parcours(el, sorte, opt); });
  $$("[data-o]", bloc).forEach((b) => b.onclick = () => { opt[b.dataset.o] = !opt[b.dataset.o]; b.setAttribute("aria-pressed", opt[b.dataset.o]); });
  $("[data-rejoue]", bloc).onclick = () => l.forEach((x) => x.joue());
}
window.montreP = (sorte, i, id, patch, opt = {}) => { const x = tous[sorte][i]; for (const k in x.opt) delete x.opt[k]; Object.assign(x.opt, opt); x.montre(id, patch); };
window.joueP = (sorte, i, opt = {}) => { const x = tous[sorte][i]; for (const k in x.opt) delete x.opt[k]; Object.assign(x.opt, opt); x.joue(); };
}
