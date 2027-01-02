// Écrans des groupes, fichiers, appels, confidentialité, verrou et compte ; `ACT` complète les actions d'app.js.
const esc = (t) => { const s = document.createElement("span"); s.textContent = t; return s.innerHTML.replaceAll('"', "&quot;"); };
const page = (t, h, dest = "reglages") => `<div class="ecran"><div class="tete"><button class="rond" data-va="${dest}" data-r="1" aria-label="Retour">${ic("caret-left")}</button><h1>${t}</h1></div><div class="nappe"><div class="defile bas">${h}</div></div></div>`;
// Le bouton rouge de tous les balayages : même mot, même icône, partout.
const glisseSup = (a, d) => `<button class="d" data-a="${a}" ${d}>${ic("trash")}<span>Supprimer</span></button>`;
const gr = (...l) => `<div class="gr">${l.join("")}</div>`;
const section = (t, ...l) => `<h3 class="titreg">${t}</h3>${gr(...l)}`;
// Une valeur en mots se lit sous le titre, partout pareil ; un nombre reste au bout de la ligne.
const rg = (i, t, v, a, d = "", p = "") => typeof v === "string" && v ? rg(i, `${t}<small>${v}</small>`, 0, a, d + " deuxl", p) : `<button class="${d}" ${p} ${a.startsWith("@") ? `data-va="${a.slice(1)}"` : `data-a="${a}"`}>${ic(i)}<span>${t}</span>${v ? `<small>${v}</small>` : ""}${ic("caret-right")}</button>`;
// Le « i » n'apparaît que si le titre et la ligne ne suffisent pas ; trois lignes au plus : [icône, mot fort, suite].
const dits = (l, a = "hidden") => `<div class="aide dits" ${a}>${l.map(([i, b, t]) => `<p>${ic(i)}<span><b>${b}</b>${t ? ` ${t}` : ""}</span></p>`).join("")}</div>`;
const INFOS = {
  strict: [["magnifying-glass", "Introuvable", "par mon nom de compte"], ["eye-slash", "Présence,", "saisie et lecture masquées"], ["bell", "Notifications", "sans nom ni message"]],
  cachees: [["eye-slash", "Cachée partout :", "discussions, contacts, appels, carte, catégories"], ["magnifying-glass", "Pour la revoir,", "taper le code dans Rechercher"]],
  secours: [["warning", "Sans l'une des deux,", "personne ne peut rouvrir le compte, nous non plus"]],
};
const pi = (k) => `<span class="info" role="button" tabindex="0" data-a="voir" data-v="${k}" aria-label="En savoir plus">i</span>`;
// Le titre d'une option et son « i », toujours sur la même ligne.
const ti = (t, k) => INFOS[k] ? `<span class="lt">${t}${pi(k)}</span>` : t;
// Haut de fiche commun : photo, nom, nom de compte, trois gestes au plus [icône, mot, attributs].
const joindre = (k) => [["phone!", "Appeler", `data-va="appel" data-q="${k}"`], ["chat-circle-dots!", "Message", `data-va="conversation" data-q="${k}"`], ["video-camera!", "Vidéo", `data-va="appel" data-q="${k}" data-video="1"`]];
const etoile = (k) => CONTACTS.includes(k) ? `<button class="etoile" role="switch" aria-checked="${FAVORIS.has(k)}" data-a="favori" data-k="${k}" aria-label="Favori">${ic("star")}${ic("star!")}</button>` : "";
const hautFiche = (k, { nom = nomc(k) + pastille(k), sous = `@${compte(k)}${JETABLES.has(k) ? ", identité jetable" : ""}`, actes = joindre(k), coin = etoile(k) } = {}) => `<div class="ficha"><span class="cadrea">${avs(k)}</span>${k === "notes" ? "" : astre(k)}<h2>${nom}</h2>${coin}<small>${sous}</small>${actes.length ? `<div class="trio joindre3">${actes.map(([i, t, d]) => `<button ${d}>${ic(i)}${t}</button>`).join("")}</div>` : ""}</div>`;
// Une explication reste fermée tant qu'on ne la demande pas, et se referme seule.
const INFOT = 10000;
const PI = `<button class="info" data-a="voir" aria-label="En savoir plus">i</button>`;
const ouiNon = (t, s, a, p = "", mot = "Supprimer") => `<div class="confirme"><b>${t}</b><small>${s}</small></div><div class="deux"><button data-a="ferme">Annuler</button><button class="p danger" data-a="${a}" ${p}>${mot}</button></div>`;
const gros = (t, a, c = "", p = "") => `<button class="gros ${c}" data-a="${a}" ${p}>${t}</button>`;

// Choix à une valeur : [icône, titre, valeurs, choisi, explication]
const OPT = {
  moments: ["globe-simple", "Visibles par", ["Mes contacts", "Public"], 0],
  demander: ["demande", "Demandes de contact", ["Tout le monde", "Personne"], 0],
  horsc: ["chat-circle-dots", "Messages hors contacts", ["Autorisés", "Contacts uniquement"], 0],
  groupes: ["users-three", "Invitations aux groupes", ["Tout le monde", "Contacts uniquement"], 1],
  horaires: ["moon", "Ne pas déranger", ["Désactivé", "Selon le téléphone", "22 h à 7 h", "23 h à 9 h", "Personnalisé"], 1, [["moon", "Selon le téléphone :", "suit son mode Ne pas déranger"], ["bell-slash", "Ni appel ni son", "pendant ce temps"]]],
  delai: ["clock-countdown", "Verrouillage automatique", ["Immédiat", "Après 15 min", "Après 1 h", "Après 6 h", "Désactivé"], 1],
};
Object.assign(OPT, {
  vie: ["hourglass-medium", "Durée du groupe", VIES.map((v) => v[0]), 0, [["lock-simple", "Choisie maintenant,", "elle ne change plus"], ["hourglass-medium", "À la fin,", "tout s'efface chez tout le monde"]]],
});
// Automatique : clair ou nuit comme le téléphone ; sinon « clair » ou « nuit ».
let themeFixe = "";
OPT.son = ["speaker-high", "Son des messages", ["Navette", "Comète", "Satellite", "Aucun"], 0, [["chats-circle", "Dans la discussion,", "quand les deux personnes y sont"], ["bell-slash", "Jamais", "en mode silencieux ni en sourdine"]]];
OPT.notif = ["bell", "Contenu affiché", ["Nom et message", "Nom uniquement", "Aucun détail"], 1, [["eye", "Nom et message :", "lisibles sur l'écran verrouillé"], ["lock-simple", "Message protégé :", "jamais montré"], ["user", "Une personne", "peut avoir son propre réglage, dans sa fiche"]]];
// Une personne ou un groupe peut avoir son propre choix ; le mode strict passe avant tout.
const HEURES = ["21:30", "06:45"], NOTIFS = {}, nomMontre = (q) => (SW.strict[2] ? 2 : NOTIFS[q] ?? OPT.notif[3]) < 2;
const notifDe = (x, q) => x.muet[q] ? "Aucune" : SW.strict[2] || NOTIFS[q] == null ? "Par défaut" : OPT.notif[2][NOTIFS[q]];
const exNotif1 = (q, t, h) => `<div class="exn" aria-label="Exemple de notification">${nomMontre() ? av(q) : `<span class="av logon"><svg viewBox="0 0 100 100" aria-hidden="true"><path d="${TRACE}"/><circle cx="23.5" cy="78" r="6"/></svg></span>`}<span><b>${nomMontre() ? NOMS[q] : "Shhgone"}</b><small>${OPT.notif[3] ? "Nouveau message" : t}</small></span><time>${h}</time></div>`, exNotif = () => `<div class="exns">${exNotif1("lina", "On se voit à quelle heure ?", "18:01")}</div>`;
const sonne = (x, recu) => { const i = OPT.son[3], h = OPT.horaires[3]; if (x.nom === "conversation" && enLigne && PRESENCE[x.qui]?.[0] === 1 && !x.muet[x.qui] && !(tard && h)) son(OPT.son[2][i], recu); };
// Interrupteur : [icône, titre, allumé, effet allumé, effet éteint].
const SW = {
  ecrit: ["pencil-simple", "Indicateur de saisie", true, "Mes contacts voient quand j'écris", "Caché, pour eux comme pour moi"],
  enligne: ["eye", "Statut en ligne", true, "Mes contacts voient quand je suis là", "Caché, pour eux comme pour moi"],
  vu: ["chat-circle-dots", "Confirmations de lecture", true, "Mes contacts voient que j'ai lu", "Cachées, pour eux comme pour moi"],
  accord: ["check", "Accord avant d'entrer", true, "J'accepte avant d'entrer dans un groupe", "J'entre dès qu'on m'invite"],
  apercu: ["link", "Aperçu des liens", true, "Un lien envoyé montre son titre et son image", "Un lien envoyé montre son adresse seule"],
  ip: ["shield-check", "Masquer l'adresse IP", true, "Personne ne la voit pendant un appel", "Visible par l'autre pendant un appel"],
  demnotif: ["demande", "Nouvelles demandes", true, "Une notification à chaque demande", "Visibles dans l'app, sans notification"],
  sanstrace: ["eye-slash", "Cacher les noms de compte", false, "Visibles par les administrateurs seulement", "Visibles par tous les membres"],
  vibre: ["vibrate", "Vibrations", true, "Le téléphone vibre aux messages et appels", "Le téléphone ne vibre jamais"],
  strict: ["eye-slash", "Mode strict", false, "Introuvable, présence et noms masqués", "Mes réglages s'appliquent"],
  volume: ["speaker-high", "Effacement par volume", false, "5 appuis sur le volume bas effacent tout", "Les boutons de volume n'effacent rien"],
};
const INVITE = ["Chaque membre peut inviter", "Les administrateurs seulement"], ARRIVEE = ["Un administrateur accepte chaque invité", "Un invité entre aussitôt"];
const ligneSw = (b, oui, non, v) => { const s = $("small", b); if (s) s.textContent = v ? oui : non; };
// En mode strict, tout ce qui montre quelque chose de moi est coupé et grisé. Les protections s'allument et restent libres.
const tenu = (k) => (SW.strict[2] && (k in STRICT.opt || STRICT.sw[k] === false) ? "aria-disabled=\"true\" data-a=\"tenue\" class=\"tenu\"" : "");
// Hors de Confidentialité, une option bloquée affiche un bandeau qui mène au réglage.
const bandeauStrict = () => SW.strict[2] ? gr(`<button class="deuxl" data-va="confid">${ic("eye-slash")}<span>Mode strict actif<small>Les options grisées sont verrouillées</small></span>${ic("caret-right")}</button>`) : "";
const rOpt = (k) => { const [i, t, l, n] = OPT[k]; return rg(i, ti(t, k), l[n], "opt").replace("<button", `<button ${tenu(k)} data-o="${k}"`); };
const rSw = (k) => `<button ${tenu(k)} role="switch" aria-checked="${SW[k][2]}" data-a="sw" data-o="${k}">${ic(SW[k][0])}<span>${ti(SW[k][1], k)}<small>${SW[k][SW[k][2] ? 3 : 4]}</small></span><i class="int"></i></button>`;
const STRICT = { opt: { moments: 0, demander: 1, horsc: 1, groupes: 1, notif: 2 }, sw: { ecrit: false, enligne: false, vu: false, apercu: false, ip: true } };
let voixDefaut = "Normale", voixGardee = "Femme", avantStrict = null, videTout = false, horsLigne = false, maille = false;
// Mode sans réseau (maille) : texte, position et « Je vais bien » passent de téléphone en téléphone ; vocal court et photo réduite, seulement vers un contact à portée.
const APORTEE = new Set(["lina"]), loin = (q) => maille && !APORTEE.has(q);
const horsPortee = (x, quoi) => loin(x.qui) && (x.dit(GROUPES[x.qui] ? `Pas de ${quoi} dans un groupe sans réseau` : `${NOMS[x.qui]} n'est pas à portée : pas de ${quoi} par les relais`, 0, 0, "broadcast"), true);
const tuilesMaille = (x) => [["map-pin", "Position", "position"], ["heart", "Je vais bien", "jevaisbien"], ["image", "Photo réduite", "image", loin(x.qui) && (GROUPES[x.qui] ? "Pas de photo dans un groupe sans réseau" : `${NOMS[x.qui]} n'est pas à portée : pas de photo par les relais`)], ["file-pdf", "Document", "", "Un document est trop gros pour passer sans réseau"], ["user-circle-plus", "Contact", "", "Ajouter un contact a besoin du réseau"], GROUPES[x.qui] ? ["chart-bar", "Sondage", "", "Un sondage a besoin du réseau"] : ["shield-check", "Rendez-vous sûr", "", "Le rendez-vous sûr a besoin du réseau"]];
// Deux personnes qui se sont bloquées ne sont jamais ensemble dans un appel (dans la maquette : Lina et Max).
const ENTRE = [["lina", "max"]], fache = (k, l) => l.find((q) => q !== k && ENTRE.some((p) => p.includes(k) && p.includes(q)));
const bloquee = (k) => BLOQUES.some((l) => l[0] === k);
const enumere = (l) => l.length > 1 ? l.slice(0, -1).join(", ") + " et " + l.at(-1) : l[0];
const aTrajet = (k) => typeof TRAJETS !== "undefined" && TRAJETS[k] && PROCHES.get(k)?.[1];
// « C'est bien toi ? » pendant un appel à deux, sans raccrocher : l'écran dit clairement confirmé ou non.
const pastilleVrai = (x) => { const p = x.preuve; return `<button class="cbt ${p ? (p.ok ? "ok" : "ko") : ""}" data-a="code">${ic(p ? (p.ok ? "check-circle!" : "shield-warning") : "user-focus")}${p ? (p.ok ? `Identité vérifiée à ${p.h}` : "Identité pas vérifiée") : `Vérifier que c'est ${NOMS[x.qui]}`}</button>`; };
const preuveAppel = (x, ok) => { const c = x.nom === "appel" && $(".cbt", x.el); if (!c) return; x.preuve = { ok, h: "18:07" }; c.outerHTML = pastilleVrai(x); $(".voixrond>.avs", x.el).outerHTML = avs(x.qui); };
// La marque d'une photo prise à l'instant, en haut de la photo ouverte en grand.
const marqueGrand = (b) => { const m = b && $(".trb.pris", b); return m ? `<p class="prisv">${ic("camera")}Prise à l'instant${m.matches(".mod") ? ", modifiée" : ""}<b>${m.dataset.j === "hier" ? "hier, " : ""}${m.dataset.h}</b></p>` : ""; };

Object.assign(NOMS, { "zoe_m": "Zoé", Zoelie: "Zoélie", "martin_l": "Martin", marie_d: "Marie", marius: "Marius", maman: "Maman" });
Object.assign(TEINTE, { "zoe_m": 40, Zoelie: 290, "martin_l": 230, marie_d: 330, marius: 120, maman: 20 });
const compte = (k) => COMPTE[k] || k;
const CONTACTS = ["awa", "lina", "max", "noe", "sarah"];

// --- morceaux de discussion
// Les messages de l'app ont trois petits traits de chaque côté. Message système ordinaire : une ligne ; important
// (`grave`) : une carte avec la personne, la raison et quoi faire.
// La clé de récupération : huit cases sur deux lignes, montrée ou tapée. Coller remplit tout.
const champCle = `<div class="clef tape">${Array.from({ length: 8 }, (_, i) => `<label><i>${i + 1}</i><input data-s="clef" maxlength="39" aria-label="Groupe ${i + 1} sur 8" autocapitalize="characters" autocomplete="off" spellcheck="false"></label>`).join("")}</div>`;
const sys = (t, b = "", c = "") => `<p class="sys ${c}"><span>${t}</span>${b}</p>`;
// Un événement dans le fil : qui, quoi, et un détail. La couleur dit si c'est bon, à temps ou à surveiller.
const evt = (i, t, d = "", { k, b = "", c = "", h = d.match(/^À (\d\d:\d\d)$/)?.[1] } = {}) => `<div class="sys evt ${c}" role="note"><span class="ev">${k ? av(k) : ""}<i>${ic(i)}</i></span><span class="et"><b>${t}</b>${d && !h ? `<small>${d}</small>` : ""}</span>${h ? `<time>${h}</time>` : ""}${b}<button class="evx" data-a="supevt" aria-label="Effacer cette information">${ic("x")}</button></div>`;
const grave = (k, i, t, d, c = "") => `<div class="sysg ${c}" role="note"><div class="sg">${i === "shield-warning" ? avs(k) : `${av(k)}<i>${ic(i)}</i>`}</div><b>${t}</b><p>${d}</p><button data-a="code">${ic("shield-check")}Vérifier</button></div>`;
const carteC = (k, moi) => `<div class="cartec">${av(k)}<span><b>${NOMS[k]}</b><br>@${compte(k)}</span></div>${moi ? "" : `<button class="dansb" data-a="ajouter" data-k="${k}">Ajouter</button>`}`;
// Une seule fois : le même 1 en pointillé pour vocal, photo, vidéo ou fichier.
const UN = `<svg class="ic un" viewBox="0 0 24 24" aria-hidden="true"><path d="M1.500 12C4 7.200 7.700 4.800 12 4.800S20 7.200 22.500 12C20 16.800 16.300 19.200 12 19.200S4 16.800 1.500 12Z"/><path class="un1" d="M10.2 10 12.600 8.300V15.700"/></svg>`;
// Document : envoi classique, « Télécharger » l'enregistre ; en vue unique, il s'ouvre puis s'efface. Ce qui se reçoit a
// un même dessin : un rond, son icône, au plus une pastille (sur le téléphone, échec, vue unique).
const MARQ = { ok: "Sur ce téléphone", rate: "Échec", une: "Une seule vue" };
const pastf = (p) => `<i class="marq ${p}" role="img" aria-label="${MARQ[p]}"></i>`, rondf = (i, p) => `<span class="rondf"><span>${i}</span>${p ? pastf(p) : ""}</span>`;
const fichier = (n) => { const e = n.split(".").pop().slice(0, 4).toUpperCase(); return `<svg class="feuillef" viewBox="0 0 32 40" aria-hidden="true"><path d="M20 1.5H6A4.5 4.5 0 0 0 1.5 6v28A4.5 4.5 0 0 0 6 38.5h20a4.5 4.5 0 0 0 4.5-4.5V12ZM20 1.5V8a4 4 0 0 0 4 4h6.5"/><text x="16" y="29" text-anchor="middle" style="font-size:${e.length > 3 ? 8.5 : 10.5}px">${e}</text></svg>`; };
// Une photo reçue, ou un document pas encore sur ce téléphone.
const envoieGros = (x, n, t) => { x.ajoute(docu(n, t) + `<button class="dansb" data-a="stopgros">Annuler l'envoi</button>`, "fic"); const m = $$(".fil .b.fic", x.el).pop(), d = $(".docu", m), T = parseFloat(t.replace(",", ".")), t0 = performance.now(); d.classList.add("charge");
  const tic = (v) => { if (!d.isConnected) return; const p = Math.max(0, Math.min(1, (v - t0) / 4200)); m.style.setProperty("--p", p); $("em", d).innerHTML = `<strong>${(p * T).toFixed(1).replace(".", ",")}</strong> sur ${t}`; if (p < 1) return requestAnimationFrame(tic); d.classList.remove("charge"); $("em", d).textContent = "Pas encore téléchargé"; $(".dansb", m).outerHTML = tempo("Annuler l'envoi", "stopgros", Date.now() + GROS_H * 36e5, GROS_H * 3600); }; requestAnimationFrame(tic); };
const telechargeable = (b) => $("[data-a=telecharge]", b) || b.matches(".photo:not(.moi,.prot)") && $(".vue", b) && !$(".unique,.garde", b);
const marqueTel = (b) => { if (b && !$(".garde", b)) b.insertAdjacentHTML("beforeend", `<span class="garde" role="status">${ic("download-simple")}Téléchargée</span>`); };
// Gros fichier (50 Mo et plus) : 2 Go au plus à deux ou dans un groupe de 10 personnes (50 Mo au-delà), un seul en
// attente, gardé GROS_H heures. Effacé 30 s après un téléchargement vérifié ; sinon « Renvoyer » fait un envoi neuf.
const GROS_H = 6;
const docu = (n, t, etat, une, fin) => `<div class="docu ${une ? "une" : ""} ${etat === "rate" ? "rate" : ""}" data-n="${n}" data-t="${t}">${rondf(fichier(n), une ? "une" : MARQ[etat] && etat)}<span><b>${n}</b><br><em>${etat === "rate" ? "Pas téléchargé" : t}</em></span></div>${etat !== "demande" && etat !== "rate" ? "" : fin ? tempo("Télécharger", "telecharge", fin, GROS_H * 3600, "download-simple") : `<button class="dansb" data-a="telecharge">${etat === "rate" ? ic("arrow-clockwise") + "Réessayer" : une ? "Ouvrir" : ic("download-simple") + "Télécharger"}</button>`}`;
// `sur` : membres du groupe ; `duree` : durée du vote, en heures.
const sondage = (q, l, multi, cache, h, sur) => `<div class="sond ${cache ? "cache" : ""}" data-t="${Date.now() + h * 36e5}" data-multi="${multi ? 1 : ""}" data-sur="${sur}" data-v="${l.reduce((a, r) => a + r[1], 0)}"><div class="qs"><b>${q}</b><small>${multi ? "Plusieurs réponses" : "Une seule réponse"}<span class="votes"></span></small></div>${l.map(([o, n, m]) => `<button data-a="vote" data-n="${n}" aria-pressed="${!!m}"><i class="rv">${ic("check")}</i><span>${o}</span><em></em></button>`).join("")}${encore(Date.now() + h * 36e5, cache ? "Résultats dans" : "Encore")}</div>`;
const REPS_MAX = 6, repN = (n) => `<label class="choix1"><i class="rv"></i><input data-s="sond" placeholder="Réponse ${n}" aria-label="Réponse ${n}" maxlength="60" autocomplete="off"><button data-a="moinsrep" aria-label="Retirer cette réponse">${ic("x")}</button></label>`;
// Le vote finit toujours, et jamais après le groupe.
const finsVote = (x) => { const g = GROUPES[x.qui], l = [["1 h", 1], ["1 jour", 24], ["3 jours", 72], ["7 jours", 168]]; return g?.fin ? l.filter(([, h]) => Date.now() + h * 36e5 < g.fin) : l; };
const compteS = (s) => { const b = $$("button", s), v = b.map((x) => +x.dataset.n + (x.getAttribute("aria-pressed") === "true")), t = Math.max(1, +s.dataset.v + b.some((x) => x.getAttribute("aria-pressed") === "true")); b.forEach((x, i) => { x.style.setProperty("--p", v[i] / t); $("em", x).textContent = v[i] || ""; });
  const sur = +s.dataset.sur, ont = +s.dataset.v + b.some((x) => x.getAttribute("aria-pressed") === "true"); $(".votes", s).textContent = `${ont} votant${ont > 1 ? "s" : ""} sur ${sur}`; };

// Une vraie discussion, en accéléré : chaque message arrive, son temps se vide, il s'efface.
const DEMO = [[1, "On se voit à 20 h ?"], [0, "Oui, j'apporte le dessert"], [1, "Le code : 4817"], [0, "Merci, à ce soir !"]];
function demoEfface(x) {
  const f = $(".demo1", x.el); if (!f) return;
  if (fige()) { f.innerHTML = DEMO.map(([m, t]) => bulle(m, t, "18:06")).join(""); return; }
  DEMO.forEach(([m, t], i) => setTimeout(() => { if (!f.isConnected) return; f.insertAdjacentHTML("beforeend", bulle(m, t, "18:06", { r: 5 })); const b = f.lastElementChild; b.classList.add("part"); pose(b); setTimeout(() => x.efface(b), 5000); }, 400 + i * 1300));
  setTimeout(() => demoEfface(x), 11200);
}
const GUIDE = [
  [`<div class="demo1 fil" aria-hidden="true"></div>`, "Ça s'efface", "Une durée par message, puis il s'efface des deux côtés."],
  [`<div class="demo2"><span>Le code : 4817<small>18:06</small><svg aria-hidden="true"><rect pathLength="1"/><rect pathLength="1"/></svg></span></div>`, "Le contour, c'est le temps", "Le contour se vide autour du message. Une fois vide, le message est supprimé des deux téléphones et de nos serveurs."],
  [`<div class="demo3"><span>${ic("phone!")}Appels chiffrés</span><span>${ic("map-pin")}Position partagée au choix</span><span>${UN}Photo à vue unique</span></div>`, "Et bien plus", "Tout est chiffré sur le téléphone. Nos serveurs ne peuvent rien lire ni écouter."]];
const VOIX = [["Utiles", ["Femme", "Homme", "Neutre"]], ["Rigolotes", ["Robot", "Hélium", "Géant", "Écureuil", "Extraterrestre", "Dragon", "Fantôme", "Grotte", "Vieux téléphone", "Talkie-walkie", "Sous l'eau", "Disque rayé"]]];
const poseVoix = (x, v) => { if (x.nom === "appel") { x.voix = v; const c = $(".voixb", x.el); $("em", c).textContent = voixNom(v); c.setAttribute("aria-pressed", v !== "Normale"); return; } voixDefaut = v; $("[data-a=voix] small", x.el).textContent = v === "Normale" ? "Non modifiée" : `Changée : ${v}`; };
const voixNom = (v) => v === "Normale" ? "Voix" : v;
// Plusieurs identités dans la même app : nom, nom de compte, étiquette, non lus, discussions (rien = toutes celles de la démo).
// c : couleur de l'identité, autour de sa photo et sur ses messages non lus.
const IDS = [{ n: "Hugo", p: "hugom", ne: [2024, 3], e: "Perso", nb: 0, t: 0, c: "#2563D9" }, { n: "Hugo Martin", p: "h_martin", ne: [2026, 8], e: "Travail", nb: 4, d: ["max", "club"], t: 120, c: "#0B8457" }, { n: "Vélo à vendre", p: "velo_7k2", nb: 1, c: "#DB4A12", d: ["noe"], t: 240, fin: Date.now() + 5.6 * 864e5, dur: 7 * 864e5 }];
let idc = 0, idpal = -1;
// Pas de jaune d'or : il est réservé aux informations de l'app (--syst).
const IDCOULEURS = [["Bleu", "#2563D9"], ["Vert", "#0B8457"], ["Orange", "#DB4A12"], ["Violet", "#6C4FE0"], ["Framboise", "#B83A80"], ["Turquoise", "#0B7A75"], ["Rouge", "#C62F45"], ["Gris", "#5B6475"]];
// Sur ma photo, barre du bas : non lus des autres identités en ligne (deux au plus), sans les demandes de contact.
const ailleurs = () => IDS.reduce((s, d, j) => s + (j !== idc && !d.hl && d.nb), 0);
const fixesMax = () => confortOn ? 2 : 1, jetMax = () => premium() ? 1 : 0;
// Une jetable dure 7 jours, prolongée une fois (14 jours), puis elle est supprimée (D42-303).
const SEMAINE = 7 * 864e5, PROL_MAX = 1;
// Bloquer une identité bloque toutes celles de la personne, qui le voit.
const BLOQUES = [["karim7", "12 déc."], ["Zoelie", "3 nov."], ["martin_l", "21 oct."]], BLOQUEPAR = new Set(["marius"]); let blocage = "";
// Le tour de la photo d'une identité jetable se vide avec le temps qui lui reste.
const idnb = (d, n = d.nb) => (n ? `<b class="nb" style="--ci:${d.c}">${nbMax(n)}</b>` : "");
const idav = (i, tour, nb) => { const d = IDS[i]; return `<span class="idav" style="--ci:${d.c}"><span style="filter:hue-rotate(${d.t}deg)">${av("moi")}</span>${tour && d.fin ? jeton(Math.max(.02, (d.fin - Date.now()) / d.dur), idreste(d)) : ""}${tour ? idnb(d, nb) : nb && ailleurs() ? `<span class="nbs">${IDS.map((o, j) => (j !== idc && !o.hl ? idnb(o) : "")).join("")}</span>` : ""}</span>`; };
const idreste = (d) => { const h = (d.fin - Date.now()) / 36e5; return h < 24 ? `${Math.max(1, Math.ceil(h))} h` : `${Math.ceil(h / 24)} j`; };
const idsous = (d) => d.calme > Date.now() ? `Silence encore <em data-rebours="${d.calme}">${rebours((d.calme - Date.now()) / 1000)}</em>` : d.fin ? "Jetable" : d.e;
// Deux semaines au plus : la partie pleine est ce qui reste, les cases vides ce qu'on peut encore ajouter.
const semaines = (d) => { const n = d.prol || 0, passe = (n + 1) * SEMAINE - Math.max(0, d.fin - Date.now()); return `<span class="sems" role="img" aria-label="Prolongée ${n} fois sur ${PROL_MAX}">${[0, 1].map((i) => `<i class="${i > n ? "apres" : ""}" style="--r:${i > n ? 0 : Math.max(0, Math.min(1, ((i + 1) * SEMAINE - passe) / SEMAINE)).toFixed(3)}"></i>`).join("")}</span>`; };
const prolonge = (d, i) => { const fini = (d.prol || 0) >= PROL_MAX; return `<div class="prol ${fini ? "fini" : ""}">${semaines(d)}<p><small class="rst vu">Encore ${resteT(d.fin)}${fini ? ", puis supprimée" : ""}</small>${fini ? "" : `<button data-a="idprolonge" data-i="${i}" aria-label="Prolonger de 7 jours">${ic("plus")}7 jours</button>`}</p></div>`; };
// Le temps qui reste, sur son propre fond, au bout de la carte.
// Logo du mode sur la ligne du nom ; une info-bulle le nomme au toucher.
const idmode = (i) => { const [c, t, g] = !IDS[i].hl ? ["", "En ligne", "<u></u>"] : i ? ["off", "Hors ligne", ic("wifi-slash")] : ["calme", "Ne pas déranger", ic("moon")]; return `<button class="mode ${c}" data-a="idmode" aria-label="${t}">${g}</button>`; };
const idacte = (i) => { const [g, t] = IDS[i].hl ? (i ? ["broadcast", "En ligne"] : ["bell", "Arrêter"]) : i ? ["wifi-slash", "Hors ligne"] : ["moon", "Ne pas déranger"]; return `${ic(g)}<span>${t}</span>`; };
// Glisser de droite à gauche découvre les actions, pour une identité comme pour une discussion. Une ligne ouverte à la fois.
const idouvre = (g, on) => { for (const o of $$(".idg", g.parentNode)) { const ici = o === g && on; o.classList.toggle("ouverte", ici); if (!ici && o.matches(".disc")) setTimeout(() => { if (o.isConnected && !o.matches(".ouverte")) o.replaceWith($(".li", o)); }, T3); } };
function glisse(x, e0, g, long) {
  if (e0.target.closest(".ida")) return;
  const k = x.el.offsetWidth / x.el.getBoundingClientRect().width, a = allure(); let p, W, d0, d, y, x0;
  const tient = long && setTimeout(() => { x.glissee = true; idouvre(g(), true); arrete(); }, 420);
  const arrete = suis(e0, (e) => {
    const dx = (e.clientX - e0.clientX) * k, dy = Math.abs(e.clientY - e0.clientY) * k; if (!p && dy > 9 && dy > Math.abs(dx)) { clearTimeout(tient); return arrete(); } if (!p && Math.abs(dx) < 9) return; clearTimeout(tient); clearTimeout(x.appui);
    if (!p) { y = g(); p = y.firstElementChild; W = p.scrollWidth - y.offsetWidth; d0 = parseFloat(getComputedStyle(p).translate) || 0; x0 = dx; p.getAnimations().forEach((n) => n.cancel()); }
    a.note(e.timeStamp, dx); d = d0 + dx - x0; if (d > 0) d = resiste(d, 40); else if (d < -W && !y.matches(".un")) d = -W + resiste(d + W, 60); if (y.matches(".un")) p.lastElementChild.style.width = d < -W ? `${-d - 6}px` : ""; p.style.transition = "none"; p.style.translate = `${d}px 0`;
  }, (e) => {
    clearTimeout(tient); if (!p) return; avale(x); const v = a.v(e.timeStamp);
    // Une seule action : balayée jusqu'au bout, elle se fait ; un peu, son bouton reste à toucher.
    if (y.matches(".un")) { const L = y.offsetWidth; if (-d > L * .55) { p.animate([{ translate: `${d}px 0` }, { translate: `${-L}px 0` }], { duration: 180, easing: "ease-out", fill: "forwards" }).onfinish = () => $(".ida button", y).click(); return; } p.lastElementChild.style.width = ""; }
    const on = d + portee(v) < -W / 2, but = on ? -W : 0;
    idouvre(y, on); p.style.translate = ""; const o = elan(but - d, but < d ? -v : v, Math.abs(v) > 300 ? .8 : 1); p.animate([{ translate: `${d}px 0` }, { translate: `${but}px 0` }], o).onfinish = () => (p.style.transition = "");
  });
}
const glisseId = (x, e) => { const g = e.target.closest(".idg"); if (g) glisse(x, e, () => g, true); };
// Contact : glisser à droite écrit, à gauche appelle, au-delà d'un seuil.
function glisseContact(x, l, e0) {
  const k = x.el.offsetWidth / x.el.getBoundingClientRect().width, a = allure(); let g, d = 0;
  const arrete = suis(e0, (e) => {
    const dx = (e.clientX - e0.clientX) * k, dy = Math.abs(e.clientY - e0.clientY) * k;
    if (!g) { if (dy > 9 && dy > Math.abs(dx)) return arrete(); if (Math.abs(dx) < 9) return; clearTimeout(x.appui); g = document.createElement("div"); g.className = "glc"; g.innerHTML = `<i>${ic("chat-circle-dots!")}Écrire</i><i>${ic("phone!")}Appeler</i>`; l.before(g); g.append(l); }
    a.note(e.timeStamp, dx); d = Math.abs(dx) > 120 ? Math.sign(dx) * (120 + resiste(Math.abs(dx) - 120, 60)) : dx; l.style.translate = `${d}px 0`; g.dataset.sens = d > 0 ? "ecrire" : "appeler"; g.classList.toggle("assez", Math.abs(d) > 84);
  }, (e) => {
    if (!g) return; avale(x); const oui = e.type === "pointerup" && Math.abs(d) > 84, q = l.dataset.q; l.style.translate = "";
    if (oui) return x.va(d > 0 ? "conversation" : "appel", { qui: q });
    l.animate([{ translate: `${d}px 0` }, { translate: "0 0" }], elan(d, -a.v(e.timeStamp))).onfinish = () => g.isConnected && g.replaceWith(l);
  });
}
const APPELSOTES = new Set();
const glisseAppel = (x, l, e) => glisse(x, e, () => {
  if (l.closest(".idg")) return l.closest(".idg");
  const g = document.createElement("div"); g.className = "idg disc un"; g.innerHTML = `<div class="idp"><div class="ida">${glisseSup("supappel", `data-h="${l.dataset.h}"`)}</div></div>`;
  l.before(g); g.firstElementChild.prepend(l); return g;
});
function glisseLigne(x, l, e) {
  glisse(x, e, () => {
    if (l.closest(".idg")) return l.closest(".idg");
    const g = document.createElement("div"), k = l.dataset.q, rendu = archives.has(k); g.className = "idg disc";
    g.innerHTML = `<div class="idp"><div class="ida"><button data-a="nettdisc" data-k="${k}">${ic("broom")}<span>Nettoyer</span></button>${caches.has(k) ? `<button data-a="decache" data-k="${k}">${ic("eye")}<span>Ne plus cacher</span></button>` : `<button data-a="archive" data-k="${k}">${ic(rendu ? "arrow-u-up-left" : "archive")}<span>${rendu ? "Désarchiver" : "Archiver"}</span></button>`}${GROUPES[k] ? `<button class="d" data-a="quitterdisc" data-k="${k}">${ic("sign-out")}<span>Quitter</span></button>` : glisseSup("supdisc", `data-k="${k}"`)}</div></div>`;
    l.before(g); g.firstElementChild.prepend(l); return g;
  });
}
// On ne propose de créer que s'il reste une place.
const idplace = () => { const j = IDS.filter((d) => d.fin).length, l = [j < jetMax() && `<button data-a="idneuve" data-j="1">Nouvelle jetable</button>`, IDS.length - j < fixesMax() && `<button class="p" data-a="idneuve">Nouvelle fixe</button>`].filter(Boolean); return l.length ? `<div class="deux" style="grid-template-columns:repeat(${l.length},1fr)">${l.join("")}</div>` : ""; };
const VMOD = `<span class="tard">${ic("user-sound")}Voix modifiée</span>`;
const alerteCompte = (x, m) => { VERIF.delete("lina"); PERDU.add("lina"); OSES.delete("lina"); x.va("conversation", { qui: "lina" }); dejaDit(x); poseSys(x, m); };
let confortOn = true, confortFin = false, offreSuite = null, pcible = 0, pbout = 0;
const persoAn = () => { const n = PERSO.moi.n, l = lettresDe(nomMoi), g = n?.m ?? 0, rond = (i) => `<i style="background:${TEINTES[i]?.[1] || "var(--encre)"}"></i>`;
  return `${seg(["Une couleur", "Dégradé", "Par lettre"], g, "pgenre")}${g ? `<div class="bouts ${g === 2 ? "lettres" : ""}" role="radiogroup" aria-label="${g === 1 ? "Bout du dégradé" : "Lettre"}">${(g === 1 ? ["Début", "Fin"] : l).map((t, i) => `<button role="radio" aria-checked="${pbout === i}" data-a="pbout" data-i="${i}">${rond(n.c[i])}${esc(t)}</button>`).join("")}</div>` : ""}`; };
const perso = () => { const P = PERSO.moi, choisi = [P.p, P.n && P.n.c[P.n.m ? pbout : 0], P.f][pcible], une = (i, n, s) => `<button role="radio" aria-checked="${(choisi ?? null) === i}" data-a="pcoul" data-i="${i ?? ""}" aria-label="${n}"><i ${s}></i></button>`;
  return `<div class="montre">${nomc("moi", nomMoi)}${pastille("moi")}</div>${seg(["Pastille", "Nom", "Fond"], pcible, "pcible")}<div class="nuances" role="radiogroup" aria-label="Couleur">${une(null, "Aucune", 'class="aucune"')}${TEINTES.slice(0, pcible ? 11 : 10).map(([n, c], i) => une(i, n, `style="background:${c}"`)).join("")}</div>${pcible === 1 ? persoAn() : ""}`; };
// Une fois abonné, chaque avantage mène à sa fonction ; sans lien, une courte phrase dit où il se trouve.
const MONCONFORT = [["users", "Mes identités", "", "identites"], ["user-sound", "Ma voix", "Appels, vocaux et vidéos", "voixconfort"], ["palette", "Thèmes et couleurs", "Tous", "@apparence"], ["clock-countdown", "Envoi programmé", "Appui long sur le bouton d'envoi", "voircon"], ["translate", "Traduire", "Sous chaque message reçu", "voircon"]];
// L'app s'arrête là : une raison, un seul bouton.
const arret = (i, t, s, b, l = [], c = "") => `<div class="ecran guidee arret ${c}"><button class="passer" data-va="reglages">Quitter l'essai</button><div class="arrm">${i[0] === "<" ? `<div class="enteteb">${i}<b>${t}</b><p>${s}</p></div>` : entete(i, t, s, c)}${l.length ? `<dl class="gr faits">${l.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>` : ""}</div>${b}</div>`;
// Le haut d'une page de réglages : son état en un coup d'œil. Le contour dit le temps, comme partout dans l'app.
const entete = (i, t, d, c = "", p = 1) => `<div class="enteteb ${c}"><span style="--p:${p}"><svg aria-hidden="true"><rect pathLength="1"/><rect pathLength="1"/></svg>${ic(i)}</span><b>${t}</b>${d && `<p>${d}</p>`}</div>`;
// Chaque moyen d'être trouvable se coupe ici seulement : [réglage, valeur « ouvert », icône, titre, ouvert, coupé].
let lienPerso = 0;
const MOYENS = [["demander", 0, "user-focus", "Recherche par nom de compte", () => `Tout le monde peut me trouver avec @${COMPTE.moi}`, "Personne ne me trouve avec mon nom"], ["horsc", 0, "users-three", "Messages des membres de mes groupes", () => "Un membre d'un même groupe peut m'écrire directement", "Il doit d'abord m'envoyer une demande"], ["moments", 1, "globe-simple", "Nouveaux Moments", () => "Tout le monde peut les voir", "Mes contacts uniquement"]];
const ouverts = () => MOYENS.filter(([k, v]) => OPT[k][3] === v).length + (lienPerso > Date.now());
const moyensDits = () => { const n = ouverts(); return n ? `Par ${n} moyen${n > 1 ? "s" : ""}` : "Uniquement par mon QR code"; };
const trouvables = () => { const l = lienPerso > Date.now(); return gr(...MOYENS.map(([k, v, i, t, oui, non]) => `<button role="switch" aria-checked="${OPT[k][3] === v}" ${tenu(k) || `data-a="moyen" data-o="${k}"`}>${ic(i)}<span>${t}<small>${OPT[k][3] === v ? oui() : non}</small></span><i class="int"></i></button>`), inter("link", `Mon lien<small>${l ? `Une personne peut m'ajouter, encore ${resteT(lienPerso)}` : "Personne ne peut m'ajouter par un lien"}</small>`, "moyenlien", l)) + gr(rg("qr-code", "Mon QR code", "Renouvelé chaque minute", "@profil", "", 'data-dou="trouvable"')); };
// Qui voit ma position : chaque partage à deux, permanent ou pour un temps, s'arrête ici.
const voientMoi = () => vus(new Set([...COURTS.keys(), ...voitMoi()]));
const quiPosition = () => section("Qui voit ma position", ...(voientMoi().length ? voientMoi().map((k) => `<div class="posv">${av(k)}<span>${NOMS[k]}<small>${COURTS.has(k) ? `Encore <em data-rebours="${COURTS.get(k).l.dataset.fin}">${rebours((COURTS.get(k).l.dataset.fin - Date.now()) / 1000)}</em>` : VEILLEURS.has(k) ? "Jusqu'à la fin du rendez-vous sûr" : "Jusqu'à l'arrêt"}</small></span><button data-a="posfin" data-k="${k}" aria-label="Ne plus partager ma position avec ${NOMS[k]}">Arrêter</button></div>`) : [`<div>${ic("map-pin")}<span>Personne</span></div>`]));
// Deux offres (D42-280) : Premium reprend Confort ; le tableau compare les trois.
let offre = 1; const premium = () => confortOn && offre === 1;
const OFFRES = [
  { n: "Confort", p: "3,50 €", c: "#4A37B4", d: "L'app à sa façon", l: [["palette", "Tous les thèmes de l'app"], ["user-circle-plus", "Un deuxième profil"], ["translate", "Traduire les messages"]] },
  { n: "Premium", p: "5,50 €", c: "#086B6B", d: "Tout Confort, et plus encore", l: [["user-sound", "Modifier sa voix"], ["timer", "Une identité jetable"], ["palette", "Créer ses thèmes"]] }];
// En escalier : d'abord ce que chacun a, puis ce qu'ajoute Confort, puis Premium.
const COMPARE = [["Messages, appels", 1, 1, 1], ["Groupes, carte", 1, 1, 1], ["Espace en ligne", "5 Go", "5 Go", "5 Go"], ["Thèmes", "3", "Tous", "Tous"], ["Moments", "3 j", "7 j", "15 j"], ["Nom de compte", "1 / an", "1 / mois", "1 / mois"], ["Deuxième profil", 0, 1, 1], ["Nom en couleurs", 0, 1, 1], ["Traduction", 0, 1, 1], ["Envoi programmé", 0, 1, 1], ["Modifier sa voix", 0, 0, 1], ["Identité jetable", 0, 0, 1], ["Créer ses thèmes", 0, 0, 1]];
// Après la fin d'un abonnement : ce qui reste, ce qui revient au modèle gratuit, ce qui attend.
const apres = () => { const o = OFFRES[offre], p = offre === 1; return `<div class="stop o${offre}"><div class="stoph">${LOGO}<b>Après le 25 janvier</b><div class="stopj" aria-hidden="true"><i></i></div><p><span>${o.n} jusque-là</span><span>Gratuit ensuite</span></p></div></div>${gr(...[
  ["check-circle", "Rien n'est effacé", "Messages, contacts et réglages restent"],
  ["users", "Deuxième profil", "Lire et répondre. Ni contact ni Moment nouveaux"],
  p && ["timer", "Identité jetable", "Va jusqu'à sa fin, sans prolongation"],
  ["palette", p ? "Couleurs, thèmes et voix" : "Couleurs et thèmes", p ? "Ceux du gratuit. Mon thème est gardé pour un retour" : "Ceux du gratuit"],
].filter(Boolean).map(([i, t, s]) => `<div class="apres">${ic(i)}<span>${t}<small>${s}</small></span></div>`))}`; };
const carteOffre = (o, i) => `<button class="ofr o${i}" role="radio" aria-checked="${i === offre}" data-a="offre" data-i="${i}">${LOGO}<b>${o.n}</b><span class="ofd">${o.d}</span><strong>${o.p}<small>par mois</small></strong><span class="ofl">${o.l.map(([g, t]) => `<span>${ic(g)}${t}</span>`).join("")}</span></button>`;
const compare = () => `<div class="cmp" role="table" aria-label="Comparer les offres"><div role="row"><span></span>${["Gratuit", ...OFFRES.map((o) => o.n)].map((t) => `<b role="columnheader">${t}</b>`).join("")}</div>${COMPARE.map(([t, ...l], r) => `<div role="row"><span role="rowheader">${t}</span>${l.map((v, c) => `<em role="cell" class="${v ? "a" : ""} ${v && !COMPARE[r + 1]?.[c + 1] ? "bas" : ""}">${v === 1 ? ic("check") + '<span class="lu-seul">Oui</span>' : v || '<i aria-label="Non"></i>'}</em>`).join("")}</div>`).join("")}</div>`;
// La carte au milieu est l'offre choisie : le bouton et la colonne du tableau la suivent.
const glisseOffre = (f) => { const i = f.scrollLeft > (f.scrollWidth - f.clientWidth) / 2 ? 1 : 0, e = f.closest(".ecran"); if (i === offre) return; offre = i; $$(".ofr", f).forEach((b, j) => b.setAttribute("aria-checked", j === i)); e.dataset.o = i; $(".achat .gros", e).textContent = `Choisir ${OFFRES[i].n}`; };
// --- écrans
Object.assign(ECRANS, {
  reglages: () => `<div class="ecran"><h1 class="vhid">Réglages</h1><div class="nappe"><div class="defile bas">${gr(`<button data-va="profil" data-dou="reglages">${av("moi")}<span><b class="nommoi"></b>${pastille("moi")}<br><small>@${COMPTE.moi}</small></span>${ic("qr-code")}${ic("caret-right")}</button>`, rg("users", "Mes identités", IDS.length, "identites"))}${gr(rg("etincelle", "Avantages", confortOn ? OFFRES[offre].n : "Confort et Premium", "@confort"))}
    ${section("Protection", rg("shield-check", "Confidentialité", SW.strict[2] ? "Strict" : "", "@confid"), rg("bell", "Notifications", "", "@notifs"), rg("user-focus", "Verrouillage", OPT.delai[2][OPT.delai[3]], "@verrou"), rg("user-sound", "Ma voix", voixDefaut === "Normale" ? "Non modifiée" : `Changée : ${voixDefaut}`, premium() ? "voix" : "@confort"))}
    ${section("Apparence", inter("sun", `Thème automatique<small>${themeFixe ? "Je choisis clair ou nuit" : "Clair ou nuit, comme le téléphone"}</small>`, "themeauto", !themeFixe) + (themeFixe ? inter("moon", `Thème nuit<small>${nuitOn() ? "Fond sombre" : "Fond clair"}</small>`, "themenuit", nuitOn()) : ""), rg("palette", "Couleurs", THEMES[themeApp].n, "@apparence"))}
    ${section("Compte", rg("user-circle-plus", "Mes données", "", "mesdonnees"), rg("info", "À propos", "", "@apropos"), rg("sign-out", "Se déconnecter", "", "deconnecte"))}
    <button class="signe" data-va="ouverture" aria-label="Revoir l'ouverture">${LOGO}Shhgone 1.0</button></div></div></div>`,
  // Une fois l'offre prise : plus aucun prix, ce qu'elle permet, et comment l'arrêter.
  confort: () => { if (confortOn) { const o = OFFRES[offre], p = premium(), fin = confortFin || offreSuite !== null; return page("Avantages", `<div class="ofh2 o${offre} ${confortFin ? "fin" : ""}">${LOGO}<span><b>${o.n}</b><small>${fin ? "Fin le" : "Renouvelé le"} 25 janvier</small></span>${confortFin ? `<button data-a="confortreprend">Reprendre</button>` : ""}</div><div class="perso">${perso()}</div>${gr(...MONCONFORT.filter(([, , , a]) => p || a !== "voixconfort").map(([i, t, s, a]) => rg(i, t, a === "identites" ? p ? "Deux profils, une jetable" : "Deux profils" : a === "@apparence" && p ? "Tous, et les siens" : s, a)))}${gr(offreSuite === null ? rg("arrows-clockwise", `Passer à ${OFFRES[1 - offre].n}`, "", "autreoffre") : rg("arrows-clockwise", `Garder ${o.n}`, "Confort commence le 25 janvier", "offregarde"), rg("scales", "Comparer les offres", "", "comparer"), confortFin ? rg("calendar-dots", "Après le 25 janvier", "", "confortapres") : rg("x-circle", `Arrêter ${o.n}`, "", "confortstop"))}`); }
    offre = 0; return page("Avantages", `<div class="offres" role="radiogroup" aria-label="Offre" onscroll="glisseOffre(this)">${OFFRES.map(carteOffre).join("")}</div><p class="ofpts" aria-hidden="true"><i></i><i></i></p><div class="achat">${gros("Choisir Confort", "confortoui")}<small>Sans engagement. Ce qui protège reste gratuit.</small></div>${compare()}`).replace('class="ecran"', 'class="ecran" data-o="0"'); },
  apropos: () => page("À propos", `<div class="enteteb sigle"><span>${LOGO}</span><b>Shhgone</b><p>Version 1.0</p></div>` + gr(rg("info", "Conditions", "", "conditions"), rg("eye-slash", "Données visibles par le serveur", "", "voyons"), rg("export", "Open source", "", "codeouvert"), rg("file", "Licences", "", "licences"), `<a class="deuxl" href="mailto:contact@shhgone.com">${ic("chat-text")}<span>Nous écrire<small>contact@shhgone.com</small></span>${ic("caret-right")}</a>`)),
  ancienne: () => arret(`<canvas class="majs" aria-hidden="true"></canvas><span class="vers"><s>1.0</s>${ic("caret-right")}<em>1.1</em></span>`, "Mise à jour nécessaire", "Une faille est corrigée. Les messages sont gardés.", gros("Mettre à jour", "rienici"), [], "maj"),
  suspendu: () => arret(`<div class="qui4">${av("moi")}<i>${ic("prohibit")}</i></div><h2>${esc(nomMoi)}</h2><small>@${COMPTE.moi}</small>`, "Compte bloqué", "Plus aucun message ni appel.", gros("Contester", "contester") + gros("Utiliser un autre compte", "deconnecteoui", "vide2"), [["Motif", "Arnaque"], ["Décidé par", "Une personne de Shhgone"], ["Suppression", "31 janvier"]], "bloc4"),
  // Le site, réduit à une page de secours quand on n'a plus son téléphone.
  secours: () => page("Secours", `${entete("device-mobile", "Téléphone perdu ou volé", "Retirer ce téléphone du compte, ou supprimer le compte, depuis le site.")}<h3 class="titreg">Se connecter${pi("secours")}</h3>${gr(rg("user-focus", "Avec ma passkey", "", "secoursok"), rg("key", "Avec ma clé de récupération", "", "secoursle"))}`),
  secours2: () => page("Secours", entete("shield-check", "@" + COMPTE.moi, "Connecté depuis ce navigateur") + section("Mon téléphone", `<button data-a="secoursfait" data-t="Déconnecter ce téléphone ?" data-d="Il est retiré du compte immédiatement. Les contacts voient que le compte a été récupéré." data-o="Déconnecter">${ic("device-mobile")}<span>Déconnecter l'iPhone</span>${ic("caret-right")}</button>`) + section("Mon compte", `<button class="d" data-a="secoursfait" data-t="Supprimer le compte ?" data-d="Nom, contacts et discussions sont effacés définitivement." data-o="Supprimer">${ic("trash")}<span>Supprimer mon compte</span>${ic("caret-right")}</button>`), "secours"),
  // Premier lancement : trois écrans courts, chacun montre un geste de l'app. « Passer » sort tout de suite.
  guide: (x) => { const p = x.pas || 0, [d, t, s] = GUIDE[p]; return `<div class="ecran guidee"><button class="passer" data-a="guidefin">Passer</button><div class="scene3">${d}</div><h1>${t}</h1><p>${s}</p><div class="pas3">${GUIDE.map((_, i) => `<span ${i === p ? 'class="ici3"' : ""}></span>`).join("")}</div>${gros(p < GUIDE.length - 1 ? "Continuer" : "C'est parti", "guidesuite")}</div>`; },
  bloques: () => page("Bloqués", BLOQUES.length ? `<div class="enteteb blqh"><p class="rangb">${BLOQUES.slice(0, 5).map(([k]) => av(k)).join("")}<i>${ic("prohibit")}</i></p><b>${BLOQUES.length} personne${BLOQUES.length > 1 ? "s bloquées" : " bloquée"}</b><p>Aucun message, aucun appel, compte introuvable, avec toutes leurs identités.</p></div><div class="idl blq">${BLOQUES.map(([k, d]) => `<div class="idr"><span class="li">${av(k)}<span class="m"><b>${NOMS[k]}</b><span>@${compte(k)}</span><span>Depuis le ${d}</span></span></span><button class="idd" data-a="debloque" data-k="${k}">Débloquer</button></div>`).join("")}</div>` : entete("shield-check", "Aucune personne bloquée", "Une personne se bloque depuis sa fiche."), "confid"),
  confid: () => page("Confidentialité", gr(rg("magnifying-glass", "Suis-je trouvable ?", moyensDits(), "@trouvable")) + gr(rSw("strict")) + quiPosition() + section("Groupes", rOpt("groupes"), rSw("accord")) + section("Présence", rSw("enligne"), rSw("ecrit"), rSw("vu")) + section("Liens et appels", rSw("apercu"), rSw("ip")) + section("Blocage", rg("prohibit", "Personnes bloquées", BLOQUES.length || "", "@bloques"))),
  trouvable: () => page("Suis-je trouvable ?", bandeauStrict() + trouvables(), "confid"),
  notifs: () => page("Notifications", bandeauStrict() + exNotif() + section("Affichage", rOpt("notif"), rSw("demnotif")) + section("Sons et vibrations", rOpt("son"), rSw("vibre"), rOpt("horaires"))),
  verrou: () => page("Verrouillage", entete("lock-simple!", OPT.delai[3] === 4 ? "Verrouillage désactivé" : OPT.delai[3] ? `Verrouillée ${OPT.delai[2][OPT.delai[3]].toLowerCase()}` : "Verrouillée dès la sortie", OPT.delai[3] === 4 ? "Toute personne qui tient le téléphone peut lire les discussions." : "Face ID, empreinte ou code du téléphone à l'ouverture de l'application.", OPT.delai[3] === 4 ? "grave" : "", [0, .25, .5, .8, 1][OPT.delai[3]]) + section("Application", rOpt("delai")) + section("Discussions verrouillées", rOpt("verdisc")) + section("Discussions cachées", rg("eye-slash", ti("Code secret", "cachees"), codePrive ? "Défini" : "Non défini", "codeprive"))),
  // Le compte est derrière Face ID, même téléphone ouvert.
  compte: () => page("Mes données", section("Mon compte", rg("user-focus", "Nom de compte", "@" + COMPTE.moi, "changenom"), rg("device-mobile", "Changer de téléphone", "", "nouvtel"), rg("key", "Afficher ma clé", "", "voircle"), rg("arrows-clockwise", "Remplacer ma clé", "", "nouvcle")) + section("Urgence", rg("trash", ti("Tout effacer", "tout"), "", "toutsur", "d"), rSw("volume")) + section("Suppression", rg("trash", ti("Supprimer mon compte", "suppr"), "", "supprcompte", "d"))),
  groupe: (x) => {
    const g = GROUPES[x.qui], adm = g.a.includes("moi"), t = g.canal ? "canal" : "groupe", fige1 = adm ? "" : "disabled", peut = adm || g.inv;
    const quitte = ["sign-out", "Quitter", `data-a="quitter"`], invite = ["plus", "Inviter", `data-a="ajoutm" ${peut ? "" : `aria-disabled="true"`}`];
    return page(g.canal ? "Canal" : "Groupe", `${hautFiche(x.qui, { nom: adm ? `<label class="nomg"><input data-s="nomgroupe" value="${NOMS[x.qui]}" aria-label="Nom du ${t}" maxlength="40">${ic("pencil-simple")}</label>` : NOMS[x.qui], sous: `${g.m.length} membres${g.fin ? `, encore ${resteT(g.fin)}` : ""}`, coin: "", actes: adm ? [invite, ["link", "Lien", `data-a="liengroupe"`], quitte] : [invite, quitte] })}
    ${adm && g.d.length ? gr(`<button class="entr" data-va="entrees">${ic("demande")}<span>Demandes d'entrée</span><em class="nb">${g.d.length}</em>${ic("caret-right")}</button>`) : ""}${g.canal && !adm ? "" : choixDuree(x)}${gr(rg("bell", "Notifications", notifDe(x, x.qui), "notifde"))}
    ${section(adm ? `Pour tout le ${t}` : "Choisi par les administrateurs", rg("palette", "Thème", x.themes[x.qui] ? esc(THEMES[x.themes[x.qui]].n) : "Par défaut", "themes", "", fige1), inter("demande", `Invitations par les membres<small>${INVITE[+!g.inv]}</small>`, "grinv", g.inv, fige1), inter("check", `Accepter chaque arrivée<small>${ARRIVEE[+(g.acc === false)]}</small>`, "gracc", g.acc !== false, fige1))}
    ${g.canal && !adm ? "" : `<h3 class="titreg">Membres</h3><div class="gr">${g.m.map((k) => k === "moi" ? `<button disabled>${av(k)}<span>Vous</span>${g.a.includes(k) ? "<small>Administrateur</small>" : ""}</button>` : `<div class="vuq" data-k="${k}" onpointerdown="tireMembre(event, this)"><span class="vua dr">Écrire${ic("chat-circle-dots!")}</span><div class="vuf"><button class="vup" data-a="membre" data-k="${k}">${CONTACTS.includes(k) ? avs(k) : av(k)}<span>${NOMS[k]}</span>${g.a.includes(k) ? "<small>Administrateur</small>" : ""}${ic("caret-right")}</button></div></div>`).join("")}${(g.i || []).map((k) => `<button disabled>${av(k)}<span>${NOMS[k]}</span><small>Invitation envoyée</small></button>`).join("")}</div>`}`, "conversation");
  },
  // Qui demande à entrer, par le lien ou par un membre. Toucher ouvre sa fiche.
  entrees: (x) => { const g = GROUPES[x.qui]; return page("Demandes", g.d.length ? `<h3 class="titreg">${NOMS[x.qui]}${g.d.length > 1 ? `<button data-a="toutaccepter">Tout accepter</button>` : ""}</h3><div class="gr">${g.d.map(([k, note]) => `<div class="dem" data-k="${k}"><button class="p" data-a="demgroupe" data-k="${k}">${av(k)}<span class="m"><b>${NOMS[k]}<small>@${compte(k)}</small></b><span><span>${note}</span></span></span></button><button class="rond oui" data-a="entre" aria-label="Accepter ${NOMS[k]}">${ic("check")}</button><button class="rond non" data-a="entrepas" aria-label="Refuser ${NOMS[k]}">${ic("x")}</button></div>`).join("")}</div>` : vide("demande", "Aucune demande", "Les personnes qui ouvrent le lien arrivent ici.", "Partager le lien", 'data-a="liengroupe"'), "groupe"); },
  // L'image du groupe se compose sous les yeux : on touche les personnes, elles y entrent.
  nvgroupe: (x) => { const t = x.canal ? "canal" : "groupe"; return page("Nouveau " + t, `<div class="nvt"><span class="nvav">${nvImage(x, [])}</span><input data-s="nvnom" placeholder="Nom du ${t}" aria-label="Nom du ${t}" maxlength="40"></div><h3 class="titreg">Qui ?</h3><div class="nvqui" role="group" aria-label="Membres">${CONTACTS.filter((k) => !partis.has(k) && !caches.has(k)).map((k) => `<button role="checkbox" aria-checked="false" data-a="coche1" data-k="${k}">${av(k)}<i class="rad">${ic("check")}</i><span>${NOMS[k]}</span></button>`).join("")}</div>${gr(rOpt("vie").replace("Durée du groupe", "Durée du " + t), rSw("sanstrace"))}<div class="basfixe">${gros("Créer le " + t, "creegroupe", "", "disabled")}</div>`, "discussions"); },
  entrant: (x) => `<div class="ecran appel entrant">${x.verr ? `<p class="heurev">${ic("lock-simple!")}18:06</p>` : ""}<h1>${x.verr && !nomMontre("lina") ? "Appel Shhgone" : NOMS.lina}</h1><p class="chrono">Appel vocal</p><div class="voixrond"><canvas aria-hidden="true"></canvas>${x.verr && !nomMontre("lina") ? `<span class="av anonyme">${ic("phone-incoming")}</span>` : avs("lina")}</div><div class="touches verre duo"><button class="ok" data-va="appel" data-q="lina"><span>${ic("phone!")}</span>Accepter</button><button class="ko" data-va="discussions" data-r="1"><span>${ic("phone-x!")}</span>Refuser</button></div></div>`,
  dehors: () => `<div class="ecran verrouille dehors"><div class="fausses">${"<i></i>".repeat(20)}</div><button class="sortir" data-va="reglages">Quitter l'essai</button></div>`,
  verrouille: () => `<div class="ecran verrouille"><button class="partout" data-a="coup" aria-label="Taper vite plusieurs fois"></button><p>vendredi 25 décembre</p><h1>18:06</h1><span class="aidev">5 appuis rapides sur le volume bas<br>Pour l'essai, toucher vite l'écran</span><button class="sortir" data-va="reglages">Quitter l'essai</button></div>`,
  pave: (x) => `<div class="ecran pave"><h1>${x.code.t}</h1><div class="points">${"<i></i>".repeat(4)}</div><div class="touchesc">${[1, 2, 3, 4, 5, 6, 7, 8, 9, "", 0, "x"].map((n) => n === "" ? "<span></span>" : `<button class="verre" data-a="chiffre" data-n="${n}" aria-label="${n === "x" ? "Effacer" : n}">${n === "x" ? ic("backspace") : n}</button>`).join("")}</div>${x.code.annule ? gros("Annuler", "codeannule", "vide") : ""}</div>`,
});

// --- actions
// Tirer un membre vers la gauche lui écrit.
const tireMembre = (e, r) => { const x = apps.find((a) => a.el.contains(r)); tireLigne(x, r, e, { d: () => ACT.ouvre(x, r) }); };
const nomPersonne = (k) => hautFiche(k, { actes: [], coin: "" });
const mots = (id, t = "") => `<div class="mots"><textarea data-s="mots" id="${id}" maxlength="200" rows="3" placeholder="Présentez-vous" aria-label="Votre message">${t}</textarea><small>${t.length}/200</small></div>`;
// Un lien prêt dès l'ouverture : 24 h, une seule personne.
const hasard = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (v) => "abcdefghjkmnpqrstuvwxyz23456789"[v % 31]).join("");
const LIENS_MAX = 20, UNEFOIS = "Une seule utilisation<i></i>7 jours";
const ligneLien = (l) => `<div class="lient" data-c="${l.code}"><label><input data-s="nomlien" value="${esc(l.n)}" placeholder="Lien ${l.r}" aria-label="Nom du lien" maxlength="40" autocomplete="off" enterkeyhint="done">${ic("pencil-simple")}<small>Encore ${l.v ? "30" : "7"} jours</small></label><button data-a="liencopie" aria-label="Copier le lien">${ic("copy")}</button><button data-a="lienpart" aria-label="Partager le lien">${ic("export")}</button><button class="d" data-a="liensup" aria-label="Supprimer le lien">${ic("trash")}</button></div>`;
const champLien = (g) => { const l = `shhgone.com/${g ? "g" : "i"}#${g || hasard(22)}`; return `<div class="lienc"><span>${l}</span><button data-a="copielien" aria-label="Copier le lien">${ic("copy")}</button></div>${gros(ic("export") + "Partager", "partage")}`; };
const nvImage = (x, l) => l.length ? l.slice(0, 3).map((k) => av(k)).join("") : `<span class="av vide">${ic(x.canal ? "megaphone-simple" : "users-three")}</span>`;
// Langues des modèles de traduction de Firefox ; leurs noms viennent du téléphone.
const NOMLANGUE = new Intl.DisplayNames("fr", { type: "language" }), LANGUES = "af ar be bg bn bs ca cs da de el en es et eu fa fi fr gl gu he hi hr hu id is it ja kn ko lt lv ml mr ms nl no pl pt ro ru sk sl sq sr sv ta te th tl tr ug uk ur vi zh zh-Hant".split(" ").map((c) => [c, NOMLANGUE.of(c)]).map(([c, n]) => [c, n[0].toUpperCase() + n.slice(1)]).sort((a, b) => a[1].localeCompare(b[1], "fr"));
const SUR_TEL = new Set(["fr", "en"]), chezElle = (c) => { const n = new Intl.DisplayNames(c, { type: "language" }).of(c); return n[0].toLocaleUpperCase(c) + n.slice(1); };
const SANS_NOM = (c, n) => chezElle(c) === n || (c !== "en" && chezElle(c) === new Intl.DisplayNames("en", { type: "language" }).of(c));
const ligneLangue = (x, [c, n]) => `<button role="radio" aria-checked="${x.lang[x.sens] === c}" data-a="langue" data-c="${c}"><span>${n}${SANS_NOM(c, n) ? "" : `<small lang="${c}">${chezElle(c)}</small>`}</span>${x.lang[x.sens] === c ? ic("check") : SUR_TEL.has(c) ? "" : ic("download-simple")}</button>`;
const listeLangues = (x) => { const q = ($("[data-s=langue]", x.el)?.value || "").trim().toLowerCase(), l = LANGUES.filter(([c, n]) => n.toLowerCase().startsWith(q) || chezElle(c).toLowerCase().startsWith(q)), la = l.filter(([c]) => SUR_TEL.has(c) || x.lang.includes(c)), autres = l.filter((z) => !la.includes(z)), bloc = (t, z) => z.length ? `<h3 class="titreg">${t}</h3><div class="gr">${z.map((k) => ligneLangue(x, k)).join("")}</div>` : ""; return bloc("Sur ce téléphone", la) + bloc("À télécharger, 30 Mo chacune", autres) || `<p class="rien">Aucune langue</p>`; };
const nomLangue = (c) => LANGUES.find((l) => l[0] === c)[1];
const seg = (l, i, a) => `<div class="seg ${{ 2: "deuxs", 3: "trois" }[l.length] || ""}" style="--k:${i}" role="radiogroup">${l.map((d, j) => `<button role="radio" aria-checked="${i === j}" data-a="${a}" data-i="${j}">${d}</button>`).join("")}</div>`;
const liste = (l, a) => `<div class="choixc">${l.map((k) => `<button class="li" data-a="${a}" data-k="${k}">${av(k)}<span class="m"><b>${NOMS[k]}</b><span>@${compte(k)}</span></span></button>`).join("")}</div>`;
// Redessin sur place : les lignes gardées glissent ; en changeant d'identité, le contenu se fond.
const relit = (x, fondu) => { const d = $(".defile", x.el)?.scrollTop, n = x.nom, ec = fondu && !fige() && $(".ecran", x.el), pg = ec && $(":scope>.nappe", ec), r = pg && x.boite(pg); if (pg) $$(".defile", pg).forEach((e) => (e.dataset.h = e.scrollTop));
  const etats = () => $$(".ecran [aria-checked],.ecran [aria-selected]", x.el).map((e) => [[e.dataset.a, e.dataset.o, e.dataset.k, e.dataset.i].join(), e, e.hasAttribute("aria-checked") ? "aria-checked" : "aria-selected"]), avant = new Map(fondu || fige() ? [] : etats().map(([c, e, a]) => [c, e.getAttribute(a)]));
  glisseVers(() => fondu ? [] : [...$$(".defile .li,.defile .idr,.defile .lpr", x.el).filter(cleLigne), ...$$(".ecran .defile>:is(.gr,.titreg,.minicarte,.aideg,.liste>.titreg)", x.el)], () => { x.va(n); const e = $(".defile", x.el); if (e) e.scrollTop = d; }, (e) => cleLigne(e) || cleBloc(e));
  const l = etats().map(([c, e, a]) => [e, a, avant.get(c), e.getAttribute(a)]).filter(([, , v, w]) => v && v !== w); if (l.length) { l.forEach(([e, a, v]) => e.setAttribute(a, v)); l[0][0].offsetHeight; l.forEach(([e, a, , w]) => e.setAttribute(a, w)); }
  if (pg) { x.quitte(ec, pg, r, 0, 0); $(".nappe", x.el).animate([{ opacity: 0 }, {}], { duration: T2 }); $(".onglets .idav", x.el)?.animate([{ transform: "scale(.7)" }, {}], { duration: T3, easing: VITE }); } };
const cleBloc = (e) => e.matches(".titreg") ? e.textContent : e.matches(".gr") ? "g" + ($(".ic", e)?.dataset.i || "") : e.className;
const cleLigne = (e) => e.matches(".gr,.minicarte,.titreg,.aideg") ? "" : (e.dataset.h && e.dataset.q + e.dataset.h) || e.dataset.q || e.dataset.k || $("[data-k]", e)?.dataset.k;
const nouvelle = (k, corps) => { FILS[k] ??= () => corps; if (!rangees.some((l) => l[0] === k)) rangees.unshift([k, NOMS[k], 0, "", "18:07", 0]); remonte(k); partis.delete(k); };

// Message protégé : un seul contenu, une bulle fermée « Toucher pour ouvrir » derrière le visage ou l'empreinte d'une
// personne confirmée. Non confirmée, elle répond d'abord à une question que l'expéditeur juge, une seule fois.
const maQuestion = (t, suite) => `<div class="rdv valide"><div class="scelle">${CADENAS}<b class="sc"><em>${t}</em></b></div>${suite}</div>`;
const saReponse = (n, r) => `<p class="repq"><small>${n} répond</small>${r}</p><div><button data-a="reprefuse">Refuser</button><button class="p" data-a="repvalide">Accepter</button></div>`;
// Les trois essais : trois marques. Une croix pour chaque échec, un point plein pour ce qui reste.
const marques = (n) => `<span class="tentes" role="img" aria-label="${3 - n} essai${3 - n > 1 ? "s" : ""} sur 3">${[0, 1, 2].map((k) => `<i class="${k < n ? "non" : ""} ${k === n - 1 ? "vient" : ""}">${k < n ? ic("x") : ""}</i>`).join("")}</span>`;
// Faciles pour un proche, difficiles pour un inconnu : aucune réponse ne se lit sur un profil.
const QUESTIONS = ["Où s'est-on rencontrés ?", "Qui nous a présentés ?", "Où s'est-on vus la dernière fois ?"];
const SCELLES = [];
const SORTE = { photo: ["image", `<i class="bloc"></i>`], vocal: ["microphone", `<i></i><small>0:14</small>`], texte: ["chat-text", `<span><i></i><i></i></span>`] };
const scelle = (par, contenu, photo, q) => { const [i, s] = SORTE[photo ? "photo" : contenu.includes("voc") ? "vocal" : "texte"]; const n = SCELLES.push({ par, contenu, photo, q }) - 1;
  return q ? `<div class="scelle" data-n="${n}">${CADENAS}<b class="sc"><em>${q}</em></b></div><div class="motc"><input autocomplete="off" placeholder="Votre réponse" aria-label="Votre réponse"><button class="rond" data-a="repenvoie" aria-label="Envoyer ma réponse">${ic("arrow-right")}</button></div>`
    : `<div class="scelle" data-n="${n}">${CADENAS}<b class="sc"><span class="sil">${i && ic(i)}${s}</span><em>Toucher pour ouvrir</em></b></div><button class="toucher" data-a="descelle" aria-label="Toucher pour ouvrir"></button>`; };
// Raté : une bulle rouge avec une croix prend la place du message, qui est effacé.
const rate = (m, t, suite = "Message effacé") => { glisseVers(() => $$(":scope>*", m.parentNode), () => { m.className = "b rate" + (m.classList.contains("moi") ? " moi" : ""); delete m.dataset.fin; $(".peau", m).innerHTML = `${ic("x-circle")}<span><b>${t}</b>${suite}</span>`; }); if (!fige()) $(".peau", m).animate([{ opacity: 0, transform: "scale(.94)" }, {}], { duration: T2, easing: VITE }); };
// La bulle s'allonge vers le bas pour montrer Face ID ou le champ du code.
// La bulle passe de son ancienne taille à la nouvelle ; ce qui suit se déplace avec elle.
const grandit = (p, change) => { const w = p.offsetWidth, h = p.offsetHeight; change(); if (!fige() && (p.offsetHeight !== h || p.offsetWidth !== w)) p.animate([{ width: w + "px", height: h + "px" }, { width: p.offsetWidth + "px", height: p.offsetHeight + "px" }], { duration: T3, easing: VITE }); };
// Un bloc arrive ou part en changeant de hauteur : ce qui suit glisse au lieu de sauter.
const aplati = { height: 0, minHeight: 0, paddingTop: 0, paddingBottom: 0, marginTop: 0, marginBottom: 0, opacity: 0 }, plein1 = (e) => { const s = getComputedStyle(e); return { height: e.offsetHeight + "px", minHeight: 0, paddingTop: s.paddingTop, paddingBottom: s.paddingBottom, marginTop: s.marginTop, marginBottom: s.marginBottom, opacity: 1 }; };
const deplie = (e) => { if (!fige()) { e.style.overflow = "hidden"; e.animate([aplati, plein1(e)], { duration: T3, easing: VITE }).onfinish = () => (e.style.overflow = ""); } };
const replie = (e, suite) => { if (fige()) return suite(); e.inert = true; e.style.overflow = "hidden"; const a = e.animate([plein1(e), aplati], { duration: 420, easing: VITE, fill: "forwards" }); a.onfinish = () => { suite(); a.cancel(); e.style.overflow = ""; e.inert = false; }; };
const allonge = (p, html) => grandit(p, () => $(".pied", p).insertAdjacentHTML("beforebegin", html));
const unique = (q) => `<div class="unique">${rondf(ic(q === "voc" ? "microphone" : q ? "video-camera" : "camera"), "une")}<span><b>${q === "voc" ? "Vocal" : q ? "Vidéo" : "Photo"}</b><br>À ${q === "voc" ? "écouter" : "voir"} une seule fois</span></div>`, UNIQUE = unique();
// Une capture d'écran ne garde rien d'un vocal ; un enregistrement d'écran en prend le son.
const CAPT = { chat: "la discussion", message: "votre message protégé", photo: "votre photo protégée", video: "votre vidéo protégée", document: "votre document protégé", ecran: "l'écran" };
const capture = (k, n, une, fois = 1) => evt(n === "ecran" ? "video-camera" : "crop", `${NOMS[k]} a ${n === "ecran" ? "filmé" : "capturé"}`, `${une ? CAPT[n].replace(/protégée?/, "à vue unique") : CAPT[n]}${fois > 1 ? `<em>${fois} fois</em>` : ""}`, { k, c: "stop" });
// Le cadenas, dans un rond ; son anse bascule quand le message s'ouvre.
const CADENAS = `<span class="cad"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 12V7.5a4 4 0 0 1 8 0V12"/><rect x="5" y="11" width="14" height="9.5" rx="2.8"/></svg></span>`;
const TOUT = "Sont effacés : messages envoyés, discussions de ce téléphone et groupes. Sont conservés : compte, contacts et trajets enregistrés.";
let efface = false;
const toutEfface = (x) => { videTout = efface = true; x.fils = {}; x.brouillons = {}; rangees.length = 0; for (const k in FILS) delete FILS[k]; }, rienIci = () => !rangees.length || (videTout && !efface);
// Vibration du geste (possible sur Android ; sur iPhone, l'app seulement).
const ALERTE = [200, 80, 200];
const finAlerte = (x, t) => { const a = $(".alerte", x.el); a.innerHTML = `<p>${t}</p>`; setTimeout(() => { a.remove(); $(".alarme", x.el)?.classList.remove("alarme"); }, 2200); };
// Chez l'expéditeur : chaque essai raté se compte sur son message ; au troisième, il est effacé des deux côtés.
let essaiRate = false;
const essaisRates = (x, m) => [1, 2, 3].forEach((n) => setTimeout(() => { if (!m.isConnected) return; if (n === 3) return rate(m, `Visage non reconnu chez ${NOMS[x.qui]}`, "Message effacé"); const p = $(".peau", m); grandit(p, () => { $(".sc", p).innerHTML = `<em>Visage non reconnu</em>${marques(n)}`; }); if (!m.nextElementSibling) m.parentNode.scrollTop = 1e6; }, 2400 * n));
// Chez l'expéditeur, la bulle reste fermée : un message protégé ne s'ouvre que chez l'autre, une fois.
const garde = (contenu, photo) => { const [i, s] = SORTE[photo ? "photo" : contenu.includes("voc") ? "vocal" : "texte"]; return `<div class="scelle">${CADENAS}<b class="sc"><span class="sil">${i && ic(i)}${s}</span></b></div>`; };
// Le temps de lire un message protégé, en secondes.
const LECTURE = 30;
// Lu, le message protégé s'efface après 30 s (ou en quittant la discussion ou l'app ; vocal à la fin de l'écoute, photo
// en quittant le plein écran). Vue une fois : le contenu part tout de suite, la mention « vu » 30 s après, chez les deux.
const VUES = { Photo: "Photo ouverte, puis effacée", Vidéo: "Vidéo ouverte, puis effacée", Vocal: "Vocal écouté, puis effacé" };
function vueUne(m) {
  if (!m?.isConnected || m.dataset.une) return; m.dataset.une = 1; const p = $(".peau", m), h = p.offsetHeight, w = p.offsetWidth, u = $(".voc,.docu,.unique", m), mot = u?.matches(".voc") ? VUES.Vocal : u?.matches(".docu") ? "Document ouvert, puis effacé" : VUES[u && $("b", u).textContent] || VUES.Photo;
  m.classList.toggle("msgouv", m.matches(".prot")); $$(".couvre,.dansb", m).forEach((z) => z.remove()); p.style.minWidth = ""; (u?.closest(".dedans") || u || $(".scelle", p) || $("b", p)).outerHTML = `<div class="vuune">${mot}</div>`;
  m.dataset.r = LECTURE; m.dataset.fin = Date.now() + LECTURE * 1000; $(".mince", p)?.remove(); $(".pied>span", p).insertAdjacentHTML("beforeend", ANNEAU); pose(m); if (!fige()) p.animate([{ width: w + "px", height: h + "px" }, { width: p.offsetWidth + "px", height: p.offsetHeight + "px" }], { duration: T3, easing: VITE });
}
function devoile(x, s, c) {
  const p = s.parentNode, m = p.closest(".b"), h = p.offsetHeight, w = p.offsetWidth, t = { duration: T3, easing: VITE }, calme = fige();
  m.classList.add("msgouv"); $$(".toucher,.motc,.quest", p).forEach((z) => z.remove()); p.style.minWidth = p.offsetWidth + "px";
  if (c.photo) { m.dataset.lu = 1; return setTimeout(() => vision(x, `<img src="${paysage}" alt="Photo protégée">`, m, "Effacée en fermant"), calme ? 0 : 320); }
  const n = $("b", s); n.outerHTML = `<div class="dedans">${c.contenu.startsWith("<") ? c.contenu : fine(c.contenu)}</div>`;
  if (!c.contenu.includes("voc")) { m.dataset.r = LECTURE; m.dataset.fin = Date.now() + LECTURE * 1000; $(".mince", p)?.remove(); $(".pied>span", p).insertAdjacentHTML("beforeend", ANNEAU); pose(m); $(".pied>span", p).insertAdjacentHTML("afterbegin", `<i class="dec"></i>`); const d = $(".dec", p), tic = () => { if (!m.isConnected) return clearInterval(h); d.textContent = Math.max(0, Math.ceil((m.dataset.fin - Date.now()) / 1000)) + " s"; }, h = setInterval(tic, 250); tic(); } if (calme) return;
  p.animate([{ width: w + "px", height: h + "px" }, { width: p.offsetWidth + "px", height: p.offsetHeight + "px" }], t); $(".dedans", p).animate([{ opacity: 0, filter: "blur(8px)" }, { opacity: 1, filter: "none" }], t);
}
const regleVie = (g, i) => { g.vie = i; g.fin = i ? Date.now() + VIES[i][1] * 864e5 : 0; };
// « Supprimer pour les deux » : le message pâlit, sablier dans la pastille, et s'efface quand l'autre téléphone l'a effacé aussi.
function partout(x, b, de) {
  b.classList.add("pale"); $(".mince", b)?.remove(); delete b.dataset.fin; $(".pied", b).innerHTML = ic("hourglass-medium"); const g = GROUPES[x.qui]; if (!g && x.qui !== "lina") return;
  setTimeout(() => { if (de) b.insertAdjacentHTML("afterend", evt("trash", "Message supprimé", `de ${de}, par un administrateur`)); x.efface(b); }, 900);
}
// Un code, une carte ou un IBAN : repéré sur le téléphone, jamais envoyé ailleurs.
const sensible = (t) => /\b[A-Z]{2}\d{2}( ?[A-Z0-9]{4}){3,}/i.test(t) ? "un IBAN" : /\b(\d[ -]?){13,19}\b/.test(t) ? "un numéro de carte" : /\b(mot de passe|mdp|password)\b\s*(est|:|=)?\s*\S{4,}/i.test(t) ? "un mot de passe" : /\b(code|pin|digicode)\b.*\d{4,}/i.test(t) ? "un code" : "";
const citer = (t, k) => GROUPES[k] ? t.replace(/@([\p{L}]+)/gu, (m, n) => n === "Tous" || seVoient(GROUPES[k]).some((q) => NOMS[q] === n) ? `<b>${m}</b>` : m) : t;
App.prototype.guette = function (i) {
  const t = i.value, g = GROUPES[this.qui], q = g && t.match(/(?:^|\s)@([\p{L}]*)$/u), quoi = !this.edite && sensible(t), a = $(".guide", this.el);
  const h = q ? [...(g.a.includes("moi") ? [["Tous", "users-three"]] : []), ...seVoient(g).filter((k) => k !== "moi").map((k) => [NOMS[k], k])].filter(([n]) => n.toLowerCase().startsWith(q[1].toLowerCase())).slice(0, 5).map(([n, k]) => `<button data-a="mention" data-n="${n}">${n === "Tous" ? `<span class="av note">${ic(k)}</span>` : av(k)}${n}</button>`).join("") : quoi ? `<p>${ic("lock-simple!")}<span>On dirait ${quoi}</span><button data-a="protegeca">Protéger</button></p>` : tard && t.trim() && !this.edite && this.qui !== "notes" ? `<p>${ic("moon")}<span>Il est 23:40</span><button data-a="sanson">Envoyer sans son</button></p>` : "";
  if (!h) return a?.remove(); if (a?.dataset.h === h) return; const n = document.createElement("div"); n.className = "guide verre " + (q ? "noms" : ""); n.dataset.h = h; n.innerHTML = h; if (a) { n.style.animation = "none"; a.replaceWith(n); } else $(".pose", this.el).prepend(n);
};
let tard = false;
const lecteur = (s, muet) => `<i class="lecv"><span>${ic("play!")}</span><em>0:${String(s).padStart(2, "0")}${muet ? ", sans son" : ""}</em></i>`;
const autoportrait = () => "data:image/svg+xml," + encodeURIComponent(portrait("m").replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" width="390" height="844" '));
const laPhoto = (x) => (x.photo ? vuePhoto(x.photo) : scene) + (x.film ? lecteur(x.film, x.muet) : "");
// La marque ne vient que de l'aperçu d'une photo prise à l'instant, encore à l'écran : aucun autre chemin ne la donne.
// Dernières photos du téléphone (exemples) : une teinte, et une durée si c'est une vidéo.
const PELLICULE = [[0, 14], [60, 0], [140, 0], [200, 0], [285, 32], [320, 0], [100, 0]];
const teintee = (t) => { const i = $(`.pellicule img[style*="(${t}deg)"]`), c = document.createElement("canvas"), g = c.getContext("2d"); c.width = i.naturalWidth; c.height = i.naturalHeight; g.filter = `hue-rotate(${t}deg)`; g.drawImage(i, 0, 0); return c.toDataURL("image/jpeg", .9); };
// L'aperçu de ce qui part ; le toucher l'ouvre sans rien consommer.
const aOuvrir = (h, nom, plus = "", c = "") => `<div class="choisie obj ${c}">${h}<button class="couvre" data-a="voirenvoi" aria-label="Ouvrir ${nom}"></button>${plus}</div><p class="tch" aria-hidden="true">Toucher pour ouvrir</p>`;
const pageDoc = (n) => `<div class="feuillet"><b>${n.replace(".pdf", "")}</b>${[88, 96, 72, 0, 94, 90, 60, 0, 97, 82, 91, 40].map((w) => `<i style="width:${w}%"></i>`).join("")}</div>`;
const envois = (x) => x.moment ? gros("Choisir qui le voit", "momentqui") : `<input class="legende" data-s="legende" placeholder="Ajouter un mot" aria-label="Mot sous l'image" maxlength="300" autocomplete="off"><div class="envois"><button data-a="photoune" aria-label="Envoyer, à voir une seule fois">${UN}Une seule vue</button>${gros("Envoyer", "envoiephoto")}</div>`;
const marque = (x) => { const h = $(".choisie.instant", x.el) && x.prise; x.prise = null; return /^\d/.test(h) ? MARQUE(h, "moi", "aujourd'hui", x.modifiee) : ""; };
// Une demande déjà refusée ne se refuse plus, elle se bloque.
const demandeOuverte = (x, k) => {
  const [, n, mot, fois, par] = demandes.find((d) => d[0] === k), g = GROUPES[k], b = (t, a, c = "") => `<button class="${c}" data-a="${a}" data-k="${k}">${t}</button>`;
  $(".demd", x.el)?.remove(); x.feuille(`<div class="dmd">${hautFiche(k, { nom: n, sous: g ? `${g.canal ? "Canal" : "Groupe"}, ${g.m.length} membres` : undefined, actes: [], coin: "" })}${g ? `<p class="parqui">${av(par)}Proposé par ${NOMS[par]}</p>` : `<blockquote>${mot}</blockquote>`}</div>${g ? "" : `<p class="notesig">${ic("warning-circle")}Ne donner ni argent ni code.</p>`}<div class="troisd">${b(g ? "Rejoindre" : "Accepter", "accepte", "p")}${fois > 1 ? "" : b("Refuser", "refuse")}${b("Bloquer", "bloque", "d")}</div>`);
};
const ACT = {
  demande: demandeOuverte,
  mention(x, b) { const i = $(".champ textarea", x.el); i.value = i.value.replace(/@[\p{L}]*$/u, `@${b.dataset.n} `); x.guette(i); x.bouton(); i.focus({ preventScroll: true }); },
  protegeca(x) { $(".guide", x.el)?.remove(); x.scelle = [esc($(".champ textarea", x.el).value.trim()), ""]; ACT[VERIF.has(x.qui) ? "protface" : "protmot"](x); },
  sanson(x) { x.discret = true; x.envoie(); x.discret = false; $(".b.moi:last-child .pied>span", x.el)?.insertAdjacentHTML("afterbegin", ic("bell-slash")); },
  telmsg(x) { const b = x.cible, d = $("[data-a=telecharge]", b); x.ferme(); if (d) return ACT.telecharge(x, d); x.gardee = $(".vue", b).parentNode; marqueTel(x.gardee); },
  enregistre(x) { ACT.fermevision(x); marqueTel(x.gardee); },
  protege(x, quoi) {
    const i = $(".champ textarea", x.el), photo = quoi === "envoiephoto", voc = quoi === "envoievoc", b = $(`[data-a=${quoi}]`, x.el), n = NOMS[x.qui], k = x.el.offsetWidth / x.el.getBoundingClientRect().width;
    x.prise = null; x.scelle = photo ? [laPhoto(x), "photo"] : voc ? [VOCAL(5), ""] : [esc(i.value.trim()), ""];
    const z = x.el.getBoundingClientRect(), t = b.getBoundingClientRect(), l = [voc && ["voix", "user-sound", "Changer ma voix"], x.qui !== "notes" && ["plustard", "clock-countdown", "Envoi programmé"], !GROUPES[x.qui] && x.qui !== "notes" && (VERIF.has(x.qui) ? ["protface", "lock-simple", "Protégé", `Seulement pour ${n}, une seule fois`] : ["protmot", "lock-simple", "Protégé par une question", `${n} répond d'abord, puis il part`])].filter(Boolean);
    x.ferme(); navigator.vibrate?.(8);
    x.el.insertAdjacentHTML("beforeend", `<div class="voile flou"></div><div class="menu eventail" style="right:${(z.right - t.right) * k}px;bottom:${(z.bottom - t.top) * k + 10}px">${l.map(([a, ico, m, d]) => `<button data-a="${a}"><span><b>${m}</b>${d ? `<small>${d}</small>` : ""}</span><i>${ic("paper-plane-right!")}<em>${ic(ico)}</em></i></button>`).join("")}</div>`);
    // Le doigt peut glisser jusqu'au choix et se lever dessus ; levé ailleurs, l'éventail reste ouvert ; touché à côté, il se ferme.
    const sous = (e) => document.elementFromPoint(e.clientX, e.clientY)?.closest(".eventail button"), bouge = (e) => $$(".eventail button", x.el).forEach((q) => q.classList.toggle("vise", q === sous(e)));
    const leve = (e) => { removeEventListener("pointermove", bouge); const q = e.type === "pointerup" && sous(e); setTimeout(() => { x.long = false; if (q?.isConnected) q.click(); }, 60); };
    addEventListener("pointermove", bouge); addEventListener("pointerup", leve, { once: true });
  },
  // Envoyer plus tard : moi seul vois qu'il attend ; la personne reçoit un message ordinaire à l'heure choisie.
  plustard(x) { x.feuille(`<h2>Envoyer plus tard</h2><div class="quand">${[["sun-horizon", "Ce soir", "20:00", "ce soir à 20:00"], ["sun", "Demain", "9:00", "demain à 9:00"]].map(([i, j, h, q]) => `<button data-a="tardenvoie" data-q="${q}">${ic(i)}<span>${j}</span><b>${h}</b></button>`).join("")}</div><button class="ligne" data-a="tardchoix">${ic("calendar-dots")}<span>Personnaliser</span>${ic("caret-right")}</button>`); },
  // Le jour en rangée, l'heure au sélecteur du téléphone ; une heure passée ne s'envoie pas.
  tardchoix(x) { x.feuille(`<h2>Jour et heure</h2><div class="joursc" role="radiogroup" aria-label="Jour">${Array.from({ length: 30 }, (_, n) => { const d = new Date(Date.now() + n * 864e5), t = (o) => d.toLocaleDateString("fr-FR", o); return `<button role="radio" aria-checked="${n === 1}" data-a="tardjour" data-n="${n}" data-t="${n ? n > 1 ? "le " + t({ weekday: "long", day: "numeric", month: "long" }) : "demain" : "aujourd'hui"}"><small>${n ? n > 1 ? t({ weekday: "short" }) : "Demain" : "Auj."}</small><b>${d.getDate()}</b><small>${t({ month: "short" })}</small></button>`; }).join("")}</div><label class="heurec"><span>Heure</span><input type="time" data-s="tardheure" value="09:00" required></label>${gros("", "tardenvoie")}`); SAISIE.tardheure(x); },
  tardjour(x, b) { x.coche(b); SAISIE.tardheure(x); b.scrollIntoView({ inline: "center", block: "nearest", behavior: fige() ? "auto" : "smooth" }); },
  tardenvoie(x, b) { x.ferme(); if (x.vocal) x.stop(); const i = $(".champ textarea", x.el); if (i) { i.value = ""; x.bouton(); } x.ajoute(`<span class="tard">${ic("clock-countdown")}Partira ${b.dataset.q}</span>${x.scelle[0]}`, "plustard " + x.scelle[1]); },
  // Changeur de voix, sur le téléphone ; l'autre voit toujours que la voix est modifiée. Réglages et appel : interrupteur
  // puis voix ; vocal prêt à partir : la voix seulement.
  voix(x) {
    const vocal = !["reglages", "appel"].includes(x.nom), v = x.nom === "appel" ? x.voix : voixDefaut, on = vocal || v !== "Normale";
    x.feuille(`<h2>Ma voix${PI}</h2>${dits([["user-sound", "Dit à l'autre :", "« Voix modifiée » s'affiche"]])}${vocal ? "" : gr(`<button role="switch" aria-checked="${on}" data-a="voixon">${ic("user-sound")}<span>Changer ma voix<small>${!on ? "On entend ma vraie voix" : x.nom === "appel" ? "Changée pour cet appel" : "Changée dans les appels, vocaux et vidéos"}</small></span><i class="int"></i></button>`)}<div class="lesvoix ${on ? "" : "gris"}">${VOIX.map(([t, l]) => `<h3 class="titreg">${t}</h3><div class="voixg">${l.map((q) => `<button data-a="voixchoix" data-q="${q}" aria-pressed="${!vocal && q === (on ? v : voixGardee)}">${q}</button>`).join("")}</div>`).join("")}<button class="ligne" data-a="voixecoute"><span>M'écouter avant</span>${ic("play!")}</button></div>`);
  },
  voixon(x, b) { const on = b.getAttribute("aria-checked") !== "true"; b.setAttribute("aria-checked", on); $(".lesvoix", x.el).classList.toggle("gris", !on); $$(".voixg [data-q]", x.el).forEach((q) => q.setAttribute("aria-pressed", q.dataset.q === voixGardee)); poseVoix(x, on ? voixGardee : "Normale"); },
  voixecoute(x, b) { if (ACT.voixgrise(x, b)) return; x.dit("Parlez pour écouter cette voix"); },
  // Grisées, les voix se voient mais ne se prennent pas : l'interrupteur se signale.
  voixgrise(x, b) { if (!b.closest(".gris")) return false; const s = $(".feuille [data-a=voixon] .int", x.el); if (!fige()) s.animate([{}, { scale: 1.18 }, {}], { duration: T3, easing: VITE }); return true; },
  voixchoix(x, b) { if (ACT.voixgrise(x, b)) return; const v = b.dataset.q; if (["reglages", "appel"].includes(x.nom)) { voixGardee = v; $$(".voixg button", x.el).forEach((q) => q.setAttribute("aria-pressed", q === b)); return poseVoix(x, v); } x.ferme(); if (x.vocal) x.stop(); x.ajoute(x.scelle[0] + VMOD, ""); },
  protface(x) { x.ferme(); if (x.vocal) x.stop(); $(".guide", x.el)?.remove(); const i = $(".champ textarea", x.el); if (i) { i.value = ""; x.bouton(); } x.ajoute(garde(...x.scelle), "prot"); },
  // Personne non confirmée : le message attend sur mon téléphone ; il part quand j'ai jugé sa réponse bonne.
  protmot(x) { const n = NOMS[x.qui], [c, p] = x.scelle, voc = c.includes("voc"); x.feuille(`<h2>Question à ${n}${PI}</h2>${dits([["shield-warning", `Identité de ${n} non confirmée :`, "quelqu'un d'autre a peut-être son téléphone"], ["paper-plane-right", "La question part d'abord,", "le message attend ici"], ["chat-circle-dots", "Sa réponse arrive :", "je l'accepte ou je la refuse"], ["check-circle", "Acceptée,", "l'identité est confirmée et le message s'affiche"], ["x", "Refusée,", "le message n'est jamais envoyé"]])}<p class="qmsg"><span>${ic("lock-simple!")}${p ? ic("image") + "Photo" : voc ? ic("microphone") + "Vocal" : c}</span></p><div class="qliste" role="radiogroup" aria-label="Question">${QUESTIONS.map((q) => `<button role="radio" aria-checked="false" data-a="qsug"><span>${q}</span><i class="rad">${ic("check")}</i></button>`).join("")}<button role="radio" aria-checked="false" data-a="qperso">${ic("pencil-simple")}<span>Poser ma propre question</span></button><label hidden>${ic("pencil-simple")}<input data-s="motprot" maxlength="80" placeholder="Votre question" aria-label="Votre question" autocomplete="off"></label></div>${gros("Envoyer la question", "motenvoie", "", "disabled")}`); },
  qpose(x, t, perso) { const l = $(".qliste", x.el), i = $("input", l); $$("[role=radio]", l).forEach((b) => b.setAttribute("aria-checked", !perso && b.textContent === t)); $("[data-a=qperso]", l).hidden = perso; $("label", l).hidden = !perso; i.value = perso ? "" : t.replace(/\u00a0/g, " "); SAISIE.motprot(x, i); if (perso) i.focus(); },
  qsug(x, b) { ACT.qpose(x, b.textContent, false); },
  qperso(x) { ACT.qpose(x, "", true); },
  motenvoie(x) {
    const q = x.qui, n = NOMS[q], t = esc($("[data-s=motprot]", x.el).value.trim()), perdu = PERDU.delete(q); x.ferme(); if (x.vocal) x.stop(); const i = $(".champ textarea", x.el); $(".guide", x.el)?.remove(); if (i) { i.value = ""; x.bouton(); }
    x.ajoute(maQuestion(t, `<p class="quest att">${ic("hourglass-medium")}En attente de sa réponse</p>`), "prot"); if (perdu) PERDU.add(q);
    const m = $(".fil", x.el).lastElementChild; m.retenu = x.scelle; setTimeout(() => { if (!m.isConnected) return; grandit($(".peau", m), () => { $(".att", m).outerHTML = saReponse(n, "Au lac d'Annecy"); }); x.barrePin(); const f = $(".fil", x.el); f.scrollTop = f.scrollHeight; }, 2600);
  },
  tard(x, b) { tard = !tard; b.setAttribute("aria-checked", tard); },
  descelle(x, b) {
    const s = $(".scelle", b.parentNode), c = SCELLES[s.dataset.n], p = s.parentNode, m = p.closest(".b"); b.remove(); $("em", s).hidden = true; let n = 0;
    const scan = `<span class="cad">${ic("user-focus")}</span><b>Face ID</b>`, voit = () => m.scrollIntoView({ block: "nearest", behavior: "smooth" }); allonge(p, `<div class="quest face">${scan}</div>`); voit();
    // Visage non reconnu : trois essais, comptés à l'écran ; au troisième, le message s'efface et l'expéditeur le sait.
    const essai = () => setTimeout(() => {
      const f = $(".face", p); if (!f) return; if (!essaiRate) return devoile(x, s, c); n++;
      if (n === 3) return rate(m, "Visage non reconnu", "Message effacé");
      grandit(p, () => { f.innerHTML = `<span class="cad encore">${ic("arrow-clockwise")}</span><b>Visage non reconnu<span>${marques(n)}</span></b><button class="toucher" data-a="refface" aria-label="Réessayer"></button>`; }); voit(); if (!fige()) $(".cad", f).animate([{ translate: 0 }, { translate: "-7px" }, { translate: "7px" }, { translate: "-4px" }, { translate: 0 }], { duration: 320 });
      p.refaire = () => { grandit(p, () => { f.innerHTML = scan.replace("</b>", marques(n) + "</b>"); }); essai(); };
    }, 900); essai();
  },
  // Acceptée, le message arrive fermé : il ne se lit qu'une fois, la personne l'ouvre quand elle est prête.
  // La réponse à une question part chez l'expéditeur : c'est lui qui valide ou refuse (dans la maquette, « faux » est refusé).
  repenvoie(x, b) {
    const f = b.parentNode, i = $("input", f), v = i.value.trim(); if (!v) return i.focus(); const p = f.parentNode, s = $(".scelle", p), m = f.closest(".b");
    grandit(p, () => { f.outerHTML = `<p class="repq"><small>Votre réponse</small>${esc(v)}</p><p class="quest att">${ic("hourglass-medium")}En attente de ${NOMS[x.qui]}</p>`; });
    setTimeout(() => { if (!m.isConnected) return; if (/^faux$/i.test(v)) return rate(m, "Réponse refusée"); const c = SCELLES[s.dataset.n]; grandit(p, () => { $$(".repq,.att", p).forEach((z) => z.remove()); s.outerHTML = scelle(c.par, c.contenu, c.photo); }); }, 2200);
  },
  fermer(x) { x.ferme(); },
  refface(x, b) { b.closest(".peau").refaire(); },
  // Validée ou refusée, ma bulle de question s'efface ; le résultat ne se voit que chez l'autre.
  repvalide(x, b) { const m = b.closest(".b"), c = m.retenu; x.efface(m); if (!c) return; reconnu(x); x.ajoute(garde(...c), "prot"); if (essaiRate) essaisRates(x, $(".fil", x.el).lastElementChild); },
  // Refuser : le message est effacé chez l'autre, et sa vérification tombe.
  reprefuse(x, b) { const q = x.qui, d = "Réponse refusée. Message non envoyé."; x.efface(b.closest(".b")); OSES.delete(q); if (VERIF.delete(q)) { PERDU.add(q); return plusVerifie(x, d); } poseSys(x, grave(q, "shield-warning", `${NOMS[q]} n'est pas confirmé`, d)); },
  voir(x, b) {
    const k = b.dataset.v; clearTimeout(b.t); if (!k) { const p = b.parentNode.parentNode.querySelector(".aide"), ferme = () => replie(p, () => (p.hidden = true)); if (!p.hidden) return ferme(); p.hidden = false; deplie(p); b.t = setTimeout(() => p.isConnected && !p.hidden && ferme(), INFOT); return; }
    const l = b.closest(".gr>*,.titreg,.place"), n = l.nextElementSibling; if (n?.dataset.info === k) return replie(n, () => n.remove()); $$("[data-info]", x.el).forEach((e) => replie(e, () => e.remove()));
    l.insertAdjacentHTML("afterend", dits(INFOS[k], `data-info="${k}"`).replace("dits", "dits dit1")); const o = l.nextElementSibling; deplie(o); b.t = setTimeout(() => o.isConnected && replie(o, () => o.remove()), INFOT);
  },
  opt(x, b) { const k = b.dataset.o, [, t, l, i, info] = OPT[k]; x.feuille(`<h2>${k === "vie" && x.canal ? "Durée du canal" : t}${info ? PI : ""}</h2>${info ? dits(info) : ""}<div role="radiogroup" aria-label="${t}">${l.map((v, j) => `<button class="ligne" role="radio" aria-checked="${i === j}" data-a="optv" data-o="${k}" data-i="${j}"><span>${v}</span><i class="rad">${ic("check")}</i></button>`).join("")}</div>${k === "horaires" ? `<div class="heures" ${i === 4 ? "" : "hidden"}><label>De<input type="time" value="${HEURES[0]}" aria-label="Début"></label><label>À<input type="time" value="${HEURES[1]}" aria-label="Fin"></label>${gros("Enregistrer", "mesheures")}</div>` : ""}`); },
  mesheures(x) { HEURES.splice(0, 2, ...$$(".heures input", x.el).map((e) => e.value)); OPT.horaires[2][4] = `De ${HEURES.join(" à ")}`; OPT.horaires[3] = 4; x.ferme(); relit(x); },
  optv(x, b) { if (b.dataset.o === "horaires" && b.dataset.i === "4") { x.coche(b); const h = $(".heures", x.el); if (h.hidden) { h.hidden = false; deplie(h); } return; } if (b.dataset.o === "son") son(OPT.son[2][b.dataset.i]); OPT[b.dataset.o][3] = +b.dataset.i; x.coche(b); const i = +b.dataset.i; setTimeout(() => { x.ferme(); if (x.nom === "nvgroupe") $(`[data-o=${b.dataset.o}] small`, x.el).textContent = OPT[b.dataset.o][2][i]; else relit(x); }, 180); },
  moyen(x, b) { const k = b.dataset.o, v = MOYENS.find((m) => m[0] === k)[1]; OPT[k][3] = OPT[k][3] === v ? 1 - v : v; b.setAttribute("aria-checked", OPT[k][3] === v); setTimeout(() => x.nom === "trouvable" && relit(x), 260); },
  moyenlien(x) { if (lienPerso < Date.now()) return ACT.monlien(x); const l = lienPerso; lienPerso = 0; x.defais = () => { lienPerso = l; }; relit(x); x.dit("Le lien ne marche plus", true); },
  tenue(x) { x.dit("Verrouillé par le mode strict", 0, 0, "eye-slash"); },
  themeauto(x) { themeFixe = themeFixe ? "" : nuitOn() ? "nuit" : "clair"; modeNuit(); relit(x); },
  themenuit(x) { themeFixe = nuitOn() ? "clair" : "nuit"; modeNuit(); relit(x); },
  sw(x, b) {
    const k = b.dataset.o, v = !SW[k][2]; SW[k][2] = v; b.setAttribute("aria-checked", v); ligneSw(b, SW[k][3], SW[k][4], v);
    if (k === "strict") { if (v) avantStrict = { opt: Object.fromEntries(Object.keys(STRICT.opt).map((o) => [o, OPT[o][3]])), sw: Object.fromEntries(Object.keys(STRICT.sw).map((o) => [o, SW[o][2]])) }; const r = v ? STRICT : avantStrict; if (r) { for (const o in r.opt) OPT[o][3] = r.opt[o]; for (const o in r.sw) SW[o][2] = r.sw[o]; } setTimeout(() => relit(x), 260); }
    enLigne = SW.enligne[2];
  },
  // contacts
  ajouter(x, b) { const k = b.dataset.k; x.demandeA = b; x.feuille(`${nomPersonne(k)}<p class="etiq">Votre message pour ${NOMS[k]}</p>${mots("mots", b.closest(".b") ? `C'est ${NOMS.moi}, j'ai ton contact par ${NOMS[b.closest(".b").dataset.de || x.qui]}.` : "")}${gros("Envoyer la demande", "envoiedem", "", `data-k="${k}"`)}`); },
  envoiedem(x, b) { const c = x.demandeA; x.ferme(); if (c?.matches(".dansb")) { c.disabled = true; c.classList.add("fait"); c.innerHTML = `${ic("check")}<span>Demande envoyée</span>`; const b = c.closest(".b"); if (b) setTimeout(() => x.efface(b), 2200); } else if (c?.closest(".resul")) { c.disabled = true; $(".m>span", c).textContent = "Demande envoyée"; $(":scope>.ic", c).outerHTML = ic("check"); } else { if (c?.closest(".finb")) { c.disabled = true; c.textContent = "Demandé"; } x.dit("Demande envoyée"); } },
  monlien(x) { lienPerso = Date.now() + 864e5; if (x.nom === "trouvable") relit(x); x.feuille(`<h2>Mon lien</h2><p class="aide">Pour une seule personne, pendant 24 h.</p>${champLien()}`); },
  finedite(x) { x.finEdite(); },
  copielien(x, b) { navigator.clipboard?.writeText("https://" + b.previousElementSibling.textContent).catch(() => {}); x.fait(b, ""); },
  segm(x, b) { b.parentNode.style.setProperty("--k", b.dataset.i); x.coche(b); },
  partage(x) { const url = "https://" + $(".lienc span", x.el).textContent; navigator.share ? navigator.share({ url }).catch(() => {}) : navigator.clipboard?.writeText(url).then(() => x.dit("Lien copié"), () => {}); },
  scanner(x) { x.feuille(`<h2>Scanner</h2><div class="viseur">${ic("scan")}</div>`); },
  // nouvelle discussion et groupe
  nvdisc(x) { x.feuille(`<h2>Nouvelle discussion</h2>${liste(CONTACTS.filter((k) => !partis.has(k) && !caches.has(k)), "ouvre")}`); },
  nvappel(x) { x.feuille(`<h2>Nouvel appel</h2>${liste(CONTACTS.filter((k) => !partis.has(k) && !caches.has(k)), "appelle")}`); },
  ouvre(x, b) { x.va("conversation", { qui: b.dataset.k }); }, appelle(x, b) { x.va("appel", { qui: b.dataset.k }); },
  nvgroupe(x) { x.canal = 0; OPT.vie[3] = 0; SW.sanstrace[2] = false; x.va("nvgroupe"); },
  nvcanal(x) { x.canal = 1; OPT.vie[3] = 0; SW.sanstrace[2] = true; x.va("nvgroupe"); },
  coche1(x, b) { b.setAttribute("aria-checked", b.getAttribute("aria-checked") !== "true"); const g = $(".nvav", x.el), l = $$("[data-a=coche1][aria-checked=true]", x.el).map((c) => c.dataset.k); g.dataset.n = Math.min(3, l.length); g.innerHTML = nvImage(x, l); SAISIE.nvnom(x); },
  creegroupe(x) { const n = $("[data-s=nvnom]", x.el).value.trim(), m = $$("[data-a=coche1][aria-checked=true]", x.el).map((b) => b.dataset.k), k = "g" + Date.now(); NOMS[k] = esc(n); GROUPES[k] = { m: ["moi", ...m], a: ["moi"], d: [], canal: x.canal, inv: !x.canal }; regleVie(GROUPES[k], OPT.vie[3]); nouvelle(k, jour("Aujourd'hui") + (OPT.vie[3] ? evt("hourglass-medium", (x.canal ? "Canal" : "Groupe") + " éphémère", "Effacé chez tous à la fin", { c: "temps" }) : "")); x.va("conversation", { qui: k }); },
  grinv(x, b) { const g = GROUPES[x.qui]; g.inv = !g.inv; b.setAttribute("aria-checked", g.inv); ligneSw(b, ...INVITE, g.inv); }, gracc(x, b) { const g = GROUPES[x.qui]; g.acc = g.acc === false; b.setAttribute("aria-checked", g.acc); ligneSw(b, ...ARRIVEE, g.acc); },
  ajoutm(x, b) { if (b?.ariaDisabled === "true") return x.dit("Seuls les administrateurs invitent", 0, 0, "demande"); const g = GROUPES[x.qui], l = vus(CONTACTS).filter((k) => !g.m.includes(k) && !g.i?.includes(k)); x.feuille(`<h2>Inviter</h2>${l.length ? liste(l, "ajoutem") : `<p class="vide">Tous les contacts sont déjà membres</p>`}`); },
  // La personne accepte d'abord ; invitée par un membre, elle attend encore un administrateur.
  ajoutem(x, b) {
    const k = b.dataset.k, q = x.qui, g = GROUPES[q], adm = g.a.includes("moi"); (g.i ||= []).push(k); x.ferme(); relit(x); if (!adm) x.dit(g.acc === false ? "Invitation envoyée" : "Invitation envoyée. Un administrateur validera son entrée.", 0, 0, "users-three");
    if (adm) setTimeout(() => { if (!g.i.includes(k)) return; g.i = g.i.filter((n) => n !== k); g.m.push(k); if (x.qui !== q) return; poseSys(x, evt("demande", NOMS[k], "A accepté l'invitation", { k })); if (x.nom === "groupe" && !$(".feuille", x.el)) relit(x); }, 4200);
  },
  // Liens d'un groupe : chacun n'ouvre qu'une demande d'entrée et se supprime seul, après usage ou à sa date. Le nom reste sur ce téléphone.
  liengroupe(x) {
    const g = GROUPES[x.qui], q = g.lienq ||= 0, L = g.liens ||= [], plein = L.length >= LIENS_MAX;
    x.feuille(`<h2>Lien du ${g.canal ? "canal" : "groupe"}${PI}</h2>${dits([["demande", "Chaque entrée", "est acceptée par un administrateur"], ["shield-check", "Anti-robot", "avant chaque demande"], ["users", "100 demandes au plus", "attendent à la fois"], ["pencil-simple", "Le nom d'un lien", "reste sur ce téléphone"]])}${seg(["Une personne", "Plusieurs"], q, "lienq").replace('role="radiogroup"', 'role="radiogroup" aria-label="Pour qui"')}<div class="lienval" data-q="${q}"><p>${UNEFOIS}</p>${seg(["7 jours", "1 mois"], g.lienv ?? 0, "lienv")}</div>${gros(plein ? `${LIENS_MAX} liens au plus` : "Créer le lien", "liencree", "", plein ? "disabled" : "")}${L.length ? gr(`<button class="voirliens" data-a="lienscrees">${ic("link")}<span>Liens créés</span><small>${L.length}</small>${ic("caret-right")}</button>`) : ""}`);
  },
  lienscrees(x) {
    const L = GROUPES[x.qui].liens, sorte = (t, n) => { const l = L.filter((z) => z.q === n); return l.length ? `<h3 class="titreg">${t}</h3><div class="gr liens">${l.map(ligneLien).join("")}</div>` : ""; };
    L.length ? x.feuille(`<h2>Liens créés</h2><div class="listel">${sorte("Une personne", 0)}${sorte("Plusieurs", 1)}</div>${gros(ic("plus") + "Nouveau lien", "liengroupe", "vide2")}`) : ACT.liengroupe(x);
  },
  lienq(x, b) { const q = GROUPES[x.qui].lienq = +b.dataset.i; b.parentNode.style.setProperty("--k", q); x.coche(b); $(".lienval", x.el).dataset.q = q; },
  lienv(x, b) { GROUPES[x.qui].lienv = +b.dataset.i; b.parentNode.style.setProperty("--k", b.dataset.i); x.coche(b); },
  liencree(x) { const g = GROUPES[x.qui], q = g.lienq; g.lienn = (g.lienn || 0) + 1; g.liens.unshift({ q, v: q ? g.lienv || 0 : 0, code: hasard(22), n: "", r: g.lienn }); ACT.lienscrees(x); },
  liencopie(x, b) { navigator.clipboard?.writeText("https://shhgone.com/g#" + b.closest(".lient").dataset.c).catch(() => {}); x.fait(b, "Lien copié"); },
  lienpart(x, b) { const url = "https://shhgone.com/g#" + b.closest(".lient").dataset.c; navigator.share ? navigator.share({ url }).catch(() => {}) : ACT.liencopie(x, b); },
  liensup(x, b) { const g = GROUPES[x.qui], i = g.liens.findIndex((l) => l.code === b.closest(".lient").dataset.c), [l] = g.liens.splice(i, 1); ACT.lienscrees(x); x.dit("Lien supprimé", true, 0, "trash"); x.defais = () => { g.liens.splice(i, 0, l); if ($(".feuille .listel,.feuille .lienval", x.el)) ACT.lienscrees(x); return true; }; },
  // Lien d'un groupe : preuve anti-robot calculée sur le téléphone, la même qu'à la création du compte, puis la demande.
  entreelien(x, { n, canal, plein }) { x.inviteP = plein; x.feuille(`<div class="dessinf">${duo2(canal ? "megaphone-simple" : "users-three")}<p><b>${esc(n)}</b>Invitation au ${canal ? "canal" : "groupe"}</p></div>${gr(`<div class="robot" role="status">${ic("shield-check")}<span>Anti-robot<small>Vérification en cours…</small></span><i><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="10" pathLength="1"/></svg>${ic("check")}</i></div>`)}${gros("Demander à entrer", "entreedem", "", "disabled")}`);
    const r = $(".robot", x.el); setTimeout(() => { if (!r.isConnected) return; r.classList.add("faite"); $("small", r).textContent = "Vérifié par ce téléphone"; $("[data-a=entreedem]", x.el).disabled = false; }, 1800); },
  entreedem(x) { x.feuille(`<div class="dessinf">${x.inviteP ? duo2("hourglass-medium") : duo2("check-circle")}<p><b>${x.inviteP ? "Trop de demandes pour l'instant" : "Demande envoyée"}</b>${x.inviteP ? "Réessayez plus tard." : "Un administrateur doit l'accepter."}</p></div>${gros("OK", "ferme")}`); },
  membre(x, b) {
    const k = b.dataset.k, g = GROUPES[x.qui], a = g.a.includes(k), ami = CONTACTS.includes(k) || PROCHES.has(k); x.membre = k;
    x.feuille(`${hautFiche(k, { coin: "", actes: ami ? joindre(k) : [["plus", "Ajouter", `data-a="ajouter" data-k="${k}"`], ["chat-circle-dots!", "Message", `data-a="ouvre" data-k="${k}"`]] })}${g.a.includes("moi") ? `<button class="ligne" data-a="admin">${a ? "Retirer le rôle d'administrateur" : "Nommer administrateur"}</button><button class="ligne d" data-a="retirem">Retirer du ${g.canal ? "canal" : "groupe"}</button>` : ""}<button class="ligne d" data-a="signaler" data-k="${k}" ${SIGNALES.has(k) ? "disabled" : ""}>${SIGNALES.has(k) ? "Déjà signalé" : "Signaler"}</button>`);
  },
  admin(x) { const g = GROUPES[x.qui], a = g.a.includes(x.membre); g.a = a ? g.a.filter((k) => k !== x.membre) : [...g.a, x.membre]; poseSys(x, evt("star", NOMS[x.membre], a ? "N'est plus administrateur" : "Nommé administrateur", { k: x.membre })); x.ferme(); relit(x); },
  retirem(x) { const g = GROUPES[x.qui]; g.m = g.m.filter((k) => k !== x.membre); g.a = g.a.filter((k) => k !== x.membre); poseSys(x, evt("sign-out", NOMS[x.membre], `Retiré du ${g.canal ? "canal" : "groupe"}`, { k: x.membre })); x.ferme(); relit(x); },
  entre(x, b) { entrer(x, [b.closest(".dem").dataset.k]); }, toutaccepter(x) { entrer(x, GROUPES[x.qui].d.map((d) => d[0])); },
  entrepas(x, b) { const g = GROUPES[x.qui], k = b.closest(".dem").dataset.k; replie(b.closest(".dem"), () => { g.d = g.d.filter((d) => d[0] !== k); relit(x); }); },
  demgroupe(x, b) { const k = b.dataset.k, n = GROUPES[x.qui].d.find((d) => d[0] === k)[1]; x.membre = k; x.feuille(`${nomPersonne(k)}${n ? `<p class="citem">${n}</p>` : ""}<button class="ligne d" data-a="bloqueg">Refuser et bloquer</button>`); },
  bloqueg(x) { const g = GROUPES[x.qui], k = x.membre, l = $(`.dem[data-k="${k}"]`, x.el), fin = () => { g.d = g.d.filter((d) => d[0] !== k); relit(x); }; x.ferme(); l ? replie(l, fin) : fin(); },
  // fichiers
  image(x, b) { const [t, f] = PELLICULE[b?.dataset.i] || [0, 0]; x.photo = t ? teintee(t) : ""; x.prise = null; x.film = f; x.muet = false; x.selfie = false; x.feuille(`${aOuvrir(`<img class="apercu" src="${x.photo || paysage}" alt="${x.film ? "Vidéo" : "Photo"} choisie">${x.film ? lecteur(x.film) : ""}`, x.film ? "la vidéo" : "la photo")}${$(".prisevue", x.el) ? `<p class="marquep">${x.film ? "Vidéo" : "Photo"} du téléphone, sans marque</p>` : ""}${envois(x)}`); $(".prisevue", x.el)?.remove(); },
  photoune(x) { const h = marque(x); x.ferme(); x.ajoute((x.film ? unique(1) : UNIQUE) + h, h && "pris"); x.film = 0; },
  // Écoute unique : ni pause ni retour ; fin, autre vocal, sortie de la discussion ou de l'app effacent le vocal chez les deux.
  ecouteune(x, b) {
    const m = b.closest(".b"), D = 8, t0 = performance.now(); if (x.joue) x.ecoute(x.joue); b.remove(); m.classList.add("msgouv");
    $(".unique", m).outerHTML = `<div class="voc joue1">${ic("microphone!")}${onde(30, 5)}<time></time></div>`; const v = $(".voc", m), h = $("time", v);
    const tic = (t) => { if (!m.isConnected) return; const p = Math.max(0, t - t0) / 1000 / D; if (p >= 1 || x.joue || !v.isConnected) return vueUne(m); v.style.setProperty("--av", p); h.textContent = "0:0" + Math.ceil(D * (1 - p)); requestAnimationFrame(tic); }; requestAnimationFrame(tic);
  },
  // Viseur d'une discussion : celui d'un Moment, plus le sélecteur du système ; la photo choisie n'a jamais la marque.
  photo(x) { if (x.moment) return ACT.viseurm(x); if (horsPortee(x, "photo")) return; viseur(x, { nom: "Appareil photo", c: `vdisc ${x.ecran ? "ecranv" : ""}`, tete: "<span></span>", avant: `<nav class="pellicule" aria-label="Photos du téléphone">${PELLICULE.map(([t, f], i) => `<button data-a="image" data-i="${i}" aria-label="${f ? "Vidéo" : "Photo"} du téléphone"><img src="${paysage}" alt="" style="filter:hue-rotate(${t}deg)">${f ? `<i>0:${f}</i>` : ""}</button>`).join("")}</nav>`, gauche: `<button class="rond verre galerie" data-a="image" aria-label="Toutes les photos du téléphone">${ic("image")}</button>`, modes: 2, max: 300 }); },
  flash(x, b) { const on = b.getAttribute("aria-pressed") !== "true"; b.setAttribute("aria-pressed", on); $(".prisevue", x.el).classList.toggle("eclairee", on); },
  fermeviseur(x) { x.film = 0; x.moment = false; x.sort($(".prisevue", x.el), { opacity: 0 }, T1); x.ecran = false; }, tournevis(x) { const v = $(".prisevue", x.el); x.selfie = !x.selfie; $(":scope>img", v).src = x.selfie ? autoportrait() : paysage; },
  declenche(x) { const v = $(".prisevue", x.el); if (!x.film) v.classList.add("eclair"); x.plus(() => { v.remove(); ACT.prise(x); }, 260); },
  // Photo prise dans l'app : jamais dans la galerie. Au moindre doute (écran, feuille imprimée), elle part sans marque.
  prise(x) { x.photo = x.selfie ? autoportrait() : ""; x.modifiee = false; x.muet = false; x.prise = x.ecran ? "doute" : "18:07"; x.ecran = false; ACT.apercupris(x); },
  apercupris(x) { const quoi = x.film ? "Vidéo" : "Photo", sans = { doute: [["image", "Écran ou papier photographié :", "la mention « Prise à l'instant » n'est pas posée"]] }[x.prise];
    x.feuille(`${aOuvrir(`<img class="apercu" src="${x.photo || paysage}" alt="${quoi} prise à l'instant">${x.film ? lecteur(x.film, x.muet) : ""}`, x.film ? "la vidéo" : "la photo", `<button data-a="retouche">${ic("pencil-simple")}Modifier</button>`, "instant")}${sans ? `<p class="marquep">${ic("image")}Sans la mention « Prise à l'instant »${PI}</p>${dits(sans)}` : `<p class="marquep ok">${ic("camera")}Prise à l'instant${x.modifiee ? `<i>${ic("pencil-simple")}Modifiée</i>` : ""}</p>`}${x.film && voixDefaut !== "Normale" ? `<p class="marquep">${ic("user-sound")}Voix modifiée : ${voixDefaut}</p>` : ""}${envois(x)}`); },
  // La barre d'appel se replie en poignée, sans Raccrocher, pour ne pas raccrocher sans le vouloir.
  plietouches(x, b) { b.parentNode.classList.toggle("plie"); },
  cachecams(x, b) { const on = b.getAttribute("aria-pressed") !== "true"; b.setAttribute("aria-pressed", on); $(".cazes", x.el).classList.toggle("sansp", on); },
  // Le téléphone écrit le vocal : on le lit quand on ne peut pas l'écouter. Rien ne sort du téléphone.
  transcrit(x, b) { const p = b.closest(".peau,.ecoutea"), t = $(".transc", p); b = $(".lire", p); grandit(p, () => { if (t) t.remove(); else $(".voc", p).insertAdjacentHTML("afterend", `<p class="transc" data-a="transcrit">On se retrouve devant la gare à 19 h, j'ai les billets.</p>`); b.setAttribute("aria-expanded", !t); }); },
  // Réactions : tout ou un seul émoji. Un canal cache ses lecteurs : seulement les nombres.
  quireac(x, m, e = "") { if (x.nom !== "conversation") return; if (GROUPES[x.qui].canal && !GROUPES[x.qui].a.includes("moi")) return x.dit("Dans un canal, personne ne voit qui réagit"); const rs = JSON.parse(m.dataset.rs), n = rs.reduce((s, z) => s + z[1].length, 0); x.qreac = m;
    x.feuille(`<h2>Réactions</h2><div class="filtrer" role="radiogroup"><button role="radio" aria-checked="${!e}" data-a="filtrereac" data-e="">Toutes <b>${n}</b></button>${rs.map(([k, q]) => `<button role="radio" aria-checked="${k === e}" data-a="filtrereac" data-e="${k}">${emo(k)}<b>${q.length}</b></button>`).join("")}</div><div class="quir">${ACT.lignesreac(rs, e)}</div>`); },
  lignesreac: (rs, e) => { const l = rs.filter(([k]) => !e || k === e); return [...new Set(l.flatMap((z) => z[1]))].map((p) => `<div class="qr1">${av(p)}<span>${p === "moi" ? "Vous" : NOMS[p]}</span>${l.filter((z) => z[1].includes(p)).map((z) => emo(z[0])).join("")}</div>`).join(""); },
  filtrereac(x, b) { x.coche(b); $(".quir", x.el).innerHTML = ACT.lignesreac(JSON.parse(x.qreac.dataset.rs), b.dataset.e); },
  // Appui long sur la pastille : la langue a été mal reconnue, ou on en veut une autre. Le choix vaut pour toute la discussion.
  langues(x) { x.lang ||= ["en", "fr"]; x.sens = 0; x.feuille(`<h2>Traduction</h2><div class="lgp" role="radiogroup">${["Message en", "Traduit en"].map((t, i) => `<button role="radio" aria-checked="${!i}" data-a="sens" data-i="${i}"><small>${t}</small><b>${nomLangue(x.lang[i])}</b></button>`).join(ic("arrow-right"))}</div><label class="cherche">${ic("magnifying-glass")}<input data-s="langue" placeholder="Rechercher" aria-label="Rechercher une langue" autocomplete="off"></label><div class="langs">${listeLangues(x)}</div>`); },
  sens(x, b) { x.coche(b); x.sens = +b.dataset.i; $("[data-s=langue]", x.el).value = ""; $(".langs", x.el).innerHTML = listeLangues(x); $(".langs", x.el).scrollTop = 0; },
  langue(x, b) { x.lang[x.sens] = b.dataset.c; $$(".lgp b", x.el)[x.sens].textContent = nomLangue(b.dataset.c); $("[data-s=langue]", x.el).value = ""; $(".langs", x.el).innerHTML = listeLangues(x); $(".langs", x.el).scrollTop = 0; $$(".trb.lg", x.el).forEach((t) => $$("b", t).forEach((o, i) => { o.textContent = x.lang[i].slice(0, 2).toUpperCase(); })); },
  // Traduction automatique, dite par la bulle ; la pastille EN | FR montre les originaux de toute la conversation.
  traduit(x) { const f = $(".fil", x.el); glisseVers(() => $$(":scope>*", f), () => f.classList.toggle("vo")); },
  debloque(x, b) { x.fait(b, "", () => { b.closest(".idr").classList.add("sort"); setTimeout(() => { BLOQUES.splice(BLOQUES.findIndex((l) => l[0] === b.dataset.k), 1); relit(x); }, 300); }); },
  identites(x) { x.feuille(`<h2>Mes identités${PI}</h2>${dits([["users", "Séparées :", "noms, contacts et discussions"], ["eye-slash", "Les autres", "ne voient pas qu'elles sont à la même personne"], ["timer", "Jetable :", "une à la fois, pour une soirée ou une vente"]])}<div class="idl ids">${IDS.map((d, i) => `<div class="idg"><div class="idp"><div class="idr ${d.hl && i ? "hl" : ""}" aria-current="${i === idc}"><button class="toucher" data-a="idchoix" data-i="${i}" aria-label="${esc(d.n)}"></button><div class="li">${idav(i, 1, 0)}<div class="m"><div class="idn"><b>${esc(d.n)}</b>${idmode(i)}</div><span>@${d.p}</span><span>${idsous(d)}</span></div><button class="idcol" style="--ci:${d.c}" data-a="idcouleur" data-i="${i}" aria-expanded="${idpal === i}" aria-label="${i !== idc && d.nb ? `${d.nb} non lu${d.nb > 1 ? "s" : ""}. ` : ""}Changer la couleur de ${esc(d.n)}"><i>${i !== idc && d.nb && !d.hl ? nbMax(d.nb) : ""}</i></button></div>${d.fin ? prolonge(d, i) : ""}</div><div class="ida"><button data-a="idhors" data-i="${i}">${idacte(i)}</button>${i ? glisseSup("idjette", `data-i="${i}"`) : ""}</div></div></div>${idpal === i ? `<div class="idpal" role="radiogroup" aria-label="Couleur de ${esc(d.n)}">${IDCOULEURS.map(([n, c]) => `<button role="radio" aria-checked="${c === d.c}" aria-label="${n}" data-a="idteinte" data-i="${i}" data-c="${c}" style="--ci:${c}"><i></i></button>`).join("")}</div>` : ""}`).join("")}</div>${idplace()}`);
    const l = $(".ids", x.el); l.addEventListener("pointerdown", (e) => glisseId(x, e)); l.addEventListener("contextmenu", (e) => e.preventDefault()); l.addEventListener("focusin", (e) => { const a = e.target.closest(".ida"); if (a) idouvre(a.closest(".idg"), true); });
    if (!x.idvu && IDS.length > 1) { x.idvu = true; l.children[1].classList.add("montre"); }
  },
  // Un logo touché dit son nom dans une bulle ; s'il manque de place entre deux lignes, elles s'écartent. Logo du mode
  // au-dessus de la ligne, logo jetable en dessous.
  infobulle(x, b) {
    const meme = x.bulle === b; x.finbulle?.(); if (meme) return;
    const g = b.closest(".idg") || b.closest(".dem") || b.closest(".li,.ficha"); if (!g) return;
    const haut = !b.matches(".jl,.bcl"), cote = haut ? "marginTop" : "marginBottom", z = x.el.getBoundingClientRect(), k = x.el.offsetWidth / z.width, n = document.createElement("span");
    n.className = "bulleid" + (haut ? "" : " dessous"); n.setAttribute("role", "status"); n.textContent = b.getAttribute("aria-label"); x.el.append(n);
    let v = g, bord; do { let f = v; while ((f = haut ? f.previousElementSibling : f.nextElementSibling) && !f.offsetHeight); if (f) bord = f.getBoundingClientRect()[haut ? "bottom" : "top"]; else v = v.parentNode; } while (bord === undefined && !v.matches(".feuille,.defile")); bord ??= v.getBoundingClientRect()[haut ? "top" : "bottom"];
    const r0 = g.getBoundingClientRect(), H = n.offsetHeight + 14, manque = Math.max(0, H - (haut ? r0.top - bord : bord - r0.bottom) * k), base = parseFloat(getComputedStyle(g)[cote]);
    // Mesure à la place finale, puis écarte en douceur.
    g.style.transition = "none"; g.style[cote] = base + manque + "px"; const r = g.getBoundingClientRect(), c = b.getBoundingClientRect(); g.style[cote] = base + "px"; g.offsetHeight; g.style.transition = `margin ${T2}ms ${VITE}`; g.style[cote] = base + manque + "px";
    const X = (c.left + c.width / 2 - z.left) * k, l = n.offsetWidth, G = Math.max(24, Math.min(x.el.offsetWidth - l - 24, X - l / 2));
    n.style.left = G + "px"; n.style.top = (haut ? (r.top - z.top) * k - n.offsetHeight - 7 : (r.bottom - z.top) * k + 7) + "px"; n.style.setProperty("--f", X - G + "px"); x.bulle = b;
    const t = setTimeout(() => x.finbulle?.(), 2500); x.finbulle = () => { clearTimeout(t); n.remove(); g.style[cote] = ""; x.bulle = x.finbulle = null; };
  },
  idmode(x, b) { ACT.infobulle(x, b); },
  // La première identité ne se met pas hors ligne : « Ne pas déranger » pour une durée ; les alertes graves passent.
  idhors(x, b) {
    if (b.dataset.i === "0" && !IDS[0].hl) return x.feuille(`<h2>Ne pas déranger</h2><p class="aide">Les messages arrivent sans son ni notification. Les alertes importantes restent actives : appel à l'aide, Famille, sécurité du compte.</p>${["1 heure", "8 heures", "Jusqu'à désactivation"].map((t) => `<button class="ligne" data-a="idcalme" data-t="${t}"><span>${t}</span></button>`).join("")}`);
    const i = +b.dataset.i, d = IDS[i], g = b.closest(".idg"); d.hl = !d.hl; if (!i) { d.calme = 0; return ACT.identites(x); } $(".idr", g).classList.toggle("hl", d.hl && !!i); b.innerHTML = idacte(i); $(".mode", g).outerHTML = idmode(i); idouvre(g, false); if (d.hl) x.dit("Messages conservés 7 jours, puis supprimés"); },
  prisinfo(x, b) { const q = b.dataset.q; x.feuille(`<h2>Prise à l'instant</h2><p class="aide">${q === "moi" ? "Vous avez" : NOMS[q] + " a"} pris cette photo avec l'appareil photo de Shhgone, ${b.dataset.j} à ${b.dataset.h}. Elle ne vient pas de la galerie${b.matches(".mod") ? ". Elle a ensuite été modifiée dans l'app : recadrée, coupée, floutée, avec un dessin ou un texte" : " et n'a pas été retouchée"}. La marque est affichée par l'app, hors de l'image : une image ne peut pas l'imiter. Elle dit « prise avec l'appareil, à cette heure », pas « la scène est vraie ».</p>`); },
  idcalme(x, b) { IDS[0].hl = b.dataset.t; IDS[0].calme = Date.now() + (parseInt(b.dataset.t) || 0) * 36e5; ACT.identites(x); },
  idcouleur(x, b) { idpal = idpal === +b.dataset.i ? -1 : +b.dataset.i; ACT.identites(x); },
  // Une couleur ne sert qu'une fois : choisie ailleurs, les deux s'échangent.
  idteinte(x, b) { const d = IDS[b.dataset.i], o = IDS.find((e) => e !== d && e.c === b.dataset.c); if (o) o.c = d.c; d.c = b.dataset.c; idpal = -1; ACT.identites(x); $$(".onglets .idav", x.el).forEach((e) => (e.outerHTML = idav(idc, 0, 1))); },
  idjette(x, b) { x.sur("Supprimer cette identité ?", "Ses discussions et son nom de compte sont effacés, sur ce téléphone et sur le serveur.", "Supprimer", "idjetteoui", "identites"); x.jette = +b.dataset.i; },
  idjetteoui(x) { IDS.splice(x.jette, 1); idc = 0; nomMoi = NOMS.moi = IDS[0].n; COMPTE.moi = IDS[0].p; x.ferme(); relit(x, true); },
  idchoix(x, b) { const autre = idc !== +b.dataset.i; idc = +b.dataset.i; IDS[idc].nb = 0; nomMoi = NOMS.moi = IDS[idc].n; COMPTE.moi = IDS[idc].p; x.ferme(); relit(x, autre); },
  idneuve(x, b) { const j = b.dataset.j; x.feuille(`<h2>${j ? "Identité jetable" : "Nouvelle identité"}</h2><p class="etiq">Nom de compte</p>${champNom("")}<p class="etiq">Nom affiché</p><div class="champl"><input data-s="idnom" placeholder="${j ? "Vélo à vendre" : "Hugo Martin"}" aria-label="Nom affiché" maxlength="40"></div>${j ? `<div class="viej">${semaines({ fin: Date.now() + SEMAINE })}<p><b>7 jours</b><span>14 au plus</span></p><small>Prolongeable une fois, puis supprimée.</small></div>` : ""}${gros("Créer", "idcree", "", `disabled ${j ? 'data-j="1"' : ""}`)}`); },
  idcree(x, b) { const j = b.dataset.j, p = $("[data-s=nomcpt]", x.el).value; PRIS.add(memeNom(p)); IDS.push({ n: $("[data-s=idnom]", x.el).value.trim() || p, p, e: "Nouvelle", nb: 0, d: [], t: 60 * IDS.length, ...(j ? { fin: Date.now() + SEMAINE, dur: SEMAINE } : {}) }); idc = IDS.length - 1; x.ferme(); relit(x); },
  idprolonge(x, b) { const d = IDS[b.dataset.i]; if ((d.prol || 0) >= PROL_MAX) return; d.prol = (d.prol || 0) + 1; d.fin += SEMAINE; d.dur = (d.prol + 1) * SEMAINE; ACT.identites(x); },
  // En vidéo à plusieurs, toucher une personne l'agrandit ; retoucher revient à tout le monde.
  zoomcaze(x, b) { const c = b.parentNode; if (!c.classList.contains("films")) return; const deja = b.classList.contains("zoom"); $$(".zoom", c).forEach((z) => z.classList.remove("zoom")); b.classList.toggle("zoom", !deja); c.classList.toggle("zoomee", !deja); },
  // Appel à plusieurs : la personne ajoutée sonne, puis entre. Les cases gardent la même taille.
  ajouteappel(x) { const l = vus(CONTACTS).filter((k) => !(x.salle || [x.qui]).includes(k)); x.feuille(`<h2>Ajouter à l'appel</h2>${l.length ? liste(l, "entreappel") : `<p class="vide">Tous les contacts sont déjà membres</p>`}`); },
  entreappel(x, b) { const k = b.dataset.k, e = $(".appel", x.el); x.ferme(); const la = x.salle || [x.qui], f = fache(k, la);
    if (f) return x.dit(`${NOMS[k]} et ${NOMS[f]} se sont bloqués : un seul peut entrer`, 0, 0, "prohibit"); $(".cbt", e)?.remove();
    const cam = $("[data-a=camera]", e), film = cam.getAttribute("aria-pressed") === "true"; $$(".vfond,.moimeme", e).forEach((v) => v.remove()); e.classList.remove("video"); cam.setAttribute("aria-pressed", "false");
    const v = $(".voixrond", e); if (!v.classList.contains("salle")) { v.classList.add("salle"); v.insertAdjacentHTML("beforeend", `<div class="cazes">${caze(x.qui)}</div>`); }
    x.attendus.add(k); $(".cazes", v).insertAdjacentHTML("beforeend", caze(k, true)); x.salle = [...la, k]; if (film) x.camera(); $("h1", e).textContent = `Appel à ${x.salle.length + 1}`; x.sonnent(); },
  envoiephoto(x) { if (x.long) { x.long = false; return; } const h = marque(x), m = $("[data-s=legende]", x.el)?.value.trim(); x.ferme(); x.ajoute(laPhoto(x) + h + (x.film && voixDefaut !== "Normale" ? VMOD : "") + (m ? `<p class="leg">${esc(m)}</p>` : ""), (h ? "photo pris" : "photo") + (m ? " avecleg" : "")); x.film = 0; },
  // Dans Lina, le fichier choisi est une photo qui porte un lieu : la feuille le dit, une seule fois, et le lieu n'y reste que si on le veut.
  envoiedoc(x) { if (x.qui === "lina") return x.feuille(`<h2>Cette photo dit où elle a été prise</h2>${aOuvrir(`<img src="${paysage}" alt="Photo choisie" style="width:128px;border-radius:7px">`, "la photo", `<p class="nomdoc"><b>IMG_2041.jpg</b><small>3,2 Mo</small></p>`, "doc")}${gros("Envoyer sans le lieu", "docpart")}${gros("Envoyer tel quel", "docpart", "vide2")}`);
    x.feuille(`<h2>Document${PI}</h2>${dits([["file", "2 Go au plus,", "à deux ou dans un groupe de 10"], ["users", "Groupe plus grand :", "50 Mo au plus"], ["hourglass-medium", "Un gros fichier", `attend ${GROS_H} heures, un seul à la fois`]])}${aOuvrir(pageDoc("Programme.pdf"), "Programme.pdf", `<p class="nomdoc"><b>Programme.pdf</b><small>820 Ko</small></p>`, "doc")}<div class="envois"><button data-a="docpart" data-une="1" aria-label="Envoyer, à voir une seule fois">${UN}Une seule vue</button>${gros("Envoyer", "docpart")}</div>`); },
  // Mon document : je peux l'ouvrir avant de l'envoyer, et après.
  docpart(x, b) { const une = b.dataset.une, att = Object.values(x.fils).map((f) => $("[data-a=stopgros]", f)?.closest(".b")).find(Boolean);
    // Plus de place tant que le fichier d'avant n'est pas reçu : on le dit, sans parler d'espace ni d'offre.
    if (att) return x.feuille(`<div class="dessinf">${duo2("hourglass-medium")}<p><b>Un fichier attend déjà</b>L'envoi sera possible dès que ${$(".docu", att).dataset.n} sera reçu.</p></div>${gros("OK", "ferme")}`); x.ferme(); if (x.qui === "lina") return x.ajoute(docu("IMG_2041.jpg", "3,2 Mo"));
    x.ajoute(docu("Programme.pdf", "820 Ko", "", une) + (une ? "" : `<button class="couvre" data-a="ouvredoc" aria-label="Ouvrir Programme.pdf"></button>`)); },
  // Le pourcentage est dans le rond, à la place de l'icône ; à la fin, le rond montre le résultat.
// Le bouton se replie dans la bulle ; l'anneau autour du fichier porte seul l'avancée, puis une pastille cochée reste. Même geste pour tout fichier.
  telecharge(x, b) {
    const m = b.closest(".b"), d = $(".docu", m), r = $(".rondf", d), une = d.matches(".une"), [taille, u] = d.dataset.t.split(" "), T = parseFloat(taille.replace(",", ".")), fr = (v) => T < 10 ? v.toFixed(1).replace(".", ",") : Math.round(v);
    d.classList.remove("rate"); d.classList.add("charge"); $(".marq.rate", r)?.remove(); $("em", d).textContent = `0 sur ${taille} ${u}`; d.insertAdjacentHTML("beforeend", `<button class="finc" data-a="arretedoc" aria-label="Annuler">${ic("x")}</button>`);
    const h = b.offsetHeight, mt = getComputedStyle(b).marginTop; b.disabled = true; b.style.overflow = "hidden"; b.style.minHeight = 0; b.style.padding = 0;
    b.animate([{ height: h + "px", marginTop: mt, opacity: 1 }, { height: 0, marginTop: 0, opacity: 0 }], { duration: fige() ? 0 : T3, easing: VITE, fill: "forwards" }).onfinish = () => b.remove();
    const t0 = performance.now(), tic = (t) => {
      if (!d.isConnected) return; const p = Math.max(0, Math.min(1, (t - t0) / 2200)); m.style.setProperty("--p", p); $("em", d).textContent = `${fr(p * T)} sur ${taille} ${u}`; if (p < 1) return requestAnimationFrame(tic);
      $(".finc", d).remove(); d.classList.remove("charge"); d.classList.add("surtel"); $("em", d).textContent = une ? "Une seule vue" : d.dataset.t + ", téléchargé"; if (!une) r.insertAdjacentHTML("beforeend", pastf("ok"));
      setTimeout(() => { if (!d.isConnected) return; if (une) return ACT.ouvredoc(x, d); m.insertAdjacentHTML("beforeend", `<button class="couvre" data-a="ouvredoc" aria-label="Ouvrir ${d.dataset.n}"></button>`); }, 750);
    };
    requestAnimationFrame(tic);
  },
  // Le fichier repart de ce téléphone, du début. S'il n'y est plus, on le choisit de nouveau.
  renvoiegros(x, b) { const e = b.closest(".sys"), n = $("b", e).textContent; if (x.sansoriginal) { x.sansoriginal = false; return x.feuille(`<h2>Fichier introuvable</h2><div class="dessinf">${duo2("file")}<p><b>${n}</b> n'est plus sur ce téléphone.</p></div>${gros("Choisir le fichier", "ferme")}`); } e.remove(); envoieGros(x, n, "1,8 Go"); },
  stopgros(x, b) { b.closest(".b").remove(); x.dit("Envoi annulé"); },
  arretedoc(x, b) { const d = b.closest(".docu"); d.outerHTML = docu(d.dataset.n, d.dataset.t, "demande", d.matches(".une")); },
  ouvredoc(x, b) { const m = b.closest(".b"), d = $(".docu", m), une = d.matches(".une"); vision(x, pageDoc(d.dataset.n), une ? m : null, une ? "Effacé en fermant" : ""); },
  voirenvoi(x, b) { const c = b.parentNode, i = $("img", c); vision(x, i ? `<img src="${i.src}" alt="${i.alt}">${$(".lecv", c) ? `<div class="film"><i></i></div>` : ""}` : pageDoc("Programme.pdf"), null, "", i); const v = $$(".vision", x.el).pop(); v.classList.add("avant"); $(".rond", v).innerHTML = ic("caret-left"); $(".rond", v).setAttribute("aria-label", "Précédent"); glisseRetour(x, v); },
  // La fenêtre ressemble au sondage envoyé. Une réponse vide attend toujours en bas : écrire dedans en ouvre une autre.
  sondage(x) { x.feuille(`<h2>Nouveau sondage</h2><div class="sondn"><input class="qn" data-s="sond" placeholder="Poser une question" aria-label="Question" maxlength="120" autocomplete="off">${[1, 2].map(repN).join("")}</div>${gr(`<button role="switch" aria-checked="false" data-a="bascule" data-id="multi">${ic("check")}<span>Plusieurs réponses</span><i class="int"></i></button>`, `<button role="switch" aria-checked="false" data-a="bascule" data-id="cache">${ic("eye-slash")}<span>Résultats à la fin du vote</span><i class="int"></i></button>`)}<p class="etiq">Durée du vote</p>${seg(finsVote(x).map((f) => f[0]), Math.min(1, finsVote(x).length - 1), "segm")}${gros("Envoyer", "envoiesond", "", "disabled")}`); },
  moinsrep(x, b) { b.parentNode.remove(); SAISIE.sond(x); },
  envoiesond(x) { const v = $$(".feuille input", x.el).map((i) => esc(i.value.trim())), m = $("[data-id=multi]", x.el).getAttribute("aria-checked") === "true", [, h] = finsVote(x)[$(".feuille .seg [aria-checked=true]", x.el).dataset.i], z = $("[data-id=cache]", x.el).getAttribute("aria-checked") === "true"; x.ferme(); x.ajoute(sondage(v[0], v.slice(1).filter(Boolean).map((o) => [o, 0]), m, z, h, GROUPES[x.qui].m.length)); compteS($$(".sond", x.el).pop()); },
  vote(x, b) { const s = b.closest(".sond"), on = b.getAttribute("aria-pressed") !== "true"; if (!s.dataset.multi) $$("button", s).forEach((y) => y.setAttribute("aria-pressed", false)); b.setAttribute("aria-pressed", on); compteS(s); },
  renvoyer(x, b) { b.closest(".sys").remove(); ["Tu es là dimanche ?", "On part à 9 h", "Prends un pull"].forEach((t, i) => x.plus(() => x.ajoute(t), i * 160)); },
  fermevision(x) { const v = $(".vision", x.el), m = x.vu, [de, img] = v.de || []; x.sort(v, { opacity: 0 }); if (de?.isConnected && !fige()) $(":scope>img", v)?.animate([{ transform: "none", clipPath: "inset(0 0 round 0px)" }, { ...img, translate: "0 0", scale: 1 }], { duration: T2, easing: VITE, fill: "forwards" }); x.vu = null; if (m) setTimeout(() => vueUne(m), 260); },
  // appels
  supevt(x, b) { const e = b.closest(".evt"), h = e.offsetHeight; e.animate([{ opacity: 1, height: h + "px" }, { opacity: 0, height: h + "px", offset: .5 }, { opacity: 0, height: 0, minHeight: 0, padding: 0, margin: 0 }], { duration: T3, easing: VITE }).onfinish = () => e.remove(); },
  refusepop(x) { tonalite(); $(".popa", x.el).remove(); },
  essaiappel(x) { x.verr = false; x.va("entrant"); },
  essaidehors(x) { x.verr = false; x.va("dehors"); setTimeout(() => x.nom === "dehors" && popAppel(x), 700); },
  essaiverr(x) { x.verr = true; x.va("entrant"); },
  essaicam(x) { x.va("appel", { qui: "lina" }); setTimeout(() => x.nom === "appel" && x.sacamera(), 1500); },
  essaidemande(x) { x.va("discussions"); setTimeout(() => arriveDemande(x, ["leo_v", "Léo", "Salut, c'est Léo du bureau"]), 900); },
  essaimanque(x) { x.va("appel", { qui: "lina" }); setTimeout(() => appelManque(x, "max"), 1500); },
  favori(x, b) { const k = b.dataset.k; if (!FAVORIS.has(k) && FAVORIS.size >= FAVORIS_MAX) { x.dit(`${FAVORIS_MAX} favoris au plus`); return; } FAVORIS.delete(k) || FAVORIS.add(k); b.setAttribute("aria-checked", FAVORIS.has(k)); if (x.nom === "contacts") { $(".favoris", x.el)?.remove(); $(".liste", x.el).insertAdjacentHTML("beforebegin", favoris()); } },
  reduire(x) { x.reduit = true; x.va("conversation"); },
  laissevocal(x) {
    const t = $(".touches", x.el), p = $(".chrono", x.el), t0 = Date.now(), m = () => { const s = Math.floor((Date.now() - t0) / 1000); p.innerHTML = `<i class="rouge"></i>Répondeur <time>${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}</time>`; };
    x.enr = t0; m(); clearInterval(x.sec); x.sec = setInterval(m, 250); t.classList.replace("trois", "duo");
    t.innerHTML = `<button class="ok" data-a="envoierep"><span>${ic("paper-plane-right!")}</span>Envoyer</button><button data-a="jetterep"><span>${ic("trash")}</span>Annuler</button>`;
  },
  jetterep(x) { x.enr = 0; x.va("conversation", { retour: 1 }); },
  envoierep(x) { const s = Math.max(1, Math.round((Date.now() - x.enr) / 1000)); x.enr = 0; x.va("conversation"); x.ajoute(repondeur(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`, s)); },
  rappeler(x) { x.va("appel"); },
  // Caméra arrière : ce que voit le dos du téléphone, jamais en miroir.
  retourne(x, b) { const m = b.closest(".moimeme"), change = () => { m.classList.toggle("dos"); $(":scope>svg,:scope>img", m).outerHTML = m.matches(".dos") ? `<img src="${paysage}" alt="Caméra arrière">` : portrait("m"); }; if (fige()) return change(); m.animate([{ transform: "none" }, { transform: "perspective(900px) rotateY(90deg)" }], { duration: 170, easing: "ease-in" }).onfinish = () => { change(); m.animate([{ transform: "perspective(900px) rotateY(-90deg)" }, { transform: "none" }], { duration: 260, easing: VITE }); }; },
  // verrou
  // « Tout effacer » : par Réglages, Compte, ou un geste rapide (éteint par défaut). « Confirmer » requis, puis immédiat.
  toutsur(x) { x.sur("Tout effacer ?", TOUT, "Confirmer", "toutva", "ferme"); },
  toutva(x) { x.ferme(); toutEfface(x); x.va("discussions"); x.dit("Tout a été effacé"); },
  // Dès le geste, tout est caché ; « Annuler » redemande Face ID, puis fait tout revenir. La question reste jusqu'à la réponse.
  // Les appuis en trop, dans la précipitation, sont ignorés pendant 1 s (app.js, « sourd »).
  toutdans(x) { const q = x.qui; navigator.vibrate?.(ALERTE); videTout = true; x.va("discussions"); x.sur("Tout effacer ?", TOUT, "Confirmer", "toutva", "toutnon"); $(".feuille:last-of-type", x.el).dataset.reste = q; },
  toutnon(x) { const q = $("[data-reste]", x.el).dataset.reste; x.ferme(); scanne(x, () => { videTout = false; x.va("conversation", { qui: q }); }); },
  // Hors de l'app : la même question, posée sur l'écran verrouillé.
  coup(x) {
    if ($(".alerte", x.el)) return; clearTimeout(x.coups?.t); const n = (x.coups?.n || 0) + 1;
    if (n < 5) return void (x.coups = { n, t: setTimeout(() => (x.coups = null), 500) });
    x.coups = null; x.sourd = Date.now() + 1000; navigator.vibrate?.(ALERTE); const e = $(".ecran", x.el); e.classList.add("alarme");
    e.insertAdjacentHTML("beforeend", `<div class="alerte" role="alertdialog" aria-label="Tout effacer ?"><b>Tout effacer ?</b><span>${TOUT}</span><div class="deux"><button class="p danger" data-a="alerteoui">Confirmer</button><button data-a="alertenon">Annuler</button></div></div>`);
  },
  alerteoui(x) { toutEfface(x); finAlerte(x, ic("check") + "Tout a été effacé"); },
  alertenon(x) { finAlerte(x, "Rien n'est effacé"); },
  // Ce qui n'est pas encore effacé dans cette conversation, et les groupes partagés avec la personne.
  // Recherche dans la conversation : les bulles sans le mot s'estompent.
  // Changement de téléphone ou récupération du compte : la conversation le dit et la personne n'est plus « confirmée ».
  // Ce que voit la personne à qui on demande.
  essaivrai(x) { x.va("conversation", { qui: "lina" }); setTimeout(() => { const f = $(".fil", x.el); f.insertAdjacentHTML("beforeend", bulle(0, BIENTOI + `<button class="dansb" data-a="essaivraioui">${ic("user-focus")}Oui, c'est moi<em class="reste30" aria-hidden="true">30</em></button>`, "18:07", { c: "preuve" })); f.scrollTo({ top: f.scrollHeight, behavior: "smooth" }); let r = 30; const e = $$(".reste30", f).pop(), t = setInterval(() => { if (!e.isConnected) return clearInterval(t); if (--r) return void (e.textContent = r); clearInterval(t); e.parentNode.outerHTML = `<div class="bientoi">${REPONDU("Temps écoulé", "passe")}</div>`; }, 1000); }, 600); },
  // Lina est confirmée mais ce n'est pas elle qui répond à la demande de visage ; chaque essai montre le cas suivant.
  essaiqui(x) { VERIF.add("lina"); PERDU.delete("lina"); x.va("conversation", { qui: "lina" }); x.manquee = 0; x.pirate = ["La réponse vient d'un autre téléphone.", "voleur", "Un visage ou une empreinte a été ajouté sur son téléphone."][CAS.n++ % 3]; ACT.vrai(x); },
  essaivraioui(x, b) { b.outerHTML = `<div class="bientoi">${REPONDU("Identité confirmée")}</div>`; },
  // Notifications d'une seule personne ou d'un groupe : « Par défaut » suit le réglage général.
  notifde(x) { const q = x.qui, l = ["Par défaut", ...OPT.notif[2], "Aucune notification"], i = x.muet[q] ? 4 : NOTIFS[q] == null ? 0 : NOTIFS[q] + 1; x.feuille(`<h2>Notifications</h2><div role="radiogroup" aria-label="Notifications">${l.map((v, j) => `<button class="ligne" role="radio" aria-checked="${i === j}" data-a="notifdev" data-i="${j}"><span>${v}</span><i class="rad">${ic("check")}</i></button>`).join("")}</div>`); },
  notifdev(x, b) { const i = +b.dataset.i, q = x.qui; x.muet[q] = i === 4; if (i < 4) { if (i) NOTIFS[q] = i - 1; else delete NOTIFS[q]; } x.coche(b); setTimeout(() => { x.ferme(); if (x.nom === "groupe") relit(x); }, 220); },
  quandmeme(x) { OSES.add(x.qui); x.ferme(); x.retenu?.(); x.retenu = null; },
  verifok(x) { reconnu(x); x.ferme(); },
  essaichange(x) { alerteCompte(x, grave("lina", "device-mobile", "Lina a changé de téléphone", "Vérifiez l'identité de Lina avant tout échange sensible.")); },
  essairecup(x) { alerteCompte(x, grave("lina", "key", "Lina a récupéré son compte", "Avec sa clé de récupération, sur un nouveau téléphone. Identité à vérifier.", "fort")); },
  // La personne suivie est alertée quand on regarde sa position ou ses trajets passés.
  // Bloquée : rien n'a été pris. Réussie, ou dans le doute : en rouge.
  essaicapture(x) { x.va("conversation", { qui: "awa" }); setTimeout(() => { $(".fil", x.el).insertAdjacentHTML("beforeend", [["chat"], ["message"], ["photo", 1, 2], ["ecran"]].map((c) => capture("awa", ...c)).join("")); verifie(x); }, 500); },
  bloqueh(x) { x.sur(`Bloquer ${NOMS[x.qui]} ?`, "Les messages sont effacés des deux côtés. Cette personne ne peut plus écrire, avec aucune de ses identités, et voit qu'elle est bloquée.", "Bloquer", "bloqueoui"); },
  cadreok(x) { photoMoi = x.cadreok(); $(".vision", x.el).remove(); relit(x); },
  essairegarde(x) { x.va("discussions"); previens(x, "papa", "map-pin", "A vu ma position"); },
  secoursle(x) { x.feuille(`<h2>Clé de récupération</h2>${champCle}${gros("Continuer", "secoursok", "", "disabled")}`); },
  secoursok(x) { x.ferme(); x.va("secours2"); },
  secoursfait(x, b) { x.sur(b.dataset.t, b.dataset.d, b.dataset.o, "secoursfin"); },
  secoursfin(x) { x.ferme(); x.va("secours"); x.dit("Terminé. Les contacts sont informés."); },
  fermecom(x, b) { commune.add(b.dataset.k); retireBarre(x, b.closest(".finb")); },
  pasappel(x) { x.dit("Appels entre contacts seulement", 0, 0, "phone-x"); },
  mesnotes(x) { x.va("conversation", { qui: "notes" }); },
  // Photo anti-capture : floue, elle ne se révèle que sous le doigt. Une capture d'écran n'en prend qu'un morceau.
  anti(x) {
    x.ferme(); x.el.insertAdjacentHTML("beforeend", `<div class="vision anti"><div class="antic"><img class="flou" src="${paysage}" alt=""><img class="net" src="${paysage}" alt="Photo anti-capture"></div><p>Glisser pour voir</p><button class="gros vide" data-a="finanti">Fermer</button></div>`);
    const c = $(".antic", x.el), n = $(".net", c); c.onpointermove = c.onpointerdown = (e) => { const r = c.getBoundingClientRect(); n.style.setProperty("--x", (e.clientX - r.left) / r.width * 100 + "%"); n.style.setProperty("--y", (e.clientY - r.top) / r.height * 100 + "%"); n.classList.add("vu"); }; c.onpointerup = c.onpointerleave = () => n.classList.remove("vu");
  },
  finanti(x) { $(".anti", x.el).remove(); },
  // Nettoyer vide la discussion ; Supprimer la retire aussi de la liste ; rien ne reste sur le serveur. Chez moi ou chez
  // les deux, puis confirmation. Notes : pas de choix.
  nettoyer(x, b, sup) { const g = GROUPES[x.qui], n = NOMS[x.qui], s = sup ? 'data-sup="1"' : ""; if (x.qui === "notes") return ACT.nettconf(x, { dataset: {} }); x.feuille(`<h2>${sup ? "Supprimer" : "Nettoyer"} la discussion</h2><div class="ouquoi">${ouEff("user", "Pour moi", g ? "Le groupe garde la sienne" : `${n} garde la sienne`, "nettconf", s)}${ouEff("users", g ? "Pour tous" : "Pour les deux", g ? "Vos messages, chez chacun" : `Tout s'efface aussi chez ${n}`, "nettconf", `data-tous="1" ${s}`)}</div>`); },
  nettconf(x, b) { const q = x.qui, g = GROUPES[q], tous = b.dataset.tous && q !== "notes", sup = b.dataset.sup, n = $$(".b:not(.efface)", x.filDe(q)).length, quoi = q === "notes" ? `${n} note${n > 1 ? "s" : ""}` : `${n} message${n > 1 ? "s" : ""}`;
    x.feuille(ouiNon(sup ? "Supprimer la discussion ?" : `Effacer ${quoi} ?`, q === "notes" ? "Sur ce téléphone" : !tous ? "Sur ce téléphone seulement" : g ? "Ici, et vos messages chez tous les membres" : `Ici et chez ${NOMS[q]}`, "vide", sup ? 'data-sup="1"' : "", sup ? "Supprimer" : "Effacer")); },
  medias(x) { x.feuille(`<h2>Photos et fichiers</h2><p class="aide">Ce qui n'est pas encore effacé.</p><div class="grillem">${[[scene, "52 min", .86], [scene, "23 h", .96], [`<span class="fichm">${rondf(fichier("Devis.pdf"))}Devis.pdf</span>`, "6 j", .85]].map(([c, r, p]) => `<span class="tuile">${c}<small class="reste"><i style="--p:${p}"></i>${r}</small></span>`).join("")}</div>`); },
  communs(x) { const q = x.qui, l = communs(q); x.feuille(`<h2>Groupes en commun</h2><div class="choixc">${l.map((k) => `<button class="li" data-va="conversation" data-q="${k}">${av(k)}<span class="m"><b>${NOMS[k]}</b></span></button>`).join("")}</div>${gros("Créer un groupe avec " + NOMS[q], "@nvgroupe")}`); },
  codeannule(x) { x.va(x.code.retour || "verrou", { retour: 1 }); },
  chiffre(x, b) {
    const c = x.code, n = b.dataset.n; if (c.v.length === 4) return; c.v = n === "x" ? c.v.slice(0, -1) : c.v + n; const p = $$(".points i", x.el); p.forEach((i, j) => i.classList.toggle("on", j < c.v.length));
    if (c.v.length === 4) setTimeout(() => { if (c.f(c.v) === false && x.code === c) { c.v = ""; p.forEach((i) => i.classList.remove("on")); const z = $(".points", x.el); z.animate([0, -12, 11, -8, 6, 0].map((d) => ({ transform: `translateX(${d}px)` })), 380); } }, 160);
  },
  // compte
  // Changer de téléphone (D42-225) : ce téléphone donne un code que le nouveau tape, comme « Mon compte » du site.
  // Nouveau code toutes les 2 minutes.
  nouvtel(x) {
    x.feuille(`<div class="tel2">${ic("device-mobile")}</div><h2>Changer de téléphone</h2><dl><dd>Sur le nouveau téléphone : installer Shhgone, se connecter avec la passkey, puis saisir ce code. Ce téléphone sera déconnecté et vidé.</dd></dl><div class="codetel" role="timer"><svg aria-hidden="true"><rect pathLength="1"/><rect pathLength="1"/></svg>${"<i><b></b></i>".repeat(8)}</div>${gros("Annuler", "ferme", "vide2")}`);
    const c = $(".codetel", x.el), cases = $$("i", c); let s = 120;
    // Les chiffres changent un à un : l'ancien sort par le haut, le nouveau entre par le bas.
    const neuf = (d = 0) => { const n = Array.from(crypto.getRandomValues(new Uint8Array(8)), (v) => v % 10); c.setAttribute("aria-label", n.join(" ")); cases.forEach((k, i) => { const a = $("b", k), b = document.createElement("b"); b.textContent = n[i]; if (!d || fige()) return a.replaceWith(b); k.append(b); const t = { delay: i * 90, duration: 460, easing: VITE, fill: "both" }; a.animate([{}, { transform: "translateY(-105%)", opacity: 0 }], t).onfinish = () => a.remove(); b.animate([{ transform: "translateY(105%)", opacity: 0 }, {}], t); }); };
    const tic = () => { if (!c.isConnected) return; if (s < 0) { s = 120; neuf(1); } c.style.setProperty("--p", s / 120); s--; setTimeout(tic, 1000); }; neuf(); tic();
  },
  mesdonnees(x) { scanne(x, () => x.va("compte")); },
  // Clé derrière Face ID ; l'ancienne vaut jusqu'à ce que la nouvelle soit vérifiée.
  voircle(x) { scanne(x, () => { x.cle = ""; ACT.cle(x); }); },
  nouvcle(x) { x.sur("Remplacer la clé de récupération ?", "L'ancienne clé ne fonctionnera plus dès que la nouvelle aura été vérifiée.", "Remplacer", "nouvcleoui", "ferme"); }, nouvcleoui(x) { x.ferme(); scanne(x, () => { x.cle = cleNeuve(); ACT.cle(x); }); },
  changenom(x) { x.feuille(`<h2>Nom de compte</h2><p class="aide">1 changement par an. L'ancien nom reste bloqué 30 jours.</p>${champNom(COMPTE.moi)}${gros("Changer", "changeok", "", "disabled")}`); },
  changeok(x) { COMPTE.moi = $("[data-s=nomcpt]", x.el).value.trim(); x.ferme(); relit(x); },
  // Une clé neuve : copiée ou notée, puis un de ses groupes est retapé avant de continuer.
  cle(x) {
    const neuve = x.nom === "bienvenue" || x.cle;
    x.feuille(`<h2>Clé de récupération${PI}</h2>${dits([["device-mobile", "Téléphone perdu :", "elle rouvre le compte"], ["warning", "À garder en lieu sûr :", "nous ne l'avons pas"]])}<p class="clef">${(x.cle || CLE).split("-").map((g, i) => `<span><i>${i + 1}</i>${g}</span>`).join("")}</p>${neuve ? `<div class="deux seul" data-reste="cle"><button class="p" data-a="clecopie">Copier</button></div>` : gros("Copier", "clecopie")}`);
  },
  clecopie(x, b) { navigator.clipboard?.writeText(x.cle || CLE).catch(() => {}); const d = b.closest("[data-reste]"); if (!d || d.children[1]) return x.fait(b, "Copié"); x.fait(b, "Copié", () => { d.insertAdjacentHTML("beforeend", `<button class="p" data-a="cleverif">Suivant</button>`); b.textContent = "Copier"; b.classList.remove("faitb"); b.style.minWidth = ""; d.offsetWidth; b.classList.remove("p"); d.classList.remove("seul"); d.lastChild.focus({ preventScroll: true }); }); },
  // Le groupe est juste : la clé remplace l'ancienne seulement maintenant.
  clebonne(x) { const inscrit = x.nom === "bienvenue", neuve = x.cle; x.cle = ""; if (neuve) CLE = neuve; x.ferme(); inscrit ? x.va("guide") : x.dit("Clé remplacée. L'ancienne ne fonctionne plus.", 0, 0, "key"); },
  cleverif(x) {
    const n = crypto.getRandomValues(new Uint8Array(1))[0] % 8; x.groupe = n;
    x.feuille(`<h2>Vérifier la clé</h2><p class="aide">Saisir le groupe ${n + 1}.</p><div class="clef verifc">${Array.from({ length: 8 }, (_, i) => i === n ? `<label><i>${i + 1}</i><input data-s="cleg" maxlength="4" aria-label="Groupe ${i + 1}" autocapitalize="characters" autocomplete="off" spellcheck="false"></label>` : `<span><i>${i + 1}</i><u></u></span>`).join("")}</div><p class="clerr" role="status"></p><div class="deux seul" data-reste="cle"><button data-a="cle">Précédent</button></div>`);
    $("[data-s=cleg]", x.el).focus({ preventScroll: true });
  },
  supprcompte(x) { x.sur("Supprimer mon compte ?", "Supprimé tout de suite, sans retour possible : discussions, contacts et nom de compte.", "Supprimer", "fincpt", "ferme"); }, fincpt(x) { x.va("bienvenue"); envol(x, "premier"); },
  essaidl(x) { x.va("conversation", { qui: "max" }); const f = $(".fil", x.el); f.insertAdjacentHTML("beforeend", bulle(0, docu("Plan.pdf", "3,1 Mo", "rate"), "18:20", { c: "fic" })); f.scrollTop = 1e6; },
  repersonne: (x) => ($(".perso", x.el).innerHTML = perso()), pcible(x, b) { pcible = +b.dataset.i; pbout = 0; ACT.repersonne(x); }, pbout(x, b) { pbout = +b.dataset.i; ACT.repersonne(x); },
  pgenre(x, b) { const m = +b.dataset.i, P = PERSO.moi, c0 = P.n?.c[0] ?? 0; P.n = { m, c: m === 2 ? lettresDe(nomMoi).map(() => c0) : m ? [c0, c0 === 2 ? 0 : 2] : [c0] }; pbout = 0; ACT.repersonne(x); },
  pcoul(x, b) { const P = PERSO.moi, i = b.dataset.i === "" ? null : +b.dataset.i; if (pcible !== 1) P[pcible ? "f" : "p"] = i; else if (P.n?.m === 2) P.n.c[pbout] = i; else if (i === null) P.n = null; else if (P.n) P.n.c[pbout] = i; else P.n = { m: 0, c: [i] }; ACT.repersonne(x); },
  essaiface(x, b) { essaiRate = !essaiRate; b.setAttribute("aria-checked", essaiRate); },
  offre(x, b) { const f = b.parentNode; f.scrollTo({ left: +b.dataset.i ? f.scrollWidth : 0, behavior: fige() ? "auto" : "smooth" }); },
  confortoui(x) { confortOn = true; confortFin = false; x.va("confort"); },
  // Passer à Premium est immédiat ; passer à Confort attend la fin déjà payée, et s'annule d'ici là.
  autreoffre(x) { const i = 1 - offre, o = OFFRES[i], lg = (l) => l.map(([g, t]) => `<div>${ic(g)}<span>${t}</span></div>`);
    x.feuille(`<h2>Passer à ${o.n}</h2>${i ? gr(...lg([...o.l, ["hourglass-medium", "Moments visibles 15 jours"]]))
      : `<h3 class="titreg">Gardé</h3>${gr(...lg(o.l))}<h3 class="titreg">Retiré le 25 janvier</h3><div class="retire">${gr(...lg([...OFFRES[1].l, ["hourglass-medium", "Moments : 7 jours au lieu de 15"]]))}</div>`}${gros(i ? "Continuer" : "Passer à Confort", "offreprend")}`); },
  offreprend(x) { confortFin = false; if (offre) offreSuite = 0; else { offre = 1; offreSuite = null; } x.ferme(); relit(x); },
  offregarde(x) { offreSuite = null; relit(x); x.dit(`${OFFRES[offre].n} est gardé`); },
  comparer: (x) => x.feuille(`<h2>Comparer les offres</h2>${compare()}`),
  voixconfort(x) { x.va("reglages"); ACT.voix(x); },
  voircon(x) { x.va("conversation", { qui: "lina" }); },
  // Arrêt d'abonnement : rien avant la date payée, rien d'effacé d'un coup ensuite.
  confortstop: (x) => x.feuille(`${apres()}<p class="aide">Le magasin d'apps demande ensuite de confirmer.</p><div class="deux"><button data-a="ferme">Garder</button><button class="p danger" data-a="confortnon">Arrêter</button></div>`),
  confortapres: (x) => x.feuille(apres()),
  confortnon(x) { confortFin = true; offreSuite = null; x.ferme(); relit(x); }, confortreprend(x) { confortFin = false; relit(x); },
  voyons: (x) => x.feuille(`<h2>Ce que nous voyons</h2><dl><dt>Jamais</dt><dd>Le contenu des messages, appels et fichiers, ni vos contacts, ni votre position.</dd><dt>Compte</dt><dd>Le nom de compte s'il permet de vous trouver, et si un abonnement est actif.</dd><dt>Envois et appels</dt><dd>Leur heure, leur durée, leur taille approchée et leur nombre. Ni qui écrit, ni à qui.</dd><dt>Groupes</dt><dd>Leur nombre de membres et les numéros anonymes qui les administrent. Ni nom, ni liste.</dd><dt>Adresse IP</dt><dd>En mémoire pendant la connexion. Sur disque uniquement en cas d'attaque présumée, puis détruite.</dd><dt>Copies de sécurité</dt><dd>Le compte, chiffré, 30 jours. Jamais les messages.</dd><dt>Carte</dt><dd>Affichée par Google, qui voit l'adresse IP et la zone regardée.</dd></dl>`),
  codeouvert: (x) => x.feuille(`<h2>Open source</h2>${gr(`<a class="deuxl" href="https://github.com/Skoow/shhgone" target="_blank" rel="noopener noreferrer">${ic("file")}<span>Lire le code<small>github.com/Skoow/shhgone</small></span>${ic("caret-right")}</a>`, `<a class="deuxl" href="https://github.com/Skoow/shhgone/releases" target="_blank" rel="noopener noreferrer">${ic("shield-check")}<span>Vérifier cette version<small>Sa signature et son empreinte</small></span>${ic("caret-right")}</a>`)}<p class="etiq">Empreinte de la version 1.0</p><div class="lienc emp"><span>4F2A 91C7 D03E 6B58<br>A1F4 2C9D 77E0 15BB</span><button data-a="copieemp" aria-label="Copier l'empreinte">${ic("copy")}</button></div><p class="aide">La même sur GitHub : cette app vient bien de ce code. Sur iPhone, Apple modifie le fichier : seul le code se lit.</p>`), copieemp(x, b) { navigator.clipboard?.writeText("4F2A91C7D03E6B58A1F42C9D77E015BB").catch(() => {}); x.fait ? x.dit("Empreinte copiée", 0, 0, "copy") : 0; },
  licences: (x) => x.feuille(`<h2>Licences</h2><dl><dt>Écritures</dt><dd>Onest, Figtree, Outfit, Nunito, Atkinson Hyperlegible : OFL 1.1</dd><dt>Icônes</dt><dd>Phosphor : MIT</dd><dt>Chiffrement</dt><dd>OpenMLS : MIT. RustCrypto : MIT ou Apache 2.0. hpke-rs : MPL 2.0. blind-rsa-signatures : MIT</dd></dl>`),
  demandenotif: (x) => x.feuille(`<h2>Être prévenu d'un message ?</h2><p class="aide">L'écran affiche le nom, jamais le message. Ce choix est modifiable.</p><div class="deux"><button data-a="ferme">Plus tard</button><button class="p" data-a="ferme">Activer</button></div>`),
  microrefuse: (x) => x.feuille(`<h2>Shhgone n'a pas le micro</h2><p class="aide">À autoriser dans les réglages du téléphone, pour parler ou appeler.</p>${gros("Ouvrir les réglages", "ferme")}`),
  contester: (x) => x.feuille(`<h2>Contester</h2><div class="courrier"><p><span>À</span>contact@shhgone.com</p><p><span>Objet</span><b>Blocage B-4F2K9</b></p><p class="corps">Bonjour,<br>Je conteste ce blocage, car…</p></div><p class="aide">Le numéro ouvre directement ce dossier chez nous. Une personne le relit.</p><a class="gros" href="mailto:contact@shhgone.com?subject=Blocage%20B-4F2K9&body=Bonjour%2C%0D%0AJe%20conteste%20ce%20blocage%2C%20car%20">${ic("chat-text")}Écrire l'e-mail</a>`), rienici: (x) => x.dit("Ouverture du magasin d'apps"),
  essaivide(x) { videTout = !videTout; x.va("discussions"); }, essaihors(x) { horsLigne = !horsLigne; maille = false; if (!horsLigne) for (const nb of x.retard.keys()) x.relance(nb, 0); x.va("discussions"); }, essaimaille(x) { maille = !maille; horsLigne = false; x.va("discussions"); },
  essaiecran(x) { x.va("conversation", { qui: "lina" }); x.ecran = true; ACT.photo(x); },
  infomaille(x) { x.feuille(`<h2>Sans réseau</h2>${dits([["broadcast", "De téléphone en téléphone,", "sans que les relais puissent lire"], ["map-pin", "Passent :", "texte, position, « Je vais bien » ; à portée, vocal court et photo"], ["clock", "Attendent le réseau :", "appels, documents, vidéos, nouveaux contacts"]], "")}`); },
  pasmaille(x, b) { x.dit(b.dataset.r, 0, 0, "broadcast"); },
  // « Je vais bien » : un geste. Depuis Discussions, la famille est prévenue ; dans une discussion, la personne.
  jevaisbien(x, b) { const m = `<span class="jvb">${ic("heart")}Je vais bien</span>`; if (x.nom === "conversation") { x.ferme(); return x.ajoute(m); }
    const f = x.filDe("famille"); f.insertAdjacentHTML("beforeend", bulle(1, m, "18:07", { e: "envoye" })); f.lastElementChild.dataset.neuf = 1; remonte("famille"); x.fait(b, "Envoyé"); },
  guidesuite(x) { x.pas = (x.pas || 0) + 1; x.va(x.pas === GUIDE.length ? "discussions" : "guide"); if (x.pas === GUIDE.length) x.pas = 0; }, guidefin(x) { x.pas = 0; x.va("discussions"); },
  avecle(x) { x.feuille(`<h2>Clé de récupération</h2>${champCle}${gros("Continuer", "tapecode", "", "disabled")}`); },
  tapecode(x) { x.feuille(`<div class="tel2 batt">${ic("device-mobile")}</div><h2>Saisir le code</h2><dl><dd>Il est sur l'ancien téléphone : Mes données, Changer de téléphone.</dd></dl>${casesCode}<p class="clerr" role="status"></p>`); $("[data-s=codetel]", x.el).focus({ preventScroll: true }); },
};
let CLE = "K7QF-3MWX-9RTB-H2VN-6PDZ-4CSE-R3PG-0EFT"; const cleNeuve = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), (v, i) => (i && !(i % 4) ? "-" : "") + "0123456789ABCDEFGHJKMNPQRSTVWXYZ"[v % 32]).join("");
const PRIS = new Set(["lina", "max34", "awa", "hugo"]), ANNU = ["zoe_m", "Zoelie", "martin_l", "marie_d", "marius"];
// Le nom est unique quelle que soit la casse et s'affiche comme écrit.
const memeNom = (n) => n.toLowerCase(), TOUCHES = [["a-z", /[a-z]/], ["A-Z", /[A-Z]/], ["0-9", /\d/], ["_", /_/]];
// Les signes permis sont des touches de clavier : elles s'allument quand on s'en sert ; un signe refusé arrive en rouge.
const casesCode = `<label class="codetel saisi"><input data-s="codetel" inputmode="numeric" maxlength="8" aria-label="Code à 8 chiffres" autocomplete="one-time-code">${'<i class="ici"></i>' + "<i></i>".repeat(7)}</label>`;
const champNom = (v) => `<div class="nomc"><label class="champc"><b>@</b><span class="ecritc"><small class="ditn" aria-hidden="true"></small><input data-s="nomcpt" value="${esc(v)}" placeholder="nom" aria-label="Nom de compte" aria-describedby="regles" autocapitalize="off" autocomplete="off" spellcheck="false" maxlength="24"></span><span class="vuc" aria-hidden="true"><i class="trois"><s></s><s></s><s></s></i>${ic("check")}${ic("x")}</span></label><div class="clavn" aria-hidden="true">${TOUCHES.map(([t]) => `<i>${t.replace("-", "<s></s>")}</i>`).join("")}</div><p class="lu-seul" id="regles" aria-live="polite"></p></div>`;
const SAISIE = {
  maphoto(x, i) { if (i.files[0]) cadrer(x, URL.createObjectURL(i.files[0])); i.value = ""; },
  // Le dernier chiffre suffit : le code part seul. Faux, les cases se vident ; dans la maquette, 00000000 est faux.
  codetel(x, i) {
    const v = i.value = i.value.replace(/\D/g, "").slice(0, 8), c = i.parentNode, l = $$("i", c), dit = $(".clerr", x.el); dit.textContent = ""; l.forEach((k, n) => { k.textContent = v[n] || ""; k.classList.toggle("ici", n === v.length); }); if (v.length < 8) return;
    i.disabled = true; c.classList.add("lie"); setTimeout(() => {
      if (!c.isConnected) return; c.classList.remove("lie");
      if (v === "00000000") { i.disabled = false; i.value = ""; l.forEach((k, n) => { k.textContent = ""; k.classList.toggle("ici", !n); }); dit.textContent = "Code faux ou terminé"; i.focus({ preventScroll: true }); if (!fige()) c.animate([0, -7, 6, -4, 0].map((d) => ({ transform: `translateX(${d}px)` })), 320); return; }
      c.classList.add("bon"); setTimeout(() => { x.ferme(); x.va("discussions"); x.dit("Téléphone relié", 0, 0, "device-mobile"); }, 600);
    }, 900);
  },
  idnom() {},
  tardheure(x) { const j = $(".joursc [aria-checked=true]", x.el), h = $("[data-s=tardheure]", x.el).value, b = $(".feuille .gros", x.el), [a, m] = h.split(":"), q = `${j.dataset.t} à ${+a}:${m}`; b.disabled = !h || (j.dataset.n === "0" && h <= "18:07"); b.textContent = b.disabled ? "Heure passée" : `Envoyer ${q}`; b.dataset.q = q; },
  motprot(x, i) { $("[data-a=motenvoie]", x.el).disabled = i.value.trim().length < 3; },
  mots: (x, i) => { i.nextElementSibling.textContent = i.value.length + "/200"; },
  // Contacts aussitôt ; un nom de compte entier après une pause : le serveur ne répond qu'au nom exact.
  contact: (x, i) => {
    const n = i.value.trim().replace(/^@/, ""), q = sobre(n), l = mesContacts(q), r = $(".resul", x.el), pose = (h) => { r.innerHTML = h; }; clearTimeout(x.cherche); $(".liste", x.el).innerHTML = l;
    i.closest(".nappe").classList.toggle("trouve", !!q); if (!q || CONTACTS.some((k) => memeNom(compte(k)) === memeNom(n))) return pose("");
    if (n.length < 3 || /\W/.test(n)) return pose(l ? "" : `<p class="cherchn">${n.length < 3 ? "3 caractères au moins" : "Lettres sans accent, chiffres et _"}</p>`);
    pose(`<p class="cherchn attend" role="status"><i class="trois"><s></s><s></s><s></s></i>@${esc(n)}</p>`);
    x.cherche = setTimeout(() => {
      const k = ANNU.find((a) => memeNom(a) === memeNom(n)); if (!i.isConnected) return;
      pose(!k ? `<p class="cherchn" role="status"><b>Aucun compte @${esc(n)}</b>Le nom doit être complet, à la lettre près.</p>` : BLOQUEPAR.has(k) ? `<button class="li" disabled>${av(k)}<span class="m"><b>${NOMS[k]}</b><span>Vous avez été bloqué</span></span>${ic("prohibit")}</button>` : `<h3 class="titreg">Hors contacts</h3><button class="li" data-a="ajouter" data-k="${k}">${av(k)}<span class="m"><b>${NOMS[k]}</b><span>@${k}</span></span>${ic("demande")}</button>`);
    }, 600);
  },
  quest: (x, i) => { $(".feuille .gros", x.el).disabled = i.value.trim().length < 3; },
  langue: (x) => { $(".langs", x.el).innerHTML = listeLangues(x); },
  nvnom: (x) => { $("[data-a=creegroupe]", x.el).disabled = !$("[data-s=nvnom]", x.el).value.trim() || !$("[data-a=coche1][aria-checked=true]", x.el); },
  nomgroupe: (x, i) => { const n = i.value.trim(); if (n) NOMS[x.qui] = esc(n); },
  sond: (x) => { const z = $(".sondn", x.el), l = $$(".choix1", z); if (l.at(-1).querySelector("input").value.trim() && l.length < REPS_MAX) z.insertAdjacentHTML("beforeend", repN(0)); $$(".choix1 input", z).forEach((i, n) => { i.placeholder = `Réponse ${n + 1}`; i.setAttribute("aria-label", i.placeholder); }); z.classList.toggle("deux2", $$(".choix1", z).length < 3); const v = $$(".sondn input", x.el).map((i) => i.value.trim()); $("[data-a=envoiesond]", x.el).disabled = !v[0] || v.slice(1).filter(Boolean).length < 2; },
  nomcpt: (x) => {
    const i = $("[data-s=nomcpt]", x.el), z = i.closest(".nomc"), n = i.value = i.value.replace(/\s/g, ""), mien = n === COMPTE.moi && !$(".entree", x.el), pris = memeNom(n) !== memeNom(COMPTE.moi) && PRIS.has(memeNom(n)), souligne = n[0] === "_";
    const refus = [...n].find((c) => !/\w/.test(c)), assez = n.length > 2, bon = assez && !refus && !souligne && !pris, dit = mien ? "" : pris ? "Déjà pris" : refus ? `Le signe ${refus} n'est pas permis` : souligne ? "Pas de _ au début" : "";
    const t = $$(".clavn i", z); TOUCHES.forEach(([, m], k) => t[k].classList.toggle("sert", m.test(n))); t[3].classList.toggle("mal", souligne); z.dataset.n = Math.min(3, n.length);
    $(".ditn", z).textContent = dit || "3 à 24 caractères"; $("#regles", z).textContent = !n ? "3 à 24 caractères : lettres sans accent, chiffres et _" : dit || (bon && !mien ? "Nom libre" : "");
    z.classList.toggle("bon", bon && !mien); z.classList.toggle("faux", !mien && !!(refus || souligne || pris)); $(".gros", i.closest(".feuille,.panc")).disabled = !bon || mien; nomVu(x, n, bon);
  },
  cleg(x, i) {
    const v = i.value = i.value.replace(/[^a-z0-9]/gi, "").toUpperCase(), l = i.parentNode; f = l.closest(".feuille"); $(".clerr", f).textContent = ""; l.classList.remove("faux"); if (v.length < 4) return;
    if (v !== (x.cle || CLE).split("-")[x.groupe]) { l.classList.add("faux"); $(".clerr", x.el).textContent = "Ce groupe ne correspond pas"; navigator.vibrate?.([12, 50, 12]); i.select(); if (!fige()) l.parentNode.animate([0, -11, 10, -8, 6, -3, 0].map((d) => ({ transform: `translateX(${d}px)` })), { duration: 460, easing: "ease-out" }); return; }
    l.classList.add("bon"); i.disabled = true; $("i", l).innerHTML = ic("check"); const b = $("[data-reste] button", x.el); b.className = "p"; b.dataset.a = "clebonne"; b.textContent = "Suivant"; b.focus({ preventScroll: true });
  },
  clef(x, i) {
    const l = $$(".tape input", x.el), n = l.indexOf(i), v = i.value.replace(/[^a-z0-9]/gi, "").toUpperCase(); i.value = v.slice(0, 4);
    for (let k = 1; k * 4 < v.length && l[n + k]; k++) l[n + k].value = v.slice(k * 4, k * 4 + 4);
    if (v.length >= 4) l[Math.min(7, n + Math.floor(v.length / 4))].focus(); $(".feuille .gros", x.el).disabled = l.some((c) => c.value.length < 4);
  },
};
function saisirCode(x, t, f, seul, retour) { x.code = { t, f, v: "", annule: !seul, retour }; x.va("pave"); }
// Cadrage de la photo dans le rond, sans vide. Seul le carré choisi, réduit, quitte cet écran.
function cadrer(x, src) {
  vision(x, `<div class="cadrer"><img src="${src}" alt="" draggable="false"><i></i></div><div class="piedcadre"><p>Écarter deux doigts pour agrandir</p>${gros("Utiliser cette photo", "cadreok")}</div>`);
  const c = $(".cadrer", x.el), m = $("img", c), T = $("i", c).clientWidth, doigts = new Map(); let b = 1, z = 1, X = 0, Y = 0;
  const pose = () => { const l = Math.max(0, (m.naturalWidth * b * z - T) / 2), h = Math.max(0, (m.naturalHeight * b * z - T) / 2); X = Math.max(-l, Math.min(l, X)); Y = Math.max(-h, Math.min(h, Y)); m.style.transform = `translate(-50%,-50%) translate(${X}px,${Y}px) scale(${b * z})`; };
  m.onload = () => { b = T / Math.min(m.naturalWidth, m.naturalHeight); pose(); }; if (m.complete) m.onload();
  x.cadrez = (v) => { X *= v / z; Y *= v / z; z = v; pose(); };
  const ecart = () => { const [p, q] = [...doigts.values()]; return Math.hypot(p[0] - q[0], p[1] - q[1]); };
  c.onpointerdown = (e) => { c.setPointerCapture(e.pointerId); doigts.set(e.pointerId, [e.clientX, e.clientY]); };
  c.onpointermove = (e) => { const d = doigts.get(e.pointerId); if (!d) return; const deux = doigts.size === 2, e0 = deux && ecart(), dx = e.clientX - d[0], dy = e.clientY - d[1]; doigts.set(e.pointerId, [e.clientX, e.clientY]); if (deux) { x.cadrez(Math.max(1, Math.min(4, z * ecart() / e0))); } else { X += dx; Y += dy; pose(); } };
  c.onpointerup = c.onpointercancel = (e) => doigts.delete(e.pointerId);
  // Toucher deux fois, ou la molette : pour qui ne peut pas pincer.
  c.ondblclick = () => x.cadrez(z > 1.9 ? 1 : 2); c.onwheel = (e) => { e.preventDefault(); x.cadrez(Math.max(1, Math.min(4, z * Math.exp(-e.deltaY / 400)))); };
  x.cadreok = () => { const t = document.createElement("canvas"), k = 512 / T, l = m.naturalWidth * b * z * k, h = m.naturalHeight * b * z * k; t.width = t.height = 512; t.getContext("2d").drawImage(m, 256 + X * k - l / 2, 256 + Y * k - h / 2, l, h); return t.toDataURL("image/webp", .9); };
}
function vision(x, h, efface, note, de) { x.vu = efface; x.el.insertAdjacentHTML("beforeend", `<div class="vision"><button class="rond verre" data-a="fermevision" aria-label="Fermer">${ic("x")}</button>${h}${note ? `<p class="finv">${ic("hourglass-medium!")}${note}</p>` : ""}</div>`); const m = $(".vision:last-child>:is(img,video)", x.el); if (m) loupe(m); if (m && de) depuis(x, m, de); }
// Glisser vers la droite : la page suit le doigt et rend la fenêtre d'envoi, restée dessous.
function glisseRetour(x, v) {
  v.addEventListener("pointerdown", (e0) => {
    if (!e0.isPrimary || e0.target.closest("button") || +$(":scope>img", v)?.style.scale > 1) return; const a = allure(), k = x.el.offsetWidth / x.el.getBoundingClientRect().width, W = x.el.offsetWidth; let sens, d = 0;
    suis(e0, (e) => { const dx = (e.clientX - e0.clientX) * k, dy = (e.clientY - e0.clientY) * k; if (!sens) { if (Math.hypot(dx, dy) < 9) return; sens = dx > Math.abs(dy) ? "x" : "non"; } if (sens !== "x") return; a.note(e.timeStamp, dx); d = Math.max(0, dx); v.style.transform = `translateX(${d}px)`; },
      (e) => { if (sens !== "x") return; avale(x); const vit = a.v(e.timeStamp), part = e.type === "pointerup" && d + vit * .3 > W * .4; v.style.transform = ""; const z = v.animate([{ transform: `translateX(${d}px)` }, { transform: `translateX(${part ? W : 0}px)` }], { ...elan(part ? W - d : d, part ? vit : -vit), fill: part ? "forwards" : "none" }); if (part) z.onfinish = () => v.remove(); });
  }, true);
}
// La photo grandit depuis sa place dans la bulle, et y retourne : même image, recadrée comme dans la bulle au départ.
function depuis(x, m, de) {
  if (fige()) return; m.style.animation = "none"; const a = x.boite(de), b = x.boite(m); if (!b.h || !a.w) return;
  const s = a.w / b.w, c = Math.max(0, (b.h - a.h / s) / 2), img = { transform: `translate(${a.x + a.w / 2 - b.x - b.w / 2}px,${a.y + a.h / 2 - b.y - b.h / 2}px) scale(${s})`, clipPath: `inset(${c}px 0 round ${18 / s}px)` };
  m.parentNode.de = [de, img]; m.animate([img, { transform: "none", clipPath: "inset(0 0 round 0px)" }], { duration: T3, easing: VITE });
}
// Le seul zoom de l'app : une photo ou une vidéo ouverte, à deux doigts, d'un double appui ou à la molette.
function loupe(m) {
  let z = 1, dx = 0, dy = 0, e0 = null, avant = 0, tir = 0, a; const fondv = m.parentNode, doigts = new Map(), pose = () => { z = Math.max(1, Math.min(4, z)); const l = m.offsetWidth * (z - 1) / 2, h = m.offsetHeight * (z - 1) / 2; dx = Math.max(-l, Math.min(l, dx)); dy = Math.max(-h, Math.min(h, dy)); m.style.translate = `${dx}px ${dy}px`; m.style.scale = z; };
  const etat = () => { const [a, b] = [...doigts.values()]; return b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) } : a && { ...a, d: 0 }; };
  m.onpointerdown = (e) => { m.setPointerCapture(e.pointerId); doigts.set(e.pointerId, { x: e.clientX, y: e.clientY }); e0 = etat(); a = allure(); m.classList.add("tenu"); if (doigts.size > 1) avant = 0; else if (e.timeStamp - avant < 300) { m.classList.remove("tenu"); z = z > 1 ? 1 : 2.5; avant = 0; pose(); } else avant = e.timeStamp; };
  m.onpointermove = (e) => { if (!doigts.has(e.pointerId)) return; doigts.set(e.pointerId, { x: e.clientX, y: e.clientY }); const e1 = etat(); if (e0.d && e1.d) z *= e1.d / e0.d; if (z > 1) { dx += e1.x - e0.x; dy += e1.y - e0.y; } else if (!e1.d && !e0.d) { tir += e1.y - e0.y; a.note(e.timeStamp, tir); } else tir = 0; e0 = e1; pose(); if (z === 1 && tir) { m.style.translate = `0 ${tir}px`; m.style.scale = Math.max(.8, 1 - Math.abs(tir) / 1600); fondv.style.setProperty("--ouv", Math.max(.2, 1 - Math.abs(tir) / 420)); } };
  // Tirée vers le haut ou le bas, la photo se range ; sinon elle revient à sa place.
  m.onpointerup = m.onpointercancel = (e) => {
    doigts.delete(e.pointerId); e0 = etat(); if (doigts.size) return; m.classList.remove("tenu"); if (!tir) return; const v = a.v(e.timeStamp), d = tir, s = m.style.scale; tir = 0;
    if (e.type === "pointerup" && Math.abs(d + portee(v)) > 110) return $("[data-a=fermevision]", fondv)?.click();
    pose(); fondv.style.removeProperty("--ouv"); m.animate([{ translate: `0 ${d}px`, scale: s }, { translate: "0 0", scale: 1 }], elan(d, d > 0 ? -v : v)); };
  m.onwheel = (e) => { e.preventDefault(); z *= Math.exp(-e.deltaY / 300); pose(); }; m.draggable = false;
}
// Masquée d'office, pour les deux dès qu'un seul le veut : rien à dire. L'appel ne le dit que si les deux l'ont coupé.
const ipVisible = (k) => SW.ip[2] || k === "noe" ? "" : `<p class="ipm">${ic("eye")}Appel direct, adresses IP visibles</p>`;
// Pendant un appel, un autre appel ne sonne pas : appel manqué. Hors de l'app, l'appel est une notification.
const popAppel = (x) => { tonalite("Sonnerie"); const nom = nomMontre("lina"); $(".popa", x.el)?.remove(); x.el.insertAdjacentHTML("beforeend", `<div class="popa" role="alertdialog" aria-label="Appel entrant"><button class="qui2" data-va="entrant">${faceb("lina", "phone!", !nom)}<span><b>${nom ? NOMS.lina : "Appel Shhgone"}</b><small>Appel vocal</small></span></button><button class="rond oui2" data-va="appel" data-q="lina" aria-label="Accepter">${ic("phone!")}</button><button class="rond non" data-a="refusepop" aria-label="Refuser">${ic("phone-x!")}</button></div>`); };
// Demande en direct : la ligne de la liste, en haut ; sans réponse, elle rejoint les demandes. Une à la fois, jamais
// pendant un appel.
function arriveDemande(x, d) {
  if (demandes.some((y) => y[0] === d[0])) return; demandes = [d, ...demandes]; x.compte(); if (!SW.demnotif[2] || x.debut || $(".demd", x.el)) return;
  x.el.insertAdjacentHTML("beforeend", ligneDem(d, "demd")); const e = $(".demd", x.el); let t;
  const veille = () => { clearTimeout(t); t = setTimeout(() => { if (!e.isConnected || e.matches(".oui,.non")) return; e.matches(".grand") ? veille() : x.rangeDem(); }, 7000); }; veille();
}
const appelManque = (x, k) => { if (!x.debut) return; $(".ecran", x.el).insertAdjacentHTML("beforeend", `<button class="avis verre" role="status" data-va="conversation" data-q="${k}">${av(k)}<span><b>${NOMS[k]}</b><small>${ic("phone-x!")}Appel manqué, 18:09</small></span></button>`); const a = $(".avis", x.el); setTimeout(() => { a.classList.add("part"); setTimeout(() => a.remove(), 300); }, 6000); };
// Toute information de l'app dans une discussion déclenche aussi une notification et une bande qui pousse l'écran.
function previens(x, k, i, t) { x.filDe(k).insertAdjacentHTML("beforeend", evt(i, `${NOMS[k]} a`, t.replace(/^A /, ""), { k })); $(".bavis", x.el)?.remove(); $(".ecran", x.el).insertAdjacentHTML("beforebegin", `<button class="bavis" role="status" data-va="conversation" data-q="${k}">${av(k)}<span><b>${NOMS[k]}</b>${t}</span>${ic(i)}</button>`); passager($(".bavis", x.el), 4000); }
// Ce qui se montre un instant par-dessus l'écran, sans rien déplacer : s'en va seul, ou tout de suite d'un glissement vers le haut.
function passager(a, ms) { let y; const part = () => { a.classList.add("part"); setTimeout(() => a.remove(), 300); }; setTimeout(part, ms); a.style.touchAction = "none"; a.onpointerdown = (e) => { y = e.clientY; if (a.matches("button")) a.setPointerCapture(e.pointerId); }; a.onpointermove = (e) => { if (y - e.clientY > 14) { y = NaN; a.addEventListener("click", (c) => c.stopPropagation(), true); part(); } }; }
function poseSys(x, m) { const f = x.filDe(x.qui); f.insertAdjacentHTML("beforeend", m); f.scrollTop = f.scrollHeight; }
function entrer(x, l) { const g = GROUPES[x.qui]; g.d = g.d.filter((d) => !l.includes(d[0])); g.m.push(...l); l.forEach((k) => poseSys(x, evt("demande", NOMS[k], `A rejoint le ${g.canal ? "canal" : "groupe"}`, { k }))); relit(x); }

// Perdre ou retrouver la confirmation d'une personne : l'en-tête suit, et le fil le garde écrit.
const CAS = { n: 0 };
function insigne(x) { const z = $(".ctete .qui", x.el); if (z) z.innerHTML = `${avs(x.qui)}<span><b>${nomc(x.qui)}${pastille(x.qui)}</b>${presence(x.qui)}</span>`; }
// Un seul bouton « Vérifier » dans le fil : celui de la dernière carte.
const dejaDit = (x) => $$(".sysg button", x.filDe(x.qui)).forEach((b) => b.remove());
function plusVerifie(x, d) { insigne(x); dejaDit(x); poseSys(x, grave(x.qui, "shield-warning", `${NOMS[x.qui]} est à reconfirmer`, `${d} Rien d'important à lui confier.`, "fort")); }
// Reconnu par moi : en personne, à sa voix ou son visage, ou à sa réponse.
function reconnu(x) { const neuf = !VERIF.has(x.qui); VERIF.add(x.qui); PERDU.delete(x.qui); preuveAppel(x, true); if (neuf) verifie(x); }
function verifie(x) { insigne(x); dejaDit(x); poseSys(x, evt("shield-check", `Identité confirmée ${NOMS[x.qui]}`, "", { k: x.qui, c: "bien" })); }
