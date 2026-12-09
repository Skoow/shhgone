<script lang="ts">
  // Carte de message commune à tout le site (demande du propriétaire du 4 décembre, point 24) :
  // erreur, lien invalide ou incomplet, partage disparu, compte créé ou supprimé, connexion
  // réussie, salon prêt ou terminé… Une seule mise en forme : même largeur, même visuel en tête
  // (une icône dans un rond, ou l'illustration de l'écran), un titre sur une ligne, des
  // paragraphes courts (une idée par ligne, `lignes`), puis les boutons, toujours au même endroit
  // (en bas, centrés ; sur téléphone, l'un sous l'autre sur toute la largeur).
  // Titre sur une ligne : sa taille suit sa longueur et la largeur de la carte (unités de
  // conteneur), entre 1,25 et 1,875 rem ; un titre trop long pour un téléphone passe à la ligne
  // plutôt que de déborder.
  // Arrivée : la page remonte en haut, le focus va au titre et le titre est annoncé (UI §11) ;
  // `annonce={false}` quand l'écran annonce déjà lui-même. Le titre de l'onglet (`ecran`) revient
  // à celui d'avant quand la carte s'en va. Les attributs en plus (data-*) vont sur la carte :
  // les repères des tests restent ceux des écrans.
  import type { Component, Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { claimScreenTitle, type TitleScreen } from "../app/title";
  import { getLang } from "../i18n/i18n.svelte";
  import { announce } from "./announce";
  import { arrive } from "./arrive";

  type Props = Omit<HTMLAttributes<HTMLElement>, "children" | "title"> & {
    titre: string;
    /** Paragraphes courts, une idée chacun. */
    lignes?: readonly string[];
    /** Icône dans un rond, en tête (sans `visuel`). */
    icone?: Component<{ size?: number; strokeWidth?: number; "aria-hidden"?: "true" }>;
    /** Couleur de l'icône : accent (défaut), réussite, danger, neutre. */
    ton?: "accent" | "succes" | "danger" | "neutre";
    /** Illustration de l'écran, à la place de l'icône (coche, logo qui s'efface…). */
    visuel?: Snippet;
    /** Contenu en plus, entre les lignes et les boutons (liste, champs, note). */
    children?: Snippet;
    /** Boutons ou liens d'action. */
    actions?: Snippet;
    /** h1 pour une page entière, h2 dans un écran qui a déjà son h1. */
    niveau?: 1 | 2;
    /** Titre de l'onglet ; absent : celui de la route reste. */
    ecran?: TitleScreen;
    /** Annonce du titre à l'arrivée (défaut) ; faux si l'écran l'annonce déjà. */
    annonce?: boolean;
    /** Élément du titre, pour un écran qui le relit. */
    titreEl?: HTMLHeadingElement;
  };
  let {
    titre,
    lignes = [],
    icone: Icone,
    ton = "accent",
    visuel,
    children,
    actions,
    niveau = 1,
    ecran,
    annonce = true,
    titreEl = $bindable(),
    class: classe,
    ...rest
  }: Props = $props();

  const id = $props.id();
  /** Longueur du titre en caractères (graphèmes approchés) : règle la taille du titre. */
  const longueur = $derived([...titre].length);

  $effect(() => {
    if (!titreEl) return;
    arrive(titreEl);
    if (annonce) announce(titreEl.textContent ?? "");
  });
  $effect(() => {
    if (!ecran || typeof document === "undefined") return;
    void getLang();
    return claimScreenTitle(ecran);
  });
</script>

<section {...rest} class={["carte-message", classe]} aria-labelledby="{id}-titre" data-carte-message>
  {#if visuel}
    <div class="visuel">{@render visuel()}</div>
  {:else if Icone}
    <span class={["rond", ton]} aria-hidden="true"><Icone size={26} strokeWidth={1.8} aria-hidden="true" /></span>
  {/if}
  <svelte:element this={niveau === 1 ? "h1" : "h2"} id="{id}-titre" class="titre" tabindex="-1" style:--n={longueur} bind:this={titreEl}>{titre}</svelte:element>
  {#if lignes.length > 0 || children}
    <div class="corps">
      {#each lignes as l, i (i)}<p class="ligne">{l}</p>{/each}
      {@render children?.()}
    </div>
  {/if}
  {#if actions}<div class="act">{@render actions()}</div>{/if}
</section>

<style>
  .carte-message {
    container-type: inline-size;
    position: relative;
    box-sizing: border-box;
    display: grid;
    justify-items: center;
    gap: var(--sp-4);
    width: min(100%, 32rem);
    min-width: 0;
    margin: var(--sp-6) auto var(--sp-8);
    padding: clamp(28px, 5vw, 40px) clamp(20px, 5vw, 40px);
    border-radius: clamp(20px, 3vw, 28px);
    background:
      radial-gradient(90% 60% at 50% -10%, rgb(var(--accent-rgb) / 0.1), transparent 70%),
      linear-gradient(180deg, rgb(var(--fg-rgb) / 0.045), rgb(var(--fg-rgb) / 0.012)),
      var(--card-solid);
    box-shadow:
      inset 0 0 0 1px var(--hair-2),
      inset 0 1px 0 rgb(var(--fg-rgb) / 0.06),
      0 40px 80px -48px rgb(var(--shadow-rgb) / 0.9);
    text-align: center;
  }
  .visuel {
    display: grid;
    justify-items: center;
    width: 100%;
  }
  .rond {
    display: grid;
    place-items: center;
    width: 64px;
    height: 64px;
    border-radius: 50%;
    background: var(--surface-1);
    box-shadow: inset 0 0 0 1px var(--hair-2), var(--edge-hi);
    color: var(--accent-text);
  }
  .rond.danger {
    color: var(--danger);
  }
  .rond.neutre {
    color: var(--text-2);
  }
  /* Une ligne : la taille suit la longueur du titre (--n caractères, ~0,6 em chacun en gras
     élargi) et la largeur de la carte (100cqi), bornée entre 1,25 et 1,875 rem. */
  .titre {
    margin: 0;
    max-width: 100%;
    font-size: clamp(1.25rem, calc(100cqi / (var(--n) * 0.6)), 1.875rem);
    font-weight: 700;
    font-stretch: var(--wd-display, 112%);
    line-height: 1.15;
    letter-spacing: -0.02em;
    text-wrap: balance;
    overflow-wrap: anywhere;
  }
  .titre:focus {
    outline: none;
  }
  .corps {
    display: grid;
    gap: var(--sp-3);
    width: 100%;
    min-width: 0;
    text-align: start;
  }
  /* Groupe de paragraphes posé par l'écran (une zone annoncée, `.lignes`) : même écart. */
  .corps > :global(.lignes) {
    display: grid;
    gap: var(--sp-3);
  }
  /* Paragraphes : ceux de `lignes` et ceux posés directement par l'écran, même style, celui des
     phrases secondaires (.info-note, point O du 9 décembre) : petit italique gris doux ; une
     alerte (role=alert) garde le sien. */
  .ligne,
  .corps > :global(p:not([role="alert"])),
  .corps > :global(.lignes > p:not([role="alert"])) {
    margin: 0;
    color: var(--text-2);
    font-size: var(--fs-note);
    line-height: var(--lh-note);
    font-style: italic;
    font-weight: 400;
    text-align: center;
    text-wrap: pretty;
  }
  @media (forced-colors: active) {
    .ligne,
    .corps > :global(p:not([role="alert"])),
    .corps > :global(.lignes > p:not([role="alert"])) {
      color: CanvasText;
    }
  }
  .corps > :global(.actions) {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--sp-3);
  }
  .act {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--sp-3);
    width: 100%;
    padding-top: var(--sp-2);
  }
  .act > :global(*) {
    flex: 0 1 auto;
  }
  /* Lien d'action dessiné en bouton secondaire (plat, comme Button « secondary », 8 décembre). */
  .act :global(a) {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 48px;
    padding: 0 20px;
    border-radius: 12px;
    background: rgb(var(--fg-rgb) / 0.045);
    color: var(--text);
    font-size: 0.9375rem;
    font-weight: 560;
    text-decoration: none;
    transition:
      background-color var(--dur-fast) var(--ease-out),
      transform var(--dur-press) var(--ease-out);
    box-shadow: inset 0 0 0 1px var(--hair-2);
  }
  .act :global(a:focus-visible) {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  .act :global(a:active) {
    transform: scale(0.98);
  }
  @media (hover: hover) {
    .act :global(a:hover) {
      background: rgb(var(--fg-rgb) / 0.08);
    }
  }
  /* Carte étroite (téléphone) : les boutons l'un sous l'autre, sur toute la largeur. */
  @container (max-width: 26rem) {
    .act {
      flex-direction: column;
      align-items: stretch;
    }
    .act > :global(*) {
      width: 100%;
    }
    .act :global(a),
    .act :global(button) {
      width: 100%;
      min-height: 52px;
    }
  }
  @media (max-width: 599px) {
    .carte-message {
      margin-block: var(--sp-4) var(--sp-6);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .act :global(a) {
      transition: background-color var(--dur-fast) var(--ease-out);
    }
    .act :global(a:active) {
      transform: none;
    }
  }
  @media (forced-colors: active) {
    .carte-message,
    .rond {
      border: 1px solid CanvasText;
      background: Canvas;
    }
  }
</style>
