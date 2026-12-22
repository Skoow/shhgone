// Le logo « S » : un trait, dont la fin se détache. Le même tracé sert à l'ouverture, au QR code et à l'accueil.
const TRACE = "M77 22H37.500a14 14 0 0 0 0 28h25a14 14 0 0 1 0 28H47";
const LOGO = `<svg class="logo" viewBox="0 0 100 100" aria-hidden="true"><path pathLength="1" d="${TRACE}"/><circle cx="23.500" cy="78" r="7.500"/></svg>`;
const logoImage = (trait, point) => "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path fill="none" stroke="${trait}" stroke-width="15" stroke-linecap="round" d="${TRACE}"/><circle cx="23.500" cy="78" r="7.500" fill="${point}"/></svg>`);
// L'ouverture : le nom entier, qui s'efface en fragments comme un message, puis le logo ; son point est le dernier fragment.
function ouverture(o) {
  const cv = o.querySelector("canvas"), fin = () => o.classList.add("s"); if (matchMedia("(prefers-reduced-motion:reduce)").matches) return fin();
  const L = 340, H = 300, d = 2, c = cv.getContext("2d"), mot = Object.assign(document.createElement("canvas"), { width: L * d, height: H * d }), m = mot.getContext("2d"), P = 4 * d;
  const essai = o.dataset.essai = Math.random(); cv.width = L * d; cv.height = H * d; o.classList.remove("s");
  document.fonts.load("700 50px Marque").then(() => {
    m.fillStyle = "#fff"; m.font = `700 ${50 * d}px Marque`; m.letterSpacing = -d + "px"; m.textAlign = "center"; m.textBaseline = "middle"; m.fillText("Shhgone", L * d / 2, H * d / 2);
    const px = m.getImageData(0, 0, L * d, H * d).data, eclats = [];
    for (let y = 0; y < H * d; y += P) for (let x = 0; x < L * d; x += P) { let plein = false; for (let j = 0; j < P && !plein; j += 2) for (let i = 0; i < P && !plein; i += 2) plein = px[((y + j) * L * d + x + i) * 4 + 3] > 20; if (plein) eclats.push([x, y, 640 + x / (L * d) * 330 + Math.random() * 90, 420 + Math.random() * 260, (Math.random() - .5) * 46 * d, (50 + Math.random() * 80) * d]); }
    const t0 = performance.now(), im = (t) => {
      if (!cv.isConnected || o.dataset.essai != essai) return; const T = t - t0; c.clearRect(0, 0, cv.width, cv.height);
      if (T < 640) { c.globalAlpha = doux(0, 240, T); c.drawImage(mot, 0, 0); }
      else for (const [x, y, d0, dur, dx, dy] of eclats) { const z = Math.max(0, (T - d0) / dur); if (z >= 1) continue; const q = z * z * (3 - 2 * z), s = P * (1 - .65 * z); c.globalAlpha = 1 - z ** 1.6; c.drawImage(mot, x, y, P, P, x + dx * q * Math.sin(1 + z * 2) + (P - s) / 2, y - dy * z ** 1.5 + (P - s) / 2, s, s); }
      if (T > 900) fin(); if (T < 1750) requestAnimationFrame(im); else c.clearRect(0, 0, cv.width, cv.height);
    }; requestAnimationFrame(im);
  });
}
