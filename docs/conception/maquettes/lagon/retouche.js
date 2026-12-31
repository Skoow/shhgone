// Modifier une photo ou une vidéo prise dans l'app, avant de l'envoyer. Tout se fait sur le téléphone ; l'original n'est gardé nulle part.
// Une photo : rogner, dessiner, écrire, flouter. Une vidéo : couper le début et la fin, enlever le son, dessiner, écrire.
const ENCRES = ["#FFFFFF", "#15171C", "#E5344E", "#F0A020", "#1FA463", "#2F7BF0"];
const OUTILS = { rogner: ["crop", "Rogner"], couper: ["clock-countdown", "Couper"], dessin: ["paint-brush", "Dessiner"], texte: ["text-aa", "Texte"], flou: ["drop", "Flouter"], son: ["speaker-high", "Son"] };
ACT.retouche = (x) => {
  const film = x.film, outils = film ? ["couper", "son", "dessin", "texte"] : ["rogner", "dessin", "texte", "flou"], img = new Image(), ops = []; let outil = "", encre = ENCRES[2], cadre = [0, 0, 1, 1], bouts = [0, film], muet = !!x.muet, W, H, vue;
  const temps = (s) => `0:${String(Math.round(s)).padStart(2, "0")}`;
  x.ferme(); x.el.insertAdjacentHTML("beforeend", `<div class="retouche" role="dialog" aria-label="Modifier"><header><button data-r="fin">Annuler</button><button data-r="defait" aria-label="Défaire" disabled>${ic("arrow-u-up-left")}</button><button class="ok" data-r="ok">OK</button></header><div class="toile"><canvas></canvas><i class="rogne" hidden>${"<b></b>".repeat(4)}</i></div><div class="reglage"></div><nav>${outils.map((o) => `<button data-r="outil" data-o="${o}" aria-pressed="false"><i>${ic(OUTILS[o][0])}</i>${OUTILS[o][1]}</button>`).join("")}</nav></div>`);
  const e = $(".retouche", x.el), toile = $(".toile", e), cv = $("canvas", e), c = cv.getContext("2d"), regle = $(".reglage", e), rec = $(".rogne", e), petit = document.createElement("canvas");
  // Dessine la partie visible de la photo, puis chaque geste par-dessus, dans l'ordre. Le flou remplace les pixels : il ne s'enlève pas de l'image envoyée.
  const peint = (g, [vx, vy, vl, vh], l, h) => {
    const X = (u) => (u - vx) / vl * l, Y = (v) => (v - vy) / vh * h, k = l / vl / W, image = (s) => g.drawImage(s, vx * s.width, vy * s.height, vl * s.width, vh * s.height, 0, 0, l, h);
    g.clearRect(0, 0, l, h); g.imageSmoothingEnabled = true; image(img); g.lineCap = g.lineJoin = "round"; g.textAlign = "center"; g.textBaseline = "middle";
    for (const o of ops) {
      if (o.t === "flou") { g.save(); g.beginPath(); o.p.forEach(([a, b]) => { g.moveTo(X(a) + W * .05 * k, Y(b)); g.arc(X(a), Y(b), W * .05 * k, 0, 7); }); g.clip(); g.imageSmoothingEnabled = false; image(petit); g.restore(); }
      if (o.t === "dessin") { g.strokeStyle = o.c; g.lineWidth = W * .012 * k; g.beginPath(); o.p.forEach(([a, b], i) => g[i ? "lineTo" : "moveTo"](X(a), Y(b))); if (o.p.length === 1) g.lineTo(X(o.p[0][0]), Y(o.p[0][1])); g.stroke(); }
      if (o.t === "texte") { g.font = `700 ${W * .075 * k}px Onest,system-ui,sans-serif`; g.lineWidth = W * .014 * k; g.strokeStyle = o.c === ENCRES[1] ? "#fff" : "#0009"; g.strokeText(o.s, X(o.x), Y(o.y)); g.fillStyle = o.c; g.fillText(o.s, X(o.x), Y(o.y)); }
    }
  };
  const dessine = () => { vue = outil === "rogner" ? [0, 0, 1, 1] : cadre; const r = W * vue[2] / (H * vue[3]), l = Math.min(toile.clientWidth, toile.clientHeight * r), D = Math.min(3, devicePixelRatio || 1); cv.style.width = l + "px"; cv.style.height = l / r + "px"; cv.width = l * D; cv.height = l / r * D; peint(c, vue, cv.width, cv.height); $("[data-r=defait]", e).disabled = !ops.length;
    rec.hidden = outil !== "rogner"; if (!rec.hidden) { rec.style.left = cv.offsetLeft + cadre[0] * l + "px"; rec.style.top = cv.offsetTop + cadre[1] * l / r + "px"; rec.style.width = cadre[2] * l + "px"; rec.style.height = cadre[3] * l / r + "px"; } };
  const palette = () => `<div class="encres" role="radiogroup" aria-label="Couleur">${ENCRES.map((k) => `<button role="radio" data-r="encre" data-c="${k}" aria-checked="${k === encre}" aria-label="Couleur" style="background:${k}"></button>`).join("")}</div>`;
  const bande = () => `<div class="bande"><p>${temps(bouts[0])}<b>${temps(bouts[1] - bouts[0])}</b>${temps(bouts[1])}</p><div>${`<img src="${paysage}" alt="">`.repeat(7)}<i style="left:${bouts[0] / film * 100}%;right:${100 - bouts[1] / film * 100}%"><b role="slider" aria-label="Début"></b><b role="slider" aria-label="Fin"></b></i></div></div>`;
  const prend = (o) => { outil = outil === o ? "" : o; $$("nav button", e).forEach((b) => b.dataset.o !== "son" && b.setAttribute("aria-pressed", b.dataset.o === outil)); regle.innerHTML = { dessin: palette, texte: () => `<div class="ecrit"><input placeholder="Écrire sur l'image" aria-label="Texte" maxlength="40" autocomplete="off"></div>${palette()}`, flou: () => "<p>Passe le doigt sur un visage, une plaque, une adresse.</p>", rogner: () => "<p>Tire les coins.</p>", couper: bande }[outil]?.() || ""; dessine(); $("input", regle)?.focus({ preventScroll: true }); };
  const ici = (v) => { const r = cv.getBoundingClientRect(), b = (n) => Math.max(0, Math.min(1, n)); return [vue[0] + b((v.clientX - r.left) / r.width) * vue[2], vue[1] + b((v.clientY - r.top) / r.height) * vue[3]]; };
  const texte = () => ops.findLast((o) => o.t === "texte" && o.actif), image = () => { cancelAnimationFrame(e.raf); e.raf = requestAnimationFrame(dessine); };
  e.oninput = (v) => { let o = texte(); if (!o) ops.push(o = { t: "texte", actif: true, x: cadre[0] + cadre[2] / 2, y: cadre[1] + cadre[3] / 2, c: encre }); o.s = v.target.value; if (!o.s) ops.splice(ops.indexOf(o), 1); image(); };
  toile.onpointerdown = (v) => {
    v.stopPropagation(); if (!outil || outil === "couper") return; v.preventDefault(); const [a, b] = ici(v), coin = outil === "rogner" && [...rec.children].indexOf(v.target), c0 = [...cadre]; let o;
    if (outil === "dessin" || outil === "flou") ops.push(o = { t: outil, c: encre, p: [[a, b]] }); if (outil === "texte") { document.activeElement?.blur(); o = texte(); if (!o) return; [o.x, o.y] = [a, b]; } image();
    suis(v, (n) => { const [p, q] = ici(n); if (o?.p) o.p.push([p, q]); else if (o) [o.x, o.y] = [p, q]; else if (coin >= 0) { const g = coin % 2 ? c0[0] : Math.min(p, c0[0] + c0[2] - .15), d = coin % 2 ? Math.max(p, c0[0] + .15) : c0[0] + c0[2], h = coin > 1 ? c0[1] : Math.min(q, c0[1] + c0[3] - .15), z = coin > 1 ? Math.max(q, c0[1] + .15) : c0[1] + c0[3]; cadre = [g, h, d - g, z - h]; } else { cadre[0] = Math.max(0, Math.min(1 - c0[2], c0[0] + p - a)); cadre[1] = Math.max(0, Math.min(1 - c0[3], c0[1] + q - b)); } image(); }, () => {});
  };
  regle.onpointerdown = (v) => { v.stopPropagation(); const b = v.target.closest(".bande i b"); if (!b) return; v.preventDefault(); const n = [...b.parentNode.children].indexOf(b), r = $(".bande>div", regle).getBoundingClientRect(); suis(v, (m) => { const s = Math.max(0, Math.min(1, (m.clientX - r.left) / r.width)) * film; bouts[n] = n ? Math.max(bouts[0] + 1, s) : Math.min(Math.max(0, bouts[1] - 1), s); const [p1] = $$("p", regle), i = $(".bande i", regle); i.style.left = bouts[0] / film * 100 + "%"; i.style.right = 100 - bouts[1] / film * 100 + "%"; p1.innerHTML = `${temps(bouts[0])}<b>${temps(bouts[1] - bouts[0])}</b>${temps(bouts[1])}`; }, () => {}); };
  const change = () => ops.length || muet !== !!x.muet || cadre.join() !== "0,0,1,1" || bouts[0] > 0 || bouts[1] < film;
  e.onclick = (v) => {
    v.stopPropagation(); const b = v.target.closest("[data-r]"), r = b?.dataset.r; if (!r) return;
    if (r === "outil") { if (b.dataset.o === "son") { muet = !muet; b.setAttribute("aria-pressed", muet); b.lastChild.data = muet ? "Sans son" : "Son"; return; } const o = texte(); if (o) o.actif = false; return prend(b.dataset.o); }
    if (r === "encre") { encre = b.dataset.c; x.coche(b); const o = texte(); if (o && outil === "texte") o.c = encre; return dessine(); }
    if (r === "defait") { ops.pop(); const i = $("input", regle); if (i) i.value = texte()?.s || ""; return dessine(); }
    if (r === "ok" && change()) { const s = document.createElement("canvas"); s.width = Math.round(W * cadre[2]); s.height = Math.round(H * cadre[3]); peint(s.getContext("2d"), cadre, s.width, s.height); x.photo = s.toDataURL("image/jpeg", .92); if (film) { x.film = Math.max(1, Math.round(bouts[1] - bouts[0])); x.muet = muet; } x.prise = "modif"; }
    e.remove(); ACT.apercupris(x);
  };
  img.onload = () => { W = img.width; H = img.height; petit.width = 26; petit.height = Math.round(26 * H / W); petit.getContext("2d").drawImage(img, 0, 0, petit.width, petit.height); if (muet) $("[data-o=son]", e)?.setAttribute("aria-pressed", true); prend(outils[0]); }; img.src = x.photo || paysage;
};
