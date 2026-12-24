// Page d'accueil (maquette 2). Sans bibliothèque.
// Le défilement choisit le chapitre (texte et écran du téléphone) et fait avancer son animation (--p de 0 à 1).
// Sans script, tous les chapitres se lisent à la suite et le téléphone montre une image figée.
(() => {
  document.documentElement.classList.add("js");
  const scene = document.querySelector(".scene"), piste = document.querySelector(".piste"), textes = document.querySelector(".textes");
  const chapitres = [...document.querySelectorAll(".chap")], n = chapitres.length;
  const calme = matchMedia("(prefers-reduced-motion: reduce)");
  // L'animation d'un chapitre se joue entre 10 % et 70 % de sa hauteur, puis reste sur sa fin.
  const DEBUT = .1, FIN = .7;

  let actif = 0;
  const maj = () => {
    const p = piste.getBoundingClientRect(), boite = textes.offsetHeight;
    const q = (parseFloat(getComputedStyle(textes).top) - p.top) / ((p.height - boite) / n);
    const i = Math.min(n - 1, Math.max(0, Math.floor(q)));
    if (i !== actif) {
      chapitres[actif].classList.remove("actif");
      chapitres[i].classList.add("actif");
      scene.dataset.v = i + 1;
      actif = i;
    }
    for (let k = Math.max(0, i - 1); k <= Math.min(n - 1, i + 1); k++) {
      if (calme.matches) scene.style.removeProperty("--p" + (k + 1));
      else scene.style.setProperty("--p" + (k + 1), Math.min(1, Math.max(0, (q - k - DEBUT) / (FIN - DEBUT))).toFixed(4));
    }
  };
  // Les navigateurs envoient « scroll » une fois par image : pas besoin d'attendre l'image suivante.
  addEventListener("scroll", maj, { passive: true });
  addEventListener("resize", maj);
  calme.addEventListener("change", maj);
  maj();

  // Appel à l'aide : à tenir 1,5 s, comme dans l'app. Ici, rien n'est envoyé.
  const aide = document.querySelector(".aide"), sos = aide.querySelector(".sos");
  const msg = aide.querySelector(".msg"), mot = sos.querySelector("span");
  let attente, envoyeA = 0;
  const etat = (envoye) => {
    aide.dataset.etat = envoye ? "envoye" : "repos";
    msg.textContent = envoye ? "Ta famille te voit" : "Garde le doigt appuyé";
    mot.textContent = envoye ? "Je vais bien" : "Aide";
    if (envoye) envoyeA = Date.now();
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
  // Le relâchement qui suit l'envoi ne doit pas annuler aussitôt.
  sos.addEventListener("click", (e) => { if (e.detail && aide.dataset.etat === "envoye" && Date.now() - envoyeA > 400) etat(false); });
  sos.addEventListener("contextmenu", (e) => e.preventDefault());
})();
