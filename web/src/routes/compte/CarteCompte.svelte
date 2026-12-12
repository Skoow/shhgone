<script lang="ts">
  // Carte « Votre compte » (conception compte §11, §21.15.3 ; monté seulement avec
  // __COMPTES__) : « Membre depuis » (date de création), palier et limites (du serveur, GET /api/account),
  // offre. Plus de bannissement ici : un compte banni est effacé (D42-60). D42-87 : une seule ligne
  // des salons (ouverts à la fois, places), celle que le serveur rend ; plus de palier « confirmé »
  // différent ni de « nouveau salon par jour ».
  // Trois états : chargement (squelette), état reçu, ou erreur (`erreur`) avec « Réessayer ».
  // L'erreur est dite DANS la carte : avant le 25 novembre, elle partait dans un bandeau en haut
  // de page et la carte restait en squelette pour toujours (« comme en chargement »).
  // Offre (28 novembre ; bug : la carte disait toujours « Gratuit », elle lisait `profil.pass`,
  // que rien n'écrit) : lue comme la suppression du compte, dans le coffre privé et la base des pass
  // de l'appareil (offresDuCompte()), lecture locale seulement : aucune requête ne relie le pass au
  // compte. Seule cette carte parle de l'offre dans l'espace compte (décision du propriétaire).
  // Rien à gérer ici (D42-44) : un achat = une période, l'offre s'arrête seule à sa date de fin.
  // 2 décembre (D42-65, demande du propriétaire) : l'offre dans un encadré « Votre offre » à part,
  // au-dessus de la carte : nom en grand à sa couleur (comme la page Offres), ce qu'elle donne en
  // une ligne (chiffres de limits.ts), date de fin, « Voir les offres » (Gratuit) ou « Changer
  // d'offre » (Plus), rien pour Pro ni pour un accès offert.
  import { account, goDuCompte, offresDuCompte, type OffreCompte, type EtatServeur } from "../../account/session.svelte";
  import { followLink, href } from "../../app/router.svelte";
  import { getLang, t } from "../../i18n/i18n.svelte";
  import Button from "../../ui/Button.svelte";
  import { texteGo } from "../../paiement/go";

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
  // D42-81 : jauge « Il vous reste {n} Go ce mois-ci (jusqu'au …) », estimée sur cet appareil
  // (aucune requête : goDuCompte) ; rien tant que l'état du pass n'a jamais été lu ici.
  let go = $state.raw<{ reste: number; recharge: string } | null>(null);
  $effect(() => {
    const o = offre?.offre;
    go = null;
    if (!o) return;
    let vivant = true;
    goDuCompte(o)
      .then((g) => void (vivant && (go = g)))
      .catch(() => undefined);
    return () => {
      vivant = false;
    };
  });
  /** Dernier jour valable (`fin` exclue) en toutes lettres. */
  const jusqua = (fin: string) => new Intl.DateTimeFormat(getLang(), { dateStyle: "long", timeZone: "UTC" }).format(new Date(Date.parse(fin + "T00:00:00Z") - 86_400_000));
  function libelle(a: OffreCompte): string {
    const base = t(a.offre === "pro" ? "paid.badge.pro" : "paid.badge.plus");
    const nom = a.offert ? t("account.card.gift", { offre: base }) : base;
    return a.fin ? t("account.card.sub", { offre: nom, date: jusqua(a.fin) }) : t("account.card.sub.nodate", { offre: nom });
  }

  const tier = $derived<"free" | "plus" | "pro">(offre ? offre.offre : "free");
  const nomOffre = $derived(tier === "free" ? t("account.card.free") : t(`paid.badge.${tier}`));
</script>

<div class="pile" aria-busy={etat === null && !erreur ? "true" : undefined} data-carte-compte>
<!-- Votre offre : coffre privé et appareil (lecture locale), jamais au serveur ; toujours montrée.
     4 décembre : nom, date de fin et Go restants seulement ; ce que l'offre donne est dit une fois,
     dans les pastilles de « Mes capacités » ; « Membre depuis » est sous le pseudo. -->
<section class={["vo", tier]} aria-labelledby="vo-titre" data-votre-offre={tier}>
  <p class="vo-lbl" id="vo-titre">{t("account.offer.title")}</p>
  <p class="vo-nom" data-carte-offre={offre ? offre.offre : "gratuit"}>{nomOffre}</p>
  <!-- Gratuit : le nom est déjà lu juste au-dessus ; la copie reste pour les tests, cachée aux lecteurs d'écran (TRANS-19). -->
  {#if offre}<p class="vo-fin" data-carte-offre-texte>{libelle(offre)}</p>{:else}<p class="sr-only" aria-hidden="true" data-carte-offre-texte>{t("account.card.free")}</p>{/if}
  {#if offre && go}<p class="vo-donne vo-go" data-go-restants={go.reste}>{t("account.offer.go", { n: texteGo(go.reste), date: jusqua(go.recharge) })}</p>{/if}
  {#if tier === "free" || (tier === "plus" && !offre?.offert)}
    <a class="vo-btn" href={href("/pricing")} onclick={(e) => followLink(e, "/pricing")} data-voir-offres>{tier === "free" ? t("account.offers") : t("account.offer.change")}</a>
  {/if}
</section>
{#if !etat && erreur}
  <!-- État du compte (GET /api/account) pas lu : l'erreur est dite ici, avec « Réessayer ». -->
  <div class="carte">
    <p class="err" role="alert" data-carte-erreur>{erreur}</p>
    {#if onretry}<div><Button variant="secondary" dense onpress={onretry}>{t("account.card.retry")}</Button></div>{/if}
  </div>
{/if}
</div>

<style>
  .pile {
    display: grid;
    gap: var(--sp-4);
    min-width: 0;
  }
  /* Encadré « Votre offre » : couleur de l'offre, comme les colonnes de la page Offres. */
  .vo {
    --col: rgb(var(--grey-rgb) / 0.42);
    --col-bg: rgb(var(--grey-rgb) / 0.06);
    --nom: var(--text-2);
    /* Carte plus calme (retour du propriétaire du 12 décembre) : une ligne, le nom de l'offre à
       gauche, « Voir les offres » à droite, filet fin de la couleur de l'offre. */
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    column-gap: var(--sp-3);
    row-gap: 2px;
    padding: var(--sp-3) var(--sp-4);
    border-radius: var(--r-lg);
    background: var(--col-bg);
    box-shadow: inset 0 0 0 1px var(--col);
  }
  .vo > :not(.vo-btn) {
    grid-column: 1;
    margin: 0;
  }
  .vo-btn:not(#_) {
    grid-column: 2;
    grid-row: 1 / span 3;
    margin-top: 0;
  }
  .vo.plus {
    --col: rgb(var(--sky-rgb) / 0.75);
    --col-bg: rgb(var(--sky-rgb) / 0.08);
    --nom: var(--plus);
  }
  .vo.pro {
    --col: rgb(var(--deep-rgb) / 0.65);
    --col-bg: rgb(var(--deep-rgb) / 0.08);
    --nom: var(--pro);
  }
  .vo-go {
    color: var(--text);
    font-weight: 600;
  }
  .vo-lbl {
    color: var(--text-2);
    font-size: var(--fs-small);
    font-weight: 600;
  }
  .vo-nom {
    color: var(--nom);
    font-size: 1.25rem;
    font-weight: 750;
    line-height: 1.15;
    letter-spacing: -0.01em;
  }
  .vo-fin {
    font-weight: 600;
  }
  .vo-donne {
    color: var(--text-2);
    font-size: var(--fs-small);
    font-variant-numeric: tabular-nums;
  }
  .vo-btn {
    justify-self: start;
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    margin-top: var(--sp-2);
    padding: 0 var(--sp-4);
    border-radius: var(--r-pill);
    background: var(--surface-3);
    box-shadow: inset 0 0 0 1px var(--hair-2);
    color: var(--text);
    font-weight: 650;
    text-decoration: none;
  }
  .vo-btn:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  @media (forced-colors: active) {
    .vo {
      border: 1px solid CanvasText;
    }
  }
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
  .err {
    color: var(--danger);
    font-size: var(--fs-small);
  }
</style>
