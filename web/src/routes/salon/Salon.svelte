<script lang="ts">
  // Page « /room » : lien d'invitation « #c… » lu une fois puis retiré de la barre
  // (spec §5.3), mot de passe, page d'explication et pseudonyme, salon prêt (créateur),
  // conversation, fin. Aucun secret dans l'adresse ni dans le titre de l'onglet.
  // Monté seulement avec __SALONS__, donc avec __COMPTES__ (vite.config.ts, salonsActifs).
  import { onMount, untrack } from "svelte";
  import { t, getLang } from "../../i18n/i18n.svelte";
  import { texteDebit } from "../../ui/debit-texte";
  import { formatDuration } from "../../i18n/format";
  import { navigate } from "../../app/router.svelte";
  import { lireFragment, reprendreFragment, lienDeLOnglet } from "../../salon/liens";
  import { account } from "../../account/session.svelte";
  import { vue, ouvrirInvitation, ouvrirGestion, detruireParGestion, oublierGestion, deverrouiller, oublier, reveiller, reprendreLaMain, detruireApresDelogement, reprendreApresConfirmation } from "../../salon/salon.svelte";
  import InlineConfirm from "../../ui/InlineConfirm.svelte";
  import Cadre from "../compte/Cadre.svelte";
  import CarteMessage from "../../ui/CarteMessage.svelte";
  import { Link2, TriangleAlert } from "../../ui/Icon";
  import TextField from "../../ui/TextField.svelte";
  import Button from "../../ui/Button.svelte";
  import Banner from "../../ui/Banner.svelte";
  import Pret from "./Pret.svelte";
  import Explication from "./Explication.svelte";
  import Conversation from "./Conversation.svelte";
  import Termine from "./Termine.svelte";
  import ConfirmationSalons from "../ConfirmationSalons.svelte";
  import { chargerPartages, mesPartages } from "../../storage/partages.svelte";
  import { estActif, fragmentInvitation } from "../../storage/partages";
  import { confirmation, listeApresChargement } from "../../salon/confirmation.svelte";
  import { marquerEntree, ouvrable, prendreIdConfie, salonDeLEntree, salonOuvert } from "./ouvert.svelte";

  const lang = $derived(getLang());
  let mdp = $state("");
  let champ: HTMLInputElement | undefined = $state();
  const reste = $derived(Math.max(0, (vue.finMs - Date.now()) / 1000));
  /** Horloge de la page (1 s) : fin d'un blocage des essais (décision n° 7 du 6 décembre). */
  let maintenant = $state(Date.now());
  $effect(() => {
    if (vue.bloqueJusqua <= Date.now()) return;
    const t = setInterval(() => {
      maintenant = Date.now();
      if (maintenant >= vue.bloqueJusqua) clearInterval(t);
    }, 1000);
    return () => clearInterval(t);
  });
  const bloque = $derived(vue.bloqueJusqua > maintenant);

  /** Confirmation par passkey faite, mais aucun retour n'est revenu : le mot de passe est demandé. */
  let passkeySansRetour = $state(false);
  $effect(() => {
    if (vue.etape !== "motdepasse") passkeySansRetour = false;
  });
  async function confirme(): Promise<void> {
    if (await reprendreApresConfirmation()) return;
    passkeySansRetour = true;
    champ?.focus();
  }

  /** Lien collé dans la barre (ou ouvert) : lu, puis retiré de l'adresse et de l'historique. */
  function lireLien(): void {
    const h = location.hash;
    if (h !== "") history.replaceState(null, "", location.pathname);
    ouvrirFragment(h, null);
  }

  /** Rouvre le même lien après un échec (réseau, serveur) : il n'est plus dans l'adresse. */
  let reessayer = (): void => undefined;

  /**
   * Fragment « #c… » (invitation) ou « #s… » (gestion) : salon ouvert, secret effacé ensuite. `id` :
   * son entrée de la liste ; un lien venu d'ailleurs n'en a pas (sinon le brouillon et l'aperçu du
   * salon d'avant passeraient au nouveau).
   */
  function ouvrirFragment(h: string, id: string | null): void {
    const f = lireFragment(h);
    reessayer = () => ouvrirFragment(h, id);
    if (f) salonOuvert.id = id;
    if (f?.sorte === "c") void ouvrirInvitation(f.cle).finally(() => f.cle.fill(0));
    else if (f?.sorte === "s") void ouvrirGestion(f.cle).finally(() => f.cle.fill(0));
  }

  /**
   * « Suivant » après « Précédent » (défaut vu le 9 décembre : « Lien incomplet », la clé n'étant
   * plus dans l'adresse) : l'entrée d'historique dit quel salon de la liste était ouvert ; il est
   * rouvert depuis la liste du compte (liste fermée : la passkey d'abord), sans page d'erreur.
   * Salon absent de la liste ou terminé : retour à la liste.
   */
  const entree = salonDeLEntree();
  let reouverture = $state<"non" | "attente" | "fermee">("attente");
  let monte = false;
  async function rouvrirDeLaListe(id: string): Promise<void> {
    reouverture = "attente";
    await listeApresChargement();
    await chargerPartages();
    if (!monte) return;
    if (vue.etape !== "vide") return void (reouverture = "non");
    if (mesPartages.mode === "compte" && confirmation.statut === "fermee") return void (reouverture = "fermee");
    reouverture = "non";
    const p = mesPartages.liste.find((x) => x.id === id);
    if (!p || !estActif(p, Date.now()) || !ouvrable(p)) return navigate("/rooms", { replace: true });
    ouvrirFragment(fragmentInvitation(p.invitation), id);
  }

  onMount(() => {
    // Lien remis en mémoire par une page du site (jamais dans l'adresse), sinon celui de l'adresse,
    // sinon celui gardé pour cet onglet (page rechargée : décision n° 4 du 6 décembre).
    const confie = reprendreFragment();
    const deLaListe = prendreIdConfie();
    monte = true;
    // Salon ouvert depuis la liste : son entrée d'historique garde l'identifiant de l'entrée
    // (jamais le lien), pour que « Suivant » après « Précédent » le rouvre (conception du 9 décembre).
    if (confie !== null && deLaListe !== null) marquerEntree(deLaListe);
    // Lien venu d'ailleurs (adresse, autre page) : aucune ligne de la liste n'est « ouverte ».
    if (deLaListe === null && entree === null) salonOuvert.id = null;
    if (confie !== null || location.hash !== "") {
      untrack(() => (confie !== null ? ouvrirFragment(confie, deLaListe) : lireLien()));
      reouverture = "non";
    } else if (entree !== null && untrack(() => vue.etape) === "vide") void untrack(() => rouvrirDeLaListe(entree));
    // Seulement sans salon en cours dans la page : juste après « Créer le salon », la page arrive
    // ici sur « Salon prêt » (lien et mot de passe à copier) et ne doit pas le recouvrir par
    // l'écran du mot de passe de l'invitation.
    else if (untrack(() => vue.etape) === "vide") {
      void lienDeLOnglet().then((onglet) => {
        if (!monte) return;
        reouverture = "non";
        if (onglet !== null && untrack(() => vue.etape) === "vide") untrack(() => ouvrirFragment(onglet, null));
      });
    } else reouverture = "non";
    // Au-delà de 30 s cachée (mise en veille), ou réseau revenu : la connexion est renouvelée.
    let cachee = Infinity;
    const vis = () => {
      if (document.visibilityState === "hidden") cachee = Date.now();
      else reveiller(Date.now() - cachee >= 30_000);
    };
    const enLigne = () => reveiller(true);
    document.addEventListener("visibilitychange", vis);
    window.addEventListener("online", enLigne);
    return () => {
      monte = false;
      document.removeEventListener("visibilitychange", vis);
      window.removeEventListener("online", enLigne);
    };
  });

  // Quitter la page pendant la conversation : le navigateur prévient (spec §39.1).
  $effect(() => {
    if (vue.etape !== "conversation" && vue.etape !== "explication" && vue.etape !== "pret") return;
    const garde = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", garde);
    return () => window.removeEventListener("beforeunload", garde);
  });
  // « Précédent » (geste ou bouton ‹) dans un salon : revient simplement à la page d'avant, sans
  // question et sans quitter le salon (décision du propriétaire du 9 décembre, qui remplace le
  // n° 9 du 6 décembre pour le salon ; appel en cours compris). Quitter la page ne libère jamais la
  // place : `oublier()` (ci-dessous) ferme la connexion et garde l'état pour un retour, sans
  // envoyer de départ. Seul « Quitter le salon » (« ⋮ » de l'en-tête, non-admins) la libère.
  // Page quittée (navigation interne) : tout est oublié.
  $effect(() => () => {
    oublier();
    oublierGestion();
  });

  async function continuer(): Promise<void> {
    if (bloque || vue.complet) return;
    if (mdp === "") {
      champ?.focus();
      return;
    }
    const ok = await deverrouiller(mdp);
    if (ok) mdp = "";
    else champ?.focus();
  }

  const erreur = $derived.by(() => {
    const e = vue.erreur;
    if (!e) return "";
    if (e.code === "bad_password") return t("salon.join.err.bad", { n: e.essais });
    // Trop d'essais faux depuis cette connexion (blocage progressif, décision n° 7 du 6 décembre),
    // ou limite des entrées de l'heure : la durée est dite ; au-delà de la fin du salon, on le dit.
    if (e.code === "limite" && e.retryS && vue.finMs > 0 && Date.now() + e.retryS * 1000 >= vue.finMs) return t("salon.join.err.limite.fin");
    if (e.code === "limite" && e.retryS) return t("salon.join.err.limite.duree", { duree: formatDuration(e.retryS, lang, { coarse: true }) });
    if (e.code === "debit") return texteDebit(e.retryS);
    return t(`salon.join.err.${e.code}`);
  });

  /** Créateur délogé : destruction depuis l'écran de fin (lien de gestion encore sur l'appareil). */
  let echecFin = $state(false);
  async function detruireFin(): Promise<void> {
    echecFin = !(await detruireApresDelogement()) && vue.detruireFin === "possible";
  }

  /**
   * Lien de gestion ouvert seul : « Détruire le salon ». Échec (429, coupure réseau, serveur) :
   * l'erreur est dite avec « Réessayer » ; la page ne passe à « détruit » que si le serveur l'a fait.
   */
  let echecGestion = $state(false);
  let gestionEnCours = $state(false);
  async function detruireGestion(): Promise<void> {
    if (gestionEnCours) return;
    gestionEnCours = true;
    echecGestion = false;
    try {
      echecGestion = !(await detruireParGestion());
    } finally {
      gestionEnCours = false;
    }
  }

  /** Raison de la fin, une idée par ligne. */
  function fin(): string[] {
    const r = vue.fin ?? "introuvable";
    if (r === "remplace" && vue.createur) return [t("salon.end.remplace.createur"), t("salon.end.remplace.createur2")];
    if (r === "expire" || r === "detruit") return [t(`salon.end.${r}`), t("salon.end.efface")];
    return [t(`salon.end.${r}`)];
  }
</script>

<svelte:window onhashchange={lireLien} />


{#if reouverture === "attente" && vue.etape === "vide"}
  <Cadre titre={t("salon.join.title")}><p class="note" aria-busy="true" data-salon-reouverture>…</p></Cadre>
{:else if reouverture === "fermee" && vue.etape === "vide"}
  <Cadre titre={t("salon.join.title")}>
    <ConfirmationSalons onok={() => (entree !== null ? rouvrirDeLaListe(entree) : Promise.resolve())} />
  </Cadre>
{:else if vue.etape === "conversation"}
  <Conversation />
{:else if vue.etape === "explication"}
  <Explication />
{:else if vue.etape === "pret"}
  <Pret />
{:else if vue.etape === "motdepasse"}
  <Cadre titre={t("salon.join.title")} sous={t("salon.join.lede", { duree: formatDuration(reste, lang, { coarse: true }) })}>
    <div class="form">
      {#if __COMPTES__ && vue.retourFerme && account.etat === "ouvert"}
        <!-- Salon rechargé avant la confirmation (décision du propriétaire du 6 décembre, campagne
             d'essais) : ce salon est dans « Salons » ; la passkey du compte rend la place. Le mot de
             passe reste le repli (passkey refusée, salon absent de la liste). -->
        <ConfirmationSalons titre={t("salon.join.passkey.titre")} texte={t("salon.join.passkey.texte")} onok={confirme} />
        <p class="note" data-room-password-fallback>{t("salon.join.passkey.ou")}</p>
      {:else if passkeySansRetour}
        <p class="note" role="status" data-room-passkey-none>{t("salon.join.passkey.aucun")}</p>
      {/if}
      {#if vue.complet}
        <!-- Complet dès l'ouverture du lien (SALON-ACCES-24) : pas de mot de passe à taper pour rien. -->
        <Banner kind="warn">{t("salon.join.complet")}</Banner>
      {/if}
      <TextField
        disabled={vue.complet}
        label={t("salon.join.password")}
        type="password"
        name="shh-unlock"
        autocomplete="one-time-code"
        autocapitalize="off"
        spellcheck={false}
        enterkeyhint="go"
        bind:value={mdp}
        bind:el={champ}
        error={erreur || undefined}
        onkeydown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void continuer();
          }
        }}
      />
      <div class="actions">
        <!-- Étape affichée pendant l'attente (SALON-ACCES-25) ; bouton inactif pendant un blocage. -->
        <Button onpress={continuer} disabled={bloque || vue.complet}>{vue.etapeEntree ? t(`salon.join.etape.${vue.etapeEntree}`) : t("salon.join.go")}</Button>
      </div>
      <p class="note">{t("salon.join.private")}</p>
    </div>
  </Cadre>
{:else if vue.etape === "fin"}
  <!-- Salon expiré ou détruit : « Conversation terminée », avec l'heure où cette page l'a
       vu finir ; autres fins (exclusion, place reprise, départ) : « Fin du salon ». -->
  {@const terminee = vue.fin === "expire" || vue.fin === "detruit" || vue.fin === "modere"}
  <!-- Exclu (CONV-19) : le salon continue sans lui ; « Fin du salon » serait faux. Place reprise par
       un autre onglet ou appareil (SALON-ACCES-20) : « Ouverte ailleurs » et « Revenir ici » pour tout
       membre (le créateur : « Reprendre la main ici »). -->
  {@const ailleurs = vue.fin === "remplace"}
  <Termine titre={terminee ? t("salon.termine.titre") : vue.fin === "exclu" ? t("salon.end.title.exclu") : vue.fin === "deconnecte" ? t("salon.end.title.deconnecte") : ailleurs ? t("salon.end.ailleurs") : t("salon.end.title")} texte={fin()} finLe={terminee ? vue.finLe : null} creer={!vue.reprise && !ailleurs}>
    {#if vue.reprise}<div class="actions"><Button onpress={() => reprendreLaMain()}>{vue.createur ? t("salon.end.reprendre") : t("salon.end.revenir")}</Button></div>{/if}
    {#if vue.reprise && vue.detruireFin === "possible"}
      <div class="actions">
        <InlineConfirm label={t("salon.gestion.detruire")} message={t("salon.gestion.detruire.confirm")} confirmLabel={t("salon.gestion.detruire")} kind="danger" triggerVariant="danger" onconfirm={detruireFin} />
      </div>
      {#if echecFin}<p class="note" role="alert">{t("salon.end.detruire.err")}</p>{/if}
    {:else if vue.reprise && vue.detruireFin === "lien"}
      <p class="note">{t("salon.end.detruire.sans")}</p>
    {/if}
  </Termine>
{:else if vue.etape === "gestion" && vue.gestionSeule}
  <!-- Lien de gestion ouvert seul : il ne fait entrer personne (v3 §15.2, 32). -->
  <CarteMessage icone={Link2} titre={t("salon.gestionseule.title")} lignes={[t("salon.gestionseule.sub", { n: vue.gestionSeule.present, duree: formatDuration(reste, lang, { coarse: true }) }), t("salon.gestionseule.entrer")]}>
    {#snippet actions()}
      <InlineConfirm label={t("salon.gestion.detruire")} message={t("salon.gestion.detruire.confirm")} confirmLabel={t("salon.gestion.detruire")} kind="danger" triggerVariant="danger" onconfirm={detruireGestion} />
      {#if echecGestion}
        <p class="note" role="alert" data-detruire-echec>{t("salon.end.detruire.err")}</p>
        <Button variant="danger" disabled={gestionEnCours} onpress={detruireGestion}>{t("common.retry")}</Button>
      {/if}
    {/snippet}
  </CarteMessage>
{:else if vue.etape === "chargement"}
  <Cadre titre={t("salon.join.title")}><p class="note" aria-busy="true">…</p></Cadre>
{:else if vue.erreur?.code === "modere"}
  <!-- Salon détruit par l'administration (D42-77) : le serveur ne le dit que pour ce lien. -->
  <Termine titre={t("salon.termine.inconnu.titre")} texte={[t("salon.end.modere")]} />
{:else if vue.erreur?.code === "invitation_changee"}
  <!-- Ancien lien d'un salon où cet appareil a une place (SALON-ACCES-1, B) : le salon vit peut-être. -->
  <CarteMessage icone={Link2} ton="accent" titre={t("salon.join.changee.titre")} lignes={[t("salon.join.changee.texte")]}>
    {#snippet actions()}
      {#if account.etat === "ouvert"}<Button onpress={() => navigate("/rooms")}>{t("salon.join.messalons")}</Button>{/if}
      <Button variant="secondary" onpress={() => navigate("/")}>{t("salon.end.home")}</Button>
    {/snippet}
  </CarteMessage>
{:else if vue.erreur?.code === "introuvable"}
  <!-- Lien d'un salon fini, détruit ou inconnu : le serveur ne les distingue pas (aucun oracle),
       la page non plus ; aucune date (rien de sûr sur cet appareil). -->
  <Termine titre={t("salon.termine.inconnu.titre")} texte={[t("salon.termine.inconnu.texte"), t("salon.termine.inconnu.texte2")]} />
{:else}
  <!-- Carte de message commune (4 décembre, point 24) : une idée par ligne. -->
  <CarteMessage
    data-salon-message={vue.erreur ? "erreur" : "incomplet"}
    icone={vue.erreur ? TriangleAlert : Link2}
    ton={vue.erreur ? "danger" : "accent"}
    titre={vue.erreur ? t("salon.join.title") : t("salon.join.empty.title")}
    lignes={vue.erreur ? [] : [t("salon.join.empty.body"), t("salon.join.empty.body2")]}
  >
    {#if vue.erreur}<Banner kind="danger">{erreur}</Banner>{/if}
    {#snippet actions()}
      <!-- Compte ouvert : « Salons » rouvre d'un clic les salons où l'on est entré (ROBUSTESSE-17, CONV-1). -->
      {#if vue.erreur}<Button onpress={() => reessayer()}>{t("common.retry")}</Button>{/if}
      {#if account.etat === "ouvert"}<Button variant={vue.erreur ? "secondary" : "primary"} onpress={() => navigate("/rooms")}>{t("salon.join.messalons")}</Button>{/if}
      <Button variant="secondary" onpress={() => navigate("/")}>{t("salon.end.home")}</Button>
    {/snippet}
  </CarteMessage>
{/if}

<style>
  .form {
    display: grid;
    gap: var(--sp-4);
  }
</style>
