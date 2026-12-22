// Les thèmes changent les couleurs et le fond, jamais l'écriture, les icônes, le logo ni la place des choses.
const THEMES = { lagon: "Lagon", ocean: "Océan", lavande: "Lavande", petale: "Pétale", braise: "Braise", dune: "Dune", foret: "Forêt", ardoise: "Ardoise" };
const onde4 = (y, a, l, w) => { let d = `M0 ${y}`; for (let x = 0; x < w; x += l) d += `q${l / 4} ${-a} ${l / 2} 0t${l / 2} 0`; return d + "V900H0Z"; };
const cl = (n, d, x = "") => `<path class="n${n}" d="${d}" ${x}/>`;
const DESSINS = {
  lagon: () => [[250, 46, 390], [345, 34, 195], [440, 52, 390], [545, 30, 195], [640, 44, 390], [745, 26, 195]].map(([y, a, l], i) => `<g class="vg" style="--i:${i};--l:390px">${cl(i, onde4(y, a, l, 780))}</g>`).join(""),
  // Écailles : arcs emboîtés, plus foncés vers le bas.
  ocean: () => { let s = ""; for (let j = 0; j < 17; j++) for (let i = -1; i < 5; i++) { const x = i * 98 + (j % 2) * 49, y = 235 + j * 37, n = Math.min(4, Math.floor(j / 3.4)); s += [49, 36, 23, 10].map((r, k) => `<circle class="n${(k % 2 ? n : n + 1)}" cx="${x}" cy="${y}" r="${r}"/>`).join(""); } return s; },
  // Rubans qui montent du coin.
  lavande: () => [620, 520, 420, 325, 235, 150].map((r, i) => `<circle class="n${i}" cx="352" cy="820" r="${r}"/>`).join(""),
  // Pétales qui tombent et s'accumulent en bas.
  petale: () => { let s = ""; for (let i = 0; i < 46; i++) { const p = (i * .618034) % 1, q = Math.sqrt((i + .5) / 46), x = p * 420 - 15, y = 130 + q * 730, t = 9 + q * 26; s += `<path class="n${1 + Math.floor(q * 3.9)}" transform="translate(${x.toFixed(0)} ${y.toFixed(0)}) rotate(${(i * 137) % 360}) scale(${(t / 20).toFixed(2)})" d="M0-22C15-15 17 6 0 22C-17 6-15-15 0-22Z"/>`; } return s; },
  // Soleil bas et cercles de chaleur.
  braise: () => [560, 455, 360, 275, 200, 132].map((r, i) => `<circle class="n${i}" cx="195" cy="760" r="${r}"/>`).join(""),
  dune: () => cl(0, "M0 330C130 270 260 300 390 380V900H0Z") + cl(1, "M0 470C70 480 150 395 230 372C300 420 340 500 390 520V900H0Z") + cl(2, "M230 372C205 440 290 500 250 580C340 600 370 560 390 520C340 500 300 420 230 372Z") + cl(2, "M0 560C110 520 220 600 390 575V900H0Z") + cl(3, "M0 700C60 690 110 610 170 588C250 640 320 720 390 730V900H0Z") + cl(4, "M170 588C150 650 240 700 190 790C290 830 360 770 390 730C320 720 250 640 170 588Z") + cl(4, "M0 800C120 750 250 800 390 790V900H0Z"),
  foret: () => { const sapin = (x, y, h, n) => cl(n, `M${x} ${y - h}q${h * .05} ${h * .2} ${h * .19} ${h * .38}h-${h * .07}q${h * .06} ${h * .16} ${h * .2} ${h * .34}h-${h * .09}q${h * .05} ${h * .12} ${h * .15} ${h * .28}H${x - h * .38}q${h * .1}-${h * .16} ${h * .15}-${h * .28}h-${h * .09}q${h * .14}-${h * .18} ${h * .2}-${h * .34}h-${h * .07}q${h * .14}-${h * .18} ${h * .19}-${h * .38}Z`);
    let s = cl(0, "M0 390C110 320 240 350 390 300V900H0Z"); for (const [n, y, h, p, c] of [[1, 470, 74, 38, "M0 455C120 440 260 470 390 440V900H0Z"], [2, 580, 104, 56, "M0 565C140 590 260 550 390 570V900H0Z"], [3, 705, 138, 74, "M0 690C120 670 270 710 390 685V900H0Z"], [4, 850, 176, 96, "M0 830H390V900H0Z"]]) { for (let x = -p / 3, i = 0; x < 420; x += p, i++) s += sapin(x, y + ((i * 7) % 3) * 6, h * (.78 + ((i * 5) % 4) * .1), n); s += cl(n, c); } return s; },
  ardoise: () => { let s = ""; for (let i = 0; i < 24; i++) s += `<path class="tr${i % 6}" d="M${-420 + i * 44} 860L${60 + i * 44} 0"/>`; return s; },
};
const fond = (t) => `<svg viewBox="0 0 390 844" preserveAspectRatio="xMidYMax slice">${DESSINS[t]()}</svg>`;
