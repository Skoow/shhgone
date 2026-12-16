<script lang="ts">
  // « Invitez » (conception du 9 décembre, §1, création) : la page « Salon prêt » disparaît ; le
  // salon s'ouvre aussitôt avec cette carte en tête du fil (lien, mot de passe, copier, QR code
  // replié), retrouvée ensuite dans ⋮ → Inviter. Le mot de passe n'est connu qu'à la création ou à
  // un nouveau lien (jamais gardé sur l'appareil ni dans la liste) : sans lui, la carte propose un
  // nouveau lien d'invitation (créateur), avec la même confirmation que les Paramètres du salon.
  import { t } from "../../i18n/i18n.svelte";
  import * as S from "../../salon/salon.svelte";
  import { vue } from "../../salon/salon.svelte";
  import { texteDebit } from "../../ui/debit-texte";
  import CopyField from "../../ui/CopyField.svelte";
  import InlineConfirm from "../../ui/InlineConfirm.svelte";
  import QrCode from "../../ui/QrCode.svelte";
  import { X } from "../../ui/Icon";
  import { mesPartages } from "../../storage/partages.svelte";
  import { fragmentInvitation } from "../../storage/partages";
  import { SALON_PATH } from "../../salon/liens";
  import { salonOuvert } from "./ouvert.svelte";

  /** `onfermer` : carte dans le fil, avec ×. Sans lui : contenu de la feuille « Inviter ». */
  let { onfermer }: { onfermer?: () => void } = $props();
  const uid = $props.id();
  const invitation = $derived(vue.nouvelleInvitation ?? vue.pret);
  // Après un rechargement : le mot de passe du salon créé, gardé scellé avec le retour dans la
  // liste du compte (D42-113, 4), et son lien d'invitation ; montré masqué, « Afficher » et
  // « Copier » (créateur seulement ; jamais pour un salon rejoint).
  const garde = $derived.by(() => {
    if (invitation || !vue.createur || salonOuvert.id === null) return null;
    const p = mesPartages.liste.find((x) => x.id === salonOuvert.id);
    const f = p ? fragmentInvitation(p.invitation ?? "") : "";
    return p?.sorte === "salon" && p.retour?.mdp && f !== "" ? { lien: location.origin + SALON_PATH + f, mdp: p.retour.mdp } : null;
  });
  let message = $state("");
  let qrOuvert = $state(false);
  async function nouveauLien(): Promise<void> {
    const e = await S.exclureSiege();
    message = e === null ? "" : e === "rate" ? texteDebit() : e === "occupied" || e === "offre_requise" || e === "palier" ? t(`salon.gestion.err.${e}`) : t("salon.gestion.err.generique");
  }
</script>

{#snippet qr(lien: string)}
  <details class="qr" bind:open={qrOuvert}>
    <summary>{t(qrOuvert ? "salon.inviter.qr.masquer" : "salon.inviter.qr")}</summary>
    <QrCode text={lien} label={t("salon.ready.qr")} />
  </details>
{/snippet}

<section class={["invitez", { carte: !!onfermer }]} aria-labelledby="{uid}-t" data-invitez={onfermer ? "carte" : "feuille"}>
  {#if onfermer}
    <div class="tete">
      <h2 id="{uid}-t">{t("salon.inviter.titre")}</h2>
      <button type="button" class="fermer" aria-label={t("salon.inviter.masquer")} onclick={onfermer} data-invitez-fermer><X size={18} aria-hidden="true" /></button>
    </div>
  {:else}
    <h2 id="{uid}-t" class="sr-only">{t("salon.inviter.titre")}</h2>
  {/if}
  {#if invitation}
    {#if vue.nouvelleInvitation && vue.nouvelleInvitation.sansColis.length > 0}
      <!-- Entrée libre (D42-113) : les autres membres suivent seuls ; ceux-ci n'ont pas de clé de retour. -->
      <p class="info-note" data-sans-colis>{t("salon.invitation.sansColis", { n: vue.nouvelleInvitation.sansColis.length })}</p>
    {/if}
    <CopyField label={t("salon.ready.link")} value={invitation.lien} />
    <CopyField label={t("salon.ready.password")} value={invitation.mdp} whole />
    <p class="info-note" data-mdp-note>{t("salon.ready.password.hint")}</p>
    {@render qr(invitation.lien)}
  {:else if garde}
    <CopyField label={t("salon.ready.link")} value={garde.lien} />
    <div data-room-password><CopyField label={t("rooms.password")} value={garde.mdp} whole secret /></div>
    <p class="info-note" data-mdp-note>{t("salon.ready.password.hint")}</p>
    {@render qr(garde.lien)}
  {:else if vue.createur}
    <p class="info-note" data-invitez-sans>{t("salon.inviter.sans")}</p>
  {/if}
  {#if vue.createur}
    <div class="nouveau" data-invitez-nouveau><InlineConfirm label={t("salon.invitation.nouvelle")} message={t("salon.invitation.confirm")} confirmLabel={t("salon.invitation.nouvelle")} kind="warn" triggerVariant="secondary" onconfirm={nouveauLien} /></div>
    {#if message}<p class="note" role="status">{message}</p>{/if}
  {/if}
</section>

<style>
  .invitez {
    display: grid;
    gap: var(--sp-3);
  }
  /* Marge de 16 px sur les côtés au téléphone (audit visuel B9). */
  .carte {
    margin: var(--sp-3) auto;
    width: min(100% - 32px, 440px);
    padding: var(--sp-4);
    border-radius: 16px;
    background: var(--surface-2);
    box-shadow: inset 0 0 0 1px var(--hair);
  }
  .tete {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-2);
    margin: -6px -6px 0 0;
  }
  h2 {
    margin: 0;
    font-size: 1.0625rem;
    font-weight: 700;
  }
  .fermer {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--text-2);
    cursor: pointer;
  }
  .fermer:focus-visible {
    outline: 2px solid var(--accent-text);
  }
  p {
    margin: 0;
  }
  .qr {
    display: grid;
    justify-items: center;
  }
  .nouveau {
    display: grid;
    justify-items: center;
    padding-block-start: var(--sp-2);
    border-block-start: 1px solid var(--hair);
  }
  .qr summary {
    min-height: 44px;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    color: var(--accent-text);
    font-weight: 600;
  }
  .qr :global(svg) {
    max-width: 200px;
  }
</style>
