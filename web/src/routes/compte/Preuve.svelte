<script lang="ts">
  // La fenêtre « Confirme que c'est toi » (preuves.svelte.ts). La clé tapée ne part pas : seule une preuve tirée d'elle.
  import { tick, untrack } from "svelte";
  import { confirmerParCle, estMobile } from "../../account/session.svelte";
  import { t } from "../../i18n/i18n.svelte";
  import Button from "../../ui/Button.svelte";
  import Sheet from "../../ui/Sheet.svelte";
  import TextField from "../../ui/TextField.svelte";
  import { annulee, erreur } from "./erreurs";
  import { geste, parPasskey, preuve, tenue, type Besoin } from "./preuves.svelte";

  let saisie = $state("");
  let errCle = $state("");
  let global = $state("");
  let el: HTMLInputElement | undefined = $state();
  /** Relit ce qui manque après chaque preuve. */
  let faites = $state(0);

  const f = $derived(preuve.fenetre);
  const manque = $derived.by(() => {
    void faites;
    const b: Besoin | null = f?.besoin ?? null;
    return { cle: b !== null && !(b === "deux" && tenue("cle")), passkey: b !== null && parPasskey(b) };
  });

  $effect(() => {
    if (!f) return;
    untrack(() => {
      saisie = errCle = "";
      global = f.err;
      // Téléphone : le clavier cacherait la passkey.
      if (!manque.passkey || !estMobile()) void tick().then(() => el?.focus());
    });
  });
  $effect(() => () => preuve.fenetre?.fin(false));

  function suite() {
    faites++;
    if (f && tenue(f.besoin)) f.fin(true);
  }
  async function cle() {
    errCle = global = "";
    try {
      await confirmerParCle(saisie);
    } catch (e) {
      const x = erreur(e, "confirmer", saisie);
      if (x.champ !== "cle") return void (global = x.texte);
      errCle = x.texte;
      await tick();
      return el?.focus();
    }
    saisie = "";
    suite();
  }
  async function passkey() {
    errCle = global = "";
    try {
      await geste();
    } catch (e) {
      if (!annulee(e)) global = erreur(e, "parametres").texte;
      return;
    }
    suite();
  }
</script>

<Sheet open={f !== null} title={t("account.confirm.title")} onclose={() => f?.fin(false)}>
  <div class="preuve" data-preuve={f?.besoin}>
    {#if f?.raison}<p>{f.raison}</p>{/if}
    {#if manque.cle}
      <form novalidate onsubmit={(e) => e.preventDefault()}>
        <TextField label={t("account.key.field")} hint={t("account.key.field.hint")} autocomplete="off" autocapitalize="characters" spellcheck="false" error={errCle || undefined} bind:value={saisie} bind:el oninput={() => (errCle = "")} />
        <Button type="submit" onpress={cle}>{t("account.confirm.key")}</Button>
      </form>
    {/if}
    {#if manque.cle && manque.passkey}<p class="ou" aria-hidden="true"><span>{t(f?.besoin === "deux" ? "account.confirm.and" : "account.login.or")}</span></p>{/if}
    {#if manque.passkey}
      <Button variant={manque.cle ? "secondary" : "primary"} onpress={passkey} data-preuve-passkey>{t("account.reauth.go")}</Button>
      {#if f?.besoin === "deux"}<p class="info-note">{t("account.confirm.elsewhere")}</p>{/if}
    {/if}
    {#if global}<p class="err" role="alert">{global}</p>{/if}
  </div>
</Sheet>

<style>
  .preuve,
  form {
    display: grid;
    gap: var(--sp-4);
  }
  p {
    margin: 0;
    text-align: center;
  }
  .ou {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    color: var(--text-3);
    font-size: var(--fs-small);
  }
  .ou::before,
  .ou::after {
    content: "";
    flex: 1;
    height: 1px;
    background: var(--hair-2);
  }
  .err {
    color: var(--danger);
    font-size: var(--fs-small);
  }
</style>
