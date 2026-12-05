<script lang="ts">
  // État vide commun (Mes partages, Mes salons ; passe de finition du 25 novembre, revue le
  // 3 décembre) : un dessin au trait dans une petite pastille, à gauche du titre et centré sur sa
  // ligne, puis le texte et l'action dessous, sur une surface à peine levée, bordée d'un filet en
  // pointillés (« rien ici pour l'instant »), alignés à gauche, à toutes les tailles.
  import type { Snippet } from "svelte";

  type Props = {
    title: string;
    /** Niveau du titre : h2 dans un écran qui a déjà son h1 ; « p » si ce n'est pas un titre. */
    level?: 2 | "p";
    /** Dessin au trait (SVG), dans la pastille. */
    art?: Snippet;
    /** Texte et action, sous le titre. */
    children?: Snippet;
    [key: `data-${string}`]: unknown;
  };
  let { title, level = 2, art, children, ...rest }: Props = $props();
</script>

<div class="empty" {...rest}>
  <div class="hd">
    {#if art}<span class="art" aria-hidden="true">{@render art()}</span>{/if}
    <svelte:element this={level === 2 ? "h2" : "p"} class="et">{title}</svelte:element>
  </div>
  {#if children}<div class="tx">{@render children()}</div>{/if}
</div>

<style>
  .empty {
    display: grid;
    gap: var(--sp-3);
    padding: var(--sp-5) var(--sp-6);
    border: 1px dashed var(--hair-2);
    border-radius: var(--r-xl);
    background: rgb(var(--fg-rgb) / 0.015);
    min-width: 0;
  }
  .hd {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    min-width: 0;
  }
  .art {
    display: grid;
    place-items: center;
    flex: none;
    width: 40px;
    height: 40px;
    border-radius: var(--r-md, 12px);
    background: var(--surface-1);
    box-shadow: inset 0 0 0 1px var(--hair);
    color: var(--text-3);
  }
  .art :global(svg) {
    width: 22px;
    height: 22px;
  }
  .et {
    margin: 0;
    min-width: 0;
    font-size: var(--fs-h3);
    line-height: var(--lh-h3);
    font-weight: 650;
    font-stretch: 104%;
    text-wrap: balance;
  }
  .tx {
    display: grid;
    justify-items: start;
    gap: var(--sp-3);
    min-width: 0;
  }
  .tx > :global(p) {
    margin: 0;
    max-width: 60ch;
    color: var(--text-2);
  }
  @media (max-width: 559px) {
    .empty {
      padding: var(--sp-4);
    }
  }
  @media (forced-colors: active) {
    .empty {
      border-color: CanvasText;
    }
  }
</style>
