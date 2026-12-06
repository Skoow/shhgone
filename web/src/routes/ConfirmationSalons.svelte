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
  import { account } from "../account/session.svelte";
  import { confirmation, confirmer, preparerConfirmation } from "../salon/confirmation.svelte";
  import { announce } from "../ui/announce";
  import Button from "../ui/Button.svelte";
  import { KeyRound, ShieldCheck } from "../ui/Icon";

  let { titre, texte, onok }: { titre?: string; texte?: string; onok?: () => Promise<void> } = $props();

  /** Cérémonie rechargée avant ses 4 min 30 de validité (account/session.svelte.ts). */
  const RECHARGE_MS = 240_000;

  // Session du compte ouverte (coffres lus) : la cérémonie est chargée ; puis rechargée toutes les
  // 4 min tant que la carte est là, et au retour sur l'onglet.
  $effect(() => {
    if (!__COMPTES__ || account.etat !== "ouvert") return;
    void preparerConfirmation();
    const id = setInterval(() => void preparerConfirmation(), RECHARGE_MS);
    const retour = () => {
      if (document.visibilityState === "visible") void preparerConfirmation();
    };
    document.addEventListener("visibilitychange", retour);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", retour);
    };
  });

  const message = $derived(confirmation.erreur === "reseau" ? t("salons.confirmer.reseau") : confirmation.erreur === "stockage" ? t("salons.confirmer.stockage") : confirmation.erreur === "echec" ? t("salons.confirmer.echec") : "");

  /** Après l'ouverture, le focus va au titre de la page (comme après une connexion). */
  async function focusTitre() {
    await tick();
    document.querySelector<HTMLElement>("main h1")?.focus();
  }
  async function go() {
    const r = await confirmer();
    if (r === "ok") {
      if (onok) return onok();
      announce(t("salons.confirmer.ok"));
      await focusTitre();
    } else if (r === "annule" || r === "pas_prete") void preparerConfirmation();
  }
</script>

<section class="carte" aria-labelledby="confirmer-t" data-rooms-confirm>
  <h2 id="confirmer-t" class="t"><ShieldCheck size={18} strokeWidth={1.9} aria-hidden="true" />{titre ?? t("salons.confirmer.titre")}</h2>
  <p class="p">{texte ?? t("salons.confirmer.texte")}</p>
  <div class="row">
    <Button variant="primary" onpress={go} disabled={!confirmation.prete} busy={confirmation.enCours} data-rooms-confirm-go>
      {#snippet icon()}<KeyRound size={18} strokeWidth={1.9} />{/snippet}
      {t("salons.confirmer.bouton")}
    </Button>
    {#if confirmation.erreur === "reseau"}
      <Button variant="secondary" onpress={() => void preparerConfirmation()} data-rooms-confirm-retry>{t("salons.confirmer.reessayer")}</Button>
    {/if}
  </div>
  {#if message}<p class="err" role="alert" data-rooms-confirm-error>{message}</p>{/if}
</section>

<style>
  .carte {
    display: grid;
    gap: var(--sp-3);
    width: 100%;
    max-width: 24rem;
    margin: var(--sp-5) auto;
    padding: var(--sp-4);
    border-radius: var(--r-lg);
    background: var(--surface-1);
    box-shadow: inset 0 0 0 1px var(--hair);
  }
  .t {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    margin: 0;
    font-size: var(--fs-body);
    font-weight: 650;
  }
  .p {
    margin: 0;
    color: var(--text-2);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-2);
  }
  .err {
    margin: 0;
    color: var(--danger);
  }
</style>
