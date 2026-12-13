<script lang="ts">
  // Décor derrière la demande de passkey des Salons (décision du propriétaire, 13 décembre) :
  // un dessin FIXE, identique pour tous (formes de liste et de bulles, sans aucun texte), flouté
  // et voilé. Ce n'est jamais un aperçu : tant que la liste est fermée, la clé de la liste n'est
  // pas en mémoire et rien de lisible n'existe dans la page (salon/confirmation.svelte.ts).
  // Retirer le flou dans les outils du navigateur ne montre que ces formes grises.
  /** `colonne` : la liste seule (colonne de gauche, à côté de « Nouveau salon »). */
  let { colonne = false }: { colonne?: boolean } = $props();
  const LIGNES = [0.62, 0.48, 0.7, 0.4, 0.55, 0.66];
  const BULLES: readonly [moi: boolean, largeur: number, hauteur: number][] = [
    [false, 0.42, 44],
    [false, 0.3, 44],
    [true, 0.36, 44],
    [false, 0.5, 64],
    [true, 0.28, 44],
    [true, 0.44, 64],
    [false, 0.34, 44],
  ];
</script>

<div class={["decor", { colonne }]} aria-hidden="true" inert data-decor-verrou>
  <div class="col">
    <span class="titre"></span>
    <span class="cherche"></span>
    {#each LIGNES as l, i (i)}
      <span class="ligne"><span class="av"></span><span class="tx"><i style:width="{l * 100}%"></i><i style:width="{(l - 0.15) * 100}%"></i></span></span>
    {/each}
  </div>
  {#if !colonne}<div class="conv">
    <span class="tete"><span class="av"></span><i></i></span>
    <div class="fil">
      {#each BULLES as [moi, l, h], i (i)}
        <span class={["b", { moi }]} style:width="{l * 100}%" style:height="{h}px"></span>
      {/each}
    </div>
    <span class="saisie"></span>
  </div>{/if}
</div>

<style>
  .decor {
    position: absolute;
    inset: 0;
    display: grid;
    grid-template-columns: 360px minmax(0, 1fr);
    overflow: hidden;
    filter: blur(10px) saturate(0.9);
    transform: scale(1.04);
    pointer-events: none;
    user-select: none;
  }
  .col {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 22px 16px;
    background: var(--surface-1);
  }
  .titre {
    width: 40%;
    height: 22px;
    border-radius: 8px;
    background: var(--surface-3);
  }
  .cherche {
    height: 40px;
    border-radius: 12px;
    background: var(--surface-2);
  }
  .ligne {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .av {
    flex: none;
    width: 46px;
    height: 46px;
    border-radius: 15px;
    background: rgb(var(--accent-rgb) / 0.35);
  }
  .ligne:nth-child(odd) .av {
    background: rgb(var(--blue-rgb) / 0.4);
  }
  .tx {
    flex: 1;
    display: grid;
    gap: 8px;
  }
  .tx i,
  .tete i {
    display: block;
    height: 10px;
    border-radius: 5px;
    background: var(--surface-3);
  }
  .conv {
    display: flex;
    flex-direction: column;
    background: var(--fil-bg);
  }
  .tete {
    display: flex;
    align-items: center;
    gap: 12px;
    height: 68px;
    padding: 0 20px;
    background: var(--surface-1);
  }
  .tete .av {
    width: 40px;
    height: 40px;
    border-radius: 13px;
  }
  .tete i {
    width: 160px;
  }
  .fil {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    gap: 8px;
    width: min(100%, 760px);
    margin: 0 auto;
    padding: 24px;
  }
  .b {
    border-radius: 20px;
    background: var(--bulle-autre);
  }
  .b.moi {
    align-self: flex-end;
    background: var(--bulle-moi);
  }
  .saisie {
    width: min(calc(100% - 48px), 712px);
    height: 48px;
    margin: 0 auto 18px;
    border-radius: 24px;
    background: var(--surface-1);
  }
  .decor.colonne {
    grid-template-columns: minmax(0, 1fr);
  }
  @media (max-width: 899px) {
    .decor {
      grid-template-columns: minmax(0, 1fr);
    }
    .conv {
      display: none;
    }
  }
</style>
