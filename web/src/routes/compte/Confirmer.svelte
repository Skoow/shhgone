<script lang="ts">
  // Prouver que c'est bien la personne, sans sa passkey ici (ordinateur sans elle, D42-225) : clé de récupération
  // vérifiée par le serveur (A_r seulement), ou la passkey si elle est là.
  import { tick, untrack } from "svelte";
  import { confirmerParCle, confirmerParPasskey, preparerReauth } from "../../account/session.svelte";
  import { t } from "../../i18n/i18n.svelte";
  import Button from "../../ui/Button.svelte";
  import TextField from "../../ui/TextField.svelte";
  import { annulee, erreur } from "./erreurs";

  /** `cleSeule` : la passkey est déjà prouvée. */
  let { onfait, onannuler, cleSeule = false }: { onfait: () => void | Promise<void>; onannuler: () => void; cleSeule?: boolean } = $props();
  let saisie = $state("");
  let err = $state("");
  let global = $state("");
  let el: HTMLInputElement | undefined = $state();
  $effect(() => untrack(() => void tick().then(() => el?.focus())));

  async function cle() {
    err = global = "";
    try {
      await confirmerParCle(saisie);
    } catch (e) {
      const x = erreur(e, "cle", saisie);
      if (x.champ !== "cle") return void (global = x.texte);
      err = x.texte;
      await tick();
      return el?.focus();
    }
    saisie = "";
    await onfait();
  }
  async function passkey() {
    err = global = "";
    try {
      await confirmerParPasskey();
    } catch (e) {
      if (!annulee(e)) global = erreur(e, "parametres").texte;
      return;
    } finally {
      preparerReauth().catch(() => undefined);
    }
    await onfait();
  }
</script>

<form novalidate onsubmit={(e) => e.preventDefault()} data-confirmer>
  <TextField label={t("account.key.field")} hint={t("account.key.field.hint")} autocomplete="off" autocapitalize="characters" spellcheck="false" error={err || undefined} bind:value={saisie} bind:el oninput={() => (err = "")} />
  {#if global}<p class="err" role="alert">{global}</p>{/if}
  <div class="actions">
    <Button type="submit" dense onpress={cle}>{t("account.confirm.key")}</Button>
    {#if !cleSeule}<Button variant="secondary" dense onpress={passkey}>{t("account.reauth.go")}</Button>{/if}
    <Button variant="ghost" dense onpress={onannuler}>{t("common.cancel")}</Button>
  </div>
</form>

<style>
  form {
    display: grid;
    gap: var(--sp-3);
    max-width: 34rem;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-2);
  }
  .err {
    margin: 0;
    color: var(--danger);
    font-size: var(--fs-small);
  }
</style>
