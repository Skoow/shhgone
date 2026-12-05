<script lang="ts">
  // « Mes capacités » (D42-82 ; cadrans D42-84 ; simplifiés par D42-87 et D42-89, décisions du
  // propriétaire du 3 décembre ; monté seulement avec __COMPTES__, dans Paramètres). Deux cadrans,
  // les seuls compteurs qui se consomment (ui/capacites.ts) : partages du jour (Gratuit, lus au
  // serveur sans session) ou Go du mois (Plus, Pro, estimés sur l'appareil, sans requête), et
  // salons ouverts (GET /api/account, `etat`). Puis les limites fixes de l'offre en pastilles
  // (taille, durée, ouvertures, places, appels) et « Comparer Gratuit, Plus et Pro », replié.
  import type { Snippet } from "svelte";
  import { account, goDuCompte, offresDuCompte, type EtatServeur, type OffreCompte } from "../../../account/session.svelte";
  import { formatBytes, formatDuration } from "../../../i18n/format";
  import { getLang, t } from "../../../i18n/i18n.svelte";
  import { freeDayToday } from "../../../index";
  import { APPEL_ATTENTE_MIN, APPEL_GRATUIT_MIN, CREATES_PER_DAY, PAID, SALONS, limitesDe, type Formule } from "../../../limits";
  import Cadran from "../../../ui/Cadran.svelte";
  import { cadranPartages, cadranSalons } from "../../../ui/capacites";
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

  /** Jetons (100 Mo) restants ce mois-ci, estimés sur l'appareil ; null : inconnus. */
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

  // Partages gratuits restants du jour de cette connexion : lus une fois à l'arrivée (null : inconnu).
  let creations = $state<number | null>(null);
  $effect(() => {
    if (!offreLue || tier !== "free") return;
    let vivant = true;
    void freeDayToday(location.origin).then((j) => void (vivant && (creations = j?.creations ?? null)));
    return () => {
      vivant = false;
    };
  });

  const lang = $derived(getLang());
  const cadrans = $derived([cadranPartages(tier, creations, go, lang), ...(etat ? [cadranSalons(etat)] : [])]);

  const duree = (f: Formule) => {
    const h = Math.max(...limitesDe(f).ttlHours);
    return h >= 48 && h % 24 === 0 ? t("paid.days", { n: h / 24 }) : formatDuration(h * 3600, lang);
  };
  const appels = (f: Formule) => (f === "free" ? t("offers.calls.libre", { min: APPEL_GRATUIT_MIN, attente: APPEL_ATTENTE_MIN }) : t("offers.calls.illimite"));
  // Limites fixes de l'offre : pastilles. Places : celles du serveur (etat) dès qu'elles sont lues.
  const pastilles = $derived([
    { id: "taille", lib: t("offers.card.size"), val: formatBytes(limitesDe(tier).contentMax, lang) },
    { id: "duree", lib: t("offers.card.ttl"), val: duree(tier) },
    { id: "ouvertures", lib: t("offers.card.opens"), val: String(limitesDe(tier).maxOpens) },
    { id: "places", lib: t("account.cap.places"), val: String(etat?.limites.places ?? SALONS[tier].places) },
    { id: "appels", lib: t("offers.calls.label"), val: appels(tier) },
  ]);

  // Comparaison des trois offres (fermée par défaut) : le tableau des offres (D42-87).
  const offresCmp = ["free", "plus", "pro"] as const;
  const lignesCmp = $derived([
    { k: t("account.cap.shares"), v: (f: Formule) => (f === "free" ? t("offers.cmp.perDay", { n: CREATES_PER_DAY }) : t("offers.cmp.perPeriod", { n: PAID[f].goMois })) },
    { k: t("offers.card.size"), v: (f: Formule) => formatBytes(limitesDe(f).contentMax, lang) },
    { k: t("offers.card.ttl"), v: duree },
    { k: t("offers.card.opens"), v: (f: Formule) => String(limitesDe(f).maxOpens) },
    { k: t("account.cap.salons"), v: (f: Formule) => String(SALONS[f].ouverts) },
    { k: t("account.cap.places"), v: (f: Formule) => String(SALONS[f].places) },
    { k: t("offers.calls.label"), v: appels },
  ]);
</script>

<Section id="sec-capacites" titre={t("account.section.capacities")}>
  <!-- Votre offre (CarteCompte), en tête de la section (4 décembre : l'offre dite une seule fois). -->
  {@render children?.()}
  <div class="cadrans" data-capacites={tier}>
    {#each cadrans as c (c.id)}
      <Cadran id={c.id} lib={c.lib} reste={c.reste} max={c.max} texteReste={c.texteReste} unite={c.unite} details={c.details} texte={c.texte} />
    {/each}
  </div>
  {#if tier !== "free"}<p class="note" data-cap-go-note>{t("account.cap.go.estime")}</p>{/if}
  <ul class="pastilles" aria-label={t("account.cap.fixes")}>
    {#each pastilles as p (p.id)}
      <li data-cap={p.id}><span class="pl">{p.lib}</span> <b data-cap-val>{p.val}</b></li>
    {/each}
  </ul>
  <details class="cmp" data-cap-cmp>
    <summary>{t("account.cap.cmp")}</summary>
    <div class="tw">
      <table>
        <thead>
          <tr>
            <td></td>
            {#each offresCmp as f (f)}<th scope="col" class={[f === tier && "moi"]}>{f === "free" ? t("offers.free") : t(`paid.badge.${f}`)}</th>{/each}
          </tr>
        </thead>
        <tbody>
          {#each lignesCmp as r (r.k)}
            <tr>
              <th scope="row">{r.k}</th>
              {#each offresCmp as f (f)}<td class={["num", f === tier && "moi"]}>{r.v(f)}</td>{/each}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </details>
</Section>

<style>
  .cadrans {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--sp-3);
    max-width: 26rem;
  }
  .note {
    margin: var(--sp-2) 0 0;
    color: var(--text-2);
    font-size: var(--fs-small);
    line-height: var(--lh-small);
  }
  .pastilles {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-2);
    margin: var(--sp-4) 0 0;
    padding: 0;
    list-style: none;
  }
  .pastilles li {
    min-width: 0;
    max-width: 100%;
    padding: 6px var(--sp-3);
    border-radius: var(--r-pill);
    background: var(--surface-1);
    box-shadow: inset 0 0 0 1px var(--hair);
    font-size: var(--fs-small);
    line-height: var(--lh-small);
    overflow-wrap: anywhere;
  }
  .pl {
    color: var(--text-2);
  }
  .pastilles b {
    color: var(--text);
    font-weight: 600;
  }
  .cmp {
    margin-top: var(--sp-4);
    font-size: var(--fs-small);
    line-height: var(--lh-small);
  }
  summary {
    cursor: pointer;
    color: var(--text-2);
    width: fit-content;
    padding: var(--sp-1) 0;
  }
  summary:hover {
    color: var(--text);
  }
  .tw {
    overflow-x: auto;
    margin-top: var(--sp-2);
  }
  table {
    width: 100%;
    border-collapse: collapse;
  }
  th,
  td {
    padding: 6px var(--sp-2);
    text-align: left;
    border-bottom: 1px solid var(--hair);
    font-weight: 400;
  }
  thead th {
    color: var(--text-2);
    font-weight: 600;
  }
  tbody th {
    color: var(--text-2);
  }
  .moi {
    color: var(--text);
    font-weight: 600;
  }
</style>
