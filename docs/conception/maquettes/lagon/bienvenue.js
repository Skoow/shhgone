// Premier lancement : quatre phrases en grand. Chacune part en fumée, et cette fumée écrit la suivante.
{
const PHRASES = [["Shhgone"], ["Parle", "librement."], ["Puis", "ça s'efface."], ["Sans numéro,", "sans e-mail."], ["Même nous,", "on ne lit rien."]];
const PASSE = 2700, TIENT = 2300;
ECRANS.bienvenue = () => `<div class="ecran accueilc"><canvas class="mots" aria-hidden="true"></canvas><h1 class="lu-seul">Shhgone. Parle librement, puis ça s'efface. Sans numéro, sans e-mail. Même nous, on ne lit rien.</h1>
  <div class="bas2">${gros("Créer un compte", "etape1", "clair")}${gros("Se connecter", "dejacompte", "vide")}</div></div>`;
window.bienvenue = (x) => {
  const e = $(".accueilc", x.el), cv = $(".mots", e), calme = matchMedia("(prefers-reduced-motion:reduce)").matches;
  setTimeout(() => e.classList.add("posee"), calme ? 0 : 1500);
  enFumee(PHRASES).then((peins) => {
    if (!peins) return e.classList.add("sansgl"); if (calme) return peins(cv, 1, 1, 0);
    const t0 = performance.now(); let avant = 0;
    const im = (t) => { if (!e.isConnected) return; requestAnimationFrame(im); const s = Math.max(0, t - t0 - 900), n = Math.floor(s / (PASSE + TIENT)), q = Math.min(1, s % (PASSE + TIENT) / PASSE);
      // Une phrase posée n'a besoin que de 20 images par seconde : seul le fond bouge.
      if (q === 1 && t - avant < 50) return; avant = t; peins(cv, n, q, t / 1000); };
    requestAnimationFrame(im);
  });
};
// Retour dans l'app : le S se lève, la personne se reconnaît tout de suite.
window.retrouve = (x) => { const o = $(".ouv", x.el), d = ouverture(o, { nuit: nuitOn(), lent: .8 }); setTimeout(() => o.isConnected && o.classList.add("posee"), d ? d - 250 : 0); };
}
