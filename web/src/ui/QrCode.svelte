<script lang="ts">
  // QR du lien (UI §9.5, S7, point F) : modules sombres sur papier clair, zone de silence de 4
  // modules, correction H, notre marque au centre dans une zone sans module (qr/qr.ts). Importé
  // statiquement (spec §28.3) ; affiché seulement à la demande. Avec `partage`, toucher le QR
  // partage son image PNG (faite dans la page) par la feuille du système, ou la télécharge.
  import { qrPath } from "../qr/qr";
  import { MARQUE_COTE, MARQUE_FOND, MARQUE_MENTHE, MARQUE_POINTS, MARQUE_S } from "../qr/marque";
  import { partagerImage, qrPng } from "../qr/image";
  import { t } from "../i18n/i18n.svelte";

  type Props = { text: string; label: string; partage?: boolean; nomFichier?: string };
  let { text, label, partage = false, nomFichier = "qr.png" }: Props = $props();
  const qr = $derived(qrPath(text));

  // Fichier préparé dès l'affichage : le partage doit partir dans le geste lui-même.
  let fichier = $state<File | null>(null);
  $effect(() => {
    if (!partage) return;
    const lien = text;
    let vivant = true;
    fichier = null;
    qrPng(lien).then(
      (b) => {
        if (vivant) fichier = new File([b], nomFichier, { type: "image/png" });
      },
      () => {},
    );
    return () => {
      vivant = false;
    };
  });

  async function toucher(): Promise<void> {
    if (fichier) await partagerImage(fichier);
  }
</script>

{#snippet dessin()}
  <svg class="qr" viewBox="0 0 {qr.size} {qr.size}" role="img" aria-label={label} shape-rendering="crispEdges">
    <rect class="paper" width={qr.size} height={qr.size} />
    <path class="ink" d={qr.d} />
    {#if qr.logo}
      <g class="marque" transform="translate({qr.logo.x} {qr.logo.y}) scale({qr.logo.side / MARQUE_COTE})" shape-rendering="geometricPrecision" data-qr-logo>
        <path d={MARQUE_FOND.d} fill={MARQUE_FOND.fill} />
        <path d={MARQUE_S.d} fill="none" stroke={MARQUE_S.stroke} stroke-width={MARQUE_S.width} stroke-linecap="round" />
        {#each MARQUE_POINTS as p (p.d)}<path d={p.d} fill={MARQUE_MENTHE} fill-opacity={p.opacity} />{/each}
      </g>
    {/if}
  </svg>
{/snippet}

{#if partage}
  <button type="button" class="tap" aria-label={t("qr.partager")} disabled={!fichier} onclick={() => void toucher()} data-qr-partager>{@render dessin()}</button>
{:else}
  {@render dessin()}
{/if}

<style>
  .qr {
    display: block;
    width: min(100%, 280px);
    height: auto;
    aspect-ratio: 1;
    border-radius: var(--r-md);
  }
  .tap {
    display: block;
    width: min(100%, 280px);
    padding: 0;
    border: 0;
    border-radius: var(--r-md);
    background: none;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .tap .qr {
    width: 100%;
  }
  .tap:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 3px;
  }
  .tap:active .qr {
    transform: scale(0.98);
  }
  .paper {
    fill: var(--paper);
  }
  .ink {
    fill: var(--ink);
  }
  @media (forced-colors: active) {
    .paper {
      fill: Canvas;
    }
    .ink {
      fill: CanvasText;
    }
  }
</style>
