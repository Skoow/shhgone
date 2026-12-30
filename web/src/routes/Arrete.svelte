<script lang="ts">
  // Adresses de l'ancien service (app/router.svelte.ts, ADRESSES_ARRETEES). Rien n'est lu de
  // l'adresse : ce qui suit « # » a déjà été retiré au démarrage (app/link.ts).
  import { followLink, href } from "../app/router.svelte";
  import { t } from "../i18n/i18n.svelte";
  import CarteMessage from "../ui/CarteMessage.svelte";
  import { Smartphone } from "../ui/Icon";
</script>

<CarteMessage icone={Smartphone} ton="neutre" titre={t("arrete.title")} lignes={[t("arrete.body"), t("arrete.app")]} data-arrete>
  {#snippet actions()}
    <a href={href("/")} onclick={(e) => followLink(e, "/")}>{t("notfound.home")}</a>
  {/snippet}
</CarteMessage>
