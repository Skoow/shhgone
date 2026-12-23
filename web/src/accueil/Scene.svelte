<script module lang="ts">
  /** État de la scène : la section lue (conversation, demande, minuteur, serveur, pièces jointes). */
  export type Etat = "chat" | "demande" | "minuteur" | "serveur" | "joindre";
  export type Vue = "vous" | "serveur";
</script>

<script lang="ts">
  // L'app à taille réelle, en exemple : la même conversation vue par vous, ou par le serveur
  // (blocs illisibles). Aucune donnée réelle, rien n'est envoyé. `copie` : sur téléphone, la scène
  // d'une section, figée, hors lecture d'écran (la scène principale porte le texte).
  import type { Snippet } from "svelte";
  import { t } from "../i18n/i18n.svelte";
  import { Camera, File, Link2, Mic, Phone, Plus, Video } from "../ui/Icon";
  import Segmented from "../ui/Segmented.svelte";
  import { MINUTEURS, type Minuteur } from "./minuteurs";

  type Props = { etat: Etat; vue: Vue; minuteur: Minuteur; copie?: boolean };
  let { etat, vue = $bindable(), minuteur = $bindable(), copie = false }: Props = $props();

  const serveur = $derived(vue === "serveur");
  const feuille = $derived(etat === "demande" || etat === "minuteur" || etat === "joindre");
  const vues = $derived([
    { value: "vous" as const, label: t("accueil.vue.vous") },
    { value: "serveur" as const, label: t("accueil.vue.serveur") },
  ]);
  const minuteurs = $derived(MINUTEURS.map((m) => ({ value: m, label: t(`accueil.minuteur.${m}`) })));
  const duree = $derived(t(`accueil.minuteur.${minuteur}`));

  // Fil d'exemple : qui écrit, texte, temps restant (minutes) ou « dès lu ».
  const fil = $derived([
    { moi: false, texte: t("accueil.scene.m1"), reste: 52 },
    { moi: true, fichier: true, reste: 54 },
    { moi: true, texte: t("accueil.scene.m2"), reste: 0 },
    { moi: false, texte: t("accueil.scene.m3"), reste: 58 },
    { moi: false, vocal: true, reste: 59 },
  ]);
</script>

{#snippet couches(clair: Snippet, scelle: string)}
  <span class="plain" aria-hidden={serveur}>{@render clair()}</span>
  <span class="sealed mono" aria-hidden={!serveur}>{scelle}</span>
{/snippet}

<div class={["scene", { copie }]} data-etat={etat} data-vue={vue} aria-hidden={copie || undefined} inert={copie || undefined} aria-label={copie ? undefined : t("accueil.scene")} role={copie ? undefined : "group"}>
  {#if !copie}<Segmented label={t("accueil.vue")} options={vues} bind:value={vue} />{/if}

  <div class="app">
    <div class="bar">
      <span class="av" aria-hidden="true">{serveur ? "?" : "L"}</span>
      <span class="who">
        <span class="lay nom">{#snippet n()}Léa{/snippet}{@render couches(n, t("accueil.scene.boite"))}</span>
        <span class="lay sub">{#snippet d()}{t("accueil.scene.minuteur", { d: duree })}{/snippet}{@render couches(d, t("accueil.scene.membres"))}</span>
      </span>
      <span class="act" aria-hidden="true"><Video size={20} strokeWidth={1.6} /><Phone size={20} strokeWidth={1.6} /></span>
    </div>

    <ol class={["fil", { voile: feuille }]} aria-label={t("accueil.scene.fil")}>
      {#each fil as m, i (i)}
        <li class={["m", { moi: m.moi, fichier: m.fichier, vocal: m.vocal }]} style:--i={i}>
          {#snippet clair()}
            {#if m.fichier}
              <span class="doc" aria-hidden="true">PDF</span><span>plan-appart.pdf<em>{t("accueil.scene.taille")}</em></span>
            {:else if m.vocal}
              <span class="play" aria-hidden="true"></span><span class="onde" aria-hidden="true"></span><span class="num">0:12</span>
            {:else}
              {m.texte}
            {/if}
            <small>{m.reste === 0 ? t("accueil.scene.deslu") : t("accueil.scene.reste", { n: m.reste })}</small>
          {/snippet}
          <span class="plain" aria-hidden={serveur}>{@render clair()}</span>
          <span class="sealed mono" aria-hidden={!serveur}>{m.fichier ? t("accueil.scene.piece") : t("accueil.scene.bloc")}<small>{t("accueil.scene.jour")}</small></span>
        </li>
      {/each}
    </ol>

    <div class="saisie">
      <span class="plain" aria-hidden={serveur}><span class="champ">{t("accueil.scene.message")}</span><span class="plus" aria-hidden="true"><Plus size={20} strokeWidth={2} /></span></span>
      <span class="sealed mono" aria-hidden={!serveur}>{t("accueil.scene.illisible")}</span>
    </div>

    <div class="feuille" data-feuille="demande" hidden={etat !== "demande" || undefined}>
      <p class="titre">{t("accueil.scene.demande")}</p>
      <span class="av grand" aria-hidden="true">M</span>
      <p>{t("accueil.scene.demande.qui", { pseudo: "mathis_r" })}</p>
      <p class="mot">{t("accueil.scene.demande.mot")}</p>
      <!-- Exemple : des étiquettes, pas des boutons (rien à faire ici). -->
      <p class="choix" aria-hidden="true"><span class="on">{t("accueil.scene.accepter")}</span><span>{t("accueil.scene.refuser")}</span><span>{t("accueil.scene.bloquer")}</span></p>
    </div>

    <div class="feuille" data-feuille="minuteur" hidden={etat !== "minuteur" || undefined}>
      <p class="titre">{t("accueil.scene.duree")}</p>
      <Segmented label={t("accueil.scene.duree")} options={minuteurs} bind:value={minuteur} columns={2} />
    </div>

    <div class="feuille" data-feuille="joindre" hidden={etat !== "joindre" || undefined}>
      <p class="titre">{t("accueil.scene.joindre")}</p>
      <ul class="joindre">
        <li><Camera size={20} strokeWidth={1.6} aria-hidden="true" />{t("accueil.scene.photo")}</li>
        <li><File size={20} strokeWidth={1.6} aria-hidden="true" />{t("accueil.scene.fichier")}</li>
        <li><Mic size={20} strokeWidth={1.6} aria-hidden="true" />{t("accueil.scene.vocal")}</li>
        <li><Link2 size={20} strokeWidth={1.6} aria-hidden="true" />{t("accueil.scene.lien")}</li>
      </ul>
    </div>
  </div>
</div>

<style>
  .scene > :global(.seg) {
    flex-wrap: wrap;
    white-space: nowrap;
  }
  .scene {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    justify-items: center;
    align-content: start;
    gap: var(--sp-4);
    padding: var(--sp-5) var(--sp-4);
    border-radius: var(--r-2xl);
    background: var(--surface-1);
  }
  .scene.copie {
    padding: var(--sp-3);
  }
  .mono {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
  }
  .app {
    position: relative;
    display: grid;
    grid-template-rows: auto 1fr auto;
    width: min(380px, 100%);
    height: 560px;
    overflow: hidden;
    border-radius: 28px;
    background: var(--bg);
    font-size: 0.9375rem;
    line-height: 1.4;
  }
  .copie .app {
    height: 400px;
  }
  .bar {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    padding: 16px 18px 12px;
    background: var(--surface-2);
  }
  .av {
    display: grid;
    flex: none;
    place-items: center;
    width: 38px;
    height: 38px;
    border-radius: 50%;
    background: var(--accent-tint);
    color: var(--accent-text);
    font-weight: 640;
    transition: background-color var(--dur-base) var(--ease-view), color var(--dur-base) var(--ease-view);
  }
  .who {
    display: grid;
    flex: 1;
    min-width: 0;
  }
  .lay {
    display: grid;
  }
  .lay > :global(span) {
    grid-area: 1 / 1;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .nom {
    font-weight: 620;
  }
  .sub {
    color: var(--text-2);
    font-size: 0.8125rem;
  }
  .act {
    display: flex;
    gap: 14px;
    color: var(--text-2);
  }
  .fil {
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    gap: 8px;
    margin: 0;
    padding: 14px;
    overflow: hidden;
    list-style: none;
    transition: opacity var(--dur-slow) var(--ease-view);
  }
  .fil.voile {
    opacity: 0.35;
  }
  .m {
    display: grid;
    max-width: 80%;
    border-radius: 18px;
    background: var(--bulle-autre);
    transition: background-color var(--dur-base) var(--ease-view);
  }
  .m.moi {
    align-self: flex-end;
    background: var(--bulle-moi);
  }
  .m > span {
    grid-area: 1 / 1;
    padding: 9px 13px 8px;
  }
  .m small {
    display: block;
    margin-top: 2px;
    color: var(--text-3);
    font-size: 0.75rem;
  }
  .m.moi small,
  .m em {
    color: var(--bulle-moi-meta);
  }
  .m em {
    display: block;
    font-size: 0.8125rem;
    font-style: normal;
  }
  .m.fichier .plain,
  .m.vocal .plain {
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: center;
    gap: 0 10px;
  }
  .m.fichier .plain small,
  .m.vocal .plain small {
    grid-column: 1 / -1;
  }
  .m.vocal .plain {
    min-width: 200px;
  }
  .doc {
    display: grid;
    place-items: center;
    width: 36px;
    height: 44px;
    border-radius: 6px;
    background: var(--bg);
    color: var(--accent-text);
    font-size: 0.6875rem;
    font-weight: 700;
  }
  .play {
    border-block: 7px solid transparent;
    border-inline-start: 11px solid var(--text);
  }
  .onde {
    border-top: 3px dotted var(--text-3);
  }
  .saisie {
    display: grid;
    padding: 12px 14px 16px;
    background: var(--surface-2);
  }
  .saisie > span {
    grid-area: 1 / 1;
  }
  .saisie .plain {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .champ {
    display: flex;
    flex: 1;
    align-items: center;
    height: 40px;
    padding: 0 16px;
    border-radius: 20px;
    background: var(--surface-3);
    color: var(--text-3);
  }
  .plus {
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    border-radius: 50%;
    background: var(--accent);
    color: var(--on-accent);
  }
  .saisie .sealed {
    align-self: center;
    padding: 10px 4px;
  }
  /* Deux couches par élément : ce que vous voyez, ce que reçoit le serveur. Fondu croisé, en vague
     du haut vers le bas (40 ms par bulle). */
  .plain,
  .sealed {
    transition:
      opacity var(--dur-base) var(--ease-view),
      filter var(--dur-base) var(--ease-view);
    transition-delay: calc(var(--i, 0) * 40ms);
  }
  .sealed {
    align-self: center;
    opacity: 0;
    filter: blur(3px);
    color: var(--text-2);
  }
  [data-vue="serveur"] .plain {
    opacity: 0;
    filter: blur(3px);
  }
  [data-vue="serveur"] .sealed {
    opacity: 1;
    filter: none;
  }
  [data-vue="serveur"] .m {
    background: var(--surface-3);
  }
  [data-vue="serveur"] .m small {
    color: var(--text-3);
  }
  [data-vue="serveur"] .av {
    background: var(--surface-3);
    color: var(--text-3);
  }
  /* Feuilles : montée de 24 px et fondu, 400 ms. */
  .feuille {
    position: absolute;
    inset: auto 8px 8px;
    display: grid;
    justify-items: start;
    gap: 8px;
    padding: 18px;
    border-radius: 22px;
    background: var(--surface-2);
    box-shadow: 0 24px 64px -16px rgb(var(--shadow-rgb) / 0.5);
    transition:
      opacity var(--dur-slow) var(--ease-view),
      transform var(--dur-slow) var(--ease-view),
      display var(--dur-slow) allow-discrete;
  }
  .feuille[hidden] {
    display: none;
    opacity: 0;
    transform: translateY(24px);
  }
  @starting-style {
    .feuille {
      opacity: 0;
      transform: translateY(24px);
    }
  }
  .feuille p {
    margin: 0;
  }
  .feuille :global(.seg) {
    width: 100%;
  }
  .titre {
    font-weight: 620;
  }
  .av.grand {
    width: 48px;
    height: 48px;
    background: var(--surface-3);
    color: var(--text);
  }
  .mot {
    padding: 10px 13px;
    border-radius: 16px;
    background: var(--surface-3);
  }
  .choix {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 6px;
  }
  .choix span {
    padding: 7px 14px;
    border-radius: var(--r-pill);
    background: var(--surface-3);
    font-size: 0.875rem;
    font-weight: 560;
  }
  .choix .on {
    background: var(--accent);
    color: var(--on-accent);
  }
  .joindre {
    display: grid;
    width: 100%;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .joindre li {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 44px;
  }
  .joindre :global(svg) {
    flex: none;
    color: var(--accent-text);
  }
  @media (prefers-reduced-motion: reduce) {
    .plain,
    .sealed,
    .feuille,
    .fil,
    .m,
    .av {
      transition: none;
    }
    .sealed,
    [data-vue="serveur"] .plain {
      filter: none;
    }
  }
</style>
