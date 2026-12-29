<script lang="ts">
  // « Partages » (/shares ; spec §33, D42-30, D42-73) : ceux que la personne a envoyés et, avec un
  // compte, ceux qu'elle a reçus ; sans compte, la liste ne vit que dans l'onglet (une ligne le
  // dit) ; avec un compte, dans son coffre. Gardés d'office (storage/partages.svelte.ts). Les salons
  // ont leur page (/rooms, routes/salon/ListeSalons.svelte).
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
  // Onglets « En cours (n) », « Ouverts (n) » (12 décembre) et « Terminés (n) »
  // (3 décembre). Par carte : l'icône du type, le nom,
  // une étiquette d'état en mot (« En cours » en vert, « Terminé » grisé : le mot se lit, la
  // couleur ne fait que l'appuyer), la fin : « Se termine le 3 déc. à 16 h 15 (dans 8 h 26) »,
  // « Terminé le … (il y a …) », le temps entre parenthèses en italique, mis à jour chaque minute ;
  // les ouvertures, le nombre d'éléments et la taille. Une rangée de boutons de même hauteur.
  // Actions, dites pour qui elles comptent :
  //   - « Vérifier le contenu » (envoi, 5 décembre 2026) : l'expéditeur entre dans son partage par
  //     le lien gardé, sans compter d'ouverture ; mot de passe redemandé ;
  //   - « Supprimer le partage » : détruit le partage pour tout le monde (lien de gestion) ;
  //   - terminé : « Effacer l'historique » (Oui / Non) retire tous les terminés de la page, les
  //     actifs restent.
  // Une entrée finie est aussi retirée seule 7 jours après sa fin. Jamais le mot de passe.
  // Aucun retrait un par un, ni d'un envoi ni d'un reçu (12 décembre, confirmé pour les
  // reçus le 17 décembre) ; la fin les range seule dans « Terminés », « Effacer l'historique » les retire.
  // Reçus (D42-75, demande du propriétaire du 3 décembre) : AVEC un compte connecté seulement
  // (sans compte, aucun reçu n'est gardé), dans la même liste que les envois depuis le 12 décembre,
  // une icône ↓ dans la carte. Carte d'un reçu : même forme ; l'état est celui du DERNIER passage
  // (ouverture ou retour), dit avec sa date, jamais relu en arrière-plan (aucune requête qui
  // relierait ces partages entre eux ou au compte) ; action « Rouvrir » (le lien gardé ; mot de
  // passe redemandé s'il y en a un, jamais gardé). Supprimer un reçu reste à l'expéditeur, sauf la
  // dernière ouverture permise (D42-22), qui le peut depuis le contenu rouvert.
  import { untrack } from "svelte";
  import { followLink, href, navigate } from "../app/router.svelte";
  import { formatBytes, formatDayTime, formatEcart } from "../i18n/format";
  import { getLang, t } from "../i18n/i18n.svelte";
  import { texteDebit, texteEchecSuppression } from "../ui/debit-texte";
  import { arreterRelecture, chargerPartages, detruirePartage, mesPartages, relirePartages, repriseReseau, retirerTermines } from "../storage/partages.svelte";
  import { estActif, etatVu, finDe, fragmentRecu, type Partage } from "../storage/partages";
  import { aSuivre } from "../storage/partages-relecture";
  import { confierLienPartage } from "../session/open-grant";
  import { announce } from "../ui/announce";
  import { copyText } from "../ui/clipboard";
  import EmptyState from "../ui/EmptyState.svelte";
  import { ArrowRight, Copy, Download, File, KeyRound, Trash2, Upload } from "../ui/Icon";
  import InlineConfirm from "../ui/InlineConfirm.svelte";
  import PageHeader from "../ui/PageHeader.svelte";

  const lang = $derived(getLang());
  let now = $state(Date.now());
  $effect(() => {
    let vivant = true;
    untrack(() =>
      void chargerPartages().then(async () => {
        if (vivant && document.visibilityState === "visible") await relirePartages().catch(() => undefined);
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
      vivant = false;
      arreterRelecture();
      clearTimeout(id);
      document.removeEventListener("visibilitychange", retour);
      window.removeEventListener("online", enLigne);
    };
  });
  // Entrée arrivée pendant que la page est affichée (compte, autre onglet) : suivie elle aussi.
  $effect(() => {
    if (mesPartages.liste.length > 0 && document.visibilityState === "visible") untrack(() => void relirePartages().catch(() => undefined));
  });

  /** Sans compte (D42-73) : la liste vit dans l'onglet. */
  const sansCompte = $derived(mesPartages.mode === "onglet");
  /** Envoyés et reçus ensemble (une icône ↑ / ↓ dans la carte, 12 décembre), dans l'ordre de la
   *  liste (storage/partages.ts trier). */
  const liste = $derived(mesPartages.liste.filter((p) => p.sorte === "envoi" || p.sorte === "recu"));
  const actifs = $derived(liste.filter((p) => estActif(p, now)));
  const termines = $derived(liste.filter((p) => !estActif(p, now)));
  /** « Ouverts » (12 décembre) : envoi ouvert au moins une fois, ou reçu (on ne le
   *  garde qu'après l'avoir ouvert) ; à la fin, il passe seul dans « Terminés ». */
  const ouvert = (p: Partage) => p.sorte === "recu" || (p.sorte === "envoi" && p.ouvertures > 0);
  const enCours = $derived(actifs.filter((p) => !ouvert(p)));
  const ouverts = $derived(actifs.filter(ouvert));
  const onglets = ["on", "open", "off"] as const;
  type Onglet = (typeof onglets)[number];
  let onglet = $state<Onglet>("on");
  /**
   * Recherche locale par nom (PG-18, campagne d'essais du 6 décembre) : dès RECHERCHE_DES entrées
   * dans la vue ; filtre en mémoire, aucune requête. Les noms encore scellés ne sont pas lus.
   */
  const RECHERCHE_DES = 10;
  let recherche = $state("");
  const plie = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();
  const filtre = $derived(liste.length >= RECHERCHE_DES ? plie(recherche.trim()) : "");
  const garde = (p: Partage) => filtre === "" || plie(p.nom).includes(filtre);
  const montres = $derived((onglet === "on" ? enCours : onglet === "open" ? ouverts : termines).filter(garde));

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
      if (ids.size === 0 && onglet !== "off") onglet = "off";
    });
  });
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
    return e ? texteEchecSuppression(e) : "";
  };
  /** Ligne de fin d'un envoi terminé : sa cause (PG-6, PG-13, PG-19). */
  function finTexte(p: Partage, vu: ReturnType<typeof etatVu>, recu: boolean): string {
    if (vu === "expire") return recu ? "" : t(aSuivre(p, now) ? "shares.expired.check" : "shares.expired");
    if (vu !== "detruit") return "";
    if (recu) return t("shares.recu.gone");
    if (p.detruitIci) return t("shares.gone.here");
    return p.cause ? t(`shares.gone.${p.cause}`) : t("shares.gone");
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
  async function effacerHistorique() {
    const n = (await retirerTermines("envoi")) + (await retirerTermines("recu"));
    announce(t("shares.history.cleared", { n }));
  }
  let copie = $state<{ id: string; texte: string } | null>(null);
  /** Lien (envoi ou reçu) sans mot de passe : lien « #l… » (D42-28) ; sinon le mot de passe sera redemandé. */
  const recuSansMdp = (p: Partage) => fragmentRecu(p.lien ?? "").startsWith("#l");

  // Onglets : flèches gauche et droite, Début et Fin (motif « tabs » de l'APG).
  const boutons: Partial<Record<Onglet, HTMLButtonElement>> = {};
  function clavier(e: KeyboardEvent) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const i = onglets.indexOf(onglet);
    const n = onglets.length;
    onglet = onglets[e.key === "Home" ? 0 : e.key === "End" ? n - 1 : (i + (e.key === "ArrowRight" ? 1 : n - 1)) % n];
    boutons[onglet]?.focus();
  }
  const nombre = (o: Onglet) => (o === "on" ? enCours : o === "open" ? ouverts : termines).length;
</script>

<section class="parts" aria-labelledby="p-title" data-shares-page="envoi" aria-busy={mesPartages.statut === "attente" || mesPartages.statut === "lecture" ? "true" : undefined}>
  <!-- Ni phrase sous le titre ni « Nouveau partage » (redit « Nouveau » de la barre et du menu ;
       décision du propriétaire du 12 décembre). -->
  <PageHeader id="p-title" title={t("shares.title")} bind:titleEl={title} />

  <!-- Sans compte (5 décembre) : liste vide, la carte dit ce que fait un compte, avec « Créer un
       compte » dedans ; avec des partages, un petit rappel sous la liste (rappelCompte). -->
  {#if sansCompte && liste.length === 0}
    <EmptyState level="p" title={t(__COMPTES__ ? "shares.session.title" : "shares.session.title.seul")} data-shares-session>
      {#snippet art()}<File size={22} strokeWidth={1.6} />{/snippet}
      <!-- Une phrase par cas (9 décembre) : l'effacement est dit par le sous-titre. -->
      {#if __COMPTES__}
        <p class="info-note">{t("shares.session.compte")}</p>
        <a class="act principal inscr" href={href("/account/sign-up")} onclick={(e) => followLink(e, "/account/sign-up")} data-signup>{t("rooms.signup.cta")}</a>{@render connexion()}
      {/if}
    </EmptyState>
  {/if}

  {#if mesPartages.statut === "indisponible"}
    <EmptyState title={t("shares.unavailable.title")} data-shares-unavailable>
      <p>{t("shares.unavailable.body")}</p>
    </EmptyState>
  {:else if mesPartages.statut !== "pret" || mesPartages.mode === "attente"}
    <ul class="list" role="list" aria-label={t("shares.loading")}>
      {#each [0, 1] as k (k)}<li class="skel" aria-hidden="true"></li>{/each}
    </ul>
  {:else}
    <div class="vue-panneau">
    {#if liste.length === 0 && sansCompte}
      <!-- Liste vide sans compte : la carte du dessus suffit (pas deux cartes à la suite). -->
    {:else if liste.length === 0}
      <EmptyState level="p" title={t("shares.files.empty.title")} data-shares-empty="envoi">
        {#snippet art()}<File size={22} strokeWidth={1.6} />{/snippet}
        <p class="info-note">{t("shares.files.empty.body")}</p>
      </EmptyState>
    {:else}
      <div class="ph">
        <div class="tabs" role="tablist" aria-label={t("shares.tabs")} data-tabs>
          {#each onglets as o (o)}
            <button type="button" role="tab" id="tab-{o}" class="tab" aria-selected={onglet === o} aria-controls="panneau" tabindex={onglet === o ? 0 : -1} bind:this={boutons[o]} onclick={() => (onglet = o)} onkeydown={clavier} data-tab={o}>{t(`shares.tab.${o}`, { n: nombre(o) })}</button>
          {/each}
        </div>
        {#if onglet === "off" && termines.length > 0}
          <div data-history-clear>
            <InlineConfirm label={t("shares.history.clear")} message={t("shares.history.confirm", { n: termines.length })} confirmLabel={t("shares.history.yes")} cancelLabel={t("shares.history.no")} kind="warn" triggerVariant="ghost" dense onconfirm={effacerHistorique}>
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
      <div id="panneau" role="tabpanel" aria-labelledby="tab-{onglet}" data-panel={onglet}>
        {#if montres.length === 0}
          <p class="vide-onglet">{t(filtre !== "" ? "shares.search.none" : `shares.tab.${onglet}.empty`)}</p>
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
    {#if sansCompte && liste.length > 0}
      <div class="rappel" data-shares-session="rappel">
        <p class="info-note">{t("shares.session")}</p>
        {#if __COMPTES__}<a class="act principal" href={href("/account/sign-up")} onclick={(e) => followLink(e, "/account/sign-up")} data-signup>{t("rooms.signup.cta")}</a>{@render connexion()}{/if}
      </div>
    {/if}
  {/if}
</section>

{#snippet connexion()}
  <a class="act inscr" href={href("/account/sign-in")} onclick={(e) => followLink(e, "/account/sign-in")} data-signin>{t("account.login.title")}</a>
{/snippet}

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
  {@const recu = p.sorte === "recu"}
  {@const envoi = p.sorte === "envoi"}
  <!-- Échu selon l'horloge de l'appareil, pas encore dit absent par le serveur (PG-13) : « Supprimer » reste. -->
  {@const supprimable = envoi && (actif || aSuivre(p, now))}
  {@const echec = echecTexte(p)}
  {@const finT = finTexte(p, vu, recu)}
  {@const tid = `carte-${p.id}`}
  <li class={["card", { fini: !actif }]} aria-labelledby={tid} data-share-card data-sorte={p.sorte} data-state={vu}>
    <div class="hd">
      <span class="ic" aria-hidden="true" data-share-icon={recu ? "recu" : "envoi"} title={t(recu ? "shares.dir.recu" : "shares.dir.envoi")}>
        {#if recu}<Download size={20} strokeWidth={1.75} />{:else}<Upload size={20} strokeWidth={1.75} />{/if}
      </span>
      {#if p.nom}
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
      {#if actif && recu}
        <li data-recu-vu>{t(p.ouvertures === 0 ? "shares.recu.vu.none" : "shares.recu.vu", { date: formatDayTime(p.vuLe, lang), n: p.ouvertures })}</li>
      {:else if actif}
        <li data-opens>{t("shares.opens", { u: p.ouvertures, max: p.ouverturesMax })}</li>
      {/if}
      <li>{t("shares.items", { n: p.elements })} · {formatBytes(p.taille, lang)}</li>
    </ul>
    {#if recu && actif && !recuSansMdp(p)}<p class="sub mdp" data-recu-mdp><KeyRound size={16} strokeWidth={1.75} aria-hidden="true" /><span>{t("shares.recu.mdp")}</span></p>{/if}
    {#if vu === "epuise"}<p class="sub">{t("manage.draining")}</p>{/if}
    {#if finT}<p class="sub" data-share-cause={vu === "detruit" ? (p.detruitIci ? "ici" : (p.cause ?? "inconnue")) : vu}>{finT}</p>{/if}
    {#if !actif}<p class="sub info-note">{t("shares.autoremove")}</p>{/if}
    {#if echec}<p class="stale" role="alert" data-destroy-failed>{echec}</p>{/if}
    {#if ouvertureImpossible === p.id}<p class="stale" role="alert">{t("shares.open.unavailable")}</p>{/if}

    {#if supprimable || actif}
      <div class="acts">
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
        {:else if actif}
          <button type="button" class="act principal" onclick={() => ouvrirPartageIci(p)} aria-describedby={tid} data-recu-open><ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" /><span>{t("shares.recu.open")}</span></button>
        {/if}
      </div>
    {/if}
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
  /* Rangée de boutons : même hauteur (44 px), même largeur, centrés (12 décembre). */
  .acts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding-top: var(--sp-2);
  }
  .acts > :global(*) {
    flex: 1 1 auto;
  }
  .acts :global(:is(.btn, .act)) {
    gap: 6px;
    padding-inline: 10px;
    white-space: nowrap;
  }
  .acts > :global(* > .btn) {
    width: 100%;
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
  @media (forced-colors: active) {
    .tag {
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
  /* Petit écran : contenu de la carte centré, boutons l'un sous l'autre sur toute la largeur. */
  @media (max-width: 559px) {
    .ph {
      justify-content: center;
    }
    .ph > [data-history-clear] {
      flex-basis: 100%;
      order: 3;
    }
    .tabs {
      width: 100%;
    }
    .tabs .tab {
      padding: 0 var(--sp-2);
    }
    .card {
      justify-items: center;
      text-align: center;
    }
    .hd,
    .m {
      justify-content: center;
    }
    .acts {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      width: 100%;
    }
  }
</style>
