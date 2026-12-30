<script lang="ts">
  import { isSupported } from "./app/env";
  import { reloadIfRestored } from "./app/lifecycle";
  import { retirerDiese } from "./app/link";
  import { navigate, router } from "./app/router.svelte";
  import { accountFlag } from "./app/account-flag.svelte";
  import { theme } from "./app/theme.svelte";
  import { applySeo } from "./app/seo";
  import { setScreenTitle } from "./app/title";
  import { getLang, t } from "./i18n/i18n.svelte";
  import Banner from "./ui/Banner.svelte";
  import { watchKeyboard } from "./app/viewport";
  import Arrete from "./routes/Arrete.svelte";
  import NotFound from "./routes/NotFound.svelte";
  import Unsupported from "./routes/Unsupported.svelte";
  import PageRedirect from "./pages/PageRedirect.svelte";
  import AppShell from "./ui/AppShell.svelte";
  import { Compte, Connexion, Recuperation, coffreRecule, sessionFermee, demandeAppareil, lireDemande, connecte, pseudoCompte, photoCompte, rappelCle, ecouterAutresOnglets, restaurer, seDeconnecter, supprime, verifierAuRetour, ecrireTheme, themeDuCompte } from "./routes/compte/pages";

  // UI §9 : vérifié une fois, avant toute route. Sans ces capacités, aucune route ne démarre.
  const supported = isSupported(globalThis);

  const ecran = $derived(router.current.name);
  const surCompte = $derived(ecran === "compte" || ecran === "connexion");
  // Coffre plus ancien que celui déjà vu (décision du propriétaire du 6 décembre, n° 12),
  // nouvel appareil en attente (D42-119), session fermée par le serveur, rappel des 6 mois de la clé :
  // dits hors de la page Compte, qui les explique.
  const recule = $derived(!surCompte && coffreRecule());
  const demande = $derived(!recule && ecran !== "compte" && demandeAppareil());
  const fermee = $derived(!recule && !surCompte && sessionFermee());
  const rappel = $derived(!recule && !surCompte && rappelCle());

  // UI §12.2 : une page restaurée du cache « page précédente » est rechargée.
  reloadIfRestored(window);

  // Titre de l'onglet par route et par langue ; description, canonique et noindex (app/seo.ts).
  $effect(() => {
    void getLang();
    const nom = supported ? ecran : "unsupported";
    setScreenTitle(nom);
    applySeo(nom);
  });

  // UI §9 : clavier virtuel ouvert → le champ actif au centre.
  $effect(() => watchKeyboard(window));

  // Session toujours gardée (conception compte §9 ; D42-65) : rouverte au démarrage ; échue ou
  // fermée ailleurs, elle est oubliée.
  if (supported) {
    void restaurer().then(lireDemande, () => undefined);
    // Demande d'un nouvel appareil (D42-119) : relue toutes les 20 s tant que l'onglet est visible.
    setInterval(() => document.visibilityState === "visible" && void lireDemande(), 20_000);
    // Déconnexion faite dans un autre onglet, session fermée ailleurs.
    ecouterAutresOnglets();
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") void verifierAuRetour();
    });
    window.addEventListener("online", () => void verifierAuRetour());
    // La coque n'importe rien du compte : elle passe par accountFlag.
    accountFlag.logout = seDeconnecter;
    $effect(() => {
      accountFlag.pseudo = pseudoCompte();
      accountFlag.photo = photoCompte();
    });
    // Thème clair ou sombre (UI §3.4) : choix gardé dans les réglages chiffrés du profil.
    theme.lireCompte = themeDuCompte;
    theme.ecrire = ecrireTheme;
  }
</script>

<svelte:window onhashchange={retirerDiese} />

{#snippet bandeaux()}
  {#if recule}<div data-coffre-recule-app><Banner kind="danger" action={{ label: t("account.reminder.go"), onpress: () => navigate("/account") }}>{t("account.err.recule.court")}</Banner></div>{/if}
  {#if fermee}<div data-session-fermee-app><Banner kind="info" action={{ label: t("account.login.title"), onpress: () => navigate("/account/sign-in") }}>{t("account.session.closed")}</Banner></div>{/if}
  {#if demande}<div data-demande-appareil-app><Banner kind="danger" action={{ label: t("account.device.request.go"), onpress: () => navigate("/account") }}>{t("account.device.request.banner")}</Banner></div>{/if}
  {#if rappel}<div data-rappel-cle-app><Banner kind="info" action={{ label: t("account.reminder.go"), onpress: () => navigate("/account") }}>{t("account.reminder.banner")}</Banner></div>{/if}
{/snippet}

<AppShell banner={recule || fermee || demande || rappel ? bandeaux : undefined}>
  {#if !supported}
    <Unsupported />
  {:else if ecran === "notfound"}
    <NotFound />
  {:else if ecran === "arrete"}
    <Arrete />
  {:else if ecran === "recuperation"}
    <Recuperation />
  {:else if ecran === "compte" && (connecte() || supprime())}
    <!-- Avec une session ouverte seulement (et l'écran de fin d'une suppression faite ici). -->
    <Compte />
  {:else if surCompte}
    <!-- /account sans session : la connexion ; la page de connexion avec session dit « connecté ». -->
    <Connexion />
  {:else}
    <!-- Pages d'information et accueil : leur propre fichier HTML. Le serveur le sert déjà à cette
         adresse ; si ce script arrive quand même ici, il recharge pour obtenir ce fichier, une fois. -->
    <PageRedirect />
  {/if}
</AppShell>
