<script lang="ts">
  // Bouton soleil et lune (UI §3.4) : barre du haut (ordinateur) et menu du téléphone. Il montre le
  // thème vers lequel il mène (soleil en sombre, lune en clair) ; son nom dit l'action.
  import { basculerTheme, theme } from "../app/theme.svelte";
  import { t } from "../i18n/i18n.svelte";
  import { Moon, Sun } from "./Icon";

  let { disabled = false, withLabel = false }: { disabled?: boolean; withLabel?: boolean } = $props();
  const versClair = $derived(theme.effectif === "dark");
  const label = $derived(t(versClair ? "nav.theme.light" : "nav.theme.dark"));
</script>

<button
  type="button"
  class={["theme", { labelled: withLabel }]}
  aria-label={withLabel ? undefined : label}
  title={withLabel ? undefined : label}
  aria-disabled={disabled ? "true" : undefined}
  data-theme-toggle
  onclick={() => (disabled ? undefined : void basculerTheme())}
>
  {#if versClair}<Sun size={18} strokeWidth={1.8} />{:else}<Moon size={18} strokeWidth={1.8} />{/if}
  {#if withLabel}<span>{label}</span>{/if}
</button>

<style>
  .theme {
    display: inline-grid;
    place-items: center;
    flex: none;
    width: 40px;
    height: 40px;
    padding: 0;
    border: 1px solid rgb(var(--blue-2-rgb) / 0.26);
    border-radius: 12px;
    background: none;
    color: var(--text);
    font: inherit;
    cursor: pointer;
    transition:
      background-color var(--dur-fast) var(--ease-out),
      border-color var(--dur-fast) var(--ease-out),
      transform var(--dur-press) var(--ease-out);
  }
  .theme.labelled {
    display: inline-flex;
    gap: var(--sp-3);
    width: auto;
    min-height: 44px;
    padding: 0 var(--sp-4);
    font-size: 0.9375rem;
    font-weight: 560;
  }
  .theme:hover {
    border-color: rgb(var(--blue-2-rgb) / 0.5);
    background: rgb(var(--fg-rgb) / 0.04);
  }
  .theme:active {
    transform: scale(0.97);
  }
  .theme:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  .theme[aria-disabled="true"] {
    cursor: not-allowed;
  }
</style>
