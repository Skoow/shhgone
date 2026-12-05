<script lang="ts">
  // Lien « English / Français » (décision du propriétaire du 6 décembre, campagne d'essais, n° 16) :
  // visible sur toutes les pages (pied de page, menu du téléphone). Il nomme l'autre langue dans
  // cette langue. Le choix est gardé sur l'appareil (le seul mot « fr » ou « en »,
  // app/preferences.ts) et vaut pour toute la visite. Page bilingue : vrai lien vers sa version
  // dans l'autre langue (hreflang) ; ailleurs, bouton : la langue change sur place (jamais de « # »
  // dans l'adresse, réservé aux clés).
  import { BILINGUE, cheminEn, langueDuChemin } from "../app/langues";
  import { choisirLangue, getLang } from "../i18n/i18n.svelte";
  import type { Lang } from "../i18n/format";

  let { disabled = false, large = false }: { disabled?: boolean; large?: boolean } = $props();
  const autre = $derived<Lang>(getLang() === "fr" ? "en" : "fr");
  const NOMS: Record<Lang, string> = { fr: "Français", en: "English" };
  const cible = $derived.by(() => {
    if (typeof location === "undefined") return null;
    const b = import.meta.env.BASE_URL.replace(/\/$/, "");
    const p = b !== "" && location.pathname.startsWith(b) ? location.pathname.slice(b.length) || "/" : location.pathname;
    const page = BILINGUE ? langueDuChemin(p) : null;
    return page ? b + cheminEn(autre, page.chemin) : null;
  });
  function choisir(e: MouseEvent) {
    e.preventDefault();
    if (disabled) return;
    void choisirLangue(autre);
  }
</script>

{#if cible}
  <a class={["langue", { large }]} href={cible} lang={autre} hreflang={autre} aria-disabled={disabled ? "true" : undefined} data-langue-lien onclick={choisir}>{NOMS[autre]}</a>
{:else}
  <button type="button" class={["langue", { large }]} lang={autre} aria-disabled={disabled ? "true" : undefined} data-langue-lien onclick={choisir}>{NOMS[autre]}</button>
{/if}

<style>
  .langue {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    padding: 0 4px;
    border: 0;
    background: none;
    color: var(--text-2);
    font: inherit;
    font-size: var(--fs-small);
    text-decoration: underline;
    text-underline-offset: 3px;
    cursor: pointer;
  }
  .langue.large {
    padding: 0 var(--sp-4);
    color: var(--text);
    font-size: 0.9375rem;
    font-weight: 560;
  }
  @media (hover: hover) {
    .langue:hover {
      color: var(--text);
    }
  }
  .langue:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .langue[aria-disabled="true"] {
    cursor: default;
    opacity: 0.6;
  }
</style>
