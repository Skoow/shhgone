<script lang="ts">
  // Coche de réussite animée (connexion réussie, 4 décembre) : un cercle qui se trace, puis la
  // coche. Décor seulement (aria-hidden) : le texte voisin dit la réussite. Mouvement réduit :
  // dessinée d'emblée, sans animation.
  let { taille = 72 }: { taille?: number } = $props();
</script>

<svg class="coche" viewBox="0 0 52 52" width={taille} height={taille} aria-hidden="true" focusable="false" data-coche>
  <circle class="rond" cx="26" cy="26" r="23" />
  <path class="trait" d="M15 27l7.5 7.5L38 19" />
</svg>

<style>
  .coche {
    display: block;
    margin-inline: auto;
    color: var(--accent-text);
  }
  .rond,
  .trait {
    fill: none;
    stroke: currentColor;
    stroke-width: 3;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .rond {
    stroke-dasharray: 145;
    stroke-dashoffset: 145;
    animation: trace 520ms var(--ease-out) forwards;
  }
  .trait {
    stroke-dasharray: 36;
    stroke-dashoffset: 36;
    animation: trace 360ms var(--ease-out) 420ms forwards;
  }
  @keyframes trace {
    to {
      stroke-dashoffset: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .rond,
    .trait {
      animation: none;
      stroke-dashoffset: 0;
    }
  }
</style>
