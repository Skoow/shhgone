<script lang="ts">
  // Supprimer le compte (conception compte §21.12, §21.15.4 point 12), depuis la page Compte. L'écran
  // dit ce qui part et ce qui ne peut pas être garanti ; « Confirmer la suppression de mon compte »
  // lance aussitôt le geste de passkey (session « récente », conception du compte par passkey §3.6 :
  // exigée par le serveur, sans écran de plus). Fin : chaque passkey est signalée inconnue au
  // gestionnaire là où c'est possible, et l'écran dit de la supprimer aussi du gestionnaire.
  import { untrack } from "svelte";
  import { account, confirmerParPasskey, preparerReauth, supprimerTout } from "../../account/session.svelte";
  import { navigate } from "../../app/router.svelte";
  import { t } from "../../i18n/i18n.svelte";
  import { announce } from "../../ui/announce";
  import Button from "../../ui/Button.svelte";
  import DestroyedArt from "../../ui/DestroyedArt.svelte";
  import CarteMessage from "../../ui/CarteMessage.svelte";
  import Cadre from "./Cadre.svelte";
  import { annulee, erreur } from "./erreurs";

  let { onretour }: { onretour: () => void } = $props();
  let global = $state("");
  let enCours = $state(false);
  const pseudo = account.profil?.pseudo ?? "";

  $effect(() =>
    untrack(() => {
      preparerReauth().catch(() => undefined);
      // Cérémonie rechargée avant son échéance (5 min au serveur) : le geste n'attend jamais de requête.
      const m = setInterval(() => preparerReauth().catch(() => undefined), 240_000);
      return () => clearInterval(m);
    }),
  );

  async function supprimer() {
    global = "";
    try {
      await confirmerParPasskey();
      enCours = true;
      announce(t("account.delete.progressAccount"));
      await supprimerTout();
    } catch (e) {
      // Faite par un envoi dont la réponse s'était perdue : l'écran de fin le dit.
      if (account.supprime) return;
      if (!enCours) preparerReauth().catch(() => undefined);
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
      <ul>
        <li>{t("account.delete.stays.messages")}</li>
        <li>{t("account.delete.stays.received")}</li>
      </ul>
    </div>

    <form novalidate onsubmit={(e) => e.preventDefault()}>
      <p class="note fin">{t("account.delete.final")} {t("account.delete.gesture")}</p>
      {#if global}<p class="err" role="alert" data-delete-error>{global}</p>{/if}
      {#if enCours}<p class="note" aria-busy="true">{t("account.delete.progressAccount")}</p>{/if}
      <div class="actions">
        <Button variant="danger" disabled={enCours} onpress={supprimer} data-delete-confirm>{t("account.delete.confirm")}</Button>
        <Button variant="ghost" disabled={enCours} onpress={onretour}>{t("common.cancel")}</Button>
      </div>
    </form>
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
