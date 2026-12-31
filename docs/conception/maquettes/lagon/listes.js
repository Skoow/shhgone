// Mes catégories de discussions : toucher + en crée une, un appui long la modifie ou la supprime. « Toutes » reste toujours.
const cochees = (x) => $$("[data-a=cochel][aria-checked=true]", x.el).map((b) => b.dataset.k), LISTES_MAX = 10;
Object.assign(ACT, {
  filtre(x, b) { if (x.long) { x.long = false; return; } filtre = +b.dataset.i; relit(x); },
  filtreappels(x, b) { filtreAppels = +b.dataset.i; relit(x); if (!fige()) $(".defile", x.el).animate([{ opacity: 0, transform: "translateY(6px)" }, {}], { duration: T2, easing: VITE }); },
  emocat(x, b) { const i = $("[data-s=nliste]", x.el), e = b.dataset.e, t = i.value.replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, ""); i.value = i.value.startsWith(e) ? t : `${e} ${t}`; SAISIE.nliste(x); },
  catauto(x, b) { filtre = LISTES.push({ n: AUTOS[b.dataset.i], auto: +b.dataset.i }); x.ferme(); relit(x); },
  bordf(x, b) { const f = $(".barref .filtres", x.el), s = +b.dataset.s; f.scrollBy({ left: s * f.clientWidth * .8, behavior: fige() ? "auto" : "smooth" }); },
  liste(x, b) {
    const i = b.dataset.i ? b.dataset.i - 1 : -1, l = LISTES[i], qui = rangees.map((r) => r[0]).filter((k) => k !== "notes" && !partis.has(k) && !caches.has(k)), manque = [1, 2].filter((a) => !LISTES.some((z) => z.auto === a));
    if (!l && LISTES.length >= LISTES_MAX) return x.dit(`${LISTES_MAX} catégories au plus`);
    x.feuille(`<h2>${l ? "Modifier la catégorie" : "Nouvelle catégorie"}${PI}</h2><p class="aide" hidden>Une catégorie range tes discussions, pour toi seul. Personne ne sait dans laquelle il est. Pour la modifier ou la supprimer : appui long sur son nom.</p>${!l && manque.length ? `<div class="voixg">${manque.map((a) => `<button data-a="catauto" data-i="${a}">Remettre « ${AUTOS[a]} »</button>`).join("")}</div>` : ""}<div class="champl"><input data-s="nliste" value="${l ? esc(l.n) : ""}" placeholder="Nom : amis, sport, voisins…" aria-label="Nom de la catégorie" maxlength="20" autocomplete="off"></div><div class="emocat" role="group" aria-label="Émoji devant le nom">${["🎉", "💼", "🏠", "❤️", "⚽", "✈️", "🎓"].map((e) => `<button data-a="emocat" data-e="${e}" aria-label="${e}">${dessineEmo(e)}</button>`).join("")}</div>${l?.auto ? `<p class="aide">${l.auto === 2 ? "Tous tes groupes y vont tout seuls." : "Toutes tes discussions à deux y vont toutes seules."}</p>` : `<div class="nvqui" role="group" aria-label="Discussions">${qui.map((k) => `<button role="checkbox" aria-checked="${!!l?.m.includes(k)}" data-a="cochel" data-k="${k}">${av(k)}<i class="rad">${ic("check")}</i><span>${NOMS[k]}</span></button>`).join("")}</div>`}${gros(l ? "Enregistrer" : "Créer", "listeok", "", `data-i="${i}" ${l ? "" : "disabled"}`)}${l ? `<button class="ligne d" data-a="listesup" data-i="${i}"><span>Supprimer la catégorie</span></button>` : ""}`);
  },
  cochel(x, b) { b.setAttribute("aria-checked", b.getAttribute("aria-checked") !== "true"); SAISIE.nliste(x); },
  listeok(x, b) { const i = +b.dataset.i, l = { n: $("[data-s=nliste]", x.el).value.trim(), m: cochees(x), auto: LISTES[i]?.auto }; if (i < 0) filtre = LISTES.push(l); else LISTES[i] = l; x.ferme(); relit(x); },
  listesup(x, b) { const [l] = LISTES.splice(+b.dataset.i, 1); filtre = 0; x.defais = () => { LISTES.splice(+b.dataset.i, 0, l); }; x.ferme(); relit(x); x.dit(`« ${dessineEmo(esc(l.n))} » supprimée, tes discussions restent`, true); },
});
SAISIE.nliste = (x) => { const b = $("[data-a=listeok],.gros.listeok", x.el); b.disabled = !$("[data-s=nliste]", x.el).value.trim() || !!$("[data-a=cochel]", x.el) && !cochees(x).length; };
