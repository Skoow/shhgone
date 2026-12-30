<script lang="ts">
  // Vos données (conception compte §12.4, §21.15.4 point 10) : effacement entre 13 et 14 mois après
  // la dernière connexion, suppression (en rouge, en dernier ;
  // l'écran dédié, Supprimer.svelte, demande la confirmation).
  import { t } from "../../../i18n/i18n.svelte";
  import Button from "../../../ui/Button.svelte";
  import Section from "./Section.svelte";

  let { onsupprimer }: { onsupprimer: () => void } = $props();
</script>

<Section id="sec-data" titre={t("account.section.data")}>
  <div class="groupe">
    <div class="ligne">
      <div class="lib">
        <span>{t("account.data.auto")}</span>
        <span class="note info-note">{t("account.data.inactive")}</span>
      </div>
    </div>
    <div class="ligne">
      <Button variant="danger" dense onpress={onsupprimer} data-supprimer-compte>{t("account.delete")}</Button>
    </div>
  </div>
</Section>
