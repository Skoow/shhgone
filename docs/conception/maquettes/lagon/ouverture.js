// Le logo « S » : un trait, dont la fin se détache. Le même tracé sert à l'ouverture, au QR code et à l'accueil.
const TRACE = "M77 22H37.500a14 14 0 0 0 0 28h25a14 14 0 0 1 0 28H47";
const LOGO = `<svg class="logo" viewBox="0 0 100 100" aria-hidden="true"><path pathLength="1" d="${TRACE}"/><circle cx="23.500" cy="78" r="7.500"/></svg>`;
const logoImage = (trait, point) => "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path fill="none" stroke="${trait}" stroke-width="15" stroke-linecap="round" d="${TRACE}"/><circle cx="23.500" cy="78" r="7.500" fill="${point}"/></svg>`);
// La marque : le S du logo est aussi la première lettre du nom.
const MARQUE = `<div class="marque" role="img" aria-label="Shhgone">${LOGO}<span class="lettres" aria-hidden="true">${[..."hhgone"].map((l) => `<i>${l}</i>`).join("")}</span></div>`;
// Trois ouvertures. « logo » : le S est là dès la première image. « nom » : le nom se replie dans le S. « deploie » : le S se déplie en nom.
function ouverture(o, mode = "logo") {
  const g = o.querySelector(".logo"), p = o.querySelector(".logo circle"), z = o.querySelector(".lettres"), l = [...z.children], K = .43, S = 32, E = 3, calme = matchMedia("(prefers-reduced-motion:reduce)").matches;
  o.getAnimations({ subtree: true }).forEach((a) => a.cancel()); o.classList.remove("prete");
  const T = S + E + z.offsetWidth, petit = `translateX(${(S - T) / 2}px) scale(${K})`, court = { easing: "cubic-bezier(.3,.7,.2,1)", fill: "both" }; z.style.marginLeft = S + E - T / 2 + "px";
  const va = (e, k, delay, duration) => e.animate(k, { ...court, delay: calme ? 0 : delay, duration: calme ? 1 : duration }), rien = { opacity: 0 }, plein = { opacity: 1 };
  const plie = (e) => ({ opacity: 0, transform: `translateX(${-(e.offsetLeft + 22)}px) scale(.5)` }), pret = (d) => setTimeout(() => o.classList.add("prete"), calme ? 0 : d);
  if (mode === "logo") { l.forEach((e) => va(e, [rien, rien], 0, 1)); va(p, [{ transform: "translate(26px,-28px) scale(.2)", opacity: 0 }, { transform: "translate(6px,-14px) scale(1)", opacity: 1, offset: .45 }, { transform: "none", opacity: 1 }], 60, 340); return pret(260); }
  if (mode === "nom") {
    va(g, [{ transform: petit, opacity: 0 }, { transform: petit, opacity: 1 }], 0, 200); l.forEach((e) => va(e, [rien, plein], 0, 200));
    setTimeout(() => { l.forEach((e, n) => va(e, [{ opacity: 1, transform: "none" }, plie(e)], (5 - n) * 45, 300)); va(g, [{ transform: petit }, { transform: "none" }], 170, 480); }, calme ? 0 : 720);
    va(p, [{ transform: "scale(0)" }, { transform: "scale(1.25)", offset: .7 }, { transform: "none" }], 1300, 260); return pret(1300);
  }
  l.forEach((e, n) => va(e, [plie(e), { opacity: 1, transform: "none" }], 420 + n * 45, 360)); va(g, [{ transform: "none" }, { transform: petit }], 340, 460); va(p, [{ transform: "none" }, { transform: "scale(0)" }], 300, 160); pret(900);
}
// Déverrouillé : le point du logo s'ouvre et laisse voir l'app.
function decouvre(o, fin) {
  const r = o.getBoundingClientRect(), c = o.querySelector(".logo circle").getBoundingClientRect(), k = o.offsetWidth / r.width, x = (c.left + c.width / 2 - r.left) * k, y = (c.top + c.height / 2 - r.top) * k, R = Math.hypot(o.offsetWidth, o.offsetHeight), t0 = performance.now(); if (matchMedia("(prefers-reduced-motion:reduce)").matches) return fin();
  o.style.pointerEvents = "none"; const im = (t) => { const q = Math.min(1, Math.max(0, (t - t0) / 420)), d = 6 + R * q ** 2.2, m = `radial-gradient(circle at ${x}px ${y}px,#0000 ${d}px,#000 ${d + 1.5}px)`; o.style.webkitMask = o.style.mask = m; if (q < 1) requestAnimationFrame(im); else fin(); }; requestAnimationFrame(im);
}
