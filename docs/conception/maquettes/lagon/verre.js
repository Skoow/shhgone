// Le verre : ce qui flotte (barres, boutons, menus) laisse voir et déforme ce qui passe dessous, comme une goutte d'eau.
// La déformation des bords n'existe que dans Chromium ; ailleurs, le flou, la couleur et les reflets suffisent. Dans
// l'app iPhone, ce sera le verre du système.
const Verre = (() => {
  if (!navigator.userAgentData || matchMedia("(prefers-reduced-transparency:reduce)").matches) return () => {};
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"); svg.setAttribute("width", 0); svg.setAttribute("height", 0); svg.style.position = "absolute"; document.body.prepend(svg);
  const faits = new Set();
  const lentille = (w, h, r) => { const cle = `v${w}-${h}-${r}`; if (faits.has(cle)) return cle; faits.add(cle);
    const z = Object.assign(document.createElement("canvas"), { width: w, height: h }), c = z.getContext("2d"), im = c.createImageData(w, h), bord = Math.min(16, h / 3);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const px = x + .5 - w / 2, py = y + .5 - h / 2, qx = Math.abs(px) - (w / 2 - r), qy = Math.abs(py) - (h / 2 - r), a = Math.max(qx, 0), b = Math.max(qy, 0), d = r - Math.hypot(a, b) - Math.min(Math.max(qx, qy), 0), k = Math.max(0, 1 - d / bord) ** 2, l = Math.hypot(a, b) || 1;
      const nx = (a || b ? a / l : qx > qy ? 1 : 0) * Math.sign(px), ny = (a || b ? b / l : qx > qy ? 0 : 1) * Math.sign(py), i = (y * w + x) * 4; im.data.set([128 - 127 * nx * k, 128 - 127 * ny * k, 128, 255], i); }
    c.putImageData(im, 0, 0);
    svg.insertAdjacentHTML("beforeend", `<filter id="${cle}" x="0" y="0" width="${w}" height="${h}" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB"><feImage href="${z.toDataURL()}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" result="m"/><feGaussianBlur in="SourceGraphic" stdDeviation="6" result="f"/><feDisplacementMap in="f" in2="m" scale="34" xChannelSelector="R" yChannelSelector="G"/></filter>`);
    return cle; };
  return (el) => { const w = el.offsetWidth, h = el.offsetHeight; if (!w || !h || w * h > 90000) return; const r = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, h / 2, w / 2); el.style.backdropFilter = `url(#${lentille(w, h, Math.round(r))}) saturate(1.9) var(--eclat)`; };
})();
