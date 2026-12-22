<script lang="ts">
  import type { Snippet } from "svelte";
  import { SHOWN } from "../app/build";
  import { chrome } from "../app/chrome.svelte";
  import { getDemo } from "../app/demo-hooks";
  import { currentPath, followLink, href, router } from "../app/router.svelte";
  import { SOURCE_URL } from "../routes/pages/depot";
  import { t, getLang } from "../i18n/i18n.svelte";
  import { parOrdreAlpha } from "../i18n/ordre";
  import ThemeToggle from "./ThemeToggle.svelte";
  import Aurora from "./Aurora.svelte";
  import EnglishLink from "./EnglishLink.svelte";

  import LiveRegion from "./LiveRegion.svelte";
  import Logo from "./Logo.svelte";
  import TabBar from "./TabBar.svelte";
  import TopNav from "./TopNav.svelte";
  import MobileMenu from "./MobileMenu.svelte";
  import { maintenance, surveiller } from "../maintenance/etat.svelte";
  import { suivreTheme } from "../app/theme.svelte";
  import MaintenanceBanner from "./MaintenanceBanner.svelte";

  type Props = {
    children: Snippet;
    /** Emplacement du bandeau de démo (vide hors démo). */
    banner?: Snippet;
    /** Vrai pendant un envoi : le pied reste affiché mais ses liens sont désactivés, pour
     *  qu'aucun clic ne quitte la page et coupe l'envoi. */
    busy?: boolean;
    /** Barre d'onglets du téléphone (app/tabbar.ts) ; rendue sous 768 px seulement (CSS). */
    tabs?: boolean;
  };
  let { children, banner, busy = false, tabs = false }: Props = $props();
  // Démo GitHub Pages seulement (null en production) : phrase de l'hébergeur au pied de page.
  const demo = getDemo();
  // Maintenance programmée (D42-32) : état lu au chargement puis toutes les quelques minutes,
  // une fois par page (la coque est montée une fois).
  $effect(() => surveiller(window));
  // Thème clair ou sombre (UI §3.4) : choix posé sur <html>, réglage de l'appareil suivi.
  $effect(() => suivreTheme());
  const bandeau = $derived(!!banner || maintenance.annonce !== null || maintenance.services?.partages === "suspendu");

  // Téléphone : la page réserve la hauteur de la barre d'onglets (base.css, html.has-tabbar).
  $effect(() => {
    document.documentElement.classList.toggle("has-tabbar", tabs);
    return () => document.documentElement.classList.remove("has-tabbar");
  });

  let main: HTMLElement | undefined = $state();
  let sentinel: HTMLElement | undefined = $state();
  let scrolled = $state(false);
  // Hauteur du bandeau collant (varie avec la largeur et la taille du texte) : l'en-tête se colle
  // dessous, les écrans fixes (Discussions) commencent dessous.
  let bannerH = $state(0);
  $effect(() => {
    document.documentElement.style.setProperty("--banner-h", `${bandeau ? bannerH : 0}px`);
  });

  // Verre de l'en-tête seulement une fois la page défilée (UI §5.4).
  $effect(() => {
    if (!sentinel || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => (scrolled = !entry!.isIntersecting));
    io.observe(sentinel);
    return () => io.disconnect();
  });

  // Après un changement d'écran, le focus va au contenu, sauf si l'écran l'a déjà pris (son titre).
  let first = true;
  $effect(() => {
    void router.current;
    if (first) {
      first = false;
      return;
    }
    if (main && !main.contains(document.activeElement)) main.focus({ preventScroll: true });
  });

  // Lien d'évitement : pas de « #contenu » dans l'adresse (le « # » est réservé aux clés).
  function skip(e: MouseEvent) {
    e.preventDefault();
    main?.focus();
  }

  // Lien désactivé pendant l'envoi : annoncé comme tel, avec sa raison, et GARDÉ dans le parcours
  // clavier comme la langue et le nettoyage (sur « Lien prêt », Tab sautait les liens
  // mais pas les boutons ; un élément désactivé reste trouvable, sa raison se lit).
  const off = $derived(busy ? { "aria-disabled": "true" as const, "aria-describedby": "foot-busy", title: t("foot.busy") } : {});

  // Téléphone (< 900 px), en-tête d'écran natif : retour en haut à gauche sur les pages
  // secondaires de l'expéditeur, et le grand titre de l'écran qui se réduit dans la barre une
  // fois défilé (titre marqué data-large-title, sinon le h1 de l'écran). Sur ordinateur, rien ne change.
  // Pages d'information : leur propre fichier HTML (pages séparées) ; en-tête ordinaire (logo,
  // menu), pas de « Retour » comme un écran de l'application.
  // Campagne d'essais (6 décembre, TRANS-15, proposition 1) : plus de bouton « Retour » à la place
  // du logo (il menait toujours à l'accueil, pas à la page d'avant) : le logo sur toutes les pages,
  // et « Précédent » du téléphone fait la page d'avant (app/precedent.ts).
  // Pied de page seulement sur l'accueil, les pages d'information et chez le destinataire (son lien
  // « Signaler » y vit) ; les écrans de l'application (partage, partages, compte, salons) n'ont que
  // leur barre, comme une app (décision du propriétaire du 12 décembre).
  const ECRANS_APP: ReadonlySet<string> = new Set(["envoyer", "envois", "compte", "connexion", "inscription", "recuperation", "salon", "salons", "salonnouveau", "manage"]);
  const pied = $derived(!ECRANS_APP.has(router.current.name));
  type FootLink = { label: string; court?: string; path?: string; url?: string; soon?: boolean; report?: boolean };
  // Liens de chaque colonne rangés par ordre alphabétique de leur libellé, dans la langue
  // affichée (demande du propriétaire, 1er décembre) : accents et majuscules ignorés.
  // Colonnes rangées de même par leur titre (Aide, Confiance, Légal ; décision du 9 décembre).
  const parLibelle = (l: FootLink[]) => parOrdreAlpha(l, (x) => x.label, getLang());
  const footCols = $derived<{ id: string; title: string; links: FootLink[] }[]>(parOrdreAlpha([
    // Plus d'« Envoyer », de « Mes partages » ni de « Salon bientôt » ;
    // plus d'« Offres » (l'en-tête et le menu y mènent). Plus de colonne « Produit » : elle ne
    // menait qu'à « Téléchargements », retirée le 28 novembre (D42-33).
    // Trois colonnes resserrées (demande du propriétaire, 1er décembre) : ce qui rassure, ce
    // qui est légal, et où s'adresser (contact, état du service, signalement).
    {
      id: "trust",
      title: t("foot.trust"),
      links: parLibelle([
        { label: t("shell.security"), path: "/security" },
        { label: t("shell.privacy"), path: "/privacy" },
        // « Open source sur GitHub » ; la licence (AGPL-3.0) est dite sur GitHub, plus dans le pied.
        { label: t("foot.source"), court: t("foot.source.court"), url: SOURCE_URL },
      ]),
    },
    {
      id: "legal",
      title: t("foot.legal"),
      links: parLibelle([
        { label: t("foot.terms"), court: t("foot.terms.court"), path: "/terms" },
        { label: t("foot.notice"), court: t("foot.notice.court"), path: "/legal" },
      ]),
    },
    {
      id: "help",
      title: t("foot.help"),
      links: parLibelle([
        { label: t("foot.contact"), path: "/contact" },
        { label: t("foot.etat"), court: t("foot.etat.court"), path: "/status" },
        { label: t("foot.report"), court: t("foot.report.court"), path: "/report", report: true },
      ]),
    },
  ], (c) => c.title, getLang()));
  // « Envoyer » (/) n'est la page courante que sur l'accueil : un partage ouvert a aussi « / » pour chemin.
  const pathHere = (p: string) => (router.current.name !== "notfound" && currentPath() === href(p) && (p !== "/" || router.current.name === "home") ? "page" : undefined);
  // « Mes partages » et « Mes salons » sont des onglets racine quand la barre d'onglets est là : pas de Retour.

  let small = $state("");
  let raf = 0;
  function measure() {
    raf = 0;
    // Le premier titre affiché (un écran caché, comme le composeur pendant l'envoi, ne compte pas).
    const shown = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)].find((e) => e.getClientRects().length > 0);
    const marked = shown("main [data-large-title]");
    if (router.current.name === "home" && !marked) return void (small = "");
    const el = marked ?? shown("main h1");
    const bar = document.querySelector<HTMLElement>("header.top");
    const hidden = !!el && !!bar && el.getBoundingClientRect().bottom < bar.getBoundingClientRect().bottom;
    small = hidden ? (el!.textContent ?? "").trim() : "";
  }
  const queue = () => {
    if (!raf) raf = requestAnimationFrame(measure);
  };
  $effect(() => {
    void router.current;
    queue();
    return () => cancelAnimationFrame(raf);
  });

</script>

<Aurora />

<a class="skip" href="#contenu" onclick={skip}>{t("shell.skip")}</a>

<EnglishLink />

{#if bandeau}
  <div class="banner-slot" bind:clientHeight={bannerH}>
    <MaintenanceBanner />
    {#if banner}{@render banner()}{/if}
  </div>
{/if}

<div bind:this={sentinel} class="sentinel" aria-hidden="true"></div>

<svelte:window onscroll={queue} onresize={queue} />

<header class={["top", { scrolled, tabs }]}>
  <div class="bar wrap">
    <p class={["small", { on: small !== "" }]} aria-hidden="true">{small}</p>
    <!-- Pendant un envoi et sur « Lien prêt » : désactivé comme le pied. -->
    <a class="logo" href={href("/")} onclick={(e) => (busy ? e.preventDefault() : followLink(e, "/"))} aria-label={t("shell.home")} {...off}>
      <!-- Logo « Trame » (scripts/gen-logo.mjs) ; l'introduction ne se joue que sur l'accueil, une fois par chargement. -->
      <Logo />
    </a>
    <!-- Ordinateur et tablette (≥ 768 px) : menus et actions. -->
    <TopNav {busy} />
    <!-- Téléphone (< 768 px) : menu ☰ à la place de la barre d'onglets. -->
    <MobileMenu {busy} />
  </div>
</header>

{#if busy}
  <!-- Envoi en cours : la raison des liens désactivés (en-tête, menu), lue par les lecteurs d'écran
       (aria-describedby) et en bulle au survol. Hors du pied : la page d'envoi n'en a plus (12 décembre). -->
  <p id="foot-busy" class="sr-only" data-foot-busy>{t("foot.busy")}</p>
{/if}

<main id="contenu" tabindex="-1" bind:this={main} class="wrap">
  {@render children()}
</main>

{#snippet lib(l: FootLink)}{#if l.court}<span class="lg">{l.label}</span><span class="ct" aria-hidden="true">{l.court}</span>{:else}{l.label}{/if}{/snippet}

{#if pied}
<footer class={["foot", { busy }]} data-foot>
  <div class="wrap foot-in">
    <div class="brand">
      <a class="foot-logo" href={href("/")} aria-label={t("shell.home")} {...off} onclick={(e) => (busy ? e.preventDefault() : followLink(e, "/"))}><Logo /></a>
      <p class="tag">{t("foot.tagline")}</p>
      <!-- Thème (9 décembre) : interrupteur soleil | lune, sous la phrase de la marque, au même
           endroit sur ordinateur et sur téléphone. -->
      <ThemeToggle disabled={busy} />
    </div>
    <nav class={["cols", { two: footCols.length === 2 }]} aria-label={t("shell.nav")}>
      {#each footCols as col (col.id)}
        <div class="col" data-col={col.id}>
          <!-- Titre de colonne (9 décembre) : un vrai titre (h2), plus gras et plus foncé que les liens. -->
          <h2 class="ch" id="foot-{col.id}">{col.title}</h2>
          <ul aria-labelledby="foot-{col.id}">
            {#each col.links as l (l.label)}
              <li>
                {#if l.soon}
                  <span class="off">{l.label} <span class="soon">{t("foot.soon")}</span></span>
                {:else if busy}
                  <!-- Envoi en cours : lien aria-disabled, raison lue (foot-busy), toujours atteignable au clavier ; clic et Entrée sans effet (preventDefault), pointeur neutralisé en CSS. -->
                  <a class="fl" href={l.url ?? href(l.path ?? "/")} {...off} onclick={(e) => e.preventDefault()}>{l.report && chrome.report ? t("content.report") : l.label}</a>
                {:else if l.report && chrome.report}
                  <!-- Partage ouvert : la confirmation de signalement de CE partage (même action qu'avant). -->
                  <button type="button" class="fl" aria-haspopup="dialog" onclick={() => chrome.report?.()} data-report-share>{t("content.report")}</button>
                {:else if l.url}
                  <a class="fl" href={l.url} target="_blank" rel="noopener noreferrer">{@render lib(l)}<span class="sr-only"> {t("foot.external")}</span></a>
                {:else if l.path}
                  <a class="fl" href={href(l.path)} aria-current={pathHere(l.path)} onclick={(e) => followLink(e, l.path!)}>{@render lib(l)}</a>
                {/if}
              </li>
            {/each}
          </ul>
        </div>
      {/each}
    </nav>
    <!-- Proposition B2 retenue : trois colonnes resserrées, sans le
         bloc « À propos » (la phrase de la marque le dit déjà). -->
    <div class="base">
      <!-- Retours UI9 : le nom en bas à gauche, « © 2026 » à côté (plus de mention « aucune publicité »). -->
      <p class="sig"><span class="wm" translate="no">Shhgone</span><span>{t("foot.copy")}</span></p>
      {#if demo}<p class="host" data-demo-host>{demo.hostNote}</p>{/if}
      <!-- « Version 1.0.1 » (numéro publié, demande du 4 décembre ; sans numéro, le commit court :
           « Version xxxxxxx ») mène à la section « Vérifier cette version » de la page Sécurité
           (spec §28.4 ; adresse « /verify », ouverte à cette section). -->
      <!-- Nom accessible : le texte visible d'abord (« Version 1.0.1 »), puis où mène le lien. -->
      <a
        class="num"
        data-build
        href={href("/verify")}
        aria-label="{t('foot.version', { v: SHOWN })}, {t('foot.verify')}"
        {...off}
        onclick={(e) => (busy ? e.preventDefault() : followLink(e, "/verify"))}>{t("foot.version", { v: SHOWN })}</a
      >
    </div>
  </div>
</footer>
{/if}

{#if tabs}<TabBar />{/if}

<LiveRegion />

<style>
  .wrap {
    width: 100%;
    /* Grands écrans : la largeur disponible sert (accueil et composeur), jusqu'à 1 520 px. */
    max-width: 1520px;
    margin-inline: auto;
    padding-inline: max(var(--sp-4), env(safe-area-inset-left)) max(var(--sp-4), env(safe-area-inset-right));
  }
  @media (min-width: 600px) {
    .wrap {
      padding-inline: max(var(--sp-5), env(safe-area-inset-left)) max(var(--sp-5), env(safe-area-inset-right));
    }
  }
  @media (min-width: 1024px) {
    .wrap {
      padding-inline: max(40px, env(safe-area-inset-left)) max(40px, env(safe-area-inset-right));
    }
  }

  .skip {
    position: absolute;
    inset-block-start: var(--sp-2);
    inset-inline-start: var(--sp-2);
    z-index: 100;
    padding: var(--sp-3) var(--sp-4);
    border-radius: var(--r-md);
    background: var(--surface-3);
    color: var(--text);
    transform: translateY(-200%);
  }
  .skip:focus-visible {
    transform: none;
  }

  /* Bandeau de démo collé en haut ; l'en-tête (.top) se colle juste dessous. */
  .banner-slot {
    position: sticky;
    inset-block-start: 0;
    z-index: 11;
    /* App installée (barre d'état translucide sur iOS) : rien sous l'encoche. */
    padding-top: env(safe-area-inset-top, 0px);
    background: var(--bg);
  }
  @media (max-height: 500px) and (orientation: landscape) {
    .banner-slot {
      position: static;
    }
  }

  .sentinel {
    position: absolute;
    inset-block-start: 0;
    height: 1px;
    width: 1px;
  }

  .top {
    position: sticky;
    inset-block-start: var(--banner-h, 0px);
    z-index: 10;
    padding-top: env(safe-area-inset-top, 0px);
    transition:
      background-color var(--dur-base) var(--ease-out),
      box-shadow var(--dur-base) var(--ease-out);
  }
  .banner-slot ~ .top {
    padding-top: 0;
  }
  /* Retours UI5 : sur téléphone, un peu d'air au-dessus du logo, en plus de la
     zone sûre (sur ordinateur, la barre de 64 px les centre déjà). */
  @media (max-width: 899px) {
    .top,
    .banner-slot ~ .top {
      padding-top: calc(env(safe-area-inset-top, 0px) + var(--sp-2));
    }
    .banner-slot ~ .top {
      padding-top: var(--sp-2);
    }
  }
  /* Pages du compte et entrée du salon (fond sombre continu) : la barre prenait la lueur bleue du
     haut de page et ressortait trop (retour du propriétaire, 1er décembre). Juste milieu : un
     voile du même sombre que la page, à 82 %, et un filet discret dessous. */
  :global(#app:has([data-panneaux], [data-salon-entree])) .top:not(.scrolled) {
    background: color-mix(in srgb, var(--bg-deep) 82%, transparent);
    box-shadow: 0 1px 0 rgb(var(--fg-rgb) / 0.04);
  }
  /* Verre mobile (§5.4) : le contenu défile dessous, le flou est donc justifié (K6). */
  .top.scrolled {
    background: var(--glass);
    -webkit-backdrop-filter: blur(20px) saturate(1.2);
    backdrop-filter: blur(20px) saturate(1.2);
    box-shadow: 0 1px 0 var(--hair);
  }
  /* Téléphone : le texte de la page se lisait encore sous le logo et
     sous « Retour » ; fond presque plein, le flou ne sert plus qu'au bord. */
  @media (max-width: 899px) {
    .top.scrolled {
      background: color-mix(in srgb, var(--bg) 96%, transparent);
    }
  }
  @supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
    .top.scrolled {
      background: var(--surface-1);
    }
  }
  @media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {
    .top.scrolled {
      background: var(--surface-1);
      -webkit-backdrop-filter: none;
      backdrop-filter: none;
      box-shadow: 0 1px 0 var(--line-strong);
    }
  }
  @media (max-height: 500px) and (orientation: landscape) {
    .top {
      position: static;
    }
  }

  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    min-height: 64px;
    gap: var(--sp-3);
  }

  .logo {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    color: var(--text);
    text-decoration: none;
    border-radius: var(--r-sm);
  }
  .logo[aria-disabled="true"] {
    cursor: not-allowed;
  }
  /* Ordinateur et tablette : l'écart entre le logo et la barre de navigation est porté par le
     logo ; si la barre passe à la ligne (TopNav, tablette), elle commence alors au bord, alignée
     sous le logo. */
  @media (min-width: 768px) {
    .logo {
      margin-inline-end: var(--sp-5);
    }
  }
  /* Page courte : le pied de page descend en bas de l'écran au lieu de laisser une bande vide
     dessous. */
  :global(#app) {
    display: flex;
    flex-direction: column;
    min-height: 100dvh;
  }
  main {
    flex: 1 0 auto;
    min-height: 60dvh;
    padding-block: var(--sp-5);
  }
  main:focus {
    outline: none;
  }
  /* Accueil : sa dernière section (la FAQ, plaque en relief) touche le pied de page ; sinon une
     bande du fond de page restait entre les deux, comme une couture ratée. */
  main:has(> :global(.home)) {
    padding-block-end: 0;
  }
  /* Pages du compte : le fond continu (.deux, Cadre.svelte) va de l'en-tête au pied, sans marge
     de page à compenser. Avant (9 décembre, point C) : marges négatives de 24 px contre 12 et
     32 px sur téléphone, d'où une bande de 8 px du fond de nuit, presque noire, entre le
     formulaire et le pied au défilement. Le fond remplit aussi toute la hauteur de <main>
     (flex 1) quand la page est courte. */
  main:has(:global([data-panneaux])) {
    display: flex;
    flex-direction: column;
    padding-block: 0;
  }
  main:has(> :global(.home)) + .foot,
  main:has(:global([data-panneaux])) + .foot,
  main:has(:global([data-salon-entree])) + .foot {
    margin-block-start: 0;
  }

  /* Pied de page : lueur discrète de la DA sous un filet supérieur lumineux (le
     grain de l'aurore passe dessous), marque à gauche au même bord intérieur que l'en-tête,
     colonnes hiérarchisées, liens JAMAIS soulignés : survol et focus par la couleur,
     anneau de focus au clavier. */
  /* Pied de page : bord droit, sans filet (ni coins arrondis ni
     filet menthe). */
  .foot {
    position: relative;
    /* Son propre fond seulement : le fond de la page
       (aurore, trame) ne se mélange plus à son papier peint ; la lueur et les pictos restent. */
    z-index: 1;
    isolation: isolate;
    margin-block-start: var(--sp-8);
    padding-block: var(--sp-6) calc(var(--sp-4) + env(safe-area-inset-bottom));
    background:
      radial-gradient(60% 120% at 12% 0%, rgb(var(--accent-rgb) / 0.07), transparent 70%),
      radial-gradient(50% 90% at 88% 100%, rgb(var(--accent-rgb) / 0.04), transparent 70%),
      linear-gradient(to bottom, rgb(var(--fg-rgb) / 0.025), color-mix(in srgb, var(--bg-deep) 55%, transparent))
      var(--bg);
    /* Bord haut net (filet neutre) : le pied commence par une ligne voulue, pas par une bande floue. */
    box-shadow: inset 0 1px 0 var(--hair);
  }
  /* Papier peint maison : petits pictos Shhgone répétés (cadenas, clé, fichier,
     onde, points de la Trame), fichier statique mis en cache (CSP : ni data: ni style inline),
     à très faible contraste et fondu vers le haut ; retiré en contraste renforcé ou forcé. */
  .foot::after {
    content: "";
    position: absolute;
    inset: 0;
    z-index: -1;
    pointer-events: none;
    background: url(../assets/motif.svg) 0 0 / 180px 180px repeat;
    opacity: 0.045;
    -webkit-mask-image: linear-gradient(to bottom, transparent, #000 45%);
    mask-image: linear-gradient(to bottom, transparent, #000 45%);
  }
  .foot-in {
    display: grid;
    grid-template-columns: minmax(14rem, 1.4fr) minmax(0, 2fr);
    gap: var(--sp-5) var(--sp-6);
  }
  .brand {
    display: grid;
    align-content: start;
    justify-items: start;
    gap: var(--sp-3);
  }
  .foot-logo {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    color: var(--text);
    border-radius: var(--r-sm);
  }
  .tag {
    margin: 0;
    max-width: 30ch;
    color: var(--text-2);
    font-size: var(--fs-small);
    line-height: var(--lh-small);
    text-wrap: pretty;
  }
  .cols {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--sp-5) var(--sp-6);
  }
  .cols.two {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  /* Titres de colonne (décision du propriétaire du 9 décembre) : plus gras et de la couleur du
     texte principal (les liens sont plus clairs et d'épaisseur normale), sans soulignement ni
     survol : jamais pris pour un lien. Casse de phrase gardée (audit du 25 novembre,
     labels-case.test.ts : pas de capitales espacées). */
  .ch {
    margin: 0 0 var(--sp-2);
    color: var(--text);
    font-size: var(--fs-small);
    font-weight: 750;
    line-height: 1.4;
  }
  .col ul {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .fl,
  .off {
    display: inline-flex;
    align-items: center;
    gap: var(--sp-2);
    min-height: 40px;
    color: var(--text-2);
    font-size: var(--fs-small);
  }
  .fl {
    position: relative;
    margin: 0;
    padding: 0;
    border: 0;
    background: none;
    font: inherit;
    font-size: var(--fs-small);
    text-align: start;
    text-decoration: none;
    cursor: pointer;
    transition:
      color var(--dur-fast) var(--ease-out),
      translate var(--dur-base) var(--ease-out);
  }
  /* Cible d'appui de 44 px : 40 px dessinés, 2 px de plus de chaque côté, invisibles. */
  .fl::after {
    content: "";
    position: absolute;
    inset: -2px 0;
  }
  .fl:hover,
  .fl:focus-visible {
    color: var(--text);
  }
  /* Page courante : couleur d'accent, sans trait. */
  .fl[aria-current="page"] {
    color: var(--accent-text);
  }
  @media (hover: hover) {
    .fl:hover {
      translate: 2px 0;
    }
  }
  /* Clavier : anneau net autour du lien (jamais de soulignement). */
  .fl:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
    border-radius: 6px;
    padding-inline: 4px;
    margin-inline: -4px;
  }
  .off {
    color: var(--text-3);
  }
  .soon {
    padding: 1px 8px;
    border-radius: var(--r-pill);
    background: var(--surface-2);
    color: var(--text-2);
    font-size: var(--fs-micro);
  }
  /* Envoi en cours : liens et réglages désactivés (raison lue par les lecteurs d'écran, et en bulle). */
  .foot [aria-disabled="true"] {
    color: var(--text-disabled);
    cursor: not-allowed;
  }
  .foot a[aria-disabled="true"] {
    pointer-events: none;
  }
  /* Bas du pied : plus bas, le nom à gauche plus gros que la version, à droite. */
  .base {
    grid-column: 1 / -1;
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--sp-1) var(--sp-4);
    /* Ligne au plus près du nom et de la version. */
    padding-block-start: var(--sp-2);
    border-block-start: 1px solid var(--hair);
    color: var(--text-3);
    font-size: var(--fs-micro);
  }
  .base p {
    margin: 0;
  }
  /* Version en bas à droite (D42-108, 8 décembre : à la place du lien de langue). */
  .base .num {
    margin-inline-start: auto;
  }
  /* Lien discret : cible d'appui de 44 px de haut dans le flux (TRANS-18, MOBILE-17 : la zone
     invisible seule ne comptait pas pour la mesure ni pour certains lecteurs tactiles). */
  .base .num {
    position: relative;
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    color: inherit;
    text-decoration: none;
    border-radius: 6px;
    transition: color var(--dur-fast) var(--ease-out);
  }
  .base .num::after {
    content: "";
    position: absolute;
    inset: -16px -4px;
  }
  .base .num:hover,
  .base .num:focus-visible {
    color: var(--text-2);
  }
  .base .num:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  .base .host {
    color: var(--text-2);
  }
  /* Version : discrète, plus petite que le nom. */
  .base [data-build] {
    font-size: 0.625rem;
    letter-spacing: 0.02em;
    opacity: 0.8;
  }
  .sig {
    display: inline-flex;
    align-items: baseline;
    gap: var(--sp-2);
  }
  .wm {
    color: var(--text-2);
    font-size: var(--fs-body);
    font-weight: 650;
  }
  /* Téléphone et tablette (retour du propriétaire, 2 décembre : les liens centrés deux par deux,
     avec un lien seul au milieu d'une ligne, faisaient désordonné) : comme sur ordinateur, des
     groupes titrés, alignés à gauche, la marque et sa phrase au-dessus. Tablette : les trois
     groupes côte à côte ; téléphone : deux colonnes (Confiance | Aide, puis Juridique sous
     Confiance), lues colonne par colonne dans l'ordre du code. Cibles d'appui de 44 px. */
  /* Téléphone (retour du propriétaire du 11 décembre) : pied resserré, liens en deux colonnes
     sans grands écarts, ligne du nom, du © et de la version au plus près du bas. */
  @media (max-width: 899px) {
    .foot {
      margin-block-start: var(--sp-6);
      padding-block: var(--sp-5) calc(var(--sp-2) + env(safe-area-inset-bottom));
    }
    .foot-in {
      grid-template-columns: minmax(0, 1fr);
      gap: var(--sp-4);
    }
    .base {
      padding-block-start: var(--sp-1);
    }
    .tag {
      max-width: 34ch;
    }
    .cols,
    .cols.two {
      gap: var(--sp-2) var(--sp-5);
    }
    /* Téléphone (retour du propriétaire du 12 décembre) : même logique que sur ordinateur, les
       trois colonnes côte à côte, liens de haut en bas par ordre alphabétique, libellés courts
       (CGV, GitHub…) pour tenir ; le logo et « Thème » sur une ligne ; la phrase de la
       marque (redite de l'accueil) retirée. */
    .brand {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--sp-3);
      margin-block-end: var(--sp-3);
    }
    .tag {
      display: none;
    }
    .cols:not(#_) {
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: var(--sp-2) var(--sp-3);
    }
    .cols:not(#_) > .col {
      grid-column: auto;
      display: grid;
      justify-items: center;
      text-align: center;
    }
    .cols:not(#_) > .col,
    .col ul {
      align-content: start;
      justify-items: center;
    }
    /* Bas du pied (retour du 12 décembre) : le nom tout à gauche, la version tout à droite,
       centrés en hauteur sur la ligne. */
    .base:not(#_) {
      align-items: center;
      justify-content: space-between;
    }
    .base .sig {
      align-items: center;
    }
    .fl,
    .off {
      min-height: 44px;
      font-size: var(--fs-small);
      line-height: 1.3;
    }
    .fl::after {
      inset: 0;
    }
  }
  /* Écran tactile large (iPad Pro, 1024 px et plus) : la même cible de 44 px qu'en dessous de
     900 px ; la souris garde les liens resserrés. */
  @media (pointer: coarse) {
    .fl,
    .off {
      min-height: 44px;
    }
  }
  /* Téléphone (9 décembre, colonnes dans l'ordre alphabétique : Aide, Confiance, Légal) : deux
     colonnes, la troisième sur toute la largeur (« Conditions d'utilisation et de vente » tient sur
     une ligne) ; sous 360 px, une seule colonne : rien de serré ni de coupé. */
  @media (max-width: 767px) {
    .cols {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--sp-4) var(--sp-4);
    }
    .cols:not(.two) > .col:nth-child(3) {
      grid-column: 1 / -1;
    }
  }
  @media (max-width: 359px) {
    .cols,
    .cols.two {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  /* Grand écran (1100 px et plus) : la marque à gauche ; les colonnes de liens groupées, à pas
     modéré, centrées dans la place qui reste (retour du propriétaire, 1er décembre : avant, elles
     s'étalaient jusqu'au bord droit et « Aide » touchait la fin du filet). Phrase de la marque
     plus grande. Téléphone et tablette : inchangés. */
  @media (min-width: 1100px) {
    .foot-in {
      grid-template-columns: max-content minmax(0, 1fr);
    }
    .cols,
    .cols.two {
      grid-template-columns: repeat(3, max-content);
      justify-content: center;
      column-gap: clamp(3rem, 6vw, 6.5rem);
    }
    .cols.two {
      grid-template-columns: repeat(2, max-content);
    }
    .tag {
      max-width: 30ch;
      font-size: 0.9375rem; /* 1,125 rem avant : phrase un peu réduite (demande du propriétaire, 1er décembre) */
      line-height: 1.55;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .fl {
      transition: none;
    }
    .fl:hover {
      translate: none;
    }
  }
  @media (prefers-contrast: more), (forced-colors: active) {
    .foot {
      background: none;
      border-block-start: 1px solid var(--line-strong);
    }
    .foot::after {
      display: none;
    }
  }

  .small {
    display: none;
  }
  /* ---------- Téléphone : en-tête d'écran natif ---------- */
  @media (max-width: 899px) {
    .bar {
      position: relative;
      flex-wrap: nowrap;
      min-height: 52px;
    }
    .small {
      display: none;
      position: absolute;
      inset-inline: 104px;
      margin: 0;
      overflow: hidden;
      font-size: var(--fs-body);
      font-weight: 620;
      text-align: center;
      text-overflow: ellipsis;
      white-space: nowrap;
      opacity: 0;
      transform: translateY(6px);
      transition:
        opacity 180ms var(--ease-out),
        transform 220ms var(--ease-out);
      pointer-events: none;
    }
    .small.on {
      opacity: 1;
      transform: none;
    }
    /* Téléphone seulement : la tablette a la barre du haut complète. */
    @media (max-width: 767px) {
      .small {
        display: block;
      }
    }
    .small.on ~ .logo {
      opacity: 0;
      pointer-events: none;
    }
    main {
      padding-block: var(--sp-3) var(--sp-6);
    }
  }
  /* Tablette (768 à 899 px) : la barre du haut complète peut passer sous le logo (TopNav). */
  @media (min-width: 768px) and (max-width: 899px) {
    .bar {
      flex-wrap: wrap;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .small {
      transition: none;
    }
  }
  @media (forced-colors: active) {
    .top.scrolled {
      background: Canvas;
    }
  }
  .ct {
    display: none;
  }
  @media (max-width: 767px) {
    .fl .lg {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
    .fl .ct {
      display: inline;
    }
  }
</style>
