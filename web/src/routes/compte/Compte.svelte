<script lang="ts">
  // Compte (/account ; conception compte §21.15.3, §21.15.4) : Profil et Paramètres réunis en une
  // page (25 novembre ; « /account/profile » y mène, app/router.svelte.ts). Monté seulement avec
  // __COMPTES__ et une session ouverte (App.svelte, pages.ts).
  // Sections, dans l'ordre : Profil (photo, pseudo, carte « Votre compte » avec l'offre),
  // Appareils et passkeys, Clé de récupération, Vos données (avec « Supprimer le compte » : écran
  // dédié, sans changer l'adresse). « Se déconnecter » : sous la liste des sections sur téléphone
  // (audit visuel B13 : plus dans la barre du bas), menu du pseudo sur ordinateur ; la même fonction
  // que l'écran verrouillé (seDeconnecter). Pas de choix de langue : elle suit le navigateur (detectLang). Aucun
  // pseudo dans le titre de l'onglet ni dans l'adresse de la page.
  // Profil : photo facultative, ré-encodée SUR L'APPAREIL (256 × 256, 64 Ko au plus, sans
  // métadonnées), rangée dans le coffre de profil ; le nom du fichier n'est ni gardé ni montré.
  // Pseudo obligatoire, unique parmi les comptes : règle du salon sur l'appareil, puis
  // « Disponible » / « Ce pseudo n'est pas disponible » ; « Enregistrer » (3 changements sur 12 mois glissants au plus, après 24 h de corrections libres).
  // 2 décembre (D42-65) : le pseudo s'affiche en texte, avec un crayon « Modifier le pseudo » ;
  // seul ce crayon ouvre l'édition (champ, règles, « Enregistrer », « Annuler »). Plus de section
  // Confidentialité (pseudo et photo toujours proposés dans les salons, « Rester connecté »
  // retiré) ; Appareils et Passkeys réunis (sections/Passkeys.svelte).
  import { tick, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { account, changerPseudo, ecrireProfil, etatCompte, pseudoLibre, rappelCle, seDeconnecter, verifierSaisie, type EtatServeur } from "../../account/session.svelte";
  import { leaveGuard, navigate } from "../../app/router.svelte";
  import { getLang, t } from "../../i18n/i18n.svelte";
  import { parOrdreAlpha } from "../../i18n/ordre";
  import { announce } from "../../ui/announce";
  import AvatarPicker from "../../ui/AvatarPicker.svelte";
  import Banner from "../../ui/Banner.svelte";
  import Button from "../../ui/Button.svelte";
  import ConfirmDialog from "../../ui/ConfirmDialog.svelte";
  import IconButton from "../../ui/IconButton.svelte";
  import { ChevronLeft, ChevronRight, KeyRound, LogOut, Pencil, ShieldCheck, SlidersHorizontal, Trash2 } from "../../ui/Icon";
  import PseudoField from "../../ui/PseudoField.svelte";
  import Cadre from "./Cadre.svelte";
  import CarteCompte from "./CarteCompte.svelte";
  import CoffreRecule from "./CoffreRecule.svelte";
  import DemandeAppareil from "./DemandeAppareil.svelte";
  import Capacites from "./sections/Capacites.svelte";
  import { codeDe, erreur, jourLong } from "./erreurs";
  import Donnees from "./sections/Donnees.svelte";
  import Passkeys from "./sections/Passkeys.svelte";
  import Recuperation from "./sections/Recuperation.svelte";
  import Section from "./sections/Section.svelte";
  import Supprimer from "./Supprimer.svelte";

  /** Au-delà, la carte « Votre compte » dit l'échec au lieu d'attendre sans fin (réseau bloqué). */
  const DELAI_ETAT_MS = 15_000;

  let etat = $state.raw<EtatServeur | null>(null);
  let erreurEtat = $state("");
  let vue = $state<"page" | "supprimer">("page");

  let pseudo = $state(account.profil?.pseudo ?? "");
  let photo = $state.raw<Uint8Array | null>(account.profil?.photo ?? null);
  let errPseudo = $state<string | undefined>(undefined);
  let errPhoto = $state("");
  let ok = $state("");
  let el: HTMLInputElement | undefined = $state();
  /** Édition du pseudo ouverte (crayon) ; fermée à l'arrivée et après « Enregistrer » ou « Annuler ». */
  let edition = $state(false);
  let elCrayon: HTMLButtonElement | undefined = $state();
  async function ouvrirEdition() {
    pseudo = actuel();
    errPseudo = undefined;
    ok = "";
    edition = true;
    await tick();
    el?.focus();
  }
  async function fermerEdition() {
    edition = false;
    errPseudo = undefined;
    pseudo = actuel();
    await tick();
    elCrayon?.focus();
  }

  async function chargerEtat(): Promise<void> {
    erreurEtat = "";
    let minuterie: ReturnType<typeof setTimeout> | undefined;
    const delai = new Promise<never>((_, ko) => {
      minuterie = setTimeout(() => ko(Object.assign(new Error("reseau"), { code: "reseau" })), DELAI_ETAT_MS);
    });
    try {
      etat = await Promise.race([etatCompte(), delai]);
    } catch (e) {
      erreurEtat = erreur(e, "parametres").texte;
    } finally {
      clearTimeout(minuterie);
    }
  }
  $effect(() => untrack(() => void chargerEtat()));

  const actuel = () => account.profil?.pseudo ?? "";

  async function verifier(p: string): Promise<string> {
    if (p.trim() === actuel()) return "actuel";
    const r = await verifierSaisie({ pseudo: p });
    if (r.pseudo) return r.pseudo;
    return (await pseudoLibre(p)) ? "libre" : "pris";
  }

  async function enregistrer() {
    errPseudo = undefined;
    ok = "";
    if (pseudo.trim() === actuel()) return void fermerEdition();
    try {
      await changerPseudo(pseudo);
    } catch (e) {
      const c = codeDe(e);
      // Prochain changement possible (3 par an au plus) : date tirée de l'attente.
      const apres = (e as { retryAfterS?: number }).retryAfterS ?? 0;
      errPseudo = c === "limit" ? t("account.profile.limit", { date: jourLong(new Date(Date.now() + apres * 1000).toISOString().slice(0, 10)) }) : erreur(e, "parametres").texte;
      announce(errPseudo);
      el?.focus();
      return;
    }
    ok = t("account.profile.saved");
    announce(ok);
    await fermerEdition();
  }

  async function photoChangee(p: Uint8Array | null) {
    errPhoto = "";
    try {
      await ecrireProfil({ photo: p });
    } catch (e) {
      photo = account.profil?.photo ?? null; // rien n'a été écrit : l'aperçu revient au coffre
      errPhoto = erreur(e, "parametres").texte;
    }
  }

  // Téléphone : photo de 64 px à gauche du pseudo, sur une ligne (point D du 9 décembre) ; 96 px ailleurs.
  const etroit = new MediaQuery("max-width: 479px");

  // Menu (4 décembre) : une section à la fois, comme une page à part ; le titre de la section
  // reçoit le focus. Le profil (photo, pseudo, « Membre depuis ») est toujours en haut de la page.
  const SECTIONS = [
    ["sec-capacites", "account.section.capacities"],
    ["sec-passkeys", "account.section.passkeys"],
    ["sec-recovery", "account.section.recovery"],
    ["sec-data", "account.section.data"],
  ] as const;
  type Onglet = (typeof SECTIONS)[number][0];
  // Sections par ordre alphabétique dans la langue affichée (décision du propriétaire du
  // 9 décembre) ; « Mes capacités » reste celle qui s'ouvre d'abord.
  const SOMMAIRE = $derived(parOrdreAlpha(SECTIONS, ([, cle]) => t(cle), getLang()));
  // Clé de récupération venant de servir (bandeau à lire) : sa section d'abord.
  let onglet = $state<Onglet>(account.recupere || rappelCle() ? "sec-recovery" : "sec-capacites");
  // Téléphone (décision du propriétaire du 12 décembre) : liste de réglages façon app ; un appui
  // ouvre la section en plein écran, « ‹ Compte » revient à la liste. Ordinateur : inchangé.
  const tel = new MediaQuery("max-width: 767px");
  let dansSection = $state(account.recupere || rappelCle());
  const ICONES = { "sec-capacites": SlidersHorizontal, "sec-passkeys": KeyRound, "sec-recovery": ShieldCheck, "sec-data": Trash2 } as const;
  async function retourListe() {
    if (leaveGuard?.demander() === false) return;
    dansSection = false;
    await tick();
    document.querySelector<HTMLElement>(`[data-onglet="${onglet}"]`)?.focus({ preventScroll: true });
  }
  async function aller(id: Onglet) {
    if (id !== onglet && leaveGuard?.demander() === false) return;
    onglet = id;
    dansSection = true;
    await tick();
    const h = document.getElementById(id);
    h?.focus({ preventScroll: true });
    // Téléphone (campagne d'essais du 6 décembre, MOBILE-10) : le titre de la section choisie
    // tombait sous la barre du bas ; la page défile jusqu'à lui s'il n'est pas dans le haut de
    // l'écran (scroll-margin-top du titre : sous l'en-tête).
    const haut = h?.getBoundingClientRect().top;
    if (h && haut !== undefined && (haut < 0 || haut > window.innerHeight * 0.6)) {
      const doux = !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      h.scrollIntoView?.({ block: "start", behavior: doux ? "smooth" : "auto" });
    }
  }
  /** « 2026-11-14 » → « 14 novembre 2026 » (toujours avec l'année). */
  function jourAvecAnnee(iso: string): string {
    const d = new Date(`${iso}T00:00:00Z`);
    return Number.isNaN(d.getTime()) ? iso : new Intl.DateTimeFormat(getLang(), { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(d);
  }
  let sortir = $state(false);
  async function deconnecter() {
    await seDeconnecter();
    announce(t("account.logout.done"));
    navigate("/account/sign-in");
  }
  function versSupprimer() {
    vue = "supprimer";
    if (typeof window.scrollTo === "function") window.scrollTo(0, 0);
  }
</script>

{#if vue === "supprimer"}
  <Supprimer {etat} {erreurEtat} onrecharger={chargerEtat} onretour={() => void (vue = "page")} />
{:else}
  <Cadre forme="large" titre={t("account.page.title")}>
    {#if account.erreur === "coffre_illisible"}<Banner kind="danger">{t("account.err.coffre")}</Banner>{/if}
    <CoffreRecule />
    <DemandeAppareil onaller={(id) => void aller(id)} />

    <!-- Profil en tête (4 décembre) : la photo (un clic la change), le pseudo bien visible avec
         son crayon, « Membre depuis » dessous. -->
    <div class="entete" data-profil hidden={tel.current && dansSection}>
      <AvatarPicker grand={!etroit.current} bind:photo initiale={actuel().trim()} onchange={photoChangee}>
        {#if edition}
          <form novalidate onsubmit={(e) => e.preventDefault()} data-pseudo-edition>
            <PseudoField bind:value={pseudo} {verifier} error={errPseudo} bind:el onsaisie={() => ((errPseudo = undefined), (ok = ""))} />
            <div class="actions">
              <Button type="submit" variant="secondary" onpress={enregistrer}>{t("account.profile.save")}</Button>
              <Button variant="ghost" onpress={fermerEdition}>{t("common.cancel")}</Button>
            </div>
          </form>
        {:else}
          <div class="pseudo-lu" data-pseudo-lu>
            <span class="sr-only">{t("account.pseudo")}</span>
            <span class="pl-val"><bdi>{actuel()}</bdi>
              <IconButton label={t("account.pseudo.edit")} title={t("account.pseudo.edit")} bind:el={elCrayon} onpress={ouvrirEdition} data-pseudo-crayon><Pencil size={18} strokeWidth={1.9} /></IconButton>
            </span>
            {#if etat}<span class="depuis info-note" data-membre-depuis>{t("account.card.since", { date: jourAvecAnnee(etat.creeLe) })}</span>{/if}
          </div>
        {/if}
      </AvatarPicker>
      {#if errPhoto}<p class="err" role="alert">{errPhoto}</p>{/if}
      {#if ok}<p class="ok" role="status">{ok}</p>{/if}
    </div>

    <div class="corps">
      <!-- Menu : une section à la fois (boutons : le « # » de l'adresse est réservé aux clés). -->
      <nav class="sommaire" aria-label={t("info.toc")} hidden={tel.current && dansSection}>
        <ul>
          {#each SOMMAIRE as [id, cle] (id)}
            {@const Ic = ICONES[id]}
            <li><button type="button" aria-current={onglet === id && !tel.current ? "true" : undefined} onclick={() => void aller(id)} data-onglet={id}><span class="ic" aria-hidden="true"><Ic size={18} strokeWidth={1.9} /></span><span class="lb">{t(cle)}</span><span class="chev" aria-hidden="true"><ChevronRight size={18} strokeWidth={2} /></span></button></li>
          {/each}
        </ul>
      </nav>
      {#if tel.current && !dansSection}
        <button type="button" class="sortie" aria-haspopup="dialog" onclick={() => (sortir = true)} data-compte-sortie><span class="ic" aria-hidden="true"><LogOut size={18} strokeWidth={1.9} /></span>{t("account.logout")}</button>
      {:else if tel.current}
        <button type="button" class="retour" onclick={() => void retourListe()} data-compte-retour><ChevronLeft size={20} strokeWidth={2} aria-hidden="true" />{t("account.page.title")}</button>
      {/if}
      {#if !tel.current || dansSection}
        <div class="secs">
          {#if onglet === "sec-capacites"}
            <Capacites {etat}><CarteCompte {etat} erreur={erreurEtat} onretry={() => void chargerEtat()} /></Capacites>
          {:else if onglet === "sec-passkeys"}
            <Passkeys />
          {:else if onglet === "sec-recovery"}
            <Recuperation />
          {:else}
            <Donnees onsupprimer={versSupprimer} />
          {/if}
        </div>
      {/if}
    </div>
  </Cadre>
  <ConfirmDialog bind:open={sortir} title={t("account.logout.confirm.title")} message={t("account.logout.confirm")} yesLabel={t("account.logout")} noLabel={t("common.cancel")} onyes={deconnecter} />
{/if}

<style>
  .entete {
    display: grid;
    gap: var(--sp-2);
    margin-block-end: var(--sp-5);
    padding: var(--sp-5);
    border-radius: var(--r-xl);
    background: var(--surface-1);
    box-shadow: inset 0 0 0 1px var(--hair);
  }
  .secs {
    display: grid;
    align-content: start;
    min-width: 0;
  }
  /* Sans min-width: 0, un menu des sections d'une seule ligne élargissait toute la colonne de la
     page au-delà de l'écran. */
  .corps,
  .sommaire {
    min-width: 0;
  }
  form {
    display: grid;
    gap: var(--sp-3);
    min-width: 0;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-2);
  }
  .pseudo-lu {
    display: grid;
    gap: 2px;
    min-width: 0;
  }
  .pl-val {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    min-width: 0;
    font-size: clamp(1.375rem, 1.1rem + 1.2vw, 2rem);
    font-weight: 700;
    line-height: 1.15;
    letter-spacing: -0.015em;
    /* break-word et non anywhere : un pseudo court reste entier (« LeaDemo » coupé en
       « LeaDe/mo » à 320 px, audit du 5 décembre) ; seul un pseudo plus large que la ligne se
     coupe, le crayon reste à côté. */
    overflow-wrap: break-word;
  }
  .pl-val > bdi {
    min-width: 0;
  }
  .depuis {
    color: var(--text-3);
    font-size: var(--fs-micro);
  }
  /* Téléphone (point D du 9 décembre) : photo de 64 px à gauche, pseudo et crayon à sa droite,
     sur une ligne, « Membre depuis » dessous ; en-tête plus bas. */
  @media (max-width: 479px) {
    .entete {
      padding: var(--sp-3) var(--sp-4);
    }
    .entete :global(.ligne) {
      gap: var(--sp-3);
    }
    .pl-val {
      font-size: 1.25rem;
    }
  }
  .err,
  .ok {
    margin: 0;
    font-size: var(--fs-small);
  }
  .err {
    color: var(--danger);
  }
  .ok {
    color: var(--accent-text);
  }
  /* Menu : en lignes qui passent à la ligne (téléphone, tablette : plus de section coupée au bord
     sans signe qu'elle défile, MOBILE-10) ; colonne à gauche (ordinateur). Boutons de 44 px. */
  .sommaire ul {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-1);
    margin: 0 0 var(--sp-3);
    padding: 0 0 var(--sp-1);
    list-style: none;
  }
  .sommaire button {
    min-height: 44px;
    padding: 0 var(--sp-3);
    border: 0;
    border-radius: var(--r-md);
    background: none;
    color: var(--text-2);
    font: inherit;
    font-size: var(--fs-small);
    font-weight: 560;
    text-align: start;
    white-space: nowrap;
    cursor: pointer;
    transition:
      background-color var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }
  .sommaire button:hover {
    background: rgb(var(--fg-rgb) / 0.05);
    color: var(--text);
  }
  .sommaire button[aria-current="true"] {
    background: var(--accent-tint);
    color: var(--accent-text);
  }
  .sommaire button:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  @media (min-width: 1024px) {
    .corps {
      display: grid;
      grid-template-columns: 14rem minmax(0, 1fr);
      grid-template-areas: "menu secs";
      column-gap: var(--sp-7);
      align-items: start;
    }
    .sommaire {
      grid-area: menu;
    }
    .secs {
      grid-area: secs;
    }

    .sommaire ul {
      display: grid;
      margin: 0;
      padding: var(--sp-4) 0 0;
      overflow: visible;
    }
    .sommaire button {
      width: 100%;
    }
  }
  .sommaire .ic,
  .sommaire .chev,
  .retour {
    display: none;
  }
  /* Téléphone : liste de réglages (lignes de 52 px, icône, libellé, chevron), puis la section seule. */
  @media (max-width: 767px) {
    .sommaire[hidden],
    .entete[hidden] {
      display: none;
    }
    .sommaire:not(#_) ul {
      display: grid;
      gap: 0;
      padding: 0;
      border-radius: var(--r-lg);
      background: var(--surface-1);
      box-shadow: inset 0 0 0 1px var(--hair);
      overflow: hidden;
    }
    .sommaire:not(#_) li + li {
      border-block-start: 1px solid var(--hair);
    }
    .sommaire:not(#_) button {
      display: flex;
      align-items: center;
      gap: var(--sp-3);
      width: 100%;
      min-height: 52px;
      padding: 0 var(--sp-4);
      border-radius: 0;
      background: none;
      font-size: var(--fs-body);
      font-weight: 550;
      text-align: start;
    }
    .sommaire .ic {
      display: grid;
      place-items: center;
      width: 32px;
      height: 32px;
      border-radius: 9px;
      background: rgb(var(--accent-rgb) / 0.14);
      color: var(--accent-text);
    }
    .sommaire .lb {
      flex: 1;
    }
    .sommaire .chev {
      display: inline-flex;
      color: var(--text-3);
    }
    .sortie {
      display: flex;
      align-items: center;
      gap: var(--sp-3);
      width: 100%;
      min-height: 52px;
      margin-block-end: var(--sp-3);
      padding: 0 var(--sp-4);
      border: 0;
      border-radius: var(--r-lg);
      background: var(--surface-1);
      box-shadow: inset 0 0 0 1px var(--hair);
      color: var(--danger);
      font: inherit;
      font-weight: 550;
      text-align: start;
      cursor: pointer;
    }
    .sortie .ic {
      display: grid;
      place-items: center;
      width: 32px;
      height: 32px;
      border-radius: 9px;
      background: color-mix(in srgb, var(--danger) 12%, transparent);
    }
    .sortie:focus-visible {
      outline: 2px solid var(--accent-text);
      outline-offset: 2px;
    }
    .retour {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      min-height: 44px;
      margin-block-end: var(--sp-2);
      padding: 0 var(--sp-2) 0 0;
      border: 0;
      background: none;
      color: var(--accent-text);
      font: inherit;
      font-weight: 600;
      cursor: pointer;
    }
  }
</style>
