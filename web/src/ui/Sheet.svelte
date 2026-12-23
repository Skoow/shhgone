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
    /** Fenêtre de confirmation : haut à la même distance sous l'en-tête que les cartes de
     *  message, sur ordinateur comme sur téléphone ; elle grandit vers le bas (8 décembre). */
    haut?: boolean;
  };
  let { open = $bindable(false), title, children, onclose, haut = false }: Props = $props();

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

<dialog bind:this={dlg} class={["sheet", { haut }]} data-fenetre-haut={haut ? "" : undefined} aria-labelledby="{uid}-t" onclose={closed} onpointerdown={(e) => (appuiSurLeFond = surLeFond(e))} onclick={backdrop}>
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
     depuis le panneau d'un salon sur iPhone) : une fenêtre imbriquée dans un autre <dialog>, une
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
  /* Fenêtre de confirmation (8 décembre) : son haut tombe là où commence une carte de message
     (--haut-carte, tokens.css), quel que soit son contenu ; elle grandit vers le bas. */
  .sheet.haut {
    margin: var(--haut-carte) auto auto;
    max-height: calc(100dvh - var(--haut-carte) - var(--sp-4));
  }
  /* Téléphone (point B, 9 décembre) : une seule règle pour toutes les fenêtres, confirmations,
     formulaires et listes d'actions : carte posée à --haut-carte sous le haut de l'écran (plus
     la zone sûre de l'encoche), gouttière de 16 px, elle grandit vers le bas et défile
     au-delà. Plus de feuille ancrée en bas (UI §20.4, remplacée). */
  @media (max-width: 899px) {
    .sheet,
    .sheet.haut {
      width: calc(100vw - 2 * var(--sp-4));
      margin: calc(var(--haut-carte) + env(safe-area-inset-top, 0px)) auto auto;
      max-height: calc(100dvh - var(--haut-carte) - env(safe-area-inset-top, 0px) - var(--sp-4) - env(safe-area-inset-bottom, 0px));
      padding: var(--sp-5);
      border: 1px solid var(--line);
      border-radius: var(--r-xl);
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
