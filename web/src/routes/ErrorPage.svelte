<script lang="ts">
  // Pages d'erreur du site : introuvable (404), navigateur non pris en charge. Aucun secret dans
  // l'adresse ni dans le titre : rien d'autre que des textes fixes.
  import { followLink, href } from "../app/router.svelte";
  import { t } from "../i18n/i18n.svelte";
  import { Compass, MonitorX } from "../ui/Icon";
  import CarteMessage from "../ui/CarteMessage.svelte";

  let { kind }: { kind: "notfound" | "unsupported" } = $props();

  const ICONS = { notfound: Compass, unsupported: MonitorX } as const;
  // Titre court, sur une ligne (5 décembre) ; l'explication dans le corps, une idée par ligne.
  const CORPS = {
    notfound: ["error.notfound.body", "error.notfound.body2"],
    unsupported: ["error.unsupported.body", "error.unsupported.body2", "error.unsupported.body3"],
  } as const;

</script>

<CarteMessage data-status={kind} ecran={kind} icone={ICONS[kind]} titre={t(`error.${kind}.title`)} lignes={CORPS[kind].map((k) => t(k))}>
  {#snippet actions()}
    {#if kind === "notfound"}<a href={href("/")} onclick={(e) => followLink(e, "/")}>{t("notfound.home")}</a>{/if}
  {/snippet}
</CarteMessage>
