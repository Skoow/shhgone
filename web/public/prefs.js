// Thème choisi, appliqué avant le premier affichage (décision du propriétaire du 6 décembre,
// campagne d'essais, n° 17) : script classique, bloquant, chargé dans <head> de chaque page (sans
// script en ligne : CSP « script-src 'self' », empreinte SRI posée au build). Lit la seule clé
// « shh-theme » (« light » ou « dark », src/app/preferences.ts) ; rien d'autre, aucune requête.
(function () {
  var t = null;
  try {
    t = localStorage.getItem("shh-theme");
  } catch (e) {
    return;
  }
  if (t !== "light" && t !== "dark") return;
  var html = document.documentElement;
  html.setAttribute("data-theme", t);
  var c = t === "light" ? "#F5F6F8" : "#0B0D12";
  var m = document.querySelectorAll('meta[name="theme-color"]');
  for (var i = 0; i < m.length; i++) m[i].setAttribute("content", c);
})();
