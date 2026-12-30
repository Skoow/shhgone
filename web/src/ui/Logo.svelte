<script lang="ts">
  // Logo « Trame » (scripts/gen-logo.mjs) : S qui s'efface, « hh » plein, « gone » en trame de points.
  import { LOGO_CAP, LOGO_CAP_DOTS, LOGO_DOTS, LOGO_HEAD, LOGO_STROKE, LOGO_VIEWBOX } from "./logo-paths";
</script>

<svg class="logo" viewBox={LOGO_VIEWBOX} role="img" aria-label="Shhgone" focusable="false">
  <!-- Initiale : le même S que la marque (bouts arrondis), ses points pâlissent vers la fin. -->
  <path class="head s-trait" d={LOGO_CAP} stroke-width={LOGO_STROKE} />
  <path class="head" d={LOGO_HEAD} stroke-width={LOGO_STROKE} />
  <g class="dots">
    {#each LOGO_CAP_DOTS as p, i (i)}<path d={p.d} fill-opacity={p.o} />{/each}
  </g>
  {#each LOGO_DOTS as d, k (k)}
    <path class="dots" {d} />
  {/each}
</svg>

<style>
  .logo {
    display: block;
    height: 30px;
    width: auto;
    color: var(--text);
    overflow: visible;
  }
  @media (min-width: 600px) {
    .logo {
      height: 34px;
    }
  }
  .head {
    fill: none;
    stroke: currentColor;
  }
  .s-trait {
    stroke-linecap: round;
  }
  /* Points en menthe dans les deux thèmes (8 décembre) ; sur fond clair, un liseré vert foncé de
     la même teinte (--logo-point-bord) les garde lisibles (la menthe seule y est trop pâle). */
  .dots {
    fill: var(--accent);
    stroke: var(--logo-point-bord);
    stroke-width: 0.6;
    paint-order: stroke;
  }
  /* Couleurs forcées : Chromium ne force pas les couleurs dans le SVG ; on suit donc la couleur système. */
  @media (forced-colors: active) {
    .logo {
      color: CanvasText;
    }
    .dots {
      fill: currentColor;
      stroke: none;
    }
  }
</style>
