<script lang="ts">
  // « Mes capacités » (D42-82 ; cadrans D42-84, demande du propriétaire, 3 décembre ; monté
  // seulement avec __COMPTES__, dans la page Compte). Un cadran par limite qui se consomme
  // (utilisé, reste, limite, retour), les limites fixes en pastilles, et une comparaison discrète
  // Gratuit, Plus, Pro. Valeurs fixes : constantes de limits.ts (comparées au code Go). Restes lus
  // au serveur sans rien écrire : partages et octets gratuits du jour de CETTE connexion
  // (GET /api/shares/day-left, sans session), salons du jour ou du mois du compte
  // (GET /api/account, `etat`) ; Go des offres payantes estimés sur l'appareil (goDuCompte,
  // aucune requête : les lire au serveur relierait le pass au compte).
  import { account, goDuCompte, offresDuCompte, type EtatServeur, type OffreCompte } from "../../../account/session.svelte";
  import { formatBytes, formatClock, formatDuration } from "../../../i18n/format";
  import { getLang, t } from "../../../i18n/i18n.svelte";
  import { freeDayToday } from "../../../index";
  import { CONTENT_MAX, CREATES_PER_DAY, MAX_ITEMS, MAX_OPENS, PAID, SALONS_OUVERTS, SALONS_OUVERTS_GRATUIT, SALONS_PAR_JOUR, SALONS_PAR_MOIS, limitesDe } from "../../../limits";
  import { goDeJetons } from "../../../engine/pure";
  import { texteGo } from "../../../paiement/go";
  import Cadran from "../../../ui/Cadran.svelte";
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
    return formatClock(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1), lang);
  });
  /** « 2027-01-03 » → « 3 janv. » (jour de la remise à neuf, UTC). */
  const leJour = (iso: string) => new Intl.DateTimeFormat(lang, { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
  const lim = $derived(limitesDe(tier));
  const nombre = (n: number) => new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(n);

  type C = { id: string; lib: string; utilise: number | null; max: number; reste: string; unite?: string; limite: string; retour?: string; /** « utilisé » déjà mis en forme (octets). */ utiliseTexte?: string };
  const cadrans = $derived.by((): C[] => {
    const l: C[] = [];
    if (tier !== "free") {
      const max = PAID[tier].goMois;
      const r = go === null ? null : Math.min(max, goDeJetons(go.reste));
      l.push({
        id: "go",
        lib: t("account.cap.g.go"),
        utilise: r === null ? null : Math.max(0, max - r),
        max,
        reste: go === null ? "—" : texteGo(go.reste),
        unite: "Go",
        limite: `${max} Go`,
        ...(go ? { retour: t("account.cap.g.date", { date: leJour(go.recharge) }) } : {}),
      });
    }
    const c = jour?.creations ?? null;
    l.push({ id: "partages", lib: t("account.cap.g.shares"), utilise: c === null ? null : CREATES_PER_DAY - Math.min(c, CREATES_PER_DAY), max: CREATES_PER_DAY, reste: c === null ? "—" : String(c), limite: String(CREATES_PER_DAY), retour: t("account.cap.g.heure", { heure: minuit }) });
    const maxOctets = CREATES_PER_DAY * CONTENT_MAX;
    l.push({
      id: "octets",
      lib: t("account.cap.g.bytes"),
      utilise: jour ? maxOctets - Math.min(jour.octets, maxOctets) : null,
      max: maxOctets,
      reste: jour ? formatBytes(jour.octets, lang) : "—",
      limite: formatBytes(maxOctets, lang),
      utiliseTexte: jour ? formatBytes(maxOctets - Math.min(jour.octets, maxOctets), lang) : undefined,
      retour: t("account.cap.g.heure", { heure: minuit }),
    });
    if (etat) {
      const m = etat.salonsMois;
      if (m) l.push({ id: "salons-mois", lib: t("account.cap.g.roomsMonth"), utilise: m.max - m.reste, max: m.max, reste: String(m.reste), limite: String(m.max), retour: t("account.cap.g.date", { date: leJour(m.recharge) }) });
      else {
        const s = etat.salonsJour;
        l.push({ id: "salons-jour", lib: t("account.cap.g.roomsDay"), utilise: s === null ? null : SALONS_PAR_JOUR - Math.min(s, SALONS_PAR_JOUR), max: SALONS_PAR_JOUR, reste: s === null ? "—" : String(s), limite: String(SALONS_PAR_JOUR), retour: t("account.cap.g.heure", { heure: minuit }) });
      }
      const o = etat.limites.salons;
      l.push({ id: "salons", lib: t("account.cap.g.live"), utilise: Math.min(etat.salonsActifs, o), max: o, reste: String(Math.max(0, o - etat.salonsActifs)), limite: String(o) });
    }
    return l;
  });

  /** Phrase complète d'un cadran (lecteurs d'écran). */
  const texte = (c: C) =>
    c.utilise === null
      ? t("account.cap.g.sr.inconnu", { lib: c.lib, max: c.limite })
      : `${t("account.cap.g.sr", { lib: c.lib, reste: c.unite ? `${c.reste} ${c.unite}` : c.reste, max: c.limite })}${c.retour ? ` ${c.retour}${c.retour.endsWith(".") ? "" : "."}` : ""}`;
  const details = (c: C) => [
    c.utilise === null ? t("account.cap.g.limite", { max: c.limite }) : t("account.cap.g.utilise", { u: c.utiliseTexte ?? (c.unite ? `${nombre(c.utilise)} ${c.unite}` : nombre(c.utilise)), max: c.limite }),
    ...(c.retour ? [c.retour] : []),
  ];

  // Limites fixes : pastilles.
  const pastilles = $derived.by(() => {
    const h = Math.max(...lim.ttlHours);
    const p = [
      { id: "taille", lib: t("offers.card.size"), val: formatBytes(lim.contentMax, lang) },
      { id: "duree", lib: t("offers.card.ttl"), val: h >= 48 && h % 24 === 0 ? t("paid.days", { n: h / 24 }) : formatDuration(h * 3600, lang) },
      { id: "ouvertures", lib: t("offers.card.opens"), val: String(lim.maxOpens) },
      { id: "elements", lib: t("account.cap.items"), val: String(MAX_ITEMS) },
    ];
    if (etat) {
      p.push({ id: "places", lib: t("account.cap.places"), val: String(etat.limites.places) });
      p.push({ id: "salon-duree", lib: t("account.cap.roomTtl"), val: formatDuration(etat.limites.heures * 3600, lang) });
    }
    p.push({ id: "appels", lib: t("offers.calls.label"), val: tier === "free" ? t("offers.calls.libre") : t("offers.calls.illimite") });
    p.push({ id: "renouveler", lib: t("offers.renew.label"), val: tier === "free" ? t("offers.calls.no") : t("offers.calls.yes") });
    return p;
  });

  // Comparaison discrète des trois offres (fermée par défaut).
  const offresCmp = ["free", "plus", "pro"] as const;
  const jours = (f: (typeof offresCmp)[number]) => {
    const h = Math.max(...limitesDe(f).ttlHours);
    return h >= 48 ? t("paid.days", { n: h / 24 }) : formatDuration(h * 3600, lang);
  };
  const lignesCmp = $derived([
    { k: t("offers.card.size"), v: (f: (typeof offresCmp)[number]) => formatBytes(limitesDe(f).contentMax, lang) },
    { k: t("offers.card.ttl"), v: jours },
    { k: t("offers.card.opens"), v: (f: (typeof offresCmp)[number]) => String(f === "free" ? MAX_OPENS : PAID[f].opens) },
    { k: t("account.cap.cmp.go"), v: (f: (typeof offresCmp)[number]) => (f === "free" ? t("account.cap.cmp.free") : `${PAID[f].goMois} Go`) },
    { k: t("account.cap.cmp.rooms"), v: (f: (typeof offresCmp)[number]) => (f === "free" ? t("account.cap.cmp.roomsFree", { n: SALONS_PAR_JOUR }) : String(SALONS_PAR_MOIS[f])) },
    { k: t("account.cap.g.live"), v: (f: (typeof offresCmp)[number]) => String(f === "free" ? SALONS_OUVERTS_GRATUIT : SALONS_OUVERTS[f]) },
  ]);
</script>

<Section id="sec-capacites" titre={t("account.section.capacities")}>
  <div class="cadrans" data-capacites={tier}>
    {#each cadrans as c (c.id)}
      <Cadran id={c.id} lib={c.lib} utilise={c.utilise} max={c.max} reste={c.reste} unite={c.unite} details={details(c)} texte={texte(c)} />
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
    grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
    gap: var(--sp-3);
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
