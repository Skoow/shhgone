<script lang="ts">
  // Carte « Votre compte » (conception compte §11, §21.15.3 ; monté seulement avec
  // __COMPTES__) : ancienneté (« Membre »), palier et limites (du serveur, GET /api/account),
  // offre, bannissement avec sa date et son motif. Les limites du palier confirmé
  // (3 salons, 10 places) sont celles du serveur (conception §11), rappelées ici pour un compte
  // récent, qui ne les reçoit pas encore.
  // Trois états : chargement (squelette), état reçu, ou erreur (`erreur`) avec « Réessayer ».
  // L'erreur est dite DANS la carte : avant le 25 novembre, elle partait dans un bandeau en haut
  // de page et la carte restait en squelette pour toujours (« comme en chargement »).
  // Offre (28 novembre ; bug : la carte disait toujours « Gratuit », elle lisait `profil.pass`,
  // que rien n'écrit) : lue comme la suppression du compte, dans le coffre privé et la base des pass
  // de l'appareil (offresDuCompte()), lecture locale seulement : aucune requête ne relie le pass au
  // compte. Seule cette carte parle de l'offre dans l'espace compte (décision du propriétaire).
  // Rien à gérer ici (D42-44) : un achat = une période, l'offre s'arrête seule à sa date de fin.
  import { account, offresDuCompte, type OffreCompte, type EtatServeur } from "../../account/session.svelte";
  import { followLink, href } from "../../app/router.svelte";
  import { getLang, t, type Key } from "../../i18n/i18n.svelte";
  import Banner from "../../ui/Banner.svelte";
  import Button from "../../ui/Button.svelte";
  import { jourLong } from "./erreurs";

  type Props = { etat: EtatServeur | null; erreur?: string; onretry?: () => void };
  let { etat, erreur = "", onretry }: Props = $props();

  // Relu quand le coffre privé change (ouverture de session, pass rangé) ; une lecture dépassée est ignorée.
  let offres = $state.raw<OffreCompte[]>([]);
  let lecture = 0;
  function relire(): void {
    const n = ++lecture;
    offresDuCompte()
      .then((l) => void (n === lecture && (offres = l)))
      .catch(() => undefined);
  }
  $effect(() => {
    void account.prive;
    relire();
  });
  const offre = $derived(offres[0]);
  /** Dernier jour valable (`fin` exclue) en toutes lettres. */
  const jusqua = (fin: string) => new Intl.DateTimeFormat(getLang(), { dateStyle: "long", timeZone: "UTC" }).format(new Date(Date.parse(fin + "T00:00:00Z") - 86_400_000));
  function libelle(a: OffreCompte): string {
    const base = t(a.offre === "pro" ? "paid.badge.pro" : "paid.badge.plus");
    const nom = a.offert ? t("account.card.gift", { offre: base }) : base;
    return a.fin ? t("account.card.sub", { offre: nom, date: jusqua(a.fin) }) : t("account.card.sub.nodate", { offre: nom });
  }

  /** « 2026-11-14 » → « 14 novembre 2026 » (toujours avec l'année). */
  function jourAvecAnnee(iso: string): string {
    const d = new Date(`${iso}T00:00:00Z`);
    return Number.isNaN(d.getTime()) ? iso : new Intl.DateTimeFormat(getLang(), { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(d);
  }
</script>

<div class="carte" aria-busy={etat === null && !erreur ? "true" : undefined} data-carte-compte>
  <p class="titre">{t("account.card.title")}</p>
  {#if etat}
    <p>{t("account.card.since", { date: jourAvecAnnee(etat.creeLe) })}</p>
    <p class="val">
      {#if etat.palier === "neuf"}
        {t("account.card.neuf", { salons: etat.limites.salons, places: etat.limites.places, heures: etat.limites.heures, date: etat.confirmeLe ? jourLong(etat.confirmeLe) : "" })}
      {:else}
        {t("account.card.confirme", { salons: etat.limites.salons, places: etat.limites.places })}
      {/if}
    </p>
    {#if etat.banniJusqu}
      <Banner kind="warn">{t("account.banned", { date: jourLong(etat.banniJusqu), motif: t(`report.cat.${etat.banniMotif ?? 10}` as Key), id: etat.banniId ?? "" })}</Banner>
    {/if}
  {:else if erreur}
    <p class="err" role="alert" data-carte-erreur>{erreur}</p>
    {#if onretry}<div><Button variant="secondary" dense onpress={onretry}>{t("account.card.retry")}</Button></div>{/if}
  {:else}
    <p class="sq" aria-hidden="true"></p>
    <p class="sq court" aria-hidden="true"></p>
  {/if}
  <!-- Offre : coffre privé et appareil (lecture locale), jamais au serveur ; toujours montré. -->
  <p class="plan" data-carte-offre={offre ? offre.offre : "gratuit"}>
    <span class={{ offre: !!offre }} data-carte-offre-texte>{offre ? libelle(offre) : t("account.card.free")}</span>
    <a class="lien" href={href("/pricing")} onclick={(e) => followLink(e, "/pricing")}>{t("account.offers")}</a>
  </p>
</div>

<style>
  .carte {
    display: grid;
    gap: var(--sp-2);
    padding: var(--sp-4);
    border-radius: var(--r-lg);
    background: var(--surface-1);
    box-shadow: inset 0 0 0 1px var(--hair);
    min-width: 0;
  }
  p {
    margin: 0;
  }
  .titre {
    font-weight: 600;
  }
  .val {
    color: var(--text-2);
    font-size: var(--fs-small);
    line-height: var(--lh-small);
  }
  .err {
    color: var(--danger);
    font-size: var(--fs-small);
  }
  .plan {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-2) var(--sp-4);
  }
  .offre {
    font-weight: 600;
  }
  .sq {
    height: 1em;
    border-radius: 6px;
    background: var(--surface-2);
  }
  .sq.court {
    width: 60%;
  }
</style>
