<script lang="ts">
  // Interrupteur du thème (décision du propriétaire du 9 décembre) : dans le pied de page, au même
  // endroit sur ordinateur et sur téléphone ; les deux positions côte à côte, soleil à gauche
  // (jour), lune à droite (nuit), le curseur glisse de l'une à l'autre. Le libellé dit le thème
  // qu'on obtient (retour du 10 décembre) : « Mode nuit » en jour, « Mode jour » en nuit ; bouton
  // simple (un interrupteur ne change pas de nom), Espace et Entrée le basculent.
  // Comportement inchangé (app/theme.svelte.ts) : thème de l'appareil par défaut ; un choix égal
  // au réglage de l'appareil n'est pas gardé (retour à « suivre l'appareil »), sinon il est gardé
  // sur l'appareil (et dans le compte ouvert). Pas de troisième position « Système » à l'écran.
  import { basculerTheme, theme } from "../app/theme.svelte";
  import { t } from "../i18n/i18n.svelte";
  import { Moon, Sun } from "./Icon";

  let { disabled = false }: { disabled?: boolean } = $props();
  const nuit = $derived(theme.effectif === "dark");
</script>

<button
  type="button"
  class="theme"
  data-nuit={nuit}
  aria-disabled={disabled ? "true" : undefined}
  data-theme-toggle
  onclick={() => (disabled ? undefined : void basculerTheme())}
>
  <span class="piste" aria-hidden="true">
    <span class="curseur"></span>
    <span class={["pos", "jour", { on: !nuit }]}><Sun size={16} strokeWidth={2} /></span>
    <span class={["pos", "nuit", { on: nuit }]}><Moon size={16} strokeWidth={2} /></span>
  </span>
  <span class="lib">{t(nuit ? "nav.theme.day" : "nav.theme.switch")}</span>
</button>

<style>
  .theme {
    display: inline-flex;
    align-items: center;
    gap: var(--sp-3);
    min-height: 44px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--text-2);
    font: inherit;
    font-size: var(--fs-small);
    cursor: pointer;
  }
  .piste {
    position: relative;
    display: inline-grid;
    grid-template-columns: 1fr 1fr;
    align-items: center;
    width: 64px;
    height: 32px;
    padding: 2px;
    border-radius: var(--r-pill);
    background: var(--surface-2);
    box-shadow: inset 0 0 0 1px var(--hair-2);
  }
  .curseur {
    position: absolute;
    inset-block: 2px;
    inset-inline-start: 2px;
    width: 30px;
    border-radius: var(--r-pill);
    background: var(--bg);
    box-shadow:
      0 1px 2px rgb(var(--shadow-rgb) / 0.35),
      inset 0 0 0 1px rgb(var(--accent-rgb) / 0.55);
    transition: translate var(--dur-base) var(--ease-out);
  }
  .theme[data-nuit="true"] .curseur {
    translate: 30px 0;
  }
  .pos {
    position: relative;
    display: grid;
    place-items: center;
    height: 100%;
    color: var(--text-3);
    transition: color var(--dur-fast) var(--ease-out);
  }
  .pos.on {
    color: var(--accent-text);
  }
  .theme:hover .piste {
    box-shadow: inset 0 0 0 1px rgb(var(--accent-rgb) / 0.5);
  }
  .theme:hover .lib {
    color: var(--text);
  }
  .theme:focus-visible {
    outline: none;
  }
  .theme:focus-visible .piste {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  .theme[aria-disabled="true"] {
    cursor: not-allowed;
    opacity: 0.6;
  }
  @media (prefers-reduced-motion: reduce) {
    .curseur,
    .pos {
      transition: none;
    }
  }
  @media (forced-colors: active) {
    .piste {
      border: 1px solid ButtonText;
      box-shadow: none;
    }
    .curseur {
      background: Highlight;
      box-shadow: none;
      forced-color-adjust: none;
    }
    .pos.on {
      color: HighlightText;
      forced-color-adjust: none;
    }
    .theme:focus-visible .piste {
      outline-color: Highlight;
    }
  }
</style>
