<script lang="ts">
  // Vérification de la clé notée (conception du compte par passkey §3.1, écran 4) : un groupe tiré
  // au hasard parmi les 8 (4 caractères), comparé sur l'appareil, saisie
  // tolérante (minuscules, I/L/O). « Revoir la clé » revient à l'écran précédent.
  import { tick } from "svelte";
  import { groupeJuste } from "../../account/session.svelte";
  import { t } from "../../i18n/i18n.svelte";
  import Button from "../../ui/Button.svelte";
  import GrilleCle from "./GrilleCle.svelte";

  // `groupe` : tiré par la page une fois par clé (campagne d'essais du 6 décembre, COMPTE-19) :
  // « Revoir la clé » puis « Je l'ai notée » redemande le même groupe (sinon on relisait la clé à
  // l'écran juste avant de taper un autre groupe).
  type Props = { texte: string; bouton: string; onjuste: () => void | Promise<void>; onrevoir: () => void; groupe: number };
  let { texte, bouton, onjuste, onrevoir, groupe }: Props = $props();
  let saisie = $state("");
  let err = $state("");
  let el: HTMLInputElement | undefined = $state();
  const uid = $props.id();

  async function valider() {
    err = "";
    if (!groupeJuste(texte, groupe, saisie)) {
      err = t("account.verify.err");
      await tick();
      el?.focus();
      return;
    }
    await onjuste();
  }
</script>

<form novalidate onsubmit={(e) => e.preventDefault()}>
  <label for={uid}>{t("account.verify.label", { k: groupe })}</label>
  <GrilleCle erreur={!!err}>
    {#snippet une(i)}
      {#if i === groupe - 1}
        <input bind:this={el} id={uid} bind:value={saisie} aria-invalid={err ? "true" : undefined} aria-describedby={err ? `${uid}-err` : undefined} autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength={8} oninput={() => (err = "")} />
      {:else}<span class="cache" aria-hidden="true">••••</span>{/if}
    {/snippet}
  </GrilleCle>
  {#if err}<p id="{uid}-err" class="err" role="alert">{err}</p>{/if}
  <Button type="submit" onpress={valider}>{bouton}</Button>
</form>
<div class="actions">
  <Button variant="ghost" onpress={onrevoir}>{t("account.verify.back")}</Button>
</div>

<style>
  label {
    text-align: center;
    font-weight: 600;
  }
  .cache {
    color: var(--text-3);
    font-weight: 400;
  }
  .err {
    margin: 0;
    color: var(--danger);
    font-size: var(--fs-small);
    text-align: center;
  }
</style>
