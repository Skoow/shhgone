<script lang="ts">
  // Supprimer le compte (conception compte §21.12, §21.15.4 point 12), depuis la page Compte. L'écran
  // dit ce qui part et ce qui ne peut pas être garanti ; « Confirmer la suppression de mon compte »
  // lance aussitôt le geste de passkey (session « récente », conception du compte par passkey §3.6 :
  // exigée par le serveur, sans écran de plus). Fin : chaque passkey est signalée inconnue au
  // gestionnaire là où c'est possible, et l'écran dit de la supprimer aussi du gestionnaire.
  import { account, confirmerParPasskey, demander, preparerReauth, sessionRecente, supprimerTout } from "../../account/session.svelte";
  import { navigate } from "../../app/router.svelte";
  import { t } from "../../i18n/i18n.svelte";
  import { announce } from "../../ui/announce";
  import Button from "../../ui/Button.svelte";
  import DestroyedArt from "../../ui/DestroyedArt.svelte";
  import CarteMessage from "../../ui/CarteMessage.svelte";
  import Cadre from "./Cadre.svelte";
  import Confirmer from "./Confirmer.svelte";
  import { annulee, erreur } from "./erreurs";

  /** `attend` : le téléphone doit accepter, ou 24 h passer ; `ondemande` : la demande est partie. */
  let { onretour, ondemande, attend }: { onretour: () => void; ondemande: () => void; attend: boolean } = $props();
  let confirmer = $state(false);
  let global = $state("");
  let enCours = $state(false);
  const pseudo = account.profil?.pseudo ?? "";

  async function supprimer() {
    global = "";
    // Session ouverte par la clé, sans passkey ici : la demande part avec la clé seule.
    if (attend && account.recupere && !sessionRecente()) return void (confirmer = true);
    confirmer = false;
    try {
      if (attend && account.recupere) {
        if (!(await demander("supprimer"))) return ondemande();
      }
      await confirmerParPasskey();
      if (!(await demander("supprimer"))) return ondemande();
      enCours = true;
      announce(t("account.delete.progressAccount"));
      await supprimerTout();
    } catch (e) {
      // Faite par un envoi dont la réponse s'était perdue : l'écran de fin le dit.
      if (account.supprime) return;
      preparerReauth().catch(() => undefined);
      if (annulee(e)) return;
      global = erreur(e, "parametres").texte;
      announce(global);
    } finally {
      enCours = false;
    }
  }

  // Retour à l'accueil après le temps de lire la phrase sur la passkey à supprimer du gestionnaire.
  const ACCUEIL_MS = 8000;
  $effect(() => {
    if (!account.supprime) return;
    announce(t("account.delete.done"));
    const vers = setTimeout(() => navigate("/", { replace: true }), ACCUEIL_MS);
    return () => clearTimeout(vers);
  });
</script>

{#if account.supprime}
  <CarteMessage titre={t("account.delete.done")} annonce={false}>
    {#snippet visuel()}<div class="art"><DestroyedArt /></div>{/snippet}
    <p data-passkey-gestionnaire>{t("account.delete.passkey", { pseudo })}</p>
    {#snippet actions()}<Button onpress={() => navigate("/")}>{t("account.delete.home")}</Button>{/snippet}
  </CarteMessage>
{:else}
  <Cadre titre={t("account.delete.title")}>
    <div class="bloc">
      <h2>{t("account.delete.gone")}</h2>
      <ul>
        <li>{t("account.delete.account")}</li>
        <li data-delete-device>{t("account.delete.device.all")}</li>
      </ul>
    </div>
    <div class="bloc">
      <h2>{t("account.delete.stays")}</h2>
      <p>{t("account.delete.stays.messages")}</p>
    </div>

    {#if confirmer}
      <p class="note">{t("account.confirm.key.body")}</p>
      <Confirmer onfait={supprimer} onannuler={() => void (confirmer = false)} />
    {:else}
    <form novalidate onsubmit={(e) => e.preventDefault()}>
      <p class="note fin">{t("account.delete.final")} {t(attend ? "account.request.note" : "account.delete.gesture")}</p>
      {#if global}<p class="err" role="alert" data-delete-error>{global}</p>{/if}
      {#if enCours}<p class="note" aria-busy="true">{t("account.delete.progressAccount")}</p>{/if}
      <div class="actions">
        <Button variant="danger" disabled={enCours} onpress={supprimer} data-delete-confirm>{t("account.delete.confirm")}</Button>
        <Button variant="ghost" disabled={enCours} onpress={onretour}>{t("common.cancel")}</Button>
      </div>
    </form>
    {/if}
  </Cadre>
{/if}

<style>
  .bloc {
    display: grid;
    gap: var(--sp-2);
  }
  h2 {
    margin: 0;
    font-size: var(--fs-h3);
  }
  ul {
    margin: 0;
    padding-left: 1.2em;
    display: grid;
    gap: var(--sp-2);
    color: var(--text-2);
  }
  .bloc p {
    margin: 0;
    color: var(--text-2);
  }
  .fin {
    font-weight: 600;
  }
  .err {
    margin: 0;
    color: var(--danger);
  }
  .art {
    width: min(100%, 220px);
    margin-inline: auto;
  }
</style>
