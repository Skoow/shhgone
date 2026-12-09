<script lang="ts">
  // Réglages du salon : règle d'effacement (tout participant, v3 §5), puis pour le
  // créateur : places, renouvellement, nouvelle invitation (étapes (a) puis (d) à (h) ; le salon peut raccourcir : dit avant de confirmer, §14.7),
  // destruction (le créateur seul, D42-62) ; pour tous : « Quitter » ; pour un participant
  // (jamais le créateur) : « Signaler ce salon » (feuille de signalement, puis départ, spec §39.5).
  import { t, getLang } from "../../i18n/i18n.svelte";
  import { texteDebit } from "../../ui/debit-texte";
  import { href } from "../../app/router.svelte";
  import { heureDeFin } from "../../salon/heure";
  import * as S from "../../salon/salon.svelte";
  import { DUREES, PLACES_MAX, PLACES_MIN, offreDeDuree, type Duree } from "../../salon/creation";
  import { SALONS } from "../../limits";
  type Regle = 0 | 1 | 2 | 3;
  import Segmented from "../../ui/Segmented.svelte";
  import Stepper from "../../ui/Stepper.svelte";
  import Button from "../../ui/Button.svelte";
  import InlineConfirm from "../../ui/InlineConfirm.svelte";
  import CopyField from "../../ui/CopyField.svelte";
  import QrCode from "../../ui/QrCode.svelte";
  import ReportSheet from "../../ui/ReportSheet.svelte";

  const vue = S.vue;
  const lang = $derived(getLang());
  const regles = $derived(([1, 2, 3] as const).map((r) => ({ value: r, label: t(`salon.regle.${r}`) })));
  let regle = $state<Regle>((void vue.rev, S.regleCourante()));
  $effect(() => {
    void vue.rev;
    regle = S.regleCourante();
  });
  let places = $state(vue.places);
  let duree = $state<Duree>(24);
  let message = $state("");
  let signalement = $state(false);
  // Durées du renouvellement (décision du propriétaire du 6 décembre) : celles de l'offre gardée
  // sur cet appareil (3 jours : Plus ; 7 jours : Pro) ; les autres visibles, inactives, avec le nom
  // de l'offre. Le serveur vérifie l'offre du compte créateur (409 palier).
  const maxHeures = $derived(SALONS[vue.offreSalon].heures);
  const durees = $derived(
    DUREES.map((d) => {
      const o = d > maxHeures ? offreDeDuree(d) : null;
      return { value: d, label: d % 24 === 0 && d > 24 ? t("paid.days", { n: d / 24 }) : t("salon.new.hours", { n: d }), disabled: o !== null, note: o ? t(`paid.badge.${o}`) : undefined };
    }),
  );
  // Renouvellement (SALON-ACCES-12, 6 décembre) : nouvelle fin calculée comme le serveur
  // (maintenant + durée, au quart d'heure inférieur, `plancher15`), dite en heure ; refusé ici si
  // elle ne recule pas la fin (on effacerait toute la conversation pour rien).
  const QUART_MS = 15 * 60_000;
  const nouvelleFin = $derived((void vue.rev, Math.floor((Date.now() + duree * 3_600_000) / QUART_MS) * QUART_MS));
  const renouvelerInutile = $derived(nouvelleFin <= vue.finMs);
  // Places (SALON-ACCES-18) : jamais moins que les places déjà prises (membres du groupe, comme le
  // serveur qui refuse sinon) ; « Enregistrer » seulement si la valeur a changé.
  const placesMin = $derived((void vue.rev, Math.min(PLACES_MAX, Math.max(PLACES_MIN, S.conversation()?.membres.length ?? 0))));

  function choisir(r: Regle): void {
    regle = r;
    if (r !== S.regleCourante()) S.changerRegle(r);
  }
  // « Détruire le salon » (créateur) : sur un échec (429, coupure réseau, serveur), l'erreur est
  // dite avec « Réessayer » (la confirmation est déjà donnée) ; « détruit » n'est jamais affiché
  // ici : la fin du salon arrive par le serveur (0x05 détruit), comme chez les autres membres.
  let echecDestruction = $state(false);
  let destructionEnCours = $state(false);
  async function detruire(): Promise<void> {
    if (destructionEnCours) return;
    destructionEnCours = true;
    echecDestruction = false;
    try {
      echecDestruction = !(await S.detruire());
    } finally {
      destructionEnCours = false;
    }
  }
  function erreur(code: string | null): string {
    if (code === null) return "";
    if (code === "occupied" || code === "offre_requise" || code === "palier") return t(`salon.gestion.err.${code}`);
    // Limite générale des requêtes de la connexion (429 « rate », 7 décembre ; attente : debit.ts).
    if (code === "rate") return texteDebit();
    return t("salon.gestion.err.generique");
  }
</script>

<section class="bloc" aria-labelledby="regle-t">
  <h2 id="regle-t">{t("salon.regle.titre")}</h2>
  <div role="radiogroup" aria-labelledby="regle-t" class="regles">
    {#each regles as r (r.value)}
      <button type="button" role="radio" aria-checked={regle === r.value} onclick={() => choisir(r.value)}>{r.label}</button>
    {/each}
  </div>
  <details class="plus">
    <summary><span aria-hidden="true">ⓘ </span>{t("salon.code.plus")}</summary>
    <p class="note info-note">{t("salon.regle.aide")}</p>
    <p class="note info-note">{t("salon.regle.honnete")}</p>
  </details>
</section>

{#if vue.createur}
  <section class="bloc" aria-labelledby="gestion-t">
    <h2 id="gestion-t">{t("salon.gestion.titre")}</h2>
    <div class="ligne">
      <Stepper label={t("salon.gestion.places")} bind:value={places} min={placesMin} max={PLACES_MAX} />
      <Button variant="secondary" dense disabled={places === vue.places} onpress={async () => {
          const e = await S.reglerPlaces(places);
          message = e === null ? t("salon.gestion.places.fait") : erreur(e);
        }}>{t("salon.gestion.places.ok")}</Button>
    </div>
    {#if placesMin > PLACES_MIN}<p class="note info-note" data-places-min>{t("salon.gestion.places.min", { n: placesMin })}</p>{/if}
    {#if vue.offrePayante}
    <Segmented label={t("salon.gestion.renouveler.duree")} options={durees} bind:value={duree} columns={3} />
    {#if renouvelerInutile}
      <p class="note info-note" data-renouveler-inutile>{t("salon.gestion.renouveler.inutile")}</p>
    {:else}
    <InlineConfirm
      label={t("salon.gestion.renouveler")}
      message={t("salon.gestion.renouveler.confirm", { nouvelle: heureDeFin(nouvelleFin, Date.now(), lang), avant: heureDeFin(vue.finMs, Date.now(), lang) })}
      confirmLabel={t("salon.gestion.renouveler")}
      kind="warn"
      triggerVariant="secondary"
      onconfirm={async () => {
        const e = await S.renouveler(duree);
        message = e === null ? t("salon.gestion.renouveler.fait", { heure: heureDeFin(vue.finMs, Date.now(), lang) }) : erreur(e);
      }}
    />
    {/if}
    {:else}
      <!-- Offre gratuite (D42-64) : pas de bouton, la raison et les offres (nouvel onglet : le salon reste ouvert ici). -->
      <p class="note" data-renouveler-offre>{t("salon.gestion.renouveler.offre")} <a href={href("/pricing")} target="_blank" rel="noopener">{t("salon.gestion.renouveler.offres")}<span class="sr-only"> {t("salon.ready.kept.newTab")}</span></a></p>
    {/if}
    <InlineConfirm
      label={t("salon.invitation.nouvelle")}
      message={t("salon.invitation.confirm")}
      confirmLabel={t("salon.invitation.nouvelle")}
      kind="warn"
      triggerVariant="secondary"
      onconfirm={async () => {
        message = erreur(await S.exclureSiege());
      }}
    />
    {#if message}<p class="note" role="status">{message}</p>{/if}
  </section>
{/if}

{#if vue.createur && vue.nouvelleInvitation}
  <!-- Nouvelle invitation (§39.13) : affichée ici, jamais placée dans la barre d'adresse. -->
  <section class="bloc" aria-labelledby="invitation-t">
    <h2 id="invitation-t">{t("salon.invitation.titre")}</h2>
    <p class="note info-note">{t("salon.invitation.note")}</p>
    {#if vue.nouvelleInvitation.sansColis.length > 0}
      <!-- Entrée libre (D42-113) : les autres membres suivent seuls ; ceux-ci n'ont pas de clé de retour. -->
      <p class="note info-note" data-sans-colis>{t("salon.invitation.sansColis", { n: vue.nouvelleInvitation.sansColis.length })}</p>
    {/if}
    <CopyField label={t("salon.ready.link")} value={vue.nouvelleInvitation.lien} />
    <div class="qr"><QrCode text={vue.nouvelleInvitation.lien} label={t("salon.ready.link")} /></div>
    <CopyField label={t("salon.ready.password")} value={vue.nouvelleInvitation.mdp} whole />
    <p class="note info-note">{t("salon.ready.password.hint")}</p>
    <div><Button variant="ghost" dense onpress={() => {
        vue.nouvelleInvitation = null;
      }}>{t("salon.invitation.masquer")}</Button></div>
  </section>
{/if}

<section class="bloc fin">
  {#if vue.createur}
    <InlineConfirm label={t("salon.gestion.detruire")} message={t("salon.gestion.detruire.confirm")} confirmLabel={t("salon.gestion.detruire")} kind="danger" triggerVariant="danger" onconfirm={detruire} />
    {#if echecDestruction}
      <p class="note" role="alert" data-detruire-echec>{t("salon.end.detruire.err")}</p>
      <div><Button variant="danger" dense disabled={destructionEnCours} onpress={detruire}>{t("common.retry")}</Button></div>
    {/if}
  {/if}
  <!-- « Quitter le salon » : dans le « ⋮ » de l'en-tête seulement (9 décembre, J2 et K1). -->
  <!-- Signaler (2 décembre) : bouton à part, jamais pour le créateur ; la feuille de signalement
       (catégories) dit qu'on quitte le salon en signalant (une voix par place : le jeton est
       oublié aussitôt, §39.5). -->
  {#if !vue.createur}
    <Button variant="ghost" onpress={() => void (signalement = true)}>{t("salon.report.open")}</Button>
  {/if}
</section>
{#if !vue.createur}
  <ReportSheet bind:open={signalement} sorte="salon" onconfirm={async (c) => ((await S.quitterEtSignaler(c)) ? null : t("salon.gestion.err.generique"))} />
{/if}

<style>
  .bloc {
    display: grid;
    gap: var(--sp-3);
    margin-top: var(--sp-5);
  }
  h2 {
    margin: 0;
    font-size: 1rem;
  }
  /* Contrôle segmenté sur UNE ligne (9 décembre, K) : défile de côté s'il manque de place. */
  .regles {
    display: flex;
    flex-wrap: nowrap;
    overflow-x: auto;
    scrollbar-width: none;
    padding: 3px;
    border-radius: 999px;
    background: var(--surface-3);
  }
  .regles button {
    flex: 1 0 auto;
    min-height: 44px;
    padding: 0 var(--sp-3);
    border: 0;
    border-radius: 999px;
    white-space: nowrap;
    background: transparent;
    color: var(--text);
    font: inherit;
    cursor: pointer;
  }
  .regles button[aria-checked="true"] {
    background: var(--surface-1);
    box-shadow: 0 1px 3px rgb(0 0 0 / 0.16);
    font-weight: 600;
  }
  .plus summary {
    min-height: 44px;
    display: flex;
    align-items: center;
    cursor: pointer;
    color: var(--text-2);
    font-size: var(--fs-small);
  }
  .regles button:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  .ligne {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-3);
  }
  .note {
    margin: 0;
    color: var(--text-2);
    font-size: 0.875rem;
  }
  .qr {
    justify-self: center;
    width: 100%;
    max-width: 220px;
  }
  .fin {
    justify-items: start;
  }
</style>
