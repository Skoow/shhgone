<script lang="ts" module>
  /** Niveau d'un cadran (D42-89) : normal, bientôt épuisé (un tiers ou moins), épuisé. */
  export type Niveau = "normal" | "bas" | "epuise";
  export function niveauDe(reste: number | null, max: number): Niveau | null {
    if (reste === null || max <= 0) return null;
    if (reste <= 0) return "epuise";
    return reste * 3 <= max ? "bas" : "normal";
  }
</script>

<script lang="ts">
  // Cadran rond (D42-84, refait par D42-89) : jauge qui montre ce qui RESTE, comme une jauge
  // d'essence : l'arc de 270° est plein au départ et se vide à mesure qu'on consomme ; le reste
  // est écrit au centre. Couleur selon le niveau (tokens du site) : normal (accent), bientôt épuisé
  // (avertissement), épuisé (danger). SVG seul, sans attribut style (CSP) : la longueur de l'arc
  // passe par stroke-dasharray sur un chemin de longueur 100. Accessible : role="meter" nommé par
  // son libellé, valeur = reste, bornes et phrase complète (aria-valuetext) ; le dessin est muet.
  // `petit` : disque de 52 px avec le libellé à côté (page Salons) ; `mini` : disque de 44 px seul,
  // libellé gardé pour les lecteurs d'écran (page d'envoi, dans le cadre « Votre offre », qui dit
  // le libellé à côté).
  type Props = {
    lib: string;
    /** Reste et limite, dans la même unité ; null : reste inconnu (arc vide, « — »). */
    reste: number | null;
    max: number;
    /** Reste affiché au centre (déjà formaté, lisible : jamais d'octets bruts) et son unité. */
    texteReste: string;
    unite?: string;
    /** Lignes courtes sous le libellé : « 2 utilisés sur 3 », « De nouveau à 1 h 00 »… */
    details?: string[];
    /** Phrase complète pour les lecteurs d'écran. */
    texte: string;
    /** Nom stable pour les tests (data-cadran). */
    id: string;
    petit?: boolean;
    mini?: boolean;
  };
  let { lib, reste, max, texteReste, unite = "", details = [], texte, id, petit = false, mini = false }: Props = $props();
  const uid = $props.id();
  const part = $derived(reste === null || max <= 0 ? 0 : Math.min(1, Math.max(0, reste / max)));
  const niveau = $derived(niveauDe(reste, max));
  // Arc de 135° à 45° (sens horaire), rayon 50, centre (60, 60).
  const ARC = "M 24.645 95.355 A 50 50 0 1 1 95.355 95.355";
</script>

<div class={["cadran", (petit || mini) && "petit", mini && "mini", niveau ?? "inconnu"]} data-cadran={id} data-niveau={niveau ?? "inconnu"}>
  <!-- Reste inconnu : pas de « meter » (aria-valuenow y est obligatoire) ; une image nommée par la
       phrase complète (« reste inconnu, limite … »). -->
  {#if reste === null}
    <div class="disque" role="img" aria-label={texte}>
      {@render dessin()}
    </div>
  {:else}
    <div
      class="disque"
      role="meter"
      aria-labelledby="{uid}-l"
      aria-valuemin="0"
      aria-valuemax={max}
      aria-valuenow={Math.max(0, Math.min(reste, max))}
      aria-valuetext={texte}
    >
      {@render dessin()}
    </div>
  {/if}
  {#snippet dessin()}
    <svg viewBox="0 0 120 106" aria-hidden="true" focusable="false">
      <path class="fond" d={ARC} pathLength="100" />
      {#if part > 0}<path class="arc" d={ARC} pathLength="100" stroke-dasharray="{part * 100} 100" />{/if}
    </svg>
    <p class="centre" aria-hidden="true"><b class="num" data-cadran-reste>{texteReste}</b>{#if unite && !petit && !mini}<span class="u">{unite}</span>{/if}</p>
  {/snippet}
  <div class={["tx", mini && "sr-only"]}>
    <p class="lib" id="{uid}-l">{lib}</p>
    {#each details as d, i (i)}<p class="det num">{d}</p>{/each}
  </div>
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
    stroke: var(--accent-text);
    transition: stroke-dasharray var(--dur-base) var(--ease-out);
  }
  .bas .arc {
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
  .bas .centre b {
    color: var(--warn);
  }
  .epuise .centre b {
    color: var(--danger);
  }
  .inconnu .centre b {
    color: var(--text-3);
  }
  .u {
    font-size: var(--fs-small);
    color: var(--text-2);
  }
  .tx {
    display: grid;
    gap: 2px;
    min-width: 0;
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
  /* Petit : disque à gauche, libellé à droite, sans cadre (posé dans un autre encadré). */
  .petit {
    grid-template-columns: auto minmax(0, 1fr);
    justify-items: start;
    align-items: center;
    gap: var(--sp-2);
    padding: 0;
    background: none;
    box-shadow: none;
    text-align: start;
  }
  .petit .disque {
    width: 52px;
  }
  .petit path {
    stroke-width: 12;
  }
  .petit .centre b {
    font-size: var(--fs-small);
  }
  .petit .lib {
    margin: 0;
  }
  .mini .disque {
    width: 44px;
  }
  .mini .centre b {
    font-size: var(--fs-micro);
  }
  @media (prefers-reduced-motion: reduce) {
    .arc {
      transition: none;
    }
  }
  @media (forced-colors: active) {
    .arc {
      stroke: Highlight;
    }
    .fond {
      stroke: GrayText;
    }
  }
</style>
