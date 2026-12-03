<script lang="ts">
  // Cadran rond (D42-84, « Mes capacités ») : arc de 270° rempli à proportion de ce qui est
  // utilisé, reste au centre. SVG seul, sans attribut style (CSP) : la longueur de l'arc passe
  // par stroke-dasharray sur un chemin de longueur 100. Accessible : role="meter" nommé par son
  // libellé, valeur (utilisé), bornes et phrase complète (aria-valuetext) ; le dessin est muet.
  type Props = {
    lib: string;
    /** Utilisé et limite, dans la même unité ; null : reste inconnu (rien n'est dessiné). */
    utilise: number | null;
    max: number;
    /** Reste affiché au centre (déjà formaté) et son unité (« Go », « » …). */
    reste: string;
    unite?: string;
    /** Ligne courte sous le libellé : « 2 sur 3 », « retour à 1 h 00 »… */
    details?: string[];
    /** Phrase complète pour les lecteurs d'écran. */
    texte: string;
    /** Nom stable pour les tests (data-cadran). */
    id: string;
  };
  let { lib, utilise, max, reste, unite = "", details = [], texte, id }: Props = $props();
  const uid = $props.id();
  const part = $derived(utilise === null || max <= 0 ? 0 : Math.min(1, Math.max(0, utilise / max)));
  const plein = $derived(utilise !== null && max > 0 && utilise >= max);
  // Arc de 135° à 45° (sens horaire), rayon 50, centre (60, 60).
  const ARC = "M 24.645 95.355 A 50 50 0 1 1 95.355 95.355";
</script>

<div class={["cadran", plein && "plein", utilise === null && "inconnu"]} data-cadran={id}>
  <div
    class="disque"
    role="meter"
    aria-labelledby="{uid}-l"
    aria-valuemin="0"
    aria-valuemax={max}
    aria-valuenow={utilise === null ? undefined : Math.min(utilise, max)}
    aria-valuetext={texte}
  >
    <svg viewBox="0 0 120 106" aria-hidden="true" focusable="false">
      <path class="fond" d={ARC} pathLength="100" />
      {#if part > 0}<path class="arc" d={ARC} pathLength="100" stroke-dasharray="{part * 100} 100" />{/if}
    </svg>
    <p class="centre" aria-hidden="true"><b class="num" data-cadran-reste>{reste}</b>{#if unite}<span class="u">{unite}</span>{/if}</p>
  </div>
  <p class="lib" id="{uid}-l">{lib}</p>
  {#each details as d, i (i)}<p class="det num">{d}</p>{/each}
</div>

<style>
  .cadran {
    display: grid;
    justify-items: center;
    align-content: start;
    gap: 2px;
    min-width: 0;
    padding: var(--sp-3) var(--sp-2) var(--sp-4);
    border-radius: var(--r-lg);
    background: var(--surface-1);
    box-shadow: inset 0 0 0 1px var(--hair);
    text-align: center;
  }
  .disque {
    position: relative;
    width: min(100%, 132px);
  }
  svg {
    display: block;
    width: 100%;
    height: auto;
    overflow: visible;
  }
  path {
    fill: none;
    stroke-width: 10;
    stroke-linecap: round;
  }
  .fond {
    stroke: var(--surface-3);
  }
  .arc {
    stroke: var(--accent);
    transition: stroke-dasharray var(--dur-base) var(--ease-out);
  }
  .plein .arc {
    stroke: var(--warn);
  }
  .centre {
    position: absolute;
    inset: 0 0 8% 0;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 3px;
    margin: 0;
    line-height: 1;
  }
  .centre b {
    font-size: var(--fs-h2);
    font-weight: 700;
    color: var(--text);
  }
  .plein .centre b {
    color: var(--warn);
  }
  .inconnu .centre b {
    color: var(--text-3);
  }
  .u {
    font-size: var(--fs-small);
    color: var(--text-2);
  }
  .lib {
    margin: var(--sp-1) 0 0;
    font-weight: 600;
    font-size: var(--fs-small);
    line-height: var(--lh-small);
    color: var(--text);
    overflow-wrap: anywhere;
  }
  .det {
    margin: 0;
    font-size: var(--fs-micro);
    line-height: var(--lh-micro);
    color: var(--text-2);
    overflow-wrap: anywhere;
  }
  @media (prefers-reduced-motion: reduce) {
    .arc {
      transition: none;
    }
  }
</style>
