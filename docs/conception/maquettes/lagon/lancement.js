const apps = [];
const vApp = $(".v-app"), grand = matchMedia("(min-width:701px)").matches;
for (const [e, n, th, q] of [["ouverture", "Ouvrir l'app"], ["discussions", "Les discussions"], ["conversation", "Une conversation"], ["appel", "Un appel"], ["entrant", "Un appel qui arrive"], ["conversation", "Un groupe", null, "famille"], ["groupe", "Gérer le groupe", null, "famille"], ["conversation", "Un document reçu", "petale", "max"], ["confid", "La confidentialité"], ["bienvenue", "Créer un compte"], ["apparence", "Le thème de l'app"], ["reglages", "Les réglages"]]) {
  vApp.insertAdjacentHTML("beforeend", `<div class="poste"><div class="tel"></div><p>${n}</p></div>`);
  if (grand || !apps.length) apps.push(new App(vApp.lastElementChild.firstElementChild, e, th, q));
}
function nuit(v) { racine.classList.toggle("nuit", v); const b = $(".choix .nuit"); b.innerHTML = ic(v ? "sun" : "moon"); b.setAttribute("aria-label", v ? "Passer en clair" : "Passer en nuit"); apps.forEach((x) => x.teinte(true)); }
const SOMBRE = matchMedia("(prefers-color-scheme:dark)"), modeNuit = () => nuit(themeFixe ? themeFixe === "nuit" : SOMBRE.matches);
SOMBRE.onchange = modeNuit; $(".choix .nuit").onclick = () => { themeFixe = nuitOn() ? "clair" : "nuit"; fondu(modeNuit); };
const T5 = ["encre", "mure", "cuivre", "minuit", "orchidee"];
$(".teintes").innerHTML = T5.map((t) => `<button data-teint="${t}" aria-label="${THEMES[t].n}"></button>`).join("");
$(".teintes").onclick = (e) => { const t = e.target.dataset.teint; if (!t) return; themeApp = racine.dataset.teint = t; $$(".teintes button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.teint === t)); fondu(() => apps.forEach((x) => x.teinte(true))); };
nuit(SOMBRE.matches);
$(".teintes [data-teint=minuit]").setAttribute("aria-pressed", true);
document.fonts.ready.then(() => { $$(".verre").forEach(Verre); });
// Le lien d'un groupe ouvre l'app sur la demande d'entrée. Maquette : « #p.Nom » montre un groupe qui a déjà 100 demandes.
const invite = decodeURIComponent(location.hash).match(/^#([cgp])\.(.{1,40})$/);
if (invite) { apps[0].va("discussions"); setTimeout(() => ACT.entreelien(apps[0], { n: invite[2], canal: invite[1] === "c", plein: invite[1] === "p" }), 400); }
