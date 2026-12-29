<script lang="ts">
  // Inscription (/account/sign-up ; conception du compte par passkey §3.1, §5.2). Page montée
  // seulement si __COMPTES__ (App.svelte).
  // 1. Pseudo (vérifié pendant la saisie : règles à cocher et petit carré dans le champ, rond,
  //    coche ou croix ; la raison d'un refus sous le champ ; réservé à l'étape) ;
  //    la preuve anti-robot et inscription/debut partent dès l'ouverture : le clic sur « Créer
  //    avec une passkey » appelle navigator.credentials.create sans aucune requête avant (Safari).
  //    Anti-robot invisible (décision du 26 novembre) : le bouton garde son texte ; un clic avant la
  //    fin du calcul ne lance rien et dit « Vérification en cours… », puis « Vérification terminée »
  //    (annoncé) : un deuxième clic lance la cérémonie (jamais d'attente entre un clic et la feuille).
  //    La création vaut acceptation des conditions (phrase sous le bouton).
  // 2. (seulement si le gestionnaire annonce PRF sans l'avoir rendu) deuxième confirmation.
  // 3. Clé de récupération : « Copier », « Télécharger (.txt) », « Je l'ai notée » ; rien n'est envoyé.
  // 4. Un groupe de la clé à retaper, « Terminer » : inscription/fin ; le compte n'existe qu'ici.
  // Annuler la feuille de passkey n'affiche rien et ne crée rien. Page quittée après la création
  // de la passkey sans « Terminer » : le gestionnaire est prié de l'oublier (signalUnknownCredential).
  // Sur ordinateur (décision du 25 novembre, conception §19 ; D42-59, 2 décembre) : la passkey est
  // TOUJOURS créée sur le téléphone (QR du navigateur, parcours « hybride » : indice `hybrid` et
  // attachement `cross-platform`) ; plus de choix « Créer avec cet ordinateur », et le chemin
  // retenu sur l'appareil ne change rien ici (il ne sert qu'à la connexion). Si le navigateur a
  // quand même gardé la passkey sur l'ordinateur, « Ajouter mon téléphone » est proposé à la fin
  // (ajout de passkey standard, aucun transfert de clé). Téléphone et tablette : inchangé.
  import { tick, untrack } from "svelte";
  import { creationsFermees, texteBandeau } from "../../maintenance/etat.svelte";
  import { groupeAVerifier, abandonnerAjout, abandonnerInscription, account, ajouterPasskey, estMobile, cleAffichee, creerPasskey, deuxiemeGeste, deuxiemeGesteAjout, inscriptionIncertaine, inscriptionPrete, passkeyCreee, passkeysDisponibles, preparerAjout, preparerInscription, pseudoInviteRetenu, pseudoLibre, terminerInscription, verifierSaisie } from "../../account/session.svelte";
  import { apresConnexion, arrivee, avecSuite, followLink, href, leaveGuard, navigate, pagePrecedente, suite } from "../../app/router.svelte";
  import { getDemo } from "../../app/demo-hooks";
  import { guardUnload } from "../../app/lifecycle";
  import { getLang, t } from "../../i18n/i18n.svelte";
  import { announce } from "../../ui/announce";
  import Banner from "../../ui/Banner.svelte";
  import Button from "../../ui/Button.svelte";
  import { User } from "../../ui/Icon";
  import PseudoField from "../../ui/PseudoField.svelte";
  import CarteMessage from "../../ui/CarteMessage.svelte";
  import Coche from "../../ui/Coche.svelte";
  import Cadre from "./Cadre.svelte";
  import NoteDemo from "./NoteDemo.svelte";
  import CleRecup from "./CleRecup.svelte";
  import DejaConnecte from "./DejaConnecte.svelte";
  import IndiceQr from "./IndiceQr.svelte";
  import { annulee, codeDe, erreur } from "./erreurs";
  import { obtenirPreuve } from "./preuve";
  import VerifCle from "./VerifCle.svelte";

  // Seul paramètre lu dans l'adresse : « ?next=room » ou l'offre à acheter (suite(), router.svelte.ts).
  const apres = suite(location.search);
  const dispo = passkeysDisponibles();
  const mobile = estMobile();
  /** Où est la passkey créée (lu sur l'appareil) : sert à proposer « Ajouter mon téléphone ». */
  let ou = $state<"telephone" | "ici">("ici");
  /** « Ajouter mon téléphone » après la création : non proposé, proposé, deuxième geste, fait (avec ou sans PRF). */
  let tel = $state<"non" | "propose" | "second" | "ajoute" | "sans_prf">("non");

  let etape = $state<"saisie" | "second" | "cle" | "verif" | "fini" | "echec">("saisie");
  let pseudo = $state(pseudoInviteRetenu() ?? "");
  let errPseudo = $state("");
  /** Dernier état du champ (ui/PseudoField.svelte) : « libre », « pris », « verif », code pseudo_*… */
  let statutPseudo = $state("");
  /** Changé quand l'étape devient prête : le champ revérifie la disponibilité. */
  let relance = $state(0);
  let bandeau = $state("");
  let pret = $state(false);
  /** Clic avant la fin de la préparation (preuve anti-robot, inscription/debut) : « Vérification en cours… ». */
  let attentePreuve = $state(false);
  /**
   * Limite des comptes créés depuis cette connexion (campagne d'essais du 6 décembre, COMPTE-13) :
   * le formulaire, qui ne pourrait pas aboutir, laisse la place au bandeau seul (délai du
   * Retry-After du serveur, tel quel) ; la préparation n'est réessayée qu'une fois ce délai passé
   * (avant le 16 décembre : toutes les 15 s, preuve anti-robot comprise, pour rien).
   */
  let limite = $state(false);
  /** Heure (Date.now()) avant laquelle la préparation n'est pas réessayée. */
  let reprise = 0;
  /** Clé copiée ou téléchargée (CleRecup) : gardé ici, « Revoir la clé » ne le perd pas. */
  let cleSauvee = $state(false);
  let texte = $state("");
  let orpheline = $state(false);
  let incertaine = $state(false);
  let pseudoCree = $state("");
  /** Groupe à retaper, tiré une fois par clé (COMPTE-19). */
  const groupe = $derived(texte ? groupeAVerifier() : undefined);
  let elPseudo: HTMLInputElement | undefined = $state();

  // Cérémonie chargée d'avance, rechargée sans bruit avant son échéance (5 min au serveur).
  let minuterie: ReturnType<typeof setInterval> | undefined;
  let enPreparation = false;
  async function preparer() {
    if (enPreparation || etape !== "saisie" || connecte) return;
    enPreparation = true;
    try {
      await preparerInscription(await obtenirPreuve());
      pret = true;
      bandeau = "";
      limite = false;
      if (attentePreuve) {
        attentePreuve = false;
        announce(t("account.robot.ready"));
      }
      if (pseudo) relance++; // l'étape existe : la disponibilité peut être vérifiée
    } catch (e) {
      attentePreuve = false;
      bandeau = erreur(e, "inscription").texte;
      limite = codeDe(e) === "limit" || codeDe(e) === "limite";
      if (limite) reprise = Date.now() + ((e as { retryAfterS?: number }).retryAfterS ?? 60) * 1000;
    } finally {
      enPreparation = false;
    }
  }
  const connecte = $derived(account.etat === "ouvert");
  $effect(() => {
    if (dispo && !connecte) untrack(() => void preparer());
  });
  /** Passkey créée, compte pas encore enregistré. */
  const enCours = $derived(etape === "second" || etape === "cle" || etape === "verif");
  $effect(() => {
    if (!enCours) return;
    const garde = untrack(() => leaveGuard?.arm({ confirm: () => window.confirm(t("leave.signup")), onleave: () => undefined }));
    const fermeture = guardUnload(() => true);
    return () => (garde?.(), fermeture());
  });
  $effect(() =>
    untrack(() => {
      if (!dispo) return;
      minuterie = setInterval(() => {
        if (etape === "saisie" && !inscriptionPrete() && Date.now() >= reprise) {
          pret = false;
          void preparer();
        }
      }, 15_000);
      return () => {
        clearInterval(minuterie);
        // Le gestionnaire oublie la passkey (R11).
        if (enCours) void abandonnerInscription();
        void abandonnerAjout();
      };
    }),
  );

  // Disponibilité du pseudo pendant la frappe (ui/PseudoField.svelte : règles à cocher, petit carré
  // dans le champ ; 400 ms après la dernière touche) : règle du moteur sur l'appareil, puis le
  // serveur une fois l'étape prête ; avant, rien n'est affirmé (« plus_tard »).
  async function verifier(v: string): Promise<string> {
    const r = await verifierSaisie({ pseudo: v });
    if (r.pseudo) return r.pseudo;
    if (!inscriptionPrete()) return "plus_tard";
    try {
      return (await pseudoLibre(v)) ? "libre" : "pris";
    } catch {
      return "erreur"; // vérification indisponible (réseau) : redite au clic par le serveur
    }
  }

  async function focusPseudo() {
    await tick();
    elPseudo?.focus();
  }

  // Le geste : aucune requête avant navigator.credentials.create. Ordinateur : toujours le
  // téléphone (« hybride ») ; téléphone ou tablette : la passkey de l'appareil (« defaut »).
  let enCreation = false;
  async function creer() {
    if (enCreation) return;
    // Pas encore prête : rien n'est lancé (une cérémonie après une attente serait refusée par Safari).
    if (!pret || !inscriptionPrete()) {
      attentePreuve = true;
      pret = false;
      void preparer(); // sans effet si elle est déjà en cours
      return;
    }
    bandeau = "";
    // Pseudo vide : le curseur va au champ, sans le mettre en rouge (retour du propriétaire, 1er
    // décembre) ; la liste des règles, juste dessous, dit ce qu'il faut.
    if (pseudo.trim() === "") return focusPseudo();
    // Pseudo déjà refusé à l'écran (règle non tenue, pris, réservé) : rien n'est lancé.
    if (statutPseudo === "pris" || statutPseudo === "regles" || statutPseudo.startsWith("pseudo_")) return focusPseudo();
    enCreation = true;
    try {
      const r = await creerPasskey(pseudo, getLang(), mobile ? "defaut" : "hybride");
      ou = mobile ? "ici" : passkeyCreee();
      texte = cleAffichee();
      cleSauvee = false;
      pseudoCree = pseudo;
      etape = r === "second" ? "second" : "cle";
    } catch (e) {
      if (annulee(e)) return;
      const x = erreur(e, "inscription");
      if (x.champ === "pseudo") {
        errPseudo = x.texte;
        return focusPseudo();
      }
      bandeau = x.texte;
      announce(bandeau);
    } finally {
      enCreation = false;
    }
  }

  async function second() {
    try {
      await deuxiemeGeste();
    } catch (e) {
      if (!annulee(e)) bandeau = erreur(e, "inscription").texte;
      return;
    }
    etape = "cle";
  }

  async function terminer() {
    bandeau = "";
    try {
      await terminerInscription();
    } catch (e) {
      bandeau = erreur(e, "inscription").texte;
      // Étape échue ou pseudo pris entre-temps : il faut recommencer avec une nouvelle passkey.
      if (["not_found", "pseudo_pris", "aucune_etape"].includes(codeDe(e))) {
        // Réponse perdue à un essai d'avant : la passkey ouvre peut-être le compte, à ne pas supprimer.
        incertaine = inscriptionIncertaine();
        if (incertaine) bandeau = t("account.signup.maybe");
        orpheline = !(await abandonnerInscription()) && !incertaine;
        etape = "echec";
      }
      announce(bandeau);
      return;
    }
    etape = "fini";
    announce(t("account.created"));
    // Passkey restée sur l'ordinateur : « Ajouter mon téléphone » (cérémonie chargée avant le clic ;
    // la session neuve est récente pendant 5 min, sinon l'offre reste dans Paramètres → Passkeys).
    if (!mobile && ou === "ici") tel = (await preparerAjout().catch(() => "echec")) === "pret" ? "propose" : "non";
    finDecidee = true;
  }

  /**
   * « Continuer » : la page d'où l'on venait, sinon les Discussions (arrivee()), ou la suite
   * demandée (achat d'une offre, création d'un salon).
   */
  let parti = false;
  function continuer() {
    if (parti) return;
    parti = true;
    navigate(apresConnexion(apres, pagePrecedente() ?? arrivee()), { replace: true });
  }
  // « Compte créé » ne retient pas (demande du propriétaire, 8 décembre) : départ seul après 2 s
  // vers la même suite que « Continuer », sauf si l'écran attend un geste (« Ajouter mon
  // téléphone », second geste), montre une note à lire (clé gardée sur l'appareil, téléphone sans
  // PRF) ou une erreur. « Continuer » reste pour partir tout de suite.
  let finDecidee = $state(false);
  const departAuto = $derived(etape === "fini" && finDecidee && !bandeau && !account.cleLocale && (tel === "non" || tel === "ajoute"));
  $effect(() => {
    if (!departAuto) return;
    const id = setTimeout(continuer, 2000);
    return () => clearTimeout(id);
  });

  // Geste « Ajouter mon téléphone » : aucune requête avant navigator.credentials.create.
  async function ajouterTelephone() {
    bandeau = "";
    try {
      const r = await ajouterPasskey(t("account.phone.name"), "hybride");
      if (r === "second") return void (tel = "second");
      tel = r === "ajoutee" ? "ajoute" : "sans_prf";
    } catch (e) {
      if (!annulee(e)) {
        bandeau = erreur(e, "parametres").texte;
        announce(bandeau);
      }
      tel = (await preparerAjout().catch(() => "echec")) === "pret" ? "propose" : "non";
      return;
    }
    announce(t("account.phone.added"));
  }
  async function secondTelephone() {
    try {
      tel = (await deuxiemeGesteAjout()) ? "ajoute" : "sans_prf";
    } catch (e) {
      bandeau = erreur(e, "parametres").texte;
      if (codeDe(e) !== "reseau") tel = "non";
      return;
    }
    announce(t("account.phone.added"));
  }

  function recommencer() {
    bandeau = "";
    orpheline = incertaine = false;
    pret = false;
    etape = "saisie";
    void preparer();
  }
  const versConnexion = avecSuite("/account/sign-in", apres);
  // Barre d'étapes (Cadre) : à partir de la passkey créée ; ni sur la saisie ni après un échec.
  // Écran final : plus de barre (2 décembre, D42-65).
  const ETAPE_NUM = { second: 1, cle: 2, verif: 3 } as const;
  const numero = $derived(etape in ETAPE_NUM ? ETAPE_NUM[etape as keyof typeof ETAPE_NUM] : undefined);
  const titre = $derived(etape === "fini" ? t("account.created") : etape === "cle" ? t("account.key.title") : etape === "verif" ? t("account.verify.title") : t("account.signup.title"));
</script>

{#if etape === "fini"}
  <!-- Écran final (2 décembre, D42-65) : sans barre d'étapes, centré dans la page ; la session
       est gardée sur l'appareil ; « Continuer » mène aux Discussions (ou reprend l'achat d'une offre
       choisie, ou la création d'un salon). -->
  <div class="centre" data-fin-inscription>
    <!-- Carte de message commune (4 décembre, point 24) ; annoncée par terminer(). -->
    <CarteMessage {titre} annonce={false}>
      {#snippet visuel()}<Coche />{/snippet}
      {#if bandeau}<Banner kind="danger">{bandeau}</Banner>{/if}
      <p data-session-note>{t("account.connected")}</p>
      {#if account.cleLocale}<p data-cle-locale>{ou === "telephone" ? t("account.phone.noprf.created") : t("account.localKey")}</p>{/if}
      {#if tel === "propose"}
        <div class="tel" data-ajout-telephone>
          <p class="note info-note">{t("account.phone.offer")}</p>
          <IndiceQr />
          <div class="actions"><Button onpress={ajouterTelephone}>{t("account.phone.add")}</Button></div>
        </div>
      {:else if tel === "second"}
        <p class="note info-note">{t("account.second.body")}</p>
        <div class="actions"><Button onpress={secondTelephone}>{t("account.second.go")}</Button></div>
      {:else if tel === "ajoute" || tel === "sans_prf"}
        <p class="ok" role="status" data-telephone-ajoute>{t("account.phone.added")}</p>
        {#if tel === "sans_prf"}<p data-telephone-sans-prf>{t("account.phone.noprf")}</p>{/if}
      {/if}
      {#snippet actions()}
        <Button variant={tel === "propose" ? "secondary" : "primary"} onpress={continuer}>{tel === "propose" ? t("account.phone.later") : t("account.continue")}</Button>
      {/snippet}
    </CarteMessage>
  </div>
{:else}
<Cadre forme="panneaux" {titre} etape={numero}>
  {#if bandeau}<Banner kind="danger">{bandeau}</Banner>{/if}

  {#if !dispo}
    <p class="note" data-sans-passkey>{t("account.nopasskey")}</p>
  {:else if etape === "saisie" && connecte}
    <DejaConnecte but="inscription" />
  {:else if etape === "saisie" && limite}
    <ul class="autres" data-inscription-limite>
      <li><a class="autre" href={href(versConnexion)} onclick={(e) => followLink(e, versConnexion)} data-have><User size={18} strokeWidth={2} aria-hidden="true" />{t("account.signup.have")}</a></li>
    </ul>
  {:else if etape === "saisie"}
    <form novalidate onsubmit={(e) => e.preventDefault()}>
      <PseudoField bind:value={pseudo} {verifier} info={false} autocomplete="username" error={errPseudo || undefined} {relance} bind:el={elPseudo} onstatut={(s) => (statutPseudo = s)} onsaisie={() => (errPseudo = "")} />
      {#if !mobile}<IndiceQr note={t("account.qr.bluetooth.signup")} />{/if}
      <!-- Redémarrage annoncé (D42-32) : aucune inscription d'ici la fin de la maintenance (la passkey resterait orpheline). -->
      {#if creationsFermees()}<p class="note" id="inscription-fermee" data-maintenance>{texteBandeau()}</p>{/if}
      <Button type="submit" busy={attentePreuve} disabled={creationsFermees()} aria-describedby={creationsFermees() ? "inscription-fermee" : undefined} onpress={() => creer()}>{attentePreuve ? t("account.robot.wait") : (getDemo()?.signupPasskey ?? (mobile ? t("account.signup.passkey") : t("account.signup.phone")))}</Button>
      <p class="sr-only" role="status" data-attente-preuve>{attentePreuve ? t("account.robot.wait") : ""}</p>
      <NoteDemo />
      <p class="legal" data-legal>
        {t("account.signup.legal.a")}<a class="lien-t" href={href("/terms")} target="_blank" rel="noopener noreferrer">{t("account.signup.legal.link")}</a>{t("account.signup.legal.b")}
      </p>
    </form>
    <!-- Même forme que les autres chemins de « Se connecter » (séparateur « ou », bouton secondaire). -->
    <p class="ou" aria-hidden="true"><span>{t("account.login.or")}</span></p>
    <ul class="autres">
      <li><a class="autre" href={href(versConnexion)} onclick={(e) => followLink(e, versConnexion)} data-have><User size={18} strokeWidth={2} aria-hidden="true" />{t("account.signup.have")}</a></li>
    </ul>
  {:else if etape === "second"}
    <p class="note info-note">{t("account.second.body")}</p>
    <div class="actions">
      <Button onpress={second}>{t("account.second.go")}</Button>
      <Button variant="ghost" onpress={() => void (etape = "cle")}>{t("account.second.skip")}</Button>
    </div>
  {:else if etape === "cle"}
    <CleRecup {texte} pseudo={pseudoCree || pseudo} avertissement={t("account.key.notyet")} bind:sauvee={cleSauvee} onnotee={() => void (etape = "verif")} />
  {:else if etape === "verif"}
    <VerifCle {texte} groupe={groupe!} bouton={t("account.verify.done")} onjuste={terminer} onrevoir={() => void (etape = "cle")} />
  {:else if etape === "echec"}
    {#if orpheline}<p class="note" data-orpheline>{t("account.signup.orphan", { pseudo: pseudoCree })}</p>{/if}
    <div class="actions">
      {#if incertaine}<Button onpress={() => navigate(versConnexion)}>{t("account.login.title")}</Button>{/if}
      <Button variant={incertaine ? "ghost" : "primary"} onpress={recommencer}>{t("account.restart")}</Button>
    </div>
  {/if}
</Cadre>
{/if}

<style>
  /* Écran final centré en largeur ; en hauteur, la carte à la même place que les autres cartes
     de message (8 décembre). */
  .centre {
    display: grid;
    justify-items: center;
    align-content: start;
  }
  .tel {
    display: grid;
    gap: var(--sp-4);
    padding-top: var(--sp-4);
    border-top: 1px solid var(--hair-2);
  }
  .tel > .note {
    margin: 0;
    color: var(--text-2);
    text-align: center;
  }
  .tel :global(.actions) {
    display: flex;
    justify-content: center;
  }
  .ok {
    color: var(--accent-text);
    font-weight: 560;
  }
  .legal {
    margin: calc(-1 * var(--sp-2)) 0 0;
    color: var(--text-2);
    font-size: var(--fs-small);
    line-height: 1.5;
    text-wrap: pretty;
  }
</style>
