<script lang="ts">
  // Fenêtre de confirmation Oui / Non (26 novembre : suppression du compte, « Se déconnecter » de la
  // barre du bas et de la ligne du haut). Sur la fenêtre modale de Sheet.svelte (<dialog> natif :
  // focus piégé, Échap, fond inerte ; posée à --haut-carte sur téléphone comme sur ordinateur). « Non », Échap, la croix
  // et le fond ferment sans rien faire ; « Oui » attend `onyes` (bouton verrouillé pendant ce temps),
  // puis ferme ; un échec se dit dans la fenêtre, qui reste ouverte. Le focus revient au bouton d'origine.
  import { t } from "../i18n/i18n.svelte";
  import Button from "./Button.svelte";
  import Sheet from "./Sheet.svelte";

  type Props = {
    open: boolean;
    title: string;
    message: string;
    yesLabel: string;
    noLabel: string;
    onyes: () => void | Promise<void>;
  };
  let { open = $bindable(false), title, message, yesLabel, noLabel, onyes }: Props = $props();

  let echec = $state(false);
  $effect(() => {
    if (!open) echec = false;
  });

  async function oui() {
    echec = false;
    try {
      await onyes();
      open = false;
    } catch {
      echec = true;
    }
  }
</script>

<Sheet bind:open {title} haut>
  <div class="cd" data-confirm-dialog>
    <p class="msg">{message}</p>
    {#if echec}<p class="err" role="alert">{t("account.err.autre")}</p>{/if}
    <div class="acts">
      <Button variant="secondary" onpress={() => void (open = false)} data-confirm-no>{noLabel}</Button>
      <Button onpress={oui} data-confirm-yes>{yesLabel}</Button>
    </div>
  </div>
</Sheet>

<style>
  .cd {
    display: grid;
    gap: var(--sp-4);
  }
  .msg {
    margin: 0;
    color: var(--text);
  }
  .err {
    margin: 0;
    color: var(--danger);
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--sp-3);
  }
  @media (max-width: 899px) {
    .acts {
      display: grid;
      grid-template-columns: 1fr 1fr;
    }
  }
</style>
