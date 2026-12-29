<script lang="ts">
  // Écran verrouillé (verrou d'ouverture, décision du propriétaire du 16 décembre ;
  // app/verrou.svelte.ts ; monté seulement avec __COMPTES__, par routes/compte/pages.ts) : posé par-dessus les écrans du compte, sans les démonter (un appel ou un
  // envoi continue dessous). Un seul bouton, « Déverrouiller » : la cérémonie de passkey part au
  // geste, sans requête avant (préparée ici, puis renouvelée avant d'expirer). Le secondaire, et
  // « Se déconnecter », dans le composant « i ». Décor dessiné sans aucune donnée, comme la carte
  // de la liste des Salons.
  import { tick } from "svelte";
  import { t } from "../i18n/i18n.svelte";
  import { account, estMobile, restaurer, seDeconnecter } from "../account/session.svelte";
  import { deverrouiller } from "../app/verrou.svelte";
  import { confirmation, garderConfirmationPrete, preparerConfirmation } from "../salon/confirmation.svelte";
  import { announce } from "../ui/announce";
  import Button from "../ui/Button.svelte";
  import ConfirmDialog from "../ui/ConfirmDialog.svelte";
  import { KeyRound, Lock } from "../ui/Icon";
  import DecorVerrou from "./salon/DecorVerrou.svelte";

  const mobile = estMobile();
  let racine: HTMLDialogElement | undefined = $state();
  let sortir = $state(false);

  $effect(() => {
    if (account.etat === "ouvert") return garderConfirmationPrete(true);
  });

  // Couche supérieure du navigateur (showModal) : au-dessus de tout, fenêtres et appel en plein
  // écran compris, et le reste de la page inerte. Les fenêtres ouvertes dessous sont fermées (une
  // feuille d'invitation ne reste pas affichée). Échap ne le ferme pas ; fermé quand même (Échap
  // répété), il se rouvre.
  $effect(() => {
    const d = racine!;
    for (const x of document.querySelectorAll("dialog[open]")) if (x !== d) (x as HTMLDialogElement).close();
    d.showModal();
    document.documentElement.classList.add("verrouille");
    racine?.querySelector<HTMLElement>("#verrou-t")?.focus();
    return () => document.documentElement.classList.remove("verrouille");
  });
  const rouvrir = (e: Event) => {
    if (e.target === racine && racine?.isConnected) racine.showModal();
  };

  // Données refusées à la réouverture (version plus ancienne du serveur, illisibles) : dit ici, et
  // « Se déconnecter » remplace « Déverrouiller », qui ne pourrait pas aboutir.
  const coffre = $derived(account.etat === "absent" ? account.erreur : undefined);
  // Session gardée pas encore rouverte faute de réseau : la cérémonie ne peut pas être chargée.
  const horsLigne = $derived(account.etat === "absent" && !coffre);
  const message = $derived(coffre ? t(coffre === "coffre_recule" ? "account.err.recule" : "account.err.coffre") : horsLigne || confirmation.erreur === "reseau" ? t("salons.confirmer.reseau") : confirmation.erreur === "stockage" ? t("salons.confirmer.stockage") : confirmation.erreur === "echec" ? t("salons.confirmer.echec") : "");

  async function go() {
    const r = await deverrouiller();
    if (r === "ok") {
      announce(t("verrou.ouvert"));
      // Écran retiré et page rendue active : le focus va au titre de la page.
      await tick();
      document.querySelector<HTMLElement>("main h1")?.focus();
    } else if (r !== "reseau") void preparerConfirmation(true, r === "echec" || r === "stockage" ? r : "");
  }
  const reessayer = () => void (account.etat === "absent" ? restaurer().catch(() => undefined) : preparerConfirmation(true));
  async function deconnecter() {
    await seDeconnecter();
    announce(t("account.logout.done"));
  }
</script>

<dialog class="verrou" bind:this={racine} aria-labelledby="verrou-t" data-verrou oncancel={(e) => e.preventDefault()} onclose={rouvrir}>
  <DecorVerrou /><span class="voile" aria-hidden="true"></span>
  <section class="carte">
    <span class="sceau" aria-hidden="true"><Lock size={28} strokeWidth={1.8} /></span>
    <h1 id="verrou-t" class="t" tabindex="-1">{t("verrou.titre")}</h1>
    {#if coffre}
      <Button variant="primary" onpress={() => void (sortir = true)} data-verrou-sortir>{t("account.logout")}</Button>
    {:else}
      <Button variant="primary" onpress={go} disabled={!confirmation.prete} busy={confirmation.enCours} data-verrou-go>
        {#snippet icon()}<KeyRound size={18} strokeWidth={1.9} />{/snippet}
        {t("verrou.bouton")}
      </Button>
    {/if}
    {#if coffre === "coffre_recule" || horsLigne || confirmation.erreur === "reseau"}
      <Button variant="secondary" onpress={reessayer}>{t("salons.confirmer.reessayer")}</Button>
    {/if}
    {#if message}<p class="err" role="alert" data-verrou-erreur>{message}</p>{/if}
    {#if !coffre}
      <div class="info-note" data-verrou-info>
        {t("verrou.info")}{#if !mobile}{" "}{t("verrou.info.ordinateur")}{/if}
        <button type="button" class="lien" aria-haspopup="dialog" onclick={() => (sortir = true)} data-verrou-sortir>{t("account.logout")}</button>
      </div>
    {/if}
  </section>
  <ConfirmDialog bind:open={sortir} title={t("account.logout.confirm.title")} message={t("account.logout.confirm")} yesLabel={t("account.logout")} noLabel={t("common.cancel")} onyes={deconnecter} />
</dialog>

<style>
  .verrou {
    position: fixed;
    inset: 0;
    width: auto;
    height: auto;
    max-width: none;
    max-height: none;
    margin: 0;
    border: 0;
    color: inherit;
    isolation: isolate;
    overflow: hidden;
    display: grid;
    place-items: center;
    padding: max(var(--sp-4), env(safe-area-inset-top)) var(--sp-4) max(var(--sp-4), env(safe-area-inset-bottom));
    background: var(--bg);
  }
  .verrou::backdrop {
    background: var(--bg);
  }
  .voile {
    position: absolute;
    inset: 0;
    background: var(--scrim);
    opacity: 0.55;
  }
  .carte {
    position: relative;
    display: grid;
    justify-items: center;
    gap: var(--sp-3);
    width: min(100%, 400px);
    padding: var(--sp-5) var(--sp-4) var(--sp-4);
    border-radius: 24px;
    background: var(--surface-1);
    box-shadow:
      inset 0 0 0 1px var(--hair),
      0 2px 6px rgb(var(--shadow-rgb) / 0.06),
      0 24px 48px -16px rgb(var(--shadow-rgb) / 0.32);
    text-align: center;
  }
  .carte > :global(button:first-of-type) {
    min-width: 14rem;
  }
  .sceau {
    display: grid;
    place-items: center;
    width: 64px;
    height: 64px;
    border-radius: 20px;
    background: var(--accent-tint);
    color: var(--accent-text);
  }
  .t {
    margin: var(--sp-1) 0 var(--sp-2);
    font-size: 1.3125rem;
    font-weight: 680;
    letter-spacing: -0.015em;
  }
  .t:focus {
    outline: none;
  }
  .err {
    margin: 0;
    color: var(--danger);
  }
  .info-note {
    margin-top: var(--sp-2);
  }
  .lien {
    display: inline;
    padding: 0;
    border: 0;
    background: none;
    color: var(--text);
    font: inherit;
    font-style: normal;
    font-weight: 560;
    text-decoration: underline;
    text-decoration-thickness: 1px;
    text-underline-offset: 2px;
    cursor: pointer;
  }
  .lien:hover {
    text-decoration-thickness: 2px;
  }
  .lien:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
    border-radius: 4px;
  }
  :global(html.verrouille) {
    overflow: hidden;
  }
</style>
