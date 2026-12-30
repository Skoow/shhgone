<script lang="ts">
  // Supprimer le compte (conception du compte par passkey §3.6) : ce qui part, ce qui reste, puis une preuve faite à
  // l'instant : la passkey ou, sans elle, la clé. Fait, l'écran de fin reste.
  import { account, supprimerTout } from "../../account/session.svelte";
  import { navigate } from "../../app/router.svelte";
  import { t } from "../../i18n/i18n.svelte";
  import { announce } from "../../ui/announce";
  import Button from "../../ui/Button.svelte";
  import { Info, MessageCircle, Smartphone, User } from "../../ui/Icon";
  import TextField from "../../ui/TextField.svelte";
  import Tip from "../../ui/Tip.svelte";
  import CarteMessage from "../../ui/CarteMessage.svelte";
  import DestroyedArt from "../../ui/DestroyedArt.svelte";
  import Cadre from "./Cadre.svelte";
  import { erreur } from "./erreurs";
  import { grave } from "./preuves.svelte";

  /** `ondemande` : le téléphone doit accepter, ou 24 h passer. */
  let { onretour, ondemande }: { onretour: () => void; ondemande: () => Promise<void> } = $props();
  let global = $state("");
  let enCours = $state(false);
  const pseudo = account.profil?.pseudo ?? "";
  // Contre un clic de trop, rien de plus : ce sont les preuves qui protègent le compte.
  const chiffres = String(1000 + (crypto.getRandomValues(new Uint16Array(1))[0]! % 9000));
  let saisie = $state("");
  const recopie = $derived(saisie.trim() === chiffres);
  let avecPasskey = $state(account.passkeys?.length !== 0);

  async function supprimer() {
    if (!recopie) return;
    global = "";
    avecPasskey = account.passkeys?.length !== 0;
    try {
      const r = await grave(
        "supprimer",
        async () => {
          enCours = true;
          announce(t("account.delete.progressAccount"));
          await supprimerTout();
        },
        "fraiche",
      );
      if (r === "attente") await ondemande();
    } catch (e) {
      // Faite par un envoi dont la réponse s'était perdue : l'écran de fin le dit.
      if (account.supprime || account.etat !== "ouvert") return;
      global = erreur(e, "parametres").texte;
    } finally {
      enCours = false;
    }
  }

  $effect(() => {
    if (account.supprime) announce(t("account.delete.done"));
  });
</script>

{#if account.supprime}
  <CarteMessage titre={t("account.delete.done")} annonce={false}>
    {#snippet visuel()}<div class="art"><DestroyedArt /></div>{/snippet}
    {#if avecPasskey}<p data-passkey-gestionnaire>{t("account.delete.passkey", { pseudo })}</p>{/if}
    {#snippet actions()}<Button onpress={() => navigate("/", { replace: true })}>{t("account.delete.home")}</Button>{/snippet}
  </CarteMessage>
{:else}
  <Cadre titre={t("account.delete.title")} onretour={enCours ? undefined : onretour}>
    <ul class="carte">
      <li><User size={20} />{t((account.passkeys?.length ?? 0) > 1 ? "account.delete.account" : "account.delete.account.single")}</li>
      <li><Smartphone size={20} /><span>{t("account.delete.kept")}<small>{t("account.delete.kept.what")}</small></span><Tip label={t("account.info", { titre: t("account.delete.kept") })} tip={t("account.delete.kept.info")}><Info size={18} strokeWidth={1.75} aria-hidden="true" /></Tip></li>
      <li><MessageCircle size={20} /><span>{t("account.delete.messages")}<small>{t("account.delete.messages.what")}</small></span><Tip label={t("account.info", { titre: t("account.delete.messages") })} tip={t("account.delete.messages.info")}><Info size={18} strokeWidth={1.75} aria-hidden="true" /></Tip></li>
    </ul>
    <p class="fin">{t("account.delete.final")}</p>
    {#if account.infos?.attend}<p class="info-note" data-attend>{t("account.request.note")}</p>{/if}
    {#if global}<p class="err" role="alert" data-delete-error>{global}</p>{/if}
    <div class="recopie">
      <TextField label={t("account.delete.type", { chiffres })} inputmode="numeric" autocomplete="off" maxlength={4} bind:value={saisie} data-delete-chiffres={chiffres} />
    </div>
    <div class="boutons">
      <Button variant="secondary" disabled={enCours} onpress={onretour}>{t("common.cancel")}</Button>
      <Button variant="danger" disabled={!recopie} onpress={supprimer} data-delete-confirm>{enCours ? t("account.delete.progressAccount") : t("account.delete.confirm")}</Button>
    </div>
  </Cadre>
{/if}

<style>
  .carte {
    margin: 0;
    padding: 0;
    border-radius: var(--r-xl);
    background: var(--surface-1);
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    min-height: 56px;
    padding: var(--sp-2) var(--sp-4);
    font-weight: 500;
  }
  li + li {
    border-top: 1px solid var(--hair);
  }
  li > :global(svg) {
    flex: none;
    color: var(--danger);
  }
  li small {
    display: block;
    color: var(--text-2);
    font-size: var(--fs-small);
    font-weight: 400;
    line-height: var(--lh-small);
  }
  li > span {
    flex: 1;
  }
  p {
    margin: 0;
    color: var(--text-2);
    text-wrap: pretty;
  }
  .fin,
  .err {
    text-align: center;
  }
  .fin {
    color: var(--text);
    font-weight: 600;
  }
  .err {
    color: var(--danger);
  }
  .boutons {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
    gap: var(--sp-3);
  }
  .recopie {
    width: min(100%, 16rem);
    margin-inline: auto;
    text-align: center;
  }
  .recopie :global(label) {
    color: var(--text);
    font-size: var(--fs-body);
  }
  .recopie :global(input) {
    font-size: var(--fs-h3);
    font-weight: 650;
    letter-spacing: 0.3em;
    text-align: center;
  }
  .art {
    width: min(100%, 220px);
    margin-inline: auto;
  }
</style>
