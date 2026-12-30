<script lang="ts">
  // Petit bout d'écran de l'app sous chaque fonction : un dessin, caché aux lecteurs d'écran (la carte
  // dit déjà tout). Mêmes bulles et mêmes ronds de points que l'app.
  import { t } from "../i18n/i18n.svelte";
  import { Check, Lock, ShieldCheck, Trash2 } from "../ui/Icon";

  type Props = { nom: "duree" | "protege" | "ids" | "demande" | "deux" | "vrai" };
  let { nom }: Props = $props();
</script>

{#snippet rond(teinte: string)}<span class={["rond", teinte]}></span>{/snippet}

<div class="ecran" aria-hidden="true" data-vignette={nom}>
  {#if nom === "duree"}
    <span class="moi">{t("accueil.v.duree.mot")}</span>
    <span class="meta">{t("accueil.v.duree.reste")}</span>
    <span class="choix"><b>{t("accueil.v.lu")}</b><b class="pris">{t("accueil.v.heure")}</b><b>{t("accueil.v.jour")}</b><b>{t("accueil.v.semaine")}</b></span>
  {:else if nom === "protege"}
    <span class="moi cle"><Lock size={18} strokeWidth={2} />{t("accueil.v.protege")}</span>
    <span class="code"><i class="mis"></i><i class="mis"></i><i></i><i></i></span>
  {:else if nom === "ids"}
    <span class="ligne">{@render rond("bleu")}<span><b>Alix</b>{t("accueil.v.ids.1")}</span></span>
    <span class="ligne">{@render rond("violet")}<span><b>A. Morel</b>{t("accueil.v.ids.2")}</span></span>
    <span class="ligne">{@render rond("rose")}<span><b>Velo-75</b>{t("accueil.v.ids.3")}</span></span>
  {:else if nom === "demande"}
    <span class="ligne">{@render rond("violet")}<span><b>Noé</b>{t("accueil.v.demande.mot")}</span></span>
    <span class="choix"><b>{t("accueil.v.bloquer")}</b><b>{t("accueil.v.refuser")}</b><b class="pris">{t("accueil.v.accepter")}</b></span>
  {:else if nom === "deux"}
    <span class="autre fantome">{t("accueil.v.deux.1")}</span>
    <span class="moi fantome">{t("accueil.v.deux.2")}</span>
    <span class="meta"><Trash2 size={16} strokeWidth={2} />{t("accueil.v.deux.fait")}</span>
  {:else}
    <span class="moi">{t("accueil.v.vrai.q")}</span>
    <span class="autre oui"><ShieldCheck size={20} strokeWidth={2} />{t("accueil.v.vrai.r")}<Check size={18} strokeWidth={2.4} /></span>
  {/if}
</div>

<style>
  .ecran {
    display: grid;
    align-content: center;
    gap: 10px;
    min-height: 190px;
    padding: 22px 20px;
    border-radius: 22px 22px 0 0;
    background: var(--bg);
    box-shadow: 0 0 0 1px var(--hair);
    font-size: 0.9375rem;
    line-height: 1.35;
  }
  .moi,
  .autre {
    justify-self: end;
    max-width: 88%;
    padding: 11px 16px;
    border-radius: 20px 20px 6px 20px;
    background: var(--accent);
    color: var(--on-accent);
  }
  .autre {
    justify-self: start;
    border-radius: 20px 20px 20px 6px;
    background: var(--surface-3);
    color: var(--text);
  }
  .cle,
  .oui {
    display: inline-flex;
    align-items: center;
    gap: 9px;
  }
  .oui > :global(svg) {
    flex: none;
    color: var(--accent-text);
  }
  .meta {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    justify-self: end;
    color: var(--text-2);
    font-size: 0.8125rem;
  }
  .choix {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(4.1rem, 1fr));
    gap: 6px;
    margin-block-start: 8px;
  }
  @media (max-width: 599px) {
    .choix:has(:nth-child(4)) {
      grid-template-columns: 1fr 1fr;
    }
  }
  .choix b {
    display: grid;
    place-items: center;
    min-height: 42px;
    padding-inline: 4px;
    border-radius: 14px;
    background: var(--card-solid);
    box-shadow: inset 0 0 0 1px var(--hair);
    font-weight: 560;
    text-align: center;
  }
  .choix .pris {
    background: var(--accent);
    color: var(--on-accent);
  }
  .code {
    display: flex;
    justify-content: center;
    gap: 14px;
    margin-block-start: 14px;
  }
  .code i {
    width: 16px;
    height: 16px;
    border-radius: 50%;
    box-shadow: inset 0 0 0 2px var(--accent-text);
  }
  .code .mis {
    background: var(--accent-text);
  }
  .ligne {
    display: flex;
    align-items: center;
    gap: 13px;
    color: var(--text-2);
    font-size: 0.875rem;
  }
  .ligne > span:last-child {
    min-width: 0;
  }
  .ligne b {
    display: block;
    color: var(--text);
    font-size: 1rem;
    font-weight: 640;
  }
  .rond {
    flex: none;
    width: 44px;
    height: 44px;
    border-radius: 50%;
    background: radial-gradient(circle, currentColor 0 1.55px, transparent 2.1px) 50% 50% / 5px 5px;
  }
  .bleu {
    color: var(--points);
  }
  .violet {
    color: #7a5cd6;
  }
  .rose {
    color: #d0456b;
  }
  .fantome {
    background: radial-gradient(circle, var(--points) 0 1.5px, transparent 2.1px) 50% 50% / 6px 6px;
    color: transparent;
    -webkit-mask-image: linear-gradient(100deg, #000 10%, rgb(0 0 0 / 0.12));
    mask-image: linear-gradient(100deg, #000 10%, rgb(0 0 0 / 0.12));
  }
  @media (forced-colors: active) {
    .moi,
    .autre,
    .choix b {
      border: 1px solid CanvasText;
    }
  }
</style>
