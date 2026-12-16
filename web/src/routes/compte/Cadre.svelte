<script lang="ts">
  // Cadre des pages du compte (conception compte §12, §21.15) : titre de l'écran (focus à
  // l'arrivée), sous-titre, contenu. Trois formes :
  // - « panneaux » (connexion, inscription, récupération ; audit design, direction A) : deux
  //   panneaux sur toute la largeur de la fenêtre. À droite le formulaire (colonne de 30 rem) ; à
  //   gauche la promesse, un schéma sobre (appareil, chiffré, serveur) et trois points forts, sans
  //   terme technique et sans rien promettre de faux (le serveur garde l'empreinte du pseudo, des
  //   données chiffrées et quelques dates : jamais « rien n'est gardé »). Téléphone et tablette
  //   (demande du 25 novembre) : le formulaire d'abord, centré et visible en entier dès l'arrivée ;
  //   la scène passe dessous, réduite aux trois points forts (ni surtitre ni promesse, qui
  //   redisent le premier point), et chaque idée n'est dite qu'une fois.
  //   Dans le DOM, la scène vient APRÈS le formulaire (le titre, qui prend
  //   le focus, se lit en premier) ; seule la grille la place à gauche ou en haut.
  //   `etape` (1 à 4) : barre d'étapes de l'inscription (direction C) en tête du formulaire.
  // - « large » (page Compte) : 64 rem au plus ; titre lu mais pas montré (audit visuel B16 : plus
  //   de carte de titre, la carte du profil ouvre la page et l'onglet ou le menu disent « Compte »).
  // - « carte » (défaut ; profil, suppression, salon) : carte centrée de 30 rem.
  // Démo : la phrase de la démo sous le titre pour la carte et les paramètres ; dans les panneaux,
  // chaque écran la pose sous son bouton principal (NoteDemo.svelte).
  import { untrack, type Snippet } from "svelte";
  import { getDemo } from "../../app/demo-hooks";
  import { t } from "../../i18n/i18n.svelte";
  import { KeyRound, Lock, Server, UserX } from "../../ui/Icon";

  type Props = {
    titre: string;
    sous?: string;
    children: Snippet;
    forme?: "carte" | "panneaux" | "large";
    etape?: 1 | 2 | 3 | 4;
  };
  let { titre, sous, children, forme = "carte", etape }: Props = $props();
  let h1: HTMLHeadingElement | undefined = $state();
  $effect(() => {
    if (h1) untrack(() => h1?.focus({ preventScroll: true }));
  });
  const ETAPES = ["account.steps.1", "account.steps.2", "account.steps.3", "account.steps.4"] as const;
</script>

{#snippet tete(bandeau: boolean)}
  <div class={["tete", { "titre-bandeau": bandeau }]}>
    <h1 id="compte-titre" class="titre" tabindex="-1" data-large-title bind:this={h1}>{titre}</h1>
    {#if sous}<p class="sous">{sous}</p>{/if}
  </div>
{/snippet}

{#if forme === "panneaux"}
  <div class="deux" data-panneaux>
    <section class="cadre panneau" aria-labelledby="compte-titre">
      <div class="col">
        {@render tete(false)}
        {#if etape}
          <ol class="rail" aria-label={t("account.steps")} data-etapes>
            {#each ETAPES as cle, i (cle)}
              <li class={{ on: i + 1 === etape, fait: i + 1 < etape }} aria-current={i + 1 === etape ? "step" : undefined}>
                <span class="lib"><span class="n">{i + 1}</span>{t(cle)}</span>
              </li>
            {/each}
          </ol>
        {/if}
        {@render children()}
      </div>
    </section>
    <aside class="scene" aria-labelledby="scene-promesse" data-scene>
      <!-- Plus de surtitre « Compte par passkey » (retour du propriétaire, 1er décembre). -->
      <p class="promesse" id="scene-promesse">{t("account.scene.promise")}</p>
      <!-- Schéma : appareil (passkey), chiffré, serveur ; décor, dit par les points forts dessous. -->
      <div class="flux" aria-hidden="true">
        <span class="noeud moi"><span class="ic"><KeyRound size={26} strokeWidth={1.6} /></span>{t("account.scene.device")}</span>
        <span class="fil"><b></b></span>
        <span class="noeud n2"><span class="ic"><Lock size={26} strokeWidth={1.6} /></span>{t("account.scene.envelope")}</span>
        <span class="fil f2"><b></b></span>
        <span class="noeud n3"><span class="ic"><Server size={26} strokeWidth={1.6} /></span>{t("account.scene.server")}</span>
      </div>
      <ul class="points" data-points>
        <li><span class="pic" aria-hidden="true"><UserX size={20} strokeWidth={1.8} /></span><span class="ptx"><strong>{t("account.scene.p1")}</strong><span class="pd">{t("account.scene.p1.d")}</span></span></li>
        <li><span class="pic" aria-hidden="true"><Lock size={20} strokeWidth={1.8} /></span><span class="ptx"><strong>{t("account.scene.p2")}</strong><span class="pd">{t("account.scene.p2.d")}</span></span></li>
        <li><span class="pic" aria-hidden="true"><KeyRound size={20} strokeWidth={1.8} /></span><span class="ptx"><strong>{t("account.scene.p3")}</strong><span class="pd">{t("account.scene.p3.d")}</span></span></li>
      </ul>
    </aside>
  </div>
{:else}
  <section class={["cadre", forme]} aria-labelledby="compte-titre">
    {@render tete(forme === "carte")}
    {#if getDemo()}<p class="note info-note" data-demo-note>{getDemo()!.compteNote}</p>{/if}
    {@render children()}
  </section>
{/if}

<style>
  /* ---------- Forme « carte » (défaut) ---------- */
  .carte {
    position: relative;
    isolation: isolate;
    width: min(100%, 30rem);
    margin: var(--sp-6) auto var(--sp-8);
    padding: clamp(28px, 5vw, 44px) clamp(20px, 5vw, 40px) clamp(28px, 5vw, 40px);
    border-radius: clamp(20px, 3vw, 28px);
    background:
      radial-gradient(90% 60% at 50% -10%, rgb(var(--accent-rgb) / 0.14), transparent 70%),
      linear-gradient(180deg, rgb(var(--fg-rgb) / 0.045), rgb(var(--fg-rgb) / 0.012)),
      var(--card-solid);
    box-shadow:
      inset 0 0 0 1px rgb(var(--fg-rgb) / 0.1),
      inset 0 1px 0 rgb(255 255 255 / 0.06),
      0 40px 80px -48px rgb(var(--shadow-rgb) / 0.9);
  }
  .cadre {
    display: grid;
    gap: var(--sp-5);
    min-width: 0;
  }
  .titre {
    margin: 0;
    font-size: clamp(1.875rem, 1.4rem + 1.6vw, 2.5rem);
    font-weight: 700;
    font-stretch: var(--wd-display, 112%);
    letter-spacing: -0.03em;
    line-height: 1.08;
    text-align: center;
    text-wrap: balance;
  }
  /* Carte (4 décembre) : titre sur une ligne (« Compte supprimé. » se coupait en deux). */
  .carte .titre {
    font-size: clamp(1.5rem, 1.25rem + 0.9vw, 1.875rem);
    letter-spacing: -0.02em;
  }
  .titre:focus {
    outline: none;
  }
  /* Titre et sous-titre : dans le bandeau des titres (ui/base.css) pour la carte et les paramètres. */
  .tete {
    display: grid;
    gap: var(--sp-2);
  }
  .sous {
    margin: 0;
    color: var(--text-2);
    text-align: center;
    text-wrap: pretty;
  }

  /* ---------- Forme « large » (paramètres) ---------- */
  .large {
    width: min(100%, 64rem);
    margin: var(--sp-4) auto var(--sp-8);
  }
  .large .tete {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  /* ---------- Forme « panneaux » (direction A) ---------- */
  /* D'un bord à l'autre de la fenêtre (100cqw du conteneur #app, pas 100vw : pas de défilement
     horizontal), collée sous l'en-tête et au-dessus du pied. */
  .deux {
    display: grid;
    grid-template-columns: minmax(0, 1.1fr) minmax(min(100%, 34rem), 0.9fr);
    grid-template-areas: "scene panneau";
    min-height: calc(100dvh - 64px);
    flex: 1 0 auto;
    margin-inline: calc(50% - 50cqw);
    /* Aucune marge verticale : <main> n'en a pas sur ces pages (AppShell.svelte). */
    /* Un seul fond pour les deux moitiés (aucune couture entre la scène et le formulaire) :
       lueur menthe à gauche, bleue en bas au centre et en haut à droite. */
    background:
      radial-gradient(40% 60% at 11% 30%, rgb(var(--accent-rgb) / 0.1), transparent 70%),
      radial-gradient(45% 60% at 52% 96%, rgb(51 102 255 / 0.12), transparent 70%),
      radial-gradient(30% 45% at 92% 10%, rgb(51 102 255 / 0.08), transparent 70%),
      var(--bg-deep);
  }
  .panneau {
    grid-area: panneau;
    align-content: center;
    justify-items: center;
    padding: var(--sp-8) clamp(24px, 4vw, 56px);
    /* Plus d'aplat gris ni de trait de séparation (retour du propriétaire, 1er décembre) : le
       fond est celui de .deux, continu sous les deux moitiés ; le formulaire est dans une carte
       en relief (.col). */
  }
  .col {
    display: grid;
    gap: var(--sp-5);
    width: min(100%, 30rem);
    min-width: 0;
  }
  /* Grand écran : le fond va d'un bord à l'autre, mais le contenu s'aligne sur les bords de la
     barre du haut (logo à gauche, « Se connecter » à droite : même calcul que .wrap d'AppShell,
     1 520 px au plus, marges de 20 puis 40 px). Avant, scène et carte débordaient de la barre
     (retour du propriétaire, 1er décembre). */
  @media (min-width: 900px) {
    .deux {
      --bord: calc(max(0px, (100cqw - 1520px) / 2) + var(--sp-5));
      padding-inline: var(--bord);
    }
    .deux .scene {
      justify-content: start;
      padding-inline: 0 clamp(32px, 4vw, 72px);
    }
    .deux .panneau {
      justify-items: end;
      padding-inline: clamp(24px, 3vw, 48px) 0;
    }
  }
  @media (min-width: 1024px) {
    .deux {
      --bord: calc(max(0px, (100cqw - 1520px) / 2) + 40px);
    }
  }
  /* Carte du formulaire : le relief des cartes de l'accueil (bord intérieur clair, ombre douce). */
  .panneau .col {
    box-sizing: content-box;
    padding: clamp(24px, 2.4vw, 36px);
    border-radius: 28px;
    background: var(--card-grad);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.08),
      inset 0 0 0 1px rgb(var(--fg-rgb) / 0.08),
      0 40px 80px -40px rgb(var(--shadow-rgb) / 0.9);
  }
  .panneau .titre {
    font-size: clamp(1.875rem, 1.5rem + 1vw, 2.25rem);
    font-weight: 680;
    font-stretch: 108%;
    letter-spacing: -0.025em;
    line-height: 1.1;
    text-align: start;
  }
  .panneau .sous {
    text-align: start;
  }

  /* Barre d'étapes (direction C) : quatre traits, l'étape en cours en menthe, les faites pleines.
     Placée sous le titre dans le DOM (le titre prend le focus), au-dessus à l'écran. */
  .rail {
    order: -1;
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: var(--sp-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .rail li {
    display: grid;
    gap: var(--sp-2);
    min-width: 0;
    color: var(--text-3);
    font-size: 0.8125rem;
    line-height: 1.3;
  }
  .rail li::before {
    content: "";
    height: 3px;
    border-radius: 2px;
    background: var(--hair-2);
  }
  .rail li.fait::before {
    background: var(--accent-text);
  }
  .rail li.on {
    color: var(--text);
    font-weight: 600;
  }
  /* Étape en cours : barre pleine d'une autre couleur (jamais à moitié : retour du propriétaire,
     8 décembre). Faite : pleine, couleur d'accent. À venir : vide. */
  .rail li.on::before {
    background: color-mix(in oklab, var(--accent-text) 40%, var(--hair-2));
  }
  .rail .n {
    margin-inline-end: 0.35em;
    font-family: var(--font-mono);
    font-weight: 500;
  }
  .rail li.on .n,
  .rail li.fait .n {
    color: var(--accent-text);
  }

  /* Scène : promesse, schéma, points forts. */
  .scene {
    grid-area: scene;
    position: relative;
    isolation: isolate;
    overflow: hidden;
    display: grid;
    /* Bloc de 35 rem au plus (la largeur du schéma), centré dans sa moitié dans les deux sens ;
       le texte reste aligné à gauche dans le bloc. */
    grid-template-columns: minmax(0, 35rem);
    justify-content: center;
    align-content: center;
    gap: var(--sp-5);
    padding: var(--sp-8) clamp(40px, 6vw, 112px);
  }
  /* Trame de points (celle du logo), qui s'efface vers la droite. */
  .scene::before {
    content: "";
    position: absolute;
    inset: 0;
    z-index: -1;
    background: radial-gradient(circle, rgb(var(--fg-rgb) / 0.1) 1.1px, transparent 1.6px) 0 0 / 14px 14px;
    -webkit-mask-image: radial-gradient(80% 80% at 30% 50%, #000 20%, transparent 75%);
    mask-image: radial-gradient(80% 80% at 30% 50%, #000 20%, transparent 75%);
    pointer-events: none;
  }
  .promesse {
    margin: 0;
    max-width: 13ch;
    font-size: clamp(2.5rem, 1.2rem + 3.2vw, 4.25rem);
    font-weight: 700;
    font-stretch: var(--wd-display, 112%);
    letter-spacing: -0.035em;
    line-height: 1;
    text-wrap: balance;
  }
  .flux {
    display: grid;
    grid-template-columns: auto 1fr auto 1fr auto;
    align-items: start;
    gap: var(--sp-3);
    max-width: 560px;
    margin-top: var(--sp-5);
  }
  .noeud {
    display: grid;
    justify-items: center;
    gap: var(--sp-2);
    color: var(--text-2);
    font-size: 0.8125rem;
    text-align: center;
  }
  .ic {
    display: grid;
    place-items: center;
    width: 64px;
    height: 64px;
    border-radius: 18px;
    background: var(--ic-grad);
    box-shadow:
      inset 0 0 0 1px var(--hair-2),
      var(--edge-hi),
      0 16px 32px -16px rgb(var(--shadow-rgb));
    color: var(--text);
  }
  .moi .ic {
    color: var(--accent-text);
    box-shadow:
      inset 0 0 0 1px rgb(var(--accent-rgb) / 0.35),
      0 0 0 6px rgb(var(--accent-rgb) / 0.06),
      0 16px 32px -16px rgb(var(--shadow-rgb));
  }
  /* Fil en pointillé et UNE seule enveloppe, qui part de l'appareil, allume « Chiffré » en y
     arrivant, repart, puis allume le serveur (retour du propriétaire, 1er décembre : il y avait
     deux enveloppes à la fois et rien ne s'allumait). Boucle de 7 s ; arrêtée sous mouvement réduit. */
  .fil {
    position: relative;
    align-self: center;
    margin-top: -24px;
    height: 2px;
    background: repeating-linear-gradient(90deg, var(--line-strong) 0 4px, transparent 4px 9px);
    opacity: 0.7;
  }
  .fil b {
    position: absolute;
    top: 50%;
    left: 0;
    width: 26px;
    height: 18px;
    translate: 0 -50%;
    border-radius: 5px;
    background: var(--surface-3);
    box-shadow: inset 0 0 0 1px rgb(var(--accent-rgb) / 0.5);
    opacity: 0;
    /* Deux passages puis arrêt (TRANS-20, WCAG 2.2.2) : plus de mouvement sans fin pendant la saisie. */
    animation: passe-1 7s var(--ease-in-out) 2;
  }
  .fil b::after {
    content: "";
    position: absolute;
    inset: 5px 8px;
    border-radius: 2px;
    background: repeating-linear-gradient(90deg, var(--accent-text) 0 2px, transparent 2px 4px);
    opacity: 0.8;
  }
  .f2 b {
    animation-name: passe-2;
  }
  .n2 .ic {
    animation: allume-2 7s var(--ease-out) 2;
  }
  .n3 .ic {
    animation: allume-3 7s var(--ease-out) 2;
  }
  /* Premier fil : de 4 % à 36 % de la boucle. */
  @keyframes passe-1 {
    0%,
    4% {
      left: 0;
      opacity: 0;
    }
    8%,
    32% {
      opacity: 1;
    }
    36%,
    100% {
      left: calc(100% - 26px);
      opacity: 0;
    }
  }
  /* Second fil : de 46 % à 78 %, après l'arrêt sur « Chiffré ». */
  @keyframes passe-2 {
    0%,
    46% {
      left: 0;
      opacity: 0;
    }
    50%,
    74% {
      opacity: 1;
    }
    78%,
    100% {
      left: calc(100% - 26px);
      opacity: 0;
    }
  }
  /* « Chiffré » s'allume à l'arrivée de l'enveloppe et le reste jusqu'à la fin de la boucle. */
  @keyframes allume-2 {
    0%,
    34% {
      color: var(--text);
      box-shadow:
        inset 0 0 0 1px var(--hair-2),
        var(--edge-hi),
        0 16px 32px -16px rgb(var(--shadow-rgb));
    }
    40%,
    94% {
      color: var(--accent-text);
      box-shadow:
        inset 0 0 0 1px rgb(var(--accent-rgb) / 0.35),
        0 0 0 6px rgb(var(--accent-rgb) / 0.06),
        0 16px 32px -16px rgb(var(--shadow-rgb));
    }
    100% {
      color: var(--text);
      box-shadow:
        inset 0 0 0 1px var(--hair-2),
        var(--edge-hi),
        0 16px 32px -16px rgb(var(--shadow-rgb));
    }
  }
  @keyframes allume-3 {
    0%,
    76% {
      color: var(--text);
      box-shadow:
        inset 0 0 0 1px var(--hair-2),
        var(--edge-hi),
        0 16px 32px -16px rgb(var(--shadow-rgb));
    }
    82%,
    94% {
      color: var(--accent-text);
      box-shadow:
        inset 0 0 0 1px rgb(var(--accent-rgb) / 0.35),
        0 0 0 6px rgb(var(--accent-rgb) / 0.06),
        0 16px 32px -16px rgb(var(--shadow-rgb));
    }
    100% {
      color: var(--text);
      box-shadow:
        inset 0 0 0 1px var(--hair-2),
        var(--edge-hi),
        0 16px 32px -16px rgb(var(--shadow-rgb));
    }
  }
  @media (prefers-reduced-motion: reduce) {
    /* Sans mouvement : une seule enveloppe, immobile au milieu du premier fil. */
    .fil b {
      animation: none;
      left: calc(50% - 13px);
      opacity: 1;
    }
    .f2 b {
      opacity: 0;
    }
    .n2 .ic,
    .n3 .ic {
      animation: none;
    }
  }
  /* Trois points forts : pastille ronde (icône menthe), titre, une phrase. */
  .points {
    display: grid;
    gap: var(--sp-4);
    max-width: 34rem;
    margin: var(--sp-3) 0 0;
    padding: 0;
    list-style: none;
  }
  .points li {
    display: grid;
    grid-template-columns: auto 1fr;
    align-items: start;
    gap: var(--sp-4);
  }
  .pic {
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    border-radius: 50%;
    background: rgb(var(--accent-rgb) / 0.1);
    box-shadow: inset 0 0 0 1px rgb(var(--accent-rgb) / 0.3);
    color: var(--accent-text);
  }
  .ptx {
    display: grid;
    gap: 2px;
    padding-top: 2px;
  }
  .ptx strong {
    color: var(--text);
    font-weight: 600;
  }
  .pd {
    color: var(--text-2);
    font-size: var(--fs-small);
    line-height: 1.5;
    text-wrap: pretty;
  }

  /* Tablette et téléphone : le formulaire d'abord, centré dans la hauteur de l'écran sous
     l'en-tête (bouton principal visible dès l'arrivée) ; la scène passe dessous : les trois
     points forts en une ligne chacun (ni surtitre, ni promesse, ni phrase, ni schéma). */
  @media (max-width: 899px) {
    .deux {
      grid-template-columns: minmax(0, 1fr);
      grid-template-areas: "panneau" "scene";
      min-height: 0;
      /* Collée au pied de page, comme sur ordinateur (aucune bande vide entre les deux). */
    }
    .scene {
      /* Même colonne que le formulaire au-dessus (30 rem au plus, centrée) : les points forts
         commencent au même bord que le titre (décalés de 40 px en tablette avant). */
      grid-template-columns: minmax(0, 30rem);
      align-content: start;
      gap: var(--sp-3);
      padding: var(--sp-5) var(--sp-4) var(--sp-6);
      box-shadow: inset 0 1px 0 var(--hair);
    }
    .promesse {
      display: none;
    }
    .promesse {
      max-width: 22ch;
      font-size: 1.375rem;
      letter-spacing: -0.02em;
      line-height: 1.15;
    }
    .flux {
      gap: var(--sp-2);
      margin-top: var(--sp-1);
    }
    .ic {
      width: 48px;
      height: 48px;
      border-radius: 14px;
    }
    .ic :global(svg) {
      width: 22px;
      height: 22px;
    }
    .fil {
      margin-top: -22px;
    }
    .flux,
    .pd {
      display: none;
    }
    .points {
      gap: var(--sp-2);
      margin: 0;
    }
    .points li {
      align-items: center;
      gap: var(--sp-3);
    }
    .pic {
      width: 32px;
      height: 32px;
    }
    .pic :global(svg) {
      width: 16px;
      height: 16px;
    }
    .ptx {
      padding: 0;
      font-size: var(--fs-small);
    }
    /* Point B (9 décembre) : le formulaire commence à la même hauteur que les fenêtres et les
       cartes de message (--haut-carte, tokens.css ; 60 px d'en-tête au-dessus), plus centré
       dans la hauteur de l'écran. */
    .panneau {
      align-content: start;
      padding: calc(var(--haut-carte) - 60px) var(--sp-4) var(--sp-6);
      box-shadow: none;
    }
    /* Téléphone et tablette : pas de carte autour du formulaire (toute la largeur lui sert). */
    .panneau .col {
      box-sizing: border-box;
      padding: 0;
      border-radius: 0;
      background: none;
      box-shadow: none;
    }
    .panneau .titre {
      font-size: 1.75rem;
    }
  }
  @media (max-width: 359px) {
    /* « Sans e‑mail, sans téléphone, sans nom » sur une ligne à 320 px. */
    .ptx strong {
      font-stretch: 90%;
    }
  }
  @media (max-width: 599px) {
    .rail li .lib {
      font-size: 0.75rem;
    }
    /* Seule l'étape en cours garde son nom à l'écran ; les autres restent lues (texte masqué). */
    .rail li:not(.on) .lib {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
    /* L'étape en cours a la barre la plus large, où qu'elle soit : son nom tient sur une ligne
       (audit visuel B3 : « Clé de récupération » se coupait sous la deuxième barre). */
    .rail {
      display: flex;
    }
    .rail li {
      flex: 1 1 0;
    }
    .rail li.on {
      flex-grow: 2.5;
      white-space: nowrap;
    }
    .carte {
      margin-block: var(--sp-3) var(--sp-6);
      gap: var(--sp-4);
    }
  }

  /* ---------- Commun aux trois formes ---------- */
  .cadre :global(form) {
    display: grid;
    gap: var(--sp-5);
    min-width: 0;
  }
  .cadre :global(.liens) {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-2) var(--sp-5);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  /* Deux liens aux deux bords (connexion : « Mot de passe oublié » à gauche, « Créer un compte » à droite). */
  .cadre :global(.liens.split) {
    justify-content: space-between;
  }
  /* Liens en blanc, sans soulignement ; menthe au survol et au focus. */
  .cadre :global(.liens a),
  .cadre :global(a.lien),
  .cadre :global(a.lien-t) {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    color: var(--text);
    font-weight: 600;
    text-decoration: none;
    transition: color var(--dur-fast) var(--ease-out);
  }
  .cadre :global(.liens a:hover),
  .cadre :global(a.lien:hover),
  .cadre :global(a.lien-t:hover) {
    color: var(--accent-text);
  }
  .cadre :global(.liens a:focus-visible),
  .cadre :global(a.lien:focus-visible),
  .cadre :global(a.lien-t:focus-visible) {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
    border-radius: 4px;
  }
  /* Lien dans une phrase (« conditions d'utilisation ») : blanc et souligné, pas en gras ;
     hauteur de la ligne, pas de cible de 44 px qui décale le texte. */
  .cadre :global(a.lien-t) {
    position: relative;
    display: inline;
    min-height: 0;
    font-weight: inherit;
    text-decoration: underline;
    text-decoration-thickness: 1px;
    text-underline-offset: 3px;
  }
  /* Zone tactile de 44 px de haut sans décaler le texte : un
     pseudo-élément transparent déborde de la ligne, au-dessus et au-dessous. */
  .cadre :global(a.lien-t::after) {
    content: "";
    position: absolute;
    inset: 50% 0 auto;
    height: 44px;
    transform: translateY(-50%);
  }
  /* Autres chemins (connexion : clé de récupération, création ; inscription : « J'ai déjà un
     compte ») : séparateur « ou » (deux filets et le mot au milieu), puis des liens en forme de
     bouton secondaire, pleine largeur, icône menthe à gauche, texte centré. */
  .cadre :global(.ou) {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    margin: 0;
    color: var(--text-3);
    font-size: var(--fs-small);
  }
  .cadre :global(.ou::before),
  .cadre :global(.ou::after) {
    content: "";
    flex: 1;
    height: 1px;
    background: var(--hair-2);
  }
  .cadre :global(.autres) {
    display: grid;
    gap: var(--sp-3);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .cadre :global(.autre) {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--sp-2);
    min-height: 48px;
    padding: 0 20px;
    border: 1px solid var(--hair-2);
    border-radius: 12px;
    background: rgb(var(--fg-rgb) / 0.045);
    color: var(--text);
    font-size: 0.9375rem;
    font-weight: 560;
    text-decoration: none;
    transition:
      background-color var(--dur-fast) var(--ease-out),
      border-color var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }
  .cadre :global(.autre svg) {
    color: var(--accent-text);
  }
  @media (hover: hover) {
    .cadre :global(.autre:hover) {
      background: rgb(var(--fg-rgb) / 0.08);
      border-color: rgb(var(--fg-rgb) / 0.2);
    }
  }
  .cadre :global(.autre:focus-visible) {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  .cadre :global(.note) {
    margin: 0;
    color: var(--text-2);
  }
  /* Choix de repli discret (connexion sur ordinateur : l'autre chemin de passkey) : texte
     souligné, centré, cible de 44 px. */
  .cadre :global(button.discret) {
    justify-self: center;
    min-height: 44px;
    padding: 0 var(--sp-2);
    border: 0;
    background: none;
    color: var(--text-2);
    font: inherit;
    font-size: var(--fs-small);
    text-decoration: underline;
    text-decoration-thickness: 1px;
    text-underline-offset: 3px;
    cursor: pointer;
    transition: color var(--dur-fast) var(--ease-out);
  }
  .cadre :global(button.discret:hover) {
    color: var(--accent-text);
  }
  .cadre :global(button.discret:focus-visible) {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
    border-radius: 4px;
  }
  .cadre :global(button.discret:disabled) {
    opacity: 0.5;
    cursor: default;
  }
  .cadre :global(.actions) {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-3);
  }
  .cadre :global(.actions > .btn) {
    flex: 1 1 auto;
  }
  @media (forced-colors: active) {
    .carte,
    .panneau {
      border: 1px solid CanvasText;
    }
    .cadre :global(.autre) {
      border-color: ButtonText;
    }
    .rail li::before,
    .rail li.on::before {
      background: CanvasText;
    }
  }
  @media (prefers-contrast: more) {
    .scene::before {
      display: none;
    }
  }
</style>
