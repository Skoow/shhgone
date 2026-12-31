<script lang="ts">
  // La clé de récupération en huit cases numérotées, sur deux lignes : la même partout, montrée ou tapée.
  import type { Snippet } from "svelte";

  /** `une` : le contenu de la case n° i + 1. */
  let { une, erreur = false, ...rest }: { une: Snippet<[number]>; erreur?: boolean; [k: `data-${string}`]: unknown } = $props();
</script>

<div class={["grille", { erreur }]} translate="no" {...rest}>
  {#each { length: 8 }, i (i)}
    <div class="case"><i aria-hidden="true">{i + 1}</i>{@render une(i)}</div>
  {/each}
</div>

<style>
  .grille {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: var(--sp-2);
    font-family: var(--font-mono);
    font-size: max(16px, clamp(1rem, 4.4vw, 1.15rem));
  }
  .case {
    display: grid;
    justify-items: center;
    padding: 5px 2px 8px;
    border-radius: var(--r-md);
    background: rgb(var(--fg-rgb) / 0.04);
    box-shadow: inset 0 0 0 1px var(--line);
    font-weight: 600;
    letter-spacing: 0.04em;
  }
  .case:focus-within {
    background: var(--surface-1);
    box-shadow: inset 0 0 0 2px var(--accent-text);
  }
  .erreur .case:not(:focus-within) {
    box-shadow: inset 0 0 0 1px var(--danger);
  }
  i {
    font: 600 0.7rem/1.2 var(--font-sans, sans-serif);
    letter-spacing: 0;
    color: var(--text-3);
  }
  .case :global(input) {
    width: 100%;
    min-width: 0;
    padding: 0;
    border: 0;
    outline: 0;
    background: none;
    color: inherit;
    font: inherit;
    letter-spacing: inherit;
    text-align: center;
    text-transform: uppercase;
  }
</style>
