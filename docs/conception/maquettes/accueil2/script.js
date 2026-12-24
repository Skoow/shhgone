// Page d'accueil (maquette 2). Sans bibliothèque.
// Le script choisit l'écran du téléphone selon le chapitre lu. Là où le navigateur ne lie pas
// les animations au défilement (ou avec « ?repli » pour l'essayer), il fait aussi avancer chaque animation.
(() => {
  const recit = document.querySelector(".recit"), scene = document.querySelector(".scene");
  const chapitres = [...document.querySelectorAll(".chap")];
  const natif = CSS.supports("animation-timeline: view()") && !location.search.includes("repli");
  const calme = matchMedia("(prefers-reduced-motion: reduce)");
  if (!natif) document.documentElement.classList.add("repli");

  let prevu = false;
  const maj = () => {
    prevu = false;
    const h = innerHeight, s = getComputedStyle(recit);
    const deb = +s.getPropertyValue("--deb"), fin = +s.getPropertyValue("--fin"), seuil = +s.getPropertyValue("--seuil");
    let vue = 1;
    chapitres.forEach((c, i) => {
      const r = c.getBoundingClientRect();
      if (r.top < h * seuil / 100) vue = i + 1;
      if (natif) return;
      const texte = c.firstElementChild;
      if (calme.matches) { texte.style.opacity = ""; return scene.style.removeProperty("--p" + (i + 1)); }
      const vu = (h - r.top) / (r.height + h) * 100, p = (vu - deb) / (fin - deb);
      texte.style.opacity = Math.min(1, Math.max(0, (vu - deb + 9) / 9, 0), Math.max(0, (fin + 9 - vu) / 9)).toFixed(3);
      scene.style.setProperty("--p" + (i + 1), Math.min(1, Math.max(0, p)).toFixed(4));
    });
    if (scene.dataset.v != vue) scene.dataset.v = vue;
  };
  const demande = () => { if (!prevu) { prevu = true; requestAnimationFrame(maj); } };
  addEventListener("scroll", demande, { passive: true });
  addEventListener("resize", demande);
  calme.addEventListener("change", demande);
  maj();

  // Appel à l'aide : à tenir 1,5 s, comme dans l'app. Ici, rien n'est envoyé.
  const aide = document.querySelector(".aide"), sos = aide.querySelector(".sos");
  const msg = aide.querySelector(".msg"), mot = sos.querySelector("span");
  let attente;
  const etat = (envoye) => {
    aide.dataset.etat = envoye ? "envoye" : "repos";
    msg.textContent = envoye ? "Ta famille te voit" : "Garde le doigt appuyé";
    mot.textContent = envoye ? "Je vais bien" : "Aide";
  };
  const lache = () => { clearTimeout(attente); sos.classList.remove("tenu"); };
  const tient = () => {
    if (aide.dataset.etat === "envoye" || sos.classList.contains("tenu")) return;
    sos.classList.add("tenu");
    attente = setTimeout(() => { lache(); etat(true); }, 1500);
  };
  sos.addEventListener("pointerdown", tient);
  for (const e of ["pointerup", "pointerleave", "pointercancel", "blur"]) sos.addEventListener(e, lache);
  sos.addEventListener("keydown", (e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); if (!e.repeat) aide.dataset.etat === "envoye" ? etat(false) : tient(); } });
  sos.addEventListener("keyup", lache);
  sos.addEventListener("click", (e) => { if (e.detail && aide.dataset.etat === "envoye" && !sos.dataset.neuf) etat(false); });
  sos.addEventListener("contextmenu", (e) => e.preventDefault());
  // Le relâchement qui suit l'envoi ne doit pas annuler aussitôt : on ignore le premier clic.
  new MutationObserver(() => { if (aide.dataset.etat === "envoye") { sos.dataset.neuf = "1"; setTimeout(() => delete sos.dataset.neuf, 400); } }).observe(aide, { attributes: true, attributeFilter: ["data-etat"] });
})();
