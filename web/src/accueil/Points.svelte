<script lang="ts">
  // Dessin du haut de l'accueil : la bulle « Bonne nuit » faite de points, qui se défait vers la
  // droite une fois, à l'arrivée. Mouvement réduit : l'image de fin, fixe.
  import { t } from "../i18n/i18n.svelte";
  import { reducedMotion } from "../ui/motion";

  let toile: HTMLCanvasElement | undefined = $state();

  type Point = { x: number; y: number; r: number; a: number; b: number; c: number };
  const GRAND = { w: 760, h: 520, pas: 7, x: 36, bulle: [500, 226, 26], corps: 88 } as const;
  const PETIT = { w: 390, h: 250, pas: 4.6, x: 24, bulle: [250, 120, 14], corps: 46 } as const;
  const FIN = 0.5;
  const ATTENTE_MS = 700;
  const DUREE_MS = 3200;

  /** La bulle et son mot, dessinés à part, puis lus au pas de la trame. */
  function points(f: typeof GRAND | typeof PETIT, mot: string): Point[] {
    const g = Object.assign(document.createElement("canvas"), { width: f.w, height: f.h }).getContext("2d", { willReadFrequently: true })!;
    const [l, h, coin] = f.bulle;
    g.beginPath();
    g.roundRect(f.x, (f.h - h) / 2, l, h, [h * 0.42, h * 0.42, h * 0.42, coin]);
    g.fill();
    g.globalCompositeOperation = "destination-out";
    g.textAlign = "center";
    g.textBaseline = "middle";
    let corps: number = f.corps;
    do g.font = `760 ${corps}px Onest`;
    while (g.measureText(mot).width > l * 0.86 && (corps -= 2) > 14);
    g.fillText(mot, f.x + l / 2, f.h / 2 + corps * 0.04);
    const d = g.getImageData(0, 0, f.w, f.h).data;
    // Navigateur qui fausse la lecture (protection contre le pistage) : pas de dessin.
    if (d[3]! > 0) return [];
    let s = 7;
    const hasard = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const p: Point[] = [];
    for (let x = f.pas / 2; x < f.w; x += f.pas)
      for (let y = f.pas / 2; y < f.h; y += f.pas)
        if (d[(Math.floor(y) * f.w + Math.floor(x)) * 4 + 3]! > 130) p.push({ x, y, r: f.pas * 0.42, a: hasard(), b: hasard(), c: hasard() });
    return p;
  }

  $effect(() => {
    const cv = toile;
    const mot = t("accueil.points.mot");
    if (!cv) return;
    const g = cv.getContext("2d")!;
    const etroit = matchMedia("(max-width: 899px)");
    const clair = matchMedia("(prefers-color-scheme: light)");
    let f: typeof GRAND | typeof PETIT = GRAND;
    let p: Point[] = [];
    let part = 0;
    let image = 0;

    function trait() {
      const { w, h } = f;
      g.setTransform(2, 0, 0, 2, 0, 0);
      g.clearRect(0, 0, w, h);
      g.fillStyle = getComputedStyle(cv!).color;
      for (const o of p) {
        const d = Math.max(0, (o.x - w + part * w * 1.5) / (w * 0.42));
        const e = d * d * (0.5 + o.a);
        const opacite = Math.min(1, 1 - e * 0.62);
        if (opacite <= 0.02) continue;
        g.globalAlpha = opacite;
        g.beginPath();
        g.arc(o.x + e * w * 0.2 * (0.3 + o.b), o.y + (o.c - 0.55) * e * h * 0.5, o.r * (1 - Math.min(0.7, e * 0.5)), 0, 7);
        g.fill();
      }
    }
    function poser() {
      f = etroit.matches ? PETIT : GRAND;
      cv!.width = f.w * 2;
      cv!.height = f.h * 2;
      p = points(f, mot);
      trait();
    }
    const recolorer = new MutationObserver(trait);
    let vivant = true;
    void document.fonts.load("760 88px Onest", mot).then(() => {
      if (!vivant) return;
      if (reducedMotion()) part = FIN;
      poser();
      etroit.addEventListener("change", poser);
      clair.addEventListener("change", trait);
      recolorer.observe(document.documentElement, { attributeFilter: ["data-theme"] });
      if (part) return;
      const debut = performance.now() + ATTENTE_MS;
      const avancer = (ms: number) => {
        const u = Math.max(0, Math.min(1, (ms - debut) / DUREE_MS));
        part = FIN * u * u * (3 - 2 * u);
        trait();
        if (u < 1) image = requestAnimationFrame(avancer);
      };
      image = requestAnimationFrame(avancer);
    });
    return () => {
      vivant = false;
      cancelAnimationFrame(image);
      etroit.removeEventListener("change", poser);
      clair.removeEventListener("change", trait);
      recolorer.disconnect();
    };
  });
</script>

<canvas bind:this={toile} aria-hidden="true"></canvas>

<style>
  canvas {
    display: block;
    width: 100%;
    aspect-ratio: 760 / 520;
    color: var(--points);
  }
  @media (max-width: 899px) {
    canvas {
      aspect-ratio: 390 / 250;
    }
  }
  @media (forced-colors: active) {
    canvas {
      color: CanvasText;
    }
  }
</style>
