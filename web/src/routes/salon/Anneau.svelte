<script lang="ts">
  // Anneau de temps autour de la pastille d'un salon (13 décembre) : il se vide jusqu'à
  // l'effacement, vert, puis orange, puis rouge. Décoratif : le temps est dit en texte à côté.
  import { teinteTemps } from "./temps";

  let { part, rayon }: { part: number; rayon: number } = $props();
</script>

<svg class={["anneau", teinteTemps(part)]} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" data-anneau style:--rx={rayon}>
  <rect class="fond" x="2" y="2" width="96" height="96" rx={rayon} vector-effect="non-scaling-stroke" />
  <rect class="part" x="2" y="2" width="96" height="96" rx={rayon} pathLength="100" stroke-dasharray={`${(part * 100).toFixed(2)} 100`} vector-effect="non-scaling-stroke" />
</svg>

<style>
  .anneau {
    position: absolute;
    inset: -4px;
    width: calc(100% + 8px);
    height: calc(100% + 8px);
    overflow: visible;
    pointer-events: none;
  }
  rect {
    fill: none;
    stroke-width: 2.2px;
    stroke-linecap: round;
  }
  .fond {
    stroke: rgb(var(--fg-rgb) / 0.09);
  }
  .part {
    stroke: #1e9e73;
    transition:
      stroke-dasharray 1s linear,
      stroke 0.8s ease;
  }
  .bientot .part {
    stroke: #e08a1e;
  }
  .fin .part {
    stroke: #d64541;
  }
  @media (prefers-reduced-motion: reduce) {
    .part {
      transition: none;
    }
  }
</style>
