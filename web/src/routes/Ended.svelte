<script lang="ts">
  // Fin de lecture chez le destinataire (UI §9.8, §9.10 ; benchmark S4) : affichée après la
  // dissolution, quand Content est démonté (plus aucune référence au contenu déchiffré).
  // Texte, reçu et lien sont en place dès l'arrivée ; la gomme du logo (destruction) se joue
  // dans son cadre fixe, donc l'interrompre d'un appui ne décale rien (WebKit, clics perdus).
  // Carte de message commune (ui/CarteMessage.svelte : haut de page, focus et annonce du titre).
  import { followLink, href } from "../app/router.svelte";
  import { t } from "../i18n/i18n.svelte";
  import CarteMessage from "../ui/CarteMessage.svelte";
  import DestroyReceipt from "../ui/DestroyReceipt.svelte";
  import { Trash2 } from "../ui/Icon";
  import Logo from "../ui/Logo.svelte";

  type Props = { kind: "destroyed" | "gone" };
  let { kind }: Props = $props();

  let logo: Logo | undefined = $state();
  $effect(() => {
    if (kind === "destroyed") void logo?.erase();
  });
</script>

{#snippet gomme()}<div class="end-logo"><Logo bind:this={logo} /></div>{/snippet}

<CarteMessage data-end={kind} niveau={2} icone={Trash2} visuel={kind === "destroyed" ? gomme : undefined} titre={kind === "destroyed" ? t("destroyed.title") : t("gone.title")} lignes={[t("destroyed.body")]}>
  {#if kind === "destroyed"}<DestroyReceipt />{/if}
  {#snippet actions()}<a class="send" href={href("/send")} onclick={(e) => followLink(e, "/send")}>{t("invalid.send")}</a>{/snippet}
</CarteMessage>

<style>
  .end-logo {
    height: 34px;
  }
</style>
