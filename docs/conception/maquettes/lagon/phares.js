// Recherche dans les discussions, signalement, « C'est bien toi ? », rendez-vous sûr.
const texteDe = (b) => { const c = $(".peau", b).cloneNode(true); $$(".pied,.citation,.reaction,.mince,.de", c).forEach((x) => x.remove()); return b.matches(".prot,.photo,.efface") || $(".voc,.scelle,.sond,.cartec,.rdv,.unique", c) ? "" : $(".docu", c)?.dataset.n || avecEmo(c).trim(); };
const surligne = (t, q) => { const i = plat(t).indexOf(q), d = Math.max(0, i - 18); return (d ? "…" : "") + esc(t.slice(d, i)) + `<mark>${esc(t.slice(i, i + q.length))}</mark>` + esc(t.slice(i + q.length)); };
// Même longueur que le texte d'origine, sans accents ni majuscules.
const plat = (t) => [...t].map((c) => c.normalize("NFD")[0].toLowerCase()).join("");

// Un jour tapé (« mardi », « hier », « 22 décembre ») montre les discussions de ce jour-là.
const DATES = { "Aujourd'hui": "Vendredi 25 décembre", Hier: "Jeudi 24 décembre", Mardi: "Mardi 22 décembre", Dimanche: "Dimanche 20 décembre" };
const parJour = (x, q) => Object.entries(DATES).filter(([d, date]) => plat(d).startsWith(q) || plat(date).startsWith(q) || plat(date.split(" ").slice(1).join(" ")).startsWith(q)).map(([d, date]) => [date, rangees.filter(([k]) => !range(k) && !verrous.has(k)).flatMap(([k, n]) => {
  const f = x.filDe(k), t = $$(".jour", f).find((e) => e.textContent === d); let b = t; while ((b = b?.nextElementSibling) && !b.matches(".b,.jour")); return b?.matches(".b") ? [[k, n, esc(texteDe(b) || x.resume(b)), $(".pied span", b)?.textContent || "", $$(".b", f).indexOf(b)]] : [];
})]).filter(([, l]) => l.length);
SAISIE.discus = (x, i) => {
  const q = plat(i.value.trim()), l = rangees.filter(([k, n]) => !range(k) && plat(n).includes(q)), m = [];
  if (q.length > 1) for (const [k, n] of rangees) if (!range(k) && !verrous.has(k)) $$(".b", x.filDe(k)).forEach((b, j) => { const t = texteDe(b); if (plat(t).includes(q)) m.push([k, n, t, $(".pied span", b)?.textContent || "", j, !!$(".docu", b)]); });
  const jours = q.length > 2 ? parJour(x, q) : [], gens = q ? Object.keys(COMPTE).filter((k) => k !== "moi" && !range(k) && !partis.has(k) && !rangees.some((r) => r[0] === k) && (plat(NOMS[k]).includes(q) || COMPTE[k].includes(q))) : [];
  const trouves = (titre, l) => l.length ? `<h3 class="titreg">${titre}</h3>${l.map(([k, n, t, h, j]) => `<button class="li" data-a="vamessage" data-k="${k}" data-j="${j}">${avs(k)}<span class="m"><b>${n}</b><span><span>${t}</span></span></span><span class="f">${h}</span></button>`).join("")}` : "";
  const marque = (l) => l.map(([k, n, t, ...z]) => [k, n, surligne(t, q), ...z]);
  i.closest(".nappe").classList.toggle("trouve", !!q); $(".liste", x.el).innerHTML = l.map((l) => rangee(l, x)).join("");
  $(".resul", x.el).innerHTML = jours.map(([d, l]) => trouves(d, l)).join("") + (gens.length ? `<h3 class="titreg">Contacts</h3>${gens.map((k) => `<button class="li" data-va="conversation" data-q="${k}">${avs(k)}<span class="m"><b>${NOMS[k]}</b><span>@${COMPTE[k]}</span></span></button>`).join("")}` : "") + trouves("Fichiers", marque(m.filter((o) => o[5]))) + trouves("Messages", marque(m.filter((o) => !o[5]))) || (q && !l.length ? `<p class="vide">Rien trouvé sur ce téléphone</p>` : "");
};
const heure = (t) => new Date(t).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
const secret = (b) => b.matches(".prot,.efface,.libre") || !!$(".unique,.couvre,.scelle,.vuune", b);
const choisis = (x) => $$(".cocheb[aria-checked=true]", x.el).map((c) => c.parentNode);
const BIENTOI = `<div class="bientoi"><b>${ic("user-focus")}C'est bien vous ?</b></div>`, REPONDU = (t, c = "") => `<span class="${c}" role="status">${ic(c ? "clock-countdown" : "check")}${t}</span>`;
// Troisième coche, verte : c'est bien la personne, rien d'autre à lire.
const confirme = (m) => { const c = $(".pied .co", m); c.outerHTML = coche("ouvert").replace("Vu et ouvert", "Vu et confirmé"); };
// 5 photos au maximum. Jamais pour un contenu sexuel ni un enfant en danger : nous ne devons pas recevoir ces images.
const AJOUTPHOTO = `<label>${ic("plus")}Ajouter des photos<input type="file" multiple accept="image/jpeg,image/png,image/webp,image/heic" onchange="ACT.preuve(this)"></label>`;
const feuilleBlocage = (x, duree, texte, fin) => x.feuille(`<h2>Blocage de ${duree}</h2><p class="aide">${texte}</p><div class="faits"><span>${ic("flag")}Motif<b>Harcèlement ou menaces</b></span><span>${ic("timer")}Jusqu${/^\d/.test(fin) ? "'au" : "'à"}<b>${fin}</b></span></div>${gros("J'ai compris", "ferme")}${gros("Contester", "conteste", "vide2")}`);
const vraiF = (x, c, h, p, suite = "") => x.feuille(`<div class="vrai ${c}"><div class="lueur">${av(x.qui)}<i>${ic("check")}</i></div><h2>${h}</h2><p role="status">${p}</p></div>${suite}`);
// La vérification a échoué : le vert part, l'envoi est retenu, et on dit quoi faire.
function pasElle(x, d) {
  const n = NOMS[x.qui], appel = x.nom === "appel"; OSES.delete(x.qui); VERIF.delete(x.qui); PERDU.add(x.qui); preuveAppel(x, false); plusVerifie(x, d);
  x.feuille(`<h2>${/ajouté|deux fois/.test(d) ? "C'est peut-être quelqu'un d'autre" : `Ce n'est sans doute pas ${n}`}</h2><p class="aide">${d} Mieux vaut ne rien envoyer d'important avant d'avoir revérifié.</p>${appel ? `<div class="deux"><button class="p danger" data-fin="1" data-va="conversation" data-r="1">Raccrocher</button><button data-a="ferme">Rester</button></div>` : gros("OK", "ferme")}`);
}
// Où effacer : deux lignes, les mêmes pour un message et pour toute la discussion.
const ouEff = (i, t, d, a, p = "") => `<button data-a="${a}" ${p}>${duo2(i)}<span><b>${t}</b>${d ? `<small>${d}</small>` : ""}</span>${ic("caret-right")}</button>`;
Object.assign(ACT, {
  vamessage(x, b) { x.va("conversation", { qui: b.dataset.k }); const m = $$(".b", x.el)[b.dataset.j]; if (m) { m.scrollIntoView({ block: "center" }); m.classList.add("trouvee"); } },
  // Sélection : transférer ou supprimer. Les messages protégés et à vue unique ne se transfèrent pas.
  choisirmsg(x) {
    const deja = x.cible; x.ferme(); const c = $(".conv", x.el); if (c.classList.contains("tri")) return; c.classList.add("tri");
    $(".pose", c).insertAdjacentHTML("beforeend", `<div class="barchoix"><button data-a="finchoix" aria-label="Annuler">${ic("x")}</button><b aria-live="polite"></b>${[["share-fat", "Transférer", "transfere"], ["trash", "Supprimer", "supchoix"]].map(([i, t, a]) => `<button data-a="${a}" aria-label="${t}" disabled>${ic(i)}</button>`).join("")}</div>`);
    $$(".b", c).forEach((b) => { b.insertAdjacentHTML("beforeend", `<button class="cocheb" role="checkbox" aria-checked="${b === deja}" data-a="cochemsg" aria-label="Choisir ce message" style="--cx:${b.offsetLeft - 14}px">${ic("check")}</button>`); }); x.cible = null; ACT.compteChoix(x);
  },
  finchoix(x) { $(".conv", x.el)?.classList.remove("tri"); $$(".barchoix,.cocheb", x.el).forEach((e) => e.remove()); },
  cochemsg(x, b) { b.setAttribute("aria-checked", b.getAttribute("aria-checked") !== "true"); ACT.compteChoix(x); },
  compteChoix(x) { const l = choisis(x); $(".barchoix b", x.el).textContent = l.length ? `${l.length} choisi${l.length > 1 ? "s" : ""}` : "Choisir des messages"; $$(".barchoix [data-a]:not([data-a=finchoix])", x.el).forEach((b) => (b.disabled = !l.length || (b.dataset.a === "transfere" && l.some(secret)))); },
  supchoix(x) { ACT.demandesup(x, choisis(x)); },
  // Ce qui va partir se revoit en petit, puis deux choix : chez soi, ou partout si la règle le permet.
  demandesup(x, l) {
    x.supl = l; const g = GROUPES[x.qui], n = l.length, nom = NOMS[x.qui], tous = !g || g.a.includes("moi") || l.every((b) => b.matches(".moi")), ligne = (b) => `<p class="${b.matches(".moi") ? "moi" : ""}">${$(".vue", b) ? `<img src="${$(".vue", b).src}" alt="">` : ""}<span>${esc(x.resume(b))}</span></p>`;
    x.feuille(`<h2>Supprimer ${n > 1 ? `${n} messages` : "ce message"} ?</h2><div class="supv">${l.slice(0, 3).map(ligne).join("")}${n > 3 ? `<button data-a="supvoir">et ${n - 3} autre${n > 4 ? "s" : ""}${ic("caret-down")}</button>` : ""}</div><div class="ouquoi">${ouEff("user", "Pour moi", x.qui === "notes" ? "" : g ? "Toujours visible par les autres" : `Toujours visible par ${nom}`, "supprime")}${x.qui === "notes" ? "" : ouEff("users", g ? "Pour tous" : "Pour les deux", tous ? (g ? "Effacé chez tous les membres" : `Effacé aussi chez ${nom}`) : "Seulement pour vos propres messages", "supprime", tous ? 'data-tous="1"' : "disabled")}</div>`); $(".supv", x.el).ligne = ligne;
  },
  // « et N autres » : la même carte grandit et défile, tous les messages s'y lisent.
  supvoir(x, b) { const v = b.parentNode, h = v.offsetHeight; b.outerHTML = x.supl.slice(3).map(v.ligne).join(""); v.classList.add("tout"); v.tabIndex = 0; v.setAttribute("role", "group"); v.setAttribute("aria-label", `${x.supl.length} messages`); if (!fige()) v.animate([{ height: h + "px" }, { height: v.offsetHeight + "px" }], { duration: T3, easing: VITE }); },
  transfere(x) { x.feuille(`<h2>Transférer à</h2>${liste(CONTACTS.filter((k) => !partis.has(k) && !caches.has(k) && k !== x.qui), "transfereok")}`); },
  transfereok(x, b) { const l = choisis(x).map((m) => { const p = $(".peau", m).cloneNode(true); $$(".pied,.reaction,.citation,.mince,.de,.trb.pris", p).forEach((e) => e.remove()); return [p.innerHTML, m.matches(".photo") ? "photo" : ""]; }); ACT.finchoix(x); x.ferme(); x.va("conversation", { qui: b.dataset.k }); l.forEach(([h, c], i) => x.plus(() => x.ajoute(h, c), 160 * i)); },
  // Une personne se signale une seule fois : un motif, et un texte si on veut (obligatoire pour « Autre »).
  // Trois signalements par jour au plus : au-delà, on peut encore bloquer.
  pausesig(x, k) { x.vise = k; x.feuille(`<h2>Signalements en pause</h2><p class="aide">Limite de 3 signalements par jour atteinte.</p>${gros(`Bloquer ${NOMS[k]}`, "bloquer", "vide2 d")}`); },
  essaipause(x) { x.va("conversation", { qui: "max" }); setTimeout(() => ACT.pausesig(x, "max"), 500); },
  // Premier blocage : plus de nouvelles personnes. Ensuite, on reçoit sans pouvoir écrire ; l'appel à l'aide marche toujours.
  essailimite(x) { blocage = ""; x.va("discussions"); setTimeout(() => feuilleBlocage(x, "24 heures", "Compte signalé plusieurs fois. L'ajout de nouvelles personnes est suspendu.", "demain, 18:20"), 500); },
  essaiblocage(x) { blocage = "1er janvier, 18:20"; x.va("conversation", { qui: "max" }); setTimeout(() => feuilleBlocage(x, "3 jours", "Nouveaux signalements. Les messages sont reçus, mais l'envoi, les appels et les ajouts sont suspendus. L'appel à l'aide reste disponible.", blocage), 500); },
  // Une seule contestation par blocage : un texte de 2 000 caractères et cinq photos au maximum, redessinées par l'app avant l'envoi.
  conteste(x) { x.feuille(`<h2>Contester</h2><p class="aide">Décrivez les faits. Une personne de notre équipe examinera la demande ; la décision est envoyée par notification. Une seule contestation possible.</p><textarea class="texsig expl" rows="4" maxlength="2000" aria-label="Votre explication" placeholder="Votre explication" oninput="ACT.comptetexte(this)"></textarea><span class="compteur">0 / 2 000</span><div class="joint">${AJOUTPHOTO}</div><p class="aide">5 photos maximum.</p>${gros("Envoyer", "contestefait", "", "disabled")}`); },
  comptetexte(t) { const f = t.closest(".feuille"), n = [...t.value].length, c = $(".compteur", f); c.textContent = `${n.toLocaleString("fr-FR")} / 2 000`; c.classList.toggle("plein", n >= 2000); $("[data-a=contestefait]", f).disabled = !t.value.trim(); },
  preuve(i) { const z = i.closest(".joint"), l = i.parentNode, x = apps.find((a) => a.el.contains(i)); let trop = "";
    for (const f of i.files) { if (!/^image\/(jpeg|png|webp|hei[cf])$/.test(f.type)) { trop = "Photos seulement"; continue; } if ($$(".pj", z).length >= 5) { trop = "5 photos maximum"; break; } l.insertAdjacentHTML("beforebegin", `<span class="pj" style="background-image:url(${URL.createObjectURL(f)})"><button data-a="otepreuve" aria-label="Retirer ${esc(f.name)}">${ic("x")}</button></span>`); }
    i.value = ""; l.hidden = $$(".pj", z).length >= 5; if (trop) x.dit(trop, 0, 0, "warning-circle"); },
  otepreuve(x, b) { const z = b.closest(".joint"); b.parentNode.remove(); $("label", z).hidden = false; },
  contestefait(x) { x.ferme(); x.dit("Contestation envoyée"); setTimeout(() => { $(".avis", x.el)?.remove(); $(".ecran", x.el).insertAdjacentHTML("beforeend", `<button class="avis neutre" role="status" data-a="decision"><span class="av logoav">${LOGO}</span><span><b>Shhgone</b><small>${(ACT.levee = !ACT.levee) ? "Blocage levé" : `Blocage maintenu jusqu'${blocage ? "au " + blocage : "à demain, 18:20"}`}</small></span></button>`); }, 4200); },
  // Pour l'essai : la première contestation est acceptée, la suivante refusée.
  decision(x) { $(".avis", x.el)?.remove(); const fin = blocage; if (ACT.levee) { blocage = ""; if (fin && x.nom === "conversation") x.va("conversation", { qui: x.qui }); } x.feuille(ACT.levee ? `<h2>Blocage levé</h2><p class="aide">Contestation acceptée. Le compte fonctionne normalement. Veuillez nous excuser pour la gêne occasionnée.</p>${gros("J'ai compris", "ferme")}` : `<h2>Blocage maintenu</h2><p class="aide">Votre explication et vos photos ont été examinées. La décision est maintenue.</p><div class="faits"><span>${ic("timer")}Jusqu'${fin ? "au" : "à"}<b>${fin || "demain, 18:20"}</b></span></div>${gros("J'ai compris", "ferme")}`); },
  signaler(x, b) {
    if (SIGNALES.size >= 3) return ACT.pausesig(x, b.dataset.k || x.qui); const k = x.vise = b.dataset.k || x.qui;
    const motifs = [["warning-circle", "Harcèlement ou menaces"], ["key", "Arnaque"], ["user-focus", "Usurpation d'identité"], ["eye-slash", "Contenu sexuel non voulu"], ["shield-check", "Danger pour un enfant"], ["chat-text", "Autre"]];
    x.feuille(`<div class="qsig">${av(k)}<span><h2>Signaler ${NOMS[k]}</h2><small>@${compte(k)}</small></span></div><div class="motifsig" role="radiogroup" aria-label="Motif">${motifs.map(([i, t]) => `<button class="motif" role="radio" aria-checked="false" data-a="motif">${ic(i)}<span>${t}</span></button>`).join("")}</div><div class="recit1"><textarea class="texsig" rows="3" maxlength="500" aria-label="Ce qui s'est passé" placeholder="Expliquer ce qui s'est passé" oninput="ACT.sigpret(apps.find((a) => a.el.contains(this)))"></textarea><div class="joint">${AJOUTPHOTO}</div></div>${gr(`<button role="switch" aria-checked="true" data-a="bascule" data-id="aussi">${ic("prohibit")}<span>Bloquer aussi</span><i class="int"></i></button>`)}${gros("Envoyer le signalement", "signalfait", "", "disabled")}<p class="notesig">${ic("lock-simple")}Seuls ce texte, ces photos et son nom de compte sont transmis.</p>`); ACT.sigpret(x);
  },
  motif(x, b) { x.coche(b); const non = /enfant|sexuel/.test(b.textContent), z = $(".joint", x.el); if (non) $$(".pj", z).forEach((p) => p.remove()); $("label", z).hidden = false; z.style.visibility = non ? "hidden" : ""; ACT.sigpret(x); },
  sigpret(x) { $("[data-a=signalfait]", x.el).disabled = !$(".motif[aria-checked=true]", x.el) || $(".texsig", x.el).value.trim().length < 10; },
  signalfait(x) {
    const motif = $(".motif[aria-checked=true]", x.el).textContent, k = x.vise, bloque = $("[data-id=aussi]", x.el).getAttribute("aria-checked") === "true"; SIGNALES.add(k); x.ferme();
    if (bloque) { BLOQUES.unshift([k, new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long" })]); if (!GROUPES[x.qui]) { partis.add(k); x.va("discussions", { retour: 1 }); } }
    setTimeout(() => x.feuille(`<h2>Signalement envoyé</h2><p class="aide">Demande reçue. Une personne de notre équipe l'examinera.</p><div class="recours">${ic("warning-circle")}<span>Si c'est grave, une plainte peut aussi être déposée, à la police ou à la gendarmerie. Notre blocage ne remplace pas une plainte.<b>En danger : appeler le 17</b>${/enfant/.test(motif) ? `<b>Pour un enfant : le 119</b>` : ""}</span></div>${gros("J'ai compris", "ferme")}`), 450);
  },
  // « C'est bien toi ? » : seulement pour une personne en vert. Son visage ou son empreinte, jamais le code du téléphone.
  vrai(x) {
    if (!VERIF.has(x.qui)) return; const n = NOMS[x.qui], pirate = x.pirate; x.pirate = false;
    if (x.nom === "appel") {
      vraiF(x, "", `C'est bien vous, ${n} ?`, `${n} reçoit la question…`); const f = $(".vrai", x.el);
      return setTimeout(() => { if (!f.isConnected) return; if (pirate) return pasElle(x, pirate); f.classList.add("oui"); $("h2", f).textContent = `C'est bien ${n}`; $("p", f).textContent = "Identité vérifiée à l'instant"; }, 3200);
    }
    // Une bulle avec ses coches. Vue, elle a 30 s pour répondre : une fois sans réponse, rien n'est dit ; deux de suite, le bouclier part.
    x.ferme(); x.ajoute(BIENTOI, "preuve"); const b = $$(".fil .preuve.moi", x.el).pop();
    if (!b) return; const manque = pirate === "voleur"; if (manque && !x.manquee) { x.manquee = 1; x.pirate = pirate; return; } x.manquee = 0;
    setTimeout(() => { if (!b.isConnected) return; if (manque) return pasElle(x, `${n} a vu la demande deux fois, sans répondre.`); if (pirate) return pasElle(x, pirate); confirme(b); }, 4200);
  },
  // Une question dont toi seul juges la réponse : une faute de frappe ne compte pas, et rien ne se devine au hasard.
  question(x) { x.feuille(`<h2>Question à ${NOMS[x.qui]}${PI}</h2>${dits([["lightbulb", "Une chose que", `${NOMS[x.qui]} sait, jamais écrite ici`], ["chat-circle-dots", "Sa réponse arrive ici :", "je l'accepte ou je la refuse"], ["shield-check", "Acceptée,", `l'identité de ${NOMS[x.qui]} est confirmée`]])}<label class="champl"><input data-s="quest" maxlength="80" placeholder="Où s'est-on rencontrés ?" aria-label="Votre question"></label>${gros("Envoyer", "questenvoi", "", "disabled")}`); },
  questenvoi(x) {
    const n = NOMS[x.qui], q = esc($("[data-s=quest]", x.el).value.trim());
    if (x.nom !== "appel") {
      const perdu = PERDU.delete(x.qui); x.ferme(); x.ajoute(`<div class="bientoi"><b>${ic("chat-circle-dots")}Votre question</b><p>${q}</p></div>`, "preuve qst"); if (perdu) PERDU.add(x.qui);
      const m = $$(".fil .preuve.moi", x.el).pop();
      return setTimeout(() => { if (!m.isConnected) return; $(".bientoi", m).insertAdjacentHTML("beforeend", `<p class="sarep"><small>${n} répond</small>au lac d'Annecy</p><div class="dansb2"><button class="dansb" data-a="questoui">Accepter</button><button class="dansb non" data-a="questnon">Refuser</button></div>`); m.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, 4200);
    }
    x.feuille(`<h2>${q}</h2><p class="aide" role="status">${n} écrit sa réponse…</p><div class="reponseq" hidden><small>${n} répond</small><b>au lac d'anecy</b></div><div class="deux" hidden><button class="p" data-a="questoui">Accepter</button><button data-a="questnon">Refuser</button></div>`);
    const f = $(".feuille", x.el); setTimeout(() => { if (!$(".reponseq", f)) return; $(".aide", f).hidden = true; $(".reponseq", f).hidden = false; $(".deux", f).hidden = false; }, 2600);
  },
  questoui(x, b) { const m = b.closest(".b"); reconnu(x); if (m) { $(".dansb2", m).remove(); confirme(m); return; } vraiF(x, "oui", `C'est bien ${NOMS[x.qui]}`, "Sa réponse est la bonne"); },
  questnon(x, b) { const m = b.closest(".b"); if (m) $(".dansb2", m).remove(); pasElle(x, "Réponse incorrecte à votre question."); },
  // Rendez-vous sûr, dans la discussion : sans réponse à l'heure dite, ma position part en direct, jusqu'à ce que je l'arrête.
  rdv(x) { const n = GROUPES[x.qui] ? "Le groupe" : NOMS[x.qui]; x.feuille(`<h2>Rendez-vous sûr${PI}</h2>${dits([["clock", "À l'heure choisie,", "l'app demande si tout va bien"], ["bell", "Deux rappels,", "5 minutes avant, puis à l'heure"], ["map-pin", "Sans réponse,", "ma position part 10 minutes après"], ["user", "Moi seul", "peux l'arrêter"]])}<div class="rdvn"><p class="rdvq">${av(x.qui)}<span><b>${n} veille</b><small>Reçoit ma position sans réponse de ma part</small></span></p><p class="rdvh"><small>Réponse avant</small><time>${heure(Date.now() + 72e5)}</time></p>${seg(["1 h", "2 h", "3 h", "5 h"], 1, "rdvduree")}<label class="rdvl">${ic("map-pin")}<input data-id="lieu" data-s="rdv" placeholder="Où, avec qui ?" aria-label="Où, avec qui ?" maxlength="120" autocomplete="off"></label></div>${gros("Commencer", "rdvgo", "", "disabled")}`); },
  rdvduree(x, b) { ACT.segm(x, b); const t = $(".rdvh time", x.el); t.textContent = heure(Date.now() + [1, 2, 3, 5][b.dataset.i] * 36e5); if (!fige()) t.animate([{ opacity: .2, translate: "0 6px" }, {}], { duration: T2, easing: VITE }); },
  rdvgo(x) {
    const k = GROUPES[x.qui] ? GROUPES[x.qui].m.find((m) => m !== "moi") : x.qui, lieu = esc($("[data-id=lieu]", x.el).value.trim()), t = Date.now() + [1, 2, 3, 5][$(".feuille .seg [aria-checked=true]", x.el).dataset.i] * 36e5; x.ferme();
    x.ajoute(`<div class="rdv moncote" data-k="${k}"><b>${ic("shield-check")}Rendez-vous sûr</b>${heureRdv("Réponse avant", t, 1)}<span class="veilleur" role="status">${av(k)}<em>${NOMS[k]}<small>Demande envoyée</small></em></span><div class="finit">${bienRdv(t)}</div></div>`, "riche"); decompte();
    const r = $$(".rdv.moncote", x.el).pop(), v = $(".veilleur", r); RDVS.push({ x, q: x.qui, k, t, r, lieu, e: 0, moi: true });
    setTimeout(() => { if (!v.isConnected || r.matches(".bien,.vif")) return; v.classList.add("ok"); $("small", v).textContent = "Veille acceptée"; v.insertAdjacentHTML("beforeend", ic("check-circle!")); }, 3200);
  },
  veille(x, b) { const r = b.closest(".rdv"), d = new Date(); d.setHours(22, 0, 0, 0); if (d < Date.now()) d.setDate(d.getDate() + 1); RDVS.push({ x, q: x.qui, k: x.qui, t: +d, r, e: 0 }); grandit(r.closest(".peau"), () => { $(":scope>div", r).remove(); $(":scope>span", r).outerHTML = `${heureRdv("Réponse avant", +d)}<span class="veilleur ok">${av(x.qui)}<em>${NOMS[x.qui]}<small>Vous veillez</small></em>${ic("check-circle!")}</span>`; }); decompte(); },
  veillenon(x, b) { const r = b.closest(".rdv"); $("span", r).textContent = "Veille refusée"; $("div", r).remove(); },
  // Maquette seulement : toucher l'heure passe à l'étape suivante, sans attendre.
  rdvavance(x, b) { const d = leRdv(b); if (!d) return; if (d.e === 4) return finRdv(d); d.t = Date.now() + [3e5, 6e4, 0, -6e4, 0][d.e]; remetRdv(d); battre(); },
  rdvplus(x, b) { const d = leRdv(b); d.t += 18e5; d.e = 0; otebande(d); d.r.classList.remove("presse"); remetRdv(d); },
  rdvfin(x, b) { const d = leRdv(b); if (d) finRdv(d); },
});
// Un rendez-vous vit ici tant qu'il n'est pas fini : 0 attente, 1 rappel à 5 min, 2 rappel à 1 min, 3 dernière minute, 4 position en direct.
const RDVS = [], leRdv = (b) => RDVS.find((d) => d.r === b.closest(".rdv") || d.b?.contains(b));
const heureRdv = (t, h, moi) => `<div class="rh"><button data-a="rdvavance" tabindex="-1"><small>${t}</small><time>${heure(h)}</time></button>${moi ? `<button class="plust" data-a="rdvplus">+ 30 min</button>` : ""}</div>${moi ? "" : `<small class="rst vu">Encore <em data-rebours="${h}">${resteT(h)}</em></small>`}`;
const bienRdv = (fin) => tempo("Je vais bien", "rdvfin", fin, Math.max(60, Math.round((fin - Date.now()) / 1000)));
const remetRdv = (d) => { const h = d.t + (d.e === 3 ? 6e4 : 0); $(".rh time", d.r).textContent = heure(d.t); if (d.moi) $(".finit", d.r).innerHTML = bienRdv(h); else $("[data-rebours]", d.r).dataset.rebours = h; if (d.b) $("[data-rebours]", d.b).dataset.rebours = h; decompte(); };
const otebande = (d) => { const b = d.b; d.b = null; if (!b) return; b.classList.add("part"); setTimeout(() => b.remove(), 300); };
// Le rappel : vibration et son à lui si les sons sont ouverts, et une bande où l'on répond d'un geste, sur tout écran.
function rappelRdv(d) {
  otebande(d); const s = OPT.son; if (SW.vibre[2]) navigator.vibrate?.([180, 90, 180, 90, 380]); if (s[2][s[3]] !== "Aucun") son("Rappel");
  const x = d.x; x.el.insertAdjacentHTML("beforeend", `<div class="rapb ${d.e > 1 ? "presse" : ""}" role="alert"><button data-va="conversation" data-q="${d.q}"><i>${ic("bell-ringing!")}</i><span><b>Tout va bien ?</b><small>Encore <em data-rebours="${d.t}"></em></small></span></button><button data-a="rdvfin">Je vais bien</button></div>`); d.b = $$(".rapb", x.el).pop(); passager(d.b, d.e === 1 ? 7000 : 125e3);
}
const ETAPESR = [null, rappelRdv, (d) => { rappelRdv(d); d.r.classList.add("presse"); },
  (d) => { d.r.classList.add("presse"); $(".rh small", d.r).textContent = d.moi ? "Dernière minute" : "En attente d'une réponse"; if (d.moi) rappelRdv(d); remetRdv(d); },
  (d) => { otebande(d); const { x, k, r, moi } = d, bit = moi ? 1 : 2; if (!moi) OU[k] = [...ou(k)].with(2, "à l'instant"); if (moi) VEILLEURS.set(k, directs.get(k) || 0); partage(x, k, (directs.get(k) || 0) | bit);
    const pose = () => { r.classList.remove("presse"); r.classList.add("vif"); $(":scope>.rst", r)?.remove(); $(".rh", r).outerHTML = `<button class="minicarte" data-a="${moi ? "madirecte" : "cartedirect"}" aria-label="Agrandir la carte">${PLAN}${moi ? moiIci : pointeur(k, "vivant")}</button>`; $(".veilleur", r).outerHTML = `<p class="dlive"><b><i></i>Position en direct</b><small>${moi ? `${NOMS[k]} vous suit` : `Sans réponse depuis ${heure(d.t)}`}</small></p>`; $(":scope>div:last-child", r)?.remove(); if (moi) r.insertAdjacentHTML("beforeend", `<div><button class="p" data-a="rdvfin">Arrêter mon partage</button></div>`); };
    r.isConnected ? grandit(r.closest(".peau"), pose) : pose(); if (!moi) { son("Rappel"); previensRdv(d); } }];
// Chez la personne qui veille, ailleurs dans l'app : une bande qui mène à la carte dans la discussion.
const previensRdv = (d) => { if (d.x.nom === "conversation" && d.x.qui === d.q) return; previens(d.x, d.q, "map-pin", "Position en direct"); };
function finRdv(d) {
  otebande(d); RDVS.splice(RDVS.indexOf(d), 1); const { x, k, r, moi } = d, vif = d.e === 4; if (vif) { partage(x, k, moi ? VEILLEURS.get(k) : directs.get(k) & 1); VEILLEURS.delete(k); }
  const pose = () => { r.classList.remove("presse", "vif"); r.classList.add("bien"); $(":scope>.rst", r)?.remove(); if (moi) r.dataset.t = Date.now(); const t = `<div class="rh"><button disabled><small>${moi ? vif ? "Partage arrêté à" : "Réponse envoyée à" : "Réponse reçue à"}</small><time>${heure(Date.now())}</time></button></div>`; (vif ? $(".minicarte", r) : $(".rh", r)).outerHTML = t; $(".dlive", r)?.remove(); $(".veilleur small", r) && ($(".veilleur small", r).textContent = moi ? "Prévenu" : "Tout va bien"); $$(":scope>div:not(.rh)", r).forEach((z) => z.remove()); };
  r.isConnected ? grandit(r.closest(".peau"), pose) : pose();
}
function battre() {
  for (const d of [...RDVS]) { const s = (d.t - Date.now()) / 1000, e = s > 300 ? 0 : s > 60 ? 1 : s > 0 ? 2 : s > -60 ? 3 : 4; if (e > d.e) { d.e = e; if (d.moi || e > 2) ETAPESR[e](d); } if (d.b && !d.b.isConnected && !d.b.matches(".part")) d.x.el.append(d.b); }
}
setInterval(battre, 1000);
SAISIE.rdv = (x, i) => { $("[data-a=rdvgo]", x.el).disabled = i.value.trim().length < 3; };
