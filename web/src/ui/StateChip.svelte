<script lang="ts">
  // Partage actif (UI §9.6.3, benchmark M11) : icône ET mot, jamais la couleur seule ;
  // souligné en couleurs forcées.
  import { t } from "../i18n/i18n.svelte";
  import { Lock } from "./Icon";
</script>

<span class="chip">
  <Lock size={14} strokeWidth={2.2} aria-hidden="true" />
  <span class="w">{t("hist.state.ready")}</span>
</span>

<style>
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 2px 10px;
    border-radius: var(--r-pill);
    font-size: var(--fs-small);
    font-weight: 600;
    line-height: 1.6;
    white-space: nowrap;
    background: var(--accent-tint);
    color: var(--accent-text);
  }
  @media (forced-colors: active) {
    .chip {
      border: 1px solid CanvasText;
    }
    .w {
      text-decoration: underline;
    }
  }
</style>
