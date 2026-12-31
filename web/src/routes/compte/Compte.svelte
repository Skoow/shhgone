<script lang="ts">
  // Compte (/account ; conception du compte par passkey §3.5 à §3.8), monté seulement avec une session ouverte (App.svelte).
  // Une page : le profil, le téléphone, les passkeys, la clé, le compte. Le nom et la photo se changent dans l'app seule.
  // L'état est relu tant que la page est visible : ce que le téléphone accepte, refuse ou change s'affiche seul.
  import { tick, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { account, etatCompte, listePasskeys, preparerReauth, seDeconnecter, type Geste } from "../../account/session.svelte";
  import { ouvrirCouche } from "../../app/precedent";
  import { leaveGuard, navigate } from "../../app/router.svelte";
  import { getLang, t } from "../../i18n/i18n.svelte";
  import { announce } from "../../ui/announce";
  import Avatar from "../../ui/Avatar.svelte";
  import Banner from "../../ui/Banner.svelte";
  import ConfirmDialog from "../../ui/ConfirmDialog.svelte";
  import { KeyRound, LogOut, Trash2 } from "../../ui/Icon";
  import Cadre from "./Cadre.svelte";
  import Cle from "./Cle.svelte";
  import CoffreRecule from "./CoffreRecule.svelte";
  import Groupe from "./Groupe.svelte";
  import Ligne from "./Ligne.svelte";
  import { dire, message } from "./message.svelte";
  import Passkeys from "./Passkeys.svelte";
  import Preuve from "./Preuve.svelte";
  import Supprimer from "./Supprimer.svelte";
  import Telephone from "./Telephone.svelte";

  let vue = $state<"page" | "cle" | "supprimer">("page");
  /** Nouvelle clé accordée par le téléphone : créée dès l'ouverture. */
  let creer = $state(false);
  let sortir = $state(false);
  let code = $state<{ code: string; fin: number } | null>(null);
  let telephone: Telephone | undefined = $state();
  let passkeys: Passkeys | undefined = $state();
  const infos = $derived(account.infos);
  const nom = $derived(account.profil?.pseudo ?? "");
  const etroit = new MediaQuery("max-width: 767px");

  /** Sans réponse, ce qui est affiché reste ; session fermée : la page de connexion le dit. Une demande qui attendait
   *  encore et n'est plus là, sans avoir été faite, a été annulée ailleurs. */
  const relire = async (): Promise<void> => {
    if (account.etat !== "ouvert") return;
    const avant = account.demande;
    await Promise.all([etatCompte(), listePasskeys()]).catch(() => undefined);
    if (!avant || avant.accord || account.demande || !account.infos?.attend) return;
    if (avant.geste === "passkey_retrait" && !account.passkeys?.some((p) => p.id === avant.passkey)) return;
    await tick();
    if (!message.texte) dire(t("account.request.cancelled"));
  };
  const VITE_MS = 5000;
  const CALME_MS = 20_000;
  const attendu = $derived(code !== null || (account.demande !== null && !account.demande.accord && infos?.attend === true));
  $effect(() => {
    if (account.etat !== "ouvert") return;
    const m = setInterval(() => document.visibilityState === "visible" && void relire(), attendu ? VITE_MS : CALME_MS);
    return () => clearInterval(m);
  });

  // Réauthentification chargée d'avance, et rechargée avant son échéance (15 min au serveur) : aucune requête entre un
  // geste et la passkey (Safari).
  const sansPasskey = $derived(account.passkeys?.length === 0);
  $effect(() => {
    if (sansPasskey || account.etat !== "ouvert") return;
    const preparer = () => void preparerReauth().catch(() => undefined);
    untrack(preparer);
    const m = setInterval(preparer, 240_000);
    return () => clearInterval(m);
  });
  $effect(() =>
    untrack(() => {
      dire("");
      void relire();
    }),
  );

  // Clé et suppression : un écran par-dessus la page, que « Précédent » ferme.
  $effect(() => {
    if (vue === "page") return;
    const c = untrack(() => ouvrirCouche(() => void (vue = "page")));
    return () => c.fermer();
  });
  function ouvrir(v: "cle" | "supprimer", neuve = false) {
    dire("");
    creer = neuve;
    vue = v;
    window.scrollTo?.(0, 0);
  }
  async function retour() {
    if (leaveGuard?.leave().go === false) return;
    const de = vue;
    vue = "page";
    await tick();
    document.querySelector<HTMLElement>(`[data-ouvre="${de}"]`)?.focus();
  }
  // Geste parti au téléphone : la carte « Ton téléphone » dit la suite.
  async function voirDemande() {
    await relire();
    vue = "page";
    await tick();
    await telephone?.montrer();
  }
  function faire(g: Geste) {
    if (g === "supprimer") ouvrir("supprimer");
    else if (g === "cle") ouvrir("cle", true);
    else if (g === "passkey_ajout") void passkeys?.ajouter();
    else void passkeys?.reprendreRetrait();
  }

  async function deconnecter() {
    await seDeconnecter();
    announce(t("account.logout.done"));
    navigate("/account/sign-in");
  }
  function jourAvecAnnee(iso: string): string {
    const d = new Date(`${iso}T00:00:00Z`);
    return Number.isNaN(d.getTime()) ? iso : new Intl.DateTimeFormat(getLang(), { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(d);
  }
</script>

{#if vue === "supprimer" || account.supprime}
  <Supprimer ondemande={voirDemande} onretour={retour} />
{:else if vue === "cle"}
  <Cle ondemande={voirDemande} onretour={retour} {creer} />
{:else}
  <Cadre forme="large" titre={t("account.page.title")}>
    {#if account.erreur === "coffre_illisible"}<Banner kind="danger">{t("account.err.coffre")}</Banner>{/if}
    <CoffreRecule />
    <div class="page">
      <div class="col">
        <section class="profil" data-profil aria-label={t("account.pseudo")}>
          <Avatar photo={account.profil?.photo ?? null} name={nom} size={76} cercle />
          <p class="nom" data-pseudo-lu><bdi>{nom}</bdi></p>
          {#if infos}<p class="note" data-membre-depuis>{t("account.card.since", { date: jourAvecAnnee(infos.creeLe) })}</p>{/if}
        </section>
        {#if infos}<Telephone bind:this={telephone} bind:code etat={infos} {relire} aller={faire} />{/if}
      </div>
      <div class="col">
        <Passkeys bind:this={passkeys} ondemande={voirDemande} />
        <Groupe id="sec-recovery" titre={t("account.section.lost")} info={t("account.lost.info")}>
          <Ligne ton="menthe" libelle={t("account.section.recovery")} sous={infos?.cleAChanger ? t("account.recovery.row.refused") : account.recupere ? t("account.recovery.row.used") : undefined} alerte onclick={() => ouvrir("cle")} data-ouvre="cle">
            {#snippet icone()}<KeyRound size={18} strokeWidth={1.9} />{/snippet}
          </Ligne>
        </Groupe>
        <Groupe id="sec-data" titre={t("account.section.account")} info={t("account.data.inactive")}>
          {#if etroit.current}
            <Ligne ton="lavande" libelle={t("account.logout")} aria-haspopup="dialog" onclick={() => void (sortir = true)} data-compte-sortie>
              {#snippet icone()}<LogOut size={18} strokeWidth={1.9} />{/snippet}
            </Ligne>
          {/if}
          <Ligne ton="rouge" libelle={t("account.delete")} onclick={() => ouvrir("supprimer")} data-ouvre="supprimer" data-supprimer-compte>
            {#snippet icone()}<Trash2 size={18} strokeWidth={1.9} />{/snippet}
          </Ligne>
        </Groupe>
      </div>
    </div>
  </Cadre>
  <ConfirmDialog bind:open={sortir} title={t("account.logout.confirm.title")} message={t("account.logout.confirm")} yesLabel={t("account.logout")} noLabel={t("common.cancel")} onyes={deconnecter} />
{/if}
<Preuve />
{#if message.texte && !account.supprime}<p class={["message", { echec: message.echec }]} role={message.echec ? "alert" : "status"} data-message>{message.texte}</p>{/if}

<style>
  .page,
  .col {
    display: grid;
    align-content: start;
    gap: var(--sp-4);
    min-width: 0;
  }
  .page {
    width: min(100%, 34rem);
    margin-inline: auto;
  }
  @media (min-width: 900px) {
    .page {
      grid-template-columns: minmax(0, 5fr) minmax(0, 6fr);
      gap: var(--sp-5);
      width: 100%;
    }
  }
  .profil {
    display: grid;
    justify-items: center;
    gap: 2px;
    padding: var(--sp-5) var(--sp-4);
    border-radius: var(--r-xl);
    background: var(--surface-1);
    text-align: center;
  }
  .profil > :global(.av) {
    margin-bottom: var(--sp-3);
  }
  /* Côte à côte : la hauteur du titre du premier groupe (Groupe.svelte), pour que les deux premières cartes commencent
     au même endroit. */
  @media (min-width: 900px) {
    .profil {
      margin-top: calc(32px + var(--sp-1));
    }
  }
  p {
    margin: 0;
  }
  .nom {
    max-width: 100%;
    font-size: var(--fs-h1);
    font-weight: 700;
    line-height: 1.2;
    letter-spacing: -0.015em;
    overflow-wrap: anywhere;
  }
  .note {
    color: var(--text-2);
    font-size: var(--fs-small);
  }
  .message {
    position: fixed;
    inset: calc(var(--sp-3) + env(safe-area-inset-top, 0px)) var(--sp-4) auto;
    z-index: 60;
    width: fit-content;
    max-width: min(34rem, calc(100vw - 2 * var(--sp-4)));
    margin-inline: auto;
    padding: var(--sp-3) var(--sp-5);
    border-radius: var(--r-lg);
    background: var(--text);
    color: var(--bg);
    font-weight: 550;
    text-align: center;
    box-shadow: var(--e-3);
  }
  .message.echec {
    background: var(--danger);
    color: var(--on-danger);
  }
  @media (forced-colors: active) {
    .profil,
    .message {
      border: 1px solid CanvasText;
    }
  }
</style>
