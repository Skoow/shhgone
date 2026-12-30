<script lang="ts">
  import { untrack, type Snippet } from "svelte";
  import { ouvrirCouche } from "../app/precedent";
  import { t } from "../i18n/i18n.svelte";
  import { X } from "./Icon";
  import IconButton from "./IconButton.svelte";

  type Props = {
    open: boolean;
    title: string;
    children: Snippet;
    /** Appelé à chaque fermeture (Échap, croix, fond, ou `open` repassé à faux). */
    onclose?: () => void;
  };
  let { open = $bindable(false), title, children, onclose }: Props = $props();

  const uid = $props.id();
  let dlg: HTMLDialogElement | undefined = $state();
  let opener: Element | null = null;

  // <dialog> natif : showModal() fournit l'inertie du reste de la page, le piège à focus et Échap.
  $effect(() => {
    if (!dlg) return;
    if (open && !dlg.open) {
      opener = document.activeElement;
      dlg.showModal();
    } else if (!open && dlg.open) {
      dlg.close();
    }
  });

  // « Précédent » du téléphone ferme la feuille (app/precedent.ts, décision du 6 décembre n° 9).
  $effect(() => {
    if (!open) return;
    const c = untrack(() => ouvrirCouche(() => dlg?.close()));
    return () => c.fermer();
  });

  // Seul point de sortie (Échap, close(), croix) : le focus retourne au déclencheur.
  function closed() {
    const was = open;
    open = false;
    const back = opener;
    opener = null;
    if (back instanceof HTMLElement && back.isConnected) back.focus();
    if (was || back) onclose?.();
  }

  // Le fond (::backdrop) compte comme un clic sur le <dialog> lui-même, hors de son cadre.
  function surLeFond(e: MouseEvent): boolean {
    if (e.target !== dlg || !dlg) return false;
    const r = dlg.getBoundingClientRect();
    return !(e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom);
  }
  // Une sélection de texte commencée dans la feuille et relâchée sur le fond ne la ferme pas.
  let appuiSurLeFond = false;
  function backdrop(e: MouseEvent) {
    if (appuiSurLeFond && surLeFond(e)) dlg?.close();
  }
</script>

<dialog bind:this={dlg} class="sheet" aria-labelledby="{uid}-t" onclose={closed} onpointerdown={(e) => (appuiSurLeFond = surLeFond(e))} onclick={backdrop}>
  {#if open}
    <div class="head">
      <h2 id="{uid}-t">{title}</h2>
      <IconButton label={t("common.close")} onpress={() => dlg?.close()}>
        <X size={20} strokeWidth={1.75} />
      </IconButton>
    </div>
    <div class="body">{@render children()}</div>
  {/if}
</dialog>

<style>
  /* Bogue du 9 décembre (titre en colonne, une lettre par ligne, dans une confirmation ouverte
     depuis un panneau sur iPhone) : une fenêtre imbriquée dans un autre <dialog>, une
     grille ou un ancêtre transformé ne doit jamais prendre sa largeur sur lui. Largeurs en vw (pas
     en %), position fixe sur toute la fenêtre, alignements de grille neutralisés, texte remis à
     plat, que la fenêtre soit dans la couche du dessus ou non. */
  .sheet {
    position: fixed;
    inset: 0;
    justify-self: auto;
    align-self: auto;
    min-inline-size: min(18rem, calc(100vw - 2 * var(--sp-4)));
    writing-mode: horizontal-tb;
    white-space: normal;
    word-break: normal;
    text-align: start;
    box-sizing: border-box;
    width: min(32rem, 100vw);
    max-width: 100vw;
    max-height: 90dvh;
    margin: auto;
    padding: var(--sp-5);
    border: 1px solid var(--line);
    border-radius: var(--r-xl);
    background: var(--surface-2);
    color: var(--text);
    box-shadow: var(--e-3), var(--edge);
    overflow: auto;
    overscroll-behavior: contain;
  }
  /* UI §5.4 : scrim + flou de 8 px ; repli en surface pleine. */
  .sheet::backdrop {
    background: var(--scrim);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
  }
  @supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
    .sheet::backdrop {
      background: var(--surface-1);
    }
  }
  @media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {
    .sheet::backdrop {
      background: var(--surface-1);
      backdrop-filter: none;
      -webkit-backdrop-filter: none;
    }
  }
  .sheet[open] {
    animation: sheet-in var(--dur-slow) var(--ease-out);
  }
  .sheet[open]::backdrop {
    animation: fade var(--dur-slow) var(--ease-out);
  }
  /* Téléphone : carte à 16 px des bords, au milieu comme sur ordinateur (décision du propriétaire, 30 décembre 2026) ;
     avec un champ à remplir, posée à --haut-carte pour que le clavier ne la couvre pas. Elle défile si elle dépasse. */
  @media (max-width: 899px) {
    .sheet {
      width: calc(100vw - 2 * var(--sp-4));
      max-height: calc(100dvh - 2 * var(--sp-4) - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px));
    }
    .sheet:has(:global(input:not([type="checkbox"]))) {
      margin-top: calc(var(--haut-carte) + env(safe-area-inset-top, 0px));
      margin-bottom: auto;
      max-height: calc(100dvh - var(--haut-carte) - env(safe-area-inset-top, 0px) - var(--sp-4) - env(safe-area-inset-bottom, 0px));
    }
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-3);
    margin-bottom: var(--sp-4);
  }
  /* Le titre prend toute la place laissée par la croix (flex 1, base 0) : jamais réduit à la
     largeur d'une lettre. */
  .head h2 {
    flex: 1 1 0;
    min-width: 0;
    margin: 0;
    overflow-wrap: anywhere;
    text-align: center;
    text-wrap: balance;
  }
  /* Titre centré (point B) : une cale de la largeur de la croix, à gauche, le garde au milieu
     de la fenêtre. */
  .head::before {
    content: "";
    flex: 0 0 44px;
  }
  /* Fermer : toujours en haut à droite, 44 × 44 px même sous un titre long. */
  .head > :global(button) {
    flex-shrink: 0;
    align-self: flex-start;
  }
  @media (max-width: 899px) {
    .head {
      gap: 0;
    }
    .head h2 {
      font-size: var(--fs-h3);
    }
  }
  @keyframes sheet-in {
    from {
      opacity: 0;
      transform: translateY(16px);
    }
  }
  @keyframes fade {
    from {
      opacity: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .sheet[open],
    .sheet[open]::backdrop {
      animation: fade var(--dur-instant) linear;
    }
  }
  @media (forced-colors: active) {
    .sheet {
      border-color: CanvasText;
    }
  }
</style>
