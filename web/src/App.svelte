<script lang="ts">
  import { untrack } from "svelte";
  import { getDemo } from "./app/demo-hooks";
  import { inAppBrowser, isStandalone, isSupported } from "./app/env";
  import { guardFileDrop, reloadIfRestored } from "./app/lifecycle";
  import { scrubAddressBar } from "./app/link";
  import { href, LINK_ROUTES, moveToLinkPage, navigate, PAGE_ROUTES, router } from "./app/router.svelte";
  import { accountFlag } from "./app/account-flag.svelte";
  import { theme } from "./app/theme.svelte";
  import { applySeo } from "./app/seo";
  import { setScreenTitle } from "./app/title";
  import { getLang, t } from "./i18n/i18n.svelte";
  import Banner from "./ui/Banner.svelte";
  import { watchKeyboard } from "./app/viewport";
  import { watchOpenGrant } from "./session/open-grant";
  import { mesPartages, passerSansCompte } from "./storage/partages.svelte";
  import Partages from "./routes/Partages.svelte";
  import NotFound from "./routes/NotFound.svelte";
  import Offert from "./routes/Offert.svelte";
  import Achat from "./routes/Achat.svelte";
  import SendFlow from "./routes/SendFlow.svelte";
  import Unsupported from "./routes/Unsupported.svelte";
  import PageRedirect from "./pages/PageRedirect.svelte";
  import AppShell from "./ui/AppShell.svelte";
  import { chrome, takeGestureFromUrl } from "./app/chrome.svelte";
  import { tabBarVisible } from "./app/tabbar";
  // Pages du compte : seulement si __COMPTES__ (drapeau de construction,
  // faux par défaut et dans la démo). Sans lui, match() ne rend jamais ces routes et le greffon
  // shh-comptes remplace ce module par pages.off.ts : rien du compte dans le site (check-dist.mjs).
  import { Compte, Connexion, Inscription, Recuperation, Verrou, coffreRecule, sessionFermee, demandeAppareil, lireDemande, commanderOffre, connecte, connecteApresRestauration, pseudoCompte, photoCompte, offreCompte, rappelCle, ecouterAutresOnglets, rangerPassDansCompte, restaurer, seDeconnecter, supprime, verifierAuRetour, ecrireTheme, themeDuCompte, veillerVerrou, verrouVisible } from "./routes/compte/pages";
  // Écrans du salon : seulement si __SALONS__ (site avec compte, hors démo) ; sans lui,
  // le greffon shh-salons remplace ce module par pages.off.ts (aucun écran, aucun client).
  import { Messagerie, salonDeLaListe } from "./routes/salon/pages";

  // UI §9 : vérifié une fois, avant toute route. Sans ces capacités, aucune route ne démarre
  // (ni lecture du lien, ni requête).
  const supported = isSupported(globalThis);

  // Démo GitHub Pages seulement (UI §14.3) : bandeau permanent ; null en production.
  const demo = getDemo();
  // Geste choisi sur une page d'information (« /send?ajout=texte ») : rejoué par le composeur.
  takeGestureFromUrl();

  // Vrai pendant un envoi et sur « Lien prêt » (langue figée, dépôt de fichier ignoré).
  let sending = $state(false);
  // Vrai pendant le scellement seulement : menus et pied désactivés (sur « Lien prêt », ils
  // passent par la garde de sortie du routeur).
  let locked = $state(false);

  // Téléphone : barre d'onglets sur les écrans racine de l'expéditeur seulement (app/tabbar.ts),
  // avec __COMPTES__ et une session ouverte seulement.
  const connected = $derived(__COMPTES__ && connecte());
  // Rappel des 6 mois de la clé de récupération : sur les écrans d'accueil d'une personne
  // connectée seulement (jamais pendant un envoi ni sur « Lien prêt ») ; la page Compte le montre
  // dans sa section.
  // L'écran est lu d'abord : le rappel est ainsi recalculé à chaque changement d'écran (l'heure,
  // elle, n'est pas suivie par Svelte).
  const rappel = $derived.by(() => {
    const ecran = router.current.name;
    return __COMPTES__ && (ecran === "envois" || ecran === "salons") && rappelCle();
  });
  // Coffre plus ancien que celui déjà vu (décision du propriétaire du 6 décembre, n° 12) : dit sur
  // toutes les pages ; l'explication et « Se déconnecter » sont sur la page du compte.
  const recule = $derived(__COMPTES__ && coffreRecule() && router.current.name !== "compte" && router.current.name !== "connexion");
  // Session fermée par le serveur (campagne d'essais du 6 décembre, COMPTE-7 et 22) : dit aussi
  // hors de la page de connexion (au rechargement, la personne arrivait sur « Salons » sans un mot).
  // Nouvel appareil en attente (D42-119) : dit partout sauf sur la page Compte, qui montre la demande.
  const demande = $derived(__COMPTES__ && !recule && demandeAppareil() && router.current.name !== "compte");
  const fermee = $derived(__COMPTES__ && !recule && sessionFermee() && router.current.name !== "compte" && router.current.name !== "connexion");
  // Verrou d'ouverture (décision du propriétaire du 16 décembre) : écrans du compte seulement.
  const verrouille = $derived(__COMPTES__ && supported && verrouVisible(router.current.name, salonDeLaListe()));
  const tabs = $derived(tabBarVisible({ supported, route: router.current.name, sending, composing: chrome.composing, connected }));

  // « Tirer pour actualiser » (téléphone) bloqué seulement quand il ferait perdre la liste en
  // cours ou un envoi (base.css : no-pull).
  $effect(() => {
    document.documentElement.classList.toggle("no-pull", chrome.composing || sending);
    return () => document.documentElement.classList.remove("no-pull");
  });

  // UI §12.2 : une page restaurée du cache « page précédente » est rechargée.
  reloadIfRestored(window);

  /**
   * UI §12.1, spec §32 : l'ouverture et la gestion ont leur page, « /s » (s.html).
   * Une ouverture déverrouillée rechargée sous « / » y retourne (moveToLinkPage). Toute autre
   * route (accueil avec un « # », dont l'ancienne forme de lien refusée,
   * 404, hors base de démo) : un « # » non vide est retiré de l'adresse.
   */
  const inApp = () => inAppBrowser(navigator.userAgent, isStandalone(window)) !== null;
  function scrubHere(): void {
    // Chemin non nu (« //x », « \ ») : repli sur l'accueil plutôt que garder le « # ».
    if (!scrubAddressBar(history, location.pathname)) scrubAddressBar(history, href("/"));
  }

  function onRoute(): void {
    if (LINK_ROUTES.has(router.current.name)) {
      moveToLinkPage(location);
      return;
    }
    // Salon : la page lit elle-même le « #c… » (invitation) puis le retire de la barre ; de même
    // l'accès offert (« #<pass> », ui/OffersGift.svelte, lu et retiré dès son initialisation).
    if (router.current.name === "salon" || router.current.name === "offert") return;
    if (location.hash !== "" && !inApp()) scrubHere();
  }
  $effect(() => {
    void router.current;
    if (supported) untrack(onRoute);
  });
  // « # » collé dans la barre : un lien part vers « /s », tout autre « # » est retiré.
  function onHashChange() {
    if (supported && location.hash !== "") onRoute();
  }

  // UI §9.2.2 : hors de la page d'envoi, un fichier déposé ne fait jamais naviguer l'onglet. Sur
  // la page d'envoi, Home reçoit le dépôt (voile pleine page), sauf pendant un envoi.
  $effect(() => guardFileDrop(window, () => supported && router.current.name === "envoyer" && !sending));

  // Titre de l'onglet par route et par langue (scan UX B9) ; la page d'envoi (SendFlow) tient le sien.
  $effect(() => {
    void getLang();
    const name = router.current.name;
    if (!supported) setScreenTitle("unsupported");
    else if (name !== "envoyer") setScreenTitle(name);
    // Référencement : description, canonique et noindex par route (app/seo.ts).
    applySeo(supported ? name : "unsupported");
  });

  // UI §9 : clavier virtuel ouvert → classe kbd-open sur <html> (barres collées dans le flux).
  $effect(() => watchKeyboard(window, (open) => document.documentElement.classList.toggle("kbd-open", open)));
  // Entrée d'onglet (K_lien) effacée après 30 min sans activité, sur tous les écrans.
  $effect(() => watchOpenGrant(window));
  // Session toujours gardée (conception compte §9 ; D42-65) : la session gardée sur cet appareil est rouverte
  // au démarrage ; échue ou fermée ailleurs, elle est oubliée. Seulement avec __COMPTES__.
  // Listes « Partages » et « Salons » (D42-73) : la restauration dit si elles sont celles du compte ;
  // sans comptes (ou sans session lisible), elles vivent dans l'onglet, base durable effacée.
  if (__COMPTES__ && supported) {
    // Verrou d'ouverture (16 décembre) : ouverture de la session et temps passé en arrière-plan.
    veillerVerrou();
    restaurer().then(lireDemande, () => {
      if (mesPartages.mode === "attente") void passerSansCompte();
    });
    // Demande d'un nouvel appareil (D42-119) : relue toutes les 20 s tant que l'onglet est visible
    // (et au retour dans l'app, verifierAuRetour) ; pas de notification système sans Web Push (Q-F3).
    setInterval(() => document.visibilityState === "visible" && void lireDemande(), 20_000);
    // Déconnexion faite dans un autre onglet, session fermée ailleurs.
    ecouterAutresOnglets();
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") void verifierAuRetour();
    });
    window.addEventListener("online", () => void verifierAuRetour());
    // « Se déconnecter » du menu du pseudo (ligne du haut) : la coque
    // n'importe rien du compte, elle appelle ceci. On reste sur la page (la page Compte montre
    // alors la connexion).
    accountFlag.logout = seDeconnecter;
    // Thème clair ou sombre (UI §3.4) : choix gardé dans les réglages chiffrés du profil.
    theme.lireCompte = themeDuCompte;
    theme.ecrire = ecrireTheme;
    // Menu du compte de la barre du haut : libellé = pseudo du profil (demande du 4 décembre).
    $effect(() => void (accountFlag.pseudo = pseudoCompte()));
    // Avatar et badge de l'offre à côté du pseudo (retour du propriétaire du 10 décembre).
    $effect(() => {
      accountFlag.photo = photoCompte();
      if (accountFlag.pseudo) void offreCompte().then((o) => void (accountFlag.offre = o), () => undefined);
    });
  } else void passerSansCompte();
</script>

<svelte:window onhashchange={onHashChange} />

{#snippet appBanner()}
  {#if demo}<demo.Banner />{/if}
  {#if recule}<div data-coffre-recule-app><Banner kind="danger" action={{ label: t("account.reminder.go"), onpress: () => navigate("/account") }}>{t("account.err.recule.court")}</Banner></div>{/if}
  {#if fermee}<div data-session-fermee-app><Banner kind="info" action={{ label: t("account.login.title"), onpress: () => navigate("/account/sign-in") }}>{t("account.session.closed")}</Banner></div>{/if}
  {#if demande}<div data-demande-appareil-app><Banner kind="danger" action={{ label: t("account.device.request.go"), onpress: () => navigate("/account") }}>{t("account.device.request.banner")}</Banner></div>{/if}
  {#if rappel && !recule}<div data-rappel-cle-app><Banner kind="info" action={{ label: t("account.reminder.go"), onpress: () => navigate("/account") }}>{t("account.reminder.banner")}</Banner></div>{/if}
{/snippet}

<!-- Pied de page sur toutes les pages ; pendant le scellement, ses liens et
     réglages sont désactivés (busy). Ordinateur : le composeur tient dans l'écran, le pied dessous. -->
<AppShell banner={demo || rappel || recule || fermee || demande ? appBanner : undefined} busy={locked} {tabs}>
  {#if !supported}
    <Unsupported />
  {:else if router.current.name === "notfound"}
    <NotFound />
  {:else if router.current.name === "envoyer"}
    <!-- Page d'envoi « /send » : composeur, même vide (UI §9.2 ; retours DROP). -->
    <SendFlow onbusy={(b) => (sending = b)} onlock={(l) => (locked = l)} />
  {:else if LINK_ROUTES.has(router.current.name)}
    <!-- Ouverture rechargée sous « / » : la page part vers « /s » (onRoute), rien n'est affiché ici. -->
  {:else if router.current.name === "envois"}
    <Partages />
  {:else if router.current.name === "salons" || router.current.name === "salon" || router.current.name === "salonnouveau"}
    <!-- Salons (28 novembre ; messagerie, conception du 9 décembre, §1) : seulement avec __SALONS__
         (match() ne rend pas ces routes sans). Une seule branche pour la liste, un salon et la
         création, avec ou sans compte : passer de l'un à l'autre garde la liste montée, et la session
         du compte restaurée après le chargement ne remonte pas le salon (le lien n'est lu qu'une
         fois). Sans compte, un salon s'ouvre seul, sans liste (Messagerie.svelte). -->
    <Messagerie ecran={router.current.name} connecte={connected} />
  {:else if router.current.name === "inscription"}
    <Inscription />
  {:else if router.current.name === "recuperation"}
    <Recuperation />
  {:else if router.current.name === "compte" && (connected || (__COMPTES__ && supprime()))}
    <!-- Compte (profil et paramètres réunis) : avec une session ouverte seulement (et l'écran de
         fin d'une suppression faite ici, alors que la session n'existe plus). -->
    <Compte />
  {:else if router.current.name === "connexion" || router.current.name === "compte"}
    <!-- /account sans session : la connexion (conception §12.4) ; la page de connexion
         avec session : la même page dit « connecté ». -->
    <Connexion />
  {:else if router.current.name === "achat"}
    <!-- Achat d'une offre payante (D42-65 : compte exigé) : seulement avec __COMPTES__. -->
    <Achat compte={{ connecte, commander: commanderOffre }} {connecteApresRestauration} />
  {:else if router.current.name === "offert"}
    <Offert compte={__COMPTES__ ? { connecte, ranger: rangerPassDansCompte } : undefined} />
  {:else if PAGE_ROUTES.has(router.current.name) || router.current.name === "home"}
    <!-- Pages d'information et accueil : leur propre fichier HTML (pages séparées). Le serveur
         le sert déjà à cette adresse ; si ce script arrive quand même ici (ancien serveur), il
         recharge l'adresse pour obtenir ce fichier, une fois. -->
    <PageRedirect />
  {/if}
</AppShell>
{#if verrouille}<Verrou />{/if}
