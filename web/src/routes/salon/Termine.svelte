<script lang="ts">
  // Fin d'une conversation du salon, sur la scène de la conversation (fond de Conversation.svelte),
  // dans la carte de message commune (ui/CarteMessage.svelte, 4 décembre, point 24) : titre court, une
  // idée par ligne, l'heure de fin quand cette page l'a vue (jamais devinée), puis les actions. Lien d'un
  // salon fini ouvert plus tard : le serveur rend la même erreur pour un salon inconnu, échu ou
  // détruit (aucun oracle, server/internal/salon/erreurs.go) ; le titre (« Salon introuvable ») et
  // la première ligne (« terminée ou n'existe plus ») ne tranchent pas, sans date.
  // L'image (bulles qui se défont en trame) est décorative : aria-hidden.
  import type { Snippet } from "svelte";
  import { t, getLang } from "../../i18n/i18n.svelte";
  import { formatDayTime } from "../../i18n/format";
  import { followLink, href, navigate } from "../../app/router.svelte";
  import CarteMessage from "../../ui/CarteMessage.svelte";

  /** texte : une idée par paragraphe (titre court sur une ligne, 5 décembre). */
  type Props = { titre: string; texte: readonly string[]; finLe?: number | null; creer?: boolean; children?: Snippet };
  let { titre, texte, finLe = null, creer = true, children }: Props = $props();
  const lang = $derived(getLang());
</script>

<div class="salon" data-termine>
  <CarteMessage {titre}>
    {#snippet visuel()}
      <div class="trace" aria-hidden="true">
        <span class="b g"></span>
        <span class="b d"></span>
        <span class="b g court"></span>
      </div>
    {/snippet}
    <div class="lignes" role="status">
      {#each texte as l, i (i)}<p>{l}</p>{/each}
    </div>
    {#if finLe !== null}<p class="quand"><time datetime={new Date(finLe).toISOString()}>{t("salon.termine.le", { date: formatDayTime(finLe, lang) })}</time></p>{/if}
    {@render children?.()}
    {#snippet actions()}
      {#if creer}<a class="b-creer" href={href("/room/new")} onclick={(e) => followLink(e, "/room/new")}>{t("salon.termine.creer")}</a>{/if}
      <button type="button" class="b-accueil" onclick={() => navigate("/")}>{t("salon.end.home")}</button>
    {/snippet}
  </CarteMessage>
</div>

<style>
  /* Scène et cadre : ceux de Conversation.svelte (fond de la vitrine). */
  .salon {
    position: relative;
    isolation: isolate;
    margin-inline: calc(50% - 50cqw);
    margin-block-start: calc(-1 * var(--sp-5));
    /* Toute la hauteur de la fenêtre sous l'en-tête du site ; la carte en haut, à la même
       hauteur que les autres cartes de message (8 décembre : plus centrée, elle sautait selon
       son contenu). La marge du haut compense le décalage négatif ci-dessus. */
    display: grid;
    align-content: start;
    min-height: calc(100dvh - 64px);
    box-sizing: border-box;
    padding: var(--sp-5) clamp(16px, 4vw, 72px) var(--sp-7);
    background:
      radial-gradient(70% 60% at 20% 30%, rgb(var(--accent-rgb) / 0.08), transparent 70%),
      radial-gradient(60% 70% at 90% 90%, rgb(51 102 255 / 0.1), transparent 70%),
      var(--bg-deep);
  }
  .salon::before {
    content: "";
    position: absolute;
    inset: 0;
    z-index: -1;
    background: radial-gradient(circle, rgb(var(--fg-rgb) / 0.08) 1.1px, transparent 1.6px) 0 0 / 14px 14px;
    -webkit-mask-image: radial-gradient(80% 70% at 30% 40%, #000 20%, transparent 75%);
    mask-image: radial-gradient(80% 70% at 30% 40%, #000 20%, transparent 75%);
    pointer-events: none;
  }
  /* Trois bulles vides qui se défont en points (la trame de l'effet « efface »). */
  .trace {
    display: grid;
    width: min(100%, 22rem);
    gap: var(--sp-2);
    /* Plein à gauche, en points à droite : la conversation qui s'efface. */
    -webkit-mask:
      linear-gradient(90deg, #000 18%, transparent 58%),
      radial-gradient(circle, #000 1.5px, transparent 2.1px) 0 0 / 6px 6px;
    mask:
      linear-gradient(90deg, #000 18%, transparent 58%),
      radial-gradient(circle, #000 1.5px, transparent 2.1px) 0 0 / 6px 6px;
  }
  .b {
    display: block;
    height: 40px;
    border-radius: 16px 16px 16px 6px;
    background: var(--surface-2);
  }
  .b.g {
    width: 62%;
  }
  .b.d {
    justify-self: end;
    width: 48%;
    border-radius: 16px 16px 6px 16px;
    background: var(--accent-tint);
  }
  .b.court {
    width: 36%;
  }
  .quand {
    color: var(--text);
    font-weight: 560;
  }
  .b-creer,
  .b-accueil {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 48px;
    padding: 0 var(--sp-5);
    border-radius: 12px;
    font: inherit;
    font-weight: 600;
    text-decoration: none;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    transition:
      background-color var(--dur-fast) var(--ease-out),
      transform var(--dur-press) var(--ease-out);
  }
  .b-creer {
    border: 0;
    background: var(--accent);
    color: var(--on-accent);
  }
  .b-accueil {
    border: 1px solid var(--hair-2);
    background: rgb(var(--fg-rgb) / 0.045);
    box-shadow: var(--edge-hi);
    color: var(--text);
  }
  /* Le lien « Créer un salon » reste l'action principale (fond accent), au-dessus du style des
     liens de la carte. */
  .salon :global(.act a.b-creer) {
    background: var(--accent);
    box-shadow: none;
    color: var(--on-accent);
    font-weight: 600;
  }
  @media (hover: hover) {
    .b-accueil:hover {
      background: rgb(var(--fg-rgb) / 0.08);
    }
  }
  .b-creer:active,
  .b-accueil:active {
    transform: scale(0.97);
  }
  .b-creer:focus-visible,
  .b-accueil:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  @media (max-width: 899px) {
    .salon {
      margin-block-start: calc(-1 * var(--sp-3));
      align-content: start;
      min-height: calc(100dvh - 56px);
      /* Même gouttière que les autres cartes de message (16 px) ; haut compensé comme ci-dessus. */
      padding: var(--sp-3) var(--sp-4) var(--sp-5);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .b-creer,
    .b-accueil {
      transition: none;
    }
    .b-creer:active,
    .b-accueil:active {
      transform: none;
    }
  }
  @media (forced-colors: active) {
    .trace {
      display: none;
    }
  }
</style>
