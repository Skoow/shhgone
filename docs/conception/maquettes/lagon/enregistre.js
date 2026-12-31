// Enregistrer un appel, à découvert : l'autre accepte d'abord, un son part des deux côtés, un point rouge reste chez les deux, et chacun peut arrêter.
// L'enregistrement se range sur la ligne de l'appel, chiffré, sur les deux téléphones. Rien ne passe par le serveur.
const ENREGA = new Set(["Aujourd'hui17:20"]);
TONS.Enregistre = [0, (c, s, t) => { note(c, s, t, .16, 880, 880, .3); note(c, s, t + .22, .16, 880, 880, .3); }];
const demandeEnr = (x) => { x.enrT = 0; if (x.qui === "max" && !ENREGA.max) x.plus(() => { if ($(".touches.cinq", x.el)) x.feuille(`<h2>Max veut enregistrer l'appel</h2><p class="aide">Si tu acceptes, vous gardez tous les deux l'enregistrement. Tu peux l'arrêter quand tu veux.</p><div class="envois"><button data-a="refuseenr">Refuser</button>${gros("Accepter", "commenceenr")}</div>`); }, 4500); };
const finEnr = (x, nom) => { if (!x.enrT || nom === "appel") return; const s = Math.max(1, Math.round((Date.now() - x.enrT) / 1000)), k = x.enrQui; x.enrT = 0; APPELS.unshift([k, NOMS[k], "sortant", s < 60 ? `${s} s` : `${Math.round(s / 60)} min`, "18:07", "Aujourd'hui"]); ENREGA.add("Aujourd'hui18:07"); if (nom === "appels") relit(x); x.dit("Enregistrement rangé dans Appels", 0, 0, "record"); };
Object.assign(ACT, {
  enrappel(x) {
    if (x.enrT) return ACT.arreteenr(x);
    const g = GROUPES[x.qui]; x.feuille(`<h2>Enregistrer l'appel ?</h2><p class="aide">${g ? "Chacun doit accepter." : `${NOMS[x.qui]} doit accepter.`} Un son prévient tout le monde, et un point rouge reste affiché.</p>${gros("Demander", "demandeenr")}`);
  },
  demandeenr(x) { x.ferme(); $(".chf", x.el).innerHTML = `${ic("record")}On attend l'accord`; x.plus(() => ACT.commenceenr(x), 2200); },
  refuseenr(x) { ENREGA.max = 1; x.ferme(); x.dit("Refusé. Max le sait"); },
  commenceenr(x) {
    x.ferme(); if (!$(".touches.cinq", x.el)) return; if (x.qui === "max") ENREGA.max = 1; x.enrT = Date.now(); x.enrQui = x.qui; tonalite("Enregistre"); $(".enrb", x.el).classList.add("on"); $(".enrb", x.el).setAttribute("aria-label", "Arrêter l'enregistrement");
    const p = $(".chf", x.el); p.classList.add("enr"); p.setAttribute("role", "status"); p.innerHTML = "<i></i>Appel enregistré";
  },
  arreteenr(x) { finEnr(x); tonalite("Enregistre"); $(".enrb", x.el).classList.remove("on"); $(".enrb", x.el).setAttribute("aria-label", "Enregistrer l'appel"); const p = $(".chf", x.el); p.classList.remove("enr"); p.innerHTML = `${ic("lock-simple!")}Chiffré de bout en bout`; },
  ecouteappel(x, b) { const k = b.dataset.q; x.feuille(`<h2>Appel avec ${NOMS[k]}</h2><div class="ecoutea">${VOCAL(7)}</div><button class="ligne" data-va="appel" data-q="${k}">${ic("phone")}<span>Rappeler</span></button><button class="ligne d" data-a="supenr" data-h="${b.dataset.h}">${ic("trash")}<span>Supprimer l'enregistrement<small>Chez toi seulement</small></span></button>`); },
  supenr(x, b) { const h = b.dataset.h; ENREGA.delete(h); x.defais = () => ENREGA.add(h); x.ferme(); relit(x); x.dit("Enregistrement supprimé", true); },
});
