<script lang="ts">
  // Vos données (conception compte §12.4, §21.15.4 point 10 ; monté seulement avec __COMPTES__).
  // Effacement du compte après 13 mois pleins sans connexion (au plus tard au début du 14e mois).
  // « Exporter mes données » retiré le 25 novembre (décision du propriétaire ; spec §33, registre).
  // « Effacer les données de cet appareil » retiré le 2 décembre (D42-65, décision du
  // propriétaire : doublon confus avec « Supprimer le compte ») : « Se déconnecter » efface la
  // base du compte sur l'appareil, « Supprimer le compte » efface en plus toutes les données du
  // site sur l'appareil (account/suppression.ts, storage/appareil.ts).
  import { t } from "../../../i18n/i18n.svelte";
  import Section from "./Section.svelte";
</script>

<Section id="sec-data" titre={t("account.section.data")}>
  <p class="note">{t("account.data.inactive")}</p>
</Section>
