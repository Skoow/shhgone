<script lang="ts">
  // Carte « Confirmez que c'est vous » (décision du propriétaire du 6 décembre : code d'accès
  // retiré, confirmation par passkey sur Salons) : seul contenu de la page « Salons » tant que la
  // liste est fermée (chargement d'une page ou d'un onglet, une heure sans activité). Un seul
  // bouton : la cérémonie de passkey du compte part au geste, sans requête avant (elle est chargée
  // à l'affichage de la carte, puis rechargée avant d'expirer). Sur ordinateur, le navigateur
  // propose le QR du téléphone (ou une passkey d'ordinateur déjà existante) ; aucune passkey créée.
  // Logique : salon/confirmation.svelte.ts. Aussi sur la page du mot de passe d'un salon rechargé
  // avant la confirmation (décision du propriétaire du 6 décembre, campagne d'essais) : titre et
  // texte propres, `onok` reprend la place (routes/salon/Salon.svelte).
  import { tick } from "svelte";
  import { t } from "../i18n/i18n.svelte";
  import { account, estMobile } from "../account/session.svelte";
  import { deverrouiller, verrouPose } from "../app/verrou.svelte";
  import { confirmation, garderConfirmationPrete, preparerConfirmation } from "../salon/confirmation.svelte";
  import { announce } from "../ui/announce";
  import Button from "../ui/Button.svelte";
  import { KeyRound, Lock } from "../ui/Icon";

  let { titre, texte, onok }: { titre?: string; texte?: string; onok?: () => Promise<void> } = $props();
  const mobile = estMobile();

  // Session du compte ouverte (coffres lus) : la cérémonie est chargée ; puis rechargée toutes les
  // 4 min tant que la carte est là, et au retour sur l'onglet.
  $effect(() => {
    if (!__COMPTES__ || account.etat !== "ouvert") return;
    return garderConfirmationPrete(verrouPose());
  });

  const message = $derived(confirmation.erreur === "reseau" ? t("salons.confirmer.reseau") : confirmation.erreur === "stockage" ? t("salons.confirmer.stockage") : confirmation.erreur === "echec" ? t("salons.confirmer.echec") : "");

  /** Après l'ouverture, le focus va au titre de la page (comme après une connexion). */
  async function focusTitre() {
    await tick();
    document.querySelector<HTMLElement>("main h1")?.focus();
  }
  async function go() {
    // Le même geste lève aussi le verrou d'ouverture (salon rechargé, verrou posé).
    const r = await deverrouiller();
    if (r === "ok") {
      if (onok) return onok();
      announce(t("salons.confirmer.ok"));
      await focusTitre();
    } else if (r === "annule" || r === "pas_prete") void preparerConfirmation(verrouPose());
  }
</script>

<!-- Session du compte en cours de réouverture, ou réouverture sans passkey en cours (clé gardée
     sur l'appareil) : la carte attend de savoir si elle sert. -->
{#if !confirmation.reouverture && account.etat !== "verrouille"}
<section class="carte" aria-labelledby="confirmer-t" data-rooms-confirm>
  <span class="sceau" aria-hidden="true"><Lock size={28} strokeWidth={1.8} /></span>
  <h2 id="confirmer-t" class="t">{titre ?? t("salons.confirmer.titre")}</h2>
  <p class="p">{texte ?? t("salons.confirmer.texte")}</p>
  <div class="row">
    <Button variant="primary" onpress={go} disabled={!confirmation.prete} busy={confirmation.enCours} data-rooms-confirm-go>
      {#snippet icon()}<KeyRound size={18} strokeWidth={1.9} />{/snippet}
      {t("salons.confirmer.bouton")}
    </Button>
    {#if confirmation.erreur === "reseau"}
      <Button variant="secondary" onpress={() => void preparerConfirmation(verrouPose())} data-rooms-confirm-retry>{t("salons.confirmer.reessayer")}</Button>
    {/if}
  </div>
  {#if message}<p class="err" role="alert" data-rooms-confirm-error>{message}</p>{/if}
  {#if !mobile}<p class="info-note" data-rooms-confirm-info>{t("verrou.info.ordinateur")}</p>{/if}
</section>
{/if}

<style>
  /* Carte centrée (13 décembre) : le cadenas, le titre, une phrase, un bouton. */
  .carte {
    display: grid;
    justify-items: center;
    gap: var(--sp-3);
    width: 100%;
    max-width: 25rem;
    margin: var(--sp-5) auto;
    padding: var(--sp-5) var(--sp-4) var(--sp-4);
    border-radius: 24px;
    background: var(--surface-1);
    box-shadow:
      inset 0 0 0 1px var(--hair),
      0 2px 6px rgb(var(--shadow-rgb) / 0.06),
      0 24px 48px -16px rgb(var(--shadow-rgb) / 0.32);
    text-align: center;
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
    margin: var(--sp-1) 0 0;
    font-size: 1.3125rem;
    font-weight: 680;
    letter-spacing: -0.015em;
  }
  .p {
    margin: 0 0 var(--sp-2);
    color: var(--text-2);
  }
  .row > :global(*:first-child) {
    min-width: 14rem;
  }
  /* Bouton centré dans l'encart (demande du 8 décembre). */
  .row {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--sp-2);
  }
  .err {
    margin: 0;
    color: var(--danger);
  }
</style>
