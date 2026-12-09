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
  import Cadran from "./Cadran.svelte";
  import type { CadranDonnees } from "./capacites";

  // D42-89 : `cadran` (page d'envoi) : petit cadran de ce qui reste (partages du jour ou Go du
  // mois), à gauche du cadre, discret ; absent ailleurs.
  let { newTab = false, formule = "free", cadran = null }: { newTab?: boolean; formule?: Formule; cadran?: CadranDonnees | null } = $props();
  const lang = $derived(getLang());
  const lim = $derived(limitesDe(formule));
  const limits = $derived([formatBytes(lim.contentMax, lang), formatTtlHours(Math.max(...lim.ttlHours), lang), t("options.opens.count", { n: lim.maxOpens })]);
  const nom = $derived(formule === "free" ? t("offers.free") : t(formule === "pro" ? "paid.badge.pro" : "paid.badge.plus"));
  const uid = $props.id();
</script>

<div class="boite">
<section class={["cur", cadran && "avec-cadran"]} aria-labelledby="{uid}-t" data-current-offer>
  {#if cadran}
    <div class="cad" data-envoi-cadran={cadran.id}><Cadran mini id={cadran.id} lib={cadran.lib} reste={cadran.reste} max={cadran.max} texteReste={cadran.texteReste} unite={cadran.unite} details={cadran.details} texte={cadran.texte} /></div>
  {/if}
  <p class="nm" id="{uid}-t"><span class="k">{t("offers.current")}</span> <b>{nom}</b></p>
  <p class="lim num">{limits.join(" · ")}</p>
  {#if cadran}<p class="cl num" aria-hidden="true">{cadran.lib}{#if cadran.details[0]} · {cadran.details[0]}{/if}</p>{/if}
  {#if newTab}
    <a class="more" href={href("/pricing")} target="_blank" rel="noopener" data-offer-link>{t("offers.strip.more")}<span class="sr-only"> {t("offers.strip.newTab")}</span><ArrowRight size={15} strokeWidth={2} aria-hidden="true" /></a>
  {:else}
    <a class="more" href={href("/pricing")} onclick={(e) => followLink(e, "/pricing")} data-offer-link>{t("offers.strip.more")}<ArrowRight size={15} strokeWidth={2} aria-hidden="true" /></a>
  {/if}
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
  /* Avec le cadran (page d'envoi) : disque à gauche, trois lignes, lien à droite. */
  .avec-cadran {
    grid-template-columns: auto minmax(0, 1fr) auto;
    column-gap: var(--sp-2);
    padding-inline: 10px 14px;
  }
  .cad {
    grid-column: 1;
    grid-row: 1 / span 3;
    display: flex;
  }
  .avec-cadran .nm,
  .avec-cadran .lim,
  .cl {
    grid-column: 2;
  }
  .cl {
    margin: 0;
    min-width: 0;
    color: var(--text-2);
    font-size: var(--fs-micro);
    overflow-wrap: anywhere;
  }
  .avec-cadran .more {
    grid-column: 3;
    grid-row: 1 / span 3;
  }
  /* Carte étroite (moins de 320 px) : « Voir les offres » passe sous le texte au lieu d'écraser
     les limites en une colonne d'un mot par ligne (audit d'affichage du 5 décembre, 1280 px). */
  @container (max-width: 320px) {
    .more,
    .avec-cadran .more {
      grid-column: 1 / -1;
      grid-row: auto;
      justify-self: start;
      /* Cible d'appui gardée à 44 px (min-height de .more), même passée sous le texte. */
    }
    .avec-cadran .more {
      grid-column: 2 / -1;
    }
    .cad {
      grid-row: 1 / span 4;
      align-self: start;
    }
  }
  @media (forced-colors: active) {
    .cur {
      border: 1px solid CanvasText;
    }
  }
</style>
