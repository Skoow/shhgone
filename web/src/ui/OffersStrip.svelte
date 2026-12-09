<script lang="ts">
  // Bloc compact des offres de la page d'envoi (remplace
  // la ligne « Plus de place et de durée avec Plus et Pro, bientôt ») : Gratuit, Plus, Pro, avec
  // trois limites chacun, lues dans les constantes (CONTENT_MAX, PAID…), jamais écrites dans les
  // textes ; « bientôt » et un lien vers /pricing. Rien n'est en vente : ni prix, ni bouton
  // d'achat, ni adresse demandée (D41-16). Plus et Pro ouvrent leur feuille d'information sur
  // place (`onpaid`, la liste reste). `newTab` : la liste en cours serait perdue en quittant la
  // page, la page des offres s'ouvre alors dans un nouvel onglet.
  // `cards` (accueil) : trois grandes cartes, chacune un lien vers
  // /pricing (« → ») ; le titre est celui de la section de l'accueil.
  // Cartes de l'accueil : le prix prévu (« bientôt »,
  // lu dans PAID) et le comparatif à 5 lignes (D42-104 : volume, taille par partage, durée d'un
  // partage, salons créés par jour, appels), puis une phrase « Pour tous » sous les cartes.
  // MODIFIE D41-16 (« ni prix » hors de /pricing) : toujours rien en
  // vente, ni bouton d'achat ni adresse demandée ; le prix est dit « prévu » et « bientôt ».
  import { followLink, href } from "../app/router.svelte";
  import { formatBytes, formatDuration } from "../i18n/format";
  import { getLang, t } from "../i18n/i18n.svelte";
  import { APPEL_GRATUIT_MIN, CONTENT_MAX, GO_PAR_JOUR, MAX_ITEMS, MAX_OPENS, PAID, PIECES_PAR_SALON_GO, PIECES_SALONS_GO, SALONS, TTL_MAX_HOURS, type PaidTier } from "../limits";
  import { reveal } from "./attach";
  import { ArrowRight, ChevronRight } from "./Icon";

  let { newTab = false, onpaid, cards = false }: { newTab?: boolean; onpaid?: (tier: PaidTier) => void; cards?: boolean } = $props();
  type Tier = "free" | PaidTier;
  const TIERS: readonly Tier[] = ["free", "plus", "pro"];
  const lang = $derived(getLang());
  const name = (x: Tier) => (x === "free" ? t("offers.free") : t(`paid.badge.${x}`));
  const lines = (x: Tier) => [
    formatBytes(x === "free" ? CONTENT_MAX : PAID[x].bytes, lang),
    x === "free" ? formatDuration(TTL_MAX_HOURS * 3600, lang) : t("paid.days", { n: Math.max(...PAID[x].ttlDays) }),
  ];
  const uid = $props.id();
  const dureeSalon = (h: number) => (h > 24 ? t("paid.days", { n: h / 24 }) : formatDuration(h * 3600, lang));
  const eur = (v: number) => new Intl.NumberFormat(lang, { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(v);
  /** Carte de l'accueil : chaque chiffre avec son intitulé (D42-104 : comparatif à 5 lignes, le prix
   *  en tête de carte ; mêmes lignes que la page Offres). */
  const details = (x: Tier) => [
    { k: t("offers.card.size"), v: lines(x)[0]! },
    { k: t("offers.card.ttl"), v: lines(x)[1]! },
    // Volume : Go par jour (gratuit, D42-104), Go par mois (offres payantes, D42-81).
    { k: t("offers.cmp.shares"), v: x === "free" ? t("offers.cmp.perDay", { n: GO_PAR_JOUR }) : t("offers.cmp.perPeriodDay", { n: PAID[x].goMois, j: PAID[x].goMois / 10 }) },
    // D42-109 (8 décembre) : salons créés par jour (Gratuit 1 ; Plus et Pro sans limite d'offre).
    { k: t("offers.cmp.salons"), v: SALONS[x].parJour > 0 ? t("offers.cmp.salons.free") : t("offers.cmp.illimite") },
    // Décision du propriétaire du 6 décembre : 24 h, 3 jours (Plus), 7 jours (Pro).
    { k: t("offers.cmp.salonDuree"), v: dureeSalon(SALONS[x].heures) },
  ];
</script>

{#if cards}
  <ul class="tiers big" data-offer-cards>
    {#each TIERS as x, i (x)}
      <li data-offer={x} class="rv" style:--i="{i * 70}ms" {@attach reveal}>
        <a class="tier {x}" href={href("/pricing")} onclick={(e) => followLink(e, "/pricing")}>
          <span class="nm">
            <span class="tn">{name(x)}</span>
            <span class={["tag", { soon: x !== "free" }]}>{x === "free" ? t("offers.strip.now") : t("foot.soon")}</span>
          </span>
          <span class="pr num" data-price>
            {#if x === "free"}
              <span class="pv" data-prix-gratuit>{eur(0)}</span>{" "}<span class="pu">{t("offers.card.free")}</span>
            {:else}
              <span class="pv">{eur(PAID[x].month)}</span>{" "}<span class="pu">{t("offers.card.month")}</span>{" "}
              <span class="py">{t("offers.card.year", { price: eur(PAID[x].year) })}</span>
            {/if}
          </span>
          <span class="dt num" data-details>
            {#each details(x) as d (d.k)}<span class="dr"><span class="dk">{d.k}</span>{" "}<span class="dv">{d.v}</span></span>{/each}
            <!-- Appels des salons : « 2 min » en gratuit, « Illimité » avec Plus et Pro (8 décembre). -->
            <span class="dr" data-calls={x}><span class="dk">{t("offers.cmp.calls")}</span>{" "}<span class={["dv", { no: x === "free" }]}>{x === "free" ? t("offers.cmp.callsFree", { min: APPEL_GRATUIT_MIN }) : t("offers.cmp.illimite")}</span></span>
          </span>
          <!-- Plus de flèche ronde : un bouton texte en bas
               de la carte ; toute la carte reste le lien. -->
          <!-- Gratuit : pas de « Voir l'offre », c'est l'offre en cours. -->
          {#if x !== "free"}<span class="go">{t("offers.card.cta")}<ChevronRight size={16} strokeWidth={2.2} aria-hidden="true" /></span>{/if}
        </a>
      </li>
    {/each}
  </ul>
  <!-- Ce qui ne change pas d'une offre à l'autre (D42-104) : dit une fois, sous les cartes. -->
  <p class="all info-note" data-offers-all>{t("offers.cmp.all", { opens: MAX_OPENS, items: MAX_ITEMS, places: SALONS.free.places })}</p>
  <!-- Espace des fichiers envoyés dans les salons par offre (messages et vocaux sans limite) (décision du propriétaire du
       6 décembre) : une phrase, pas une sixième ligne (D42-104). -->
  <p class="all pc" data-offers-pieces>{t("offers.cmp.pieces", { ...PIECES_SALONS_GO, salon: PIECES_PAR_SALON_GO })}</p>
{:else}
<section class="strip" aria-labelledby="{uid}-t" data-offer-strip>
  <div class="hd">
    <h3 class="t" id="{uid}-t">{t("offers.strip.title")}</h3>
    {#if newTab}
      <a class="more" href={href("/pricing")} target="_blank" rel="noopener" data-offer-link>{t("offers.strip.more")}<span class="sr-only"> {t("offers.strip.newTab")}</span><ArrowRight size={15} strokeWidth={2} aria-hidden="true" /></a>
    {:else}
      <a class="more" href={href("/pricing")} onclick={(e) => followLink(e, "/pricing")} data-offer-link>{t("offers.strip.more")}<ArrowRight size={15} strokeWidth={2} aria-hidden="true" /></a>
    {/if}
  </div>
  <ul class="tiers">
    {#each TIERS as x (x)}
      <li data-offer={x}>
        {#snippet body()}
          <span class="nm">
            <span class="tn">{name(x)}</span>
            <span class={["tag", { soon: x !== "free" }]}>{x === "free" ? t("offers.strip.now") : t("foot.soon")}</span>
          </span>
          <span class="lim num">
            {#each lines(x) as l, i (i)}<span class="l">{l}</span>{/each}
          </span>
        {/snippet}
        {#if x === "free" || !onpaid}
          <div class="tier {x}">{@render body()}</div>
        {:else}
          {@const tier = x}
          <button type="button" class="tier {x}" aria-haspopup="dialog" onclick={() => onpaid(tier)}>{@render body()}</button>
        {/if}
      </li>
    {/each}
  </ul>
</section>
{/if}

<style>
  .strip {
    display: grid;
    gap: 8px;
    min-width: 0;
    container-type: inline-size;
  }
  .hd {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-3);
  }
  .t {
    margin: 0;
    color: var(--text-2);
    font-size: var(--fs-small);
    font-weight: 600;
  }
  /* Lien sans soulignement de travers : texte d'accent et flèche, cible de 44 px (marges négatives). */
  .more {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 44px;
    margin-block: -12px;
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
  @media (hover: hover) {
    .more:hover {
      text-decoration: underline;
      text-underline-offset: 0.2em;
    }
  }
  .tiers {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }
  .tiers > li {
    display: grid;
    min-width: 0;
  }
  .tier {
    display: grid;
    align-content: start;
    gap: 4px;
    min-width: 0;
    min-height: 44px;
    margin: 0;
    padding: 8px 10px 9px;
    border: 0;
    border-radius: 12px;
    background: rgb(var(--fg-rgb) / 0.03);
    box-shadow: inset 0 0 0 1px var(--hair);
    color: var(--text);
    font: inherit;
    text-align: start;
  }
  button.tier {
    cursor: pointer;
    touch-action: manipulation;
    -webkit-tap-highlight-color: transparent;
    transition: transform var(--dur-press) var(--ease-out);
  }
  button.tier:active {
    transform: scale(0.98);
  }
  button.tier:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  @media (hover: hover) {
    button.tier:hover {
      filter: brightness(1.15);
    }
  }
  .tier.plus {
    background: var(--plus-tint);
    box-shadow: inset 0 0 0 1px var(--plus-line);
  }
  .tier.pro {
    background: var(--pro-tint);
    box-shadow: inset 0 0 0 1px var(--pro-line);
  }
  .nm {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 6px;
    margin: 0;
  }
  .tn {
    font-weight: 700;
  }
  .plus .tn {
    color: var(--plus);
  }
  .pro .tn {
    color: var(--pro);
  }
  .tag {
    color: var(--text-3);
    font-size: var(--fs-micro);
  }
  .tag.soon {
    color: var(--text-2);
  }
  .lim {
    display: grid;
    gap: 1px;
    color: var(--text-2);
    font-size: var(--fs-micro);
    line-height: 1.35;
  }
  .l {
    overflow-wrap: anywhere;
  }
  .l:first-child {
    color: var(--text);
    font-size: var(--fs-small);
    font-weight: 600;
  }
  /* Colonne étroite (ordinateur, au-dessus de l'envoi) : une formule par rangée, nom à gauche,
     limites sur une ligne. */
  /* Bande compacte seulement : les grandes cartes de l'accueil (.big) gardent leur mise en page
     (à 320 px et texte à 200 %, ces règles les faisaient déborder). */
  @container (max-width: 330px) {
    .strip .tiers {
      grid-template-columns: minmax(0, 1fr);
      gap: 6px;
    }
    .strip .tier {
      grid-template-columns: auto minmax(0, 1fr);
      align-items: baseline;
      column-gap: 10px;
      padding: 7px 10px;
    }
    .strip .nm {
      flex-direction: column;
      gap: 0;
    }
    .strip .lim {
      display: flex;
      flex-wrap: wrap;
      gap: 0 8px;
      justify-content: flex-end;
      text-align: end;
    }
    .strip .l:first-child {
      font-size: var(--fs-micro);
    }
  }
  /* Accueil : trois grandes cartes, nom et « bientôt » en haut, limites, flèche qui avance au survol. */
  .big {
    gap: var(--sp-4);
  }
  .big .tier {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: var(--sp-4);
    min-height: 180px;
    padding: 22px 22px 20px;
    border-radius: 20px;
    /* Gratuit : fond gris neutre (demande du 4 décembre) ; Plus et Pro gardent leur bleu. */
    background: var(--tier-bg);
    box-shadow: inset 0 0 0 1px rgb(var(--fg-rgb) / 0.14);
    text-decoration: none;
    transition:
      transform 420ms var(--ease-settle),
      box-shadow var(--dur-base) var(--ease-out);
  }
  .big .tier.plus {
    background: var(--tier-plus-bg);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--plus-line) 45%, transparent);
  }
  .big .tier.pro {
    background: var(--tier-pro-bg);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--pro-line) 55%, transparent);
  }
  /* Nom et prix centrés, comme sur la page Offres. */
  .big .nm,
  .big .pr {
    justify-content: center;
    text-align: center;
  }
  .big .tn {
    font-size: 1.375rem;
    letter-spacing: -0.015em;
  }
  .big .tag {
    padding: 1px 8px;
    border-radius: var(--r-pill);
    background: rgb(var(--fg-rgb) / 0.06);
    font-size: 0.75rem;
  }
  /* Prix prévu : montant en grand, unité à côté, prix à l'année dessous. */
  .pr {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 6px;
  }
  .pv {
    font-size: 1.75rem;
    font-weight: 680;
    letter-spacing: -0.02em;
    color: var(--text);
  }
  .pu {
    color: var(--text-2);
    font-size: var(--fs-small);
  }
  .py {
    flex-basis: 100%;
    color: var(--text-3);
    font-size: var(--fs-micro);
  }
  .all {
    margin: var(--sp-3) 0 0;
    color: var(--text-2);
    font-size: var(--fs-small);
    text-align: center;
  }
  .all.pc {
    margin-block-start: var(--sp-1);
  }
  /* Détail : intitulé à gauche, valeur à droite, filet entre les lignes. */
  .dt {
    display: grid;
    font-size: var(--fs-small);
  }
  .dr {
    display: flex;
    /* « bientôt (pas encore disponible) » : passe à la ligne plutôt que déborder. */
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0 var(--sp-3);
    padding-block: 7px;
    border-block-start: 1px solid rgb(var(--fg-rgb) / 0.07);
  }
  .dk {
    color: var(--text-2);
  }
  .dv {
    color: var(--text);
    font-weight: 600;
    text-align: end;
  }
  .dv.no {
    color: var(--text-3);
    font-weight: 500;
  }
  /* « Voir l'offre › » en bas de la carte, sur toute sa largeur. */
  .go {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    min-height: 44px;
    margin-block-start: auto;
    border-radius: 12px;
    background: rgb(var(--fg-rgb) / 0.06);
    box-shadow: inset 0 0 0 1px rgb(var(--fg-rgb) / 0.08);
    color: var(--text);
    font-size: var(--fs-small);
    font-weight: 600;
    transition: background var(--dur-fast) var(--ease-out);
  }
  .big .tier.plus .go {
    color: var(--plus);
  }
  .big .tier.pro .go {
    color: var(--pro);
  }
  .big .tier:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 3px;
  }
  @media (hover: hover) {
    .big .tier:hover {
      transform: translateY(-3px);
    }
    .big .tier:hover .go {
      background: rgb(var(--fg-rgb) / 0.1);
    }
  }
  @media (max-width: 759px) {
    .big {
      grid-template-columns: minmax(0, 1fr);
    }
    .big .tier {
      min-height: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .big .tier,
    .go {
      transition: none;
    }
    .big .tier:hover {
      transform: none;
    }
  }
  @media (forced-colors: active) {
    .tier,
    .tier.plus,
    .tier.pro {
      border: 1px solid CanvasText;
    }
  }
  .soon {
    color: var(--text-3);
    font-size: var(--fs-micro);
  }
</style>
