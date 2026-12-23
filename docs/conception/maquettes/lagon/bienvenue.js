// Premier lancement : le nom devient le S, le S monte, puis trois petites scènes disent l'app sans l'expliquer.
{
const brouille = (n, g) => { let s = ""; for (let i = 0; i < n; i++) { g = g * 16807 % 2147483647; s += "0123456789abcdef"[g & 15]; } return s; };
const SCENES = [
  ["Tes messages s'effacent.", () => `<div class="s1">${bulle(0, "Le code de la porte : 4817", "18:06", { r: 1 })}${bulle(1, "Merci, j'arrive", "18:07", { r: 1 })}</div>`],
  ["Ni numéro, ni e-mail.", () => `<ul class="s2"><li>Numéro de téléphone</li><li>Adresse e-mail</li><li>Mot de passe</li><li>@lina</li></ul>`],
  ["Personne d'autre ne peut lire.", () => `<div class="s3"><div class="b moi"><div class="peau">On se retrouve à 20 h, devant la gare. Ne le dis à personne.</div></div><div class="b moi chif" aria-hidden="true"><div class="peau">${brouille(92, 4817)}</div></div><i></i></div>`],
];
const PAS = 5600;
ECRANS.bienvenue = () => `<div class="ecran accueilc"><div class="fondb" style="--motif:${motifDe("ouverture")}"></div><div class="marqueb">${LOGO}</div>
  <div class="scene" data-a="scene"></div><h1 class="titreb" aria-live="off"></h1><div class="pointsb" role="tablist" aria-label="Présentation">${SCENES.map(([t], i) => `<button role="tab" data-a="scene" data-i="${i}" aria-label="${t}"><i></i></button>`).join("")}</div>
  <div class="bas2">${gros("Créer un compte", "etape1", "clair")}${gros("Se connecter", "dejacompte", "vide")}</div></div>`;
const calmeB = () => matchMedia("(prefers-reduced-motion:reduce)").matches;
const scene = (x, i) => {
  const e = $(".accueilc", x.el); if (!e) return; clearTimeout(x.tourb); e.dataset.i = i = i % SCENES.length; const [t, h] = SCENES[i], s = $(".scene", e); s.innerHTML = h(); $(".titreb", e).textContent = t; $(".titreb", e).animate?.([{ opacity: 0 }, { opacity: 1 }], 320);
  $$(".pointsb button", e).forEach((b, j) => b.setAttribute("aria-selected", i === j));
  if (!calmeB()) x.tourb = setTimeout(() => e.isConnected && scene(x, i + 1), PAS);
};
ACT.scene = (x, b) => scene(x, b.dataset.i ? +b.dataset.i : +$(".accueilc", x.el).dataset.i + 1);
window.bienvenue = (x) => { const e = $(".accueilc", x.el), d = ouverture(e, { nuit: true }); setTimeout(() => { if (!e.isConnected) return; e.classList.add("posee"); setTimeout(() => scene(x, 0), calmeB() ? 0 : 520); }, d ? d + 150 : 0); };
}
