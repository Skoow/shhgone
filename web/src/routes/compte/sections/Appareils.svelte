<script lang="ts">
  // Appareils connectés (conception compte §8.5, §21.15.4 point 5 ; monté seulement
  // avec __COMPTES__) : nom d'appareil déchiffré sur cet appareil (le serveur ne le voit jamais en
  // clair), mois d'ajout, « Cet appareil », « Reste connecté » ; ni adresse IP, ni lieu, ni heure.
  // « Déconnecter » par ligne : direct, sans passkey (demande du propriétaire du 4 décembre ; le
  // serveur ne l'exige plus). « Déconnecter tous les autres appareils » exige une session récente
  // (audit du 29 novembre) : sinon « Confirmer avec une passkey » (cérémonie chargée d'avance :
  // aucune requête entre le geste et la passkey), puis le geste repart. 2 décembre (D42-65) : plus une section à part, mais la partie
  // « Connexions ouvertes » de « Appareils et passkeys » (sections/Passkeys.svelte) ; la liste
  // du serveur ne dit pas quelle passkey a ouvert quelle session (sessions ≠ passkeys) : les
  // deux listes restent distinctes, réunies sous un même titre.
  import { untrack } from "svelte";
  import { appareils, confirmerParPasskey, deconnecterAppareil, deconnecterAutres, preparerReauth, type Appareil } from "../../../account/session.svelte";
  import { getLang, t } from "../../../i18n/i18n.svelte";
  import { announce } from "../../../ui/announce";
  import Button from "../../../ui/Button.svelte";
  import InlineConfirm from "../../../ui/InlineConfirm.svelte";
  import { codeDe, erreur } from "../erreurs";

  let liste = $state.raw<Appareil[] | null>(null);
  let global = $state("");

  async function charger() {
    try {
      liste = await appareils();
    } catch (e) {
      global = erreur(e, "parametres").texte;
    }
  }
  $effect(() => untrack(() => void charger()));

  /** « 2026-11 » → « novembre 2026 ». */
  function mois(m: string): string {
    const d = new Date(`${m}-01T00:00:00Z`);
    return Number.isNaN(d.getTime()) ? m : new Intl.DateTimeFormat(getLang(), { month: "long", year: "numeric", timeZone: "UTC" }).format(d);
  }
  /** « Tous les autres » en attente d'une session récente. */
  let enAttente = $state(false);
  /** Appareil en cours de déconnexion : son bouton attend, la ligne part ensuite (rien d'autre ne s'affiche). */
  let enCours = $state<string | null>(null);
  $effect(() => {
    preparerReauth().catch(() => undefined);
    const m = setInterval(() => preparerReauth().catch(() => undefined), 240_000);
    return () => clearInterval(m);
  });
  async function fermer(a: Appareil) {
    if (enCours) return;
    global = "";
    enAttente = false;
    enCours = a.sid;
    try {
      await deconnecterAppareil(a.sid);
      // Retirée tout de suite de la liste ; relue ensuite.
      liste = liste?.filter((x) => x.sid !== a.sid) ?? null;
    } catch (e) {
      global = erreur(e, "parametres").texte;
      return;
    } finally {
      enCours = null;
    }
    announce(t("account.devices.done"));
    await charger();
  }
  async function autres() {
    global = "";
    try {
      await deconnecterAutres();
    } catch (e) {
      if (codeDe(e) === "recent") return void (enAttente = true);
      global = erreur(e, "parametres").texte;
      return;
    }
    announce(t("account.devices.othersDone"));
    await charger();
  }
  async function confirmer() {
    const g = enAttente;
    global = "";
    try {
      await confirmerParPasskey();
    } catch (e) {
      global = erreur(e, "parametres").texte;
      preparerReauth().catch(() => undefined);
      return;
    }
    preparerReauth().catch(() => undefined);
    enAttente = false;
    if (g) await autres();
  }
</script>

<div class="sous" data-connexions>
  <h3 class="st">{t("account.devices.title")}</h3>
  {#if liste === null && !global}
    <p class="note" aria-busy="true">{t("account.devices.loading")}</p>
  {:else if liste}
    <ul class="apps">
      {#each liste as a (a.sid)}
        <li class="ligne">
          <div class="lib">
            <span class="nom"><bdi>{a.nom || t("account.devices.unnamed")}</bdi>{#if a.courante}<span class="puce">{t("account.devices.this")}</span>{/if}</span>
            <span class="val">{t("account.devices.added", { mois: mois(a.ajoutee) })}</span>
          </div>
          {#if !a.courante}
            <Button variant="secondary" dense busy={enCours === a.sid} disabled={enCours !== null && enCours !== a.sid} aria-label={t("account.devices.logoutName", { nom: a.nom || t("account.devices.unnamed") })} onpress={() => fermer(a)}>{t("account.devices.logout")}</Button>
          {/if}
        </li>
      {/each}
    </ul>
    {#if enAttente}
      <p class="note" data-reauth-devices>{t("account.reauth.needed")}</p>
      <div class="actions">
        <Button onpress={confirmer}>{t("account.reauth.go")}</Button>
        <Button variant="ghost" onpress={() => void (enAttente = false)}>{t("common.cancel")}</Button>
      </div>
    {:else if liste.some((a) => !a.courante)}
      <!-- Confirmation légère (campagne d'essais du 6 décembre, COMPTE-7) : l'autre appareil se
           retrouve déconnecté au milieu d'une saisie. -->
      <div class="actions" data-devices-others><InlineConfirm label={t("account.devices.others")} message={t("account.devices.others.confirm")} confirmLabel={t("account.devices.others.yes")} triggerVariant="ghost" kind="warn" onconfirm={autres} /></div>
    {/if}
  {/if}
  {#if global}<p class="err" role="alert">{global}</p>{/if}
</div>

<style>
  .sous {
    display: grid;
    gap: var(--sp-3);
    padding-top: var(--sp-4);
    border-top: 1px solid var(--hair);
  }
  .st {
    margin: 0;
    font-size: 1rem;
    font-weight: 650;
  }
  .apps {
    display: grid;
    gap: var(--sp-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .nom {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-2);
    font-weight: 560;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .puce {
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--accent-tint);
    color: var(--accent-text);
    font-size: var(--fs-micro);
    font-weight: 600;
  }
</style>
