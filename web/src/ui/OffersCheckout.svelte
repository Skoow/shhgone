<script lang="ts">
  // Page Offres (maquette du lot 2 de l'audit de design, demande du propriétaire : « le panneau de
  // prix sur le côté, en haut ») : à gauche, la durée (un mois ou un an), les trois offres (Plus
  // mis en avant ; toute la carte choisit l'offre) et le comparatif aligné sur leurs colonnes (les
  // cartes ne disent que le prix et une ligne-clé, le tableau seul porte le détail) ; à droite, le
  // panneau de paiement collant (récapitulatif, moyen, exécution immédiate, bouton). Téléphone :
  // carrousel des offres, panneau de paiement dessous, tableau qui défile en largeur (première
  // colonne fixe). Plus de questions fréquentes (retirées le 25 novembre). Chiffres lus dans PAID et limits.ts.
  //
  // Paiement (conception du paiement ; D42-44 : paiement unique en cryptomonnaie seulement, un
  // achat = une période, rien n'est reconduit) : le bouton n'est actif que si CE serveur propose
  // ce moyen (GET /api/payment ; démo, serveur sans paiement : inactif, bouton « Bientôt ») et la
  // case d'exécution immédiate cochée (D42-55 ; jamais précochée, §38.1). Le pays de l'acheteur n'est ni demandé
  // ni deviné (D42-45). Au clic : un pass P est tiré et rangé
  // sur l'appareil AVANT la commande, puis la page hébergée du prestataire s'ouvre (redirection,
  // aucun script tiers ici). Rien n'est payé sur Shhgone.
  //
  // Compte exigé pour acheter (D42-65, décision du propriétaire du 2 décembre) : la commande part
  // avec la session du compte (`compte.commander`, account/session.svelte.ts), et le serveur
  // rattache le pass au compte dès la commande. Cette page vit à deux endroits : « /pricing »
  // (page d'information, sans le module du compte) et « /pricing/buy » (application, `compte`
  // donné par App.svelte). Vente ouverte : sur « /pricing », « Choisir Plus » mène à
  // « /pricing/buy?offer=plus-month » ; là, sans session, à la connexion (« ?next=plus-month »),
  // qui ramène à l'offre choisie. Vente fermée (« Bientôt ») : le choix reste sur place.
  //
  // Preuve anti-robot : la commande porte une preuve de travail ALTCHA
  // (défi lu et calculé dans son Worker dès que le bouton peut servir, comme les pages du compte) ;
  // aucun repli tiers ici (le pass est sur cette page).
  import { untrack } from "svelte";
  import { formatBytes, formatDuration } from "../i18n/format";
  import { getLang, t } from "../i18n/i18n.svelte";
  import { texteDebit } from "./debit-texte";
  import { creationsFermees, texteBandeau } from "../maintenance/etat.svelte";
  import { APPEL_GRATUIT_MIN, CONTENT_MAX, GO_PAR_JOUR, MAX_ITEMS, MAX_OPENS, PAID, PIECES_PAR_SALON_GO, PIECES_SALONS_GO, SALONS, TTL_MAX_HOURS, type PaidTier } from "../limits";
  import { lireOffre, type Demande, type ErreurCommande, type Moyen, type OffreServeur, type Preuve } from "../paiement/api";
  import { garder, idbDuNavigateur, lirePasses, nouvelId, oublier, tirerPass } from "../paiement/pass";
  import { formulesDisponibles } from "../paiement/disponibles";
  import { avecSuite, followLink, href, navigate, type Achat } from "../app/router.svelte";
  import { LimiteDefi, obtenirPreuve, preparerPreuve } from "../paiement/preuve";
  import { Check, Lock, Timer } from "./Icon";

  /** Compte (seulement sur « /pricing/buy », avec __COMPTES__) : session ouverte, et commande avec elle. */
  export type CompteAchat = {
    connecte: () => boolean;
    commander: (pass: Uint8Array<ArrayBuffer>, d: Demande, preuve: Preuve) => Promise<{ url: string } | { erreur: ErreurCommande | "compte" }>;
  };
  type Billing = "month" | "year";
  let { compte, offre = null }: { compte?: CompteAchat; offre?: Achat | null } = $props();
  // Offre venue de « ?offer=… » (« /pricing/buy ») ; sinon un mois, rien de choisi.
  const depart = untrack(() => offre);
  let billing = $state<Billing>(depart?.endsWith("-year") ? "year" : "month");
  let chosen = $state<PaidTier | null>(depart === null ? null : depart.startsWith("pro") ? "pro" : "plus");
  const uid = $props.id();
  const lang = $derived(getLang());
  const eur = (v: number) => new Intl.NumberFormat(lang, { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(v);
  /** Mois offerts par l'an d'une offre (12 mois au prix mensuel, moins le prix annuel), arrondis
   *  vers le bas : jamais plus que la vérité. Dits sur chaque carte, exacts (D42-80 : Plus 2 mois,
   *  Pro 3 mois ; avant, une seule étiquette « jusqu'à 5 mois offerts » sur l'interrupteur). */
  const offerts = (x: PaidTier) => Math.floor((12 * PAID[x].month - PAID[x].year) / PAID[x].month);
  /** Équivalent mensuel de l'achat d'un an, au centime (D42-80 : « soit 12,50 € par mois »). */
  const eurCt = (v: number) => new Intl.NumberFormat(lang, { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
  /** Ligne discrète sous le prix d'un an : l'équivalent mensuel et l'économie sur douze mois. */
  const yearEq = (x: PaidTier) => t("offers.card.yearEq", { price: eurCt(Math.round(PAID[x].year * 100 / 12) / 100), save: eur(12 * PAID[x].month - PAID[x].year) });

  type Tier = "free" | PaidTier;
  const TIERS: readonly Tier[] = ["free", "plus", "pro"];
  const name = (x: Tier) => (x === "free" ? t("offers.free") : t(`paid.badge.${x}`));
  const details = (x: Tier) => [
    { k: t("offers.card.size"), v: formatBytes(x === "free" ? CONTENT_MAX : PAID[x].bytes, lang) },
    { k: t("offers.card.ttl"), v: x === "free" ? formatDuration(TTL_MAX_HOURS * 3600, lang) : t("paid.days", { n: Math.max(...PAID[x].ttlDays) }) },
  ];
  /** Ligne-clé de la carte : « 150 Go par mois · 10 Go par partage · 3 jours » (D42-81 : Go par
   *  mois d'abord ; D42-90 : ouvertures les mêmes pour toutes, dites une fois au comparatif). */
  const key = (x: Tier) => {
    const [size, ttl] = details(x);
    const base = `${t("offers.card.perShare", { size: size!.v })} · ${ttl!.v}`;
    return x === "free" ? base : `${t("offers.cmp.perPeriod", { n: PAID[x].goMois })} · ${base}`;
  };
  // Comparatif à 5 lignes plus le prix (D42-104, décision du propriétaire du 5 décembre) :
  // seulement ce qui change d'une offre à l'autre. Ce qui est le même pour tous (chiffrement de
  // bout en bout, ouvertures, éléments, places et durée des salons) est dit une fois sous le
  // tableau (offers.cmp.all) ; la nouvelle durée d'un salon (Plus, Pro) en petite mention. La
  // durée de capture est la même pour toutes les offres (CAPTURE_MAX_S, D42-104).
  const price = (x: PaidTier) => (billing === "month" ? PAID[x].month : PAID[x].year);
  const per = $derived(billing === "month" ? t("offers.per.month") : t("offers.per.year"));
  type Row = { k: string; v: (x: Tier) => string; calls?: true };
  const rows = $derived<Row[]>([
    // « Gratuit » une seule fois dans la colonne Gratuit (8 décembre) : son nom en tête de carte, « 0 € » ici.
    { k: t("offers.cmp.price"), v: (x: Tier) => (x === "free" ? eur(0) : `${eur(price(x))} ${per}`) },
    ...details("free").map((d, i) => ({ k: d.k, v: (x: Tier) => details(x)[i]!.v })),
    // Décision du propriétaire du 6 décembre (campagne d'essais, n° 3) : limite du jour annoncée
    // (un dixième du mois, offres.go EmisParJour).
    {
      k: t("offers.cmp.shares"),
      v: (x: Tier) => (x === "free" ? t("offers.cmp.perDay", { n: GO_PAR_JOUR }) : t("offers.cmp.perPeriodDay", { n: PAID[x].goMois, j: PAID[x].goMois / 10 })),
    },
    // D42-109 (8 décembre) : salons créés par jour (Gratuit 1 ; Plus et Pro sans limite d'offre).
    { k: t("offers.cmp.salons"), v: (x: Tier) => (SALONS[x].parJour > 0 ? t("offers.cmp.salons.free") : t("offers.cmp.illimite")) },
    // Durée d'un salon par offre (décision du propriétaire du 6 décembre) : 24 h, 3 jours, 7 jours.
    { k: t("offers.cmp.salonDuree"), v: (x: Tier) => (SALONS[x].heures > 24 ? t("paid.days", { n: SALONS[x].heures / 24 }) : formatDuration(SALONS[x].heures * 3600, lang)) },
    // Appels (8 décembre) : « 2 min » en gratuit, « Illimité » avec Plus et Pro.
    { k: t("offers.cmp.calls"), v: (x: Tier) => (x === "free" ? t("offers.cmp.callsFree", { min: APPEL_GRATUIT_MIN }) : t("offers.cmp.illimite")), calls: true },
  ]);
  // Moyen de paiement : un seul, la cryptomonnaie (D42-44), en paiement unique. Pas de choix à
  // faire : l'étape 1 le dit, sans bouton.
  const MOYEN: Moyen = "crypto";
  // Ce que l'offre choisie ajoute au gratuit (lu dans PAID et limits.ts). OFFRES-3 (campagne
  // d'essais du 6 décembre) : ce qu'on achète est ce qui marche ; plus de ligne « Bientôt ».
  const adds = $derived(
    chosen
      ? [
          t("offers.adds.size", { size: formatBytes(PAID[chosen].bytes, lang), free: formatBytes(CONTENT_MAX, lang) }),
          t("offers.adds.ttl", { n: Math.max(...PAID[chosen].ttlDays), free: formatDuration(TTL_MAX_HOURS * 3600, lang) }),
        ]
      : [],
  );

  // Offre de CE serveur (null : pas de paiement ici, ou pas encore lue). Une seule lecture par
  // affichage de la page. `ferme` : réponse reçue, paiement non ouvert (démo, injoignable) : dit
  // par « Bientôt » sur les cartes et sur le bouton (D42-45 : plus de phrase d'attente).
  let serveur = $state<OffreServeur | null>(null);
  let lue = $state(false);
  // Site construit sans le compte : aucun achat possible (compte exigé), « Bientôt » comme une vente fermée.
  const ferme = $derived(lue && (serveur === null || (!compte && !__COMPTES__)));
  /**
   * Où mène « Choisir » quand l'offre ne se paie pas ici (vente ouverte seulement) : l'achat dans
   * l'application (« /pricing ») ou la connexion (« /pricing/buy » sans session). null : choisie ici.
   */
  function ailleurs(x: PaidTier): string | null {
    if (!lue || ferme) return null;
    const a: Achat = `${x}-${billing}`;
    if (!compte) return `/pricing/buy?offer=${a}`;
    return compte.connecte() ? null : avecSuite("/account/sign-in", a);
  }
  // Offre choisie : le panneau de paiement, sous le comparatif, est amené à l'écran (pas au
  // premier affichage, quand l'offre vient de l'adresse).
  let panneau = $state<HTMLElement>();
  let dejaChoisie: PaidTier | null | undefined;
  $effect(() => {
    const c = chosen;
    const avant = dejaChoisie;
    dejaChoisie = c;
    if (avant === undefined || c === null || c === avant || !panneau) return;
    const doux = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    untrack(() => panneau?.scrollIntoView({ behavior: doux ? "smooth" : "auto", block: "start" }));
  });
  function choisir(e: MouseEvent, x: PaidTier): void {
    if (e.defaultPrevented) return; // lien « Choisir … » déjà suivi (followLink)
    const vers = ailleurs(x);
    if (vers === null) chosen = x;
    else navigate(vers);
  }
  // Une offre déjà gardée sur cet appareil (lecture locale seulement, aucune requête) : lien vers
  // sa page (état, note de vente).
  let mien = $state(false);
  // OFFRES-1 : un pass payé est gardé ici (sinon : accès offert seulement, pas de note de vente).
  let paye = $state(false);
  let detenue = $state<"free" | PaidTier>("free");
  $effect(() => {
    let vivant = true;
    void lireOffre().then((o) => {
      if (!vivant) return;
      serveur = o;
      lue = true;
    });
    const idb = idbDuNavigateur();
    if (idb !== null) {
      void lirePasses(idb).then((l) => {
        if (!vivant) return;
        mien = l.length > 0;
        paye = l.some((g) => g.moyen !== "offert");
      });
      // Offre réellement détenue (28 novembre) : « votre offre » sur sa carte, plus sur Gratuit.
      void formulesDisponibles(idb)
        .then((l) => {
          if (vivant) detenue = l.includes("pro") ? "pro" : l.includes("plus") ? "plus" : "free";
        })
        .catch(() => undefined);
    }
    return () => {
      vivant = false;
    };
  });
  let waiver = $state(false);
  const who = $derived(t("offers.who.crypto"));
  // Première raison qui empêche de payer (dite sous le bouton), ou null. Paiement pas ouvert sur
  // ce serveur (ou pas encore lu) : bloqué sans phrase ("") ; le bouton dit « Bientôt ».
  const blocage = $derived(serveur === null ? "" : !serveur.moyens.includes(MOYEN) ? t("offers.need.means") : !waiver ? t("offers.need.waiver") : null);
  // Raison dite sous le bouton : l'offre à choisir d'abord, puis le blocage.
  const pourquoi = $derived(serveur !== null && chosen === null ? t("offers.summary.pick") : blocage);
  let busy = $state(false);
  let erreur = $state<ErreurCommande | "compte" | "stockage" | null>(null);
  // Preuve calculée à l'avance, dès que rien n'empêche plus de payer.
  $effect(() => {
    if (chosen !== null && blocage === null) preparerPreuve();
  });
  let going = $state(false);

  async function payer(): Promise<void> {
    if (chosen === null || blocage !== null || busy || !compte) return;
    busy = true;
    erreur = null;
    try {
      const idb = idbDuNavigateur();
      if (idb === null) {
        erreur = "stockage";
        return;
      }
      let preuve: Preuve;
      try {
        preuve = await obtenirPreuve();
      } catch (e) {
        // Défi refusé en 429 : seule la limite générale des requêtes de la connexion (7 décembre).
        erreur = e instanceof LimiteDefi ? "debit" : "reseau";
        return;
      }
      const jours = billing === "month" ? 30 : 365;
      const g = { id: nouvelId(), pass: tirerPass(), offre: chosen, jours, moyen: MOYEN, enAttente: true, cree: Date.now() } as const;
      try {
        await garder(idb, g);
      } catch {
        erreur = "stockage";
        return;
      }
      const r = await compte.commander(g.pass, { offre: chosen, jours, moyen: MOYEN, renonciation: waiver }, preuve);
      if ("url" in r) {
        going = true;
        location.assign(r.url);
        return;
      }
      await oublier(idb, g.id).catch(() => {});
      erreur = r.erreur;
    } finally {
      busy = false;
    }
  }
</script>

<div class="co" data-checkout data-vente={lue ? (ferme ? "fermee" : "ouverte") : undefined}>
  <div class="top">
    {#if mien}
      <p class="mine" data-mine>{t("offers.mine")} <a href={href("/pricing/return")}>{paye ? t("offers.mine.link") : t("offers.mine.link.gift")}</a></p>
    {/if}
    <!-- Grille commune aux cartes et au comparatif : une colonne d'intitulés, puis Gratuit, Plus, Pro. -->
    <div class="plans">
      <div class="lead">
        <h2 id="{uid}-pick">{t("offers.choose.label")}</h2>
        <p class="same info-note"><Lock size={14} strokeWidth={2.2} aria-hidden="true" />{t("offers.adds.same")}</p>
        <fieldset class="billing" data-billing>
          <legend class="sr-only">{t("offers.billing.label")}</legend>
          <label class={{ on: billing === "month" }}>
            <input type="radio" name="{uid}-billing" value="month" bind:group={billing} />{t("offers.billing.month")}
          </label>
          <label class={{ on: billing === "year" }}>
            <input type="radio" name="{uid}-billing" value="year" bind:group={billing} />{t("offers.billing.year")}
          </label>
        </fieldset>
      </div>
      <fieldset class="tiers" aria-labelledby="{uid}-pick">
        {#each TIERS as x (x)}
          <!-- Toute la carte choisit l'offre : clic n'importe où ; le clavier passe par le bouton
               radio du bas de la carte (« Choisir Plus »). -->
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
          <div class={["card", x, { on: chosen === x, pickable: x !== "free" }]} data-tier={x} onclick={x === "free" ? undefined : (e) => choisir(e, x)}>
            {#if x === "plus"}<span class="badge">{t("offers.badge.plus")}</span>{/if}
            <p class="nm">
              {name(x)}{#if x !== "free" && ferme}<span class="sbadge" data-soon>{t("offers.soon")}</span>{/if}
              <!-- Sur « 1 an » seulement : les mois offerts de CETTE offre, exacts (D42-80). -->
              {#if x !== "free" && billing === "year" && offerts(x) > 0}<span class="gift" data-mois-offerts={x}>{t("price.freeMonths", { n: offerts(x) })}</span>{/if}
            </p>
            {#if x === "free"}
              <!-- « Gratuit » une seule fois dans la carte (8 décembre) : le nom ; le prix, 0 €. -->
              <p class="big num"><span class="pv" data-prix-gratuit>{eur(0)}</span>{" "}<span class="pu">{t("offers.card.free")}</span></p>
              <p class="alt" aria-hidden="true">&nbsp;</p>
            {:else}
              <p class="big num" data-price><span class="pv">{eur(price(x))}</span>{" "}<span class="pu">{per}</span></p>
              <p class="alt num" data-alt>{billing === "month" ? t("offers.card.year", { price: eur(PAID[x].year) }) : yearEq(x)}</p>
            {/if}
            <p class="key num">{#each key(x).split(" · ") as seg, i (i)}{#if i}{" · "}{/if}<span class="seg">{seg}</span>{/each}</p>
            <!-- Téléphone (retour du propriétaire du 12 décembre : les offres paraissaient deux fois,
                 cartes puis tableau) : le détail dans chaque carte, plus de tableau dessous. Le prix
                 est déjà en tête de carte. -->
            <dl class="det" data-det={x}>
              {#each rows.slice(1) as r (r.k)}<div><dt>{r.k}</dt><dd>{r.v(x)}</dd></div>{/each}
            </dl>
            {#if x === detenue && x !== "free"}<p class="cur-mark" data-current-tier>{t("offers.free.now")}</p>{/if}
            {#if x === "free"}
              <span class="cta cur"><span class="cap">{x === detenue ? t("offers.free.now") : "\u00a0"}</span></span>
            {:else}
              {@const tier = x}
              {@const vers = ailleurs(tier)}
              {#if vers !== null}
                <!-- Vente ouverte, offre payée ailleurs (achat dans l'application, ou connexion d'abord). -->
                <a class="cta pick" href={href(vers)} onclick={(e) => followLink(e, vers)} data-pick-link>{t("offers.pick", { tier: name(tier) })}</a>
              {:else}
                <label class="cta pick">
                  <input type="radio" name="{uid}-tier" value={tier} bind:group={chosen} />
                  {#if chosen === tier}<Check size={16} strokeWidth={3} aria-hidden="true" />{t("offers.picked", { tier: name(tier) })}{:else}{t("offers.pick", { tier: name(tier) })}{/if}
                </label>
              {/if}
            {/if}
          </div>
        {/each}
      </fieldset>
    </div>
  </div>


  <!-- Comparatif aligné sur les colonnes des cartes ; défile en largeur sur téléphone (première
       colonne fixe). Les en-têtes de colonne ne se voient que sur téléphone (les cartes sont au-dessus
       sur ordinateur) ; les lecteurs d'écran les ont partout. Zone qui défile : focusable pour le
       clavier (règle axe scrollable-region-focusable). -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="cmpw" role="region" aria-labelledby="{uid}-cmp" tabindex="0">
    <table class="cmp">
      <caption id="{uid}-cmp" class="sr-only">{t("offers.cmp.label")}</caption>
      <colgroup><col class="c1" /><col /><col /><col /></colgroup>
      <thead class="chd">
        <tr><th scope="col"><span class="sr-only">{t("offers.cmp.what")}</span></th>{#each TIERS as x (x)}<th scope="col" class={x}>{name(x)}</th>{/each}</tr>
      </thead>
      <tbody>
        {#each rows as r (r.k)}
          <tr>
            <th scope="row">{r.k}</th>
            {#each TIERS as x (x)}<td class={[x, { no: r.calls && x === "free" }]} data-calls={r.calls ? x : undefined}>{r.v(x)}</td>{/each}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  <!-- Ce qui ne change pas d'une offre à l'autre (D42-104), puis la nouvelle durée d'un salon
       (D42-64 : Plus et Pro seulement, vérifiée par le serveur) en petite mention. -->
  <div class="all info-note" data-offers-all>{t("offers.cmp.all", { opens: MAX_OPENS, items: MAX_ITEMS, places: SALONS.free.places })} {t("offers.cmp.pieces", { ...PIECES_SALONS_GO, salon: PIECES_PAR_SALON_GO })} <span data-salon-renouveler>{t("offers.cmp.renew")}</span></div>


  <!-- Panneau de paiement : sous les offres et le comparatif, partout (demande du 5 décembre). -->
  <aside class="side" aria-labelledby="{uid}-pay" bind:this={panneau}>
    <div class="pay" data-summary={chosen ? "" : undefined}>
      <h2 id="{uid}-pay" class="pt">{t("offers.pay.title")}</h2>
      <!-- OFFRES-18 (campagne d'essais du 6 décembre) : vente fermée, dit en tête, case inactive. -->
      {#if ferme}<p class="sn info-note" data-closed>{t("offers.closed")}</p>{/if}
      <div class="rc" aria-live="polite">
        <p class="sl">{t("offers.summary.label")}</p>
        {#if chosen}
          <p class="st"><b>{name(chosen)}</b> · {billing === "month" ? t("offers.billing.month") : t("offers.billing.year")} · <span class="num">{eur(price(chosen))}</span></p>
          <ul class="adds">
            {#each adds as a (a)}<li><Check size={14} strokeWidth={2.6} aria-hidden="true" /><span>{a}</span></li>{/each}
          </ul>
          <!-- Réserve de Go (information obligatoire avant paiement ; mêmes chiffres que les
               Conditions de vente : PAID.goMois = JetonsPeriod d'offres.go, D42-81). -->
          <p class="sn" data-reserve>{t("offers.summary.reserve", { n: PAID[chosen].goMois })}</p>
          <p class="sn" data-reserve-jour>{t("offers.summary.day", { j: PAID[chosen].goMois / 10 })}</p>
        {:else}
          <p class="sn pickme"><Timer size={16} strokeWidth={2} aria-hidden="true" />{t("offers.summary.pick")}</p>
        {/if}
      </div>

      <section class="stp" aria-labelledby="{uid}-s1">
        <h3 id="{uid}-s1"><span class="n num" aria-hidden="true">1</span>{t("offers.means.title")}</h3>
        <p class="mn" data-means="crypto">
          <span class="mt">{t("offers.means.crypto")}</span>
          <span class="ms">{t("offers.means.crypto.sub")}</span>
        </p>
      </section>

      <section class="stp" aria-labelledby="{uid}-s2">
        <h3 id="{uid}-s2"><span class="n num" aria-hidden="true">2</span>{t("offers.waiver.title")}</h3>
        <label class="waiver">
          <input type="checkbox" bind:checked={waiver} disabled={ferme} data-waiver />
          <span>{t("offers.waiver")}</span>
        </label>
      </section>

      {#if chosen}
        <p class="tot"><span>{t("offers.summary.total")}</span><span class="num">{eur(price(chosen))}</span></p>
        <p class="sn" data-once>{t("offers.summary.once")}</p>
      {/if}
      <!-- Redémarrage annoncé (D42-32) : aucune nouvelle commande d'ici la fin de la maintenance. -->
      <button type="button" class="go" disabled={chosen === null || blocage !== null || busy || going || creationsFermees()} aria-describedby="{uid}-wait" onclick={payer} data-pay>
        {ferme ? t("offers.soon") : going ? t("offers.going", { who }) : t("offers.continue", { who })}
      </button>
      {#if erreur}
        <p class="err" role="alert" data-pay-error>{erreur === "maintenance" ? texteBandeau() || t("offers.err.maintenance") : erreur === "debit" ? texteDebit() : t(`offers.err.${erreur}`)}{#if erreur === "compte" && chosen}{" "}<a href={href(avecSuite("/account/sign-in", `${chosen}-${billing}`))}>{t("offers.err.compte.link")}</a>{/if}</p>
      {:else if creationsFermees()}
        <p class="err" data-pay-maintenance>{texteBandeau()}</p>
      {/if}
      <p id="{uid}-wait" class={["wait", { warn: chosen !== null && blocage !== null && !ferme }]} data-wait>{pourquoi ?? ""}</p>
      <p class="dev info-note">{t("offers.device")} <a href={href("/terms")}>{t("offers.terms")}</a></p>
    </div>
  </aside>
</div>

<style>
  .co {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--sp-6);
    align-items: start;
  }
  /* Panneau de paiement sous les offres et le comparatif, centré (demande du 5 décembre : il
     n'est plus à côté ni au milieu des offres). */
  .side {
    justify-self: center;
    width: 100%;
    max-width: 40rem;
  }
  .top {
    display: grid;
    gap: var(--sp-5);
    min-width: 0;
  }
  .mine {
    margin: 0;
  }
  h2 {
    margin: 0;
  }
  fieldset {
    margin: 0;
    padding: 0;
    border: 0;
    min-width: 0;
  }

  /* ---------- Offres : grille commune (intitulés 1,1 part, puis trois colonnes égales) ---------- */
  .plans {
    display: grid;
    grid-template-columns: 1.1fr 3fr;
    align-items: end;
    min-width: 0;
  }
  .tiers {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    align-items: stretch;
    padding-block-start: 14px;
  }
  .lead {
    display: grid;
    gap: var(--sp-3);
    align-content: end;
    padding: 0 var(--sp-4) var(--sp-4) 0;
    min-width: 0;
  }
  .lead h2 {
    font-size: 1.125rem;
    font-weight: 650;
  }
  .same {
    display: flex;
    align-items: flex-start;
    gap: var(--sp-2);
    margin: 0;
    color: var(--text-2);
    font-size: var(--fs-small);
    line-height: 1.45;
  }
  .same :global(svg) {
    flex: none;
    margin-block-start: 3px;
    color: var(--accent-text);
  }
  /* Rythme : interrupteur segmenté. */
  .billing {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 4px;
    padding: 4px;
    border-radius: 14px;
    background: var(--surface-1);
    box-shadow: inset 0 0 0 1px var(--hair-2);
  }
  .billing label {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    column-gap: 6px;
    min-height: 44px;
    padding: 4px var(--sp-2);
    border-radius: 10px;
    color: var(--text-2);
    font-weight: 600;
    text-align: center;
    cursor: pointer;
    transition:
      background-color var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }
  .billing label.on {
    background: var(--surface-3);
    color: var(--text);
  }
  .gift {
    color: var(--accent-text);
    font-size: 0.75rem;
    font-weight: 600;
  }
  /* Couleur de chaque colonne (D42-65, demande du propriétaire du 2 décembre) : Gratuit dans son
     gris, Plus en bleu ciel, Pro en bleu profond ; contour (--col, épaisseur --col-w) et fond
     teinté (--col-bg) sur toute la hauteur, de la carte (en-tête) à la dernière ligne du
     comparatif. Plus reste au premier plan : contour double, teinte plus forte, pastille
     « Conseillé ». Textes sur ces fonds : contraste AA (tokens.test.ts pour --plus et --pro). */
  .free {
    --col: rgb(var(--grey-rgb) / 0.42);
    --col-top: rgb(var(--grey-rgb) / 0.1);
    --col-bg: rgb(var(--grey-rgb) / 0.04);
    --col-w: 1px;
  }
  .plus {
    --col: rgb(var(--sky-rgb) / 0.8);
    --col-top: rgb(var(--sky-rgb) / 0.17);
    --col-bg: rgb(var(--sky-rgb) / 0.07);
    --col-w: 2px;
  }
  .pro {
    --col: rgb(var(--deep-rgb) / 0.62);
    --col-top: rgb(var(--deep-rgb) / 0.13);
    --col-bg: rgb(var(--deep-rgb) / 0.05);
    --col-w: 1px;
  }
  .card {
    position: relative;
    display: grid;
    grid-template-rows: auto auto auto 1fr auto;
    gap: 4px;
    min-width: 0;
    padding: var(--sp-5) var(--sp-4) var(--sp-4);
    border-radius: 20px 20px 0 0;
    background: linear-gradient(180deg, var(--col-top), var(--col-bg) 90%);
    /* Contour de la colonne : haut et côtés ici, côtés puis bas dans le comparatif (D42-45 : les
       trois colonnes sont fermées jusqu'en bas). */
    box-shadow:
      inset var(--col-w) 0 0 var(--col),
      inset calc(-1 * var(--col-w)) 0 0 var(--col),
      inset 0 var(--col-w) 0 var(--col);
    transition:
      background-color var(--dur-fast) var(--ease-out),
      box-shadow var(--dur-fast) var(--ease-out);
  }
  .card.pickable {
    cursor: pointer;
  }
  @media (hover: hover) {
    .card.pickable:not(.on):hover {
      background-color: rgb(var(--fg-rgb) / 0.03);
    }
  }
  .card.on {
    box-shadow:
      inset 2px 0 0 var(--accent-text),
      inset -2px 0 0 var(--accent-text),
      inset 0 2px 0 var(--accent-text);
  }
  .badge {
    position: absolute;
    inset-block-start: -12px;
    inset-inline-start: var(--sp-4);
    padding: 3px 10px;
    border-radius: var(--r-pill);
    background: var(--plus);
    color: var(--on-plus);
    font-size: 0.75rem;
    font-weight: 700;
  }
  /* Offre payante détenue (28 novembre) : dite sur sa carte. */
  .cur-mark {
    justify-self: start;
    margin: 0;
    padding: 2px 10px;
    border-radius: var(--r-pill);
    background: var(--accent-tint);
    color: var(--accent-text);
    font-size: 0.75rem;
    font-weight: 700;
  }
  .nm {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-2);
    margin: 0;
    font-size: 1.0625rem;
    font-weight: 700;
  }
  .free .nm {
    color: var(--text-2);
  }
  .plus .nm {
    color: var(--plus);
  }
  .pro .nm {
    color: var(--pro);
  }
  .sbadge {
    padding: 1px 8px;
    border-radius: var(--r-pill);
    background: rgb(var(--fg-rgb) / 0.07);
    color: var(--text-2);
    font-size: 0.6875rem;
    font-weight: 600;
  }
  .big {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    column-gap: 6px;
    margin: var(--sp-2) 0 0;
  }
  .pv {
    font-size: clamp(2rem, 1.4rem + 1.2vw, 2.75rem);
    font-weight: 750;
    font-stretch: 112%;
    letter-spacing: -0.03em;
    line-height: 1;
  }
  .pu {
    color: var(--text-2);
    font-size: var(--fs-small);
  }
  .alt {
    margin: 0;
    min-height: 1.25rem;
    color: var(--text-3);
    font-size: 0.8125rem;
  }
  /* Sur téléphone, la ligne se coupe aux « · », jamais au milieu de « 10 Go par partage ». */
  .key .seg {
    white-space: nowrap;
  }
  .key {
    margin: var(--sp-3) 0 0;
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    font-weight: 600;
    line-height: 1.45;
  }
  .cta {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-height: 44px;
    margin-block-start: var(--sp-4);
    padding: 0 var(--sp-3);
    border-radius: var(--r-md);
    font-size: 0.9375rem;
    font-weight: 650;
    text-align: center;
  }
  .cta.cur {
    box-shadow: inset 0 0 0 1px var(--hair-2);
    color: var(--text-2);
  }
  .cap {
    display: inline-block;
  }
  .cap::first-letter {
    text-transform: uppercase;
  }
  .pick {
    background: var(--surface-2);
    box-shadow: inset 0 0 0 1px var(--hair-2);
    color: var(--text);
    cursor: pointer;
  }
  .plus .pick {
    background: var(--plus);
    box-shadow: none;
    color: var(--on-plus);
  }
  .pro .pick {
    box-shadow: inset 0 0 0 1px var(--pro-line);
  }
  a.pick {
    text-decoration: none;
  }
  a.pick:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  .card.on .pick {
    background: var(--accent);
    box-shadow: none;
    color: var(--on-accent);
  }
  .pick input,
  .billing input {
    position: absolute;
    opacity: 0;
    pointer-events: none;
  }
  .pick:has(input:focus-visible),
  .billing label:has(input:focus-visible) {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }

  /* ---------- Comparatif ---------- */
  .cmpw {
    min-width: 0;
  }
  .cmpw:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 4px;
    border-radius: 8px;
  }
  .det {
    display: none;
    gap: 0;
    margin: var(--sp-3) 0 var(--sp-3);
    font-size: 0.8125rem;
  }
  .det > div {
    display: flex;
    justify-content: space-between;
    gap: var(--sp-3);
    padding-block: 7px;
    border-block-start: 1px solid rgb(var(--fg-rgb) / 0.08);
  }
  .det dt {
    color: var(--text-2);
  }
  .det dd {
    margin: 0;
    font-weight: 600;
    text-align: end;
  }
  .cmp {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
  }
  /* Même partage que .plans : 1,1 / 4,1 pour les intitulés. */
  .cmp col.c1 {
    width: 26.83%;
  }
  .cmp th,
  .cmp td {
    padding: 14px var(--sp-4);
    border-block-start: 1px solid var(--hair);
    font-size: 0.9375rem;
    text-align: start;
    vertical-align: top;
    overflow-wrap: break-word;
  }
  .cmp tbody th {
    padding-inline-start: 0;
    color: var(--text-2);
    font-weight: 500;
  }
  .cmp td {
    font-variant-numeric: tabular-nums;
    font-weight: 600;
  }
  /* Contour et fond des colonnes, dans la suite des cartes (--col, --col-w, --col-bg : .free,
     .plus, .pro plus haut). */
  .cmp td {
    background: var(--col-bg);
    box-shadow:
      inset var(--col-w) 0 0 var(--col),
      inset calc(-1 * var(--col-w)) 0 0 var(--col);
  }
  /* Les colonnes restent ouvertes de ligne en ligne ;
     la dernière ligne les ferme. */
  .cmp tbody:last-of-type tr:last-child td {
    border-radius: 0 0 20px 20px;
    box-shadow:
      inset var(--col-w) 0 0 var(--col),
      inset calc(-1 * var(--col-w)) 0 0 var(--col),
      inset 0 calc(-1 * var(--col-w)) 0 var(--col);
  }
  .cmp td.no {
    color: var(--text-3);
    font-weight: 450;
  }
  /* Ce qui est le même pour tous, sous le tableau (D42-104) ; la nouvelle durée d'un salon, plus discrète. */
  .all {
    display: grid;
    gap: var(--sp-1);
    margin-block-start: calc(-1 * var(--sp-3));
  }
  .chd th {
    padding-block: var(--sp-2);
    border-block-start: 0;
    font-size: var(--fs-small);
    font-weight: 700;
  }
  .chd th.free {
    color: var(--text-2);
  }
  .chd th.plus {
    color: var(--plus);
  }
  .chd th.pro {
    color: var(--pro);
  }
  /* Ordinateur : les cartes font office d'en-tête de colonne (en-tête lu, pas montré). */
  @media (min-width: 640px) {
    .chd {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
  }

  /* ---------- Panneau de paiement ---------- */
  .pay {
    display: grid;
    gap: var(--sp-4);
    padding: var(--sp-5);
    border-radius: var(--r-xl);
    background: var(--pay-grad);
    box-shadow:
      inset 0 0 0 1px var(--hair-2),
      var(--edge-hi),
      0 30px 60px -30px rgb(var(--shadow-rgb) / 0.9);
  }
  .pt {
    font-size: var(--fs-h3);
    font-weight: 700;
    letter-spacing: -0.01em;
  }
  .rc {
    display: grid;
    gap: var(--sp-2);
    padding-block-end: var(--sp-4);
    border-block-end: 1px solid var(--hair);
  }
  .sl {
    margin: 0;
    color: var(--text-3);
    font-size: var(--fs-micro);
    font-weight: 600;
    letter-spacing: 0.02em;
  }
  .st {
    margin: 0;
  }
  .adds {
    display: grid;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
    color: var(--text-2);
    font-size: var(--fs-small);
  }
  .adds li {
    display: flex;
    gap: var(--sp-2);
  }
  .adds :global(svg) {
    flex: none;
    margin-block-start: 3px;
    color: var(--accent-text);
  }
  .sn {
    margin: 0;
    color: var(--text-2);
    font-size: var(--fs-small);
  }
  .pickme {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
  }
  .stp {
    display: grid;
    gap: var(--sp-2);
  }
  h3 {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    margin: 0;
    font-size: 1rem;
    font-weight: 650;
  }
  .n {
    display: inline-grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 6px;
    background: rgb(var(--accent-rgb) / 0.12);
    color: var(--accent-text);
    font-family: var(--font-mono);
    font-size: 0.75rem;
    font-weight: 700;
  }
  .mn {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    column-gap: var(--sp-3);
    min-height: 44px;
    padding: 10px var(--sp-3);
    border-radius: var(--r-md);
    background: var(--surface-1);
    margin: 0;
    box-shadow: inset 0 0 0 1px var(--hair-2);
  }
  .mt {
    font-weight: 620;
  }
  .ms {
    color: var(--text-2);
    font-size: 0.8125rem;
  }
  .waiver:has(input:focus-visible) {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  .waiver {
    display: flex;
    align-items: flex-start;
    gap: var(--sp-2);
    color: var(--text-2);
    font-size: var(--fs-small);
    cursor: pointer;
  }
  .waiver input {
    flex: none;
    width: 20px;
    height: 20px;
    margin: 2px 0 0;
    accent-color: var(--accent-text);
  }
  .tot {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--sp-3);
    margin: 0;
    padding-block-start: var(--sp-4);
    border-block-start: 1px solid var(--hair);
    font-size: 1.125rem;
    font-weight: 700;
  }
  .go {
    min-height: 52px;
    border: 0;
    border-radius: var(--r-pill);
    background: var(--surface-3);
    color: var(--text-2);
    font: inherit;
    font-weight: 650;
  }
  .go:not(:disabled) {
    background: var(--accent);
    color: var(--on-accent);
    cursor: pointer;
  }
  .go:focus-visible {
    outline: 2px solid var(--text);
    outline-offset: 3px;
  }
  .wait,
  .dev {
    margin: 0;
    color: var(--text-3);
    font-size: var(--fs-micro);
  }
  /* Rien à dire (paiement pas ouvert, ou tout est prêt) : pas de ligne vide sous le bouton. */
  .wait:empty {
    display: none;
  }
  .wait.warn {
    color: var(--warn);
  }
  /* Lien de texte : soulignement plein et net (le défaut du navigateur, à cette petite taille,
     se hachait sous les lettres). */
  .dev a {
    color: inherit;
    text-decoration: underline solid currentColor;
    text-decoration-thickness: 1px;
    text-underline-offset: 3px;
    text-decoration-skip-ink: none;
  }
  @media (hover: hover) {
    .dev a:hover {
      color: var(--text);
    }
  }
  .dev a:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
    border-radius: 4px;
  }
  .err {
    margin: 0;
    color: var(--danger);
    font-size: var(--fs-small);
  }

  /* ---------- Téléphone et tablette ---------- */
  @media (max-width: 639px) {
    .plans {
      grid-template-columns: minmax(0, 1fr);
      gap: var(--sp-2);
    }
    .lead {
      padding: 0;
    }
    /* Toutes les offres visibles, l'une sous l'autre (retour du propriétaire du 12 décembre :
       le carrousel cachait Plus et Pro sur le côté). */
    .tiers {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: var(--sp-3);
      padding-block-start: 14px;
    }
    .card,
    .card.plus,
    .card.on {
      border-radius: 20px;
    }
    .card {
      box-shadow: inset 0 0 0 var(--col-w) var(--col);
    }
    .card.on {
      box-shadow: inset 0 0 0 2px var(--accent-text);
    }
    .cmpw,
    .key {
      display: none;
    }
    .det {
      display: grid;
    }
    .cmp {
      min-width: 520px;
    }
    .cmp col.c1 {
      width: 30%;
    }
    .cmp th,
    .cmp td {
      padding: 12px 10px;
      font-size: 0.8125rem;
    }
    /* Première colonne fixe pendant le défilement. */
    .cmp th[scope="row"],
    .chd th:first-child {
      position: sticky;
      inset-inline-start: 0;
      z-index: 1;
      background: var(--bg);
    }
    .cmp tbody:last-of-type tr:last-child td {
      border-radius: 0 0 12px 12px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .card,
    .billing label {
      transition: none;
    }
  }
  @media (forced-colors: active) {
    .card.on,
    .billing label.on {
      outline: 2px solid Highlight;
    }
  }
</style>
