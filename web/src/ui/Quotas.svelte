<script lang="ts">
  // Barres de quota (9 décembre ; données : ui/quotas.ts). Deux styles du propriétaire :
  // - « ligne » (style A) : libellé et valeur sur une ligne, barre fine de 8 px dessous (page
  //   d'envoi, création d'un salon) ;
  // - « tableau » (style C) : une ligne par quota, libellé | barre de 6 px | valeur (« Mes capacités »).
  // Barre : role="progressbar" nommée par son libellé, valeur = utilisé, aria-valuetext = la phrase
  // affichée. Usage inconnu : la limite seule, sans barre. 100 % : « Limite atteinte » et lien vers
  // les offres. Largeur du remplissage par la propriété CSS (style:), jamais d'attribut style écrit
  // dans le HTML (CSP).
  import { followLink, href } from "../app/router.svelte";
  import { t } from "../i18n/i18n.svelte";
  import type { Quota } from "./quotas";

  let { quotas, forme = "ligne", newTab = false }: { quotas: readonly Quota[]; forme?: "ligne" | "tableau"; newTab?: boolean } = $props();
  const uid = $props.id();
  const pct = (q: Quota) => (q.utilise === null || q.max <= 0 ? 0 : Math.min(100, Math.max(0, (q.utilise / q.max) * 100)));
</script>

{#snippet barre(q: Quota)}
  {#if q.utilise !== null}
    <span
      class="barre"
      role="progressbar"
      aria-labelledby="{uid}-{q.id}"
      aria-valuemin="0"
      aria-valuemax={q.max}
      aria-valuenow={Math.min(q.utilise, q.max)}
      aria-valuetext={q.valeur}
    ><span class="plein" style:inline-size="{pct(q)}%"></span></span>
  {/if}
{/snippet}

{#snippet atteinte(q: Quota)}
  {#if q.niveau === "atteint"}
    <p class="atteinte" data-quota-atteinte>
      <b>{t("quota.atteinte")}</b> ·
      {#if newTab}
        <a href={href("/pricing")} target="_blank" rel="noopener">{t("offers.strip.more")}<span class="sr-only"> {t("offers.strip.newTab")}</span></a>
      {:else}
        <a href={href("/pricing")} onclick={(e) => followLink(e, "/pricing")}>{t("offers.strip.more")}</a>
      {/if}
    </p>
  {/if}
{/snippet}

{#if forme === "ligne"}
  <div class="ligne">
    {#each quotas as q (q.id)}
      <div class="q" data-quota={q.id} data-niveau={q.niveau ?? "inconnu"}>
        <p class="tete"><span class="lib" id="{uid}-{q.id}">{q.lib}</span> <span class="val num" data-quota-val>{q.valeur}</span></p>
        {@render barre(q)}
        {#if q.niveau === "atteint"}{@render atteinte(q)}{:else if q.detail}<p class="det">{q.detail}</p>{/if}
      </div>
    {/each}
  </div>
{:else}
  <ul class="tableau">
    {#each quotas as q (q.id)}
      <li class="q" data-quota={q.id} data-niveau={q.niveau ?? "inconnu"}>
        <span class="lib" id="{uid}-{q.id}">{q.lib}</span>
        <span class="zone">{@render barre(q)}</span>
        <span class="val num" data-quota-val>{q.valeur}</span>
        {#if q.niveau === "atteint"}<span class="sous">{@render atteinte(q)}</span>{:else if q.detail}<span class="sous det">{q.detail}</span>{/if}
      </li>
    {/each}
  </ul>
{/if}

<style>
  .ligne {
    display: grid;
    gap: var(--sp-3);
    min-width: 0;
  }
  .tete {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0 var(--sp-2);
    margin: 0 0 6px;
    font-size: var(--fs-small);
    line-height: var(--lh-small);
  }
  .lib {
    color: var(--text-2);
  }
  .val {
    color: var(--text);
    font-weight: 600;
  }
  .barre {
    display: block;
    block-size: 8px;
    border-radius: var(--r-pill);
    background: rgb(var(--fg-rgb) / 0.08);
    box-shadow: inset 0 0 0 1px var(--hair);
    overflow: hidden;
  }
  .plein {
    display: block;
    block-size: 100%;
    min-inline-size: 0;
    border-radius: inherit;
    background: var(--accent);
  }
  [data-niveau="proche"] .plein {
    background: var(--warn);
  }
  [data-niveau="atteint"] .plein {
    background: var(--danger);
  }
  .det,
  .atteinte {
    margin: 4px 0 0;
    color: var(--text-3);
    font-size: var(--fs-micro);
    line-height: var(--lh-small);
  }
  .atteinte {
    color: var(--danger);
  }
  .atteinte a {
    color: var(--accent-text);
    font-weight: 600;
  }
  /* Style C : tableau compact, barres de 6 px. */
  .tableau {
    display: grid;
    gap: var(--sp-3);
    margin: 0;
    padding: 0;
    list-style: none;
    max-width: 34rem;
  }
  .tableau .q {
    display: grid;
    grid-template-columns: minmax(0, 11rem) minmax(3rem, 1fr) auto;
    align-items: center;
    gap: 2px var(--sp-3);
    font-size: var(--fs-small);
    line-height: var(--lh-small);
  }
  .tableau .barre {
    block-size: 6px;
  }
  .tableau .sous {
    grid-column: 1 / -1;
  }
  .tableau .sous .atteinte,
  .tableau .sous.det {
    margin: 0;
  }
  .tableau .sous.det {
    color: var(--text-3);
    font-size: var(--fs-micro);
  }
  /* Téléphone étroit : libellé et valeur sur une ligne, barre dessous. */
  @media (max-width: 420px) {
    .tableau .q {
      grid-template-columns: minmax(0, 1fr) auto;
    }
    .tableau .lib {
      grid-row: 1;
    }
    .tableau .val {
      grid-row: 1;
      grid-column: 2;
    }
    .tableau .zone {
      grid-row: 2;
      grid-column: 1 / -1;
    }
    .tableau .sous {
      grid-row: 3;
    }
  }
  @media (forced-colors: active) {
    .barre {
      border: 1px solid CanvasText;
    }
    .plein {
      background: Highlight;
    }
  }
</style>
