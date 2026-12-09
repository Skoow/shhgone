<script lang="ts" generics="T extends string | number">
  /** disabled : option visible mais impossible (durée d'une autre offre) ; note : courte mention
   *  sous l'intitulé (« Plus », « Pro »). */
  type Option = { value: T; label: string; disabled?: boolean; note?: string };
  type Props = {
    /** Nom accessible du groupe (« Durée »). */
    label: string;
    options: readonly Option[];
    value: T;
    /** Grille de N colonnes (passe à la ligne) au lieu d'une rangée unique. */
    columns?: number;
  };
  let { label, options, value = $bindable(), columns }: Props = $props();

  // Vrais boutons radio natifs : flèches, tabulation unique sur le groupe et lecteurs d'écran
  // viennent du navigateur ; role="radiogroup" nomme le groupe.
  const group = $props.id();
</script>

<div class={["seg", { grid: !!columns }]} role="radiogroup" aria-label={label} style:--cols={columns}>
  {#each options as o (o.value)}
    <label class="opt">
      <input type="radio" class="sr-only" name={group} value={o.value} bind:group={value} disabled={o.disabled} />
      <span class="face num">{o.label}{#if o.note}<span class="note">{o.note}</span>{/if}</span>
    </label>
  {/each}
</div>

<style>
  .face .note {
    margin-inline-start: var(--sp-1);
    font-size: 0.75em;
    font-weight: 500;
  }
  input:disabled + .face {
    opacity: 0.55;
    cursor: not-allowed;
  }
  .seg {
    display: flex;
    gap: var(--sp-1);
    padding: var(--sp-1);
    border: 1px solid var(--line-strong);
    border-radius: var(--r-md);
    background: var(--surface-1);
  }
  .seg.grid {
    display: grid;
    grid-template-columns: repeat(var(--cols), minmax(0, 1fr));
  }
  .opt {
    flex: 1;
    position: relative;
    display: block;
  }
  .face {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 44px;
    min-width: 44px;
    padding: 0 var(--sp-3);
    border-radius: var(--r-sm);
    color: var(--text-2);
    font-weight: 600;
    cursor: pointer;
    transition:
      background-color var(--dur-instant) var(--ease-out),
      color var(--dur-instant) var(--ease-out);
  }
  input:checked + .face {
    background: var(--accent);
    color: var(--on-accent);
  }
  input:focus-visible + .face {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  @media (hover: hover) {
    input:not(:checked) + .face:hover {
      background: var(--surface-3);
      color: var(--text);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .face {
      transition: none;
    }
  }
  @media (forced-colors: active) {
    input:checked + .face {
      outline: 2px solid Highlight;
      forced-color-adjust: none;
      background: Highlight;
      color: HighlightText;
    }
  }
</style>
