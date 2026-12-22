const apps = [];
const vApp = $(".v-app"), grand = matchMedia("(min-width:701px)").matches;
for (const [e, n, th, q] of [["ouverture", "Ouvrir l'app"], ["discussions", "Les discussions"], ["conversation", "Une conversation"], ["appel", "Un appel"], ["entrant", "Un appel qui arrive"], ["conversation", "Un groupe", null, "famille"], ["groupe", "Gérer le groupe", null, "famille"], ["conversation", "Un document reçu", "petale", "max"], ["confid", "La confidentialité"], ["bienvenue", "Créer un compte"], ["apparence", "Le thème de l'app"], ["reglages", "Les réglages"]]) {
  vApp.insertAdjacentHTML("beforeend", `<div class="poste"><div class="tel"></div><p>${n}</p></div>`);
  if (grand || !apps.length) apps.push(new App(vApp.lastElementChild.firstElementChild, e, th, q));
}
function nuit(v) { racine.classList.toggle("nuit", v); const b = $(".choix .nuit"); b.innerHTML = ic(v ? "sun" : "moon"); b.setAttribute("aria-label", v ? "Passer en clair" : "Passer en nuit"); $$("[data-a=nuit]").forEach((x) => x.setAttribute("aria-checked", v)); apps.forEach((x) => x.teinte(true)); }
$(".choix .nuit").onclick = () => nuit(!racine.classList.contains("nuit"));
nuit(false);
document.fonts.ready.then(() => { $$(".verre").forEach(Verre); });
