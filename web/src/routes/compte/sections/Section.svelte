<script lang="ts">
  // Une section des paramètres (conception compte §21.15.4) : <section aria-labelledby>, titre
  // --fs-h3, lignes de 56 px (libellé, valeur ou interrupteur, action). Styles communs des
  // sections (.ligne, .val, .note, .form, .raison) donnés ici une fois.
  import type { Snippet } from "svelte";

  type Props = { id: string; titre: string; children: Snippet };
  let { id, titre, children }: Props = $props();
</script>

<section class="sec" aria-labelledby={id}>
  <!-- Titre repris en haut de l'écran au défilement sur téléphone (data-large-title, AppShell). -->
  <h2 {id} tabindex="-1" data-large-title>{titre}</h2>
  {@render children()}
</section>

<style>
  .sec {
    display: grid;
    gap: var(--sp-3);
    min-width: 0;
    padding-block: var(--sp-4);
    border-top: 1px solid var(--hair);
  }
  h2 {
    margin: 0 0 var(--sp-1);
    scroll-margin-top: calc(64px + var(--sp-5));
    font-size: var(--fs-h3);
    font-weight: 700;
    line-height: 1.25;
  }
  h2:focus {
    outline: none;
  }
  .sec :global(.ligne) {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: var(--sp-2) var(--sp-3);
    min-height: 56px;
  }
  /* Groupe de réglages (point D du 9 décembre) : une carte, une ligne par réglage, séparées par
     un filet ; libellé à gauche, valeur ou action à droite. */
  .sec :global(.groupe) {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
    border-radius: var(--r-lg);
    background: var(--surface-1);
    box-shadow: inset 0 0 0 1px var(--hair);
  }
  .sec :global(.groupe > *) {
    padding: var(--sp-2) var(--sp-4);
  }
  .sec :global(.groupe > * + *) {
    border-top: 1px solid var(--hair);
  }
  /* Explication repliée (point D) : une ligne discrète, le texte s'ouvre au toucher. */
  .sec :global(details.plus > summary) {
    width: fit-content;
    min-height: 44px;
    display: flex;
    align-items: center;
    color: var(--text-2);
    font-size: var(--fs-small);
    cursor: pointer;
  }
  .sec :global(details.plus > p) {
    margin: 0;
  }
  .sec :global(.ligne > .lib) {
    display: grid;
    gap: 2px;
    min-width: 0;
    flex: 1 1 12rem;
  }
  .sec :global(.val),
  .sec :global(.note),
  .sec :global(.raison) {
    margin: 0;
    font-size: var(--fs-small);
    line-height: var(--lh-small);
    color: var(--text-2);
  }
  .sec :global(.raison) {
    color: var(--warn);
  }
  .sec :global(.form) {
    display: grid;
    gap: var(--sp-4);
    min-width: 0;
    padding: var(--sp-4);
    border-radius: var(--r-lg);
    background: var(--surface-1);
    box-shadow: inset 0 0 0 1px var(--hair);
  }
  .sec :global(.actions) {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-3);
  }
  .sec :global(.ok) {
    margin: 0;
    color: var(--accent-text);
    font-weight: 560;
  }
  .sec :global(.err) {
    margin: 0;
    color: var(--danger);
  }
</style>
