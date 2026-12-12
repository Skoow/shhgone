<script lang="ts">
  // « Mes capacités » (D42-82 ; monté seulement avec __COMPTES__, dans Paramètres). Barres de
  // quota en tableau compact (style C, demande du propriétaire du 9 décembre, remplacent les
  // cadrans de D42-84 et D42-89 ; ui/quotas.ts) : Gratuit, envois du jour (lus au serveur sans
  // session), salons créés aujourd'hui (liste du compte), fichiers des salons ; Plus, Pro, envois
  // du mois (estimés sur l'appareil, sans requête), du jour, fichiers des salons. Puis les limites fixes de l'offre
  // (taille, durée, salons créés par jour, places, appels), en lignes depuis le 9 décembre (point D). Plus de comparatif des offres (demande du
  // propriétaire du 5 décembre : la page Offres le fait).
  import type { Snippet } from "svelte";
  import { account, goDuCompte, offresDuCompte, type EtatServeur, type OffreCompte } from "../../../account/session.svelte";
  import { formatBytes, formatDuration } from "../../../i18n/format";
  import { getLang, t } from "../../../i18n/i18n.svelte";
  import { freeDayToday } from "../../../index";
  import { APPEL_ATTENTE_MIN, APPEL_GRATUIT_MIN, SALONS, limitesDe, type Formule } from "../../../limits";
  import Quotas from "../../../ui/Quotas.svelte";
  import { quotasDe, salonsDuJour } from "../../../ui/quotas";
  import Section from "./Section.svelte";

  type Props = { etat: EtatServeur | null; children?: Snippet };
  let { etat, children }: Props = $props();

  let offres = $state.raw<OffreCompte[]>([]);
  /** Offre lue (ou sa lecture échouée) : pas de requête des partages du jour avant de la connaître. */
  let offreLue = $state(false);
  let lecture = 0;
  $effect(() => {
    void account.prive;
    const n = ++lecture;
    offresDuCompte()
      .then((l) => void (n === lecture && (offres = l)))
      .catch(() => undefined)
      .finally(() => void (n === lecture && (offreLue = true)));
  });
  const tier = $derived<Formule>(offres[0]?.offre ?? "free");

  /** Jetons (10 Mo, D42-97) restants ce mois-ci, estimés sur l'appareil ; null : inconnus. */
  let go = $state.raw<{ reste: number; recharge: string; prochaine: string | null } | null>(null);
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

  // Go gratuits restants du jour de cette connexion (D42-104) : lus une fois à l'arrivée (null : inconnu).
  let octetsJour = $state<number | null>(null);
  // Plafond réel du jour (campagne d'essais, COMPTE-4, même cause qu'ENVOI-1).
  let octetsMax = $state<number | null>(null);
  $effect(() => {
    if (!offreLue || tier !== "free") return;
    let vivant = true;
    void freeDayToday(location.origin).then((j) => {
      if (!vivant) return;
      octetsJour = j?.octets ?? null;
      octetsMax = j?.max ?? null;
    });
    return () => {
      vivant = false;
    };
  });

  const lang = $derived(getLang());
  // Salons créés aujourd'hui : dates de création de la liste « Salons » du compte (coffre privé, synchronisé entre appareils).
  const salonsAujourdhui = $derived(account.prive ? salonsDuJour(account.prive.salons.map((s) => ({ cree: typeof s.cree === "number" ? s.cree : NaN }))) : null);
  const quotas = $derived(quotasDe(tier, { octetsJour, octetsMax, go, salonsAujourdhui }, lang));

  const duree = (f: Formule) => {
    const h = Math.max(...limitesDe(f).ttlHours);
    return h >= 48 && h % 24 === 0 ? t("paid.days", { n: h / 24 }) : formatDuration(h * 3600, lang);
  };
  const appels = (f: Formule) => (f === "free" ? t("offers.calls.libre", { min: APPEL_GRATUIT_MIN, attente: APPEL_ATTENTE_MIN }) : t("offers.cmp.illimite")); // D42-111 : sans limite avec Plus et Pro
  // Limites fixes de l'offre : pastilles. Places : celles du serveur (etat) dès qu'elles sont lues.
  const pastilles = $derived([
    { id: "taille", lib: t("offers.card.size"), val: formatBytes(limitesDe(tier).contentMax, lang) },
    { id: "duree", lib: t("offers.card.ttl"), val: duree(tier) },
    // Salons créés par jour (D42-109) : 1 en gratuit, sans limite pour Plus et Pro.
    // Basique : « 1 salon créé par jour » redisait « Salons créés aujourd'hui 0 sur 1 » juste
    // au-dessus (retour du propriétaire du 10 décembre) ; la ligne ne reste que pour Plus et Pro.
    ...(SALONS[tier].parJour > 0 ? [] : [{ id: "salons", lib: t("offers.cmp.salons"), val: t("offers.cmp.illimite") }]),
    { id: "places", lib: t("account.cap.places"), val: String(etat?.limites.places ?? SALONS[tier].places) },
    { id: "appels", lib: t("offers.calls.label"), val: appels(tier) },
  ]);

</script>

<Section id="sec-capacites" titre={t("account.section.capacities")}>
  <!-- Votre offre (CarteCompte), en tête de la section (4 décembre : l'offre dite une seule fois). -->
  {@render children?.()}
  <div class="quotas" data-capacites={tier}><Quotas {quotas} forme="tableau" /></div>
  {#if tier !== "free"}<p class="note info-note" data-cap-go-note>{t("account.cap.go.estime")}</p>{/if}
  <ul class="groupe limites" aria-label={t("account.cap.fixes")}>
    {#each pastilles as p (p.id)}
      <li data-cap={p.id}><span class="pl">{p.lib}</span> <b data-cap-val>{p.val}</b></li>
    {/each}
  </ul>
</Section>

<style>
  /* Jauges du jour dans le même cadre que les limites (retour du 12 décembre : un seul style). */
  .quotas {
    min-width: 0;
    padding: var(--sp-3) var(--sp-4);
    border-radius: var(--r-lg);
    background: var(--surface-1);
    box-shadow: inset 0 0 0 1px var(--hair);
  }
  .note {
    margin: var(--sp-2) 0 0;
    color: var(--text-2);
    font-size: var(--fs-small);
    line-height: var(--lh-small);
  }
  /* Limites fixes : une ligne par réglage (point D du 9 décembre), libellé à gauche, valeur à
     droite ; une valeur longue (appels) passe sous le libellé. */
  .limites {
    margin-block-start: var(--sp-3);
  }
  .limites li {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 2px var(--sp-3);
    min-height: 44px;
    align-content: center;
    box-sizing: border-box;
  }
  .pl {
    color: var(--text-2);
  }
  .limites b {
    color: var(--text);
    font-weight: 600;
    text-align: end;
    overflow-wrap: anywhere;
  }
  /* Appels (Gratuit) : la règle tient en une phrase, posée sous le libellé, alignée à gauche. */
  .limites li[data-cap="appels"] {
    flex-direction: column;
    align-items: flex-start;
    padding-block: var(--sp-2);
  }
  .limites li[data-cap="appels"] b {
    text-align: start;
  }
</style>
