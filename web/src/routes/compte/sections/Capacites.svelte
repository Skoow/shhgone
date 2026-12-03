<script lang="ts">
  // « Mes capacités » (D42-82, demande du propriétaire, 3 décembre ; monté seulement avec
  // __COMPTES__, dans la page Compte) : toutes les limites de
  // l'offre de la personne (Gratuit, Plus ou Pro) et, pour celles qui se consomment, ce qui
  // reste et quand ça revient. Valeurs fixes : mêmes constantes que le serveur (limits.ts,
  // comparées au code Go par limits.test.ts). Restes : lus au serveur, sans rien écrire —
  // partages gratuits et octets du jour de CETTE connexion (GET /api/shares/day-left, sans
  // session, comme le composeur), nouveaux salons du jour du compte (GET /api/account, `etat`) —
  // sauf les Go des offres payantes, estimés sur l'appareil (goDuCompte, aucune requête) : les
  // lire au serveur relierait le pass au compte (anonymat des jetons). Offre lue comme la carte
  // « Votre offre » (coffre privé et appareil, lecture locale).
  import { account, goDuCompte, offresDuCompte, type EtatServeur, type OffreCompte } from "../../../account/session.svelte";
  import { formatBytes, formatClock, formatDuration } from "../../../i18n/format";
  import { getLang, t } from "../../../i18n/i18n.svelte";
  import { freeDayToday } from "../../../index";
  import { CREATES_PER_DAY, MAX_ITEMS, PAID, SALONS_PAR_JOUR, limitesDe } from "../../../limits";
  import Section from "./Section.svelte";

  type Props = { etat: EtatServeur | null };
  let { etat }: Props = $props();

  let offres = $state.raw<OffreCompte[]>([]);
  let lecture = 0;
  $effect(() => {
    void account.prive;
    const n = ++lecture;
    offresDuCompte()
      .then((l) => void (n === lecture && (offres = l)))
      .catch(() => undefined);
  });
  const tier = $derived<"free" | "plus" | "pro">(offres[0]?.offre ?? "free");

  let go = $state.raw<{ reste: number; recharge: string } | null>(null);
  $effect(() => {
    const o = tier;
    go = null;
    if (o === "free") return;
    let vivant = true;
    goDuCompte(o)
      .then((g) => void (vivant && (go = g)))
      .catch(() => undefined);
    return () => {
      vivant = false;
    };
  });

  // Reste gratuit du jour de cette connexion : lu une fois à l'arrivée (null : inconnu).
  let jour = $state.raw<{ octets: number; creations: number | null } | null>(null);
  $effect(() => {
    let vivant = true;
    void freeDayToday(location.origin).then((j) => void (vivant && (jour = j)));
    return () => {
      vivant = false;
    };
  });

  const lang = $derived(getLang());
  /** Heure locale de la prochaine remise à zéro des compteurs du jour (minuit UTC). */
  const minuit = $derived.by(() => {
    const d = new Date();
    const m = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
    return formatClock(m, lang); // « 1 h 00 » ; « 1:00 AM » (format du site)
  });
  /** Dernier jour valable (`recharge` exclue), comme la carte « Votre offre ». */
  const jusqua = (iso: string) => new Intl.DateTimeFormat(lang, { dateStyle: "long", timeZone: "UTC" }).format(new Date(Date.parse(iso + "T00:00:00Z") - 86_400_000));
  const lim = $derived(limitesDe(tier));

  type Ligne = { id: string; lib: string; val: string; reste?: string; vide?: boolean };
  const lignes = $derived.by((): Ligne[] => {
    const l: Ligne[] = [];
    if (tier !== "free") {
      const g = go;
      l.push({
        id: "go",
        lib: t("account.cap.go"),
        val: t("offers.cmp.perPeriod", { n: PAID[tier].goMois }),
        reste: g ? t("account.offer.go", { n: g.reste, date: jusqua(g.recharge) }) : t("account.cap.go.inconnu"),
        vide: g !== null && g.reste === 0,
      });
    }
    l.push({ id: "taille", lib: t("offers.card.size"), val: formatBytes(lim.contentMax, lang) });
    const h = Math.max(...lim.ttlHours);
    l.push({ id: "duree", lib: t("offers.card.ttl"), val: h >= 48 && h % 24 === 0 ? t("paid.days", { n: h / 24 }) : formatDuration(h * 3600, lang) });
    l.push({ id: "ouvertures", lib: t("offers.card.opens"), val: String(lim.maxOpens) });
    l.push({ id: "elements", lib: t("account.cap.items"), val: String(MAX_ITEMS) });
    const c = jour?.creations ?? null;
    l.push({
      id: "partages",
      lib: t("account.cap.shares"),
      val: t("account.cap.shares.val", { n: CREATES_PER_DAY }),
      ...(c !== null ? { reste: t("account.cap.shares.reste", { n: c, heure: minuit }), vide: c === 0 } : {}),
    });
    if (jour) l.push({ id: "octets", lib: t("account.cap.bytes"), val: t("account.cap.bytes.val", { size: formatBytes(jour.octets, lang) }), reste: t("account.cap.retour", { heure: minuit }), vide: jour.octets === 0 });
    if (etat) {
      const s = etat.salonsJour;
      l.push({
        id: "salons-jour",
        lib: t("account.cap.rooms"),
        val: t("account.cap.rooms.val", { n: SALONS_PAR_JOUR }),
        ...(s !== null ? { reste: t("account.cap.rooms.reste", { n: s, heure: minuit }), vide: s === 0 } : {}),
      });
      l.push({ id: "salons", lib: t("account.cap.live"), val: String(etat.limites.salons), reste: t("account.cap.live.reste", { n: etat.salonsActifs }), vide: etat.salonsActifs >= etat.limites.salons });
      l.push({ id: "places", lib: t("account.cap.places"), val: String(etat.limites.places) });
      l.push({ id: "salon-duree", lib: t("account.cap.roomTtl"), val: formatDuration(etat.limites.heures * 3600, lang) });
    }
    l.push({ id: "appels", lib: t("offers.calls.label"), val: tier === "free" ? t("offers.calls.libre") : t("offers.calls.illimite") });
    l.push({ id: "renouveler", lib: t("offers.renew.label"), val: tier === "free" ? t("offers.calls.no") : t("offers.calls.yes") });
    return l;
  });
</script>

<Section id="sec-capacites" titre={t("account.section.capacities")}>
  <p class="note">{t("account.cap.intro", { offre: tier === "free" ? t("account.card.free") : t(`paid.badge.${tier}`) })}</p>
  <dl class="caps" data-capacites={tier}>
    {#each lignes as l (l.id)}
      <div class="cap" data-cap={l.id}>
        <dt>{l.lib}</dt>
        <dd>
          <span class="v" data-cap-val>{l.val}</span>
          {#if l.reste}<span class={["r", l.vide && "vide"]} data-cap-reste>{l.reste}</span>{/if}
        </dd>
      </div>
    {/each}
  </dl>
  {#if tier !== "free"}<p class="note" data-cap-go-note>{t("account.cap.go.note")}</p>{/if}
</Section>

<style>
  .caps {
    display: grid;
    margin: 0;
    border-radius: var(--r-lg);
    background: var(--surface-1);
    box-shadow: inset 0 0 0 1px var(--hair);
  }
  .cap {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
    gap: var(--sp-1) var(--sp-4);
    padding: var(--sp-3) var(--sp-4);
    min-width: 0;
  }
  .cap + .cap {
    border-top: 1px solid var(--hair);
  }
  dt {
    color: var(--text-2);
    font-size: var(--fs-small);
    line-height: var(--lh-small);
    min-width: 0;
    overflow-wrap: anywhere;
  }
  dd {
    display: grid;
    gap: 2px;
    margin: 0;
    min-width: 0;
  }
  .v {
    color: var(--text);
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .r {
    color: var(--text-2);
    font-size: var(--fs-small);
    line-height: var(--lh-small);
  }
  .r.vide {
    color: var(--warn);
  }
  /* Téléphone étroit : libellé au-dessus de la valeur. */
  @media (max-width: 420px) {
    .cap {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
