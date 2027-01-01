// Applique le thème choisi avant le premier affichage : script bloquant, sans script en ligne
// (CSP « script-src 'self' »). Lit la seule clé « shh-theme » (src/app/preferences.ts).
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
  var c = t === "light" ? "#F2F4F8" : "#0B0F1C";
  var m = document.querySelectorAll('meta[name="theme-color"]');
  for (var i = 0; i < m.length; i++) m[i].setAttribute("content", c);
})();
