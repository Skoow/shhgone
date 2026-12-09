<script lang="ts">
  // Retour au site depuis un salon (demande du propriétaire, 9 décembre) : le salon prend toute la
  // fenêtre (CONV-11, barre du site cachée) ; un bouton nommé « Retour au site » (« Retour » sur
  // téléphone) ouvre une courte liste : Accueil, Salons, Partages, Paramètres (ou Se connecter).
  // Vrais liens (chargement de page) : la garde de sortie du salon prévient comme avant. Échap ou
  // un appui ailleurs ferme la liste ; le focus revient au bouton.
  import { account } from "../../account/session.svelte";
  import { href } from "../../app/router.svelte";
  import { getLang, t } from "../../i18n/i18n.svelte";
  import { parOrdreAlpha } from "../../i18n/ordre";
  import { ChevronLeft, Folder, MessagesSquare, SlidersHorizontal, User } from "../../ui/Icon";
  import Logo from "../../ui/Logo.svelte";

  const uid = $props.id();
  let ouvert = $state(false);
  let bouton: HTMLButtonElement | undefined = $state();
  let boite: HTMLDivElement | undefined = $state();
  // Compte seulement dans une version avec comptes (__COMPTES__) ; sinon ni Paramètres ni connexion.
  const connecte = $derived(__COMPTES__ && account.etat === "ouvert");
  // Par ordre alphabétique dans la langue affichée (décision du propriétaire du 9 décembre).
  type Lien = { path: string; lib: string; ic: "logo" | "salons" | "partages" | "params" | "connexion" };
  const liens = $derived(
    parOrdreAlpha<Lien>(
      [
        { path: "/", lib: t("salon.sortie.accueil"), ic: "logo" },
        { path: "/rooms", lib: t("nav.rooms"), ic: "salons" },
        { path: "/shares", lib: t("nav.shares"), ic: "partages" },
        ...(connecte ? [{ path: "/account", lib: t("nav.account.settings"), ic: "params" as const }] : __COMPTES__ ? [{ path: "/account/sign-in", lib: t("account.login.title"), ic: "connexion" as const }] : []),
      ],
      (l) => l.lib,
      getLang(),
    ),
  );

  function fermer(rendreFocus: boolean) {
    ouvert = false;
    if (rendreFocus) bouton?.focus();
  }
  $effect(() => {
    if (!ouvert) return;
    const ailleurs = (e: PointerEvent) => {
      if (boite && !boite.contains(e.target as Node)) fermer(false);
    };
    const touche = (e: KeyboardEvent) => {
      if (e.key === "Escape") fermer(true);
    };
    document.addEventListener("pointerdown", ailleurs, true);
    document.addEventListener("keydown", touche);
    return () => {
      document.removeEventListener("pointerdown", ailleurs, true);
      document.removeEventListener("keydown", touche);
    };
  });
</script>

<div class="sortie" bind:this={boite}>
  <button type="button" class="ouvrir" bind:this={bouton} aria-expanded={ouvert} aria-controls="{uid}-liste" onclick={() => (ouvert = !ouvert)} data-salon-accueil>
    <ChevronLeft size={20} strokeWidth={2} aria-hidden="true" />
    <span class="marque" aria-hidden="true"><Logo variant="mark" /></span>
    <span class="long">{t("salon.sortie.bouton")}</span><span class="court" aria-hidden="true">{t("salon.sortie.court")}</span>
  </button>
  {#if ouvert}
    <ul class="liste" id="{uid}-liste" data-salon-sortie>
      {#each liens as l (l.path)}
        <li>
          <a href={href(l.path)}>
            {#if l.ic === "logo"}<span class="ic"><Logo variant="mark" /></span>
            {:else if l.ic === "salons"}<MessagesSquare size={18} aria-hidden="true" />
            {:else if l.ic === "partages"}<Folder size={18} aria-hidden="true" />
            {:else if l.ic === "params"}<SlidersHorizontal size={18} aria-hidden="true" />
            {:else}<User size={18} aria-hidden="true" />{/if}{l.lib}</a
          >
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .sortie {
    position: relative;
    flex: none;
  }
  .ouvrir {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 44px;
    padding-inline: 6px 12px;
    border: 0;
    border-radius: 12px;
    background: transparent;
    box-shadow: inset 0 0 0 1px var(--hair);
    color: var(--text);
    font: inherit;
    font-size: 0.875rem;
    font-weight: 560;
    cursor: pointer;
  }
  .marque :global(svg) {
    display: block;
    width: 22px;
    height: auto;
  }
  .court {
    display: none;
  }
  .ouvrir:hover {
    background: rgb(var(--fg-rgb) / 0.06);
  }
  .ouvrir:focus-visible,
  .liste a:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 1px;
  }
  .liste {
    position: absolute;
    z-index: 30;
    top: calc(100% + 6px);
    left: 0;
    min-width: 13rem;
    margin: 0;
    padding: 6px;
    list-style: none;
    border-radius: 12px;
    background: var(--card-solid);
    box-shadow:
      inset 0 0 0 1px var(--hair),
      0 12px 28px -12px rgb(var(--shadow-rgb) / 0.45);
  }
  .liste a {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    padding-inline: 10px;
    border-radius: 8px;
    color: var(--text);
    text-decoration: none;
    font-size: 0.9375rem;
  }
  .liste a:hover {
    background: rgb(var(--fg-rgb) / 0.06);
  }
  .ic :global(svg) {
    display: block;
    width: 18px;
    height: auto;
  }
  @media (max-width: 899px) {
    .marque,
    .long {
      display: none;
    }
    .court {
      display: inline;
    }
  }
  @media (forced-colors: active) {
    .ouvrir,
    .liste {
      border: 1px solid CanvasText;
    }
  }
</style>
