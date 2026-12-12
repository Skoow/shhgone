<script lang="ts">
  // Fenêtre « Vérifier le chiffrement » (décision du propriétaire du 12 décembre) : un seul code,
  // le même chez tous les membres ; on le compare de vive voix et on peut le marquer comparé.
  import { t } from "../../i18n/i18n.svelte";
  import * as S from "../../salon/salon.svelte";
  import { Check } from "../../ui/Icon";

  const vue = S.vue;
  const code = $derived.by(() => (void vue.rev, S.code()));
  const verifie = $derived.by(() => (void vue.rev, S.verifie()));
</script>

<div class="chiffrement" data-chiffrement>
  <p class="info-note" data-codes-note>{t("salon.code.comparer")}</p>
  {#if code}
    <div class="code">
      <span class="chiffres num" translate="no" data-code-salon>{code}</span>
      <button type="button" class="marque" aria-pressed={verifie} onclick={() => S.verifier(!verifie)}>
        {#if verifie}<Check size={14} strokeWidth={2.5} aria-hidden="true" />{t("salon.code.verifie")}{:else}{t("salon.code.marquer")}{/if}
      </button>
    </div>
  {/if}
</div>

<style>
  .chiffrement {
    display: grid;
    gap: var(--sp-3);
  }
  .code {
    display: grid;
    justify-items: center;
    gap: 2px;
    padding: var(--sp-3);
    border-radius: 12px;
    background: rgb(var(--fg-rgb) / 0.03);
    box-shadow: inset 0 0 0 1px var(--hair);
    text-align: center;
  }
  .chiffres {
    font-family: var(--font-mono, monospace);
    font-variant-numeric: tabular-nums;
    letter-spacing: 0.06em;
    font-size: 1.25rem;
  }
  .marque {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 44px;
    padding: 0 var(--sp-2);
    border: 0;
    background: transparent;
    color: var(--text-2);
    font: inherit;
    font-size: 0.8125rem;
    text-decoration: underline;
    cursor: pointer;
  }
  .marque[aria-pressed="true"] {
    color: var(--accent-text);
    text-decoration: none;
    font-weight: 600;
  }
  .marque:focus-visible {
    outline: 2px solid var(--accent-text);
    border-radius: 8px;
  }
</style>
