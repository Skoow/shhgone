<script lang="ts">
  // ⚙ de l'écran de messagerie (conception du 9 décembre, §1) : sans barre du haut ni pied de page,
  // les Paramètres du compte et l'interrupteur du thème passent ici (sinon introuvables). Menu
  // déroulant : Échap ou un appui ailleurs le ferme, le focus revient au bouton ; flèches haut et bas.
  import { tick } from "svelte";
  import { href, navigate } from "../../app/router.svelte";
  import { t } from "../../i18n/i18n.svelte";
  import { SlidersHorizontal } from "../../ui/Icon";
  import ThemeToggle from "../../ui/ThemeToggle.svelte";

  let { haut = false }: { haut?: boolean } = $props();
  const uid = $props.id();
  let ouvert = $state(false);
  let bouton: HTMLButtonElement | undefined = $state();
  let boite: HTMLDivElement | undefined = $state();
  const items = () => [...(boite?.querySelectorAll<HTMLElement>("[role=menuitem], [role=switch]") ?? [])];

  async function ouvrir(): Promise<void> {
    ouvert = !ouvert;
    if (ouvert) {
      await tick();
      items()[0]?.focus();
    }
  }
  function fermer(rendre: boolean): void {
    ouvert = false;
    if (rendre) bouton?.focus();
  }
  $effect(() => {
    if (!ouvert) return;
    const dehors = (e: PointerEvent) => {
      if (boite && !boite.contains(e.target as Node)) fermer(false);
    };
    const touche = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        fermer(true);
        return;
      }
      const l = items();
      const i = l.indexOf(document.activeElement as HTMLElement);
      if (i < 0 || !["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
      e.preventDefault();
      const j = e.key === "Home" ? 0 : e.key === "End" ? l.length - 1 : (i + (e.key === "ArrowDown" ? 1 : l.length - 1)) % l.length;
      l[j]?.focus();
    };
    document.addEventListener("pointerdown", dehors, true);
    document.addEventListener("keydown", touche);
    return () => {
      document.removeEventListener("pointerdown", dehors, true);
      document.removeEventListener("keydown", touche);
    };
  });
</script>

<div class={["reglages", { haut }]} bind:this={boite}>
  <button type="button" class="ic" bind:this={bouton} aria-label={t("salons.reglages")} aria-haspopup="menu" aria-expanded={ouvert} aria-controls="{uid}-menu" onclick={ouvrir} data-salons-reglages>
    <SlidersHorizontal size={20} aria-hidden="true" />
  </button>
  {#if ouvert}
    <div class="menu" id="{uid}-menu" role="menu" aria-label={t("salons.reglages")}>
      <a role="menuitem" href={href("/account")} onclick={(e) => (e.preventDefault(), fermer(false), navigate("/account"))}>{t("nav.account.settings")}</a>
      <div class="theme"><ThemeToggle /></div>
    </div>
  {/if}
</div>

<style>
  .reglages {
    position: relative;
  }
  .ic {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--text-2);
    cursor: pointer;
  }
  .ic:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  @media (hover: hover) {
    .ic:hover {
      background: rgb(var(--fg-rgb) / 0.06);
      color: var(--text);
    }
  }
  .menu {
    position: absolute;
    inset-block-end: calc(100% + 6px);
    inset-inline-end: 0;
    z-index: 40;
    display: grid;
    min-width: 15rem;
    padding: 6px;
    border-radius: 14px;
    background: var(--surface-2);
    box-shadow:
      0 0 0 1px var(--hair-2),
      0 12px 32px rgb(var(--shadow-rgb) / 0.3);
  }
  .haut .menu {
    inset-block: calc(100% + 6px) auto;
  }
  .menu a {
    display: flex;
    align-items: center;
    min-height: 44px;
    padding: 0 12px;
    border-radius: 10px;
    color: var(--text);
    text-decoration: none;
    white-space: nowrap;
  }
  .menu a:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: -2px;
  }
  @media (hover: hover) {
    .menu a:hover {
      background: rgb(var(--fg-rgb) / 0.06);
    }
  }
  .theme {
    padding: 0 12px;
    border-top: 1px solid var(--hair);
    margin-top: 4px;
  }
</style>
