<script lang="ts">
  // Vos données (conception compte §12.4, §21.15.4 point 10 ; monté seulement avec __COMPTES__).
  // Effacement du compte après 13 mois pleins sans connexion (au plus tard au début du 14e mois).
  // « Exporter mes données » retiré le 25 novembre (décision du propriétaire ; spec §33, registre).
  // « Effacer les données de cet appareil » retiré le 2 décembre (D42-65, décision du
  // propriétaire : doublon confus avec « Supprimer le compte ») : « Se déconnecter » efface la
  // base du compte sur l'appareil, « Supprimer le compte » efface en plus toutes les données du
  // site sur l'appareil (account/suppression.ts, storage/appareil.ts).
  // « Supprimer le compte » n'est que dans cette section (point D du 9 décembre) : une ligne en
  // rouge, en dernier ; l'écran dédié (Supprimer.svelte) demande la confirmation.
  import { t } from "../../../i18n/i18n.svelte";
  import Button from "../../../ui/Button.svelte";
  import Section from "./Section.svelte";

  type Props = { onsupprimer: () => void };
  let { onsupprimer }: Props = $props();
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
