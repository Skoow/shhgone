// Fonds d'écran, un par direction : dunes d'eau, trame de points, paysage.
const vague = (y, a, l, w) => {
  let d = `M0 ${y}`;
  for (let x = 0; x < w; x += l) d += `q${l / 4} ${-a} ${l / 2} 0t${l / 2} 0`;
  return d + "V900H0Z";
};
const FONDS = {
  lagon: (large) => `<svg viewBox="0 0 ${large ? 1280 : 390} ${large ? 660 : 844}" preserveAspectRatio="xMidYMax slice">${(large ? [[250, 40, 780], [345, 34, 390], [430, 44, 780], [505, 30, 390], [575, 32, 780], [625, 20, 390]] : [[250, 46, 390], [345, 34, 195], [440, 52, 390], [545, 30, 195], [640, 44, 390], [745, 26, 195]])
    .map(([y, a, l], i) => `<g class="vg" style="--i:${i};--l:${large ? 780 : 390}px"><path d="${vague(y, a, l, large ? 2100 : 780)}" class="n${i}"/></g>`).join("")}</svg>`,
  pervenche: (large) => {
    const [w, h, sx, sy] = large ? [1280, 660, 1130, 130] : [390, 844, 330, 150], k = large ? 1.7 : 1;
    let s = "";
    for (let j = 0; j < h / 22; j++) for (let i = 0; i < w / 22; i++) {
      const x = 11 + i * 22 + (j % 2) * 11, y = 11 + j * 22;
      const c = (cx, cy, R) => Math.max(0, 1 - Math.hypot(x - cx, y - cy) / (R * k));
      const r = 1.1 + 7.6 * (large ? Math.max(c(sx, sy, 250), c(760, 660, 250)) : Math.max(c(330, 150, 250), c(40, 640, 290), 0.75 * c(210, 400, 120)));
      const soleil = Math.hypot(x - sx, y - sy) < 74 * k;
      s += `<circle cx="${x}" cy="${y}" r="${r.toFixed(1)}" class="${soleil ? "s" : ""}" style="--d:${((i + j) % 14) / 4}s"/>`;
    }
    return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice">${s}</svg>`;
  },
  horizon: (large) => large ? `<svg viewBox="0 0 1280 660" preserveAspectRatio="xMidYMax slice"><circle class="halo" cx="760" cy="400" r="190"/><circle class="soleil" cx="760" cy="400" r="96"/><path class="h1" d="M0 520C200 430 380 440 620 490S1000 500 1280 400V700H0Z"/><path class="h2" d="M0 585C260 520 460 560 700 570S1100 560 1280 505V700H0Z"/><path class="h3" d="M0 632C300 590 560 620 800 625S1130 620 1280 590V700H0Z"/></svg>` : `<svg viewBox="0 0 390 844" preserveAspectRatio="xMidYMax slice"><circle class="halo" cx="262" cy="430" r="150"/><circle class="soleil" cx="262" cy="430" r="74"/>
    <path class="h1" d="M0 560C60 500 120 505 180 545S300 590 390 505V900H0Z"/><path class="h2" d="M0 640C80 590 150 625 220 640S340 640 390 600V900H0Z"/><path class="h3" d="M0 735C90 680 190 715 250 730S350 735 390 705V900H0Z"/></svg>`,
};
const fond = (t, large) => FONDS[t](large);
