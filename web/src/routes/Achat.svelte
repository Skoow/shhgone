<script lang="ts">
  // Achat d'une offre payante (/pricing/buy ; D42-65, décision du propriétaire du 2 décembre :
  // une offre s'achète avec un compte). La page Offres, dans l'application, où la session du
  // compte est ouverte (`compte` donné par App.svelte, seulement avec __COMPTES__). Arrivée avec
  // « ?offer=plus-month » (« Choisir Plus » de « /pricing ») sans session, une fois la session
  // gardée relue : la connexion, à la place de cette adresse (aucun retour en boucle), qui ramène
  // ici avec l'offre choisie.
  import { avecSuite, href, offreChoisie } from "../app/router.svelte";
  import type { CompteAchat } from "../ui/OffersCheckout.svelte";
  import Offres from "./Offres.svelte";

  let { compte, connecteApresRestauration }: { compte: CompteAchat; connecteApresRestauration: () => Promise<boolean> } = $props();
  const offre = typeof location === "undefined" ? null : offreChoisie(location.search);

  $effect(() => {
    if (offre === null) return;
    let vivant = true;
    void connecteApresRestauration().then((ok) => {
      if (vivant && !ok) location.replace(href(avecSuite("/account/sign-in", offre)));
    });
    return () => {
      vivant = false;
    };
  });
</script>

<Offres {compte} {offre} />
