<script lang="ts">
  // Colonne « Salons » de l'écran de messagerie (conception du 9 décembre, §1), sur le modèle d'une
  // messagerie connue (disposition et usages seulement ; ni son logo ni ses couleurs) : en tête
  // « Salons », « + » (nouveau salon) et la recherche, sans filtres ; la liste des salons ; en
  // pied de colonne (ordinateur), ma pastille, mon pseudo, le logo (retour au site) et ⚙. Une
  // ligne : pastille du salon, nom, couronne si je l'ai créé, aperçu du dernier message, heure ou
  // « hier », pastille du nombre de non-lus. Tri : le plus récemment
  // actif d'abord (liste de conversations, pas un menu : pas d'ordre alphabétique). L'aperçu et les
  // non-lus ne viennent que de messages déjà déchiffrés sur l'appareil (ouvert.svelte.ts).
  // Données de la liste : celles de l'ancienne page « Salons » (storage/partages.svelte.ts), avec
  // la confirmation par passkey quand la liste est fermée (décision du 6 décembre).
  import { untrack } from "svelte";
  import { followLink, href, navigate } from "../../app/router.svelte";
  import { accountFlag } from "../../app/account-flag.svelte";
  import { formatClock } from "../../i18n/format";
  import { getLang, t } from "../../i18n/i18n.svelte";
  import { effacerHistorique as effacerHistoriqueSalons } from "../../salon/historique";
  import { confirmation } from "../../salon/confirmation.svelte";
  import { arreterRelecture, chargerPartages, mesPartages, relirePartages, repriseReseau, retirerPartage, retirerTermines } from "../../storage/partages.svelte";
  import { estActif, estSalon, type Partage } from "../../storage/partages";
  import { texteDebit } from "../../ui/debit-texte";
  import { announce } from "../../ui/announce";
  import InlineConfirm from "../../ui/InlineConfirm.svelte";
    import Logo from "../../ui/Logo.svelte";
  import { BellOff, Crown, Hourglass, Plus, Search, Trash2, X } from "../../ui/Icon";
  import ConfirmationSalons from "../ConfirmationSalons.svelte";
  import DecorVerrou from "./DecorVerrou.svelte";
  import { initiale, teinteSalon } from "./teinte";
  import Anneau from "./Anneau.svelte";
  import { partRestante } from "./temps";
  import Reglages from "./Reglages.svelte";
  import { apercus, brouillons, oublierApercus, ouvrable, ouvrirSalon, purgerApercus, salonOuvert, sourdines } from "./ouvert.svelte";
  import { SILENCE_TOUJOURS } from "../../salon/son";
  import { sorteJour } from "./fil";

  /** Écran affiché : dans un salon (ordinateur), en ouvrir un autre remplace l'entrée d'historique. */
  let { ecran }: { ecran: "salons" | "salon" | "salonnouveau" } = $props();
  const dansSalon = $derived(ecran === "salon");
  const lang = $derived(getLang());

  let now = $state(Date.now());
  $effect(() => {
    untrack(() =>
      void chargerPartages().then(async () => {
        if (document.visibilityState === "visible") await relirePartages().catch(() => undefined);
      }),
    );
    let id: ReturnType<typeof setTimeout>;
    const tic = () => {
      now = Date.now();
      id = setTimeout(tic, 60_000 - (now % 60_000) + 50);
    };
    id = setTimeout(tic, 60_000 - (now % 60_000) + 50);
    const retour = () => {
      if (document.visibilityState === "visible") {
        now = Date.now();
        void relirePartages().catch(() => undefined);
      } else arreterRelecture();
    };
    document.addEventListener("visibilitychange", retour);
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

  const sansCompte = $derived(mesPartages.mode === "onglet");
  /** Liste fermée (aucune clé de la liste sur l'appareil) : seulement la carte de confirmation. */
  const cachee = $derived(mesPartages.mode === "compte" && confirmation.statut === "fermee");
  // Liste fermée ou compte quitté : les aperçus déjà déchiffrés sont oubliés.
  $effect(() => {
    if (cachee || sansCompte) untrack(oublierApercus);
  });

  // Un message effacé quitte aussi la liste, à l'heure (l'horloge `now` ne bat qu'à la minute).
  $effect.pre(() => {
    purgerApercus(Date.now());
    const fins = Object.values(apercus).flatMap((a) => (a.finMs === null ? [] : [a.finMs]));
    if (fins.length === 0) return;
    const id = setTimeout(() => purgerApercus(Date.now()), Math.max(0, Math.min(...fins) - Date.now()) + 50);
    return () => clearTimeout(id);
  });

  const salons = $derived(mesPartages.liste.filter(estSalon));
  const activite = (p: Partage) => apercus[p.id]?.ms ?? p.creeLe;
  let recherche = $state("");
  const plie = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();
  const cle = $derived(plie(recherche.trim()));
  const nomDe = (p: Partage) => p.nom || t("shares.room");
  const montres = $derived(
    salons
      .filter((p) => cle === "" || plie(nomDe(p)).includes(cle))
      .sort((a, b) => Number(estActif(b, now)) - Number(estActif(a, now)) || activite(b) - activite(a)),
  );
  const termines = $derived(salons.filter((p) => !estActif(p, now)));

  /** Surveillance en échec : UNE ligne pour la liste. */
  const erreurListe = $derived.by(() => {
    const es = salons.map((p) => mesPartages.erreurs[p.id]).filter((e) => e !== undefined);
    const e = es.includes("reseau") ? "reseau" : es.includes("debit") ? "debit" : es.includes("limite") ? "limite" : es.includes("serveur") ? "serveur" : null;
    if (e === "debit") return `${t("shares.err.debit")} ${texteDebit()}`;
    return e ? t(`shares.err.${e}`) : "";
  });

  /** « 14:32 », « Hier », sinon le jour court. */
  function quand(ms: number): string {
    const s = sorteJour(ms, now);
    if (s === "today") return formatClock(ms, lang);
    if (s === "yesterday") return t("salon.room.jour.yesterday");
    return new Intl.DateTimeFormat(lang, { day: "numeric", month: "short" }).format(ms);
  }
  /** Couleur de la pastille d'un salon : stable, tirée de son identifiant local (jamais envoyé). */
  /** Moins d'une heure avant l'effacement : « ⌛ 42 min » à la place de l'heure (12 décembre). */
  function bientot(p: Partage): string {
    const reste = p.echeance - now;
    return reste > 0 && reste < 3_600_000 ? t("salons.reste.min", { n: Math.max(1, Math.ceil(reste / 60_000)) }) : "";
  }


  async function retirer(p: Partage): Promise<void> {
    await retirerPartage(p.id);
    announce(t("shares.removed"));
  }
  async function effacerHistorique(): Promise<void> {
    const n = (await retirerTermines("salon")) + (await retirerTermines("rejoint"));
    if (__SALONS__ || import.meta.env.MODE === "test") await effacerHistoriqueSalons();
    announce(t("rooms.history.cleared", { n }));
  }
  function ouvrir(p: Partage): void {
    if (p.id === salonOuvert.id && dansSalon) return;
    ouvrirSalon(p, dansSalon);
  }

  let titre: HTMLElement | undefined = $state();
  $effect(() => {
    if (titre && ecran === "salons") untrack(() => titre?.focus({ preventScroll: true }));
  });
  const pseudo = $derived(accountFlag.pseudo ?? "");
</script>

<section class="liste" aria-labelledby="salons-titre" data-salons-liste data-shares-page="salon" aria-busy={mesPartages.statut === "attente" || mesPartages.statut === "lecture" ? "true" : undefined}>
  <header class="tete-liste">
    <!-- Titre de la page sur « Salons » ; à côté d'un salon ou de la création (ordinateur), la page a
         déjà son titre : un seul h1. -->
    <!-- Logo à côté du titre : retour au site (12 décembre ; il était dans le pied de colonne). -->
    <a class="logo" href={href("/")} onclick={(e) => followLink(e, "/")} aria-label={t("salons.site")} title={t("salons.site")} data-salons-site><Logo variant="mark" /></a>
    <svelte:element this={ecran === "salons" ? "h1" : "h2"} id="salons-titre" class="titre-liste" tabindex="-1" bind:this={titre} data-large-title>{t("rooms.title")}</svelte:element>
    <div class="actions">
      <span class="reglages-haut"><Reglages haut /></span>
      {#if !sansCompte}
        <!-- Bouton plein, menthe (13 décembre) : « + Nouveau salon » sur ordinateur, rond sous le pouce sur téléphone. -->
        <a class="nouveau" href={href("/room/new")} onclick={(e) => followLink(e, "/room/new")} aria-label={t("rooms.new")} data-salons-nouveau><Plus size={20} strokeWidth={2.2} aria-hidden="true" /><span class="lib" aria-hidden="true">{t("rooms.new")}</span></a>
      {/if}
    </div>
  </header>

  {#if sansCompte}
    <div class="carte" data-rooms-signin>
      <p class="t">{t("rooms.signin.title")}</p>
      <p class="info-note">{t("rooms.signin.body")}</p>
      {#if __COMPTES__}<a class="bouton" href={href("/account/sign-up")} onclick={(e) => followLink(e, "/account/sign-up")} data-signup>{t("rooms.signup.cta")}</a>
        <a class="connexion" href={href("/account/sign-in")} onclick={(e) => followLink(e, "/account/sign-in")} data-signin>{t("account.login.title")}</a>{/if}
    </div>
  {:else if mesPartages.statut === "indisponible"}
    <p class="vide info-note" data-shares-unavailable>{t("shares.unavailable.body")}</p>
  {:else if cachee}
    <!-- Liste fermée (13 décembre) : la liste dessinée, floutée et voilée, sans aucune donnée
         (DecorVerrou) ; la demande de passkey au centre de la colonne. -->
    <div class="confirmer" data-salons-verrou><DecorVerrou colonne /><span class="voile" aria-hidden="true"></span><ConfirmationSalons /></div>
  {:else}
    <div class="outils">
      <div class="cherche">
        <Search size={18} aria-hidden="true" />
        <label for="salons-cherche" class="sr-only">{t("salons.chercher")}</label>
        <input id="salons-cherche" type="search" bind:value={recherche} placeholder={t("salons.chercher")} autocomplete="off" spellcheck="false" data-salons-chercher />
      </div>
    </div>
    {#if erreurListe}<p class="stale" role="status" data-stale>{erreurListe}</p>{/if}
    <div class="defile">
      {#if mesPartages.statut !== "pret" || mesPartages.mode === "attente"}
        <ul class="lignes" role="list" aria-label={t("shares.loading")}>
          {#each [0, 1, 2] as k (k)}<li class="squelette" aria-hidden="true"></li>{/each}
        </ul>
      {:else if salons.length === 0}
        <!-- Liste vide (13 décembre) : un dessin, une phrase, et « Nouveau salon » ici seulement. -->
        <div class="vide-liste" data-shares-empty="salon">
          <svg class="dessin" viewBox="0 0 132 104" aria-hidden="true"><rect x="8" y="10" width="80" height="54" rx="20" fill="var(--accent-tint)" /><path d="M26 62l-8 14 20-14z" fill="var(--accent-tint)" /><circle cx="32" cy="37" r="4" fill="var(--accent-text)" /><circle cx="48" cy="37" r="4" fill="var(--accent-text)" opacity=".55" /><circle cx="64" cy="37" r="4" fill="var(--accent-text)" opacity=".25" /><rect x="48" y="40" width="76" height="50" rx="20" fill="var(--surface-1)" stroke="var(--hair)" /><g stroke="var(--accent-text)" stroke-width="2.4" fill="none" stroke-linecap="round"><rect x="76" y="60" width="20" height="16" rx="4" /><path d="M80 60v-4a6 6 0 0 1 12 0v4" /></g></svg>
          <p class="t">{t("shares.rooms.empty.title")}</p>
          <p class="corps-vide">{t("shares.rooms.empty.body")}</p>
          <a class="cta" href={href("/room/new")} onclick={(e) => followLink(e, "/room/new")} data-salons-nouveau-vide><Plus size={18} strokeWidth={2.2} aria-hidden="true" />{t("rooms.new")}</a>
        </div>
      {:else if montres.length === 0}
        <p class="vide info-note">{t("shares.search.none")}</p>
      {:else}
        <ul class="lignes" role="list">
          {#each montres as p (p.id)}
            {@const actif = estActif(p, now)}
            {@const a = apercus[p.id]}
            {@const peut = actif && ouvrable(p)}
            {@const courant = dansSalon && salonOuvert.id === p.id}
            {@const brouillon = !!brouillons[p.id] && !courant}
            {@const sourdine = actif && (sourdines[p.id] === SILENCE_TOUJOURS || (sourdines[p.id] ?? 0) > now)}
            <li class={["ligne", { courant, fini: !actif, neuf: !!a && a.nonLus > 0 }]} data-share-card data-sorte={p.sorte} data-state={actif ? "actif" : "termine"}>
              <button type="button" class="ouvrir" disabled={!peut} aria-current={courant ? "true" : undefined} onclick={() => ouvrir(p)} data-room-open>
                <span class={["pastille", `c${teinteSalon(p.id)}`]} aria-hidden="true">{initiale(nomDe(p), lang)}{#if actif}<Anneau part={partRestante(p.creeLe, p.echeance, now)} rayon={35} />{/if}</span>
                <span class="corps">
                  <span class="haut">
                    <span class="nom" data-room-name>{#if p.nom}<bdi translate="no">{p.nom}</bdi>{:else}{t("shares.room")}{/if}</span>
                    {#if p.sorte === "salon"}<span class="couronne" role="img" aria-label={t("rooms.admin")} title={t("rooms.admin")} data-room-admin><Crown size={14} strokeWidth={2} aria-hidden="true" /></span>{/if}
                    {#if actif && bientot(p)}<span class="quand num bientot" data-salon-bientot><Hourglass size={12} strokeWidth={2} aria-hidden="true" />{bientot(p)}</span>{:else}<span class={["quand num", { neuf: !!a && a.nonLus > 0 }]}>{quand(actif ? activite(p) : p.finLe || p.echeance)}</span>{/if}
                  </span>
                  <!-- Sans aperçu ni marque, pas de seconde ligne vide : le nom au milieu (audit visuel B16). -->
                  {#if !actif || brouillon || a || sourdine}
                    <span class="bas">
                      {#if !actif || brouillon || a}<span class="apercu" data-salon-apercu>{#if !actif}{t("salons.termine")}{:else if brouillon}<span class="brouillon" data-salon-brouillon>{t("salons.brouillon")}</span> <bdi>{brouillons[p.id]}</bdi>{:else if a}<bdi>{a.texte}</bdi>{/if}</span>{/if}
                      {#if sourdine}<span class="sourdine" role="img" aria-label={t("salons.sourdine")} title={t("salons.sourdine")} data-salon-sourdine><BellOff size={16} strokeWidth={2} aria-hidden="true" /></span>{/if}
                      {#if a && a.nonLus > 0}<span class="nonlus num" data-salon-nonlus>{a.nonLus}<span class="sr-only"> {t("salons.nonlus.sr", { n: a.nonLus })}</span></span>{/if}
                    </span>
                  {/if}
                </span>
              </button>
              {#if !actif}
                <button type="button" class="retirer" aria-label={`${t("shares.remove.ended.name")} : ${nomDe(p)}`} onclick={() => retirer(p)} data-share-remove><X size={18} aria-hidden="true" /></button>
              {/if}
            </li>
          {/each}
        </ul>
        {#if termines.length > 0}
          <div class="historique" data-history-clear>
            <InlineConfirm label={t("shares.history.clear")} message={t("rooms.history.confirm", { n: termines.length })} confirmLabel={t("shares.history.yes")} cancelLabel={t("shares.history.no")} kind="warn" triggerVariant="ghost" dense onconfirm={effacerHistorique}>
              {#snippet icon()}<Trash2 size={18} strokeWidth={1.75} />{/snippet}
            </InlineConfirm>
          </div>
        {/if}
      {/if}
    </div>
  {/if}

  <!-- Pied de colonne (ordinateur et tablette) : ma pastille, mon pseudo, le logo (retour au site) et ⚙. -->
  <footer class="profil" data-salons-profil>
    <span class="moi" aria-hidden="true">{[...pseudo.trim()][0]?.toLocaleUpperCase(lang) ?? "?"}</span>
    <span class="pseudo"><bdi translate="no">{pseudo}</bdi></span>
    <Reglages />
  </footer>
</section>

<style>
  .liste {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    background: var(--bg);
    container-type: inline-size;
  }
  .tete-liste {
    display: flex;
    align-items: center;
    justify-content: space-between;
    /* Aéré (13 décembre) : de l'air autour du titre, de « Nouveau salon » et de la recherche. */
    gap: var(--sp-3);
    padding: 20px 16px 14px 18px;
  }
  .titre-liste {
    margin: 0;
    font-size: 1.5rem;
    font-weight: 700;
    letter-spacing: -0.01em;
    outline: none;
  }
  @media (max-width: 767px) {
    .titre-liste {
      font-size: 1.875rem;
      letter-spacing: -0.02em;
    }
  }
  .actions {
    display: flex;
    align-items: center;
    gap: 2px;
  }
  .outils {
    display: grid;
    gap: 10px;
    padding: 0 16px 14px;
  }
  .cherche {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 40px;
    padding: 0 12px;
    border-radius: 999px;
    background: var(--surface-3);
    color: var(--text-2);
  }
  .cherche:focus-within {
    outline: 2px solid var(--accent-text);
    outline-offset: 1px;
  }
  .cherche input {
    flex: 1;
    min-width: 0;
    min-height: 40px;
    border: 0;
    background: transparent;
    color: var(--text);
    font: inherit;
    outline: none;
  }
  .defile {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  /* Bouton « Nouveau salon » (13 décembre) : action principale de l'écran, pleine et menthe. */
  .nouveau {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 38px;
    padding: 0 14px 0 10px;
    border-radius: 12px;
    background: var(--accent);
    color: var(--on-accent);
    font-size: 0.875rem;
    font-weight: 640;
    text-decoration: none;
    white-space: nowrap;
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.35),
      0 6px 14px -6px rgb(var(--accent-rgb) / 0.6);
    transition:
      background-color var(--dur-fast) var(--ease-out),
      transform var(--dur-press) var(--ease-out);
  }
  .nouveau:active {
    transform: scale(0.97);
  }
  .nouveau:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  @media (hover: hover) {
    .nouveau:hover {
      background: var(--accent-hover);
    }
  }
  /* Colonne étroite (13 décembre, « Nouvelle discussion » coupé) : le « + » seul, le nom reste
     dans aria-label. */
  @container (max-width: 420px) {
    .nouveau {
      width: 38px;
      padding: 0;
      justify-content: center;
    }
    .nouveau .lib {
      display: none;
    }
  }
  /* Téléphone : rond menthe en bas à droite, au-dessus de la barre d'onglets. */
  @media (max-width: 767px) {
    .nouveau {
      position: fixed;
      z-index: 20;
      inset-inline-end: max(20px, env(safe-area-inset-right));
      bottom: calc(76px + 16px + env(safe-area-inset-bottom, 0px));
      width: 58px;
      height: 58px;
      padding: 0;
      justify-content: center;
      border-radius: 20px;
      box-shadow: 0 10px 24px -8px rgb(var(--accent-rgb) / 0.7);
    }
    .nouveau .lib {
      display: none;
    }
    .nouveau :global(svg) {
      width: 26px;
      height: 26px;
    }
  }
  .lignes {
    list-style: none;
    margin: 0;
    display: grid;
    gap: 6px;
    padding: 2px 12px 12px;
  }
  .ligne {
    position: relative;
    display: flex;
    align-items: center;
    border-radius: 14px;
    /* Fond gris pour chaque salon ; vert quand il a des messages non lus (13 décembre). */
    background: rgb(var(--fg-rgb) / 0.045);
    transition:
      background-color var(--dur-fast) var(--ease-out),
      box-shadow var(--dur-fast) var(--ease-out);
  }
  .ligne.neuf {
    background: var(--accent-tint);
  }
  .ouvrir {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 68px;
    padding: 10px;
    border-radius: 14px;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .ouvrir:disabled {
    cursor: default;
  }
  .ouvrir:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: -2px;
  }
  @media (hover: hover) {
    .ouvrir:not(:disabled):hover {
      background: rgb(var(--fg-rgb) / 0.05);
    }
  }
  /* Salon ouvert : la carte se soulève, blanche sur le gris de la liste (13 décembre). */
  .ligne.courant {
    background: var(--surface-1);
    box-shadow:
      0 1px 2px rgb(var(--shadow-rgb) / 0.06),
      0 6px 16px -6px rgb(var(--shadow-rgb) / 0.18);
  }
  .pastille {
    position: relative;
    flex: none;
    display: grid;
    place-items: center;
    width: 46px;
    height: 46px;
    border-radius: 15px;
    background: var(--pc, var(--surface-3));
    color: var(--on-pseudo);
    font-size: 1.125rem;
    font-weight: 700;
  }
  .fini .pastille {
    opacity: 0.55;
  }
  .corps {
    flex: 1;
    min-width: 0;
    display: grid;
    gap: 2px;
    padding-block: 2px;
  }
  .haut,
  .bas {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .nom {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
    color: var(--text);
  }
  .couronne {
    flex: none;
    display: inline-flex;
    color: var(--accent-text);
  }
  .quand {
    flex: none;
    margin-inline-start: auto;
    color: var(--text-2);
    font-size: 0.75rem;
    white-space: nowrap;
  }
  .quand.neuf {
    color: var(--accent-text);
    font-weight: 600;
  }
  .apercu {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-2);
    font-size: 0.875rem;
  }
  .nonlus {
    flex: none;
    display: grid;
    place-items: center;
    min-width: 22px;
    height: 22px;
    padding: 0 6px;
    border-radius: 999px;
    background: var(--accent);
    color: var(--on-accent);
    font-size: 0.75rem;
    font-weight: 700;
  }
  .retirer {
    flex: none;
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    margin-inline-end: 8px;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--text-2);
    cursor: pointer;
  }
  .retirer:focus-visible {
    outline: 2px solid var(--accent-text);
  }
  .historique {
    padding: 8px 16px;
  }
  .squelette {
    height: 64px;
    margin: 8px 16px;
    border-radius: 12px;
    background: var(--surface-3);
  }
  .vide,
  .stale {
    margin: 8px 16px;
  }
  .vide-liste,
  .carte {
    display: grid;
    justify-items: center;
    gap: 6px;
    padding: 32px 24px;
    text-align: center;
  }
  .vide-liste {
    padding-block: 48px;
  }
  .dessin {
    width: 132px;
    height: 104px;
    margin-bottom: 8px;
  }
  .corps-vide {
    max-width: 17rem;
    color: var(--text-2);
    font-size: 0.9375rem;
    line-height: 1.45;
  }
  .vide-liste .t {
    font-size: 1.125rem;
  }
  .cta {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    margin-top: 12px;
    padding: 0 18px 0 14px;
    border-radius: 12px;
    background: var(--accent);
    color: var(--on-accent);
    font-weight: 620;
    text-decoration: none;
  }
  .cta:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  /* Liste vide : « Nouveau salon » n'est que dans le message du milieu (une information, un endroit). */
  .liste:has([data-shares-empty="salon"]) .nouveau {
    display: none;
  }
  .brouillon {
    color: var(--accent-text);
    font-weight: 600;
  }
  .sourdine {
    display: inline-flex;
    flex: none;
    margin-inline-start: auto;
    color: var(--text-3);
  }
  .t {
    margin: 0;
    font-weight: 600;
  }
  .vide-liste p,
  .carte p {
    margin: 0;
  }
  .bouton {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    margin-top: 8px;
    padding: 0 18px;
    border-radius: 999px;
    background: var(--accent);
    color: var(--on-accent);
    font-weight: 600;
    text-decoration: none;
  }
  .connexion {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    padding: 0 12px;
    color: var(--accent-text);
    font-weight: 600;
  }
  .confirmer {
    position: relative;
    isolation: isolate;
    flex: 1;
    display: grid;
    place-items: center;
    overflow: hidden;
    padding: 12px;
  }
  .confirmer > .voile {
    position: absolute;
    inset: 0;
    background: var(--scrim);
    opacity: 0.45;
  }
  .confirmer > :global(.carte) {
    position: relative;
    margin: 0;
  }
  .profil {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 60px;
    padding: 8px 8px 8px 16px;
    border-top: 1px solid var(--hair);
    background: var(--surface-2);
  }
  .moi {
    flex: none;
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    border-radius: 50%;
    background: var(--accent-tint);
    color: var(--accent-text);
    font-weight: 700;
  }
  .pseudo {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
  }
  /* Logo dans un carré arrondi, comme les pastilles des salons (13 décembre). */
  .logo {
    display: grid;
    flex: none;
    place-items: center;
    width: 40px;
    height: 40px;
    border-radius: 12px;
    background: var(--surface-1);
    box-shadow:
      0 1px 2px rgb(var(--shadow-rgb) / 0.08),
      inset 0 0 0 1px var(--hair);
    color: var(--text);
  }
  .logo :global(svg) {
    height: 22px;
    width: auto;
  }
  .logo:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  /* ⚙ en haut seulement sur téléphone (la barre d'onglets remplace le pied de colonne). */
  .reglages-haut {
    display: none;
  }
  @media (max-width: 767px) {
    .reglages-haut {
      display: block;
    }
    /* Barre d'onglets du compte, fixe en bas : la fin de la liste reste atteignable. */
    .defile {
      padding-bottom: calc(76px + env(safe-area-inset-bottom, 0px));
    }
    .profil {
      display: none;
    }
  }
  .c0 { --pc: var(--pseudo-0); }
  .c1 { --pc: var(--pseudo-1); }
  .c2 { --pc: var(--pseudo-2); }
  .c3 { --pc: var(--pseudo-3); }
  .c4 { --pc: var(--pseudo-4); }
  .c5 { --pc: var(--pseudo-5); }
  .c6 { --pc: var(--pseudo-6); }
  .c7 { --pc: var(--pseudo-7); }
  .c8 { --pc: var(--pseudo-8); }
  .c9 { --pc: var(--pseudo-9); }
  /* 12 décembre : logo à gauche du titre ; pied de colonne toujours en bas ; ⋮ sur la ligne du
     salon ouvert (ordinateur) ; sablier quand il reste moins d'une heure. */
  .tete-liste {
    justify-content: flex-start;
  }
  .tete-liste .logo {
    width: 36px;
    height: 36px;
    margin-inline-start: -6px;
  }
  .tete-liste .actions {
    margin-inline-start: auto;
  }
  .profil {
    margin-block-start: auto;
  }
  .bientot {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    color: var(--warn);
    font-weight: 600;
  }
</style>
