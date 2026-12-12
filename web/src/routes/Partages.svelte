<script lang="ts">
  // « Partages » (/shares) et « Salons » (/rooms) (spec §33, D42-30 ; deux pages depuis le
  // 28 novembre, décision du propriétaire ; noms courts et listes revues le 3 décembre, D42-73) :
  // une page par sorte, rien de mélangé. Partages : les partages que la personne a ELLE-MÊME
  // envoyés ; sans compte, la liste ne vit que dans l'onglet (une ligne le dit) ; avec un compte,
  // dans son coffre. Salons (D42-69) : seulement AVEC un compte, une seule liste des salons qu'elle
  // a créés (couronne « Vous êtes l'admin ») et de ceux où elle est entrée, avec leur nom et le
  // retour d'un clic, sans mot de passe, tant que le salon dure ; sans compte, la page invite à se
  // connecter. Reçus : voir plus bas (D42-75, avec un compte seulement). Gardés d'office (storage/partages.svelte.ts).
  // « Salons » avec un compte (décision du propriétaire du 6 décembre : code d'accès retiré,
  // confirmation par passkey sur Salons) : liste fermée (chargement d'une page ou d'un onglet, une
  // heure sans activité) : seulement la carte « Confirmez que c'est vous » (ConfirmationSalons) ;
  // « Partages » ne demande rien.
  // Plus aucun cadran sur ces deux pages (5 décembre, demande du propriétaire, qui remplace D42-89
  // et D42-91 point 3 ; écrit le 6 décembre, PG-14) : les compteurs se voient au moment de créer.
  // D'abord l'état LOCAL (lecture d'IndexedDB, aucune requête) ; puis, page visible, le suivi en
  // direct des envois en cours (storage/partages-relecture.ts, par lots de 40 à tour de rôle).
  // Jamais en arrière-plan. Réseau perdu : une seule ligne d'état en tête de liste (pas une par
  // carte) ; réseau revenu (`online`) : la ligne part et le suivi repart (PG-8).
  // Campagne d'essais du 6 décembre : « Supprimer » appelle toujours le serveur avec le lien de la
  // carte affichée (PG-15) et dit son échec sur la carte (« Pas supprimé », PG-8) ; « Vérifier le
  // contenu » et « Rouvrir » ne mettent jamais le lien dans l'adresse (décision n° 21) ; « Copier le
  // lien » sur un envoi en cours (n° 20) ; un partage qui se termine sous les yeux est annoncé, et
  // la page passe seule sur « Terminés » quand plus rien n'est en cours (PG-12) ; la cause d'une
  // suppression est dite si le serveur la donne (PG-6) ; un envoi échu selon l'horloge de
  // l'appareil garde « Supprimer » tant que le serveur ne l'a pas dit absent (PG-13) ; recherche
  // locale par nom dès 10 entrées (PG-18) ; actions décrites par le titre de leur carte (PG-11).
  // Onglets « En cours (n) » et « Terminés (n) » (3 décembre). Par carte : l'icône du type, le nom,
  // une étiquette d'état en mot (« En cours » en vert, « Terminé » grisé : le mot se lit, la
  // couleur ne fait que l'appuyer), la fin : « Se termine le 3 déc. à 16 h 15 (dans 8 h 26) »,
  // « Terminé le … (il y a …) », le temps entre parenthèses en italique, mis à jour chaque minute ;
  // pour un envoi, les ouvertures, le nombre d'éléments et la taille. Une rangée de boutons de même
  // hauteur, l'action qui retire de la liste discrète, en dernier.
  // Actions, dites pour qui elles comptent :
  //   - « Vérifier le contenu » (envoi, 5 décembre 2026) : l'expéditeur entre dans son partage par
  //     le lien gardé, sans compter d'ouverture ; mot de passe redemandé ;
  //   - « Supprimer le partage » : détruit le partage pour tout le monde (lien de gestion) ;
  //   - « Retirer de la liste » : l'enlève seulement de cette liste (appareil et compte), le partage
  //     ou le salon continue jusqu'à son échéance ;
  //   - « Ouvrir le salon » : y revient d'un clic (retour gardé) ; « Gérer le salon » : la page de
  //     gestion du créateur (elle seule peut le fermer) ;
  //   - terminé : « Retirer » un par un, et « Effacer l'historique » (Oui / Non) retire tous les
  //     terminés de la page, les actifs restent ; dans « Salons », il vide aussi la base
  //     `shhdrop-salon` de tous les messages et pièces jointes gardés (salon/preuve.ts,
  //     effacerHistorique ; décision du propriétaire du 6 décembre), l'état MLS des salons en
  //     cours restant.
  // Une entrée finie est aussi retirée seule 7 jours après sa fin. Jamais le mot de passe.
  // Reçus (D42-75, demande du propriétaire du 3 décembre) : AVEC un compte connecté, la page
  // Partages a deux vues, « Envoyés (n) » et « Reçus (n) », choisies par un sélecteur en tête
  // (ligne d'onglets soulignés, premier niveau), au-dessus des onglets « En cours » / « Terminés »
  // (pastilles, second niveau) : on choisit d'abord QUOI (ce que j'ai envoyé, ce qu'on m'a
  // envoyé), puis QUAND ; les deux niveaux ont deux formes différentes pour ne pas se confondre.
  // Sans compte, aucun sélecteur (aucun reçu n'est gardé). Carte d'un reçu : même forme ; l'état
  // est celui du DERNIER passage (ouverture ou retour), dit avec sa date, jamais relu en
  // arrière-plan (aucune requête qui relierait ces partages entre eux ou au compte) ; actions
  // « Rouvrir » (le lien gardé ; mot de passe redemandé s'il y en a un, jamais gardé) et
  // « Retirer de ma liste ». Supprimer un reçu reste à l'expéditeur, sauf la dernière ouverture
  // permise (D42-22), qui le peut depuis le contenu rouvert.
  import { effacerHistorique as effacerHistoriqueSalons } from "../salon/historique";
  import { untrack } from "svelte";
  import { followLink, href, navigate } from "../app/router.svelte";
  import { formatBytes, formatDayTime, formatEcart } from "../i18n/format";
  import { getLang, t } from "../i18n/i18n.svelte";
  import { texteDebit } from "../ui/debit-texte";
  import { SALON_PATH, confierFragment } from "../salon/liens";
  import { confirmation } from "../salon/confirmation.svelte";
  import { arreterRelecture, chargerPartages, detruirePartage, mesPartages, relirePartages, repriseReseau, retirerPartage, retirerTermines } from "../storage/partages.svelte";
  import { estActif, estSalon, etatVu, finDe, fragmentInvitation, fragmentRecu, type Partage } from "../storage/partages";
  import { aSuivre } from "../storage/partages-relecture";
  import { confierLienPartage } from "../session/open-grant";
  import { announce } from "../ui/announce";
  import Button from "../ui/Button.svelte";
  import { copyText } from "../ui/clipboard";
  import EmptyState from "../ui/EmptyState.svelte";
  import { ArrowRight, Copy, Crown, Download, File, KeyRound, MessagesSquare, Plus, Trash2, Upload, X } from "../ui/Icon";
  import InlineConfirm from "../ui/InlineConfirm.svelte";
  import PageHeader from "../ui/PageHeader.svelte";
  import ConfirmationSalons from "./ConfirmationSalons.svelte";
  let { sorte = "envoi" }: { sorte?: "envoi" | "salon" } = $props();
  const salon = $derived(sorte === "salon");

  const lang = $derived(getLang());
  let now = $state(Date.now());
  $effect(() => {
    untrack(() =>
      void chargerPartages().then(async () => {
        if (document.visibilityState === "visible") await relirePartages().catch(() => undefined);
      }),
    );
    // Temps restant mis à jour chaque minute (au début de la minute suivante).
    let id: ReturnType<typeof setTimeout>;
    const tic = () => {
      now = Date.now();
      id = setTimeout(tic, 60_000 - (now % 60_000) + 50);
    };
    id = setTimeout(tic, 60_000 - (now % 60_000) + 50);
    // Suivi en direct : coupé quand la page est cachée, repris à son retour.
    const retour = () => {
      if (document.visibilityState === "visible") {
        now = Date.now();
        void relirePartages().catch(() => undefined);
      } else arreterRelecture();
    };
    document.addEventListener("visibilitychange", retour);
    // Réseau revenu (PG-8) : la ligne « connexion impossible » part et le suivi repart tout de suite.
    const enLigne = () => {
      if (document.visibilityState === "visible") void repriseReseau().catch(() => undefined);
    };
    window.addEventListener("online", enLigne);
    return () => {
      arreterRelecture();
      clearTimeout(id);
      document.removeEventListener("visibilitychange", retour);
      window.removeEventListener("online", enLigne);
    };
  });

  /** Sans compte (D42-73) : aucune liste de salons ; la liste des partages vit dans l'onglet. */
  const sansCompte = $derived(mesPartages.mode === "onglet");
  /** Envoyés / Reçus (D42-75) : avec un compte, page Partages. */
  const avecVues = $derived(!salon && mesPartages.mode === "compte");
  let vue = $state<"envoi" | "recu">("envoi");
  const envois = $derived(mesPartages.liste.filter((p) => p.sorte === "envoi"));
  const recus = $derived(mesPartages.liste.filter((p) => p.sorte === "recu"));
  /** Entrées de la page (Salons : créés et rejoints), dans l'ordre de la liste (storage/partages.ts trier). */
  const liste = $derived(salon ? mesPartages.liste.filter(estSalon) : vue === "recu" && avecVues ? recus : envois);
  const actifs = $derived(liste.filter((p) => estActif(p, now)));
  const termines = $derived(liste.filter((p) => !estActif(p, now)));
  let onglet = $state<"on" | "off">("on");
  /**
   * Recherche locale par nom (PG-18, campagne d'essais du 6 décembre) : dès RECHERCHE_DES entrées
   * dans la vue ; filtre en mémoire, aucune requête. Les noms encore scellés ne sont pas lus.
   */
  const RECHERCHE_DES = 10;
  let recherche = $state("");
  const plie = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();
  const filtre = $derived(liste.length >= RECHERCHE_DES ? plie(recherche.trim()) : "");
  const garde = (p: Partage) => filtre === "" || plie(p.nom).includes(filtre);
  const montres = $derived((onglet === "on" ? actifs : termines).filter(garde));

  /**
   * Fin vue en direct (PG-12) : un partage qui passe de « En cours » à « Terminés » pendant que la
   * page est affichée est annoncé ; si « En cours » devient vide, la page passe seule sur
   * « Terminés » pour montrer ce qui s'est passé. Rien au premier affichage ni après un retrait.
   */
  let actifsVus: Set<string> | null = null;
  $effect(() => {
    const ids = new Set(actifs.map((p) => p.id));
    // Supprimé par la personne ici : « Partage supprimé. » est déjà annoncé, la page ne bouge pas.
    const finis = termines.filter((p) => actifsVus?.has(p.id) && !p.detruitIci);
    const avant = actifsVus;
    actifsVus = mesPartages.statut === "pret" ? ids : null;
    if (!avant || finis.length === 0) return;
    untrack(() => {
      for (const p of finis) announce(p.nom ? t("shares.ended.announce", { nom: p.nom }) : t("shares.ended.announce.anon"));
      if (ids.size === 0 && onglet === "on") onglet = "off";
    });
  });
  /**
   * « Salons » avec un compte et liste fermée (décision du propriétaire du 6 décembre) : seulement
   * la carte « Confirmez que c'est vous ». « Partages » : jamais.
   */
  const cachee = $derived(salon && mesPartages.mode === "compte" && confirmation.statut === "fermee");

  // Plus de cadran ici (5 décembre, demande du propriétaire) : les compteurs se voient au moment
  // de créer, sur la page d'envoi (CurrentOffer) et sur « Nouveau salon ».

  let title: HTMLHeadingElement | undefined = $state();
  $effect(() => {
    if (title) untrack(() => title?.focus({ preventScroll: true }));
  });

  // L'échéance du serveur est au quart d'heure ; l'heure affichée est arrondie à la minute, le temps
  // restant est compté de la minute commencée à cette heure affichée (voir minuteCommencee).
  const minute = (ms: number) => Math.round(ms / 60_000) * 60_000;
  // Temps restant entre l'heure affichée (échéance à la minute) et la minute commencée de l'horloge :
  // « à 10 h 41 (dans 59 min) » à 9 h 42 (sans cela, la mise à jour faite juste après le début de
  // la minute tronquait à « 58 min »).
  const minuteCommencee = (ms: number) => Math.floor(ms / 60_000) * 60_000;
  /** Surveillance en échec (PG-8) : UNE ligne pour la liste affichée, pas une par carte. */
  const erreurListe = $derived.by(() => {
    const es = liste.map((p) => mesPartages.erreurs[p.id]).filter((e) => e !== undefined);
    const e = es.includes("reseau") ? "reseau" : es.includes("debit") ? "debit" : es.includes("limite") ? "limite" : es.includes("serveur") ? "serveur" : null;
    if (e === "debit") return `${t("shares.err.debit")} ${texteDebit()}`;
    return e ? t(`shares.err.${e}`) : "";
  });
  /** « Supprimer » en échec sur cette carte (PG-8) : jamais confondu avec un état non relu. */
  const echecTexte = (p: Partage) => {
    const e = mesPartages.echecs[p.id];
    if (e === "debit") return `${t("shares.destroy.err.debit")} ${texteDebit()}`;
    return e ? t(`shares.destroy.err.${e}`) : "";
  };
  /** Ligne de fin d'un envoi terminé : sa cause (PG-6, PG-13, PG-19). */
  function finTexte(p: Partage, vu: ReturnType<typeof etatVu>, recu: boolean): string {
    if (vu === "expire") return recu ? "" : t(aSuivre(p, now) ? "shares.expired.check" : "shares.expired");
    if (vu !== "detruit") return "";
    if (recu) return t("shares.recu.gone");
    if (p.detruitIci) return t("shares.gone.here");
    return p.cause ? t(`shares.gone.${p.cause}`) : t("shares.gone");
  }
  /** Lien d'un salon sur CE site (jamais une autre origine, même lue dans le coffre). */
  // Remis en mémoire puis ouvert par navigate : le secret n'entre jamais dans l'adresse, donc ni
  // dans l'historique du navigateur ni dans sa synchronisation (audit du 5 décembre).
  function ouvrirSalonIci(fragment: string): void {
    confierFragment(fragment);
    navigate(SALON_PATH);
  }

  /** Carte affichée : son lien de gestion est appelé même si l'entrée a quitté la base (PG-15). */
  async function supprimer(p: Partage) {
    if (await detruirePartage(p)) announce(t("shares.destroyed"));
    else announce(echecTexte(p));
  }
  /**
   * « Vérifier le contenu », « Rouvrir » (décision n° 21) : le lien est confié à l'onglet, puis la
   * page « /s » est chargée SANS fragment ; le secret n'entre ni dans l'adresse ni dans
   * l'historique du navigateur. Stockage de l'onglet refusé : rien n'est ouvert, la carte le dit.
   */
  let ouvertureImpossible = $state<string | null>(null);
  function ouvrirPartageIci(p: Partage) {
    ouvertureImpossible = null;
    if (!confierLienPartage(fragmentRecu(p.lien ?? ""))) {
      ouvertureImpossible = p.id;
      announce(t("shares.open.unavailable"));
      return;
    }
    navigate("/s");
  }
  /** « Copier le lien » (décision n° 20) : envoi en cours, jamais le mot de passe (jamais gardé). */
  async function copierLien(p: Partage) {
    const f = fragmentRecu(p.lien ?? "");
    if (!f) return;
    // Toujours sur CE site (jamais une autre origine, même lue dans le coffre).
    const r = await copyText(location.origin + href("/s") + f);
    copie = { id: p.id, texte: r === "copied" ? t(recuSansMdp(p) ? "shares.copied.noPw" : "shares.copied") : t("shares.copy.manual") };
    announce(copie.texte);
  }
  async function retirer(p: Partage) {
    await retirerPartage(p.id);
    announce(t("shares.removed"));
  }
  async function effacerHistorique() {
    const n = await retirerTermines(salon ? "salon" : vue === "recu" && avecVues ? "recu" : "envoi");
    if (salon) {
      const m = await retirerTermines("rejoint");
      // Base des salons de cet appareil vidée aussi (décision du propriétaire du 6 décembre) :
      // plus aucun message ni pièce jointe d'aucun salon ; l'état MLS des salons en cours reste.
      // Seulement avec __SALONS__ (et dans les tests) : le site public sans salons n'embarque pas
      // ce module (script d'entrée sous son plafond de check-dist).
      if (__SALONS__ || import.meta.env.MODE === "test") await effacerHistoriqueSalons();
      announce(t("rooms.history.cleared", { n: n + m }));
    } else announce(t("shares.history.cleared", { n }));
  }
  let copie = $state<{ id: string; texte: string } | null>(null);
  async function copierInvitation(p: Partage) {
    const r = await copyText(p.invitation);
    copie = { id: p.id, texte: r === "copied" ? t(p.retour?.mdp ? "shares.invite.copied.mdp" : "shares.invite.copied") : t("shares.copy.manual") };
    announce(copie.texte);
  }
  /**
   * Mot de passe d'un salon créé (D42-113) : masqué par défaut, montré sur demande pour la page
   * en cours seulement (remasqué en la quittant), copié séparément du lien.
   */
  let mdpMontres = $state<Set<string>>(new Set());
  function basculerMdp(p: Partage) {
    const m = new Set(mdpMontres);
    if (m.has(p.id)) m.delete(p.id);
    else m.add(p.id);
    mdpMontres = m;
  }
  async function copierMdp(p: Partage) {
    if (!p.retour?.mdp) return;
    const r = await copyText(p.retour.mdp);
    copie = { id: p.id, texte: r === "copied" ? t("rooms.password.copied") : t("shares.copy.manual") };
    announce(copie.texte);
  }
  const nouveau = $derived(salon ? "/room/new" : "/send");
  /** Lien (envoi ou reçu) sans mot de passe : lien « #l… » (D42-28) ; sinon le mot de passe sera redemandé. */
  const recuSansMdp = (p: Partage) => fragmentRecu(p.lien ?? "").startsWith("#l");

  // Envoyés / Reçus : même clavier que les onglets.
  let vueEnv: HTMLButtonElement | undefined = $state();
  let vueRec: HTMLButtonElement | undefined = $state();
  function choisirVue(v: "envoi" | "recu") {
    if (vue === v) return;
    vue = v;
    onglet = "on";
  }
  function clavierVue(e: KeyboardEvent) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    choisirVue(e.key === "Home" ? "envoi" : e.key === "End" ? "recu" : vue === "envoi" ? "recu" : "envoi");
    (vue === "envoi" ? vueEnv : vueRec)?.focus();
  }

  // Onglets : flèches gauche et droite, Début et Fin (motif « tabs » de l'APG).
  let tabOn: HTMLButtonElement | undefined = $state();
  let tabOff: HTMLButtonElement | undefined = $state();
  function clavier(e: KeyboardEvent) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    onglet = e.key === "Home" ? "on" : e.key === "End" ? "off" : onglet === "on" ? "off" : "on";
    (onglet === "on" ? tabOn : tabOff)?.focus();
  }
</script>

<section class="parts" aria-labelledby="p-title" data-shares-page={sorte} aria-busy={mesPartages.statut === "attente" || mesPartages.statut === "lecture" ? "true" : undefined}>
  <!-- Zone du titre (demande du propriétaire du 4 décembre, points 11 et 13) : « Nouveau partage »
       ou « Nouveau salon », et « Créer un compte » sans compte, toujours au même endroit, que la
       liste soit vide ou longue ; le cadran dessous, relu à chaque retour sur la page. -->
  <PageHeader id="p-title" title={t(salon ? "rooms.title" : "shares.title")} lede={salon ? t(sansCompte ? "rooms.sub.sans" : "rooms.sub") : undefined} bind:titleEl={title}>
    <!-- Partages : plus de phrase sous le titre ni de « Nouveau partage » (redit « Nouveau » de la
         barre et du menu ; décision du propriétaire du 12 décembre). -->
    {#snippet actions()}
      {#if salon}
      <div class="haut">
        <Button variant="primary" onpress={() => navigate(nouveau)}>
          {#snippet icon()}<Plus size={20} strokeWidth={2} />{/snippet}
          {t(salon ? "rooms.new" : "shares.new")}
        </Button>
      </div>
      {/if}
    {/snippet}
  </PageHeader>

  <!-- Sans compte (5 décembre) : liste vide, la carte dit ce que fait un compte, avec « Créer un
       compte » dedans ; avec des partages, un petit rappel sous la liste (rappelCompte). -->
  {#if !salon && sansCompte && liste.length === 0}
    <EmptyState level="p" title={t(__COMPTES__ ? "shares.session.title" : "shares.session.title.seul")} data-shares-session>
      {#snippet art()}<File size={22} strokeWidth={1.6} />{/snippet}
      <!-- Une phrase par cas (9 décembre) : l'effacement est dit par le sous-titre. -->
      {#if __COMPTES__}
        <p class="info-note">{t("shares.session.compte")}</p>
        <a class="act principal inscr" href={href("/account/sign-up")} onclick={(e) => followLink(e, "/account/sign-up")} data-signup>{t("rooms.signup.cta")}</a>
      {/if}
    </EmptyState>
  {/if}

  {#if salon && sansCompte}
    <EmptyState level="p" title={t("rooms.signin.title")} data-rooms-signin>
      {#snippet art()}<MessagesSquare size={22} strokeWidth={1.6} />{/snippet}
      <p>{t("rooms.signin.body")}</p>
      {#if __COMPTES__}<a class="act principal inscr" href={href("/account/sign-up")} onclick={(e) => followLink(e, "/account/sign-up")} data-signup>{t("rooms.signup.cta")}</a>{/if}
    </EmptyState>
  {:else if mesPartages.statut === "indisponible"}
    <EmptyState title={t("shares.unavailable.title")} data-shares-unavailable>
      <p>{t("shares.unavailable.body")}</p>
    </EmptyState>
  {:else if cachee}
    <ConfirmationSalons />
  {:else if mesPartages.statut !== "pret" || mesPartages.mode === "attente"}
    <ul class="list" role="list" aria-label={t("shares.loading")}>
      {#each [0, 1] as k (k)}<li class="skel" aria-hidden="true"></li>{/each}
    </ul>
  {:else}
    <!-- Envoyés / Reçus : petit choix dans la rangée de « En cours / Terminés » (une seule rangée,
         décision du propriétaire du 12 décembre) ; seul au-dessus quand la liste est vide. -->
    {#snippet vues()}
      <div class="tabs vues" role="tablist" aria-label={t("shares.vues")} data-vues>
        <button type="button" role="tab" id="vue-envoi" class="tab vue" aria-selected={vue === "envoi"} aria-controls="vue-panneau" tabindex={vue === "envoi" ? 0 : -1} bind:this={vueEnv} onclick={() => choisirVue("envoi")} onkeydown={clavierVue} data-vue="envoi" aria-label={t("shares.vue.envoi", { n: envois.length })}><Upload size={16} strokeWidth={1.75} aria-hidden="true" /><span class="lg">{t("shares.vue.envoi", { n: envois.length })}</span><span class="ct" aria-hidden="true">{envois.length}</span></button>
        <button type="button" role="tab" id="vue-recu" class="tab vue" aria-selected={vue === "recu"} aria-controls="vue-panneau" tabindex={vue === "recu" ? 0 : -1} bind:this={vueRec} onclick={() => choisirVue("recu")} onkeydown={clavierVue} data-vue="recu" aria-label={t("shares.vue.recu", { n: recus.length })}><Download size={16} strokeWidth={1.75} aria-hidden="true" /><span class="lg">{t("shares.vue.recu", { n: recus.length })}</span><span class="ct" aria-hidden="true">{recus.length}</span></button>
      </div>
    {/snippet}
    {#if avecVues && liste.length === 0}{@render vues()}{/if}
    <div class="vue-panneau" id={avecVues ? "vue-panneau" : undefined} role={avecVues ? "tabpanel" : undefined} aria-labelledby={avecVues ? (vue === "recu" ? "vue-recu" : "vue-envoi") : undefined}>
    {#if liste.length === 0 && !salon && sansCompte}
      <!-- Liste vide sans compte : la carte du dessus suffit (pas deux cartes à la suite). -->
    {:else if liste.length === 0}
      {@const recu = avecVues && vue === "recu"}
      <EmptyState level="p" title={t(salon ? "shares.rooms.empty.title" : recu ? "shares.recus.empty.title" : "shares.files.empty.title")} data-shares-empty={recu ? "recu" : sorte}>
        {#snippet art()}
          {#if salon}<MessagesSquare size={22} strokeWidth={1.6} />{:else if recu}<Download size={22} strokeWidth={1.6} />{:else}<File size={22} strokeWidth={1.6} />{/if}
        {/snippet}
        <!-- Pas de second lien ici : « Nouveau partage » (ou « Nouveau salon ») est déjà en tête de
             page (demande du propriétaire, 1er décembre). -->
        <p class:info-note={!salon}>{t(salon ? "shares.rooms.empty.body" : recu ? "shares.recus.empty.body" : "shares.files.empty.body")}</p>
      </EmptyState>
    {:else}
      <div class="ph">
        {#if avecVues}{@render vues()}{/if}
        <div class="tabs" role="tablist" aria-label={t("shares.tabs")} data-tabs>
          <button type="button" role="tab" id="tab-on" class="tab" aria-selected={onglet === "on"} aria-controls="panneau" tabindex={onglet === "on" ? 0 : -1} bind:this={tabOn} onclick={() => (onglet = "on")} onkeydown={clavier} data-tab="on">{t("shares.tab.on", { n: actifs.length })}</button>
          <button type="button" role="tab" id="tab-off" class="tab" aria-selected={onglet === "off"} aria-controls="panneau" tabindex={onglet === "off" ? 0 : -1} bind:this={tabOff} onclick={() => (onglet = "off")} onkeydown={clavier} data-tab="off">{t("shares.tab.off", { n: termines.length })}</button>
        </div>
        {#if onglet === "off" && termines.length > 0}
          <div data-history-clear>
            <InlineConfirm label={t("shares.history.clear")} message={t(salon ? "rooms.history.confirm" : "shares.history.confirm", { n: termines.length })} confirmLabel={t("shares.history.yes")} cancelLabel={t("shares.history.no")} kind="warn" triggerVariant="ghost" dense onconfirm={effacerHistorique}>
              {#snippet icon()}<Trash2 size={18} strokeWidth={1.75} />{/snippet}
            </InlineConfirm>
          </div>
        {/if}
      </div>
      <!-- Une seule ligne d'état réseau pour la liste (PG-8), annoncée une fois. -->
      {#if erreurListe}<p class="stale" role="status" data-stale>{erreurListe}</p>{/if}
      {#if liste.length >= RECHERCHE_DES}
        <div class="cherche">
          <label for="p-cherche" class="sr-only">{t("shares.search")}</label>
          <input id="p-cherche" type="search" bind:value={recherche} placeholder={t("shares.search")} autocomplete="off" spellcheck="false" data-shares-search />
        </div>
      {/if}
      <div id="panneau" role="tabpanel" aria-labelledby={onglet === "on" ? "tab-on" : "tab-off"} data-panel={onglet}>
        {#if montres.length === 0}
          <p class="vide-onglet">{t(filtre !== "" ? "shares.search.none" : onglet === "on" ? "shares.tab.on.empty" : "shares.tab.off.empty")}</p>
        {:else}
          <ul class="list" role="list">
            {#each montres as p (p.id)}
              {@render carte(p)}
            {/each}
          </ul>
        {/if}
      </div>
    {/if}
    </div>
    {#if !salon && sansCompte && liste.length > 0}
      <div class="rappel" data-shares-session="rappel">
        <p class="info-note">{t("shares.session")}</p>
        {#if __COMPTES__}<a class="act principal" href={href("/account/sign-up")} onclick={(e) => followLink(e, "/account/sign-up")} data-signup>{t("rooms.signup.cta")}</a>{/if}
      </div>
    {/if}
  {/if}
</section>

{#snippet fin(p: Partage, actif: boolean)}
  {#if actif}
    {t("shares.ends", { date: formatDayTime(minute(p.echeance), lang) })} <span class="rel">({t("shares.rel.future", { rel: formatEcart(minute(p.echeance) - minuteCommencee(now), lang) })})</span>
  {:else}
    {@const f = minute(finDe(p, now))}
    {t("shares.ended", { date: formatDayTime(f, lang) })} <span class="rel">({t("shares.rel.past", { rel: formatEcart(now - f, lang) })})</span>
  {/if}
{/snippet}

{#snippet carte(p: Partage)}
  {@const vu = etatVu(p, now)}
  {@const actif = vu === "actif" || vu === "epuise"}
  {@const sal = estSalon(p)}
  {@const recu = p.sorte === "recu"}
  {@const envoi = p.sorte === "envoi"}
  <!-- Échu selon l'horloge de l'appareil, pas encore dit absent par le serveur (PG-13) : « Supprimer » reste. -->
  {@const supprimable = envoi && (actif || aSuivre(p, now))}
  {@const echec = echecTexte(p)}
  {@const finT = finTexte(p, vu, recu)}
  {@const tid = `carte-${p.id}`}
  <li class={["card", { fini: !actif }]} aria-labelledby={tid} data-share-card data-sorte={p.sorte} data-state={vu}>
    <div class="hd">
      <span class={["ic", { salon: sal }]} aria-hidden="true" data-share-icon={sal ? "salon" : recu ? "recu" : "fichier"}>
        {#if sal}<MessagesSquare size={20} strokeWidth={1.75} />{:else if recu}<Download size={20} strokeWidth={1.75} />{:else}<File size={20} strokeWidth={1.75} />{/if}
      </span>
      {#if sal}
        <h3 class="name" id={tid} data-room-name>{#if p.nom}<bdi translate="no">{p.nom}</bdi>{:else}{t("shares.room")}{/if}</h3>
        {#if p.sorte === "salon"}<span class="admin" role="img" aria-label={t("rooms.admin")} title={t("rooms.admin")} data-room-admin><Crown size={16} strokeWidth={1.9} aria-hidden="true" /></span>{/if}
      {:else if p.nom}
        <h3 class="name" id={tid} data-share-title><bdi translate="no">{p.nom}</bdi></h3>
      {:else}
        <h3 class="name" id={tid}>{t("shares.share")}</h3>
      {/if}
      <!-- Toutes les ouvertures prises : « Plus d'ouverture », distinct de « En cours » (PG-19). -->
      <!-- Seul « Plus d'ouverture » reste (PG-19) : « En cours » et « Terminé » redisaient l'onglet. -->
      {#if vu === "epuise"}<span class="tag drained" data-share-tag="epuise">{t("shares.tag.drained")}</span>{/if}
    </div>
    <ul class="m num" role="list">
      <li class="fin" data-share-end>{@render fin(p, actif)}</li>
      {#if p.sorte === "envoi"}
        <li data-opens>{t("shares.opens", { u: p.ouvertures, max: p.ouverturesMax })}</li>
        <li>{t("shares.items", { n: p.elements })} · {formatBytes(p.taille, lang)}</li>
      {:else if recu}
        {#if actif}<li data-recu-vu>{t(p.ouvertures === 0 ? "shares.recu.vu.none" : "shares.recu.vu", { date: formatDayTime(p.vuLe, lang), n: p.ouvertures })}</li>{/if}
        <li>{t("shares.items", { n: p.elements })} · {formatBytes(p.taille, lang)}</li>
      {/if}
    </ul>
    {#if recu && actif && !recuSansMdp(p)}<p class="sub mdp" data-recu-mdp><KeyRound size={16} strokeWidth={1.75} aria-hidden="true" /><span>{t("shares.recu.mdp")}</span></p>{/if}
    {#if vu === "epuise"}<p class="sub">{t("manage.draining")}</p>{/if}
    {#if finT}<p class="sub" data-share-cause={vu === "detruit" ? (p.detruitIci ? "ici" : (p.cause ?? "inconnue")) : vu}>{finT}</p>{/if}
    {#if !actif}<p class="sub info-note">{t("shares.autoremove")}</p>{/if}
    {#if echec}<p class="stale" role="alert" data-destroy-failed>{echec}</p>{/if}
    {#if ouvertureImpossible === p.id}<p class="stale" role="alert">{t("shares.open.unavailable")}</p>{/if}

    {#if actif && p.sorte === "salon" && p.retour}
      <!-- Mot de passe du salon créé (D42-113), gardé scellé avec le retour ; jamais pour un salon rejoint. -->
      <div class="mdp-salon" data-room-password>
        {#if p.retour.mdp}
          <span class="sub">{t("rooms.password")}</span>
          <code data-room-password-value>{mdpMontres.has(p.id) ? p.retour.mdp : "••••••"}</code>
          <button type="button" class="act" aria-pressed={mdpMontres.has(p.id)} onclick={() => basculerMdp(p)} aria-describedby={tid} data-room-password-show>{mdpMontres.has(p.id) ? t("rooms.password.hide") : t("rooms.password.show")}</button>
          <button type="button" class="act" onclick={() => copierMdp(p)} aria-describedby={tid} data-room-password-copy><Copy size={18} strokeWidth={1.75} aria-hidden="true" /><span>{t("rooms.password.copy")}</span></button>
        {:else}
          <p class="sub info-note" data-room-password-absent>{t("rooms.password.absent")}</p>
        {/if}
      </div>
    {/if}

    <!-- Salon actif : « Ouvrir le salon », « Copier l'invitation » et « Détruire le salon » sur une
         seule ligne (demande du 8 décembre) ; l'un sous l'autre seulement sur téléphone. -->
    <div class="acts" class:une-ligne={actif && p.sorte === "salon"}>
      {#if supprimable}
        <!-- Vérifier le contenu (5 décembre 2026) : l'expéditeur entre dans son partage sans compter
             d'ouverture (le lien gardé ; mot de passe redemandé s'il y en a un, jamais gardé) ;
             bouton, pas lien : le secret n'entre jamais dans l'adresse (décision n° 21). -->
        {#if actif && fragmentRecu(p.lien ?? "")}
          <button type="button" class="act principal" onclick={() => ouvrirPartageIci(p)} aria-describedby={tid} data-share-check><ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" /><span>{t("shares.check")}</span></button>
          <button type="button" class="act" onclick={() => copierLien(p)} aria-describedby={tid} data-share-copy><Copy size={18} strokeWidth={1.75} aria-hidden="true" /><span>{t("shares.copy")}</span></button>
        {/if}
        <InlineConfirm label={t("shares.destroy")} message={t("shares.destroy.confirm")} confirmLabel={t("shares.destroy.yes")} kind="danger" triggerVariant="danger-line" dense describedby={tid} onconfirm={() => supprimer(p)}>
          {#snippet icon()}<Trash2 size={18} strokeWidth={1.75} />{/snippet}
        </InlineConfirm>
      {:else if actif && recu}
        <button type="button" class="act principal" onclick={() => ouvrirPartageIci(p)} aria-describedby={tid} data-recu-open><ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" /><span>{t("shares.recu.open")}</span></button>
      {:else if actif}
        <!-- Le créateur rouvre son salon autant qu'il veut (5 décembre), même sans retour gardé :
             mot de passe redemandé une fois, sa place (siège 0) reprise, aucune place en plus. -->
        {#if p.retour || (p.sorte === "salon" && fragmentInvitation(p.invitation))}
          <button type="button" class="act principal" onclick={() => ouvrirSalonIci(fragmentInvitation(p.invitation))} aria-describedby={tid} data-room-open><ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" /><span>{t("rooms.open")}</span></button>
        {/if}
        {#if p.sorte === "salon"}
          <Button variant="secondary" dense onpress={() => copierInvitation(p)} aria-describedby={tid} data-room-copy>
            {#snippet icon()}<Copy size={18} strokeWidth={1.75} />{/snippet}
            {t("shares.invite.copy")}
          </Button>
        {/if}
      {/if}
      <div class="retrait">
        {#if actif && p.sorte === "salon"}
          <!-- Salon créé encore ouvert (SALON-ACCES-9 et 14, campagne d'essais du 6 décembre) : plus
               de « Retirer de la liste » (le salon restait compté dans l'offre, sans plus aucun moyen
               de le fermer) ni de « Gérer le salon » ; « Détruire le salon » ouvre la page du lien
               de gestion, où la destruction est confirmée. -->
          <button type="button" class="act" onclick={() => ouvrirSalonIci(p.gestion.slice(p.gestion.lastIndexOf("#")))} aria-describedby={tid} data-room-manage><Trash2 size={18} strokeWidth={1.75} aria-hidden="true" /><span>{t("shares.room.manage")}</span></button>
        {:else if actif}
          <InlineConfirm label={t(recu ? "shares.recu.remove" : "shares.remove")} message={t(recu ? "shares.recu.remove.confirm" : p.sorte === "rejoint" ? "rooms.remove.confirm.joined" : "shares.remove.confirm")} confirmLabel={t("shares.remove.yes")} kind="warn" triggerVariant="ghost" dense describedby={tid} onconfirm={() => retirer(p)}>
            {#snippet icon()}<X size={18} strokeWidth={1.75} />{/snippet}
          </InlineConfirm>
        {:else}
          <Button variant="ghost" dense aria-label={t("shares.remove.ended.name")} aria-describedby={tid} onpress={() => retirer(p)} data-share-remove>
            {#snippet icon()}<X size={18} strokeWidth={1.75} />{/snippet}
            {t("shares.remove.ended")}
          </Button>
        {/if}
      </div>
    </div>
    {#if copie?.id === p.id}<p class="sub" role="status">{copie.texte}</p>{/if}
  </li>
{/snippet}

<style>
  .parts {
    width: min(100%, 1120px);
    margin-inline: auto;
    padding: 0 var(--sp-4) var(--sp-8);
    display: grid;
    gap: var(--sp-4);
    min-width: 0;
  }
  .ph {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-2) var(--sp-4);
    min-width: 0;
  }
  /* Onglets : contrôle segmenté (pastille qui glisse d'un choix à l'autre). */
  .tabs {
    display: inline-grid;
    grid-auto-flow: column;
    grid-auto-columns: 1fr;
    /* Même marge (4 px) de chaque côté de la pastille, bord fin compris ; pastille plate, sans
       ombre portée qui mangeait la marge du bas (demande du 8 décembre). */
    gap: 4px;
    padding: 4px;
    border-radius: 13px;
    background: var(--surface-1);
    box-shadow: inset 0 0 0 1px var(--hair);
    min-width: 0;
  }
  .tab {
    min-height: 40px;
    padding: 0 16px;
    border: 0;
    border-radius: 9px;
    background: transparent;
    color: var(--text-2);
    font: inherit;
    font-size: var(--fs-small);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    transition:
      background-color var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }
  .tab[aria-selected="true"] {
    background: var(--surface-3);
    color: var(--text);
    box-shadow: inset 0 0 0 1px var(--hair);
  }
  .tab:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 1px;
  }
  @media (hover: hover) {
    .tab:not([aria-selected="true"]):hover {
      color: var(--text);
    }
  }
  /* Envoyés / Reçus (D42-75) : même contrôle segmenté que « En cours » / « Terminés » (demande du
     propriétaire du 4 décembre, point 12), avec une icône. */
  /* Petit choix, à droite de « En cours / Terminés » dans la même rangée (12 décembre). */
  .vues {
    justify-self: start;
    order: 2;
    margin-inline-start: auto;
    padding: 3px;
    border-radius: 11px;
  }
  .vues .tab {
    min-height: 32px;
    padding: 0 10px;
    border-radius: 8px;
    font-weight: 500;
  }
  .vue {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
  }
  /* Zone du titre : cadran sous le chapeau ; boutons à droite, côte à côte. */
  .haut {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-2);
  }
  /* Téléphone : boutons pleine largeur sous le titre, comme l'action seule (PageHeader). */
  @media (max-width: 899px) {
    .haut {
      flex: 1 1 100%;
    }
    /* Base à la largeur du libellé (le bouton principal la reçoit de PageHeader) : sur un écran
       étroit, les boutons passent l'un sous l'autre au lieu de rogner leur texte (5 décembre). */
    .haut > :global(*) {
      flex: 1 1 max-content;
    }
  }
  .vue-panneau {
    display: grid;
    gap: var(--sp-4);
    min-width: 0;
  }
  .sub.mdp {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
  }
  .sub.mdp :global(svg) {
    flex: none;
  }
  .vide-onglet {
    margin: 0;
    padding: var(--sp-5);
    border: 1px dashed var(--hair-2);
    border-radius: var(--r-lg);
    color: var(--text-2);
  }
  .ic {
    display: grid;
    place-items: center;
    flex: none;
    width: 36px;
    height: 36px;
    border-radius: var(--r-md, 12px);
    background: var(--surface-1);
    box-shadow: inset 0 0 0 1px var(--hair);
    color: var(--text-2);
  }
  .ic.salon {
    color: var(--accent-text);
  }
  .list {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--sp-3);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  @media (min-width: 960px) {
    .list {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  .skel {
    height: 150px;
    border-radius: var(--r-xl);
    background: var(--surface-1);
  }
  .card {
    display: grid;
    align-content: start;
    gap: var(--sp-2);
    min-width: 0;
    padding: var(--sp-4);
    border: 1px solid var(--hair-2);
    border-radius: var(--r-xl);
    background: var(--vessel);
    box-shadow: var(--edge-hi);
  }
  .card.fini {
    background: var(--surface-1);
  }
  .hd {
    display: flex;
    align-items: center;
    gap: var(--sp-2) var(--sp-3);
    min-width: 0;
  }
  .name {
    flex: 0 1 auto;
    min-width: 0;
    margin: 0;
    font-size: var(--fs-body, 1rem);
    font-weight: 600;
    color: var(--text);
    overflow-wrap: anywhere;
  }
  .card.fini .name {
    color: var(--text-2);
  }
  /* Couronne : salon créé par la personne (elle en est l'admin). */
  .admin {
    display: grid;
    place-items: center;
    flex: none;
    width: 26px;
    height: 26px;
    border-radius: 8px;
    background: color-mix(in srgb, var(--warn) 14%, transparent);
    color: var(--warn);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--warn) 35%, transparent);
  }
  /* Étiquette d'état : petit carré arrondi, le mot porte l'information (jamais la couleur seule). */
  .tag {
    flex: none;
    margin-inline-start: auto;
    padding: 2px 8px;
    border-radius: 6px;
    font-size: var(--fs-small);
    font-weight: 650;
    line-height: 1.5;
    white-space: nowrap;
  }
  /* Toutes les ouvertures prises (PG-19) : ni vert « En cours », ni grisé « Terminé ». */
  .tag.drained {
    background: var(--warn-tint);
    color: var(--warn);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--warn) 35%, transparent);
  }
  /* Recherche locale (PG-18). */
  .cherche input {
    width: min(100%, 360px);
    min-height: 44px;
    padding: 0 var(--sp-3);
    border: 1px solid var(--hair-2);
    border-radius: 10px;
    background: var(--surface-1);
    color: var(--text);
    font: inherit;
  }
  .cherche input:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 1px;
  }
  .m {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-1) var(--sp-4);
    margin: 0;
    padding: 0;
    list-style: none;
    color: var(--text-2);
  }
  .m .fin {
    flex-basis: 100%;
    color: var(--text);
    font-weight: 600;
  }
  /* Le temps restant ne se coupe jamais : depuis « 12 h 06 min » (PG-20), la ligne entière ne
     tient plus toujours à 402 px ; « (dans …) » passe alors d'un bloc à la ligne suivante. */
  .m .fin .rel {
    white-space: nowrap;
    font-style: italic;
    font-weight: 500;
    color: var(--text-2);
  }
  .card.fini .m .fin {
    color: var(--text-2);
  }
  .num {
    font-variant-numeric: tabular-nums;
  }
  .sub {
    margin: 0;
    color: var(--text-2);
    font-size: var(--fs-small);
    max-width: 62ch;
  }
  .stale {
    margin: 0;
    font-size: var(--fs-small);
    color: var(--warn);
  }
  /* Rangée de boutons : même hauteur (44 px), même forme ; « Retirer » discret, en dernier. */
  .acts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-2);
    padding-top: var(--sp-2);
  }
  .mdp-salon {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-top: 8px;
  }
  .mdp-salon code {
    font-family: var(--font-mono, monospace);
    overflow-wrap: anywhere;
  }
  .act {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--sp-2);
    min-height: 44px;
    padding: 0 14px;
    border: 1px solid var(--hair-2);
    border-radius: 10px;
    background: rgb(var(--fg-rgb) / 0.045);
    color: var(--text);
    font-family: inherit;
    font-size: var(--fs-small);
    font-weight: 560;
    line-height: 1.2;
    text-decoration: none;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    transition:
      background-color var(--dur-fast) var(--ease-out),
      border-color var(--dur-fast) var(--ease-out);
  }
  /* Rappel sans compte, sous la liste : une phrase et « Créer un compte » (5 décembre). */
  .rappel {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-3);
    margin-top: var(--sp-4);
    padding: var(--sp-3) var(--sp-4);
    border-radius: var(--r-lg, 14px);
    background: var(--surface-1);
    box-shadow: inset 0 0 0 1px var(--hair);
  }
  .rappel p {
    flex: 1 1 16rem;
    margin: 0;
    color: var(--text-2);
    font-size: var(--fs-small);
    line-height: var(--lh-small);
  }
  .rappel .act {
    flex: 0 0 auto;
  }
  .inscr {
    justify-self: start;
    margin-top: var(--sp-2);
  }
  .act.principal {
    border-color: color-mix(in srgb, var(--accent-text) 45%, transparent);
    background: var(--accent-tint);
    color: var(--accent-text);
  }
  .act:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  @media (hover: hover) {
    .act:hover {
      background: rgb(var(--fg-rgb) / 0.08);
      border-color: rgb(var(--fg-rgb) / 0.2);
    }
    .act.principal:hover {
      background: color-mix(in srgb, var(--accent-text) 22%, transparent);
    }
  }
  .retrait {
    margin-inline-start: auto;
  }
  /* Salon actif : trois boutons serrés sur une ligne ; s'ils ne tiennent vraiment pas (carte très
     étroite), ils passent à la ligne plutôt que de déborder. */
  .acts.une-ligne > :global(*) {
    flex: 1 1 auto;
  }
  .acts.une-ligne .retrait .act {
    width: 100%;
  }
  .acts.une-ligne .act,
  .acts.une-ligne :global(.btn) {
    gap: 6px;
    padding-inline: 10px;
    white-space: nowrap;
  }
  .acts.une-ligne .retrait {
    margin-inline-start: 0;
  }
  .retrait :global(.btn.ghost) {
    color: var(--text-2);
  }
  @media (forced-colors: active) {
    .vue[aria-selected="true"] {
      border-bottom-color: Highlight;
    }
    .tag,
    .admin {
      border: 1px solid CanvasText;
    }
  }
  @media (max-width: 899px) {
    .parts {
      padding: 0 0 var(--sp-6);
    }
    .card {
      border-radius: var(--r-lg);
    }
  }
  /* Petit écran : chaque bouton sur toute la largeur, dans l'ordre ; la carte reste nette. */
  /* Envoyés / Reçus : l'icône et le nombre seulement (le libellé reste lu par aria-label). */
  .ct {
    display: none;
  }
  @media (max-width: 559px) {
    .ph > [data-history-clear] {
      flex-basis: 100%;
      order: 3;
    }
    .tabs:not(.vues) {
      flex: 1 1 auto;
    }
    .tabs:not(.vues) .tab {
      padding: 0 var(--sp-2);
    }
    .vue .lg {
      display: none;
    }
    .vue .ct {
      display: inline;
    }
    .acts {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
    }
    .acts > :global(*),
    .acts :global(.btn),
    .retrait {
      width: 100%;
    }
    .retrait {
      margin-inline-start: 0;
    }
  }
</style>
