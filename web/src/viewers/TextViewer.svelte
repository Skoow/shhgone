<script lang="ts">
  // Texte reçu (UI §9.8, §12.4) : texte brut, interpolation Svelte seulement (jamais de HTML,
  // jamais de lien cliquable), sens d'écriture automatique.
  // « Voir seulement » (D42-58) : sélection impossible, copier et couper bloqués, rien ne
  // s'imprime (Content, ViewerPanel). Le texte reste dans le DOM : un lecteur d'écran le lit
  // toujours (user-select ne touche pas l'arbre d'accessibilité). Dissuasion seulement : une
  // capture d'écran reste possible (dit à l'écran).
  type Props = { text: string; label: string; viewOnly: boolean };
  let { text, label, viewOnly }: Props = $props();

  const block = (e: Event) => {
    if (viewOnly) e.preventDefault();
  };
</script>

<!-- Bloc qui défile : atteignable au clavier pour le faire défiler (WCAG 2.1.1). -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<pre
  class={["text", viewOnly && "guarded"]}
  dir="auto"
  translate="no"
  aria-label={label}
  tabindex="0"
  data-guarded={viewOnly ? "" : undefined}
  oncopy={block}
  oncut={block}
  ondragstart={block}
  oncontextmenu={block}>{text}</pre>

<style>
  .text {
    margin: 0;
    padding: var(--sp-4);
    max-height: 60vh;
    overflow: auto;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font-family: var(--font-sans);
    font-size: var(--fs-body);
    line-height: var(--lh-body);
    color: var(--text);
    background: var(--surface-1);
    border: 1px solid var(--hair-2);
    border-radius: var(--r-lg);
    /* Pleine largeur de lecture (72 signes au plus), calée en haut : plus de petite bulle
       perdue au milieu de la visionneuse. */
    box-sizing: border-box;
    width: min(100%, 72ch);
    max-width: 72ch;
    align-self: start;
  }
  .text:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  .guarded {
    -webkit-touch-callout: none;
    -webkit-user-select: none;
    user-select: none;
  }
</style>
