// Le trait : sous lui la page en clair ; au-dessus, la même page en points qui s'en vont (ce que voit le serveur).
// Une seule mécanique : la position de défilement règle l'étape de chaque scène et le dessin des points.
(() => {
  const R = document.documentElement
  const calme = matchMedia('(prefers-reduced-motion: reduce)')
  const voile = document.querySelector('.voile')
  const toile = document.querySelector('.points')
  const trait = document.querySelector('.trait')
  const bascules = [...document.querySelectorAll('.bascule')]
  const zones = [document.querySelector('main'), document.querySelector('.pied-page')]
  const ctx = toile.getContext('2d')
  const scenes = [...document.querySelectorAll('.scene')].map(el => ({
    el, fixe: el.querySelector('.fixe'), plateau: el.querySelector('.plateau'), n: +el.dataset.n, e: -1,
    chemin: el.querySelector('#chemin'), elle: el.querySelector('.elle'),
  }))

  let W = 0, H = 0, repos = 0, tete = 0, L = 0, y = 0, anime = false, serveur = false
  let pas = 5, rayon = 1.8, points = [], vols = [], plein = true, prevu = 0, largeur = 0, envol = 0

  const borne = (v, a, b) => Math.min(b, Math.max(a, v))
  // Une forme sombre se lit mal en points : on l'éclaircit vers le bleu du ciel.
  const clair = c => {
    const m = c.match(/[\d.]+/g) || []
    if (m.length < 3 || +m[3] === 0) return '#5B7BA8'
    return `rgb(${m.slice(0, 3).map((v, i) => Math.round(+v + ([120, 160, 215][i] - v) * .5)).join()})`
  }
  // Au-dessus du trait, les mots ne sont plus les mêmes : mêmes places, autres lettres.
  const BAS = 'aeounrsmcvxzwk', HAUT = 'AEOUNRSMCVXZHK'
  const chiffre = (mot, g) => mot.replace(/[a-zà-ÿ]|[A-ZÀ-Ý]|\d/g, (c, i) => {
    const n = (c.charCodeAt(0) * 31 + i * 17 + (g | 0) * 7) % 14
    return c >= '0' && c <= '9' ? (n % 10) : c === c.toUpperCase() ? HAUT[n] : BAS[n]
  })
  const hasard = (x, y) => (((x * 73856093) ^ (y * 19349663)) >>> 0) % 1000 / 1000

  // Haut, dans la fenêtre, du bloc épinglé d'une scène : calculé, jamais mesuré pendant le défilement.
  const hautFixe = s => {
    const nat = s.nat - y
    return !anime || nat >= s.colle ? nat : Math.min(s.colle, s.fin - y)
  }

  function mesure() {
    W = innerWidth; H = innerHeight
    const cs = getComputedStyle(R)
    repos = parseFloat(cs.getPropertyValue('--ligne')); tete = parseFloat(cs.getPropertyValue('--tete'))
    const etroit = W <= 900
    anime = !calme.matches && H >= (etroit ? 560 : 600)
    R.classList.toggle('anime', anime)
    pas = etroit ? 4 : 5; rayon = pas * .36
    y = scrollY
    for (const s of scenes) {
      // Ordinateur : toute la scène reste épinglée. Téléphone : le plateau seul, après le texte.
      s.pin = etroit ? s.plateau : s.fixe
      s.fixe.toggleAttribute('data-epingle', !etroit); s.plateau.toggleAttribute('data-epingle', etroit)
      const boite = s.pin.parentElement, r = boite.getBoundingClientRect()
      const avant = s.pin.previousElementSibling
      s.nat = avant ? avant.getBoundingClientRect().bottom + y + parseFloat(getComputedStyle(s.pin).marginTop) : r.top + y
      s.fin = r.bottom + y - s.pin.offsetHeight
      s.colle = etroit ? parseFloat(getComputedStyle(s.pin).top) : repos; s.e = -1
      if (s.chemin) s.long = s.chemin.getTotalLength()
    }
    if (!serveur) poseTrait(repos)
    toise(serveur ? H : repos)
  }

  // La toile n'a que la hauteur utile : la bande au repos, la fenêtre quand le trait descend.
  function toise(h) {
    const dpr = Math.min(devicePixelRatio || 1, 2)
    toile.width = W * dpr; toile.height = h * dpr
    toile.style.height = h + 'px'
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    plein = true
  }

  function poseTrait(v) {
    L = v
    voile.style.transform = `translateY(${v - H}px)`
    trait.style.transform = `translateY(${v}px)`
  }

  // Les points d'un bloc : chaque mot est redessiné hors écran puis lu sur une grille commune à toute la page.
  function semer(racine, s, liste = points) {
    const base = s ? s.pin.getBoundingClientRect() : { left: 0, top: -y }
    const parEl = new Map()
    const tw = document.createTreeWalker(racine, NodeFilter.SHOW_TEXT)
    const portee = document.createRange()
    for (let n; (n = tw.nextNode());) {
      const el = n.parentElement
      if (!n.data.trim() || el.closest('svg,script')) continue
      if (!s && anime && el.closest('[data-epingle]')) continue
      if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, checkOpacity: true })) continue
      let g = parEl.get(el)
      if (!g) parEl.set(el, g = { el, mots: [] })
      for (const m of n.data.matchAll(/\S+/g)) {
        portee.setStart(n, m.index); portee.setEnd(n, m.index + m[0].length)
        const r = portee.getBoundingClientRect()
        if (r.width) g.mots.push([m[0], r.left - base.left, r.top - base.top, r.height])
      }
    }
    const tampon = document.createElement('canvas')
    const t = tampon.getContext('2d', { willReadFrequently: true })
    for (const g of parEl.values()) {
      if (!g.mots.length) continue
      const cs = getComputedStyle(g.el)
      const police = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
      t.font = police
      const larg = m => t.measureText(m[0]).width
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9
      for (const m of g.mots) { x0 = Math.min(x0, m[1]); y0 = Math.min(y0, m[2]); x1 = Math.max(x1, m[1] + larg(m) + 4); y1 = Math.max(y1, m[2] + m[3]) }
      x0 = Math.floor(x0); y0 = Math.floor(y0)
      tampon.width = Math.ceil(x1 - x0) + 2; tampon.height = Math.ceil(y1 - y0) + 2
      t.font = police; t.fillStyle = '#fff'
      if ('letterSpacing' in t && cs.letterSpacing !== 'normal') t.letterSpacing = cs.letterSpacing
      const mt = t.measureText('Hg'), asc = mt.fontBoundingBoxAscent || parseFloat(cs.fontSize) * .8, desc = mt.fontBoundingBoxDescent || parseFloat(cs.fontSize) * .2
      for (const m of g.mots) t.fillText(chiffre(m[0], m[1] + m[2]), m[1] - x0, m[2] - y0 + (m[3] - asc - desc) / 2 + asc, larg(m))
      const im = t.getImageData(0, 0, tampon.width, tampon.height).data, tw2 = tampon.width, th = tampon.height
      const d = []
      const gy0 = s ? 0 : 0
      for (let py = Math.ceil((y0 - gy0) / pas) * pas; py < y0 + th; py += pas) {
        for (let px = Math.ceil(x0 / pas) * pas; px < x0 + tw2; px += pas) {
          const ix = px - x0 | 0, iy = py - y0 | 0
          let a = 0
          for (let k = 0; k < 5 && a < 110; k++) {
            const qx = ix + (k === 1 ? -1 : k === 2 ? 1 : 0), qy = iy + (k === 3 ? -1 : k === 4 ? 1 : 0)
            if (qx >= 0 && qy >= 0 && qx < tw2 && qy < th) a = Math.max(a, im[(qy * tw2 + qx) * 4 + 3])
          }
          if (a >= 110) d.push(px, py, hasard(px, py))
        }
      }
      if (d.length) liste.push({ s, d: new Float32Array(d), c: cs.color, a: 1, su: !!g.el.closest('[data-su]'), t: y0, b: y0 + th })
    }
    // Les formes (bulles, carte, feuilles) : une trame plus claire, de leur couleur.
    for (const el of [racine, ...racine.querySelectorAll('[data-f]')]) {
      if (!el.matches('[data-f]')) continue
      if (!s && anime && el.closest('[data-epingle]')) continue
      if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, checkOpacity: true })) continue
      const r = el.getBoundingClientRect(), x0 = r.left - base.left, y0 = r.top - base.top
      const fond = getComputedStyle(el).backgroundColor
      const d = []
      for (let py = Math.ceil(y0 / pas) * pas; py < y0 + r.height; py += pas)
        for (let px = Math.ceil(x0 / pas) * pas; px < x0 + r.width; px += pas) {
          const h = hasard(px + 7, py + 3)
          if (h > .45) d.push(px, py, (h - .45) / .55)
        }
      liste.push({ s, d: new Float32Array(d), c: clair(fond), forme: true, su: false, t: y0, b: y0 + r.height })
    }
  }

  function toutSemer() {
    points = []
    for (const z of zones) semer(z, null)
    if (anime) for (const s of scenes) semer(s.pin, s)
    dessine()
  }
  function resemer(s) {
    points = points.filter(p => p.s !== s)
    semer(s.pin, s)
    dessine()
  }

  function dessine() {
    const t = performance.now()
    vols = vols.filter(v => t - v.t0 < v.duree)
    const vus = points.filter(p => { if (serveur && p.su) return false; const oy = p.s ? hautFixe(p.s) : -y; return p.t + oy <= L && p.b + oy >= 0 })
    if (!vus.length && !vols.length && !plein) return
    plein = vus.length > 0 || vols.length > 0
    ctx.clearRect(0, 0, W, H)
    const doux = 1 - .5 * borne((L - repos) / (H - repos), 0, 1), haut = tete * (1.7 - doux), etendue = L - haut
    if (etendue <= 0) return
    const trace = (p, oy) => {
      if (p.t + oy > L || p.b + oy < haut) return
      const d = p.d
      // premier point sous le haut de la bande (les points sont rangés par ligne)
      let a = 0, b = d.length / 3
      while (a < b) { const m = (a + b) >> 1; if (d[m * 3 + 1] + oy < haut) a = m + 1; else b = m }
      ctx.fillStyle = p.c
      ctx.globalAlpha = p.forme ? .6 : 1
      ctx.beginPath()
      for (let i = a * 3; i < d.length; i += 3) {
        const vy = d[i + 1] + oy
        if (vy > L - 1) break
        const t = (L - vy) / etendue * doux
        if (d[i + 2] < t * 1.2 - .1) continue
        const r = rayon * (1 - .72 * t)
        ctx.moveTo(d[i] + r, vy)
        ctx.arc(d[i], vy, r, 0, 6.2832)
      }
      ctx.fill()
    }
    for (const p of vus) trace(p, p.s ? hautFixe(p.s) : -y)
    // Ce qui vient de partir monte au-dessus du trait et s'y défait : le serveur n'en a vu que cela.
    if (!serveur) for (const v of vols) {
      const k = (t - v.t0) / v.duree
      for (const p of v.l) trace(p, L - v.haut - k * (etendue + v.h))
    }
    ctx.globalAlpha = 1
  }

  function envoi(s, el) {
    setTimeout(() => {
      if (serveur || hautFixe(s) !== s.colle) return
      const l = []
      semer(el, s, l)
      if (!l.length) return
      const haut = Math.min(...l.map(p => p.t)), h = Math.max(...l.map(p => p.b)) - haut
      vols.push({ l, haut, h, t0: performance.now(), duree: 2200 })
      if (!envol) envol = requestAnimationFrame(function tic() { dessine(); envol = vols.length ? requestAnimationFrame(tic) : 0 })
    }, 500)
  }

  function etapes() {
    for (const s of scenes) {
      let e = s.n, p = 1
      if (anime) {
        p = borne((s.colle - (s.nat - y)) / (s.fin - s.nat), 0, 1)
        e = 0
        for (let k = 1; k <= s.n; k++) if (p >= (k - .6) / s.n) e = k
      }
      if (e !== s.e) {
        for (let k = 1; k <= 3; k++) s.el.classList.toggle('e' + k, k <= e)
        if (s.e !== -1 && anime) {
          clearTimeout(s.tm); s.tm = setTimeout(() => resemer(s), 1500)
          for (let k = s.e + 1; k <= e; k++) for (const el of s.el.querySelectorAll(`[data-env="${k}"]`)) envoi(s, el)
        }
        s.e = e
      }
      if (s.chemin) {
        const q = anime ? borne(p / .85, 0, 1) : 1
        if (q !== s.q) {
          s.q = q
          s.fixe.style.setProperty('--p', q.toFixed(4))
          const pt = s.chemin.getPointAtLength(q * s.long)
          s.elle.setAttribute('transform', `translate(${pt.x.toFixed(1)} ${pt.y.toFixed(1)})`)
        }
      }
    }
  }

  function image() {
    prevu = 0
    y = scrollY
    etapes()
    dessine()
  }
  const demande = () => { if (!prevu) prevu = requestAnimationFrame(image) }

  // Le trait qui se déplace : ouverture de la page, et bascule « Tout voir comme lui ».
  let course = 0
  function glisse(vers, duree, fin) {
    cancelAnimationFrame(course)
    const de = L, t0 = performance.now()
    if (!anime || !duree) { poseTrait(vers); dessine(); fin && fin(); return }
    const tic = t => {
      const k = borne((t - t0) / duree, 0, 1), c = k < .5 ? 16 * k ** 5 : 1 - (-2 * k + 2) ** 5 / 2
      poseTrait(de + (vers - de) * c)
      dessine()
      if (k < 1) course = requestAnimationFrame(tic); else fin && fin()
    }
    course = requestAnimationFrame(tic)
  }

  function bascule() {
    serveur = !serveur
    for (const b of bascules) {
      b.setAttribute('aria-pressed', serveur)
      b.querySelector('span').textContent = serveur ? 'Revenir à ta vue' : 'Tout voir comme lui'
    }
    document.querySelector('.dit .long').textContent = serveur ? 'Cette page, vue par notre serveur' : 'Au-dessus du trait : ce que voit notre serveur'
    document.querySelector('.dit .court').textContent = serveur ? 'Vu par notre serveur' : 'Au-dessus : vu par notre serveur'
    if (serveur) { toise(H); glisse(H - 30, 1100, () => { R.classList.add('vue-serveur'); dessine() }) }
    else { R.classList.remove('vue-serveur'); glisse(repos, 1100, () => { toise(repos); dessine() }) }
  }
  for (const b of bascules) b.addEventListener('click', bascule)

  addEventListener('scroll', demande, { passive: true })
  let attente = 0
  addEventListener('resize', () => {
    clearTimeout(attente)
    attente = setTimeout(() => {
      const l = innerWidth
      mesure()
      if (serveur) poseTrait(H - 30)
      if (l !== largeur) { largeur = l; etapes(); toutSemer() } else image()
    }, 180)
  })
  calme.addEventListener('change', () => { mesure(); etapes(); toutSemer() })

  mesure(); largeur = W; etapes()
  const pret = document.fonts ? document.fonts.ready : Promise.resolve()
  pret.then(() => requestAnimationFrame(() => {
    mesure(); etapes(); toutSemer()
    if (R.classList.contains('intro')) {
      R.classList.remove('intro')
      if (anime && scrollY < 40) { toise(H); poseTrait(H); glisse(repos, 1700, () => { toise(repos); dessine() }) }
    }
    // Les scènes changent d'allure une fois posées : on relit leurs points après les transitions du départ.
    setTimeout(() => { if (anime) for (const s of scenes) resemer(s) }, 1600)
  }))
})()
