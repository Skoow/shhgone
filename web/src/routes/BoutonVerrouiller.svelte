<script lang="ts">
  // Bouton « Verrouiller » (décision du propriétaire du 6 décembre, campagne d'essais, n° 11 ;
  // TRANS-6) : referme tout de suite le code d'accès ouvert (Paramètres, Salons, Partages). Montré
  // seulement verrou ouvert, sur les pages protégées et dans le réglage du code d'accès.
  import { t } from "../i18n/i18n.svelte";
  import { verrou, verrouiller } from "../salon/verrou.svelte";
  import { announce } from "../ui/announce";
  import Button from "../ui/Button.svelte";
  import { Lock } from "../ui/Icon";

  function fermer() {
    verrouiller();
    announce(t("verrou.verrouille"));
  }
</script>

{#if verrou.statut === "ouvert"}
  <div class="bv" data-lock-now>
    <Button variant="secondary" dense onpress={fermer}>
      {#snippet icon()}<Lock size={18} strokeWidth={1.9} />{/snippet}
      {t("verrou.verrouiller")}
    </Button>
  </div>
{/if}

<style>
  .bv {
    display: flex;
    justify-content: flex-end;
  }
</style>
