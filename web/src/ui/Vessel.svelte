<script lang="ts">
  // Réceptacle (UI §20.1, §20.4 « Accueil et composeur ») : la capsule ouverte du logo, en grand.
  // Verre statique (--vessel, sans backdrop-filter : K6), contour SVG sur la forme exacte (rayon 32)
  // qui part du milieu du bord haut, ouverture de 60°. Contenu : `children`.
  import type { Snippet } from "svelte";
  import { capPath } from "./motion";

  type Props = {
    children: Snippet;
    /** Cible de dépôt active : fond menthe, ouverture resserrée de 60° à 14°. */
    drop?: boolean;
  };
  let { children, drop = false }: Props = $props();

  const RADIUS = 32; // --r-2xl
  let w = $state(0);
  let h = $state(0);
  const d = $derived(w > 0 && h > 0 ? capPath(w, h, RADIUS) : "");
</script>

<div bind:clientWidth={w} bind:clientHeight={h} class={["vessel", { drop }]}>
  <svg class="line" viewBox="0 0 {w || 1} {h || 1}" aria-hidden="true" focusable="false">
    {#if d}<path class="track" {d} pathLength="100" />{/if}
  </svg>
  {@render children()}
</div>

<style>
  .vessel {
    position: relative;
    isolation: isolate;
    border-radius: var(--r-2xl);
    /* Verre statique : remplissage seul, aucun backdrop-filter (K6). */
    background: var(--vessel);
    box-shadow: var(--e-vessel), var(--edge-hi);
    view-transition-name: capsule;
    transition: background-color var(--dur-base) var(--ease-out);
  }
  .vessel.drop {
    background: var(--vessel-drop);
  }

  .line {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
    pointer-events: none;
    fill: none;
  }
  .track {
    stroke: rgb(var(--fg-rgb) / 0.3);
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-dasharray: 83.33 100;
    transition:
      stroke var(--dur-slow) var(--ease-out),
      stroke-dasharray var(--dur-slow) var(--ease-out);
  }
  .drop .track {
    stroke: var(--accent-text);
    stroke-width: 2;
    stroke-dasharray: 96 100;
  }

  @media (prefers-reduced-motion: reduce) {
    /* L'ouverture change d'un coup (état drop) ; seule la couleur passe en fondu. */
    .track {
      transition: stroke var(--dur-slow) var(--ease-out);
    }
  }
  @media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {
    .vessel {
      background: var(--surface-1);
    }
  }
  @media (forced-colors: active) {
    .vessel {
      background: Canvas;
    }
    .track {
      stroke: CanvasText;
    }
  }
</style>
