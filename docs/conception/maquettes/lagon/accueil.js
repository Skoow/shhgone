// La page d'accueil : l'app de la maquette, vivante, change d'écran avec la partie lue.
{
OPT.son[3] = OPT.son[2].length - 1; SW.enligne[2] = true;
const calme = matchMedia("(prefers-reduced-motion:reduce)").matches, borne = (x) => Math.max(0, Math.min(1, x));
const sections = $$(".recit>section"), tel = $(".tel"), titre = $(".puis");
const efface = [{ maskPosition: "100% 0" }, { maskPosition: "0% 0" }];
let sorti = false, ici = null, vie = 0;

FILS.lina = () => jour("Aujourd'hui") + bulle(0, "Tu arrives vers quelle heure ce soir ?", "18:01") + bulle(1, "Vers 20 h, je prends le dessert", "18:02") + bulle(1, scene, "18:02", { c: "photo suite", l: "coeur" }) + bulle(0, "Le code de la porte : 4817", "18:06", { r: 9 });
const heure = () => jour("Aujourd'hui") + bulle(0, "Tu arrives vers quelle heure ce soir ?", "18:01", { r: 3600 }) + bulle(1, "Vers 20 h, je prends le dessert", "18:02", { r: 3600 }) + bulle(1, scene, "18:02", { c: "photo suite", l: "coeur", r: 3600 }) + bulle(0, "Parfait, merci !", "18:05", { r: 3600 }) + bulle(0, "Le code de la porte : 4817", "18:06", { r: 3600 });
const accueilFil = FILS.lina;
const app = new App(tel, "conversation");
const hex = (n, g) => { let s = ""; for (let i = 0; i < n; i++) { g = g * 16807 % 2147483647; s += (g & 15).toString(16); } return s; };
app.el.insertAdjacentHTML("beforeend", `<div class="serv" aria-hidden="true"><h3>Boîte b1c9…e04a<small>Membres : inconnus</small></h3>${[7, 91, 1234, 5521, 777, 40961, 3301].map((g) => `<p>${hex(230, g)}</p>`).join("")}</div><i class="fil-r"></i>`);
tel.insertAdjacentHTML("afterbegin", Array.from({ length: 9 }, (_, i) => `<i class="tranche" style="--i:${i + 1}"></i>`).join("")); tel.insertAdjacentHTML("beforeend", `<i class="reflet"></i>`);
$(".papier").style.setProperty("--motif", motifDe("ouverture"));
const conv = (f) => { FILS.lina = f; delete app.fils.lina; delete app.brouillons.lina; app.va("conversation", { qui: "lina" }); $(".fil", app.el).scrollTop = 0; $$(".fil,.b", app.el).forEach((x) => x.style.animation = "none"); };

// Le titre s'efface en même temps que le message, une fois, puis revient.
const premiere = () => { clearTimeout(vie); if (!calme) vie = setTimeout(() => ici === "parle" && titre.animate([efface[0], { ...efface[1], offset: .22 }, { ...efface[1], offset: .62 }, efface[0]], { duration: 2600, easing: "ease-in-out" }), 9000); };

// Une heure : chaque anneau suit la page, et chaque message disparaît à son tour.
const temps = (p) => { const m = p * 66; $(".horloge").textContent = `${18 + Math.floor((6 + m) / 60)}:${String(Math.floor((6 + m) % 60)).padStart(2, "0")}`;
  $$(".b", app.el).forEach((b, i) => { const fin = 22 + i * 9, reste = m / fin, d = borne((m - fin) / 5), s = $(".peau", b); $$(".mince rect", b).forEach((x) => x.getAnimations().forEach((a) => { a.pause(); a.currentTime = Math.min(.999, reste) * 3600000 - 3600000 * 0; })); s.classList.toggle("sen", d > 0); s.style.setProperty("--m", (1 - d) * 100 + "%"); s.style.visibility = d >= 1 ? "hidden" : ""; }); };

const curseur = $("#rideau"); let main = false;
const rideau = (v) => { curseur.value = v; for (const e of [app.el, curseur]) e.style.setProperty("--rid", v + "%"); };
curseur.oninput = () => { main = true; rideau(+curseur.value); };
let tire = false; const suit = (e) => { const r = app.el.getBoundingClientRect(); main = true; rideau(borne((e.clientX - r.left) / r.width) * 100); };
app.el.addEventListener("pointerdown", (e) => { if (ici === "serveur") { tire = true; e.stopPropagation(); suit(e); } }, true);
addEventListener("pointermove", (e) => tire && suit(e)); for (const n of ["pointerup", "pointercancel"]) addEventListener(n, () => (tire = false));
app.el.addEventListener("click", (e) => { if (ici === "serveur") { e.stopPropagation(); e.preventDefault(); } }, true);

const champs = $$(".champs li");
const pseudo = (p) => { champs.slice(0, 3).forEach((l, i) => l.style.setProperty("--m", (1 - borne((p - .12 - i * .16) / .16)) * 100 + "%")); champs[3].style.setProperty("--h", (1 - (1 - borne((p - .62) / .18)) ** 3).toFixed(3)); };

const camera = $("[data-video]"); let film = false;
camera.onclick = () => { film = !film; app.va("appel", { qui: "lina", video: film }); camera.textContent = film ? "Couper la caméra" : "Allumer la caméra"; };

// Chaque fonction en plus ouvre la vraie conversation qui la montre ; le défilement les passe, un toucher choisit.
const EN_PLUS = [["Message protégé", "Il s'ouvre avec Face ID ou la réponse à votre question.", "max"], ["Vue unique", "Une photo ou un vocal, une seule fois.", "awa"], ["Répondeur", "On ne répond pas ? Laisser un vocal, comme avant.", "sarah"], ["Groupe à durée de vie", "Le groupe entier s'efface à la fin du week-end.", "lac"], ["Rendez-vous sûr", "Un proche veille sur vous jusqu'à l'heure dite.", "noe"]];
const listePlus = $(".enplus"); let vu = -1, choix = false;
listePlus.innerHTML = EN_PLUS.map(([n, d], i) => `<button role="radio" data-i="${i}">${n}<small>${d}</small></button>`).join("");
const montre = (i) => { if (i === vu) return; vu = i; $$("button", listePlus).forEach((b, j) => b.setAttribute("aria-checked", i === j)); app.libre = EN_PLUS[i][2]; app.va("conversation", { qui: EN_PLUS[i][2] }); $(".fil", app.el).scrollTop = 0; };
listePlus.onclick = (e) => { const b = e.target.closest("button"); if (b) { choix = true; montre(+b.dataset.i); } };

const entre = {
  plus: () => { vu = -1; choix = false; montre(0); },
  parle: () => { conv(accueilFil); premiere(); },
  temps: () => { conv(heure); clearInterval(app.veille); $(".fil", app.el).classList.add("defilee"); },
  serveur: () => { conv(() => heure().replace(/data-r="\d+"/g, "")); main = false; },
  pseudo: () => { app.va("discussions"); app.plus(() => $("[data-a=demandes]", app.el)?.click(), 700); },
  appel: () => { film = false; camera.textContent = "Allumer la caméra"; app.debut = 0; app.va("appel", { qui: "lina" }); },
  themes: () => conv(() => heure().replace(/data-r="\d+"/g, "")),
};
const suivi = { temps, pseudo, plus: (p) => choix || montre(Math.min(4, Math.floor(borne((p - .04) / .92) * 5))), serveur: (p) => main || rideau(Math.round(borne((p - .12) / .6) * 100)) };

// Une pose par partie ; le téléphone y glisse avec un peu d'inertie et suit la souris de quelques degrés.
const POSES = { parle: [-24, 9, 4, 1.03], temps: [0, 0, 0, 1], serveur: [0, 0, 0, 1], pseudo: [17, 4, -1, 1], plus: [13, 3, -1, 1], appel: [-17, 5, 2, 1.02], themes: [16, 5, -3, 1.02] };
const pose3 = [-52, 20, 10, .9], vise = [0, 0, 0, 1]; let sx = 0, sy = 0, bouge = 0;
const tourne = () => { bouge = 0; const etroit = innerWidth <= 900, k = calme ? 0 : etroit ? .55 : 1, P = POSES[ici] || POSES.temps, droit = ici === "parle" ? 1 - borne(scrollY / innerHeight / .8) : 1; let ecart = 0;
  P.forEach((v, i) => { vise[i] = i === 3 ? (etroit ? 1 : v) : v * k * droit; }); if (P[0] && k === 1) { vise[0] += sx * 7; vise[1] -= sy * 5; }
  vise.forEach((v, i) => { const d = v - pose3[i]; pose3[i] += calme ? d : d * .075; ecart = Math.max(ecart, Math.abs(d)); });
  const s = tel.style; s.setProperty("--ry", pose3[0].toFixed(2) + "deg"); s.setProperty("--rx", pose3[1].toFixed(2) + "deg"); s.setProperty("--rz", pose3[2].toFixed(2) + "deg"); s.setProperty("--s", pose3[3].toFixed(4)); s.setProperty("--lx", (50 + pose3[0] * 2.4).toFixed(1) + "%");
  if (ecart > .02) anime(); };
const anime = () => (bouge ||= requestAnimationFrame(tourne));
if (matchMedia("(pointer:fine)").matches) addEventListener("pointermove", (e) => { sx = e.clientX / innerWidth - .5; sy = e.clientY / innerHeight - .5; anime(); });

const theme = (t) => { themeApp = racine.dataset.teint = t; app.teinte(true); $$(".nuancier button").forEach((b) => b.setAttribute("aria-checked", b.dataset.teint === t)); $(".nomt").textContent = THEMES[t].n; };
$(".nuancier").innerHTML = Object.entries(THEMES).map(([k, { n }]) => `<button role="radio" data-teint="${k}" aria-label="${n}"></button>`).join("");
$(".nuancier").onclick = (e) => e.target.dataset.teint && theme(e.target.dataset.teint);

const etat = () => { for (const a of $$("[data-tot]")) a.textContent = sorti ? a.dataset.sorti : a.dataset.tot; $("[data-m=etat]").textContent = sorti ? "Maquette : apps sorties" : "Maquette : avant la sortie";
  const mobile = matchMedia("(max-width:900px)").matches; $(".depart p").textContent = sorti ? "Gratuit, sur iPhone et Android." : "Bientôt sur iPhone et Android.";
  $(".magasins").innerHTML = !sorti ? `<a class="bouton attente" href="#haut">Envoyer un fichier par lien</a>` : mobile ? `<a class="bouton" href="#fin">Installer Shhgone</a>` : `${codeQR()}<small>Viser ce code avec le téléphone : il ouvre le bon magasin.</small>`; };
$("[data-m=etat]").onclick = () => { sorti = !sorti; etat(); };
const nuit = (v) => { racine.classList.toggle("nuit", v); $("[data-m=nuit]").textContent = v ? "Nuit" : "Jour"; app.teinte(true); };
$("[data-m=nuit]").onclick = () => nuit(!racine.classList.contains("nuit"));

// La fin : le nom part en fumée et devient le S, au rythme du doigt.
const fin = $(".bouquet"), ouv = $(".ouv", fin); let dernier = -1; ouverture(ouv, { nuit: true, joue: false });
const part = (e) => { const r = e.getBoundingClientRect(); return borne(-r.top / Math.max(1, r.height - innerHeight)); };
const suis = () => { prevu = 0;
  const m = innerHeight / 2, s = sections.find((x) => { const r = x.getBoundingClientRect(); return r.top <= m && r.bottom > m; });
  if (s && s.dataset.s !== ici) { ici = s.dataset.s; app.el.classList.toggle("rid", ici === "serveur"); if (ici !== "serveur") rideau(0); document.body.dataset.ton = s.dataset.t; entre[ici](); }
  if (s) { suivi[ici]?.(part(s)); anime(); }
  const r = fin.getBoundingClientRect(); $(".haut").classList.toggle("nocturne", r.top < 60); $(".haut").classList.toggle("cache", !s && r.top >= 60); if (r.top < innerHeight && ouv.image) { const q = calme ? 1 : borne((innerHeight * .25 - r.top) / (r.height - innerHeight * 1.15)); if (q !== dernier) { dernier = q; ouv.image(q); } $(".depart").style.setProperty("--d", borne((q - .72) / .2)); } };
let prevu = 0; const demande = () => (prevu ||= requestAnimationFrame(suis));
const taille = () => { if (innerWidth > 900) tel.style.setProperty("--z", Math.min(.92, (innerHeight - 56) / 844)); dernier = -1; etat(); demande(); };
addEventListener("scroll", demande, { passive: true }); addEventListener("resize", taille);
$(".marque-nom").innerHTML = LOGO + "Shhgone";
theme("minuit"); nuit(false); taille(); ouverturePrete().then(() => { dernier = -1; demande(); });
}
