// Une heure : défiler fait passer le temps, de 18:06 à 19:06. Tout ce qu'on voit suit cette heure.
{
const { app, conv, sort, rentre } = Telephone($(".tel")), tel = $(".tel"), zone = $(".une-heure"), corps = $(".corps-tel");
const parties = $$(".scene section"), N = parties.length;

tel.insertAdjacentHTML("afterbegin", Array.from({ length: 9 }, (_, i) => `<i class="tranche" style="--i:${i + 1}"></i>`).join("") + `<div class="plaque" aria-hidden="true"><b>Notre serveur</b>${blocs(7, 160)}</div>`);
// Extrait du dépôt, sans rien y changer d'autre que la mise en page.
tel.insertAdjacentHTML("beforeend", `<div class="s-dos" aria-hidden="true">${DESSIN_S}<pre><em>// ni contenu, ni nom, ni type,
// ni clé, ni jeton des lecteurs
// sur le disque</em>
for quoi, x := range map[string][]byte{
  <strong>"contenu"</strong>: marque,
  <strong>"nom"</strong>: []byte(nom),
  <strong>"type"</strong>: []byte(<strong>"image/jpeg"</strong>),
  <strong>"clé"</strong>: cle,
  <em>…</em>
} {
  if sur(x) {
    t.Error(
      <strong>"sur le disque du serveur :"</strong>,
      quoi)
  }
}</pre><small>server/internal/api/boites_fichiers_test.go</small></div>`);

// L'heure : quatre roues. Celle des minutes tourne à la fin de chaque minute, les autres à la fin de leur tour.
const TOURS = [10, 10, 6, 10], roue = (n) => `<i><b>${Array.from({ length: n + 1 }, (_, i) => `<u>${i % n}</u>`).join("")}</b></i>`;
$(".roues-h").innerHTML = `<span>${TOURS.slice(0, 2).map(roue).join("")}</span><s>:</s><span>${TOURS.slice(2).map(roue).join("")}</span>`;
const roues = $$(".roues-h b"), ecritHeure = (m) => {
  const t = 18 * 60 + 6 + m, u = t % 10, x = [1, Math.floor(t / 60) % 10 + lisse(59.6, 60, t % 60), Math.floor(t / 10) % 6 + lisse(9.6, 10, u), Math.floor(u) + lisse(.6, 1, u % 1)];
  x.forEach((v, i) => { roues[i].style.transform = `translateY(${(-v / (TOURS[i] + 1) * 100).toFixed(3)}%)`; });
};

// Le ciel : il fait jour au début, nuit à la fin. Fond, chiffres, texte clair ou non.
const JOUR = [["#E9EFFD", "#1F5AD0", 0], ["#D3E0FB", "#1F5AD0", 0], ["#BCD0F8", "#1B51C0", 0], ["#2A5FD2", "#6F9BF5", 1], ["#1B49AE", "#4C79DB", 1], ["#133786", "#3159B4", 1], ["#0E2763", "#274B9C", 1], ["#0A1B48", "#203F86", 1], ["#070F28", "#1B3470", 1]];
const NUIT = [["#0F2050", "#4B80EE", 1], ["#0E1D49", "#4376E0", 1], ["#0D1A42", "#3C6CD0", 1], ["#0C173A", "#355FBB", 1], ["#0A1433", "#2E53A5", 1], ["#09112C", "#284890", 1], ["#080E25", "#233E7D", 1], ["#070B1E", "#1E356B", 1], ["#050817", "#1A2D5B", 1]];

const H = { r: 3600 }, lac = vuePhoto(paysage);
const heureFil = () => jour("Aujourd'hui") + bulle(0, "Tu arrives vers quelle heure ce soir ?", "18:01", H) + bulle(1, "Vers 20 h, je prends le dessert", "18:02", H) + bulle(1, lac, "18:02", { c: "photo suite", l: "coeur", r: 3600 }) + bulle(0, "Parfait, merci !", "18:05", H) + bulle(0, "Le code de la porte : 4817", "18:06", H);
const photoFil = () => jour("Aujourd'hui") + bulle(0, "On est arrivés, regarde", "18:21", H) + bulle(0, lac + MARQUE("18:22", "lina"), "18:22", { c: "photo pris suite", r: 3600 }) + bulle(1, "Magnifique. J'arrive", "18:24", H);
const questionFil = () => jour("Aujourd'hui") + bulle(1, "Tu as le code de l'alarme ?", "18:40", H) + bulle(0, scelle("face", "Le code de l'alarme : 7702", 0, "Où s'est-on rencontrés ?"), "18:43", { c: "prot" });
// Dans une conversation montrée ici, chaque contour suit la page et non l'horloge.
const ouvre = (qui, fil) => { conv(qui, fil); clearInterval(app.veille); const f = $(".fil", app.el); f.classList.add("defilee"); f.scrollTop = 0; };
const contours = (f) => $$(".fil .b", app.el).forEach((b, i) => $$(".mince rect", b).forEach((x) => x.getAnimations().forEach((a) => { a.pause(); a.currentTime = borne(f(i), 0, .999) * 36e5; })));

let fait = false;
const effaceTout = (oui) => { fait = oui; if (oui) return ACT.toutva(app); videTout = false; app.va("compte"); app.plus(() => !fait && ACT.toutsur(app), 60); };
const arrivee = {
  fin1: () => { ouvre("lina", heureFil); contours((i) => .1 - i * .02); },
  nom: () => { app.va("discussions"); app.plus(() => $("[data-a=demandes]", app.el)?.click(), 60); },
  minuteur: () => ouvre("lina", heureFil),
  photo: () => { ouvre("lina", photoFil); contours(() => .1); sort(".b.pris"); },
  serveur: () => { ouvre("lina", heureFil); contours((i) => .45 - i * .06); },
  code: () => {},
  protege: () => { ouvre("noe", questionFil); contours(() => .1); sort(".b.prot"); },
  jetable: () => { app.va("discussions"); ACT.identites(app); },
  tout: () => effaceTout(false),
};
const jamais = $$(".jamais-l li"), REPONSE = "À la gare", leve = (v) => tel.style.setProperty("--leve", v.toFixed(3));
const suivi = {
  nom: (p) => jamais.forEach((l, i) => l.style.setProperty("--b", 100 - 100 * lisse(.32 + i * .14, .48 + i * .14, p) + "%")),
  minuteur: (p) => { const fin = (i) => .3 + i * .12; contours((i) => p / fin(i)); $$(".fil .b", app.el).forEach((b, i) => { const s = $(".peau", b), d = borne((p - fin(i)) / .07); s.classList.toggle("sen", d > 0); s.style.setProperty("--m", (1 - d) * 100 + "%"); s.style.visibility = d >= 1 ? "hidden" : ""; }); },
  photo: (p) => leve(lisse(.14, .38, p) * (1 - lisse(.88, .99, p))),
  protege: (p) => { leve(lisse(.14, .36, p) * (1 - lisse(.88, .99, p))); const i = $(".s-sort input", tel); if (i) i.value = REPONSE.slice(0, Math.round(borne((p - .4) / .3) * REPONSE.length)); },
  tout: (p) => p > .56 !== fait && effaceTout(!fait),
};

// La pose du téléphone à chaque heure : tour, bascule, inclinaison, taille. Le tour ne revient jamais en arrière : après le dos, il finit son tour.
const POSES = { fin1: [-20, 7, 4, 1.02], nom: [14, 4, -2, 1], minuteur: [0, 0, 0, 1], photo: [-17, 5, 1, .98], serveur: [-44, 12, 6, .86], code: [-192, 5, -3, 1], protege: [-342, 5, -2, .98], jetable: [-374, 6, 3, 1], tout: [-360, 0, 0, 1] };
const pose = [-64, 22, 10, .86, 0]; let sx = 0, sy = 0, ecl = 0, eclVise = 0, ici = "", prevu = 0, avant = 0;
const image = (t) => {
  prevu = 0; const dt = Math.min(120, t - avant || 16), total = zone.offsetHeight - innerHeight, p = borne(scrollY / total), b = document.body.style, nuit = nuitOn(); avant = t;
  if (scrollY < zone.offsetHeight + innerHeight * .2) {
    const brut = Math.min(N - .001, p * N), n = Math.floor(brut), q = brut - n, S = parties[n], c = S.dataset.c;
    if (c !== ici) { ici = c; rentre(); leve(0); app.minuteries.forEach(clearTimeout); app.ferme(); arrivee[c](); parties.forEach((x) => x.classList.toggle("s-la", x === S)); }
    suivi[c]?.(q);
    // Le texte arrive de gauche à droite et repart de même, comme un message effacé.
    const part = n === N - 1 ? 0 : lisse(.88, .99, q), vient = n ? lisse(.02, .16, q) : 1;
    S.style.setProperty("--sens", part ? "linear-gradient(90deg,#0000 38%,#000 62%)" : "linear-gradient(90deg,#000 38%,#0000 62%)"); S.style.setProperty("--m", (calme ? (part ? 100 : 0) : part ? 100 - 100 * part : 100 - 100 * vient) + "%");
    const L = nuit ? NUIT : JOUR, x = L[n], y = L[Math.min(N - 1, n + 1)], k = calme ? 0 : lisse(.9, 1, q), z = k > .5 ? y : x;
    for (const [m, v] of [["ciel", teintes(x[0], y[0], k)], ["chiffre", teintes(x[1], y[1], k)], ["ton", z[2] ? "#fff" : "#0E1838"], ["anneau", p > .88 ? "#FF6B6B" : z[2] ? "#fff" : "#1F5AD0"], ["vide", p.toFixed(4)]]) b.setProperty("--" + m, v);
    ecritHeure(calme ? Math.round(p * 60) : p * 60); eclVise = c === "serveur" && !calme ? lisse(.12, .4, q) * (1 - lisse(.84, 1, q)) : 0;
  }
  const fini = scrollY > total + innerHeight * .35; $(".contour").classList.toggle("fini", fini); const loin = scrollY > total + innerHeight * 1.93; $(".s-haut").classList.toggle("s-pose", loin); $(".s-haut").classList.toggle("s-cache", innerWidth <= 900 && !loin && scrollY > total + 20); if (fini) b.setProperty("--ton", loin && !nuit ? "#0E1838" : "#fff");
  // Le téléphone rejoint sa pose avec de l'inertie, et suit un peu la souris.
  const petit = innerWidth <= 900, P = POSES[ici], droit = Math.round(P[0] / 180) * 180, f = calme ? 1 : 1 - Math.exp(-dt / 170), k = calme ? 0 : petit ? .6 : 1;
  const vise = [droit + (P[0] - droit) * k + sx * 8 * k, P[1] * k - sy * 5 * k, P[2] * k, P[3], petit && (ici === "nom" || ici === "jetable" || (ici === "tout" && !fait)) ? 1 : 0]; let ecart = Math.abs(eclVise - ecl) * 30; ecl += (eclVise - ecl) * f;
  vise.forEach((v, i) => { const d = v - pose[i]; pose[i] += d * f; ecart = Math.max(ecart, Math.abs(d) * (i > 2 ? 60 : 1)); });
  const base = petit ? Math.min(.86, innerWidth / 430) : Math.min(.96, (innerHeight - 44) / 844);
  // Sur un téléphone, une feuille ouverte en bas de l'app se montre en remontant l'appareil.
  const monte = pose[4] * Math.max(0, 844 * base - corps.parentNode.offsetHeight + 10);
  corps.style.transform = `translate(${(ecl * 60).toFixed(1)}px,${(ecl * (petit ? 44 : 0) - monte).toFixed(1)}px) scale(${(base * pose[3]).toFixed(4)}) translateZ(${(-ecl * 130).toFixed(1)}px) rotateX(${pose[1].toFixed(2)}deg) rotateY(${pose[0].toFixed(2)}deg) rotateZ(${pose[2].toFixed(2)}deg)`;
  const tour = ((pose[0] % 360) + 360) % 360; tel.classList.toggle("s-retourne", tour > 90 && tour < 270);
  tel.style.setProperty("--ecl", ecl.toFixed(3)); tel.style.setProperty("--plq", lisse(0, .12, ecl).toFixed(3));
  if (ecart > .04 && scrollY < total + innerHeight) demande();
  fumee();
};
const demande = () => (prevu ||= requestAnimationFrame(image));

// La fin : le nom part en fumée et devient le S.
const sortie = $(".sortie"), ouv = $(".ouv"); let dernier = -1; ouverture(ouv, { nuit: true, joue: false });
const fumee = () => { const r = sortie.getBoundingClientRect(); if (r.top > innerHeight || r.bottom < 0 || !ouv.image) return; const q = calme ? 1 : borne((innerHeight - r.top) / innerHeight * 1.15 - .15); if (q !== dernier) { dernier = q; ouv.image(q); } };

addEventListener("scroll", demande, { passive: true }); addEventListener("resize", () => { dernier = -1; demande(); });
if (matchMedia("(pointer:fine)").matches) addEventListener("pointermove", (e) => { sx = e.clientX / innerWidth - .5; sy = e.clientY / innerHeight - .5; demande(); });
jourNuit(() => { app.teinte(true); demande(); }); ouverturePrete().then(() => { dernier = -1; demande(); });
}
