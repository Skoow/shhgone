<script lang="ts">
  // Écran de messagerie des salons (conception du 9 décembre, §1) : un seul écran, plein écran,
  // sans barre du haut ni pied de page. Ordinateur (≥ 900 px) : la colonne « Salons » (≈ 360 px) à
  // gauche, la conversation à droite ; sans salon choisi, un accueil sobre. Téléphone : la liste en
  // plein écran (barre d'onglets du compte en bas) ; un salon touché s'ouvre seul, en plein écran
  // (Conversation.svelte), ‹ et le balayage reviennent à la liste (Précédent du navigateur).
  // Seulement avec un compte : un invité sans compte n'a pas de liste (la page du salon seule,
  // « Retour » ramène au site). Le salon reste monté quand la session du compte est restaurée
  // après le chargement (`connecte` change) : remonté, il perdait le lien déjà lu (« Lien incomplet »).
  // Les mêmes blocs restent montés d'une largeur à l'autre et de « /rooms » à « /room » : passer de
  // la liste à un salon ne recharge pas la liste, et le salon n'est remonté que pour un AUTRE salon
  // de la liste (`salonOuvert.n`), jamais en changeant la largeur de la fenêtre.
  import { t } from "../../i18n/i18n.svelte";
  import Logo from "../../ui/Logo.svelte";
  import ListeSalons from "./ListeSalons.svelte";
  import Salon from "./Salon.svelte";
  import Nouveau from "./Nouveau.svelte";
  import { messagerie, salonOuvert } from "./ouvert.svelte";
  import { confirmation } from "../../salon/confirmation.svelte";
  import { mesPartages } from "../../storage/partages.svelte";
  import { estSalon } from "../../storage/partages";
  import ConfirmationSalons from "../ConfirmationSalons.svelte";
  import DecorVerrou from "./DecorVerrou.svelte";
  import { verrouPose } from "../../app/verrou.svelte";

  let { ecran, connecte }: { ecran: "salons" | "salon" | "salonnouveau"; connecte: boolean } = $props();

  const mq = typeof matchMedia === "function" ? matchMedia("(min-width: 900px)") : null;
  let large = $state(mq?.matches ?? true);
  $effect(() => {
    if (!mq) return;
    const suivre = () => (large = mq.matches);
    mq.addEventListener("change", suivre);
    return () => mq.removeEventListener("change", suivre);
  });

  /** Colonne de la liste : sur « Salons » ; avec un compte, aussi à côté d'un salon sur ordinateur,
   *  sauf verrou posé (salon ouvert par un lien, que le verrou ne couvre pas). */
  const colonne = $derived(ecran === "salons" || (large && connecte && !verrouPose()));
  /** Écran d'application (barre du site et pied de page cachés) : sans compte, un salon s'ouvre seul
   *  (page ordinaire) et, sur téléphone, la page « Salons » garde la barre du site (son menu ☰ est
   *  le seul chemin vers le reste du site). */
  const plein = $derived(connecte ? large || ecran === "salons" : large && ecran === "salons");
  $effect(() => {
    if (!plein) return;
    const html = document.documentElement;
    html.classList.add("messagerie");
    window.scrollTo(0, 0);
    return () => html.classList.remove("messagerie");
  });
  $effect(() => {
    messagerie.active = connecte;
    return () => void (messagerie.active = false);
  });
  // Ordinateur : la conversation (fixe, Conversation.svelte) laisse la colonne à gauche.
  $effect(() => {
    if (!large || !colonne) return;
    const html = document.documentElement;
    html.classList.add("messagerie-col");
    return () => html.classList.remove("messagerie-col");
  });
  const verrouille = $derived(mesPartages.mode === "compte" && confirmation.statut === "fermee");
  /** Liste vide (audit visuel M2) : la colonne le dit et propose « Nouvelle discussion », la zone de droite se tait. */
  const listeVide = $derived(mesPartages.statut === "pret" && mesPartages.mode !== "attente" && !mesPartages.liste.some(estSalon));
</script>

<div class={["messagerie", { plein, large }]} data-messagerie={ecran}>
  {#if ecran === "salons" && verrouille}
    <!-- Liste fermée (12 décembre ; voile et décor le 13 décembre) : un décor dessiné, sans aucune
         donnée, flouté et voilé ; la demande de passkey au centre. Une fois confirmée, l'interface
         s'affiche. -->
    <div class="verrou" data-salons-verrou><DecorVerrou /><span class="voile" aria-hidden="true"></span><ConfirmationSalons /></div>
  {:else}
  {#if colonne}
    <div class="colonne"><ListeSalons {ecran} /></div>
  {/if}
  {#if ecran !== "salons" || large}
    <div class="volet" data-salons-volet>
      {#if ecran === "salon"}
        {#key salonOuvert.n}<Salon />{/key}
      {:else if ecran === "salonnouveau"}
        <Nouveau />
      {:else}
        <div class="accueil" data-salons-accueil>
          <span class="logo" aria-hidden="true"><Logo variant="mark" /></span>
          {#if !listeVide}<p>{t("salons.accueil")}</p>{/if}
        </div>
      {/if}
    </div>
  {/if}
  {/if}
</div>

<style>
  /* Barre du site et pied de page cachés, la page ne défile plus : seules la liste et la
     conversation défilent. */
  :global(html.messagerie),
  :global(html.messagerie body) {
    overflow: hidden;
    overscroll-behavior: none;
  }
  :global(html.messagerie header.top) {
    visibility: hidden;
  }
  :global(html.messagerie footer[data-foot]) {
    display: none;
  }
  /* Bandeaux (nouvel appareil, entretien…) : au-dessus de l'écran, qui commence dessous. */
  :global(html:is(.messagerie, .salon-app) .banner-slot) {
    position: fixed;
    inset: 0 0 auto;
  }
  .messagerie:not(.plein) {
    display: contents;
  }
  .messagerie.plein {
    position: fixed;
    inset: var(--banner-h, 0px) 0 0;
    z-index: 15;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    background: var(--bg);
  }
  /* Deux colonnes : la classe (matchMedia, lue un instant après un changement de largeur) ET la
     largeur elle-même, pour qu'une fenêtre rétrécie ne déborde jamais, même le temps d'une image. */
  @media (min-width: 900px) {
    .messagerie.plein.large {
      z-index: 25;
      grid-template-columns: var(--col-w, 360px) minmax(0, 1fr);
    }
  }
  @media (max-width: 899px) {
    .volet:has(> .accueil) {
      display: none;
    }
  }
  .messagerie:not(.plein) .colonne,
  .messagerie:not(.plein) .volet {
    display: contents;
  }
  .plein .colonne {
    min-height: 0;
    height: 100%;
  }
  .large .colonne {
    border-inline-end: 1px solid var(--hair);
  }
  .plein .volet {
    position: relative;
    min-width: 0;
    min-height: 0;
    overflow-y: auto;
    padding: var(--sp-6) var(--sp-4);
  }
  .accueil {
    height: 100%;
    display: grid;
    place-content: center;
    justify-items: center;
    gap: var(--sp-3);
    text-align: center;
    color: var(--text-2);
  }
  .accueil .logo {
    display: grid;
    place-items: center;
    width: 88px;
    height: 88px;
    border-radius: 50%;
    background: var(--surface-3);
    color: var(--text);
  }
  .accueil .logo :global(svg) {
    height: 44px;
    width: auto;
  }
  .accueil p {
    margin: 0;
    font-size: 1.0625rem;
  }
  .verrou {
    position: relative;
    isolation: isolate;
    overflow: hidden;
    grid-column: 1 / -1;
    display: grid;
    place-items: center;
    min-height: 100%;
    padding: var(--sp-4);
    background: var(--bg);
  }
  .voile {
    position: absolute;
    inset: 0;
    background: var(--scrim);
    opacity: 0.55;
  }
  .verrou > :global(.carte) {
    position: relative;
    width: min(100%, 400px);
    animation: carte-entre var(--dur-slow) var(--ease-out) both;
  }
  @keyframes carte-entre {
    from {
      opacity: 0;
      transform: translateY(8px) scale(0.97);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .verrou > :global(.carte) {
      animation-name: fondu-seul;
    }
    @keyframes fondu-seul {
      from {
        opacity: 0;
      }
    }
  }
</style>
