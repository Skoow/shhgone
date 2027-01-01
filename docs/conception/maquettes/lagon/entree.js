// Bienvenue, se connecter, créer, ouverture : un seul décor, des points dessinés derrière la personne. Le texte garde toujours sa place : le décor s'arrête au-dessus.
{
const PHRASES = ["Parler librement.", "Sans numéro, sans e-mail.", "Lu, puis effacé.", "Personne d'autre ne lit,<br>même pas nous."];
const doux = (a, b, x) => { x = Math.max(0, Math.min(1, (x - a) / (b - a))); return x * x * (3 - 2 * x); }, PAS = 9, DUREE = 4;
const SIGNE = (() => {
  const z = document.createElement("canvas"); z.width = z.height = 100; const c = z.getContext("2d"); c.lineWidth = 15; c.lineCap = "round"; c.stroke(new Path2D(TRACE)); c.beginPath(); c.arc(23.5, 78, 7.5, 0, 7); c.fill();
  const d = c.getImageData(0, 0, 100, 100).data; return Float32Array.from({ length: 1e4 }, (_, i) => d[i * 4 + 3] / 255);
})();
// Le S de Shhgone en points, comme sur le QR code : il respire, et une vague le traverse à chaque phrase. c : le dessin ; l, h0, h1 : la zone libre ; t : secondes ; p : 0 à la bienvenue, 1 à la porte ;
// y, r : la photo ; ondes : les cercles qui partent de la photo (une lettre tapée, le visage reconnu), en points parcourus et force.
const points = (c, { l, h0, h1, t, p, y, r, ondes }) => {
  const H = h1 - h0, T = Math.min(l * .74, H * .84), cy = h0 + H / 2, q = t % DUREE, front = q / 1.3 * 2.1 - .5;
  const g = c.createLinearGradient(l * .12, h0, l * .88, h1); (nuitOn() ? ["#3FC6E0", "#5C92FF", "#A08BFF"] : ["#0E8CA8", "#1552C0", "#5B45C9"]).forEach((x, i) => g.addColorStop([0, .45, 1][i], x)); c.fillStyle = g;
  for (let a = h0 + PAS / 2, j = 0; a < h1; a += PAS, j++) for (let x = (l % PAS) / 2, i = 0; x < l; x += PAS, i++) {
    const u = (x - l / 2) / T + .5, w = (a - cy) / T + .5, dans = u >= 0 && u < 1 && w >= 0 && w < 1, o = (w * 100 | 0) * 100 + (u * 100 | 0), h = Math.abs(Math.sin(i * 12.9898 + j * 78.233) * 43758.5453) % 1, bord = Math.sin(Math.PI * Math.min(1, Math.max(0, (a - h0) / H)));
    let f = 0, s = 0; if (p < 1) { const m = front - (u * .62 + w * .38), creux = Math.exp(-m * m * 55); if (dans) f = SIGNE[o] * (t < DUREE ? doux(-.12, .12, m - h * .12) : 1 - .7 * creux) * (.9 + .1 * Math.sin(t * 1.6 - u * 4 - w * 3)) * (1 - p); s = creux * .5 * (1 - p) * bord; }
    const d = Math.hypot(x - l / 2, a - y), hors = d > r * 1.16 ? 1 : 1 - p; let e = p * (.5 + .5 * Math.sin(d * .062 - t * 1.4)) * Math.exp(-Math.max(0, d - r) / 105); for (const [z, b] of ondes) e += b * Math.exp(-((d - z) ** 2) / 420); e = Math.min(1.2, e) * bord;
    const v = Math.min(1, f + s * .5 + e * .75) * hors; c.globalAlpha = Math.min(1, .1 * bord * hors + v * .92); if (c.globalAlpha < .02) continue; c.beginPath(); c.arc(x, a, .9 + v * 3.1, 0, 7); c.fill();
  }
};
// Une seule boucle : elle mesure la place libre au-dessus du texte, y dessine le fond et y centre la photo.
const anime = (x) => {
  const e = $(".entree", x.el), cv = $(".fondc", e), c = cv.getContext("2d"), ph = $(".centre", e), calme = matchMedia("(prefers-reduced-motion:reduce)").matches; let m, avant = 0, t0 = performance.now(), ou;
  const im = (n) => {
    if (!e.isConnected) return; requestAnimationFrame(im); if (n - avant < 30 || e.classList.contains("part")) return; const dt = Math.min(.1, (n - avant) / 1000); avant = n;
    const l = e.clientWidth, H = e.clientHeight, D = Math.min(2, devicePixelRatio || 1), porte = e.dataset.temps === "accueil" ? 0 : 1, pan = $(".panc:not(.sort)", e), haut = $(".hautc", e).offsetTop + 50, bas = pan.offsetTop - 14; if (!l) return; if (pan !== ou) { ou = pan; if (!porte) t0 = n; } // les figures repartent avec les phrases
   
    e.classList.toggle("serre", H - (parseFloat(e.style.getPropertyValue("--clavier")) || 0) < 690); const but = { h0: haut, h1: Math.max(haut, bas), p: porte }, k = !m || calme ? 1 : 1 - Math.exp(-dt * 7); m ??= { ...but }; for (const q in but) m[q] += (but[q] - m[q]) * k;
    const place = m.h1 - m.h0, r = Math.min(66, (place - 26) / 2), y = m.h0 + place * .53; ph.style.transform = `translate(-50%,-50%) translateY(${y}px) scale(${Math.max(.01, r / 66)})`; ph.classList.toggle("cache", r < 24);
    if (cv.width !== l * D || cv.height !== H * D) { cv.width = l * D; cv.height = H * D; } c.setTransform(D, 0, 0, D, 0, 0); c.globalAlpha = 1; c.clearRect(0, 0, l, H); if (place < 60) return;
    c.save(); c.beginPath(); c.rect(0, m.h0, l, place); c.clip(); points(c, { l, ...m, t: calme ? 1.4 : (n - t0) / 1000, y, r: Math.max(24, r), ondes: calme ? [] : [[e.frappe, .4, .55], [e.vu, .75, 1]].filter(([d]) => d && n > d && n - d < 1100).map(([d, vite, b]) => [r + (n - d) * vite, b * (1 - (n - d) / 1100)]) }); c.restore();
  }; requestAnimationFrame(im);
};
// Le nom choisi pendant la création ; un compte reste connu du téléphone jusqu'à « Se déconnecter ».
let choisi = "", connu = true;
// Chaque compte a son nom, sa photo et ses identités : en choisir un remet les siennes.
const COMPTES = { hugom: { n: "Hugo", t: TEINTE.moi, ids: IDS.slice() }, hugo_pro: { n: "Hugo Pro", t: 285, ids: [{ n: "Hugo Pro", p: "hugo_pro", e: "Travail", nb: 0, t: 0, c: "#6C4FE0", d: ["max", "club", "noe"] }] } };
const prendCompte = (c) => { const z = COMPTES[c]; COMPTE.moi = c; connu = true; nomMoi = NOMS.moi = z.n; TEINTE.moi = z.t; idc = 0; filtre = 0; IDS.splice(0, IDS.length, ...z.ids); };
const visage = ic("user-focus"), clef = `<button class="gros vide2" data-a="avecle">${ic("key")}Clé de récupération</button>`, qui = (t = nomMoi) => `<h1>${t}</h1><p>@${COMPTE.moi}</p>`;
const PANS = {
  accueil: () => `<h1 class="phrases">${PHRASES.map((p, i) => `<span style="--i:${i}">${p}</span>`).join("")}</h1>${gros("Créer un compte", "etape1")}${gros("Se connecter", "dejacompte", "vide2")}`,
  connexion: () => `${qui()}${gros(`${visage}Continuer avec Face ID`, "ouvrir")}${clef}<button class="lien" data-a="comptes">Autre compte</button>`,
  // Cette liste vient du téléphone, pas de l'app : elle ne connaît que le compte déjà ouvert ici, et apprend l'autre une fois choisi.
  choix: () => `<h1>Choisir un compte</h1><div class="gr">${["hugom", "hugo_pro"].map((c) => `<button data-a="ouvrir" data-c="${c}" class="deuxl"><span class="av"><img src="${trameDe(c, COMPTES[c].t)}" alt=""><b>${COMPTES[c].n[0]}</b></span><span>${COMPTES[c].n}<small>@${c}</small></span><small>${ic("caret-right")}</small></button>`).join("")}</div>`,
  retrouve: () => qui("Bon retour"),
  creer: () => `<h1>Nom de compte</h1>${champNom(choisi)}${gros("Suivant", "suivant", "", "disabled")}`,
  valider: () => `<h1>@${choisi}</h1><p>Face ID remplace le mot de passe</p><div class="accord"><button class="age" role="checkbox" aria-checked="false" aria-labelledby="accord" data-a="age"><i class="rad">${ic("check")}</i></button><p id="accord">J'ai au moins 15 ans et j'accepte les <button data-a="conditions">conditions</button></p></div>${gros(`${visage}Créer mon compte`, "passkey", "", "disabled")}`,
  ouvert: () => `${qui()}<button class="ouvrir" data-a="ouvrir" aria-label="Déverrouiller avec Face ID">${visage}</button>`,
};
const decor = (temps) => `<div class="ecran entree" data-temps="${temps}"><canvas class="fondc" aria-hidden="true"></canvas><div class="hautc"><button class="retourc" data-a="cretour" aria-label="Retour">${ic("caret-left")}</button><span class="marque" role="img" aria-label="Shhgone"><i>${LOGO}</i>Shhgone</span></div>
  <div class="scenec" aria-hidden="true"><div class="centre"><span class="cm">${av("moi")}</span><span class="cn"><svg viewBox="0 0 100 100"><circle cx="50" cy="39" r="16"/><path d="M19 86a31 29 0 0 1 62 0z"/></svg><b></b></span><span class="ck">${visage}</span>
    <svg class="tour" viewBox="0 0 100 100"><circle cx="50" cy="50" r="48" pathLength="100"/><circle cx="50" cy="50" r="48" pathLength="100"/></svg></div></div>
  <div class="panc">${PANS[temps]()}</div></div>`;
// La page de mise à jour reprend le S en points.
window.vieMaj = (x) => { const v = $(".majs", x.el), c = v.getContext("2d"), D = Math.min(2, devicePixelRatio || 1), l = v.clientWidth, H = v.clientHeight, t0 = performance.now(), calme = matchMedia("(prefers-reduced-motion:reduce)").matches; v.width = l * D; v.height = H * D; const im = (n) => { if (!v.isConnected) return; c.setTransform(D, 0, 0, D, 0, 0); c.globalAlpha = 1; c.clearRect(0, 0, l, H); points(c, { l, h0: 0, h1: H, t: calme ? 1.4 : (n - t0) / 1000, p: 0, y: -999, r: 24, ondes: [] }); if (!calme) requestAnimationFrame(im); }; requestAnimationFrame(im); };
window.entree = anime; ECRANS.bienvenue = () => decor("accueil"); ECRANS.ouverture = () => decor("ouvert");
const passe = (x, temps) => {
  const e = $(".entree", x.el), p = $(".panc:not(.sort)", e), neuf = document.createElement("div"); e.dataset.temps = temps; tour(e, temps === "valider" ? 50 : 0); neuf.className = "panc"; neuf.innerHTML = PANS[temps]();
  $$(".panc.sort", e).forEach((v) => v.remove()); p.classList.add("sort"); p.inert = true; p.after(neuf); setTimeout(() => p.remove(), 260); const i = $("input", neuf); if (i) { i.focus({ preventScroll: true }); SAISIE.nomcpt(x); }
};
const tour = (e, n) => $(".tour", e).style.setProperty("--n", n);
Object.assign(ACT, {
  age(x, b) { const oui = b.getAttribute("aria-checked") !== "true"; b.setAttribute("aria-checked", oui); $("[data-a=passkey]", x.el).disabled = !oui; tour($(".entree", x.el), oui ? 100 : 50); },
  etape1: (x) => { choisi = ""; passe(x, "creer"); }, dejacompte: (x) => passe(x, connu ? "connexion" : "choix"), comptes: (x) => passe(x, "choix"),
  suivant: (x) => { choisi = $("[data-s=nomcpt]", x.el).value; passe(x, "valider"); }, passkey: (x) => { COMPTE.moi = choisi; connu = true; ACT.cle(x); },
  cretour: (x) => { const t = $(".entree", x.el).dataset.temps; passe(x, t === "valider" ? "creer" : t === "choix" && connu ? "connexion" : "accueil"); },
  conditions: (x) => x.feuille(`<h2>Conditions</h2><dl><dt>Âge</dt><dd>15 ans au moins.</dd><dt>Ce qui est interdit</dt><dd>Menacer, harceler, se faire passer pour quelqu'un, partager du contenu illégal.</dd><dt>Ce que nous voyons</dt><dd>Jamais les messages, appels ou fichiers.</dd></dl>`),
  deconnecte: (x) => x.sur("Se déconnecter ?", "Les messages restent sur ce téléphone, chiffrés. Ils reviennent à la reconnexion, avec Face ID ou la clé de récupération.", "Se déconnecter", "deconnecteoui"), deconnecteoui: (x) => { connu = false; x.va("bienvenue"); },
  // Reconnu : le trait fait le tour de la photo, puis la photo va se ranger dans l'app.
  ouvrir(x, b, vu) {
    const e = $(".entree", x.el), c = b.dataset.c; if (e.reussi) return e.reussi(); if (e.classList.contains("connu")) return; if (c && !vu) { const o = $(".centre", e).getBoundingClientRect(); scanne(x, () => ACT.ouvrir(x, b, true)); $(".scan", x.el).style.top = o.top + o.height / 2 - x.el.getBoundingClientRect().top + "px"; return; } if (c) { prendCompte(c); $(".cm", e).innerHTML = av("moi"); passe(x, "retrouve"); } e.classList.add("connu"); e.inert = true; e.offsetWidth; tour(e, 100); e.vu = performance.now() + (c ? 460 : 0);
    x.plus(() => atterrit(x, e), c ? 1100 : 640);
  },
});
// Création : la première lettre devient ta photo ; le tour se ferme en deux moitiés, le nom libre puis l'accord.
window.nomVu = (x, n, libre) => { const e = $(".entree", x.el); if (!e) return; const l = /^[a-z0-9]/i.test(n); if (l) $(".cn b", e).innerHTML = `<img src="${trameDe("moi", TEINTE.moi)}" alt=""><span>${esc(n[0].toUpperCase())}</span>`; e.classList.toggle("lettre", l); if (n) e.frappe = performance.now(); tour(e, libre ? 50 : 0); };
// Le clavier pousse le bas ; la photo se fait plus petite au-dessus.
window.visualViewport?.addEventListener("resize", () => { const h = innerHeight - visualViewport.height; $$(".entree").forEach((e) => { e.style.setProperty("--clavier", `${h}px`); }); });
}
