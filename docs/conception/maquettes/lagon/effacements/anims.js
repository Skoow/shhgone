// Dix façons d'effacer un message sur lui-même : rien ne sort de la bulle, la page découpe le dessin à sa forme.
// Chacune dessine l'instant q (de 0 à 1) d'un message M : { z image, vide bulle sans texte, w, h, mot lettres, photo }, l'origine en haut à gauche de la bulle.
const borne = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), doux = (k) => k * k * (3 - 2 * k), pas = (q, a, b) => doux(borne((q - a) / (b - a))), TAU = Math.PI * 2;
const hasard = (i) => { const v = Math.sin(i * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v); };
const grain = (x, y) => { const i = Math.floor(x), j = Math.floor(y), a = doux(x - i), b = doux(y - j), h = (m, n) => hasard(m * 7.3 + n * 91.7); return (h(i, j) * (1 - a) + h(i + 1, j) * a) * (1 - b) + (h(i, j + 1) * (1 - a) + h(i + 1, j + 1) * a) * b; };
const bout = (c, M, sx, sy, sw, sh, x = sx, y = sy, w = sw, h = sh) => { sw = Math.min(sw, M.w - sx); sh = Math.min(sh, M.h - sy); if (sw > 0 && sh > 0) c.drawImage(M.z, sx * D, sy * D, sw * D, sh * D, x, y, w, h); };
const cases = (M, t, f) => { let n = 0; for (let y = 0; y < M.h; y += t) for (let x = 0; x < M.w; x += t) f(x, y, n++); };

const ANIMS = [
  ["Le trait", "Le trait du temps remonte et efface tout sur son passage.", 700, (c, q, M) => {
    const y = M.h * (1 - pas(q, 0, .8)), f = pas(q, .78, 1); bout(c, M, 0, 0, M.w, y); const l = M.w * (.5 + .5 * Math.min(1, q * 6)) * (1 - f), x = (M.w - l) / 2; if (l < 1) return;
    const s = c.createLinearGradient(0, y, 0, y + 16); s.addColorStop(0, "#E0459B55"); s.addColorStop(1, "#E0459B00"); c.globalAlpha = 1 - f; c.fillStyle = s; c.fillRect(x, y, l, 16); c.globalAlpha = 1; c.fillStyle = "#E0459B"; c.fillRect(x, Math.min(M.h - 3, Math.max(0, y - 1.5)), l, 3); }],
  ["Poussière", "Il se défait en grains qui s'éteignent sur place.", 850, (c, q, M) => cases(M, 3, (x, y, n) => {
    const k = borne((q - (hasard(n) * .4 + grain(x / 30, y / 18) * .28)) / .32); if (k >= 1) return; const t = 3 * (1 - k * .8), e = (3 - t) / 2; c.globalAlpha = 1 - k; bout(c, M, x, y, 3, 3, x + e + (hasard(n + 7) - .5) * 5 * k, y + e - 3 * k, t, t); })],
  ["Fumée", "Il devient une fumée légère, qui se dissipe dans la bulle.", 1000, (c, q, M) => {
    c.globalAlpha = 1 - pas(q, 0, .42); bout(c, M, 0, 0, M.w, M.h); cases(M, 13, (x, y, n) => { const g = hasard(n + 500), k = borne((q - .04 - g * .16) / .8); if (!k || k >= 1) return; const R = 10 + 20 * k, px = x + 6 + Math.sin(k * 4 + x / 24 + g * 3) * 12 * k, py = y + 8 - 18 * k, t = M.photo ? ["#5d6aa0", "#a58ab0", "#eda78f", "#8c6f86", "#2b3d63"][Math.min(4, Math.floor(y / M.h * 5))] : x > M.w * .5 ? "#6a5fb0" : "#7485cc", s = c.createRadialGradient(px, py, 0, px, py, R); s.addColorStop(0, t); s.addColorStop(1, t + "00"); c.globalAlpha = .34 * Math.sin(Math.PI * k ** .7); c.fillStyle = s; c.fillRect(px - R, py - R, R * 2, R * 2); }); }],
  ["Étoiles", "Il s'éteint, quelques points brillent encore un instant.", 950, (c, q, M) => {
    c.globalAlpha = 1 - pas(q, 0, .45); bout(c, M, 0, 0, M.w, M.h); cases(M, 15, (x, y, n) => { const g = hasard(n), k = borne((q - .08 - g * .36) / .5); if (!k || k >= 1) return; const R = (1.6 + 2.8 * hasard(n + 70)) * Math.sin(Math.PI * k), px = x + 3 + 9 * hasard(n + 31), py = y + 3 + 9 * hasard(n + 47); c.globalAlpha = 1; c.fillStyle = ["#8FB0FF", "#C9A8FF", "#FFC2A1", ETOILE()][n % 4]; c.beginPath(); c.moveTo(px, py - R * 1.6); c.quadraticCurveTo(px, py, px + R * 1.6, py); c.quadraticCurveTo(px, py, px, py + R * 1.6); c.quadraticCurveTo(px, py, px - R * 1.6, py); c.quadraticCurveTo(px, py, px, py - R * 1.6); c.fill(); }); }],
  ["Vent", "Un souffle l'emporte de gauche à droite, sans quitter la bulle.", 850, (c, q, M) => cases(M, 3, (x, y, n) => {
    const g = hasard(n), k = borne((q - (x / M.w * .5 + grain(x / 26, y / 13) * .16 + g * .05)) / .28) ** 1.6; if (k >= 1) return; c.globalAlpha = 1 - k; bout(c, M, x, y, 3, 3, x + (18 + 34 * g) * k, y + Math.sin(x / 24 + k * 5) * 5 * k, 3 + 6 * k, 3 - 1.8 * k); })],
  ["Le point", "Il est aspiré dans un point, qui s'éteint.", 800, (c, q, M) => {
    const px = M.w - 16, py = M.h - 14; for (let y = 0; y < M.h; y++) { const k = pas(q, (1 - y / M.h) * .2, .56 + (1 - y / M.h) * .2); if (k >= 1) continue; const l = M.w * (1 - k) ** 1.5; bout(c, M, 0, y, M.w, 1, px * (1 - (1 - k) ** 1.5), y + (py - y) * k ** 2, l, 1.6); }
    const R = 7 * pas(q, .2, .5) * (1 + .3 * Math.sin(borne((q - .5) / .3) * Math.PI)) * (1 - pas(q, .8, 1)); c.fillStyle = "#8FB0FF"; c.beginPath(); c.arc(px, py, R, 0, TAU); c.fill(); }],
  ["Chiffré", "Il redevient illisible, comme pendant l'envoi, puis s'efface.", 1000, (c, q, M) => {
    c.globalAlpha = 1 - pas(q, .66, 1); if (M.photo) { const t = 3 + 26 * pas(q, 0, .6); c.imageSmoothingEnabled = false; cases(M, t, (x, y) => c.drawImage(M.z, Math.min(M.w - 2, x + t / 2) * D, Math.min(M.h - 2, y + t / 2) * D, 1, 1, x, y, t + .5, t + .5)); return; }
    c.drawImage(M.vide, 0, 0, M.w, M.h); const S = "7#x&4%k@9+z?3"; c.font = POLICE; M.mot.forEach((l, n) => { const d = hasard(n) * .24, f = .46 + hasard(n + 40) * .26; if (q > f || l.t === " ") return; c.fillStyle = q > d ? "#B9CBFF" : "#fff"; c.fillText(q > d ? S[Math.floor(hasard(n * 31 + Math.floor(q * 24)) * S.length)] : l.t, l.x, l.y, l.l); }); }],
  ["Pli", "Il se replie sur lui-même jusqu'à une ligne.", 650, (c, q, M) => {
    const k = pas(q, 0, .72), f = pas(q, .7, 1), n = 6, H = M.h / n, h = Math.max(.5, H * (1 - k)), y0 = (M.h - h * n) / 2; if (f < 1) c.globalAlpha = 1 - f; const l = M.w * (1 - f), x = (M.w - l) / 2; for (let i = 0; i < n; i++) { bout(c, M, 0, i * H, M.w, H, x, y0 + i * h, l, h + .4); c.fillStyle = `rgba(8,14,40,${(i % 2 ? .34 : .08) * k})`; c.fillRect(x, y0 + i * h, l, h + .4); } }],
  ["Braise", "Il se consume depuis un bord.", 1000, (c, q, M) => { const f = q * 1.14; cases(M, 2, (x, y) => {
    const d = grain(x / 15, y / 15) * .42 + grain(x / 5, y / 5) * .12 + (1 - x / M.w) * .32 + y / M.h * .14 - f; if (d <= 0) return; bout(c, M, x, y, 2, 2); if (d < .1) { c.globalAlpha = 1 - d / .1; c.fillStyle = d < .025 ? "#FFE3A0" : d < .055 ? "#FF8A2B" : "#5b1d12"; c.fillRect(x, y, 2, 2); c.globalAlpha = 1; } }); }],
  ["Fermeture", "La bulle se referme en son milieu, comme un œil.", 600, (c, q, M) => {
    const k = pas(q, 0, 1), w = M.w * (1 - k ** 1.6), h = M.h * (1 - k); c.beginPath(); c.roundRect((M.w - w) / 2, (M.h - h) / 2, w, h, Math.min(w, h) / 2 * Math.min(1, .5 + k)); c.clip(); c.globalAlpha = 1 - pas(q, .8, 1); bout(c, M, 0, 0, M.w, M.h); }],
];
