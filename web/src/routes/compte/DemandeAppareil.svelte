<script lang="ts">
  // Demande d'un nouvel appareil, sur l'appareil connu (D42-119, monté seulement avec __COMPTES__ ; conception du compte par passkey
  // §3.7) : en tête de la page Compte, lue avec l'état du compte. « Accepter » passe toujours par
  // la passkey (Face ID, empreinte ou code), préparée dès l'affichage (aucune requête entre le
  // geste et la cérémonie) ; « Refuser », sans geste, bloque cet appareil et propose aussitôt une
  // nouvelle clé de récupération et la liste des passkeys. Acceptée, l'appareil pas encore entré :
  // « Refuser » reste possible.
  import { account, preparerReauth, repondreDemande } from "../../account/session.svelte";
  import { formatDayTime } from "../../i18n/format";
  import { getLang, t } from "../../i18n/i18n.svelte";
  import { announce } from "../../ui/announce";
  import Button from "../../ui/Button.svelte";
  import { annulee, erreur } from "./erreurs";

  let { onaller }: { onaller: (id: "sec-recovery" | "sec-passkeys") => void } = $props();

  let envoi = $state(false);
  let err = $state("");

  // L'état relu toutes les 20 s rend une copie de la demande : reconnue par sa sorte et sa fin.
  const id = $derived(account.demande && !account.demande.acceptee ? `${account.demande.sorte}/${account.demande.fin}` : null);
  let reponse = $state.raw<{ id: string | null; vue: "acceptee" | "refusee" } | null>(null);
  const vue = $derived(reponse && (id === null || id === reponse.id) ? reponse.vue : "demande");

  // Cérémonie rechargée avant son échéance (5 min au serveur) : le geste n'attend jamais de requête.
  $effect(() => {
    if (id === null) return;
    const preparer = () => void preparerReauth().catch(() => undefined);
    preparer();
    const m = setInterval(preparer, 240_000);
    return () => clearInterval(m);
  });

  async function repondre(accepter: boolean) {
    if (envoi) return;
    err = "";
    envoi = true;
    const repondue = id;
    try {
      await repondreDemande(accepter);
      reponse = { id: repondue, vue: accepter ? "acceptee" : "refusee" };
      announce(t(accepter ? "account.device.accepted" : "account.device.refused"));
    } catch (e) {
      if (!annulee(e)) err = erreur(e, "parametres").texte;
      if (accepter) preparerReauth().catch(() => undefined);
    } finally {
      envoi = false;
    }
  }
</script>

{#snippet refuser()}
  <Button variant="danger-line" busy={envoi} onpress={() => repondre(false)} data-refuser>{t("account.device.refuse")}</Button>
{/snippet}

{#if account.demande || vue !== "demande"}
  <section class="carte" data-demande-appareil aria-labelledby="demande-titre">
    <h2 id="demande-titre">{t("account.device.request.title")}</h2>
    {#if vue === "refusee"}
      <p role="status">{t("account.device.refused")}</p>
      <div class="actions">
        <Button onpress={() => onaller("sec-recovery")}>{t("account.recovery.new")}</Button>
        <Button variant="secondary" onpress={() => onaller("sec-passkeys")}>{t("account.device.passkeys")}</Button>
      </div>
    {:else if account.demande?.acceptee}
      <p>{t("account.device.accepted.waiting")}</p>
      <div class="actions">{@render refuser()}</div>
    {:else if vue === "acceptee"}
      <p class="ok" role="status">{t("account.device.accepted")}</p>
    {:else if account.demande}
      <p>{t(account.demande.sorte === "cle" ? "account.device.request.cle" : "account.device.request.passkey", { date: formatDayTime(account.demande.fin * 1000, getLang()) })}</p>
      <div class="actions">
        {@render refuser()}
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
