// Premier lancement : le nom s'écrit au milieu, puis quatre phrases. Chacune part en fumée, et cette fumée écrit la suivante.
{
const PHRASES = [["Shhgone"], ["Parle", "librement."], ["Puis", "ça s'efface."], ["Sans numéro,", "sans e-mail."], ["Même nous,", "on ne lit rien."]];
const PASSE = 2700, TIENT = 2300;
ECRANS.bienvenue = () => `<div class="ecran accueilc"><canvas class="mots" aria-hidden="true"></canvas><h1 class="lu-seul">Shhgone. Parle librement, puis ça s'efface. Sans numéro, sans e-mail. Même nous, on ne lit rien.</h1>
  <div class="bas2">${gros("Créer un compte", "etape1", "clair")}${gros("Se connecter", "dejacompte", "vide")}</div></div>`;
window.bienvenue = (x) => {
  const e = $(".accueilc", x.el), cv = $(".mots", e), calme = matchMedia("(prefers-reduced-motion:reduce)").matches;
  setTimeout(() => e.classList.add("posee"), calme ? 0 : 1300);
  let ecrit = 0; const nom = calme ? null : ecritNom(e).then((s) => { ecrit = performance.now(); return s; });
  enFumee(PHRASES).then((peins) => {
    if (!peins) return e.classList.add("sansgl"); if (calme) return peins(cv, 1, 1, 0, 1);
    let avant = 0, plume; nom.then((s) => { plume = s; });
    const im = (t) => { if (!e.isConnected) return; requestAnimationFrame(im); const s = plume ? Math.max(0, t - ecrit - 700) : 0, n = Math.floor(s / (PASSE + TIENT)), q = Math.min(1, s % (PASSE + TIENT) / PASSE);
      // Une phrase posée n'a besoin que de 20 images par seconde : seul le fond bouge.
      if ((q === 1 || !plume && !!avant) && t - avant < 50) return; avant = t; const r = cv.getBoundingClientRect(); if (plume && (r.top > innerHeight || r.bottom < 0)) return; peins(cv, n, q, t / 1000, plume ? Math.min(1, (t - ecrit) / 600) : -1); plume?.remove(); };
    requestAnimationFrame(im);
  });
};
// Retour dans l'app : la personne se reconnaît tout de suite, le nom s'écrit au-dessus d'elle.
window.retrouve = (x) => {
  const o = $(".ouv", x.el), cv = $(".mots", o); ecritNom(o, { haut: 104 }); o.offsetWidth; o.classList.add("posee");
  // Le même fond vivant que le premier lancement, sans les phrases.
  enFumee(PHRASES).then((peins) => { let avant = 0; const im = (t) => { if (!peins || !cv.isConnected) return; if (!fige()) requestAnimationFrame(im); if (avant && t - avant < 50) return; avant = t; peins(cv, 0, 0, t / 1000, -1); }; requestAnimationFrame(im); });
};
}
