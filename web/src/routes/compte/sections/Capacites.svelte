<script lang="ts">
  // « Mes capacités » (D42-82 ; monté seulement avec __COMPTES__, dans Paramètres). Barres de
  // quota en tableau compact (style C, demande du propriétaire du 9 décembre, remplacent les
  // cadrans de D42-84 et D42-89 ; ui/quotas.ts) : Gratuit, envois du jour (lus au serveur sans
  // session), salons créés aujourd'hui (liste du compte), fichiers des salons ; Plus, Pro, envois
  // du mois (estimés sur l'appareil, sans requête), du jour, fichiers des salons. Puis les limites fixes de l'offre
  // (taille, durée, salons créés par jour, places, appels). Une seule grille pour tout le bloc (audit
  // visuel M5) : libellé à gauche, valeur à droite, barre dessous ; la règle des appels dans le « i ».
  // Plus de comparatif des offres (demande du propriétaire du 5 décembre : la page Offres le fait).
  import { account, goDuCompte, offresDuCompte, salonsCreesAujourdhui, type EtatServeur, type OffreCompte } from "../../../account/session.svelte";
  import { formatBytes, formatDuration } from "../../../i18n/format";
  import { getLang, t } from "../../../i18n/i18n.svelte";
  import { freeDayToday } from "../../../index";
  import { APPEL_ATTENTE_MIN, APPEL_GRATUIT_MIN, SALONS, limitesDe, type Formule } from "../../../limits";
  import { lireListeGardee } from "../../../storage/partages.svelte";
  import Quotas from "../../../ui/Quotas.svelte";
  import { quotasDe } from "../../../ui/quotas";
  import CarteCompte from "../CarteCompte.svelte";
  import Section from "./Section.svelte";

  type Props = { etat: EtatServeur | null; erreurEtat: string; onrecharger: () => void };
  let { etat, erreurEtat, onrecharger }: Props = $props();

  // Relu quand le coffre privé change (ouverture de session, pass rangé) ; une lecture dépassée est ignorée.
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
  $effect(lireListeGardee);
  const salonsAujourdhui = $derived(salonsCreesAujourdhui());
  const quotas = $derived(quotasDe(tier, { octetsJour, octetsMax, go, salonsAujourdhui }, lang));

  const duree = (f: Formule) => {
    const h = Math.max(...limitesDe(f).ttlHours);
    return h >= 48 && h % 24 === 0 ? t("paid.days", { n: h / 24 }) : formatDuration(h * 3600, lang);
  };
  const appels = (f: Formule) => (f === "free" ? t("account.cap.appels", { min: APPEL_GRATUIT_MIN }) : t("offers.cmp.illimite")); // D42-111 : sans limite avec Plus et Pro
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
  <CarteCompte offre={offres[0]} {go} {etat} erreur={erreurEtat} onretry={onrecharger} />
  <div class="cap" data-capacites={tier}>
    <Quotas {quotas} forme="tableau" />
    <ul class="limites" aria-label={t("account.cap.fixes")}>
      {#each pastilles as p (p.id)}
        <li data-cap={p.id}><span class="pl">{p.lib}</span> <b data-cap-val>{p.val}</b></li>
      {/each}
    </ul>
  </div>
  {#if tier === "free"}<p class="info-note" data-cap-appels-info>{t("account.cap.appels.info", { attente: APPEL_ATTENTE_MIN })}</p>{/if}
  {#if tier !== "free"}<p class="info-note" data-cap-go-note>{t("account.cap.go.estime")}</p>{/if}
</Section>

<style>
  /* Jauges du jour et limites fixes : une carte, une ligne par réglage, séparées par un filet. */
  .cap {
    min-width: 0;
    padding: 0 var(--sp-4);
    border-radius: var(--r-lg);
    background: var(--surface-1);
    box-shadow: inset 0 0 0 1px var(--hair);
  }
  .cap :global(li) {
    min-height: 44px;
    padding-block: var(--sp-3);
    box-sizing: border-box;
  }
  .cap :global(li + li),
  .limites {
    border-top: 1px solid var(--hair);
  }
  .limites {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .limites li {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--sp-3);
  }
  .cap :global(.lib),
  .pl {
    color: var(--text-2);
  }
  .cap :global(.val),
  .limites b {
    color: var(--text);
    font-weight: 600;
    text-align: end;
  }
</style>
