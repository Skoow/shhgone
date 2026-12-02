<script lang="ts">
  // Offres (page à part, pages séparées) : rythme, cartes courtes (prix, ligne-clé) et comparatif
  // aligné qui porte seul le détail, panneau de paiement à droite (ui/OffersCheckout.svelte, lot 2
  // de l'audit de design).
  // Retour du prestataire de paiement (/pricing/return, conception du paiement §2 point 5) : même
  // page, l'état du paiement à la place du choix des offres (rendu au navigateur seulement).
  // « /pricing/buy » (routes/Achat.svelte, D42-65) : la même page dans l'application, avec le
  // compte (`compte`) et l'offre choisie (`offre`).
  import type { Achat } from "../app/router.svelte";
  import { t } from "../i18n/i18n.svelte";
  import OffersCheckout, { type CompteAchat } from "../ui/OffersCheckout.svelte";
  import OffersReturn from "../ui/OffersReturn.svelte";
  import PageHeader from "../ui/PageHeader.svelte";

  let { compte, offre = null }: { compte?: CompteAchat; offre?: Achat | null } = $props();
  const retour = typeof location !== "undefined" && /\/pricing\/return\/?$/.test(location.pathname);
</script>

<article class="offers" aria-labelledby="offers-title">
  <PageHeader id="offers-title" size="display" title={retour ? t("offers.ret.title") : t("offers.title")} lede={retour ? undefined : t("offers.lede")} />
  {#if retour}<OffersReturn />{:else}<OffersCheckout {compte} {offre} />{/if}
</article>

<style>
  .offers {
    display: grid;
    gap: var(--sp-5);
    max-width: 72rem;
    padding-block: var(--sp-5) var(--sp-7);
  }
  /* Grand écran : toute la largeur du contenu, comme l'en-tête pleine largeur (ui/base.css). */
  @media (min-width: 1100px) {
    .offers {
      max-width: none;
      gap: var(--sp-6);
    }
  }
</style>
