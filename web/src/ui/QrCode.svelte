<script lang="ts">
  // QR du lien (UI §9.5, S7, point F) : modules sombres sur papier clair, zone de silence de 4
  // modules, correction H, notre marque au centre dans une zone sans module (qr/qr.ts). Importé
  // statiquement (spec §28.3) ; affiché seulement à la demande. À scanner seulement (décision du
  // propriétaire, 9 décembre) : ni partage ni téléchargement de son image.
  import { qrPath } from "../qr/qr";
  import { MARQUE_COTE, MARQUE_FOND, MARQUE_MENTHE, MARQUE_POINTS, MARQUE_S } from "../qr/marque";

  type Props = { text: string; label: string };
  let { text, label }: Props = $props();
  const qr = $derived(qrPath(text));
</script>

<svg class="qr" viewBox="0 0 {qr.size} {qr.size}" role="img" aria-label={label} shape-rendering="crispEdges">
  <rect class="paper" width={qr.size} height={qr.size} />
  <path class="ink" d={qr.d} />
  {#if qr.logo}
    <g class="marque" transform="translate({qr.logo.x} {qr.logo.y}) scale({qr.logo.side / MARQUE_COTE})" shape-rendering="geometricPrecision" data-qr-logo>
      <path d={MARQUE_FOND.d} fill={MARQUE_FOND.fill} />
      <path d={MARQUE_S.d} fill="none" stroke={MARQUE_S.stroke} stroke-width={MARQUE_S.width} stroke-linecap="round" />
      {#each MARQUE_POINTS as p (p.d)}<path d={p.d} fill={MARQUE_MENTHE} fill-opacity={p.opacity} />{/each}
    </g>
  {/if}
</svg>

<style>
  .qr {
    display: block;
    width: min(100%, 280px);
    height: auto;
    aspect-ratio: 1;
    border-radius: var(--r-md);
  }
  .paper {
    fill: var(--paper);
  }
  .ink {
    fill: var(--ink);
  }
  @media (forced-colors: active) {
    .paper {
      fill: Canvas;
    }
    .ink {
      fill: CanvasText;
    }
  }
</style>
