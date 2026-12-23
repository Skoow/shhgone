<script module lang="ts">
  /** Un seul vocal à la fois : en lancer un met l'autre en pause. */
  let enEcoute: HTMLAudioElement | null = null;
</script>

<script lang="ts">
  // Bulle d'un message vocal, façon messagerie (demande du propriétaire du 9 décembre, I2 et I3) :
  // pastille de l'auteur (photo ou initiale, petit micro en badge), ▶, onde en barres avec un
  // curseur rond qu'on glisse (rôle slider, flèches), puis la durée à gauche ; l'heure et les
  // coches à droite viennent du parent (`meta`). Pendant l'écoute, la pastille devient le bouton
  // de vitesse 1× → 1,5× → 2× (playbackRate, hauteur de la voix gardée), ⏸ remplace ▶, la partie
  // écoutée ressort et la position s'affiche. L'onde est calculée sur l'appareil à partir de
  // l'audio déjà déchiffré (salon/onde-vocal.ts : decodeAudioData d'un OfflineAudioContext, rien n'est joué
  // par Web Audio) ; rien de plus n'est envoyé, le format ne change pas. Lecture par un <audio>
  // sans contrôles : « Ouvert » est accusé à la première lecture, comme avant.
  import type { Snippet } from "svelte";
  import { getLang, t } from "../../i18n/i18n.svelte";
  import { clock } from "../../media/capture";
  import { nextRate, rateLabel } from "../../media/recorder";
  import { retrouverDuree } from "../../viewers/duree";
  import { Mic, Pause, Play } from "../../ui/Icon";
  import Waveform from "../../ui/Waveform.svelte";
  import Avatar from "./Avatar.svelte";
  import { BARRES_VOCAL, ONDE_MAX_MS, PLANCHER, ondeDeLAdresse } from "../../salon/onde-vocal";

  type Props = {
    url: string;
    /** Durée connue par le message (ms), sinon lue sur le fichier. */
    dureeMs: number | null;
    siege: number;
    auteur: string;
    /** Photo de l'auteur (faux : siège redonné depuis, l'initiale seulement). */
    photo?: boolean;
    /** Première lecture (accusé « ouvert »). */
    onlecture?: () => void;
  };
  let { url, dureeMs, siege, auteur, photo = true, onlecture }: Props = $props();

  const lang = $derived(getLang());
  let audio: HTMLAudioElement | undefined = $state();
  let lecture = $state(false);
  let pos = $state(0);
  let lue = $state<number | null>(null);
  let vitesse = $state(1);
  let barres = $state<number[]>(new Array<number>(BARRES_VOCAL).fill(PLANCHER));
  const total = $derived(dureeMs ?? lue ?? 0);
  const progres = $derived(total > 0 ? Math.min(1, pos / total) : 0);
  /** Vitesse montrée dès qu'on a commencé à écouter (comme une messagerie connue). */
  const ecoute = $derived(lecture || pos > 0);

  // Onde calculée une fois par adresse, durée lue du fichier (jamais celle annoncée) ; échec : onde plate.
  const mesurable = $derived(lue !== null && lue <= ONDE_MAX_MS);
  $effect(() => {
    const u = url;
    if (!mesurable) return;
    let fini = false;
    void ondeDeLAdresse(u).then((b) => {
      if (!fini && b) barres = b;
    });
    return () => {
      fini = true;
    };
  });
  $effect(() => {
    if (audio) audio.playbackRate = vitesse;
  });

  let raf = 0;
  function suivre(): void {
    cancelAnimationFrame(raf);
    const pas = () => {
      if (!audio) return;
      pos = audio.currentTime * 1000;
      raf = requestAnimationFrame(pas);
    };
    raf = requestAnimationFrame(pas);
  }
  $effect(() => {
    const a = audio;
    return () => {
      cancelAnimationFrame(raf);
      if (enEcoute === a) enEcoute = null;
    };
  });

  let premiere = true;
  function basculer(): void {
    if (!audio) return;
    if (audio.paused) {
      audio.playbackRate = vitesse;
      if (enEcoute !== audio) enEcoute?.pause();
      enEcoute = audio;
      void audio.play().catch(() => (lecture = false));
    } else audio.pause();
  }
  function aller(r: number): void {
    if (!audio || !(total > 0)) return;
    pos = r * total;
    audio.currentTime = pos / 1000;
  }
  function metadonnees(e: Event): void {
    retrouverDuree(e);
    const d = (e.currentTarget as HTMLMediaElement).duration;
    if (Number.isFinite(d) && d > 0) lue = Math.round(d * 1000);
  }
</script>

<div class={["vocal", { ecoute }]} data-vocal>
  <!-- svelte-ignore a11y_media_has_caption -->
  <audio
    bind:this={audio}
    src={url}
    preload="metadata"
    onloadedmetadata={metadonnees}
    ondurationchange={(e) => {
      const d = e.currentTarget.duration;
      if (Number.isFinite(d) && d > 0) lue = Math.round(d * 1000);
    }}
    onplay={() => {
      lecture = true;
      suivre();
      if (premiere) {
        premiere = false;
        onlecture?.();
      }
    }}
    onpause={() => {
      lecture = false;
      cancelAnimationFrame(raf);
    }}
    onended={() => {
      lecture = false;
      cancelAnimationFrame(raf);
      pos = 0;
      if (audio) audio.currentTime = 0;
    }}
  ></audio>
  <div class="haut">
    {#if ecoute}
      <!-- Vitesse : la pastille de l'auteur cède sa place pendant l'écoute (I3). -->
      <button type="button" class={["vitesse", "num", { vite: vitesse !== 1 }]} aria-label={t("voice.rate", { r: rateLabel(vitesse, lang) })} onclick={() => (vitesse = nextRate(vitesse))} data-vocal-vitesse>{rateLabel(vitesse, lang)}</button>
    {:else}
      <span class="auteur" aria-hidden="true"><Avatar {siege} nom={auteur} taille={40} {photo} /><span class="badge"><Mic size={11} strokeWidth={2.4} /></span></span>
    {/if}
    <button type="button" class="lire" aria-label={t(lecture ? "salon.vocal.pause" : "salon.vocal.lire")} aria-pressed={lecture} onclick={basculer} data-vocal-lire>
      {#if lecture}<Pause size={22} strokeWidth={2.2} />{:else}<Play size={22} strokeWidth={2.2} />{/if}
    </button>
    <div class="onde">
      <Waveform peaks={barres} progress={progres} label={t("salon.vocal.curseur")} valuetext={t("voice.at", { at: clock(pos), total: clock(total) })} onseek={aller} />
    </div>
  </div>
  <div class="bas">
    <span class="duree num" data-vocal-duree>{clock(ecoute ? pos : total)}</span>
  </div>
</div>

<style>
  .vocal {
    display: grid;
    gap: 2px;
    width: min(300px, 66vw);
    min-width: 0;
  }
  .haut {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .auteur {
    position: relative;
    flex: none;
    display: inline-grid;
  }
  .badge {
    position: absolute;
    inset-block-end: -2px;
    inset-inline-end: -4px;
    display: grid;
    place-items: center;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: var(--accent);
    color: var(--on-accent);
    box-shadow: 0 0 0 2px var(--bulle-fond, var(--surface-2));
  }
  .lire,
  .vitesse {
    position: relative;
    flex: none;
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--text);
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .vitesse {
    width: 40px;
    height: 40px;
    margin-inline: 0 4px;
    background: rgb(var(--fg-rgb) / 0.1);
    font: inherit;
    font-size: var(--fs-micro);
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .vitesse.vite {
    background: var(--accent-tint);
    color: var(--accent-text);
  }
  .vitesse::after {
    content: "";
    position: absolute;
    inset: -2px;
  }
  .lire:focus-visible,
  .vitesse:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  @media (hover: hover) {
    .lire:hover {
      background: rgb(var(--fg-rgb) / 0.06);
    }
  }
  .onde {
    flex: 1;
    min-width: 0;
    padding-inline-end: 6px;
  }
  /* Onde : la partie écoutée ressort (plus claire et pleine), le reste est atténué. */
  .onde :global(.wave) {
    height: 34px;
  }
  .onde :global(.b) {
    background: currentColor;
    opacity: 0.42;
  }
  .onde :global(.b.on) {
    background: var(--accent-text);
    opacity: 1;
  }
  .bas {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-2);
    padding-inline-start: 96px; /* sous l'onde, après la pastille et ▶ */
    min-width: 0;
  }
  .duree {
    color: var(--text-2);
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .bas :global(.meta) {
    margin: 0 !important;
  }
  @media (forced-colors: active) {
    .badge {
      border: 1px solid CanvasText;
    }
  }
</style>
