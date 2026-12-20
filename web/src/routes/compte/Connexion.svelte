<script lang="ts">
  // Connexion (/account/sign-in, et /account ou /account/profile sans session ; conception du compte
  // par passkey §3.2, §3.3, §5.3, §5.5). Page montée seulement si __COMPTES__ (App.svelte).
  // « Se connecter avec une passkey » : la cérémonie est chargée à l'ouverture de la page, le clic
  // appelle navigator.credentials.get sans requête avant (Safari). La passkey connecte le compte ;
  // si elle n'ouvre pas les données sur cet appareil (pas de PRF, ou sortie PRF différente) et que
  // l'appareil n'en garde aucune clé, la clé de récupération est demandée UNE fois, avec la raison
  // (jamais de repli silencieux) ; l'enveloppe de la passkey est alors réparée.
  // Compte banni : effacé au bannissement (D42-60) ; sa passkey reçoit « banni » après vérification
  // de sa signature (D42-61) : message clair (account.err.banni, erreurs.ts).
  // Sur ordinateur (décision du 25 novembre, conception §18) : le téléphone d'abord (QR du
  // navigateur, parcours « hybride »), puis « Utiliser une passkey de cet ordinateur » (« local »).
  // Le chemin qui a marché la dernière fois sur cet ordinateur (lu sur l'appareil, jamais envoyé ;
  // décision du 26 novembre, conception §19) est proposé d'abord, l'autre reste en second.
  // Depuis D42-59 (2 décembre), aucune passkey n'est plus créée sur l'ordinateur : « cet
  // ordinateur » ne sert plus qu'aux passkeys d'ordinateur déjà existantes (ou synchronisées sur
  // cet ordinateur), qui restent utilisables.
  // Anti-robot (décision du 26 novembre) : la preuve est calculée en tâche de fond dès l'ouverture
  // de la page (preparerPreuve) et ne part qu'avec connexion/fin, APRÈS la cérémonie ; rien ne
  // s'intercale entre le clic et navigator.credentials.get. Invisible, sauf si le calcul n'est
  // pas fini quand la passkey a répondu : « Vérification en cours… » (annoncé).
  import { tick, untrack } from "svelte";
  import { account, annulerCle, cleRequise, estMobile, ouvrirAvecCle, passkeysDisponibles, preparerConnexion, seConnecter, type Parcours, type ParcoursRetenu, type Preuve } from "../../account/session.svelte";
  import { apresConnexion, arrivee, avecSuite, followLink, href, navigate, pagePrecedente, suite } from "../../app/router.svelte";
  import { t } from "../../i18n/i18n.svelte";
  import { announce } from "../../ui/announce";
  import Banner from "../../ui/Banner.svelte";
  import Button from "../../ui/Button.svelte";
  import Coche from "../../ui/Coche.svelte";
  import { KeyRound, User } from "../../ui/Icon";
  import TextField from "../../ui/TextField.svelte";
  import CarteMessage from "../../ui/CarteMessage.svelte";
  import Cadre from "./Cadre.svelte";
  import AttenteAccord from "./AttenteAccord.svelte";
  import CoffreRecule from "./CoffreRecule.svelte";
  import IndiceQr from "./IndiceQr.svelte";
  import NoteDemo from "./NoteDemo.svelte";
  import { annulee, erreur } from "./erreurs";
  import { obtenirPreuve, preparerPreuve, preuvePrete } from "./preuve";

  // Seul paramètre lu dans l'adresse : « ?next=room » ou l'offre à acheter (suite(), router.svelte.ts).
  const apres = suite(location.search);
  const dispo = passkeysDisponibles();
  const mobile = estMobile();
  /** Sur ordinateur : le chemin proposé d'abord (téléphone par QR, sauf si « cet ordinateur » a marché la dernière fois). */
  // Sur ordinateur, toujours par le téléphone (QR) : plus de choix « passkey de cet ordinateur »
  // (décision du propriétaire du 2 décembre ; le navigateur propose quand même une passkey
  // synchronisée sur l'ordinateur s'il en a une).
  const prefere: ParcoursRetenu = "hybride";

  // « attente » : nouvel appareil, accord de l'appareil habituel attendu (D42-119).
  let vue = $state<"form" | "cle" | "attente" | "connecte">("form");
  /**
   * Après la connexion (4 décembre) : la page d'où l'on venait, sinon les Discussions (arrivee()),
   * ou la suite demandée : salon à créer, offre à acheter. « Se connecter » remplacé dans
   * l'historique : le Retour ne ramène pas sur une connexion déjà faite.
   */
  const destination = () => apresConnexion(apres, pagePrecedente() ?? arrivee());
  /** Coche et « Connexion réussie » le temps de les lire (1,5 s), puis la page d'avant. */
  const REUSSITE_MS = 1500;
  let minuteur: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => clearTimeout(minuteur));
  let cle = $state("");
  let errCle = $state("");
  let bandeau = $state<{ kind: "info" | "danger"; texte: string } | null>(null);
  let envoi = $state(false);
  /** La preuve anti-robot n'était pas finie au moment de partir : « Vérification en cours… ». */
  let attente = $state(false);
  let elCle: HTMLInputElement | undefined = $state();

  // Cérémonie chargée d'avance, rechargée avant son échéance (5 min au serveur).
  function preparer() {
    if (account.etat === "ouvert") return;
    preparerPreuve(); // aussi sans passkey : la clé de récupération en a besoin
    if (dispo) preparerConnexion().catch(() => undefined); // échec : rechargée au clic
  }
  $effect(() =>
    untrack(() => {
      preparer();
      const m = setInterval(preparer, 240_000);
      // Preuve gardée fraîche (un défi vit 2 min) : jamais d'attente au clic.
      const p = setInterval(() => account.etat !== "ouvert" && preparerPreuve(), 30_000);
      return () => {
        clearInterval(m);
        clearInterval(p);
        // Page quittée pendant que la clé de récupération est demandée : la session ouverte par la
        // passkey (qui n'ouvre pas les données ici) est fermée au serveur.
        if (cleRequise()) void annulerCle();
      };
    }),
  );

  // Session toujours gardée sur l'appareil (D42-65) : rouverte au démarrage (App.svelte,
  // restaurer()). Page ouverte déjà connecté : redirection directe, sans carte (4 décembre).
  $effect(() => {
    if (account.etat === "ouvert" && vue === "form" && !envoi) untrack(() => navigate(destination(), { replace: true }));
  });

  const versInscription = avecSuite("/account/sign-up", apres);
  const versCle = avecSuite("/account/recovery", apres);

  async function ouvert() {
    cle = "";
    vue = "connecte";
    announce(t("account.login.success"));
    clearTimeout(minuteur);
    // Clé gardée ici (phrase de plus à lire) : un peu plus longtemps.
    minuteur = setTimeout(() => navigate(destination(), { replace: true }), account.cleLocale ? 4000 : REUSSITE_MS);
  }

  /** Preuve demandée après la cérémonie (connexion/fin) ou après le contrôle local de la clé (recup). */
  async function preuve(): Promise<Preuve> {
    attente = !preuvePrete();
    try {
      return await obtenirPreuve();
    } finally {
      attente = false;
      preparerPreuve(); // la suivante (nouvel essai, clé de récupération demandée)
    }
  }

  // Le geste : aucune requête avant navigator.credentials.get.
  async function connecter(parcours: Parcours = mobile ? "defaut" : prefere) {
    if (envoi) return;
    bandeau = null;
    envoi = true;
    try {
      const r = await seConnecter(parcours, preuve);
      if (r === "attente") vue = "attente";
      else await conclure(r);
    } catch (e) {
      if (!annulee(e)) bandeau = { kind: "danger", texte: erreur(e, "connexion").texte };
      preparer();
    } finally {
      envoi = false;
    }
  }

  async function conclure(r: "ouvert" | "cle_requise" | "recup") {
    if (r === "cle_requise") {
      vue = "cle";
      announce(t("account.fallback.body"));
      await tick();
      elCle?.focus();
    } else await ouvert();
  }

  async function ouvrir() {
    errCle = "";
    bandeau = null;
    envoi = true;
    try {
      await ouvrirAvecCle(cle, preuve);
      await ouvert();
    } catch (e) {
      const x = erreur(e, "cle", cle);
      if (x.champ === "cle") {
        errCle = x.texte;
        await tick();
        elCle?.focus();
      } else bandeau = { kind: "danger", texte: x.texte };
    } finally {
      envoi = false;
    }
  }

  async function annuler() {
    await annulerCle();
    cle = "";
    vue = "form";
    preparer();
  }

</script>

{#if vue === "connecte"}
  <!-- Connexion réussie (4 décembre) : carte de message commune (point 24), sans la scène de
       gauche ni « Continuer » ; annoncée par ouvert(). -->
  <CarteMessage data-connecte titre={t("account.login.success")} annonce={false}>
    {#snippet visuel()}<Coche />{/snippet}
    {#if account.cleLocale}<p data-cle-locale>{t("account.localKey")}</p>{/if}
  </CarteMessage>
{:else}
<Cadre forme="panneaux" titre={vue === "attente" ? t("account.device.wait.title") : t("account.login.title")}>
  <p class="sr-only" role="status" data-attente-preuve>{attente ? t("account.robot.wait") : ""}</p>
  {#if bandeau && !(account.erreur === "coffre_recule" && bandeau.texte === t("account.err.recule"))}<Banner kind={bandeau.kind}>{bandeau.texte}</Banner>{/if}
  <CoffreRecule />
  {#if account.sessionFermee && account.etat !== "ouvert"}<div data-session-fermee><Banner kind="info">{t("account.session.closed")}</Banner></div>{/if}
  {#if account.erreur === "coffre_illisible" && bandeau?.texte !== t("account.err.coffre")}<Banner kind="danger">{t("account.err.coffre")}</Banner>{/if}

  {#if vue === "attente"}
    <AttenteAccord onfin={(r) => void conclure(r)} onerreur={(x) => ((bandeau = { kind: "danger", texte: x }), (vue = "form"), preparer())} onannuler={() => ((vue = "form"), preparer())} />
  {:else if vue === "cle"}
    <p class="note info-note" data-repli>{t("account.fallback.body")}</p>
    <form novalidate onsubmit={(e) => e.preventDefault()}>
      <TextField label={t("account.key.field")} hint={t("account.key.field.hint")} autocomplete="off" autocapitalize="characters" spellcheck="false" error={errCle || undefined} bind:value={cle} bind:el={elCle} oninput={() => (errCle = "")} />
      <Button type="submit" busy={attente} onpress={ouvrir}>{attente ? t("account.robot.wait") : envoi ? t("account.verifying") : t("account.key.open")}</Button>
    </form>
    <div class="actions"><Button variant="ghost" onpress={annuler}>{t("common.cancel")}</Button></div>
  {:else if !dispo}
    <p class="note" data-sans-passkey>{t("account.nopasskey")}</p>
    <ul class="liens"><li><a href={href(versCle)} onclick={(e) => followLink(e, versCle)}>{t("account.login.key")}</a></li></ul>
  {:else}
    <!-- Les deux autres chemins en boutons secondaires, après un séparateur « ou ». La session
         est toujours gardée sur l'appareil (D42-65 : plus de case « Rester connecté »). -->
    <form novalidate class="connexion" onsubmit={(e) => e.preventDefault()}>
      {#if !mobile}<IndiceQr />{/if}
      <Button type="submit" busy={attente} onpress={() => connecter()}>{attente ? t("account.robot.wait") : envoi ? t("account.verifying") : mobile ? t("account.login.passkey") : t("account.login.phone")}</Button>
      <NoteDemo />
    </form>
    <p class="ou" aria-hidden="true"><span>{t("account.login.or")}</span></p>
    <ul class="autres">
      <li><a class="autre" href={href(versCle)} onclick={(e) => followLink(e, versCle)} data-cle><KeyRound size={18} strokeWidth={2} aria-hidden="true" />{t("account.login.key")}</a></li>
      <li><a class="autre" href={href(versInscription)} onclick={(e) => followLink(e, versInscription)} data-create><User size={18} strokeWidth={2} aria-hidden="true" />{t("account.login.create")}</a></li>
    </ul>
  {/if}
</Cadre>
{/if}

<style>
  .connexion {
    gap: var(--sp-3);
  }
  /* Séparateur « ou » et boutons secondaires (.ou, .autres, .autre) : Cadre.svelte. */
</style>
