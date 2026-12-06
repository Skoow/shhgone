<script lang="ts">
  // « Créer le salon », « Entrer dans le salon » avec la liste de « Salons » fermée dans cette page
  // (décision du propriétaire du 6 décembre, campagne d'essais, « salon créé ou rejoint liste
  // fermée, puis page rechargée tôt », option a ; salon/confirmation.svelte.ts
  // confirmationAvantSalon). Ce composant garde la cérémonie chargée AVANT le geste (aucune requête
  // entre le geste et la cérémonie), dit avant le geste que la passkey sera demandée, et, si elle
  // est annulée ou échoue, dit que rien n'a été créé ni pris, pourquoi la passkey sert, et propose
  // de réessayer (le même bouton) ou de « Continuer sans confirmer ». Le bouton reste celui de
  // l'écran (Nouveau.svelte, Pret.svelte, Explication.svelte).
  import { t } from "../../i18n/i18n.svelte";
  import Banner from "../../ui/Banner.svelte";
  import { confirmationAvantSalonRequise, declinerConfirmation, garderConfirmationPrete, type Resultat } from "../../salon/confirmation.svelte";

  let { sorte, refus, oncontinuer }: { sorte: "creer" | "entrer"; refus: Resultat | null; oncontinuer: () => void } = $props();

  const requise = $derived(confirmationAvantSalonRequise());
  $effect(() => {
    if (requise) return garderConfirmationPrete();
  });

  const cause = $derived.by(() => {
    switch (refus) {
      case "reseau":
        return t("salons.confirmer.reseau");
      case "echec":
        return t("salons.confirmer.echec");
      case "stockage":
        return t("salons.confirmer.stockage");
      case "pas_prete":
        return t("salon.avant.pas_prete");
      default:
        return t(`salon.avant.refus.${sorte}`);
    }
  });

  function continuer(): void {
    declinerConfirmation();
    oncontinuer();
  }
</script>

{#if refus && refus !== "ok" && requise}
  <div data-salon-avant-refus>
    <Banner kind="warn" action={{ label: t("salon.avant.sans"), onpress: continuer }}>
      <span class="l">{cause}</span>
      <span class="l">{t(`salon.avant.pourquoi.${sorte}`)}</span>
    </Banner>
  </div>
{:else if requise}
  <p class="note" data-salon-avant-note>{t("salon.avant.note")}</p>
{/if}

<style>
  .l {
    display: block;
  }
  .l + .l {
    margin-top: var(--sp-1);
  }
  .note {
    margin: 0;
    color: var(--text-2);
    font-size: var(--fs-small);
  }
</style>
