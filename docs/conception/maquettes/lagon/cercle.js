// Bienvenue, se connecter, créer, ouverture : un seul décor. Au centre, l'app, puis toi ; autour, les tiens, tant que personne n'est entré.
{
const PHRASES = ["Parle librement.", "Sans numéro.", "Sans e-mail.", "Lu, puis effacé.", "Personne d'autre ne lit.", "Même pas nous."];
// Personne, anneau, angle, taille. Tous tournent ensemble, très lentement : personne ne se touche.
const PROCHES = [["lina", 1, 215, 58], ["noe", 1, 20, 50], ["awa", 2, 300, 46], ["max", 2, 160, 52], ["sarah", 2, 70, 48]], RAYON = [0, 112, 164];
const orbite = (n) => `<div class="orbite o${n}">${PROCHES.filter((p) => p[1] === n).map(([k, , a, t], i) => `<span class="astre" style="left:${Math.cos(a / 57.296) * RAYON[n]}px;top:${Math.sin(a / 57.296) * RAYON[n]}px;--t:${t}px;--r:${(n - 1) * 2 + i}"><i>${av(k)}</i></span>`).join("")}</div>`;
const face = `${ic("user-focus")}Continuer avec Face ID`, clef = `<button class="gros vide2" data-a="avecle">${ic("key")}Clé de récupération</button>`, qui = () => `<h1>${nomMoi}</h1><p>@${COMPTE.moi}</p>`;
// Le nom choisi pendant la création ; un compte reste connu du téléphone jusqu'à « Se déconnecter ».
let choisi = "", connu = true;
const PANS = {
  accueil: () => `<h1 class="phrases">${PHRASES.map((p, i) => `<span style="--i:${i}">${p}</span>`).join("")}</h1>${gros("Créer un compte", "etape1")}${gros("Se connecter", "dejacompte", "vide2")}`,
  connexion: () => `${qui()}${gros(face, "ouvrir")}${clef}<button class="lien" data-a="comptes">Autre compte</button>`,
  autre: () => `<h1>Bon retour</h1>${gros(face, "comptes")}${clef}`,
  creer: () => `<h1>Ton nom de compte</h1><label class="champc"><b>@</b><input data-s="nomcpt" placeholder="nom" aria-label="Nom de compte" autocapitalize="off" autocomplete="off" spellcheck="false" maxlength="24"><span class="etatnom" aria-live="polite"></span></label><button class="ligne age" role="checkbox" aria-checked="false" data-a="age"><i class="rad">${ic("check")}</i><span>J'ai 15 ans ou plus et j'accepte les conditions</span></button><button class="lien" data-a="conditions">Lire les conditions</button>${gros("Suivant", "suivant", "", "disabled")}`,
  valider: () => `<h1>@${choisi}</h1><p>Face ID remplace le mot de passe</p>${gros(`${ic("user-focus")}Créer mon compte`, "passkey")}`,
  ouvert: () => `${qui()}<button class="ouvrir" data-a="ouvrir" aria-label="Déverrouiller avec Face ID">${ic("user-focus")}</button>`,
};
const decor = (temps) => `<div class="ecran cercle" data-temps="${temps}"><button class="retourc" data-a="cretour" aria-label="Retour">${ic("caret-left")}</button>
  <div class="marque" role="img" aria-label="Shhgone"><span class="sceau">${LOGO}</span><b>Shhgone</b></div>
  <div class="scenec" aria-hidden="true"><i class="anneau"></i><i class="anneau"></i><i class="anneau"></i><i class="anneau"></i><i class="onde"></i>${temps === "ouvert" ? "" : orbite(1) + orbite(2)}
    <div class="centre"><span class="cm">${av("moi")}</span><span class="cn"><svg viewBox="0 0 100 100"><circle cx="50" cy="39" r="16"/><path d="M19 86a31 29 0 0 1 62 0z"/></svg><b></b></span></div>
    <svg class="tour" viewBox="0 0 100 100"><circle cx="50" cy="50" r="48" pathLength="100"/><circle cx="50" cy="50" r="48" pathLength="100"/></svg></div>
  <div class="panc">${PANS[temps]()}</div></div>`;
ECRANS.bienvenue = () => decor("accueil"); ECRANS.ouverture = () => decor("ouvert");
const passe = (x, temps) => {
  const e = $(".cercle", x.el), p = $(".panc", e), neuf = document.createElement("div"); e.dataset.temps = temps; tour(e, temps === "valider" ? 100 : 0); neuf.className = "panc"; neuf.innerHTML = PANS[temps]();
  $$(".panc.sort", e).forEach((v) => v.remove()); p.classList.add("sort"); p.inert = true; p.after(neuf); setTimeout(() => p.remove(), 260); const i = $("input", neuf); if (i) { i.value = choisi; i.focus({ preventScroll: true }); SAISIE.nomcpt(x); }
};
const tour = (e, n) => $(".tour", e).style.setProperty("--n", n);
Object.assign(ACT, {
  etape1: (x) => { choisi = ""; passe(x, "creer"); }, dejacompte: (x) => passe(x, connu ? "connexion" : "autre"),
  suivant: (x) => { choisi = $("[data-s=nomcpt]", x.el).value; passe(x, "valider"); }, passkey: (x) => { COMPTE.moi = choisi; connu = true; ACT.cle(x); },
  cretour: (x) => passe(x, $(".cercle", x.el).dataset.temps === "valider" ? "creer" : "accueil"),
  // La liste vient du téléphone, pas de l'app : l'app ne connaît que le compte déjà ouvert ici, et apprend l'autre une fois choisi.
  comptes: (x) => x.feuille(`<h2>Choisir un compte</h2><div class="gr">${["hugom", "hugo_pro"].map((c) => `<button class="rg" data-a="ouvrir" data-c="${c}">${ic("key")}<span>${c}</span><small>${ic("caret-right")}</small></button>`).join("")}</div><p class="aide">Liste affichée par ton téléphone</p>`),
  conditions: (x) => x.feuille(`<h2>Conditions</h2><dl><dt>Ton âge</dt><dd>15 ans au moins.</dd><dt>Ce qui est interdit</dt><dd>Menacer, harceler, se faire passer pour quelqu'un, partager du contenu illégal.</dd><dt>Ce que nous voyons</dt><dd>Jamais tes messages, tes appels ni tes fichiers.</dd></dl>`),
  deconnecte: (x) => x.sur("Se déconnecter ?", "Tout s'efface de ce téléphone. Ton compte reste : tu y reviens avec Face ID ou ta clé de récupération.", "Se déconnecter", "deconnecteoui"), deconnecteoui: (x) => { connu = false; x.va("bienvenue"); },
  // Reconnu : le trait fait le tour de la photo, puis les anneaux s'ouvrent sur l'app.
  ouvrir(x, b) {
    if (b.dataset.c) { COMPTE.moi = b.dataset.c; connu = true; x.ferme(); }
    const e = $(".cercle", x.el); if (e.classList.contains("connu")) return; e.classList.add("connu"); e.inert = true; tour(e, 100);
    x.plus(() => { x.el.append(e); x.va("discussions"); $(".nappe", x.el).style.animation = "none"; e.offsetWidth; e.classList.add("part"); setTimeout(() => e.remove(), fige() ? 0 : 520); }, 640);
  },
});
// Création : la première lettre devient ta photo ; le tour se ferme en deux moitiés, le nom libre puis l'âge.
window.cercleNom = (x, n, libre, age) => { const e = $(".cercle", x.el); if (!e) return; const b = $(".cn b", e); if (!n && e.dataset.temps !== "creer") return; const l = /^[a-z0-9]/i.test(n); if (l) b.innerHTML = `<img src="${soieDe("moi", TEINTE.moi)}" alt=""><span>${esc(n[0].toUpperCase())}</span>`; e.classList.toggle("lettre", l); tour(e, (libre ? 50 : 0) + (age ? 50 : 0)); };
// Le clavier pousse le bas ; le cercle se fait plus petit au-dessus.
window.visualViewport?.addEventListener("resize", () => { const h = innerHeight - visualViewport.height; $$(".cercle").forEach((e) => { e.style.setProperty("--clavier", `${h}px`); e.classList.toggle("tape", h > 120); }); });
}
