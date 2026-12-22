<script lang="ts">
  // Discussion tout juste créée, pendant son ouverture (audit visuel M8) : l'en-tête (pastille,
  // nom) et un fil vide aux places de la conversation qui va s'afficher, au lieu de « … ».
  import { getLang, t } from "../../i18n/i18n.svelte";
  import { vue } from "../../salon/salon.svelte";
  import { salonOuvert } from "./ouvert.svelte";
  import { initiale, teinteSalon } from "./teinte";

  const nom = $derived(vue.nom || t("shares.room"));
</script>

<div class="salon" aria-busy="true" data-salon-squelette>
  <header class="tete">
    <span class="pastille" style:--pc={`var(--pseudo-${teinteSalon(salonOuvert.id)})`} aria-hidden="true">{initiale(nom, getLang())}</span>
    <p class="nom"><bdi>{nom}</bdi></p>
  </header>
  <div class="fil"></div>
  <div class="saisie"><span class="champ"></span></div>
</div>

<style>
  .salon {
    position: fixed;
    inset: var(--banner-h, 0px) 0 0;
    z-index: 30;
    display: grid;
    grid-template-rows: auto minmax(0, 1fr) auto;
    background: var(--bg);
    --marge: clamp(16px, 3vw, 40px);
  }
  @media (min-width: 900px) {
    :global(html.messagerie-col) .salon {
      inset-inline-start: var(--col-w, 360px);
    }
  }
  @media (max-width: 899px) {
    .salon {
      inset: max(var(--vv-top, 0px), var(--banner-h, 0px)) 0 auto 0;
      height: calc(var(--vv-top, 0px) + var(--vv-h, 100dvh) - max(var(--vv-top, 0px), var(--banner-h, 0px)));
      --marge: 12px;
    }
  }
  .tete {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    min-height: 42px;
    padding: 12px var(--marge) 10px;
    background: var(--surface-1);
    box-shadow: 0 1px 0 var(--hair);
  }
  .pastille {
    display: grid;
    flex: none;
    place-items: center;
    width: 42px;
    height: 42px;
    border-radius: 13px;
    background: var(--pc);
    color: var(--on-pseudo);
    font-size: 1.0625rem;
    font-weight: 680;
  }
  .nom {
    margin: 0;
    min-width: 0;
    overflow: hidden;
    font-weight: 650;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .fil,
  .saisie {
    background: var(--fil-bg);
  }
  .saisie {
    padding: 10px var(--marge) max(12px, env(safe-area-inset-bottom));
  }
  .champ {
    display: block;
    height: 44px;
    border-radius: 22px;
    background: var(--surface-1);
    box-shadow: inset 0 0 0 1px var(--hair);
  }
  @media (max-width: 899px) {
    .tete {
      padding-inline-start: calc(var(--marge) + 50px);
    }
    .pastille {
      width: 38px;
      height: 38px;
      border-radius: 12px;
      font-size: 0.9375rem;
    }
  }
</style>
