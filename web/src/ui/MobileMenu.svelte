<script lang="ts">
  // Menu du téléphone (< 768 px). Motif disclosure (bouton aria-expanded qui montre une liste de
  // liens, pas un role="menu"), comme les menus de TopNav. Échap ferme et rend le focus au bouton ;
  // un clic ailleurs ou un changement d'écran le ferme. « Sécurité » (décision du propriétaire,
  // 17 décembre : les écrans du compte n'ont pas de pied de page), puis le compte ;
  // Confidentialité, Conditions, Signaler… restent dans le pied de page.
  import { currentPath, followLink, href, router } from "../app/router.svelte";
  import { accountFlag } from "../app/account-flag.svelte";
  import { ouvrirCouche } from "../app/precedent";
  import { t } from "../i18n/i18n.svelte";
  import { ChevronRight, ShieldCheck, User } from "./Icon";
  import { untrack, type Component } from "svelte";

  let open = $state(false);
  let wrap: HTMLElement | undefined = $state();
  let button: HTMLButtonElement | undefined = $state();
  const uid = $props.id();

  const here = (p: string) => (currentPath() === href(p) ? "page" : undefined);

  function close(focusBack = false) {
    if (!open) return;
    open = false;
    if (focusBack) button?.focus();
  }
  // Clic ailleurs : ferme, sans voler le focus.
  $effect(() => {
    if (!open) return;
    // Le voile (mm-scrim) est dans `wrap` : un appui dessus ferme aussi (retour du propriétaire
    // du 11 décembre : toucher ailleurs sur la page ne fermait pas le menu).
    const down = (e: Event) => {
      const cible = e.target as Element;
      if (!wrap?.contains(cible) || cible.classList?.contains("mm-scrim")) open = false;
    };
    // Clavier : le focus qui sort du menu le ferme (la page derrière est
    // voilée : on n'y tabule pas à l'aveugle), et Échap le ferme où que soit le focus.
    const sorti = (e: FocusEvent) => {
      const vers = e.relatedTarget as Node | null;
      if (vers && !wrap?.contains(vers)) open = false;
    };
    const touche = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close(true);
      }
    };
    document.addEventListener("pointerdown", down, true);
    wrap?.addEventListener("focusout", sorti);
    window.addEventListener("keydown", touche);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      wrap?.removeEventListener("focusout", sorti);
      window.removeEventListener("keydown", touche);
    };
  });
  // Menu ouvert : modal (MOBILE-14). La page dessous ne défile plus et sort du parcours clavier
  // (inert) ; « Précédent » du téléphone ferme le menu (app/precedent.ts, décision n° 9).
  $effect(() => {
    if (!open) return;
    const html = document.documentElement;
    html.classList.add("mm-ouvert");
    const dessous = [...document.querySelectorAll<HTMLElement>("main#contenu, footer[data-foot], [data-english-bar], .banner-slot")];
    for (const e of dessous) e.inert = true;
    const c = untrack(() => ouvrirCouche(() => (open = false)));
    return () => {
      html.classList.remove("mm-ouvert");
      for (const e of dessous) e.inert = false;
      c.fermer();
    };
  });
  // Changement d'écran : menu fermé.
  $effect(() => {
    void router.current;
    open = false;
  });
</script>

{#snippet lien(label: string, path: string, Icone: Component)}
  <a
    class="mm-l"
    href={href(path)}
    aria-current={here(path)}
    onclick={(e) => {
      close();
      followLink(e, path);
    }}
  >
    <span class="mm-ic" aria-hidden="true"><Icone size={20} strokeWidth={1.9} /></span>
    <span class="mm-t">{label}</span>
    <ChevronRight size={18} strokeWidth={1.9} aria-hidden="true" />
  </a>
{/snippet}

<div class="mm" bind:this={wrap}>
  <button
    bind:this={button}
    type="button"
    class="mm-b"
    aria-expanded={open}
    aria-controls="{uid}-menu"
    aria-label={open ? t("nav.menu.close") : t("nav.menu.open")}
    onclick={() => (open = !open)}
    data-menu-button
  >
    <!-- Trois traits qui deviennent une croix. -->
    <span class="burger" aria-hidden="true"><span></span><span></span><span></span></span>
  </button>
  <!-- Voile sous le menu ouvert : la page s'assombrit ; un appui dessus ferme. -->
  {#if open}<div class="mm-scrim" aria-hidden="true"></div>{/if}
  <nav class="mm-p" id="{uid}-menu" aria-label={t("nav.label")} hidden={!open} data-menu>
    <ul class="mm-list">
      <li>{@render lien(t("nav.security"), "/security", ShieldCheck)}</li>
    </ul>
    <div class="mm-acct" style:--i={1}>
      {#if accountFlag.connected}
        <ul class="mm-list">
          <li>{@render lien(t("nav.menu.myAccount"), "/account", User)}</li>
        </ul>
      {:else}
        <a
          class="mm-in"
          href={href("/account/sign-in")}
          onclick={(e) => {
            close();
            followLink(e, "/account/sign-in");
          }}>{t("account.login.title")}</a
        >
      {/if}
    </div>
    <!-- Thème : dans le pied de page, au même endroit que sur ordinateur (9 décembre) ; langue :
         celle du navigateur (D42-108), aucun choix ici. -->
  </nav>
</div>

<style>
  .mm {
    display: none;
  }
  @media (max-width: 767px) {
    .mm {
      display: block;
      margin-inline-start: auto;
    }
  }
  .mm-b {
    display: inline-grid;
    place-items: center;
    width: 44px;
    height: 44px;
    margin-inline-end: -10px;
    border: 0;
    border-radius: var(--r-md);
    background: transparent;
    color: var(--text);
    cursor: pointer;
  }
  /* ☰ → ✕ : le trait du milieu s'efface, les deux autres pivotent vers le centre ; un léger
     rebond à l'arrivée. Mouvement réduit : la croix apparaît sans transition. */
  .burger {
    position: relative;
    display: block;
    width: 22px;
    height: 16px;
  }
  .burger span {
    position: absolute;
    left: 0;
    top: calc(50% - 1px);
    width: 100%;
    height: 2px;
    border-radius: 2px;
    background: currentColor;
    transition:
      transform 360ms cubic-bezier(0.34, 1.56, 0.64, 1),
      opacity 200ms var(--ease-out),
      width 260ms var(--ease-out);
  }
  .burger span:nth-child(1) {
    transform: translateY(-7px);
  }
  .burger span:nth-child(2) {
    width: 70%;
    left: auto;
    right: 0;
  }
  .burger span:nth-child(3) {
    transform: translateY(7px);
  }
  .mm-b[aria-expanded="true"] .burger span:nth-child(1) {
    transform: translateY(0) rotate(45deg);
  }
  .mm-b[aria-expanded="true"] .burger span:nth-child(2) {
    opacity: 0;
    width: 0;
  }
  .mm-b[aria-expanded="true"] .burger span:nth-child(3) {
    transform: translateY(0) rotate(-45deg);
  }
  .mm-b[aria-expanded="true"] {
    color: var(--accent-text);
  }
  @media (prefers-reduced-motion: reduce) {
    .burger span {
      transition: none;
    }
  }
  @media (forced-colors: active) {
    .burger span {
      background: ButtonText;
    }
  }
  .mm-b:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  /* Panneau sous l'en-tête, pleine largeur. 9 décembre (A) : verre semi-transparent flouté,
     accordé à la barre de titre (au lieu d'un fond plein trop sombre) ; 96 % du fond :
     contraste AA du texte même sur un fond blanc ou noir flouté dessous ; repli opaque sans
     backdrop-filter, en contraste renforcé ou en transparence réduite. Ouverture : le panneau
     glisse et s'éclaire, les entrées arrivent l'une après l'autre. */
  .mm-p {
    position: absolute;
    inset-inline: 0;
    inset-block-start: 100%;
    max-height: calc(100dvh - 72px);
    overflow-y: auto;
    padding: var(--sp-3) max(var(--sp-4), env(safe-area-inset-left)) calc(var(--sp-5) + env(safe-area-inset-bottom, 0px));
    /* Même fond que la barre de titre défilée (retour du propriétaire du 11 décembre : écart de
       teinte entre la barre et le menu) ; la barre prend ce fond aussi, menu ouvert (plus bas). */
    background: color-mix(in srgb, var(--bg) 96%, transparent);
    -webkit-backdrop-filter: blur(24px) saturate(1.3);
    backdrop-filter: blur(24px) saturate(1.3);
    border-block-end: 1px solid var(--line-strong);
    border-radius: 0 0 var(--r-xl) var(--r-xl);
    box-shadow: 0 28px 60px rgb(var(--shadow-rgb) / 0.55);
  }
  :global(.top:has([data-menu]:not([hidden]))) {
    background: color-mix(in srgb, var(--bg) 96%, transparent);
    -webkit-backdrop-filter: blur(20px) saturate(1.2);
    backdrop-filter: blur(20px) saturate(1.2);
  }
  .mm-p[hidden] {
    display: none;
  }
  @supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
    .mm-p {
      background: var(--surface-1);
    }
  }
  @media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {
    .mm-p {
      background: var(--surface-1);
      -webkit-backdrop-filter: none;
      backdrop-filter: none;
    }
  }
  .mm-scrim {
    position: absolute;
    inset-inline: 0;
    inset-block-start: 100%;
    height: 100dvh;
    background: rgb(4 6 10 / 0.38);
    -webkit-backdrop-filter: blur(3px);
    backdrop-filter: blur(3px);
  }
  @media (prefers-reduced-motion: no-preference) {
    .mm-scrim {
      animation: mm-fade 220ms var(--ease-out) both;
    }
  }
  @keyframes mm-fade {
    from {
      opacity: 0;
    }
  }
  @media (prefers-reduced-motion: no-preference) {
    .mm-p:not([hidden]) {
      animation: mm-in 260ms var(--ease-out) both;
    }
    .mm-p:not([hidden]) :is(.mm-list > li, .mm-acct) {
      animation: mm-item 320ms var(--ease-out) both;
      animation-delay: calc(40ms + var(--i, 0) * 35ms);
    }
  }
  @keyframes mm-in {
    from {
      opacity: 0;
      transform: translateY(-10px);
    }
  }
  @keyframes mm-item {
    from {
      opacity: 0;
      transform: translateY(-6px);
    }
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .mm-list {
    display: grid;
    gap: 2px;
  }
  .mm-l {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    width: 100%;
    min-height: 52px;
    padding: 0 var(--sp-2);
    border: 0;
    border-radius: var(--r-md);
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: var(--fs-body);
    font-weight: 560;
    text-align: start;
    text-decoration: none;
    cursor: pointer;
  }
  .mm-l:active {
    background: rgb(var(--fg-rgb) / 0.05);
  }
  .mm-l :global(svg:last-child) {
    color: var(--text-3);
  }
  .mm-ic {
    display: grid;
    place-items: center;
    flex: none;
    width: 36px;
    height: 36px;
    border-radius: 11px;
    background: rgb(var(--fg-rgb) / 0.05);
    box-shadow: inset 0 0 0 1px var(--hair);
    color: var(--accent-text);
  }
  .mm-t {
    flex: 1 1 auto;
    min-width: 0;
  }
  .mm-l[aria-current="page"] {
    background: rgb(var(--accent-rgb) / 0.08);
    color: var(--accent-text);
  }
  :global(html.mm-ouvert) {
    overflow: hidden;
  }
  .mm-acct {
    margin-block-start: var(--sp-3);
    padding-block-start: var(--sp-3);
    border-block-start: 1px solid var(--hair);
  }
  .mm-in {
    display: grid;
    place-items: center;
    min-height: 48px;
    padding-inline: var(--sp-2);
    border-radius: var(--r-pill);
    font-weight: 600;
    text-align: center;
    text-decoration: none;
  }
  .mm-in {
    background: var(--text);
    color: var(--bg);
  }
  :is(.mm-l, .mm-in):focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  @media (forced-colors: active) {
    .mm-p,
    .mm-in {
      border: 1px solid CanvasText;
    }
  }
</style>
