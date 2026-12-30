<script lang="ts">
  // Une ligne de réglage : icône sur sa pastille, libellé, précision, chevron ; tout entière cliquable.
  import type { Snippet } from "svelte";
  import type { HTMLButtonAttributes } from "svelte/elements";
  import { ChevronRight } from "../../ui/Icon";

  type Props = Omit<HTMLButtonAttributes, "class" | "children"> & {
    ton: "ciel" | "lavande" | "menthe" | "rose" | "rouge";
    icone: Snippet;
    libelle: string;
    sous?: string | undefined;
    /** La précision demande quelque chose à la personne. */
    alerte?: boolean;
    children?: Snippet;
  };
  let { ton, icone, libelle, sous, alerte = false, children, ...rest }: Props = $props();
</script>

<button type="button" class="ligne" {...rest}>
  <span class={["ic", ton]} aria-hidden="true">{@render icone()}</span>
  <span class="lib">
    <span class="nom"><bdi>{libelle}</bdi>{@render children?.()}</span>
    {#if sous}<span class={["sous", { alerte }]}>{sous}</span>{/if}
  </span>
  <span class="chev" aria-hidden="true"><ChevronRight size={18} strokeWidth={2} /></span>
</button>

<style>
  .ligne {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    width: 100%;
    min-height: 56px;
    padding: var(--sp-2) var(--sp-4);
    border: 0;
    background: none;
    color: var(--text);
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  @media (hover: hover) {
    .ligne:hover {
      background: rgb(var(--fg-rgb) / 0.03);
    }
  }
  .ligne:active {
    background: rgb(var(--fg-rgb) / 0.06);
  }
  .ligne:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: -3px;
    border-radius: var(--r-xl);
  }
  .ic {
    display: grid;
    flex: none;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: 9px;
    background: var(--ton);
    color: var(--text);
  }
  .ciel {
    --ton: var(--ciel);
  }
  .lavande {
    --ton: var(--lavande);
  }
  .menthe {
    --ton: var(--menthe);
  }
  .rose {
    --ton: var(--rose);
  }
  .rouge {
    --ton: var(--danger);
    color: var(--on-danger);
  }
  .lib {
    display: grid;
    flex: 1;
    min-width: 0;
  }
  .nom {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px var(--sp-2);
    font-weight: 500;
    overflow-wrap: anywhere;
  }
  .sous {
    color: var(--text-2);
    font-size: var(--fs-small);
    line-height: var(--lh-small);
  }
  .alerte {
    color: var(--warn);
  }
  .chev {
    display: inline-flex;
    flex: none;
    color: var(--text-3);
  }
</style>
