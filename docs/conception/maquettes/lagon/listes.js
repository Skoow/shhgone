// Mes listes de discussions : toucher + en crée une, un appui long sur une liste la modifie.
const cochees = (x) => $$("[data-a=cochel][aria-checked=true]", x.el).map((b) => b.dataset.k), LISTES_MAX = 10;
Object.assign(ACT, {
  filtre(x, b) { if (x.long) { x.long = false; return; } filtre = +b.dataset.i; relit(x); },
  filtreappels(x, b) { filtreAppels = +b.dataset.i; relit(x); },
  bordf(x, b) { const f = $(".barref .filtres", x.el), s = +b.dataset.s; f.scrollBy({ left: s * f.clientWidth * .8, behavior: fige() ? "auto" : "smooth" }); },
  liste(x, b) {
    const i = b.dataset.i ? b.dataset.i - 3 : -1, l = LISTES[i], qui = rangees.map((r) => r[0]).filter((k) => k !== "notes" && !partis.has(k) && !caches.has(k));
    if (!l && LISTES.length >= LISTES_MAX) return x.dit(`${LISTES_MAX} listes au plus`);
    x.feuille(`<h2>${l ? "Modifier la liste" : "Nouvelle liste"}${PI}</h2><p class="aide" hidden>Une liste range tes discussions, pour toi seul. Personne ne sait dans quelle liste il est. Pour la modifier ensuite : appui long sur son nom.</p><div class="champl"><input data-s="nliste" value="${l ? esc(l.n) : ""}" placeholder="Nom : amis, sport, voisins…" aria-label="Nom de la liste" maxlength="20" autocomplete="off"></div><div class="nvqui" role="group" aria-label="Discussions">${qui.map((k) => `<button role="checkbox" aria-checked="${!!l?.m.includes(k)}" data-a="cochel" data-k="${k}">${av(k)}<i class="rad">${ic("check")}</i><span>${esc(NOMS[k])}</span></button>`).join("")}</div>${gros(l ? "Enregistrer" : "Créer", "listeok", "", `data-i="${i}" ${l ? "" : "disabled"}`)}${l ? `<button class="ligne d" data-a="listesup" data-i="${i}"><span>Supprimer la liste</span></button>` : ""}`);
  },
  cochel(x, b) { b.setAttribute("aria-checked", b.getAttribute("aria-checked") !== "true"); SAISIE.nliste(x); },
  listeok(x, b) { const l = { n: $("[data-s=nliste]", x.el).value.trim(), m: cochees(x) }, i = +b.dataset.i; if (i < 0) filtre = LISTES.push(l) + 2; else LISTES[i] = l; x.ferme(); relit(x); },
  listesup(x, b) { const [l] = LISTES.splice(+b.dataset.i, 1); filtre = 0; x.defais = () => { LISTES.splice(+b.dataset.i, 0, l); }; x.ferme(); relit(x); x.dit(`Liste « ${esc(l.n)} » supprimée, tes discussions restent`, true); },
});
SAISIE.nliste = (x) => { const b = $("[data-a=listeok],.gros.listeok", x.el); b.disabled = !$("[data-s=nliste]", x.el).value.trim() || !!$("[data-a=cochel]", x.el) && !cochees(x).length; };
