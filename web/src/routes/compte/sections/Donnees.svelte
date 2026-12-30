<script lang="ts">
  // Vos données (conception compte §12.4, §21.15.4 point 10) : effacement entre 13 et 14 mois après
  // la dernière connexion, export de ce que le serveur garde du compte, suppression (en rouge, en
  // dernier ; l'écran dédié, Supprimer.svelte, demande la confirmation).
  import { exporter } from "../../../account/session.svelte";
  import { t } from "../../../i18n/i18n.svelte";
  import Button from "../../../ui/Button.svelte";
  import { telechargerTexte } from "../../../ui/telecharger";
  import { erreur } from "../erreurs";
  import Section from "./Section.svelte";

  let { onsupprimer }: { onsupprimer: () => void } = $props();
  let global = $state("");

  async function telecharger() {
    global = "";
    try {
      telechargerTexte(await exporter(), "shhgone-compte.json", "application/json");
    } catch (e) {
      global = erreur(e, "parametres").texte;
    }
  }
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
      <div class="lib">
        <span>{t("account.data.export")}</span>
        <span class="note info-note">{t("account.data.export.d")}</span>
      </div>
      <Button variant="secondary" dense onpress={telecharger} data-exporter>{t("account.data.export.go")}</Button>
    </div>
    <div class="ligne">
      <Button variant="danger" dense onpress={onsupprimer} data-supprimer-compte>{t("account.delete")}</Button>
    </div>
  </div>
  {#if global}<p class="err" role="alert">{global}</p>{/if}
</Section>
