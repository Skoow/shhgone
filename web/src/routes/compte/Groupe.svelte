<script lang="ts">
  // Un groupe de réglages, comme dans l'app : petit titre, puis une carte blanche et ses lignes (Ligne.svelte).
  import type { Snippet } from "svelte";
  import { t } from "../../i18n/i18n.svelte";
  import { Info } from "../../ui/Icon";
  import Tip from "../../ui/Tip.svelte";

  type Props = { id: string; titre: string; info?: string; children: Snippet };
  let { id, titre, info, children }: Props = $props();
</script>

<section aria-labelledby={id}>
  <div class="tete">
    <h2 {id} tabindex="-1">{titre}</h2>
    {#if info}<Tip label={t("account.info", { titre })} tip={info} data-info=""><Info size={20} strokeWidth={1.75} aria-hidden="true" /></Tip>{/if}
  </div>
  <div class="carte">{@render children()}</div>
</section>

<style>
  section {
    display: grid;
    gap: var(--sp-1);
    min-width: 0;
  }
  .tete {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 32px;
    padding-inline: var(--sp-4);
    color: var(--text-2);
  }
  h2 {
    margin: 0;
    font-size: var(--fs-small);
    font-weight: 500;
  }
  h2:focus {
    outline: none;
  }
  .carte {
    border-radius: var(--r-xl);
    background: var(--surface-1);
    overflow: hidden;
  }
  .carte:not(#_) > :global(* + *) {
    border-top: 1px solid var(--hair);
  }
  @media (forced-colors: active) {
    .carte {
      border: 1px solid CanvasText;
    }
  }
</style>
