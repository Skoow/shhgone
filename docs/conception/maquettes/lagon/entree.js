// Bienvenue, se connecter, créer, ouverture : un seul décor, dessiné derrière la personne. Le texte garde toujours sa place : le décor s'arrête au-dessus.
{
const PHRASES = ["Parle librement.", "Sans numéro, sans e-mail.", "Lu, puis effacé.", "Personne d'autre ne lit.", "Même pas nous."];
const doux = (a, b, x) => { x = Math.max(0, Math.min(1, (x - a) / (b - a))); return x * x * (3 - 2 * x); }, PAPIER = "#F6F8FC";
// c : le dessin ; l, h0, h1 : la zone libre ; t : secondes ; p : 0 à la bienvenue, 1 à la porte ; y, r : la photo ; v : reconnu, de 0 à 1.
const FONDS = {
  // Une voix, puis le silence : les lignes parlent, se taisent, et s'écartent pour laisser passer la personne.
  onde(c, { l, h0, h1, t, p, y, r, v }) {
    const N = 27, H = h1 - h0, parle = doux(0, 1.6, t % 9) * (1 - doux(5.4, 7.2, t % 9)), g = c.createLinearGradient(0, 0, l, 0), f = (a) => { g.addColorStop(0, "#1552C000"); g.addColorStop(.2, `rgba(21,82,192,${a})`); g.addColorStop(.8, `rgba(21,82,192,${a})`); g.addColorStop(1, "#1552C000"); }; f(.72); c.lineWidth = 1.5; c.strokeStyle = g; c.fillStyle = PAPIER;
    for (let i = 0; i < N; i++) {
      const s = i / (N - 1), b = h0 + H * (.13 + .82 * s), bord = Math.sin(Math.PI * Math.min(1, .12 + s * .88)); c.globalAlpha = .25 + .75 * bord; const g1 = new Path2D();
      for (let x = 0; x <= l; x += 4) {
        const u = (x / l - .5) * 2, e = Math.exp(-u * u * 5.5), k = Math.abs(Math.sin(x * .061 + i * 1.7 + t * 1.3) * .5 + Math.sin(x * .113 - i * 2.3 - t * 1.9) * .32 + Math.sin(x * .031 + i * .6 + t * .7) * .5), d = b - y, q = x - l / 2;
        let z = b - e * k * H * (.17 * (1 - p) * (.06 + .94 * parle) + .012 * p) * bord; z += p * Math.sign(d || 1) * r * 1.35 * Math.exp(-(q * q) / (2 * r * r * 1.15)) * Math.exp(-Math.abs(d) / (r * 1.25));
        if (v) { const m = Math.hypot(q, d) - v * H * .9; z += 13 * Math.exp(-m * m / 500) * Math.sign(d || 1) * (1 - v); } x ? g1.lineTo(x, z) : g1.moveTo(x, z);
      } if (p < .5) { const a = c.globalAlpha, dos = new Path2D(g1); dos.lineTo(l, b + 3); dos.lineTo(0, b + 3); c.globalAlpha = 1; c.fill(dos); c.globalAlpha = a; } c.stroke(g1);
    }
  },
  // Un voile de soie, la même matière que les photos de profil.
  soie(c, { l, h0, h1, t, p, v }) {
    const H = h1 - h0, N = 150; c.lineWidth = 1.7;
    for (let i = 0; i < N; i++) {
      const s = i / (N - 1), pli = .5 + .5 * Math.sin(s * 9 + t * .3), m = [21 + 190 * pli, 82 + 145 * pli, 192 + 56 * pli]; c.strokeStyle = `rgba(${m.map(Math.round)},${(.78 - .34 * p) * (.35 + .65 * Math.sin(Math.PI * s))})`; c.beginPath();
      for (let x = -10; x <= l + 10; x += 9) { const u = x / l, z = h0 + H * (.5 + .17 * Math.sin(u * 3.4 + t * .32 + s * 1.9) + (s - .5) * (.27 + .23 * Math.sin(u * 4.1 - t * .24)) + .03 * Math.sin(u * 9 + s * 6 + t * .4) - v * .05); x < 0 ? c.moveTo(x, z) : c.lineTo(x, z); } c.stroke();
    }
  },
  // Des points, comme sur le QR code : le S se forme, un souffle l'efface ; à la porte, ils entourent la personne.
  points(c, { l, h0, h1, t, p, y, r, v }) {
    const P = 11, H = h1 - h0, T = Math.min(l * .74, H * .74), n = signeS(), cy = h0 + H / 2, q = t % 9, souffle = q < 3 ? 1.3 - q / 3 * 2.6 : q < 6 ? -2 : (q - 6) / 3 * 3 - 1.3;
    for (let a = h0 + 8; a < h1 - 8; a += P) for (let x = (l % P) / 2 + 2; x < l; x += P) {
      const u = (x - l / 2) / T + .5, w = (a - cy) / T + .5, S = u >= 0 && u < 1 && w >= 0 && w < 1 ? n[(w * 100 | 0) * 100 + (u * 100 | 0)] : 0, b = Math.sin(x * .7 + a * 1.9) * .16, visible = q < 6 ? doux(souffle, souffle + .5, 1 - (u + b) * 1.2 + .2) : 1 - doux(souffle - .5, souffle, u + b - .1), bord = Math.sin(Math.PI * Math.min(1, Math.max(0, (a - h0) / H)));
      const d = Math.hypot(x - l / 2, a - y), an = d < r * 1.2 ? 0 : (.5 + .5 * Math.sin(d * .075 - t * 1.5)) * Math.exp(-(d - r) / 120), lib = 1 - p, taille = 1 + bord * (3.4 * S * visible * lib + 3 * an * p + (v ? 4 * Math.exp(-((d - v * 400) ** 2) / 900) : 0)); c.globalAlpha = bord * Math.min(.95, .16 + .8 * (S * visible * lib + an * p * .6)); c.fillStyle = "#1552C0"; c.beginPath(); c.arc(x, a, taille, 0, 7); c.fill();
    }
  },
};
let S0; const signeS = () => S0 ??= (() => { const z = document.createElement("canvas"); z.width = z.height = 100; const c = z.getContext("2d", { willReadFrequently: true }); c.lineWidth = 15; c.lineCap = "round"; c.stroke(new Path2D(TRACE)); c.beginPath(); c.arc(23.5, 78, 7.5, 0, 7); c.fill(); const d = c.getImageData(0, 0, 100, 100).data; return Float32Array.from({ length: 1e4 }, (_, i) => d[i * 4 + 3] / 255); })();
// Une seule boucle : elle mesure la place libre au-dessus du texte, y dessine le fond et y centre la photo.
const anime = (x) => {
  const e = $(".entree", x.el), cv = $(".fondc", e), c = cv.getContext("2d"), ph = $(".centre", e), calme = matchMedia("(prefers-reduced-motion:reduce)").matches; let m, avant = 0; const t0 = performance.now();
  const im = (n) => {
    if (!e.isConnected) return; requestAnimationFrame(im); if (n - avant < 30 || e.classList.contains("part")) return; const dt = Math.min(.1, (n - avant) / 1000); avant = n;
    const l = e.clientWidth, H = e.clientHeight, D = Math.min(2, devicePixelRatio || 1), porte = e.dataset.temps === "accueil" ? 0 : 1, haut = $(".hautc", e).offsetTop + 50, bas = $(".panc:not(.sort)", e).offsetTop - 14; if (!l) return;
    e.classList.toggle("serre", H - (parseFloat(e.style.getPropertyValue("--clavier")) || 0) < 690); const but = { h0: haut, h1: Math.max(haut, bas), p: porte }, k = !m || calme ? 1 : 1 - Math.exp(-dt * 7); m ??= { ...but }; for (const q in but) m[q] += (but[q] - m[q]) * k;
    const place = m.h1 - m.h0, r = Math.min(66, (place - 26) / 2), y = m.h0 + place * .53; ph.style.transform = `translate(-50%,-50%) translateY(${y}px) scale(${Math.max(.01, r / 66)})`; ph.classList.toggle("cache", r < 24);
    if (cv.width !== l * D || cv.height !== H * D) { cv.width = l * D; cv.height = H * D; } c.setTransform(D, 0, 0, D, 0, 0); c.globalAlpha = 1; c.clearRect(0, 0, l, H); if (place < 60) return;
    c.save(); c.beginPath(); c.rect(0, m.h0, l, place); c.clip(); FONDS[window.FOND || "soie"](c, { l, ...m, t: calme ? 4 : (n - t0) / 1000, y, r: Math.max(24, r), v: e.vu && n > e.vu ? Math.min(1, (n - e.vu) / 620) : 0 }); c.restore();
  }; requestAnimationFrame(im);
};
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
const decor = (temps) => `<div class="ecran entree" data-temps="${temps}"><canvas class="fondc" aria-hidden="true"></canvas><div class="hautc"><button class="retourc" data-a="cretour" aria-label="Retour">${ic("caret-left")}</button><span class="marque" role="img" aria-label="Shhgone"><i>${LOGO}</i>Shhgone</span></div>
  <div class="scenec" aria-hidden="true"><div class="centre"><span class="cm">${av("moi")}</span><span class="cn"><svg viewBox="0 0 100 100"><circle cx="50" cy="39" r="16"/><path d="M19 86a31 29 0 0 1 62 0z"/></svg><b></b></span><span class="ck">${visage}</span>
    <svg class="tour" viewBox="0 0 100 100"><circle cx="50" cy="50" r="48" pathLength="100"/><circle cx="50" cy="50" r="48" pathLength="100"/></svg></div></div>
  <div class="panc">${PANS[temps]()}</div></div>`;
window.entree = anime; ECRANS.bienvenue = () => decor("accueil"); ECRANS.ouverture = () => decor("ouvert");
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
    const e = $(".entree", x.el), c = b.dataset.c; if (e.classList.contains("connu")) return; if (c) { COMPTE.moi = c; connu = true; passe(x, "retrouve"); } e.classList.add("connu"); e.inert = true; e.offsetWidth; tour(e, 100); e.vu = performance.now() + (c ? 460 : 0);
    x.plus(() => { x.el.append(e); x.va("discussions"); $(".nappe", x.el).style.animation = "none"; e.offsetWidth; e.classList.add("part"); setTimeout(() => e.remove(), fige() ? 0 : 520); }, c ? 1100 : 640);
  },
});
// Création : la première lettre devient ta photo ; le tour se ferme en deux moitiés, le nom libre puis l'accord.
window.nomVu = (x, n, libre, accord) => { const e = $(".entree", x.el); if (!e) return; const l = /^[a-z0-9]/i.test(n); if (l) $(".cn b", e).innerHTML = `<img src="${soieDe("moi", TEINTE.moi)}" alt=""><span>${esc(n[0].toUpperCase())}</span>`; e.classList.toggle("lettre", l); tour(e, (libre ? 50 : 0) + (accord ? 50 : 0)); };
// Le clavier pousse le bas ; la photo se fait plus petite au-dessus.
window.visualViewport?.addEventListener("resize", () => { const h = innerHeight - visualViewport.height; $$(".entree").forEach((e) => { e.style.setProperty("--clavier", `${h}px`); }); });
}
