// Enregistrer un appel, à découvert : il démarre tout de suite, un son fort et reconnaissable part chez tous, et « Appel enregistré » reste écrit sur chaque écran.
// Qui n'est pas d'accord raccroche. L'enregistrement se range sur la ligne de l'appel, chiffré, chez celui qui enregistre. Rien ne passe par le serveur.
const ENREGA = new Set(["Aujourd'hui17:20", "Lundi20:11"]);
TONS.Enregistre = [0, (c, s, t) => [0, .5, 1].forEach((d) => { note(c, s, t + d, .2, 988, 988, .6); note(c, s, t + d + .2, .22, 1319, 1319, .6); })];
const temoinEnr = (x, mot) => { tonalite("Enregistre"); const p = $(".chf", x.el); p.classList.add("enr"); p.setAttribute("role", "status"); p.innerHTML = `<i></i>${mot}`; };
const demandeEnr = (x) => { x.enrT = 0; if (x.qui === "max") x.plus(() => { if (!$(".touches.cinq", x.el) || x.enrT) return; temoinEnr(x, "Max enregistre l'appel"); x.dit("Max enregistre l'appel", 0, 0, "record"); }, 4500); };
const finEnr = (x, nom) => { if (!x.enrT || nom === "appel") return; const s = Math.max(1, Math.round((Date.now() - x.enrT) / 1000)), k = x.enrQui; x.enrT = 0; APPELS.unshift([k, NOMS[k], "sortant", s < 60 ? `${s} s` : `${Math.round(s / 60)} min`, "18:07", "Aujourd'hui"]); ENREGA.add("Aujourd'hui18:07"); if (nom === "appels") relit(x); x.dit("Enregistrement rangé dans Appels", 0, 0, "record"); };
Object.assign(ACT, {
  enrappel(x) {
    if (x.enrT) return ACT.arreteenr(x); if (!$(".touches.cinq", x.el)) return;
    x.enrT = Date.now(); x.enrQui = x.qui; temoinEnr(x, "Appel enregistré"); x.dit(GROUPES[x.qui] ? "Tout le monde entend le son et le voit à l'écran" : `${NOMS[x.qui]} entend le son et le voit à l'écran`, 0, 0, "record");
    $(".enrb", x.el).classList.add("on"); $(".enrb", x.el).setAttribute("aria-label", "Arrêter l'enregistrement");
  },
  arreteenr(x) { finEnr(x); tonalite("Enregistre"); $(".enrb", x.el).classList.remove("on"); $(".enrb", x.el).setAttribute("aria-label", "Enregistrer l'appel"); const p = $(".chf", x.el); p.classList.remove("enr"); p.innerHTML = `${ic("lock-simple!")}Chiffré de bout en bout`; },
  ecouteappel(x, b) { const h = b.dataset.h; x.feuille(`<h2>${b.dataset.t}</h2><div class="ecoutea">${VOCAL(7)}</div><button class="ligne d" data-a="supenr" data-h="${h}">${ic("trash")}<span>Supprimer l'enregistrement</span></button>`); },
  supenr(x, b) { const h = b.dataset.h; ENREGA.delete(h); x.defais = () => ENREGA.add(h); x.ferme(); relit(x); x.dit("Enregistrement supprimé", true); },
});
