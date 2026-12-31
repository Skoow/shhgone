// Enregistrer un appel, à découvert : il démarre tout de suite, un son fort et reconnaissable part chez tous, et « Appel enregistré » reste écrit sur chaque écran.
// Qui n'est pas d'accord refuse : tout s'arrête, rien n'est gardé d'aucun côté, et personne ne peut relancer pendant cet appel. L'enregistrement se range sur la ligne de l'appel, chiffré, chez celui qui enregistre. Rien ne passe par le serveur.
const ENREGA = new Set(["Aujourd'hui17:20", "Lundi20:11"]), NOMSENR = new Map([["Lundi20:11", "Problème de tuyau"]]);
// Un nom, si on veut, pour s'y retrouver. Il reste sur le téléphone, pour soi seul.
const champNote = (s, v) => `<div class="champl nommer">${ic("pencil-simple")}<input data-s="${s}" value="${esc(v)}" placeholder="Nom : problème de tuyau…" aria-label="Nom, pour toi seul" maxlength="40" autocomplete="off"></div>`;
SAISIE.nomenr = (x, c) => { const v = c.value.trim(), h = x.enrH; v ? NOMSENR.set(h, v) : NOMSENR.delete(h); const e = $(`.ecran [data-a=ecouteappel][data-h="${h}"]`, x.el); if (e) e.parentNode.outerHTML = ligneEnr(e.dataset.h, e.dataset.t, e.dataset.d); };
SAISIE.nomvoc = () => {};
// Lire un enregistrement sur sa ligne : le bouton, une barre et le temps passé. Un seul à la fois ; il s'arrête quand la ligne quitte l'écran.
const secondes = (d) => { const m = /(\d+) (min|s)/.exec(d); return m ? m[1] * (m[2] === "min" ? 60 : 1) : 60; }, minutes = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const tempsEnr = (d) => `<span class="tpse"><i></i><em>${minutes(secondes(d))}</em></span>`;
const btLire = (h, d) => `<button class="rappel lirenr" data-a="lirenr" data-h="${h}" data-s="${secondes(d)}" aria-label="Lire l'enregistrement">${ic("play!")}</button>`;
TONS.Enregistre = [0, (c, s, t) => [0, .5, 1].forEach((d) => { note(c, s, t + d, .2, 988, 988, .6); note(c, s, t + d + .2, .22, 1319, 1319, .6); })];
const temoinEnr = (x, mot) => { tonalite("Enregistre"); const p = $(".chf", x.el); p.classList.add("enr"); p.setAttribute("role", "status"); p.innerHTML = `<i></i>${mot}`; };
const refuse = (x) => { x.enrT = 0; x.enrNon = true; tonalite("Enregistre"); const p = $(".chf", x.el), b = $(".enrb", x.el); p.classList.remove("enr"); p.innerHTML = `${ic("lock-simple!")}Chiffré de bout en bout`; b.classList.remove("on"); b.classList.add("non"); b.setAttribute("aria-label", "Enregistrement refusé pour cet appel"); const r = $(".refusenr", x.el); if (r) x.sort(r, { opacity: 0 }, T2); };
const demandeEnr = (x) => { x.enrT = 0; if (!x.debut) x.enrNon = false; if (x.enrNon) return $(".enrb", x.el).classList.add("non"); if (x.qui === "max") x.plus(() => { if (!$(".touches.cinq", x.el) || x.enrT || x.enrNon) return; temoinEnr(x, "Max enregistre l'appel"); $(".chf", x.el).insertAdjacentHTML("afterend", `<button class="refusenr" data-a="refusenr">Refuser</button>`); }, 4500); };
const finEnr = (x, nom) => { if (!x.enrT || nom === "appel") return; const s = Math.max(1, Math.round((Date.now() - x.enrT) / 1000)), k = x.enrQui; x.enrT = 0; APPELS.unshift([k, NOMS[k], "sortant", s < 60 ? `${s} s` : `${Math.round(s / 60)} min`, "18:07", "Aujourd'hui"]); ENREGA.add("Aujourd'hui18:07"); if (nom === "appels") relit(x); x.dit("Enregistrement rangé dans Appels", 0, 0, "record"); };
Object.assign(ACT, {
  enrappel(x) {
    if (x.enrNon) return x.dit("Refusé : aucun enregistrement pendant cet appel", 0, 0, "prohibit"); if (x.enrT) return ACT.arreteenr(x); if (!x.debut) return x.dit("Disponible une fois l'appel commencé", 0, 0, "record"); if (!$(".touches.cinq", x.el)) return;
    x.enrT = Date.now(); x.enrQui = x.qui; temoinEnr(x, "Appel enregistré"); x.dit(GROUPES[x.qui] ? "Tout le monde entend le son et le voit à l'écran" : `${NOMS[x.qui]} entend le son et le voit à l'écran`, 0, 0, "record");
    $(".enrb", x.el).classList.add("on"); $(".enrb", x.el).setAttribute("aria-label", "Arrêter l'enregistrement");
    if (x.qui === "awa") x.plus(() => { if (x.enrT) { refuse(x); x.dit("Awa a refusé. Rien n'est gardé", 0, 0, "prohibit"); } }, 3000);
  },
  arreteenr(x) { finEnr(x); tonalite("Enregistre"); $(".enrb", x.el).classList.remove("on"); $(".enrb", x.el).setAttribute("aria-label", "Enregistrer l'appel"); const p = $(".chf", x.el); p.classList.remove("enr"); p.innerHTML = `${ic("lock-simple!")}Chiffré de bout en bout`; },
  ecouteappel(x, b) { const h = b.dataset.h; x.enrH = h; x.feuille(`<h2>${b.dataset.t}<small>${b.dataset.d}</small></h2>${champNote("nomenr", NOMSENR.get(h) || "")}<div class="ecoutea">${VOCAL(7)}</div><button class="ligne d" data-a="supenr" data-h="${h}">${ic("trash")}<span>Supprimer l'enregistrement</span></button>`); },
  refusenr(x) { refuse(x); x.dit("Refusé. Rien n'est gardé, d'aucun côté", 0, 0, "prohibit"); },
  lirenr(x, b) {
    const on = b.classList.toggle("lit"); clearInterval(x.lecE); $$(".lirenr.lit", x.el).forEach((z) => { if (z !== b) { z.classList.remove("lit"); z.innerHTML = ic("play!"); } }); b.innerHTML = ic(on ? "pause!" : "play!"); b.setAttribute("aria-label", on ? "Pause" : "Lire l'enregistrement"); if (!on) return;
    const z = $(".tpse", b.parentNode), n = +b.dataset.s; z.classList.add("ici"); let s = +(b.dataset.p || 0);
    const pas = () => { if (!b.isConnected) return clearInterval(x.lecE); if (s > n) { b.dataset.p = 0; return ACT.lirenr(x, b); } b.dataset.p = s; $("i", z).style.setProperty("--p", s / n); $("em", z).textContent = `${minutes(s)} / ${minutes(n)}`; s++; }; pas(); x.lecE = setInterval(pas, 1000);
  },
  nommevoc(x) { const b = x.cible; x.vocN = b; x.feuille(`<h2>Nommer ce vocal</h2>${champNote("nomvoc", b.dataset.nom || "")}${gros("Enregistrer", "nomvocok")}`); $(".nommer input", x.el).focus({ preventScroll: true }); },
  nomvocok(x) { const b = x.vocN, v = $(".nommer input", x.el).value.trim(), p = $(".voc", b); $(".nomv", b)?.remove(); if (v) { b.dataset.nom = v; p.insertAdjacentHTML("beforebegin", `<span class="nomv">${esc(v)}</span>`); } else delete b.dataset.nom; x.ferme(); },
  supenr(x, b) { const h = b.dataset.h; ENREGA.delete(h); x.defais = () => ENREGA.add(h); x.ferme(); relit(x); x.dit("Enregistrement supprimé", true); },
});
