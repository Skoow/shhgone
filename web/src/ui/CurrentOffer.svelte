<script lang="ts">
  // Page d'envoi : un petit cadre qui dit la formule de CE partage (28 novembre : l'offre
  // réellement utilisée, Gratuit, Plus ou Pro, plus « Gratuit » en dur) et ses limites, lues dans
  // les constantes (limitesDe) ; « Voir les offres » mène à /pricing. Remplace la bande
  // Gratuit / Plus / Pro et sa feuille « Bientôt disponible ». `newTab` : la liste en cours serait
  // perdue en quittant la page, la page des offres s'ouvre alors dans un nouvel onglet.
  import { followLink, href } from "../app/router.svelte";
  import { formatBytes, formatTtlHours } from "../i18n/format";
  import { getLang, t } from "../i18n/i18n.svelte";
  import { limitesDe, type Formule } from "../limits";
  import { ArrowRight } from "./Icon";
  import Quotas from "./Quotas.svelte";
  import type { Quota } from "./quotas";

  // `quotas` (page d'envoi) : barres fines de ce qui est utilisé (style A, 9 décembre ; remplacent
  // le petit cadran de D42-89), sous la formule ; absentes ailleurs.
  // `fin` (ordinateur, sous « Chiffrer et envoyer ») : une seule ligne, sans cadre (12 décembre).
  let { newTab = false, formule = "free", quotas = [], fin = false, cadre = false }: { newTab?: boolean; formule?: Formule; quotas?: readonly Quota[]; fin?: boolean; cadre?: boolean } = $props();
  const lang = $derived(getLang());
  const lim = $derived(limitesDe(formule));
  const limits = $derived([t("offers.card.perShare", { size: formatBytes(lim.contentMax, lang) }), formatTtlHours(Math.max(...lim.ttlHours), lang), t("options.opens.count", { n: lim.maxOpens })]);
  const nom = $derived(formule === "free" ? t("offers.free") : t(formule === "pro" ? "paid.badge.pro" : "paid.badge.plus"));
  const uid = $props.id();
  const proches = $derived(quotas.filter((q) => q.niveau === "proche" || q.niveau === "atteint"));
</script>

<div class={["boite", { fin }]}>
<section class={["cur", { fin, cadre }]} aria-labelledby="{uid}-t" data-current-offer>
  <p class="nm" id="{uid}-t"><span class="k">{t("offers.current")}</span> <b>{nom}</b></p>
  <p class="lim num">{limits.join(" · ")}</p>
  {#if newTab}
    <a class="more" href={href("/pricing")} target="_blank" rel="noopener" data-offer-link>{t("offers.strip.more")}<span class="sr-only"> {t("offers.strip.newTab")}</span><ArrowRight size={15} strokeWidth={2} aria-hidden="true" /></a>
  {:else}
    <a class="more" href={href("/pricing")} onclick={(e) => followLink(e, "/pricing")} data-offer-link>{t("offers.strip.more")}<ArrowRight size={15} strokeWidth={2} aria-hidden="true" /></a>
  {/if}
  <!-- Envois du jour seulement près de la limite (décision du propriétaire du 12 décembre : le
       compte les montre toujours ; ici, « 2 Go » à côté de « 0 Go sur 4 Go » paraissait illogique). -->
  {#if proches.length}<div class="qs" data-envoi-quotas><Quotas quotas={proches} {newTab} /></div>{/if}
</section>
</div>

<style>
  /* Conteneur : la carte se règle sur sa propre largeur (colonne étroite de la page d'envoi à
     1180–1400 px, ou téléphone), pas sur celle de l'écran. */
  .boite {
    container-type: inline-size;
    min-width: 0;
  }
  .cur {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 2px var(--sp-3);
    min-width: 0;
    padding: 10px 14px;
    border-radius: 14px;
    background: rgb(var(--fg-rgb) / 0.03);
    box-shadow: inset 0 0 0 1px var(--hair);
  }
  .nm,
  .lim {
    margin: 0;
    min-width: 0;
  }
  .nm {
    font-size: var(--fs-small);
  }
  .k {
    color: var(--text-2);
  }
  .lim {
    grid-column: 1;
    color: var(--text-3);
    font-size: var(--fs-micro);
    overflow-wrap: anywhere;
  }
  .more {
    grid-column: 2;
    grid-row: 1 / span 2;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 44px;
    padding-inline: 4px;
    border-radius: 8px;
    color: var(--accent-text);
    font-size: var(--fs-small);
    font-weight: 600;
    text-decoration: none;
  }
  .more:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  .qs {
    grid-column: 1 / -1;
    margin-top: var(--sp-2);
    min-width: 0;
  }
  /* Carte étroite (moins de 320 px) : « Voir les offres » passe sous le texte au lieu d'écraser
     les limites en une colonne d'un mot par ligne (audit d'affichage du 5 décembre, 1280 px). */
  @container (max-width: 320px) {
    .more {
      grid-column: 1 / -1;
      grid-row: auto;
      justify-self: start;
      /* Cible d'appui gardée à 44 px (min-height de .more), même passée sous le texte. */
    }
  }
  @media (forced-colors: active) {
    .cur {
      border: 1px solid CanvasText;
    }
  }
  /* En ligne : la largeur vient du texte (inline-size la ramènerait à zéro dans une colonne auto). */
  .boite.fin {
    container-type: normal;
  }
  .cur.fin {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: baseline;
    gap: 2px 8px;
    padding: 0;
    background: none;
    box-shadow: none;
    text-align: center;
    font-size: var(--fs-micro, 0.75rem);
  }
  .cur.fin .k {
    display: none;
  }
  .cur.fin :is(.nm, .lim, .more) {
    font-size: inherit;
  }
  /* En ligne dans son cadre (en-tête de la page d'envoi, ordinateur, 12 décembre). */
  .cur.fin.cadre {
    padding: 6px 12px;
    border-radius: 10px;
    background: rgb(var(--fg-rgb) / 0.03);
    box-shadow: inset 0 0 0 1px var(--hair);
  }
</style>
