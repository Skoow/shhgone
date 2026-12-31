<script lang="ts">
  // Tout fermé par l'exploitant (D42-267) : cet écran prend la place de l'accueil et du compte ; les
  // pages d'information, légales comprises, restent lisibles.
  import { formatClock } from "../i18n/format";
  import { getLang, t } from "../i18n/i18n.svelte";
  import type { Fermeture } from "../maintenance/etat.svelte";

  let { ferme }: { ferme: Fermeture } = $props();
</script>

<section class="ferme" aria-labelledby="ferme-title" data-ferme>
  <h1 id="ferme-title">{t("ferme.title")}</h1>
  <p role="status">{ferme.texte || t("ferme.defaut")}</p>
  {#if ferme.retour * 1000 > Date.now()}
    <p class="retour">{t("ferme.retour", { heure: formatClock(ferme.retour * 1000, getLang()) })}</p>
  {/if}
</section>

<style>
  .ferme {
    display: grid;
    align-content: center;
    justify-items: center;
    gap: var(--sp-3);
    min-height: 60vh;
    padding-block: var(--sp-7);
    text-align: center;
  }
  h1,
  p {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .retour {
    color: var(--text-2);
    font-size: var(--fs-small);
  }
</style>
