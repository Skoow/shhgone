<script lang="ts">
  // Supprimer le compte (conception compte §21.12, §21.15.4 point 12 ; suppression simplifiée). Monté seulement avec __COMPTES__, depuis
  // la page Compte. Avant de confirmer, l'écran dit ce qui sera supprimé (salons créés, compte, et
  // l'offre payée s'il y en a une), honnêtement, ce qui ne peut pas être garanti (messages dans les
  // salons d'autrui, partages en cours qui s'effacent à leur échéance, ce que d'autres ont reçu,
  // copies de sauvegarde). Décision du propriétaire du 28 novembre : supprimer le compte supprime
  // TOUJOURS l'offre aussi (pass Plus ou Pro, accès offert, trouvé dans le coffre privé ou sur
  // l'appareil : account/offres.ts), et efface toutes les données du site sur cet appareil
  // (plus de case : l'appareil revient à zéro, Mes partages créés sans compte compris).
  // Deux étapes seulement (2 décembre, D42-65, décision du propriétaire ; avant : écran, puis
  // fenêtre de confirmation qui répétait la liste) : « Supprimer le compte » des paramètres ouvre
  // cet écran, qui dit une fois ce qui part (salons fermés pour tous, compte, données de
  // l'appareil, l'offre « perdue […], sans remboursement », conception du paiement §5.5) et ce qui
  // ne peut pas être garanti ; « Confirmer la suppression de mon compte » lance aussitôt le geste
  // de passkey (session « récente », conception du compte par passkey §3.6 : exigée par le
  // serveur, sans écran de plus), puis suppression.ts : pass révoqué, compte
  // supprimé, pass effacé (rien d'autre à arrêter : un achat = une période, D42-44). Pass
  // impossible à révoquer (réseau) : rien n'est supprimé, le message le dit, « Réessayer » reprend
  // sans nouveau geste. Fin : chaque passkey est signalée inconnue au gestionnaire là où c'est
  // possible, et l'écran dit de la supprimer aussi du gestionnaire.
  import { untrack } from "svelte";
  import { account, confirmerParPasskey, ErreurPass, offresDuCompte, preparerReauth, supprimerTout, type OffreCompte, type EtatServeur, type Progres } from "../../account/session.svelte";
  import { navigate } from "../../app/router.svelte";
  import { getLang, t } from "../../i18n/i18n.svelte";
  import { announce } from "../../ui/announce";
  import Button from "../../ui/Button.svelte";
  import DestroyedArt from "../../ui/DestroyedArt.svelte";
  import CarteMessage from "../../ui/CarteMessage.svelte";
  import Cadre from "./Cadre.svelte";
  import { annulee, erreur } from "./erreurs";

  type Props = { etat: EtatServeur | null; onretour: () => void };
  let { etat, onretour }: Props = $props();
  let global = $state("");
  /** Le pass n'a pas pu être révoqué : « Réessayer » reprend sans nouveau geste. */
  let reessayer = $state(false);
  let progres = $state.raw<Progres | null>(null);
  let fini = $state.raw<Extract<Progres, { etape: "fini" }> | null>(null);
  const pseudo = account.profil?.pseudo ?? "";
  const salons = $derived(etat?.salonsActifs ?? 0);

  $effect(() =>
    untrack(() => {
      preparerReauth().catch(() => undefined);
      // Cérémonie rechargée avant son échéance (5 min au serveur) : le geste n'attend jamais de requête.
      const m = setInterval(() => preparerReauth().catch(() => undefined), 240_000);
      return () => clearInterval(m);
    }),
  );

  // Offres du compte (coffre privé et appareil) : lecture locale (aucune requête).
  let offres = $state.raw<OffreCompte[]>([]);
  $effect(() =>
    untrack(() => void offresDuCompte().then((l) => (offres = l)).catch(() => undefined)),
  );
  /** Dernier jour valable (`fin` exclue) en toutes lettres. */
  const jusqua = (fin: string) => new Intl.DateTimeFormat(getLang(), { dateStyle: "long", timeZone: "UTC" }).format(new Date(Date.parse(fin + "T00:00:00Z") - 86_400_000));
  const nomOffre = (a: OffreCompte) => t(a.offre === "pro" ? "paid.badge.pro" : "paid.badge.plus");
  const perte = (a: OffreCompte) =>
    t(a.offert ? (a.fin ? "account.delete.sub.lose.gift" : "account.delete.sub.lose.gift.nodate") : a.fin ? "account.delete.sub.lose" : "account.delete.sub.lose.nodate", { offre: nomOffre(a), date: a.fin ? jusqua(a.fin) : "" });

  const enCours = $derived(progres?.etape === "pass" ? t("account.delete.progressSub") : progres?.etape === "compte" ? t("account.delete.progressAccount") : "");

  async function supprimer() {
    global = "";
    reessayer = false;
    try {
      await confirmerParPasskey();
    } catch (e) {
      preparerReauth().catch(() => undefined);
      return montrer(e);
    }
    await suite();
  }
  /** Après le geste : pass révoqué, puis compte supprimé (suppression.ts). */
  async function suite() {
    global = "";
    reessayer = false;
    try {
      for await (const p of supprimerTout()) {
        if (p.etape === "fini") fini = p;
        else {
          progres = p;
          announce(p.etape === "pass" ? t("account.delete.progressSub") : t("account.delete.progressAccount"));
        }
      }
    } catch (e) {
      progres = null;
      if (e instanceof ErreurPass) {
        reessayer = true;
        global = t("account.delete.sub.error");
        announce(global);
        return;
      }
      return montrer(e);
    }
    progres = null;
    announce(t("account.delete.done"));
    // 4 décembre : retour à l'accueil, après le temps de lire la phrase sur la passkey à
    // supprimer du gestionnaire (« Retour à l'accueil » y mène tout de suite).
    vers = setTimeout(() => navigate("/", { replace: true }), ACCUEIL_MS);
  }
  const ACCUEIL_MS = 8000;
  let vers: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => clearTimeout(vers));
  function montrer(e: unknown) {
    if (annulee(e)) return;
    global = erreur(e, "parametres").texte;
    announce(global);
  }
</script>

{#if fini}
  <!-- Carte de message commune (4 décembre, point 24) ; annoncé par supprimer(). -->
  <CarteMessage titre={t("account.delete.done")} annonce={false}>
    {#snippet visuel()}<div class="art"><DestroyedArt /></div>{/snippet}
    <p data-passkey-gestionnaire>{t("account.delete.passkey", { pseudo })}</p>
    {#snippet actions()}<Button onpress={() => navigate("/")}>{t("account.delete.home")}</Button>{/snippet}
  </CarteMessage>
{:else}
  <Cadre titre={t("account.delete.title")}>
    <div class="bloc">
      <h2>{t("account.delete.gone")}</h2>
      <ul>
        <li>{t("account.delete.salons", { n: salons })}</li>
        <li>{t("account.delete.account")}</li>
        <li data-delete-device>{t("account.delete.device.all")}</li>
      </ul>
      <!-- L'offre à part, en évidence : perdue, sans remboursement (offre payée). -->
      {#each offres as a, i (i)}
        <div class="perte" data-delete-sub>
          <p class="warn">{perte(a)}</p>
        </div>
      {/each}
    </div>
    <div class="bloc">
      <h2>{t("account.delete.stays")}</h2>
      <ul>
        <li>{t("account.delete.stays.messages")}</li>
        <li>{t("account.delete.stays.shares")}</li>
        <li>{t("account.delete.stays.received")}</li>
        <li>{t("account.delete.stays.kept")}</li>
      </ul>
    </div>

    <form novalidate onsubmit={(e) => e.preventDefault()}>
      <p class="note fin">{t("account.delete.final")} {t("account.delete.gesture")}</p>
      {#if global}<p class="err" role="alert" data-delete-error>{global}</p>{/if}
      {#if enCours}<p class="note" aria-busy="true">{enCours}</p>{/if}
      <div class="actions">
        {#if reessayer}
          <Button variant="danger" disabled={progres !== null} onpress={suite} data-delete-retry>{t("account.delete.retry")}</Button>
        {:else}
          <Button variant="danger" disabled={etat === null || progres !== null} onpress={supprimer} data-delete-confirm>{t("account.delete.confirm")}</Button>
        {/if}
        <Button variant="ghost" disabled={progres !== null} onpress={onretour}>{t("common.cancel")}</Button>
      </div>
    </form>
  </Cadre>
{/if}

<style>
  .bloc {
    display: grid;
    gap: var(--sp-2);
  }
  h2 {
    margin: 0;
    font-size: var(--fs-h3);
  }
  ul {
    margin: 0;
    padding-left: 1.2em;
    display: grid;
    gap: var(--sp-2);
    color: var(--text-2);
  }
  .warn {
    margin: 0;
    color: var(--warn);
    font-weight: 600;
  }
  .fin {
    font-weight: 600;
  }
  .perte {
    display: grid;
    gap: var(--sp-1);
    padding: var(--sp-3);
    border-radius: var(--r-md, 12px);
    background: var(--warn-tint);
  }
  .err {
    margin: 0;
    color: var(--danger);
  }
  .art {
    width: min(100%, 220px);
    margin-inline: auto;
  }
</style>
