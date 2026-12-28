// Recherche dans les discussions, signalement, « C'est bien toi ? », rendez-vous sûr.
const texteDe = (b) => { const c = $(".peau", b).cloneNode(true); $$(".pied,.citation,.reaction,.mince,.de", c).forEach((x) => x.remove()); return b.matches(".prot,.photo,.efface") || $(".voc,.scelle,.sond,.cartec,.rdv", c) ? "" : c.textContent.trim(); };
const surligne = (t, q) => { const i = plat(t).indexOf(q), d = Math.max(0, i - 18); return (d ? "…" : "") + esc(t.slice(d, i)) + `<mark>${esc(t.slice(i, i + q.length))}</mark>` + esc(t.slice(i + q.length)); };
// Même longueur que le texte d'origine, sans accents ni majuscules.
const plat = (t) => [...t].map((c) => c.normalize("NFD")[0].toLowerCase()).join("");

SAISIE.discus = (x, i) => {
  const q = plat(i.value.trim()), l = rangees.filter(([k, n]) => !range(k) && plat(n).includes(q)), m = [];
  if (q.length > 1) for (const [k, n] of rangees) if (!range(k) && !verrous.has(k)) $$(".b", x.filDe(k)).forEach((b, j) => { const t = texteDe(b); if (plat(t).includes(q)) m.push([k, n, t, $(".pied span", b)?.textContent || "", j]); });
  i.closest(".nappe").classList.toggle("trouve", !!q); $(".liste", x.el).innerHTML = l.map((l) => rangee(l, x)).join("");
  $(".resul", x.el).innerHTML = m.length ? `<h3 class="titreg">Messages</h3>${m.map(([k, n, t, h, j]) => `<button class="li" data-a="vamessage" data-k="${k}" data-j="${j}">${av(k)}<span class="m"><b>${n}</b><span><span>${surligne(t, q)}</span></span></span><span class="f">${h}</span></button>`).join("")}` : q && !l.length ? `<p class="vide">Rien trouvé sur ce téléphone</p>` : "";
};
const heure = (t) => new Date(t).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
const MOTS = ["violon", "marée", "lanterne"];
const secret = (b) => b.matches(".prot,.efface,.libre,.vdirect") || !!$(".unique,.couvre,.scelle,.vuune", b);
const choisis = (x) => $$(".cocheb[aria-checked=true]", x.el).map((c) => c.parentNode);
const vraiF = (x, c, h, p, suite = "") => x.feuille(`<div class="vrai ${c}"><div class="lueur">${av(x.qui)}<i>${ic("check")}</i></div><h2>${h}</h2><p role="status">${p}</p></div>${suite}`);
Object.assign(ACT, {
  vamessage(x, b) { x.va("conversation", { qui: b.dataset.k }); const m = $$(".b", x.el)[b.dataset.j]; if (m) { m.scrollIntoView({ block: "center" }); m.classList.add("trouvee"); } },
  // Sélection : transférer ou supprimer. Les messages protégés et à vue unique ne se transfèrent pas.
  choisirmsg(x) {
    const deja = x.cible; x.ferme(); const c = $(".conv", x.el); if (c.classList.contains("tri")) return; c.classList.add("tri");
    $(".pose", c).insertAdjacentHTML("beforeend", `<div class="barchoix verre"><button data-a="finchoix" aria-label="Annuler">${ic("x")}</button><b></b>${[["share-fat", "Transférer", "transfere"], ["trash", "Supprimer", "supchoix"]].map(([i, t, a]) => `<button data-a="${a}" disabled>${ic(i)}${t}</button>`).join("")}</div>`);
    $$(".b", c).forEach((b) => { b.insertAdjacentHTML("beforeend", `<button class="cocheb" role="checkbox" aria-checked="${b === deja}" data-a="cochemsg" aria-label="Choisir ce message">${ic("check")}</button>`); }); x.cible = null; ACT.compteChoix(x);
  },
  finchoix(x) { $(".conv", x.el).classList.remove("tri"); $$(".barchoix,.cocheb", x.el).forEach((e) => e.remove()); },
  cochemsg(x, b) { b.setAttribute("aria-checked", b.getAttribute("aria-checked") !== "true"); ACT.compteChoix(x); },
  compteChoix(x) { const l = choisis(x); $(".barchoix b", x.el).textContent = l.length || ""; $$(".barchoix [data-a]:not([data-a=finchoix])", x.el).forEach((b) => (b.disabled = !l.length || (b.dataset.a === "transfere" && l.some(secret)))); },
  supchoix(x) { const l = choisis(x); ACT.finchoix(x); l.forEach((b) => x.efface(b, !b.matches(".moi"))); },
  transfere(x) { x.feuille(`<h2>Transférer à</h2>${liste(CONTACTS.filter((k) => !partis.has(k) && !caches.has(k) && k !== x.qui), "transfereok")}`); },
  transfereok(x, b) { const l = choisis(x).map((m) => { const p = $(".peau", m).cloneNode(true); $$(".pied,.reaction,.citation,.mince,.de,.trb.pris", p).forEach((e) => e.remove()); return [p.innerHTML, m.matches(".photo") ? "photo" : ""]; }); ACT.finchoix(x); x.ferme(); x.va("conversation", { qui: b.dataset.k }); l.forEach(([h, c], i) => setTimeout(() => x.ajoute(h, c), 160 * i)); },
  // On signale une personne et un motif, jamais un message : rien de la discussion ne part.
  signaler(x, b) { x.vise = b.dataset.k || x.qui; x.feuille(`<h2>Signaler ${NOMS[x.vise]}</h2><p class="aide">Nous recevons son nom de compte et ton motif, rien de vos messages.</p><div role="radiogroup" aria-label="Motif">${["Harcèlement ou menaces", "Arnaque", "Se fait passer pour quelqu'un", "Contenu sexuel non voulu", "Danger pour un enfant", "Autre"].map((t) => `<button class="ligne motif" role="radio" aria-checked="false" data-a="motif"><span>${t}</span><i class="rad">${ic("check")}</i></button>`).join("")}</div><button class="ligne" role="switch" aria-checked="true" data-a="bascule" data-id="aussi"><span>Bloquer aussi</span><i class="int"></i></button>${gros("Signaler", "signalfait", "", "disabled")}`); },
  motif(x, b) { x.coche(b); $("[data-a=signalfait]", x.el).disabled = false; },
  signalfait(x) {
    const k = x.vise, bloque = $("[data-id=aussi]", x.el).getAttribute("aria-checked") === "true"; x.ferme();
    if (bloque) { BLOQUES.unshift([k, new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long" })]); if (!GROUPES[x.qui]) { partis.add(k); x.va("discussions", { retour: 1 }); } }
    x.dit("Signalement envoyé");
  },
  // « C'est bien toi ? » : seulement pour une personne déjà en vert, dont on connaît le téléphone. Elle répond avec Face ID, son empreinte ou son code.
  vrai(x) { if (!VERIF.has(x.qui)) return; const n = NOMS[x.qui]; vraiF(x, "", `C'est bien toi, ${n} ?`, `${n} répond sur son téléphone, avec Face ID.`, `${gros("Lui demander", "vraienvoi")}<button class="ligne" data-a="mots3"><span>Lui faire lire 3 mots<small>Son app les affiche, rien à retenir</small></span>${ic("caret-right")}</button><button class="ligne" data-a="question"><span>Lui poser une question<small>Tu juges sa réponse</small></span>${ic("caret-right")}</button>`); },
  vraienvoi(x) { const f = $(".vrai", x.el), n = NOMS[x.qui]; f.classList.add("att"); $("p", f).textContent = `${n} reçoit la question…`; setTimeout(() => { if (!f.isConnected) return; f.classList.add("oui"); $("h2", f).textContent = `C'est bien ${n}`; $("p", f).textContent = "Confirmé avec Face ID, à l'instant"; }, 3200); },
  // Une question dont toi seul juges la réponse : une faute de frappe ne compte pas, et rien ne se devine au hasard.
  question(x) { x.feuille(`<h2>Pose une question</h2><p class="aide">Une chose que ${NOMS[x.qui]} sait et que vous n'avez jamais écrite ici. Tu juges sa réponse.</p><label class="champl"><input data-s="quest" maxlength="80" placeholder="Où s'est-on rencontrés ?" aria-label="Ta question"></label>${gros("Envoyer", "questenvoi", "", "disabled")}`); },
  questenvoi(x) {
    const n = NOMS[x.qui], q = esc($("[data-s=quest]", x.el).value.trim());
    x.feuille(`<h2>${q}</h2><p class="aide" role="status">${n} écrit sa réponse…</p><div class="reponseq" hidden><small>${n} répond</small><b>au lac d'anecy</b></div><div class="deux" hidden><button class="p" data-a="questoui">C'est ${n}</button><button data-a="questnon">Ce n'est pas ${n}</button></div>`);
    const f = $(".feuille", x.el); setTimeout(() => { if (!$(".reponseq", f)) return; $(".aide", f).hidden = true; $(".reponseq", f).hidden = false; $(".deux", f).hidden = false; }, 2600);
  },
  questoui(x) { reconnu(x); vraiF(x, "oui", `C'est bien ${NOMS[x.qui]}`, "Sa réponse est la bonne"); },
  questnon(x) { OSES.delete(x.qui); VERIF.delete(x.qui); PERDU.add(x.qui); preuveAppel(x, false); x.ferme(); plusVerifie(x, "Sa réponse à ta question n'était pas la bonne."); },
  mots3(x) { const n = NOMS[x.qui]; x.feuille(`<h2>Demande-lui ses 3 mots</h2><p class="aide">L'app de ${n} les affiche en ce moment et les change à chaque fois. Écoute-les d'abord, sans rien souffler.</p><button class="mots3 cache" data-a="mots3voir" aria-label="Voir les 3 mots attendus">${MOTS.map((m) => `<b>${m}</b>`).join("")}</button><div class="deux"><button class="p" data-a="motsoui" disabled>Les mêmes</button><button data-a="motsnon">Ce n'est pas ça</button></div>`); },
  mots3voir(x, b) { b.classList.remove("cache"); $("[data-a=motsoui]", x.el).disabled = false; },
  motsoui(x) { vraiF(x, "oui", `C'est bien ${NOMS[x.qui]}`, "Ses 3 mots sont les bons"); },
  motsnon(x) { if (VERIF.delete(x.qui)) PERDU.add(x.qui); preuveAppel(x, false); plusVerifie(x, "Ses 3 mots n'étaient pas les bons."); x.feuille(`<h2>Raccroche</h2><p class="aide">Ce n'est sans doute pas ${NOMS[x.qui]}. N'envoie rien, ne donne aucun code.</p>${x.nom === "appel" ? `<div class="deux"><button class="p danger" data-fin="1" data-va="conversation" data-r="1">Raccrocher</button><button data-a="ferme">Rester</button></div>` : `<button class="gros" data-va="appel" data-q="${x.qui}">${ic("phone!")}Appeler ${NOMS[x.qui]} ici</button>`}`); },
  // Rendez-vous sûr, dans la discussion : sans réponse à l'heure dite, la personne ou le groupe reçoit le lieu.
  rdv(x) { const g = GROUPES[x.qui]; x.feuille(`<h2>Rendez-vous sûr${PI}</h2><p class="aide" hidden>${g ? "Le groupe" : NOMS[x.qui]} reçoit la demande tout de suite et confirme. Le lieu reste caché. À l'heure dite, l'app te demande si tout va bien. Sans réponse au bout de 10 minutes, ${g ? "le groupe" : NOMS[x.qui]} reçoit le lieu et ta position.</p><div class="champl"><input data-id="lieu" data-s="rdv" placeholder="Où, avec qui ?" aria-label="Où, avec qui ?" maxlength="120"></div><p class="etiq">Prévenir ${g ? "le groupe" : NOMS[x.qui]} si je ne réponds pas dans</p>${seg(["1 h", "2 h", "3 h", "5 h"], 1, "segm")}${gros("Commencer", "rdvgo", "", "disabled")}`); },
  rdvgo(x) { const qui = NOMS[GROUPES[x.qui] ? GROUPES[x.qui].m.find((m) => m !== "moi") : x.qui], fin = Date.now() + [1, 2, 3, 5][$(".feuille .seg [aria-checked=true]", x.el).dataset.i] * 36e5; x.ferme(); x.ajoute(`<div class="rdv" data-t="${fin}"><b>${ic("shield-check")}Rendez-vous sûr</b><span>Jusqu'à <time>${heure(fin)}</time></span><span class="veilleur" role="status">${ic("hourglass-medium")}<em>En attente de ${qui}</em></span><div><button data-a="rdvplus">+ 30 min</button><button class="p" data-a="rdvfin">Je vais bien</button></div></div>`, "riche"); const v = $$(".veilleur", x.el).pop(); setTimeout(() => { if (v.isConnected) { v.classList.add("ok"); v.innerHTML = `${ic("eye")}<em>${qui} veille</em>`; } }, 3200); },
  veille(x, b) { const r = b.closest(".rdv"); r.classList.add("bien"); $("span", r).textContent = "Tu veilles jusqu'à 22:00"; $("div", r).remove(); },
  veillenon(x, b) { const r = b.closest(".rdv"); $("span", r).textContent = "Tu as répondu que tu ne peux pas"; $("div", r).remove(); },
  rdvplus(x, b) { const r = b.closest(".rdv"); r.dataset.t = +r.dataset.t + 18e5; $("time", r).textContent = heure(+r.dataset.t); },
  rdvfin(x, b) { const r = b.closest(".rdv"); r.classList.add("bien"); $("span", r).textContent = `Tout va bien, ${heure(Date.now())}`; $(".veilleur", r).remove(); $("div", r).remove(); },
});
SAISIE.rdv = (x, i) => { $("[data-a=rdvgo]", x.el).disabled = i.value.trim().length < 3; };
