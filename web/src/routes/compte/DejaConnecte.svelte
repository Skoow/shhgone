<script lang="ts">
  // Inscription ou clé de récupération alors qu'un compte est déjà ouvert sur cet appareil
  // (décision du propriétaire du 6 décembre, campagne d'essais, n° 15 ; COMPTE-6) : le compte
  // ouvert n'est jamais remplacé sans le dire ; on propose de se déconnecter d'abord (confirmé,
  // COMPTE-15), ou de revenir à son compte. Après « Se déconnecter », la page montre le formulaire.
  // Monté seulement avec __COMPTES__ (Inscription, Recuperation).
  import { account, seDeconnecter } from "../../account/session.svelte";
  import { followLink, href } from "../../app/router.svelte";
  import { t } from "../../i18n/i18n.svelte";
  import { announce } from "../../ui/announce";
  import Button from "../../ui/Button.svelte";
  import ConfirmDialog from "../../ui/ConfirmDialog.svelte";

  let { but }: { but: "inscription" | "recuperation" } = $props();
  let confirmer = $state(false);
  async function deconnecter() {
    await seDeconnecter();
    announce(t("account.logout.done"));
  }
</script>

<div data-deja-connecte>
  <p class="note info-note">{t(but === "inscription" ? "account.already.signup" : "account.already.recovery", { pseudo: account.profil?.pseudo ?? "" })}</p>
  <div class="actions">
    <Button aria-haspopup="dialog" onpress={() => void (confirmer = true)}>{t("account.logout")}</Button>
    <a class="lien-t" href={href("/account")} onclick={(e) => followLink(e, "/account")}>{t("account.already.back")}</a>
  </div>
</div>
<ConfirmDialog bind:open={confirmer} title={t("account.logout.confirm.title")} message={t("account.logout.confirm")} yesLabel={t("account.logout")} noLabel={t("common.cancel")} onyes={deconnecter} />

<style>
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-4);
    margin-top: var(--sp-4);
  }
  .actions a {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
  }
</style>
