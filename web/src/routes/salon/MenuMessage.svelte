<script lang="ts" module>
  import type { Component } from "svelte";
  export type ActionMessage = { id: string; lib: string; icone: Component<{ size?: number; "aria-hidden"?: "true" }>; danger?: boolean; /** Focus rendu au ⋮ avant l'action (feuille ou fenêtre qui le rendra ensuite). */ rendre?: boolean; onpress: () => void };
</script>

<script lang="ts">
  // Menu d'un message (conception du 9 décembre, H1), comme une messagerie connue (disposition
  // seulement) : appui long sur la bulle, ou son ⋮. Le fond se floute et s'assombrit, la bulle reste
  // nette au-dessus (classe « leve » posée par la conversation) ; au-dessus d'elle, la pilule des
  // réactions rapides avec « + » ; dessous, une carte : Répondre, Copier, Modifier, Infos, puis
  // Supprimer en rouge après un trait. Le menu reste toujours dans l'écran. Échap, un appui à côté
  // ou Précédent (app/precedent.ts) le ferment ; le focus est piégé dedans, puis rendu au ⋮.
  import { onMount, tick, untrack } from "svelte";
  import { ouvrirCouche } from "../../app/precedent";
  import { t } from "../../i18n/i18n.svelte";
  import { Plus } from "../../ui/Icon";
  import Emojis from "./Emojis.svelte";

  type Props = {
    /** Bulle du message (position du menu), lue à chaque placement. */
    bulle: () => HTMLElement | null;
    moi: boolean;
    titre: string;
    rapides: readonly string[];
    mienne: string | null;
    onreagir: (emoji: string) => void;
    actions: readonly ActionMessage[];
    /** Fermé : `rendre` = le focus revient au ⋮ (Échap, appui à côté, Précédent). */
    onfermer: (rendre: boolean) => void;
  };
  let { bulle, moi, titre, rapides, mienne, onreagir, actions, onfermer }: Props = $props();
  const uid = $props.id();
  let boite: HTMLDivElement | undefined = $state();
  let pilule: HTMLDivElement | undefined = $state();
  let carte: HTMLDivElement | undefined = $state();
  let plus = $state(false);
  let pos = $state({ pt: 0, px: 0, ct: 0, cx: 0, pret: false });
  const normales = $derived(actions.filter((a) => !a.danger));
  const dangers = $derived(actions.filter((a) => a.danger));

  /** Pilule au-dessus de la bulle, carte dessous ; tout serré dans l'écran (marge 8 px). */
  function placer(): void {
    const el = bulle();
    if (!pilule || !carte || !el) return;
    const vv = window.visualViewport;
    const h = vv?.height ?? innerHeight;
    const w = vv?.width ?? innerWidth;
    const top0 = vv?.offsetTop ?? 0;
    const r = el.getBoundingClientRect();
    const ph = pilule.offsetHeight;
    const pw = pilule.offsetWidth;
    const ch = carte.offsetHeight;
    const cw = carte.offsetWidth;
    const m = 8;
    const serre = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max));
    let pt = r.top - ph - m;
    let ct = r.bottom + m;
    // Bulle trop haute ou trop basse : la pilule et la carte restent dans l'écran, quitte à la recouvrir.
    pt = serre(pt, top0 + m, top0 + h - ph - ch - 3 * m);
    ct = serre(ct, pt + ph + m, top0 + h - ch - m);
    const bord = (largeur: number) => serre(moi ? r.right - largeur : r.left, m, w - largeur - m);
    pos = { pt, px: bord(pw), ct, cx: bord(cw), pret: true };
  }

  const elements = () => [...(boite?.querySelectorAll<HTMLElement>("button:not([disabled]), [role=menuitem]") ?? [])].filter((e, i, l) => l.indexOf(e) === i && (e.tabIndex >= 0 || e.role === "menuitem"));
  const items = () => [...(carte?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];

  onMount(() => {
    placer();
    void tick().then(() => items()[0]?.focus({ preventScroll: true }));
    const c = ouvrirCouche(() => onfermer(true));
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(placer) : null;
    if (pilule) ro?.observe(pilule);
    if (carte) ro?.observe(carte);
    window.visualViewport?.addEventListener("resize", placer);
    window.addEventListener("resize", placer);
    return () => {
      c.fermer();
      ro?.disconnect();
      window.visualViewport?.removeEventListener("resize", placer);
      window.removeEventListener("resize", placer);
    };
  });
  $effect(() => {
    void plus;
    untrack(() => void tick().then(placer));
  });

  function touche(e: KeyboardEvent): void {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (plus) plus = false;
      else onfermer(true);
      return;
    }
    if (e.key === "Tab") {
      // Focus piégé : la pilule, puis la carte, puis de nouveau la pilule.
      const l = elements();
      if (l.length === 0) return;
      const i = l.indexOf(document.activeElement as HTMLElement);
      const j = e.shiftKey ? (i <= 0 ? l.length - 1 : i - 1) : i === l.length - 1 ? 0 : i + 1;
      e.preventDefault();
      l[j]?.focus({ preventScroll: true });
      return;
    }
    const l = items();
    const i = l.indexOf(document.activeElement as HTMLElement);
    if (i < 0 || !["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const j = e.key === "Home" ? 0 : e.key === "End" ? l.length - 1 : (i + (e.key === "ArrowDown" ? 1 : l.length - 1)) % l.length;
    l[j]?.focus({ preventScroll: true });
  }
  function choisir(a: ActionMessage): void {
    onfermer(a.rendre === true);
    a.onpress();
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="couche" bind:this={boite} onkeydown={touche} data-menu-msg>
  <!-- Fond flouté et assombri : un appui à côté ferme le menu (décoratif pour les lecteurs d'écran : Échap). -->
  <div class="voile" aria-hidden="true" onpointerdown={(e) => (e.preventDefault(), onfermer(true))}></div>
  <div class="pilule" role="group" aria-label={t("salon.room.react")} bind:this={pilule} style:top="{pos.pt}px" style:left="{pos.px}px" class:pret={pos.pret} data-menu-reactions>
    <!-- Une réaction par personne : celle déjà choisie est surlignée (la toucher la retire). -->
    {#each rapides as q (q)}<button type="button" class={{ mien: mienne === q }} aria-pressed={mienne === q} aria-label="{t('salon.room.react')} {q}" onclick={() => onreagir(q)}>{q}</button>{/each}
    {#if mienne !== null && !rapides.includes(mienne)}<button type="button" class="mien" aria-pressed="true" aria-label="{t('salon.room.react')} {mienne}" onclick={() => onreagir(mienne)}>{mienne}</button>{/if}
    <button type="button" class="ajout" aria-label={t("salon.room.react.plus")} aria-expanded={plus} onclick={() => (plus = !plus)}><Plus size={18} aria-hidden="true" /></button>
  </div>
  <div class="carte" bind:this={carte} style:top="{pos.ct}px" style:left="{pos.cx}px" class:pret={pos.pret}>
    {#if plus}
      <Emojis
        titre={t("salon.room.react.plus")}
        onpick={(x) => onreagir(x)}
        onclose={() => {
          plus = false;
          void tick().then(() => pilule?.querySelector<HTMLElement>(".ajout")?.focus({ preventScroll: true }));
        }}
      />
    {:else}
      <div role="menu" id="{uid}-menu" aria-label={titre} class="items">
        {#each normales as a (a.id)}
          <button type="button" role="menuitem" tabindex="-1" onclick={() => choisir(a)} data-action={a.id}><span>{a.lib}</span><a.icone size={20} aria-hidden="true" /></button>
        {/each}
        {#if dangers.length > 0}
          <div class="trait" role="separator"></div>
          {#each dangers as a (a.id)}
            <button type="button" role="menuitem" tabindex="-1" class="danger" onclick={() => choisir(a)} data-action={a.id}><span>{a.lib}</span><a.icone size={20} aria-hidden="true" /></button>
          {/each}
        {/if}
      </div>
    {/if}
  </div>
</div>

<style>
  .couche {
    position: fixed;
    inset: 0;
    z-index: 44;
  }
  .voile {
    position: absolute;
    inset: 0;
    background: rgb(0 0 0 / 0.38);
    -webkit-backdrop-filter: blur(8px);
    backdrop-filter: blur(8px);
  }
  @media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {
    .voile {
      background: rgb(0 0 0 / 0.6);
      -webkit-backdrop-filter: none;
      backdrop-filter: none;
    }
  }
  .pilule,
  .carte {
    position: fixed;
    z-index: 46;
    visibility: hidden;
  }
  .pret {
    visibility: visible;
  }
  .pilule {
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 4px;
    border-radius: 999px;
    background: var(--surface-1);
    box-shadow: 0 6px 24px rgb(0 0 0 / 0.22);
  }
  .pilule button {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    font-size: 1.5rem;
    line-height: 1;
    cursor: pointer;
  }
  .pilule button.mien {
    background: var(--accent-tint);
  }
  .pilule .ajout {
    background: var(--surface-3);
    color: var(--text);
  }
  .pilule button:focus-visible,
  .items button:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: -2px;
  }
  .carte {
    width: min(260px, calc(100vw - 16px));
    max-height: calc(100dvh - 16px);
    overflow-y: auto;
    border-radius: 16px;
    background: color-mix(in srgb, var(--surface-1) 92%, transparent);
    -webkit-backdrop-filter: blur(20px) saturate(1.2);
    backdrop-filter: blur(20px) saturate(1.2);
    box-shadow: 0 10px 32px rgb(0 0 0 / 0.24);
  }
  @media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {
    .carte {
      background: var(--surface-1);
      -webkit-backdrop-filter: none;
      backdrop-filter: none;
    }
  }
  .items {
    display: grid;
    padding: 6px 0;
  }
  .items button {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    min-height: 44px;
    padding: 0 16px;
    border: 0;
    background: transparent;
    color: var(--text);
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  @media (hover: hover) {
    .items button:hover {
      background: rgb(var(--fg-rgb) / 0.06);
    }
  }
  .items .danger {
    color: var(--danger);
  }
  .trait {
    height: 1px;
    margin: 6px 0;
    background: var(--hair);
  }
</style>
