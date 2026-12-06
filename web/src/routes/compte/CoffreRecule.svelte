<script lang="ts">
  // Coffre plus ancien que celui déjà vu sur cet appareil (D42-43 ; décision du propriétaire du
  // 6 décembre, campagne d'essais, n° 12) : rien n'est ouvert, modifié ni effacé ; l'explication et
  // la seule sortie, « Se déconnecter » (avec confirmation, COMPTE-15), qui oublie aussi les gen vus.
  // Monté seulement avec __COMPTES__ (Compte, Connexion).
  import { account, seDeconnecter } from "../../account/session.svelte";
  import { navigate } from "../../app/router.svelte";
  import { t } from "../../i18n/i18n.svelte";
  import { announce } from "../../ui/announce";
  import Banner from "../../ui/Banner.svelte";
  import ConfirmDialog from "../../ui/ConfirmDialog.svelte";

  let confirmer = $state(false);
  async function deconnecter() {
    await seDeconnecter();
    announce(t("account.logout.done"));
    navigate("/account/sign-in");
  }
</script>

{#if account.erreur === "coffre_recule"}
  <div data-coffre-recule>
    <Banner kind="danger" action={{ label: t("account.logout"), onpress: () => void (confirmer = true) }}>{t("account.err.recule")}</Banner>
  </div>
  <ConfirmDialog bind:open={confirmer} title={t("account.logout.confirm.title")} message={t("account.logout.confirm")} yesLabel={t("account.logout")} noLabel={t("common.cancel")} onyes={deconnecter} />
{/if}
