<script lang="ts">
  // Demande d'un nouvel appareil, sur l'appareil connu (D42-119, monté seulement avec __COMPTES__ ; conception du compte par passkey
  // §3.7) : en tête de la page Compte, lue avec l'état du compte. « Accepter » demande une session
  // récente (sinon « Confirmer avec une passkey » d'abord) ; « Refuser » bloque cet appareil et
  // propose aussitôt une nouvelle clé de récupération et la liste des passkeys.
  import { account, confirmerParPasskey, preparerReauth, repondreDemande } from "../../account/session.svelte";
  import { formatDayTime } from "../../i18n/format";
  import { getLang, t } from "../../i18n/i18n.svelte";
  import { announce } from "../../ui/announce";
  import Button from "../../ui/Button.svelte";
  import { annulee, codeDe, erreur } from "./erreurs";

  let { onaller }: { onaller: (id: "sec-recovery" | "sec-passkeys") => void } = $props();

  let vue = $state<"demande" | "recent" | "acceptee" | "refusee">("demande");
  let envoi = $state(false);
  let err = $state("");

  async function repondre(accepter: boolean) {
    if (envoi) return;
    err = "";
    envoi = true;
    try {
      await repondreDemande(accepter);
      vue = accepter ? "acceptee" : "refusee";
      announce(t(accepter ? "account.device.accepted" : "account.device.refused"));
    } catch (e) {
      if (accepter && codeDe(e) === "recent") {
        vue = "recent";
        preparerReauth().catch(() => undefined);
      } else err = erreur(e, "parametres").texte;
    } finally {
      envoi = false;
    }
  }
  async function confirmer() {
    err = "";
    try {
      await confirmerParPasskey();
    } catch (e) {
      if (!annulee(e)) err = erreur(e, "parametres").texte;
      preparerReauth().catch(() => undefined);
      return;
    }
    await repondre(true);
  }
</script>

{#if account.demande || vue !== "demande"}
  <section class="carte" data-demande-appareil aria-labelledby="demande-titre">
    <h2 id="demande-titre">{t("account.device.request.title")}</h2>
    {#if vue === "acceptee"}
      <p class="ok" role="status">{t("account.device.accepted")}</p>
    {:else if vue === "refusee"}
      <p role="status">{t("account.device.refused")}</p>
      <div class="actions">
        <Button onpress={() => onaller("sec-recovery")}>{t("account.recovery.new")}</Button>
        <Button variant="secondary" onpress={() => onaller("sec-passkeys")}>{t("account.device.passkeys")}</Button>
      </div>
    {:else if vue === "recent"}
      <p>{t("account.reauth.needed")}</p>
      <div class="actions">
        <Button onpress={confirmer}>{t("account.reauth.go")}</Button>
        <Button variant="ghost" onpress={() => void (vue = "demande")}>{t("common.cancel")}</Button>
      </div>
    {:else if account.demande}
      <p>{t(account.demande.sorte === "cle" ? "account.device.request.cle" : "account.device.request.passkey", { date: formatDayTime(account.demande.fin * 1000, getLang()) })}</p>
      <div class="actions">
        <Button variant="danger-line" busy={envoi} onpress={() => repondre(false)} data-refuser>{t("account.device.refuse")}</Button>
        <Button variant="secondary" busy={envoi} onpress={() => repondre(true)} data-accepter>{t("account.device.accept")}</Button>
      </div>
    {/if}
    {#if err}<p class="err" role="alert">{err}</p>{/if}
  </section>
{/if}

<style>
  .carte {
    display: grid;
    gap: var(--sp-3);
    margin-block-end: var(--sp-5);
    padding: var(--sp-5);
    border-radius: var(--r-xl);
    background: var(--surface-1);
    box-shadow: inset 0 0 0 1px var(--danger);
  }
  h2 {
    margin: 0;
    font-size: var(--fs-body);
    font-weight: 700;
  }
  p {
    margin: 0;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-2);
  }
  .ok {
    color: var(--accent-text);
  }
  .err {
    color: var(--danger);
    font-size: var(--fs-small);
  }
</style>
