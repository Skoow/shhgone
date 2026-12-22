// Recherche dans les discussions, signalement, « C'est bien toi ? », rendez-vous sûr.
const ligneAct = (i, t, a, s = "") => `<button class="ligne" data-a="${a}"><span>${ic(i)}${t}</span><small>${s}${ic("caret-right")}</small></button>`;
const texteDe = (b) => { const c = $(".peau", b).cloneNode(true); $$(".pied,.citation,.reaction,.mince,.de", c).forEach((x) => x.remove()); return b.matches(".prot,.photo,.efface") || $(".voc,.scelle,.sond,.cartec", c) ? "" : c.textContent.trim(); };
const surligne = (t, q) => { const i = plat(t).indexOf(q), d = Math.max(0, i - 18); return (d ? "…" : "") + esc(t.slice(d, i)) + `<mark>${esc(t.slice(i, i + q.length))}</mark>` + esc(t.slice(i + q.length)); };
// Même longueur que le texte d'origine, sans accents ni majuscules.
const plat = (t) => [...t].map((c) => c.normalize("NFD")[0].toLowerCase()).join("");

SAISIE.discus = (x, i) => {
  const q = plat(i.value.trim()), l = rangees.filter(([k, n]) => !partis.has(k) && plat(n).includes(q)), m = [];
  if (q.length > 1) for (const [k, n] of rangees) if (!partis.has(k)) $$(".b", x.filDe(k)).forEach((b, j) => { const t = texteDe(b); if (plat(t).includes(q)) m.push([k, n, t, $(".pied span", b)?.textContent || "", j]); });
  i.closest(".nappe").classList.toggle("trouve", !!q); $(".liste", x.el).innerHTML = l.map((l) => rangee(l, x)).join("");
  $(".resul", x.el).innerHTML = m.length ? `<h3 class="titreg">Messages</h3>${m.map(([k, n, t, h, j]) => `<button class="li" data-a="vamessage" data-k="${k}" data-j="${j}">${av(k)}<span class="m"><b>${n}</b><span><span>${surligne(t, q)}</span></span></span><span class="f">${h}</span></button>`).join("")}` : q && !l.length ? `<p class="vide">Rien trouvé sur ce téléphone</p>` : "";
};
let rdv = null;
const heure = (t) => new Date(t).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
const MOTS = ["violon", "marée", "lanterne"], MOTIFS = ["Arnaque", "Harcèlement", "Contenu illégal", "Menace", "Autre"];
Object.assign(ACT, {
  vamessage(x, b) { x.va("conversation", { qui: b.dataset.k }); const m = $$(".b", x.el)[b.dataset.j]; if (m) { m.scrollIntoView({ block: "center" }); m.classList.add("trouvee"); } },
  // Signaler : on touche les messages à montrer ; rien d'autre ne part.
  choisirmsg(x) { x.ferme(); const c = $(".conv", x.el); c.classList.add("tri"); $(".pose", c).insertAdjacentHTML("beforeend", `<div class="barchoix verre"><button data-a="finchoix">Annuler</button><button class="p" data-a="motif" disabled>Suivant</button></div>`); $$(".b", c).forEach((b) => { b.insertAdjacentHTML("beforeend", `<button class="cocheb" role="checkbox" aria-checked="false" data-a="cochemsg" aria-label="Joindre ce message">${ic("check")}</button>`); }); },
  finchoix(x) { $(".conv", x.el).classList.remove("tri"); $$(".barchoix,.cocheb", x.el).forEach((e) => e.remove()); },
  cochemsg(x, b) { b.setAttribute("aria-checked", b.getAttribute("aria-checked") !== "true"); const n = $$(".cocheb[aria-checked=true]", x.el).length, s = $("[data-a=motif]", x.el); s.disabled = !n; s.textContent = n ? `Suivant (${n})` : "Suivant"; },
  motif(x) { const n = $$(".cocheb[aria-checked=true]", x.el).length; x.feuille(`<h2>Pourquoi ?</h2><div class="motifs" role="radiogroup" aria-label="Motif">${MOTIFS.map((m) => `<button role="radio" aria-checked="false" data-a="choixmotif">${m}</button>`).join("")}</div><button class="ligne" role="switch" aria-checked="true" data-a="bascule" data-id="bloq"><span>Bloquer aussi</span><i class="int"></i></button>${gros(`Envoyer ${n} message${n > 1 ? "s" : ""}`, "signalok", "", "disabled")}`); },
  choixmotif(x, b) { x.coche(b); $("[data-a=signalok]", x.el).disabled = false; },
  signalok(x) { const bloq = $("[data-id=bloq]", x.el).getAttribute("aria-checked") === "true", n = NOMS[x.qui]; ACT.finchoix(x); x.ferme(); if (bloq) { partis.add(x.qui); x.va("discussions", { retour: 1 }); } x.dit(bloq ? `${n} signalé et bloqué` : "Signalement envoyé"); },
  // La question part dès l'ouverture ; les mots servent quand il n'y a pas de réponse, au téléphone par exemple.
  vrai(x) { const n = NOMS[x.qui]; x.feuille(`<h2>C'est bien toi ?<button class="info" data-a="infovrai" aria-label="Comment ça marche">i</button></h2><p class="attente" role="status"><i></i>Question envoyée à ${n}</p><button class="ligne" data-va="appel" data-q="${x.qui}"><span>${ic("phone")}Rappeler dans Shhgone</span><small>${ic("caret-right")}</small></button>${ligneAct("ear", "Demander ses 3 mots", "mots3")}`);
    const f = $(".feuille", x.el); x.plus(() => { const p = f.isConnected && $(".attente", f); if (p) { p.classList.add("oui"); p.innerHTML = `${ic("seal-check!")}C'est bien ${n}, confirmé par Face ID`; } }, 4200); },
  infovrai(x) { x.feuille(`<h2>C'est bien toi ?</h2><dl><dt>Un doute au téléphone</dt><dd>Quelqu'un t'appelle ou t'écrit ailleurs en se faisant passer pour un proche : demande-lui ici.</dd><dt>Les 3 mots</dt><dd>Son téléphone et le tien affichent les mêmes, sans réseau. Ils changent toutes les 2 minutes. Ne dis jamais les tiens.</dd><dt>Pas de réponse</dt><dd>Ça ne prouve rien, ni dans un sens ni dans l'autre.</dd></dl>`); },
  mots3(x) { x.feuille(`<h2>Ses 3 mots</h2><dl><dd>Demande à ${NOMS[x.qui]} ses 3 mots, sans rien lui souffler. Il faut les entendre avant de regarder.</dd></dl>${gros("Je les ai entendus", "mots3ok")}`); },
  mots3ok(x) { x.feuille(`<h2>Les mêmes ?</h2><p class="mots3">${MOTS.map((m) => `<b>${m}</b>`).join("")}</p><div class="deux"><button data-a="motsnon">Non</button><button class="p" data-a="motsoui">Oui</button></div>`); },
  motsoui(x) { x.ferme(); x.dit(`C'est bien ${NOMS[x.qui]}`); },
  motsnon(x) { x.feuille(`<h2>Raccroche</h2><dl><dd>Ce n'est peut-être pas ${NOMS[x.qui]}. N'envoie rien, ne donne aucun code, et rappelle ici.</dd></dl><button class="gros" data-va="appel" data-q="${x.qui}">${ic("phone!")}Rappeler ${NOMS[x.qui]}</button>`); },
  // Rendez-vous sûr : sans nouvelles à l'heure dite, les proches choisis reçoivent le lieu et la personne.
  rdv(x) { x.feuille(`<h2>Rendez-vous sûr<button class="info" data-a="infordv" aria-label="Comment ça marche">i</button></h2><div class="champl"><input data-id="lieu" data-s="rdv" placeholder="Où, avec qui ?" aria-label="Où, avec qui ?" maxlength="120"></div><h3 class="titreg">Prévenir si je ne réponds pas dans</h3>${seg(["1 h", "2 h", "3 h", "5 h"], 1, "segm")}<h3 class="titreg">Qui prévenir</h3><div class="proches">${CONTACTS.filter((k) => !partis.has(k)).map((k) => `<button role="checkbox" aria-checked="false" data-a="proche" data-k="${k}">${av(k)}${NOMS[k]}</button>`).join("")}</div>${gros("Commencer", "rdvgo", "", "disabled")}`); },
  infordv(x) { x.feuille(`<h2>Rendez-vous sûr</h2><dl><dt>Pendant</dt><dd>Personne ne voit rien, pas même tes proches : l'enveloppe est fermée.</dd><dt>À l'heure dite</dt><dd>On te demande si tout va bien. Sans réponse au bout de 10 minutes, tes proches peuvent l'ouvrir.</dd><dt>Sous la contrainte</dt><dd>Ton code de détresse affiche « Je vais bien » et prévient tes proches en silence.</dd></dl>`); },
  proche(x, b) { b.setAttribute("aria-checked", b.getAttribute("aria-checked") !== "true"); SAISIE.rdv(x); },
  rdvgo(x) { rdv = { fin: Date.now() + [1, 2, 3, 5][$(".seg [aria-checked=true]", x.el).dataset.i] * 36e5, qui: $$("[data-a=proche][aria-checked=true]", x.el).map((b) => b.dataset.k) }; x.va("discussions"); },
  rdvvoir(x) { x.feuille(`<h2>Tout va bien ?</h2><dl><dd>Sans nouvelles à ${heure(rdv.fin)}, ${rdv.qui.map((k) => NOMS[k]).join(", ").replace(/, ([^,]*)$/, " et $1")} ${rdv.qui.length > 1 ? "seront prévenus" : "aura l'alerte"}.</dd></dl>${gros("Je vais bien, c'est fini", "rdvfin")}<div class="deux"><button data-a="rdvplus">+ 30 min</button><button class="p danger" data-a="rdvaide">Besoin d'aide</button></div>`); },
  rdvfin(x) { rdv = null; x.va("discussions"); x.dit("Rendez-vous terminé"); }, rdvplus(x) { rdv.fin += 18e5; x.va("discussions"); x.dit(`Jusqu'à ${heure(rdv.fin)}`); }, rdvaide(x) { rdv = null; x.va("discussions"); x.dit("Tes proches sont prévenus"); },
});
SAISIE.rdv = (x) => { $("[data-a=rdvgo]", x.el).disabled = $("[data-id=lieu]", x.el).value.trim().length < 3 || !$("[data-a=proche][aria-checked=true]", x.el); };
