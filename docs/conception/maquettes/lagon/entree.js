// Bienvenue, se connecter, créer, ouverture : un seul décor. Une conversation vit et s'efface ; à la porte, les bulles perdent leurs mots et passent derrière la personne.
{
const PHRASES = ["Parle librement.", "Sans numéro.", "Sans e-mail.", "Lu, puis effacé.", "Personne d'autre ne lit.", "Même pas nous."];
const onde = [7, 13, 20, 12, 25, 16, 9, 21, 28, 15, 10, 19, 24, 13, 8, 17, 11].map((h) => `<i style="height:${h}px"></i>`).join("");
// Chaque bulle : de qui, contenu, puis sa place en haut (x, y) et sa place derrière la personne (X, Y).
const BULLES = [
  ["lina", "Tu es où ?", 0, 0, -16, 34], ["", "J'arrive dans 5 min", 0, 62, 10, 0], ["max", `<span class="ondes">${ic("play!")}${onde}</span>`, 0, 128, -26, 150],
  ["", `Le code : <b>4817</b>`, 0, 200, 13, 118], ["awa", `<span class="unev"><span class="rondd">${ic("camera")}<i class="unefois">${UN}</i></span>Une seule fois</span>`, 0, 266, -4, 268], ["", "C'est vu", 0, 342, 14, 236]];
const bulle = ([q, t, , y, X, Y], i) => `<div class="bulc ${q ? "" : "mienc"}" style="--i:${i};--y:${y}px;--X:${X}px;--Y:${Y}px">${q ? av(q) : ""}<div class="bul"><span>${t}</span><svg class="contourt"><rect pathLength="100"/></svg></div></div>`;
// Le nom choisi pendant la création ; un compte reste connu du téléphone jusqu'à « Se déconnecter ».
let choisi = "", connu = true;
const visage = ic("user-focus"), clef = `<button class="gros vide2" data-a="avecle">${ic("key")}Clé de récupération</button>`, qui = (t = nomMoi) => `<h1>${t}</h1><p>@${COMPTE.moi}</p>`;
const PANS = {
  accueil: () => `<h1 class="phrases">${PHRASES.map((p, i) => `<span style="--i:${i}">${p}</span>`).join("")}</h1>${gros("Créer un compte", "etape1")}${gros("Se connecter", "dejacompte", "vide2")}`,
  connexion: () => `${qui()}${gros(`${visage}Continuer avec Face ID`, "ouvrir")}${clef}<button class="lien" data-a="comptes">Autre compte</button>`,
  // Cette liste vient du téléphone, pas de l'app : elle ne connaît que le compte déjà ouvert ici, et apprend l'autre une fois choisi.
  choix: () => `<h1>Choisis ton compte</h1><div class="gr">${["hugom", "hugo_pro"].map((c) => `<button data-a="ouvrir" data-c="${c}">${ic("key")}<span>${c}</span><small>${ic("caret-right")}</small></button>`).join("")}</div>${clef}`,
  retrouve: () => qui("Bon retour"),
  creer: () => `<h1>Ton nom de compte</h1>${champNom(choisi)}<div class="accord"><button class="age" role="checkbox" aria-checked="false" aria-labelledby="accord" data-a="age"><i class="rad">${ic("check")}</i></button><p id="accord">J'ai au moins 15 ans et j'accepte les <button data-a="conditions">conditions</button></p></div>${gros("Suivant", "suivant", "", "disabled")}`,
  valider: () => `<h1>@${choisi}</h1><p>Face ID remplace le mot de passe</p>${gros(`${visage}Créer mon compte`, "passkey")}`,
  ouvert: () => `${qui()}<button class="ouvrir" data-a="ouvrir" aria-label="Déverrouiller avec Face ID">${visage}</button>`,
};
const decor = (temps) => `<div class="ecran entree" data-temps="${temps}"><div class="hautc"><button class="retourc" data-a="cretour" aria-label="Retour">${ic("caret-left")}</button><span class="marque" role="img" aria-label="Shhgone"><i>${LOGO}</i>Shhgone</span></div>
  <div class="scenec" aria-hidden="true"><div class="parole">${BULLES.map(bulle).join("")}</div>
    <div class="centre"><span class="cm">${av("moi")}</span><span class="cn"><svg viewBox="0 0 100 100"><circle cx="50" cy="39" r="16"/><path d="M19 86a31 29 0 0 1 62 0z"/></svg><b></b></span><span class="ck">${visage}</span>
    <svg class="tour" viewBox="0 0 100 100"><circle cx="50" cy="50" r="48" pathLength="100"/><circle cx="50" cy="50" r="48" pathLength="100"/></svg></div></div>
  <div class="panc">${PANS[temps]()}</div></div>`;
ECRANS.bienvenue = () => decor("accueil"); ECRANS.ouverture = () => decor("ouvert");
const passe = (x, temps) => {
  const e = $(".entree", x.el), p = $(".panc", e), neuf = document.createElement("div"); e.dataset.temps = temps; tour(e, temps === "valider" ? 100 : 0); neuf.className = "panc"; neuf.innerHTML = PANS[temps]();
  $$(".panc.sort", e).forEach((v) => v.remove()); p.classList.add("sort"); p.inert = true; p.after(neuf); setTimeout(() => p.remove(), 260); const i = $("input", neuf); if (i) { i.focus({ preventScroll: true }); SAISIE.nomcpt(x); }
};
const tour = (e, n) => $(".tour", e).style.setProperty("--n", n);
Object.assign(ACT, {
  etape1: (x) => { choisi = ""; passe(x, "creer"); }, dejacompte: (x) => passe(x, connu ? "connexion" : "choix"), comptes: (x) => passe(x, "choix"),
  suivant: (x) => { choisi = $("[data-s=nomcpt]", x.el).value; passe(x, "valider"); }, passkey: (x) => { COMPTE.moi = choisi; connu = true; ACT.cle(x); },
  cretour: (x) => { const t = $(".entree", x.el).dataset.temps; passe(x, t === "valider" ? "creer" : t === "choix" && connu ? "connexion" : "accueil"); },
  conditions: (x) => x.feuille(`<h2>Conditions</h2><dl><dt>Ton âge</dt><dd>15 ans au moins.</dd><dt>Ce qui est interdit</dt><dd>Menacer, harceler, se faire passer pour quelqu'un, partager du contenu illégal.</dd><dt>Ce que nous voyons</dt><dd>Jamais tes messages, tes appels ni tes fichiers.</dd></dl>`),
  deconnecte: (x) => x.sur("Se déconnecter ?", "Tout s'efface de ce téléphone. Ton compte reste : tu y reviens avec Face ID ou ta clé de récupération.", "Se déconnecter", "deconnecteoui"), deconnecteoui: (x) => { connu = false; x.va("bienvenue"); },
  // Reconnu : le trait fait le tour de la photo, puis tout s'ouvre sur l'app.
  ouvrir(x, b) {
    const e = $(".entree", x.el), c = b.dataset.c; if (e.classList.contains("connu")) return; if (c) { COMPTE.moi = c; connu = true; passe(x, "retrouve"); } e.classList.add("connu"); e.inert = true; e.offsetWidth; tour(e, 100);
    x.plus(() => { x.el.append(e); x.va("discussions"); $(".nappe", x.el).style.animation = "none"; e.offsetWidth; e.classList.add("part"); setTimeout(() => e.remove(), fige() ? 0 : 520); }, c ? 1100 : 640);
  },
});
// Création : la première lettre devient ta photo ; le tour se ferme en deux moitiés, le nom libre puis l'accord.
window.nomVu = (x, n, libre, accord) => { const e = $(".entree", x.el); if (!e) return; const l = /^[a-z0-9]/i.test(n); if (l) $(".cn b", e).innerHTML = `<img src="${soieDe("moi", TEINTE.moi)}" alt=""><span>${esc(n[0].toUpperCase())}</span>`; e.classList.toggle("lettre", l); tour(e, (libre ? 50 : 0) + (accord ? 50 : 0)); };
// Le clavier pousse le bas ; la photo se fait plus petite au-dessus.
window.visualViewport?.addEventListener("resize", () => { const h = innerHeight - visualViewport.height; $$(".entree").forEach((e) => { e.style.setProperty("--clavier", `${h}px`); e.classList.toggle("tape", h > 120); }); });
}
