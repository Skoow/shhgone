<script module lang="ts">
  /** D'où viennent les fichiers remis à `onfiles` (composer.add). */
  export type Source = "fichiers" | "photo" | "video" | "depot";
  /** Actions qui ouvrent une interface dans la page. */
  export type Action = "media";
</script>

<script lang="ts">
  // Page d'envoi (« /send ») : un titre pour les lecteurs d'écran (« Votre envoi » est le titre
  // visible), le composeur dans son réceptacle, et le voile de dépôt pleine page : un dépôt ajoute
  // ses fichiers au composeur. L'accueil (« / ») est sa propre page (src/accueil/).
  import type { Snippet } from "svelte";
  import { dragDepth, dragHasFiles, filesFromDrop } from "../flows/intake";
  import { t } from "../i18n/i18n.svelte";
  import DropOverlay from "../ui/DropOverlay.svelte";
  import Vessel from "../ui/Vessel.svelte";

  type Props = {
    /** Le composeur, posé dans le réceptacle. */
    children?: Snippet;
    /** Fichiers choisis ou déposés (composer.add) ; `folders` : dossiers déposés, refusés. */
    onfiles?: (files: File[], source: Source, folders: string[]) => void;
    /** Faux pendant un envoi : le glisser-déposer n'ouvre pas le voile et n'ajoute rien (S9). */
    active?: boolean;
    /** Taille au plus de la formule choisie (voile de dépôt). */
    max?: number;
  };
  let { children, onfiles, active = true, max }: Props = $props();

  function give(list: File[], source: Source, folders: string[] = []) {
    if (list.length > 0 || folders.length > 0) onfiles?.(list, source, folders);
  }

  // UI §9.2.2 : glisser de fichiers sur toute la page ; compteur contre le clignotement ;
  // fermeture au dépôt, à Échap, à la fin du glisser. Les dossiers sont refusés, pas aplatis.
  const depth = dragDepth();
  let over = $state(false);
  function close() {
    depth.reset();
    over = false;
  }
  function dragenter(e: DragEvent) {
    if (!active || !dragHasFiles(e)) return;
    e.preventDefault();
    over = depth.enter(e);
  }
  function dragover(e: DragEvent) {
    if (!dragHasFiles(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
  }
  function dragleave(e: DragEvent) {
    if (!dragHasFiles(e)) return;
    over = depth.leave(e);
  }
  function drop(e: DragEvent) {
    if (!active || !dragHasFiles(e)) return;
    e.preventDefault();
    close();
    void filesFromDrop(e.dataTransfer!).then(({ files, folders }) => give(files, "depot", folders));
  }
</script>


<svelte:window
  ondragenter={dragenter}
  ondragover={dragover}
  ondragleave={dragleave}
  ondrop={drop}
  ondragend={close}
  onkeydown={(e) => e.key === "Escape" && over && close()}
/>

<div class="home">
  <section class="hero" aria-labelledby="hero-title">
    <h1 id="hero-title" tabindex="-1" class="sr-only">{t("send.h1")}</h1>
  </section>
  {#if children}
    <div class="compose" data-slot="compose">
      <Vessel drop={over}>
        {@render children()}
      </Vessel>
    </div>
  {/if}
</div>

<DropOverlay open={over} {max} />

<style>
  .home {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
  }
  .hero {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--sp-3);
    padding-block: 0 var(--sp-2);
  }
  h1:focus {
    outline: none;
  }
  .compose {
    position: relative;
    isolation: isolate;
    order: 2;
    min-width: 0;
  }
  /* Composeur sur ordinateur : la carte a un contour entier ; l'ouverture
     de la capsule (motif du logo) laissait le haut sans bord, de la gauche jusqu'au milieu. Le
     dépôt garde son ouverture resserrée. */
  .compose :global(.vessel:not(.drop) .track) {
    stroke-dasharray: none;
  }
  /* Téléphone : un écran d'app, pas une carte dans la page (ni cadre, ni liseré). Ordinateur : plus
     de grand cadre (12 décembre : trop lourd) ; le fond reste au dépôt de fichiers. */
  @media (max-width: 759px) {
    .compose :global(.vessel) {
      background: transparent;
      box-shadow: none;
    }
    .compose :global(.vessel > .line) {
      display: none;
    }
  }
  @media (min-width: 760px) {
    .compose :global(.vessel:not(.drop)) {
      background: none;
      box-shadow: none;
    }
    .compose :global(.vessel > .line) {
      display: none;
    }
  }
</style>
