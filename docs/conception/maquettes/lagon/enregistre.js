// Enregistrer un appel, à découvert : il démarre tout de suite, un son fort et reconnaissable part chez tous, et « Appel enregistré » reste écrit sur chaque écran.
// Qui n'est pas d'accord raccroche. L'enregistrement se range sur la ligne de l'appel, chiffré, chez celui qui enregistre. Rien ne passe par le serveur.
const ENREGA = new Set(["Aujourd'hui17:20", "Lundi20:11"]), NOMSENR = new Map([["Lundi20:11", "Problème de tuyau"]]);
// Un nom, si on veut, pour s'y retrouver. Il reste sur le téléphone, pour soi seul.
const champNote = (s, v) => `<div class="champl nommer">${ic("pencil-simple")}<input data-s="${s}" value="${esc(v)}" placeholder="Nom : problème de tuyau…" aria-label="Nom, pour toi seul" maxlength="40" autocomplete="off"></div>`;
SAISIE.nomenr = (x, c) => { const v = c.value.trim(), h = x.enrH; v ? NOMSENR.set(h, v) : NOMSENR.delete(h); const e = $(`.ecran [data-a=ecouteappel][data-h="${h}"]`, x.el); if (e) e.outerHTML = ligneEnr(e.dataset.h, e.dataset.t, e.dataset.d); };
SAISIE.nomvoc = () => {};
TONS.Enregistre = [0, (c, s, t) => [0, .5, 1].forEach((d) => { note(c, s, t + d, .2, 988, 988, .6); note(c, s, t + d + .2, .22, 1319, 1319, .6); })];
const temoinEnr = (x, mot) => { tonalite("Enregistre"); const p = $(".chf", x.el); p.classList.add("enr"); p.setAttribute("role", "status"); p.innerHTML = `<i></i>${mot}`; };
const demandeEnr = (x) => { x.enrT = 0; if (x.qui === "max") x.plus(() => { if (!$(".touches.cinq", x.el) || x.enrT) return; temoinEnr(x, "Max enregistre l'appel"); $(".chf", x.el).insertAdjacentHTML("afterend", `<button class="refusenr" data-a="refusenr">Refuser</button>`); }, 4500); };
const finEnr = (x, nom) => { if (!x.enrT || nom === "appel") return; const s = Math.max(1, Math.round((Date.now() - x.enrT) / 1000)), k = x.enrQui; x.enrT = 0; APPELS.unshift([k, NOMS[k], "sortant", s < 60 ? `${s} s` : `${Math.round(s / 60)} min`, "18:07", "Aujourd'hui"]); ENREGA.add("Aujourd'hui18:07"); if (nom === "appels") relit(x); x.dit("Enregistrement rangé dans Appels", 0, 0, "record"); };
Object.assign(ACT, {
  enrappel(x) {
    if (x.enrT) return ACT.arreteenr(x); if (!$(".touches.cinq", x.el)) return;
    x.enrT = Date.now(); x.enrQui = x.qui; temoinEnr(x, "Appel enregistré"); x.dit(GROUPES[x.qui] ? "Tout le monde entend le son et le voit à l'écran" : `${NOMS[x.qui]} entend le son et le voit à l'écran`, 0, 0, "record");
    $(".enrb", x.el).classList.add("on"); $(".enrb", x.el).setAttribute("aria-label", "Arrêter l'enregistrement");
  },
  arreteenr(x) { finEnr(x); tonalite("Enregistre"); $(".enrb", x.el).classList.remove("on"); $(".enrb", x.el).setAttribute("aria-label", "Enregistrer l'appel"); const p = $(".chf", x.el); p.classList.remove("enr"); p.innerHTML = `${ic("lock-simple!")}Chiffré de bout en bout`; },
  ecouteappel(x, b) { const h = b.dataset.h; x.enrH = h; x.feuille(`<h2>${b.dataset.t}<small>${b.dataset.d}</small></h2>${champNote("nomenr", NOMSENR.get(h) || "")}<div class="ecoutea">${VOCAL(7)}</div><button class="ligne d" data-a="supenr" data-h="${h}">${ic("trash")}<span>Supprimer l'enregistrement</span></button>`); },
  // Refuser arrête l'enregistrement chez l'autre et efface ce qui a été pris ; l'appel continue.
  refusenr(x, b) { x.sort(b, { opacity: 0 }, T2); const p = $(".chf", x.el); p.classList.remove("enr"); p.innerHTML = `${ic("lock-simple!")}Chiffré de bout en bout`; tonalite("Enregistre"); x.dit("Enregistrement arrêté et effacé", 0, 0, "record"); },
  nommevoc(x) { const b = x.cible; x.vocN = b; x.feuille(`<h2>Nommer ce vocal</h2>${champNote("nomvoc", b.dataset.nom || "")}${gros("Enregistrer", "nomvocok")}`); $(".nommer input", x.el).focus({ preventScroll: true }); },
  nomvocok(x) { const b = x.vocN, v = $(".nommer input", x.el).value.trim(), p = $(".voc", b); $(".nomv", b)?.remove(); if (v) { b.dataset.nom = v; p.insertAdjacentHTML("beforebegin", `<span class="nomv">${esc(v)}</span>`); } else delete b.dataset.nom; x.ferme(); },
  supenr(x, b) { const h = b.dataset.h; ENREGA.delete(h); x.defais = () => ENREGA.add(h); x.ferme(); relit(x); x.dit("Enregistrement supprimé", true); },
});
