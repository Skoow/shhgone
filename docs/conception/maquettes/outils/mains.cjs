// Les 22 mains de Shhgone : doigts en traits ronds, paume pleine, plis ambrés. Aucun tracé repris d'ailleurs.
module.exports = ({ J, O, U, V, A, C, f, t, r, g }) => {
  const S = "#E9A21F", d = (p, w = 13) => t(p, J, w), pli = (p, w = 3.6) => t(p, S, w), sur = (p, w = 13, c = J) => t(p, S, w + 6) + t(p, c, w), geste = (p) => t(p, "#A9B6CC", 5);
  // Main ouverte, pouce à droite. `b` : bord ambré, pour la détacher de celle de derrière.
  const ouverte = (b = 0) => { const q = (c, m) => t("M29 58V29M43 54V15M57 54V13M71 58V24", c, 11.6 + m) + t("M70 80Q86 74 91 55", c, 12.500 + m) + t("M36 62H64V82H40Z", c, 26 + m); return (b ? q(S, 7) : "") + q(J, 0) + pli("M66 84q2-9 9-12"); };
  const poing = (y, h) => r(18, y, 64, h, 17, J), plis = (xs, y, h) => pli(xs.map((x) => `M${x} ${y}v${h}`).join(""));
  // Le dos d'un poing dont l'index sort ; tourné pour les quatre directions.
  const index = d("M37 58V13", 14.5) + r(23, 44, 58, 48, 19, J) + d("M29 70Q18 62 21 48", 12) + plis([46.500, 58, 69.500], 46, 15) + pli("M31 78q8-3 8-13");
  const pouce = r(27, 40, 52, 52, 17, J) + f("M29 56C38 46 41 36 41 19 41 5 60 4 61 20c1 9-2 17-5 24l-8 20Z", J) + r(47, 40, 42, 15, 7.5, J) + r(47, 53, 44, 15, 7.5, J) + r(47, 66, 41, 14, 7, J) + r(47, 78, 35, 14, 7, J) + pli("M62 54.200h22M62 67h23M62 79.300h20") + r(5, 45, 18, 46, 6, U);
  return {
    "1f44d": pouce, "1f44e": g("translate(0 100) scale(1 -1)", pouce),
    "270b": ouverte(), "1f44b": g("rotate(-20 50 54) translate(6 6) scale(.9)", ouverte()) + geste("M9 40Q9 25 19 15M91 66q-1 15-13 24"),
    "1f446": index, "1f447": g("rotate(180 50 50)", index), "1f448": g("rotate(-90 50 50)", index), "1f449": g("translate(100 0) scale(-1 1) rotate(-90 50 50)", index),
    "270a": r(33, 60, 36, 36, 9, J) + poing(16, 60) + plis([34, 50, 66], 19, 24) + sur("M28 60Q42 50 60 53", 13.5),
    "1f44a": poing(20, 62) + plis([34, 50, 66], 23, 27) + sur("M30 70H60", 13.5) + geste("M50 3v7M18 8l4 7M82 8l-4 7"),
    "270c-fe0f": d("M39 58L27 14M57 58L70 13", 13.5) + r(26, 48, 50, 45, 19, J) + plis([62], 53, 15) + sur("M31 68Q44 60 58 66", 12.5),
    "1f91e": d("M43 60L61 13", 13.5) + sur("M59 58Q55 34 40 15", 13) + r(27, 50, 49, 43, 19, J) + plis([64], 56, 13) + sur("M32 71Q44 63 58 68", 12.5),
    "1f918": d("M29 56V14M71 56V20", 13.5) + r(22, 42, 56, 51, 19, J) + plis([36, 50, 64], 45, 15) + sur("M30 70Q44 62 62 67", 12.500),
    "1f919": g("rotate(-14 50 50)", d("M34 60L15 24", 14) + d("M66 62L91 44", 12.500) + r(24, 38, 50, 52, 19, J) + pli("M54 50h17M52 62h20M54 74h16") ) + geste("M6 58q2 12 10 19M84 84q9-5 12-14"),
    "1f44c": d("M53 58L49 13M66 60L69 14M78 66L88 27", 12.500) + r(42, 52, 44, 42, 20, J) + t("M46 68C28 74 13 66 14 53 15 41 31 38 44 53", S, 18) + t("M50 72C28 76 13 66 14 53 15 41 31 38 46 55", J, 12.500),
    "1f90f": r(48, 40, 42, 50, 19, J) + d("M60 52C48 34 32 32 17 45", 14) + sur("M64 78Q42 84 25 68", 13.500) + d("M66 78h6", 13.500) + plis([], 0, 0) + pli("M74 52h13M75 63h13M74 74h11"),
    "1f44f": g("translate(18 4) rotate(12 50 50) scale(.74)", ouverte()) + g("translate(0 25) rotate(-4 50 50) scale(.74)", ouverte(1)) + geste("M12 21L6 13M25 13L23 3M39 13l3-10"),
    "1f64c": g("translate(-1 32) scale(.5)", ouverte()) + g("translate(101 32) scale(-.5 .5)", ouverte()) + r(9, 80, 25, 16, 5, U) + r(66, 80, 25, 16, 5, U) + geste("M50 8v13M31 12l5 11M69 12l-5 11"),
    "1f64f": r(20, 78, 30, 18, 5, U) + r(50, 78, 30, 18, 5, U) + f("M49 5c-9 0-10 7-11 14l-4 27-9 12c-3 4-3 7-3 11v11h28ZM51 5c9 0 10 7 11 14l4 27 9 12c3 4 3 7 3 11v11H50Z", J) + pli("M50 11V79M38 63q7-4 7-13M62 63q-7-4-7-13"),
    "1f91d": g("rotate(-8 20 55)", r(0, 40, 17, 32, 5, U)) + g("rotate(8 80 55)", r(83, 40, 17, 32, 5, V)) + t("M24 53L44 47 64 64", J, 24) + t("M36 72l5 5M47 77l6 6M59 76l6 5", S, 15) + t("M36 72l5 5M47 77l6 6M59 76l6 5", J, 10.500) + sur("M78 53L56 43 38 57", 14) + t("M79 56L70 62", J, 20) + pli("M66 70l6 6M58 60l5 5"),
    "1f4aa": f("M10 80C7 56 12 30 23 13c3-5 7-7 12-7h10c12 0 14 17 3 19l-9 2c-2 9-3 16-1 24 7-14 23-18 36-11 15 8 21 24 18 41-3 16-24 15-42 15C32 96 12 96 10 80Z", J) + pli("M38 51c1 9 5 14 11 16M60 41c9-1 17 3 21 9M37 17h9"),
    "1faf6": t("M30 60L25 92M70 60L75 92", J, 19) + t("M50 29C43 12 16 15 18 38 20 55 39 60 50 76 61 60 80 55 82 38 84 15 57 12 50 29Z", J, 15) + pli("M50 24v12M50 67v13M24 24l8 7M76 24l-8 7M18 39l9 2M82 39l-9 2"),
  };
};
