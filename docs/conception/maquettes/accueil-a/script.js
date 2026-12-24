// Le film : chaque plan reçoit trois nombres de 0 à 1, et le CSS fait le reste.
//   --e : entrée (le plan recouvre le précédent)
//   --p : déroulé du plan
//   --x : sortie (le plan suivant arrive par-dessus)
(() => {
  const racine = document.documentElement;
  const calme = matchMedia('(prefers-reduced-motion: reduce)');
  const plans = [...document.querySelectorAll('.plan')].map((el) => ({ el, e: -1, p: -1, x: -1, vu: false }));
  const rail = [...document.querySelectorAll('.rail a')];
  const cibles = rail.map((a) => document.querySelector(a.getAttribute('href')));
  let V = 1, T = 0.7, but = 0, cour = 0, image = 0, film = false, actif = -1, hauts = [];

  const borne = (n) => (n < 0 ? 0 : n > 1 ? 1 : n);
  const arrondi = (n) => Math.round(n * 2000) / 2000;

  function mesure() {
    const y = scrollY;
    V = plans[0].el.firstElementChild.offsetHeight;
    T = parseFloat(getComputedStyle(racine).getPropertyValue('--tr')) || 0.7;
    for (const pl of plans) {
      pl.haut = pl.el.getBoundingClientRect().top + y;
      pl.long = pl.el.offsetHeight;
      pl.len = parseFloat(pl.el.style.getPropertyValue('--len'));
      pl.un = pl.el.classList.contains('premier');
    }
    hauts = cibles.map((c) => c.getBoundingClientRect().top + y);
  }

  function pose(y) {
    for (const pl of plans) {
      const s = y - pl.haut;
      const debut = pl.un ? 0 : T * V;
      const e = pl.un ? 1 : arrondi(borne(s / (T * V)));
      const p = arrondi(borne((s - debut) / (pl.len * V)));
      const x = arrondi(borne((s - debut - pl.len * V) / (T * V)));
      if (e !== pl.e) pl.el.style.setProperty('--e', (pl.e = e));
      if (p !== pl.p) pl.el.style.setProperty('--p', (pl.p = p));
      if (x !== pl.x) pl.el.style.setProperty('--x', (pl.x = x));
      const vu = s > -V && s < pl.long;
      if (vu !== pl.vu) pl.el.classList.toggle('joue', (pl.vu = vu));
    }
    let n = -1;
    for (let i = 0; i < hauts.length; i++) if (y + V * 0.5 >= hauts[i] + (film && i < 7 ? T * V : 0)) n = i;
    if (n !== actif) {
      if (actif >= 0) rail[actif].removeAttribute('aria-current');
      if (n >= 0) rail[n].setAttribute('aria-current', 'true');
      actif = n;
    }
  }

  function tourne() {
    image = 0;
    const ecart = but - cour;
    // Un défilement adouci ; un grand saut (lien, touche Fin) arrive d'un coup.
    cour = Math.abs(ecart) < 0.5 || Math.abs(ecart) > 2.5 * V ? but : cour + ecart * 0.18;
    pose(cour);
    if (cour !== but) image = requestAnimationFrame(tourne);
  }

  function defile() {
    but = scrollY;
    if (!film) return;
    if (!image) image = requestAnimationFrame(tourne);
  }

  function regle() {
    film = !calme.matches;
    racine.classList.toggle('film', film);
    if (!film) for (const pl of plans) {
      for (const n of ['--e', '--p', '--x']) pl.el.style.removeProperty(n);
      pl.e = pl.p = pl.x = -1;
      pl.el.classList.remove('joue');
    }
    mesure();
    cour = but = scrollY;
    if (film) pose(cour); else { actif = -1; rail.forEach((a) => a.removeAttribute('aria-current')); }
  }

  rail.forEach((a, i) => a.addEventListener('click', (ev) => {
    if (!film || i > 6) return;
    ev.preventDefault();
    const pl = plans[i + 1];
    scrollTo(0, pl.haut + (T + pl.len * 0.55) * V);
    cibles[i].setAttribute('tabindex', '-1');
    cibles[i].focus({ preventScroll: true });
  }));

  addEventListener('scroll', defile, { passive: true });
  addEventListener('resize', () => { mesure(); defile(); });
  calme.addEventListener('change', regle);
  if (document.fonts) document.fonts.ready.then(() => { mesure(); defile(); });
  regle();
})();
