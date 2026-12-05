<script lang="ts">
  // « Partages » (/shares) et « Salons » (/rooms) (spec §33, D42-30 ; deux pages depuis le
  // 28 novembre, décision du propriétaire ; noms courts et listes revues le 3 décembre, D42-73) :
  // une page par sorte, rien de mélangé. Partages : les partages que la personne a ELLE-MÊME
  // envoyés ; sans compte, la liste ne vit que dans l'onglet (une ligne le dit) ; avec un compte,
  // dans son coffre. Salons (D42-69) : seulement AVEC un compte, une seule liste des salons qu'elle
  // a créés (couronne « Vous êtes l'admin ») et de ceux où elle est entrée, avec leur nom et le
  // retour d'un clic, sans mot de passe, tant que le salon dure ; sans compte, la page invite à se
  // connecter. Reçus : voir plus bas (D42-75, avec un compte seulement). Gardés d'office (storage/partages.svelte.ts). Verrou
  // (D42-88, réglé seulement dans Paramètres) : page « Salons » ou « Partages » protégée et verrou
  // fermé (ou son état pas encore lu) : seulement l'écran de déverrouillage compact (VerrouEcran).
  // Page Salons (D42-89) : un petit cadran des salons ouverts (reste = limite de l'offre − ouverts,
  // GET /api/account). Page Partages (D42-91) : le petit cadran de la page d'envoi (partages du jour
  // en Gratuit, Go du mois en Plus et Pro), sans requête qui relierait le compte au pass.
  // D'abord l'état LOCAL (lecture d'IndexedDB, aucune requête) ; puis, page visible, une relecture
  // des envois actifs dont l'état date de plus de 5 min, l'un après l'autre, après une gigue
  // (storage/partages-relecture.ts). Jamais en arrière-plan, aucune boucle.
  // Onglets « En cours (n) » et « Terminés (n) » (3 décembre). Par carte : l'icône du type, le nom,
  // une étiquette d'état en mot (« En cours » en vert, « Terminé » grisé : le mot se lit, la
  // couleur ne fait que l'appuyer), la fin : « Se termine le 3 déc. à 16 h 15 (dans 8 h 26) »,
  // « Terminé le … (il y a …) », le temps entre parenthèses en italique, mis à jour chaque minute ;
  // pour un envoi, les ouvertures, le nombre d'éléments et la taille. Une rangée de boutons de même
  // hauteur, l'action qui retire de la liste discrète, en dernier.
  // Actions, dites pour qui elles comptent :
  //   - « Supprimer le partage » : détruit le partage pour tout le monde (lien de gestion) ;
  //   - « Retirer de la liste » : l'enlève seulement de cette liste (appareil et compte), le partage
  //     ou le salon continue jusqu'à son échéance ;
  //   - « Ouvrir le salon » : y revient d'un clic (retour gardé) ; « Gérer le salon » : la page de
  //     gestion du créateur (elle seule peut le fermer) ;
  //   - terminé : « Retirer » un par un, et « Effacer l'historique » (Oui / Non) retire tous les
  //     terminés de la page, les actifs restent.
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
  import { untrack } from "svelte";
  import { followLink, href, navigate } from "../app/router.svelte";
  import { formatBytes, formatDayTime, formatEcart } from "../i18n/format";
  import { getLang, t } from "../i18n/i18n.svelte";
  import { SALON_PATH } from "../salon/liens";
  import { chargerVerrou, verrou } from "../salon/verrou.svelte";
  import { arreterRelecture, chargerPartages, detruirePartage, mesPartages, relirePartages, retirerPartage, retirerTermines } from "../storage/partages.svelte";
  import { estActif, estSalon, etatVu, finDe, fragmentInvitation, fragmentRecu, type Partage } from "../storage/partages";
  import { announce } from "../ui/announce";
  import Button from "../ui/Button.svelte";
  import { copyText } from "../ui/clipboard";
  import EmptyState from "../ui/EmptyState.svelte";
  import { ArrowRight, Copy, Crown, Download, File, KeyRound, MessagesSquare, Plus, SlidersHorizontal, Trash2, Upload, X } from "../ui/Icon";
  import InlineConfirm from "../ui/InlineConfirm.svelte";
  import PageHeader from "../ui/PageHeader.svelte";
  import VerrouEcran from "./VerrouEcran.svelte";
  import Cadran from "../ui/Cadran.svelte";
  import { cadranPartages, cadranSalons } from "../ui/capacites";
  import { getDemo } from "../app/demo-hooks";
  import { offreGardee, jetonsRestantsLocal } from "../paiement/disponibles";
  import { idbDuNavigateur } from "../paiement/pass";
  import { freeDayToday } from "../index";
  import type { Formule } from "../limits";
  import type { EtatServeur } from "../account/session.svelte";

  // `etatCompte` (D42-89, cadran des salons) : donné par App.svelte, qui le tient de
  // routes/compte/pages.ts (pages.off.ts sans __COMPTES__ : rien du compte n'est construit).
  let { sorte = "envoi", etatCompte }: { sorte?: "envoi" | "salon"; etatCompte?: () => Promise<EtatServeur> } = $props();
  const salon = $derived(sorte === "salon");

  const lang = $derived(getLang());
  let now = $state(Date.now());
  $effect(() => {
    untrack(() =>
      void chargerPartages().then(async () => {
        if (document.visibilityState === "visible") await relirePartages().catch(() => undefined);
      }),
    );
    // Lecture locale de l'état du verrou (D42-88) ; aucune requête.
    void chargerVerrou();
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
        relecture++;
        void relirePartages().catch(() => undefined);
      } else arreterRelecture();
    };
    document.addEventListener("visibilitychange", retour);
    return () => {
      arreterRelecture();
      clearTimeout(id);
      document.removeEventListener("visibilitychange", retour);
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
  const montres = $derived(onglet === "on" ? actifs : termines);
  /**
   * Page protégée (D42-88) et verrou fermé, ou son état pas encore lu (jamais rien montré avant) :
   * seulement l'écran de déverrouillage. Sans compte, aucun verrou.
   */
  const cachee = $derived(mesPartages.mode === "compte" && (verrou.statut === "lecture" || (verrou.statut === "verrouille" && verrou.pages[salon ? "salons" : "partages"])));

  /**
   * Cadrans relus à chaque retour sur la page (point 13 du 4 décembre) : à l'arrivée (la page est
   * remontée après chaque envoi ou création de salon) et quand l'onglet redevient visible.
   */
  let relecture = $state(0);
  // Cadran des salons ouverts (D42-89) : état du compte lu une fois (page Salons, avec un compte).
  let etat = $state.raw<EtatServeur | null>(null);
  $effect(() => {
    if (!salon || sansCompte || !__COMPTES__ || !etatCompte) return;
    void relecture;
    let vivant = true;
    etatCompte()
      .then((e) => void (vivant && (etat = e)))
      .catch(() => undefined);
    return () => void (vivant = false);
  });
  const cadranS = $derived(etat ? cadranSalons(etat) : null);

  // Cadran de la page Partages (D42-91) : le même que sur la page d'envoi (D42-89). Formule lue sur
  // l'appareil seulement (offreGardee : dernier état gardé du pass, aucune requête, rien du
  // compte). Plus, Pro : Go restants estimés sur l'appareil (aucune requête) ; Gratuit : partages
  // restants du jour de cette connexion (GET /api/shares/day-left, sans session). Démo : aucun pass.
  let offreP = $state<Formule | null>(null);
  let goP = $state.raw<{ reste: number; recharge: string } | null>(null);
  let creationsP = $state<number | null>(null);
  $effect(() => {
    if (salon || typeof location === "undefined") return;
    void relecture;
    let vivant = true;
    const idb = getDemo() ? null : idbDuNavigateur();
    void (async () => {
      const o = idb ? await offreGardee(idb).catch(() => null) : null;
      if (!vivant) return;
      if (o && idb) {
        const g = await jetonsRestantsLocal(idb, o).catch(() => null);
        if (vivant) [offreP, goP] = [o, g];
        return;
      }
      offreP = "free";
      // Deux nouveaux essais espacés si la lecture échoue (réseau, 429 passager) : le cadran ne
      // reste pas sur « — » pour un refus d'un instant.
      for (let essai = 0; essai < 3 && vivant; essai++) {
        if (essai) await new Promise((r) => setTimeout(r, 2000 * essai));
        const j = await freeDayToday(location.origin).catch(() => null);
        if (!vivant) return;
        if (j) return void (creationsP = j.creations);
      }
    })();
    return () => void (vivant = false);
  });
  const cadranP = $derived(offreP === null ? null : cadranPartages(offreP, creationsP, goP, lang));

  let title: HTMLHeadingElement | undefined = $state();
  $effect(() => {
    if (title) untrack(() => title?.focus({ preventScroll: true }));
  });

  // L'échéance du serveur est au quart d'heure ; arrondie à la minute pour l'affichage.
  const minute = (ms: number) => Math.round(ms / 60_000) * 60_000;
  const erreurTexte = (p: Partage) => {
    const e = mesPartages.erreurs[p.id];
    return e === "reseau" ? t("shares.err.reseau") : e === "limite" ? t("shares.err.limite") : e === "serveur" ? t("shares.err.serveur") : "";
  };
  /** Lien d'un salon sur CE site (jamais une autre origine, même lue dans le coffre). */
  const lienSalonIci = (p: Partage) => href(SALON_PATH) + fragmentInvitation(p.invitation);
  const lienGestionIci = (p: Partage) => href(SALON_PATH) + p.gestion.slice(p.gestion.lastIndexOf("#"));

  async function supprimer(p: Partage) {
    if (await detruirePartage(p.id)) announce(t("shares.destroyed"));
  }
  async function retirer(p: Partage) {
    await retirerPartage(p.id);
    announce(t("shares.removed"));
  }
  async function effacerHistorique() {
    const n = await retirerTermines(salon ? "salon" : vue === "recu" && avecVues ? "recu" : "envoi");
    if (salon) await retirerTermines("rejoint").then((m) => announce(t("shares.history.cleared", { n: n + m })));
    else announce(t("shares.history.cleared", { n }));
  }
  let copie = $state<{ id: string; texte: string } | null>(null);
  async function copierInvitation(p: Partage) {
    const r = await copyText(p.invitation);
    copie = { id: p.id, texte: r === "copied" ? t("shares.invite.copied") : t("shares.copy.manual") };
    announce(copie.texte);
  }
  const nouveau = $derived(salon ? "/room/new" : "/send");
  /** Lien d'un partage reçu sur CE site (jamais une autre origine, même lue dans le coffre). */
  const lienRecuIci = (p: Partage) => href("/s") + fragmentRecu(p.lien ?? "");
  /** Reçu sans mot de passe : lien « #l… » (D42-28) ; sinon le mot de passe sera redemandé. */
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
  <PageHeader id="p-title" title={t(salon ? "rooms.title" : "shares.title")} lede={t(salon ? "rooms.sub" : mesPartages.mode === "compte" ? "shares.sub.compte" : "shares.sub")} bind:titleEl={title}>
    {#if !cachee}
      {#if salon && cadranS}
        <div class="cadran-tete" data-salons-cadran><Cadran petit id={cadranS.id} lib={cadranS.lib} reste={cadranS.reste} max={cadranS.max} texteReste={cadranS.texteReste} details={cadranS.details} texte={cadranS.texte} /></div>
      {:else if !salon && cadranP}
        <div class="cadran-tete" data-partages-cadran={cadranP.id}><Cadran petit id={cadranP.id} lib={cadranP.lib} reste={cadranP.reste} max={cadranP.max} texteReste={cadranP.texteReste} details={cadranP.details} texte={cadranP.texte} /></div>
      {/if}
    {/if}
    {#snippet actions()}
      <div class="haut">
        {#if __COMPTES__ && sansCompte}
          <a class="act" href={href("/account/sign-up")} onclick={(e) => followLink(e, "/account/sign-up")} data-signup-tete><span>{t("rooms.signup.cta")}</span></a>
        {/if}
        <Button variant="primary" onpress={() => navigate(nouveau)}>
          {#snippet icon()}<Plus size={20} strokeWidth={2} />{/snippet}
          {t(salon ? "rooms.new" : "shares.new")}
        </Button>
      </div>
    {/snippet}
  </PageHeader>

  <!-- Sans compte (point 10) : même carte sur Partages et Salons ; « Créer un compte » est dans la
       zone du titre, « Se connecter » en haut à droite. -->
  {#if !salon && sansCompte}
    <EmptyState level="p" title={t(__COMPTES__ ? "shares.session.title" : "shares.session.title.seul")} data-shares-session>
      {#snippet art()}<File size={22} strokeWidth={1.6} />{/snippet}
      <p>{t("shares.session")}</p>
      {#if __COMPTES__}<p>{t("shares.session.compte")}</p>{/if}
    </EmptyState>
  {/if}

  {#if salon && sansCompte}
    <EmptyState level="p" title={t("rooms.signin.title")} data-rooms-signin>
      {#snippet art()}<MessagesSquare size={22} strokeWidth={1.6} />{/snippet}
      <p>{t("rooms.signin.body")}</p>
      <p>{t("rooms.signin.body2")}</p>
    </EmptyState>
  {:else if mesPartages.statut === "indisponible"}
    <EmptyState title={t("shares.unavailable.title")} data-shares-unavailable>
      <p>{t("shares.unavailable.body")}</p>
    </EmptyState>
  {:else if cachee && verrou.statut !== "lecture"}
    <VerrouEcran page={salon ? "salons" : "partages"} />
  {:else if mesPartages.statut !== "pret" || mesPartages.mode === "attente" || cachee}
    <ul class="list" role="list" aria-label={t("shares.loading")}>
      {#each [0, 1] as k (k)}<li class="skel" aria-hidden="true"></li>{/each}
    </ul>
  {:else}
    {#if avecVues}
      <div class="tabs vues" role="tablist" aria-label={t("shares.vues")} data-vues>
        <button type="button" role="tab" id="vue-envoi" class="tab vue" aria-selected={vue === "envoi"} aria-controls="vue-panneau" tabindex={vue === "envoi" ? 0 : -1} bind:this={vueEnv} onclick={() => choisirVue("envoi")} onkeydown={clavierVue} data-vue="envoi"><Upload size={16} strokeWidth={1.75} aria-hidden="true" /><span>{t("shares.vue.envoi", { n: envois.length })}</span></button>
        <button type="button" role="tab" id="vue-recu" class="tab vue" aria-selected={vue === "recu"} aria-controls="vue-panneau" tabindex={vue === "recu" ? 0 : -1} bind:this={vueRec} onclick={() => choisirVue("recu")} onkeydown={clavierVue} data-vue="recu"><Download size={16} strokeWidth={1.75} aria-hidden="true" /><span>{t("shares.vue.recu", { n: recus.length })}</span></button>
      </div>
    {/if}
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
        <p>{t(salon ? "shares.rooms.empty.body" : recu ? "shares.recus.empty.body" : "shares.files.empty.body")}</p>
      </EmptyState>
    {:else}
      <div class="ph">
        <div class="tabs" role="tablist" aria-label={t("shares.tabs")} data-tabs>
          <button type="button" role="tab" id="tab-on" class="tab" aria-selected={onglet === "on"} aria-controls="panneau" tabindex={onglet === "on" ? 0 : -1} bind:this={tabOn} onclick={() => (onglet = "on")} onkeydown={clavier} data-tab="on">{t("shares.tab.on", { n: actifs.length })}</button>
          <button type="button" role="tab" id="tab-off" class="tab" aria-selected={onglet === "off"} aria-controls="panneau" tabindex={onglet === "off" ? 0 : -1} bind:this={tabOff} onclick={() => (onglet = "off")} onkeydown={clavier} data-tab="off">{t("shares.tab.off", { n: termines.length })}</button>
        </div>
        {#if onglet === "off" && termines.length > 0}
          <div data-history-clear>
            <InlineConfirm label={t("shares.history.clear")} message={t("shares.history.confirm", { n: termines.length })} confirmLabel={t("shares.history.yes")} cancelLabel={t("shares.history.no")} kind="warn" triggerVariant="ghost" dense onconfirm={effacerHistorique}>
              {#snippet icon()}<Trash2 size={18} strokeWidth={1.75} />{/snippet}
            </InlineConfirm>
          </div>
        {/if}
      </div>
      <div id="panneau" role="tabpanel" aria-labelledby={onglet === "on" ? "tab-on" : "tab-off"} data-panel={onglet}>
        {#if montres.length === 0}
          <p class="vide-onglet">{t(onglet === "on" ? "shares.tab.on.empty" : "shares.tab.off.empty")}</p>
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
  {/if}
</section>

{#snippet fin(p: Partage, actif: boolean)}
  {#if actif}
    {t("shares.ends", { date: formatDayTime(minute(p.echeance), lang) })} <span class="rel">({t("shares.rel.future", { rel: formatEcart(minute(p.echeance) - now, lang) })})</span>
  {:else}
    {@const f = minute(finDe(p, now))}
    {t("shares.ended", { date: formatDayTime(f, lang) })} <span class="rel">({t("shares.rel.past", { rel: formatEcart(now - f, lang) })})</span>
  {/if}
{/snippet}

{#snippet carte(p: Partage)}
  {@const vu = etatVu(p, now)}
  {@const actif = vu === "actif" || vu === "epuise"}
  {@const err = erreurTexte(p)}
  {@const sal = estSalon(p)}
  {@const recu = p.sorte === "recu"}
  <li class={["card", { fini: !actif }]} data-share-card data-sorte={p.sorte} data-state={vu}>
    <div class="hd">
      <span class={["ic", { salon: sal }]} aria-hidden="true" data-share-icon={sal ? "salon" : recu ? "recu" : "fichier"}>
        {#if sal}<MessagesSquare size={20} strokeWidth={1.75} />{:else if recu}<Download size={20} strokeWidth={1.75} />{:else}<File size={20} strokeWidth={1.75} />{/if}
      </span>
      {#if sal}
        <h3 class="name" data-room-name>{#if p.nom}<bdi translate="no">{p.nom}</bdi>{:else}{t("shares.room")}{/if}</h3>
        {#if p.sorte === "salon"}<span class="admin" role="img" aria-label={t("rooms.admin")} title={t("rooms.admin")} data-room-admin><Crown size={16} strokeWidth={1.9} aria-hidden="true" /></span>{/if}
      {:else if p.nom}
        <h3 class="name" data-share-title><bdi translate="no">{p.nom}</bdi></h3>
      {:else}
        <h3 class="name">{t("shares.share")}</h3>
      {/if}
      <span class={["tag", actif ? "on" : "off"]} data-share-tag={actif ? "en-cours" : "termine"}>{t(actif ? "shares.tag.on" : "shares.tag.off")}</span>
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
    {#if vu === "detruit"}<p class="sub">{t(recu ? "shares.recu.gone" : p.detruitIci ? "shares.gone.here" : "shares.gone")}</p>{/if}
    {#if !actif}<p class="sub">{t("shares.autoremove")}</p>{/if}
    {#if err}<p class="stale" role="status" data-stale>{err}</p>{/if}

    <div class="acts">
      {#if actif && p.sorte === "envoi"}
        <InlineConfirm label={t("shares.destroy")} message={t("shares.destroy.confirm")} confirmLabel={t("shares.destroy.yes")} kind="danger" triggerVariant="danger-line" dense onconfirm={() => supprimer(p)}>
          {#snippet icon()}<Trash2 size={18} strokeWidth={1.75} />{/snippet}
        </InlineConfirm>
      {:else if actif && recu}
        <a class="act principal" href={lienRecuIci(p)} data-recu-open><ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" /><span>{t("shares.recu.open")}</span></a>
      {:else if actif}
        {#if p.retour}
          <a class="act principal" href={lienSalonIci(p)} data-room-open><ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" /><span>{t("rooms.open")}</span></a>
        {/if}
        {#if p.sorte === "salon"}
          <a class="act" href={lienGestionIci(p)} data-room-manage><SlidersHorizontal size={18} strokeWidth={1.75} aria-hidden="true" /><span>{t("shares.room.manage")}</span></a>
          <Button variant="secondary" dense onpress={() => copierInvitation(p)} data-room-copy>
            {#snippet icon()}<Copy size={18} strokeWidth={1.75} />{/snippet}
            {t("shares.invite.copy")}
          </Button>
        {/if}
      {/if}
      <div class="retrait">
        {#if actif}
          <InlineConfirm label={t(recu ? "shares.recu.remove" : "shares.remove")} message={t(recu ? "shares.recu.remove.confirm" : p.sorte === "rejoint" ? "rooms.remove.confirm.joined" : p.sorte === "salon" ? "shares.remove.confirm.room" : "shares.remove.confirm")} confirmLabel={t("shares.remove.yes")} kind="warn" triggerVariant="ghost" dense onconfirm={() => retirer(p)}>
            {#snippet icon()}<X size={18} strokeWidth={1.75} />{/snippet}
          </InlineConfirm>
        {:else}
          <Button variant="ghost" dense aria-label={t("shares.remove.ended.name")} onpress={() => retirer(p)} data-share-remove>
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
    gap: 2px;
    padding: 3px;
    border-radius: 12px;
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
    box-shadow:
      var(--edge-hi),
      0 1px 2px rgb(0 0 0 / 0.35);
  }
  .tab:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  @media (hover: hover) {
    .tab:not([aria-selected="true"]):hover {
      color: var(--text);
    }
  }
  /* Envoyés / Reçus (D42-75) : même contrôle segmenté que « En cours » / « Terminés » (demande du
     propriétaire du 4 décembre, point 12), avec une icône. */
  .vues {
    justify-self: start;
  }
  .vue {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
  }
  /* Zone du titre : cadran sous le chapeau ; boutons à droite, côte à côte. */
  .cadran-tete {
    justify-self: start;
  }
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
    .haut > :global(*) {
      flex: 1 1 auto;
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
    color: var(--accent);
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
  .tag.on {
    background: var(--accent-tint);
    color: var(--accent);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 35%, transparent);
  }
  .tag.off {
    background: var(--surface-2);
    color: var(--text-2);
    box-shadow: inset 0 0 0 1px var(--hair);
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
  .m .fin .rel {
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
  .act {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--sp-2);
    min-height: 44px;
    padding: 0 14px;
    border: 1px solid var(--hair-2);
    border-radius: 10px;
    background: rgb(255 255 255 / 0.045);
    box-shadow: var(--edge-hi);
    color: var(--text);
    font-size: var(--fs-small);
    font-weight: 560;
    line-height: 1.2;
    text-decoration: none;
    -webkit-tap-highlight-color: transparent;
    transition:
      background-color var(--dur-fast) var(--ease-out),
      border-color var(--dur-fast) var(--ease-out);
  }
  .act.principal {
    border-color: color-mix(in srgb, var(--accent) 45%, transparent);
    background: var(--accent-tint);
    color: var(--accent);
  }
  .act:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  @media (hover: hover) {
    .act:hover {
      background: rgb(255 255 255 / 0.08);
      border-color: rgb(233 236 242 / 0.2);
    }
    .act.principal:hover {
      background: color-mix(in srgb, var(--accent) 22%, transparent);
    }
  }
  .retrait {
    margin-inline-start: auto;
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
  @media (max-width: 559px) {
    .tabs {
      width: 100%;
    }
    .vue {
      flex: 1 1 0;
      min-width: 0;
      padding: 0 var(--sp-2);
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
