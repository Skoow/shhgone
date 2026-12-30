<script lang="ts">
  // Barre du haut, ordinateur et tablette : « Se connecter », ou, connecté, un menu au nom du compte (« Mon compte » tant
  // qu'il n'est pas lu) avec « Mon compte » et « Se déconnecter ». Motif disclosure (bouton aria-expanded, liste de liens
  // et de boutons). Clavier : Entrée et Espace ouvrent, flèches haut et bas parcourent, Échap ferme et rend le focus au
  // bouton, Tab hors du menu le ferme ; un clic ailleurs aussi. Téléphone (< 768 px) : MobileMenu.svelte.
  import { flushSync } from "svelte";
  import { currentPath, followLink, href, navigate, router } from "../app/router.svelte";
  import { t } from "../i18n/i18n.svelte";
  import { announce } from "./announce";
  import { ChevronDown, LogOut, User } from "./Icon";
  import ConfirmDialog from "./ConfirmDialog.svelte";
  import Avatar from "./Avatar.svelte";
  import { accountFlag } from "../app/account-flag.svelte";

  let confirmerSortie = $state(false);
  async function deconnecter() {
    await accountFlag.logout?.();
    announce(t("account.logout.done"));
    // Depuis la page Compte : la page de connexion, comme le bouton de la page sur téléphone.
    if (router.current.name === "compte") navigate("/account/sign-in");
  }

  let open = $state(false);
  let box: HTMLElement | undefined = $state();
  let button: HTMLButtonElement | undefined = $state();
  let panel: HTMLElement | undefined = $state();
  const uid = $props.id();

  // Relue à chaque changement de route (router.current) : l'adresse seule n'est pas réactive.
  const here = (p: string) => (void router.current, currentPath() === href(p) ? "page" : undefined);

  const items = (): HTMLElement[] => [...(panel?.querySelectorAll<HTMLElement>("[data-nav-item]") ?? [])];
  function close(focusBack = false) {
    if (open && focusBack) button?.focus();
    open = false;
  }
  function onButtonKey(e: KeyboardEvent) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      flushSync(() => (open = true));
      items().at(e.key === "ArrowDown" ? 0 : -1)?.focus();
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      close(true);
    }
  }
  function onPanelKey(e: KeyboardEvent) {
    const list = items();
    const i = list.indexOf(document.activeElement as HTMLElement);
    const vers = { ArrowDown: i + 1, ArrowUp: i < 0 ? -1 : i - 1, Home: 0, End: -1 }[e.key];
    if (vers !== undefined) {
      e.preventDefault();
      list.at(vers % list.length)?.focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      close(true);
    }
  }
  // Flèches, Début, Fin, Échap : délégués à la liste (les entrées sont des liens et des boutons).
  const keys = (node: HTMLElement) => {
    node.addEventListener("keydown", onPanelKey);
    return () => node.removeEventListener("keydown", onPanelKey);
  };
  function onFocusOut(e: FocusEvent) {
    const next = e.relatedTarget as Node | null;
    if (!next || !box?.contains(next)) close();
  }
  // Clic ailleurs : ferme, sans voler le focus.
  $effect(() => {
    if (!open) return;
    const down = (e: Event) => {
      if (!box?.contains(e.target as Node)) close();
    };
    document.addEventListener("pointerdown", down, true);
    return () => document.removeEventListener("pointerdown", down, true);
  });
  // Changement d'écran : menu fermé.
  $effect(() => {
    void router.current;
    open = false;
  });
</script>

<nav class="topnav" aria-label={t("nav.label")}>
  <div class="acts">
    {#if accountFlag.connected}
      <div class="acc" bind:this={box} onfocusout={onFocusOut}>
        <button
          type="button"
          bind:this={button}
          class={["btn", "ghost", "acc-b", { on: open }]}
          aria-expanded={open}
          aria-controls="{uid}-account"
          aria-current={here("/account")}
          onclick={() => (open = !open)}
          onkeydown={onButtonKey}
          data-nav-account
        >
          <Avatar photo={accountFlag.photo} name={accountFlag.pseudo ?? "?"} size={30} />
          <span class="acc-n">{accountFlag.pseudo ?? t("nav.menu.myAccount")}</span>
          <ChevronDown size={15} strokeWidth={2} aria-hidden="true" />
        </button>
        <div class="panel" id="{uid}-account" hidden={!open} bind:this={panel}>
          <ul {@attach keys}>
            <li>
              <a class="ai" href={href("/account")} aria-current={here("/account")} data-nav-item onclick={(e) => {
                  close();
                  followLink(e, "/account");
                }}><User size={18} strokeWidth={1.8} aria-hidden="true" />{t("nav.menu.myAccount")}</a
              >
            </li>
            {#if accountFlag.logout}
              <li>
                <button type="button" class="ai out" aria-haspopup="dialog" data-nav-item data-nav-logout onclick={() => {
                    close();
                    confirmerSortie = true;
                  }}><LogOut size={18} strokeWidth={1.8} aria-hidden="true" />{t("account.logout")}</button>
              </li>
            {/if}
          </ul>
        </div>
      </div>
    {:else}
      <a class="btn ghost" href={href("/account/sign-in")} aria-current={here("/account/sign-in")} onclick={(e) => followLink(e, "/account/sign-in")}>{t("account.login.title")}</a>
    {/if}
    <!-- Thème clair ou sombre : dans le pied de page depuis le 9 décembre (AppShell.svelte). -->
  </div>
</nav>
<ConfirmDialog bind:open={confirmerSortie} title={t("account.logout.confirm.title")} message={t("account.logout.confirm")} yesLabel={t("account.logout")} noLabel={t("common.cancel")} onyes={deconnecter} />

<style>
  .topnav {
    display: none;
  }
  @media (min-width: 768px) {
    .topnav {
      display: flex;
      flex: 1 1 auto;
      align-items: center;
      justify-content: flex-end;
      /* Jamais rognée : si les actions (Se connecter) ne
         tiennent pas à côté du logo (tablette en portrait, 768 px), la barre passe sur sa propre
         ligne, sous le logo, au lieu de cacher « Se connecter » hors de l'écran. */
      min-width: max-content;
    }
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .btn.ghost:hover,
  .btn.ghost[aria-current="page"] {
    background: rgb(var(--fg-rgb) / 0.08);
  }
  .acc-b :global(svg) {
    color: rgb(var(--fg-rgb) / 0.7);
    transition: transform var(--dur-base) var(--ease-out);
  }
  .acc-b.on :global(svg) {
    transform: rotate(180deg);
    color: var(--accent-text);
  }
  .btn:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  .panel {
    position: absolute;
    inset-block-start: calc(100% + 10px);
    inset-inline-end: 0;
    z-index: 30;
    width: 220px;
    padding: 8px;
    border-radius: 18px;
    background: var(--menu-bg);
    box-shadow:
      inset 0 0 0 1px rgb(var(--blue-2-rgb) / 0.16),
      inset 0 1px 0 rgb(255 255 255 / 0.06),
      0 24px 48px -24px rgb(var(--shadow-rgb) / 0.7);
    transform-origin: calc(100% - 24px) 0;
  }
  .panel:not([hidden]) {
    animation: drop 220ms var(--ease-out) both;
  }
  @keyframes drop {
    from {
      opacity: 0;
      transform: translateY(-6px) scale(0.98);
    }
  }
  .panel ul {
    display: grid;
    gap: 2px;
  }
  .acts {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
  }
  .btn {
    display: inline-flex;
    align-items: center;
    min-height: 40px;
    padding: 0 16px;
    border-radius: 12px;
    font-size: 0.9375rem;
    font-weight: 620;
    text-decoration: none;
    white-space: nowrap;
    transition:
      background-color var(--dur-fast) var(--ease-out),
      border-color var(--dur-fast) var(--ease-out),
      transform var(--dur-press) var(--ease-out);
  }
  .btn.ghost {
    border: 0;
    background: transparent;
    color: var(--fg-hi);
  }
  /* Menu du compte (4 décembre) : bouton au nom du pseudo, panneau aligné à droite. */
  .acc {
    position: relative;
  }
  .acc-b:not(#_) {
    position: relative;
    gap: 8px;
    padding: 4px 12px 4px 4px;
    border-radius: var(--r-pill);
    background: rgb(var(--fg-rgb) / 0.06);
    box-shadow: inset 0 0 0 1px rgb(var(--fg-rgb) / 0.1);
    font-family: inherit;
    font-weight: 620;
    cursor: pointer;
  }
  .acc-n {
    max-width: 16ch;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .ai {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-height: 40px;
    padding: 0 12px;
    border: 0;
    border-radius: 10px;
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: 0.9375rem;
    font-weight: 560;
    text-align: start;
    text-decoration: none;
    cursor: pointer;
  }
  .ai:hover,
  .ai:focus-visible {
    background: rgb(var(--fg-rgb) / 0.05);
  }
  .ai:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  /* « Se déconnecter » : fond rouge (demande du 4 décembre). */
  .ai.out {
    margin-block-start: 4px;
    background: var(--danger-tint);
    color: var(--danger);
  }
  .ai.out:hover,
  .ai.out:focus-visible {
    background: color-mix(in srgb, var(--danger) 20%, transparent);
  }
  .btn:active {
    transform: scale(0.97);
  }
  /* Tablette : tout tient sur une ligne. */
  @media (max-width: 1023px) {
    .btn {
      padding: 0 12px;
      font-size: 0.875rem;
    }
  }
  /* Tablette tactile (iPad) et téléphone en paysage : cibles d'appui de 44 px (40 px à la
     souris). */
  @media (pointer: coarse) {
    .btn {
      min-height: 44px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .panel:not([hidden]) {
      animation: none;
    }
    .btn,
    .acc-b :global(svg) {
      transition: none;
    }
  }
  @media (forced-colors: active) {
    .panel {
      border: 1px solid CanvasText;
    }
    .btn:not(.ghost) {
      border: 1px solid ButtonText;
    }
    /* Page en cours : le fond léger disparaît en couleurs forcées ; un cadre la montre. */
    .btn.ghost[aria-current="page"] {
      outline: 1px solid Highlight;
    }
  }
</style>
