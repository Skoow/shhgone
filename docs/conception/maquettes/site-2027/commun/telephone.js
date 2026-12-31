// Le téléphone du site : la vraie app de la maquette (dossier lagon), posée dans la page et commandée par elle.
const DESSIN_S = LOGO.replace('class="logo"', 'class="s-logo"');
const calme = matchMedia("(prefers-reduced-motion:reduce)").matches, borne = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const lisse = (a, b, x) => { x = borne((x - a) / (b - a)); return x * x * (3 - 2 * x); }, entreDeux = (a, b, t) => a + (b - a) * t;
const teintes = (a, b, t) => { const n = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), [x, y] = [n(a), n(b)]; return `rgb(${x.map((v, i) => Math.round(entreDeux(v, y[i], t)))})`; };
for (const e of $$(".s-marque")) e.insertAdjacentHTML("afterbegin", DESSIN_S);

// Des blocs tirés au hasard, tous de la même taille : ce qui passe sur le serveur.
const hexa = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (x) => x.toString(16).padStart(2, "0")).join("");
const blocs = (n, octets) => Array.from({ length: n }, () => `<p>${hexa(octets)}</p>`).join("");

const Telephone = (hote) => {
  const app = new App(hote, "conversation", null, "lina"); hote.inert = true;
  // Une conversation repart toujours neuve : ses minuteurs ne dépendent pas du temps passé sur la page.
  const conv = (qui, html) => { if (html) FILS[qui] = html; delete app.fils[qui]; delete app.brouillons[qui]; app.libre = qui; app.va("conversation", { qui }); };
  // Un élément de l'app sort de l'écran : sa copie, posée au même endroit dans un calque au-dessus.
  const sort = (choix) => {
    rentre(); const e = $(choix, app.el); if (!e) return null; let x = 0, y = 0;
    for (let f = e; f && f !== app.el; f = f.offsetParent) { x += f.offsetLeft; y += f.offsetTop; }
    for (let f = e.parentNode; f && f !== app.el; f = f.parentNode) y -= f.scrollTop;
    const c = app.el.cloneNode(false), k = e.cloneNode(true), l = document.createElement("div"); l.className = "fil"; l.append(k); c.append(l); c.classList.add("s-sort");
    k.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:${e.offsetWidth}px;margin:0;animation:none`; k.classList.add("s-objet"); hote.append(c); e.style.visibility = "hidden"; return k;
  };
  const rentre = () => $(".s-sort", hote)?.remove();
  return { app, conv, sort, rentre };
};
const jourNuit = (f) => {
  const b = $(".s-jour"); b.innerHTML = `<svg class="l" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.500A8.500 8.500 0 0 1 9.500 4a8.500 8.500 0 1 0 10.500 10.500z"/></svg><svg class="s" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.500"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.400 1.400M17.600 17.600 19 19M5 19l1.400-1.400M17.600 6.400 19 5"/></svg>`;
  const dit = () => { b.setAttribute("aria-label", nuitOn() ? "Passer en clair" : "Passer en sombre"); f(nuitOn()); };
  b.onclick = () => { racine.classList.toggle("nuit"); dit(); }; dit();
};
