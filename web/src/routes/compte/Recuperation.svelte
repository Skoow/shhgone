<script lang="ts">
  // Récupération par la clé (/account/recovery ; conception du compte par passkey §3.3 c,
  // §3.4, §5.4). Page montée seulement si __COMPTES__ (App.svelte).
  // 1. La clé (collage permis ; contrôle sur l'appareil avant tout envoi : « Clé mal recopiée »),
  //    seul A_r part (route recup) : jamais la clé.
  // 2. « Créez une passkey sur cet appareil » : la cérémonie d'ajout est chargée dès la session
  //    ouverte (récente), le clic appelle navigator.credentials.create sans requête avant.
  //    Sur ordinateur (D42-59, 2 décembre) : « Créez une passkey sur votre téléphone », par le QR
  //    du navigateur (parcours « hybride »), jamais sur l'ordinateur lui-même.
  //    « Plus tard » reste possible (la personne a peut-être ses passkeys sur un autre appareil).
  // Anti-robot (décision du 26 novembre) : preuve calculée en tâche de fond dès l'ouverture,
  // jointe à recup ; « Vérification en cours… » seulement si elle n'est pas finie à l'envoi.
  import { tick, untrack } from "svelte";
  import { abandonnerAjout, account, ajouterPasskey, annulerAttente, deuxiemeGesteAjout, estMobile, ouvrirAvecCle, passkeysDisponibles, preparerAjout, type Preuve } from "../../account/session.svelte";
  import { apresConnexion, navigate, suite } from "../../app/router.svelte";
  import { t } from "../../i18n/i18n.svelte";
  import { announce } from "../../ui/announce";
  import Banner from "../../ui/Banner.svelte";
  import Button from "../../ui/Button.svelte";
  import TextField from "../../ui/TextField.svelte";
  import AttenteAccord from "./AttenteAccord.svelte";
  import Cadre from "./Cadre.svelte";
  import DejaConnecte from "./DejaConnecte.svelte";
  import IndiceQr from "./IndiceQr.svelte";
  import NoteDemo from "./NoteDemo.svelte";
  import { annulee, codeDe, erreur } from "./erreurs";
  import { obtenirPreuve, preparerPreuve, preuvePrete } from "./preuve";

  const apres = suite(location.search);
  const dispo = passkeysDisponibles();
  const mobile = estMobile();

  // Déjà connecté (décision du propriétaire du 6 décembre, n° 15) : « cle » avec DejaConnecte.
  // « attente » : nouvel appareil, accord de l'appareil habituel attendu (D42-119).
  let vue = $state<"cle" | "attente" | "passkey" | "second" | "fini">("cle");
  let cle = $state("");
  let errCle = $state("");
  let bandeau = $state("");
  let envoi = $state(false);
  let pret = $state(false);
  let echec = $state(false);
  let ajoutee = $state(false);
  /** Téléphone ajouté (ordinateur) sans sortie PRF : la clé lui sera demandée une fois (§19). */
  let sansPrf = $state(false);
  let elCle: HTMLInputElement | undefined = $state();
  /** La preuve anti-robot n'était pas finie à l'envoi : « Vérification en cours… ». */
  let attente = $state(false);
  let quittee = false;
  $effect(() => () => {
    quittee = true;
    void abandonnerAjout();
  });

  $effect(() =>
    untrack(() => {
      if (vue !== "cle") return;
      preparerPreuve();
      const p = setInterval(() => vue === "cle" && preparerPreuve(), 30_000);
      return () => clearInterval(p);
    }),
  );
  async function preuve(): Promise<Preuve> {
    attente = !preuvePrete();
    try {
      return await obtenirPreuve();
    } finally {
      attente = false;
      preparerPreuve(); // la suivante, pour un nouvel essai
    }
  }

  async function ouvrir() {
    errCle = "";
    bandeau = "";
    envoi = true;
    let r: Awaited<ReturnType<typeof ouvrirAvecCle>>;
    try {
      r = await ouvrirAvecCle(cle, preuve);
    } catch (e) {
      const x = erreur(e, "cle", cle);
      if (x.champ === "cle") {
        errCle = x.texte;
        await tick();
        elCle?.focus();
      } else bandeau = x.texte;
      return;
    } finally {
      envoi = false;
    }
    cle = "";
    if (quittee) return annulerAttente();
    if (r === "attente") return void (vue = "attente");
    await ouverte();
  }

  async function ouverte() {
    announce(t("account.connected"));
    if (!dispo) return void (vue = "fini");
    vue = "passkey";
    await preparer();
  }

  async function preparer() {
    echec = false;
    try {
      pret = (await preparerAjout()) === "pret";
      if (!pret) bandeau ||= t("account.reauth.needed");
    } catch (e) {
      pret = false;
      bandeau ||= erreur(e, "parametres").texte;
    }
    echec = !pret;
  }

  // Rechargée avant son échéance (5 min au serveur).
  $effect(() => {
    if (vue !== "passkey" || !pret) return;
    const m = setInterval(preparer, 240_000);
    return () => clearInterval(m);
  });

  // Le geste : aucune requête avant navigator.credentials.create.
  async function creer() {
    bandeau = "";
    try {
      const r = mobile ? await ajouterPasskey("") : await ajouterPasskey(t("account.phone.name"), "hybride");
      if (r === "second") return void (vue = "second");
      sansPrf = r === "sans_prf";
      ajoutee = true;
      vue = "fini";
      announce(mobile ? t("account.passkeys.added") : t("account.phone.added"));
    } catch (e) {
      if (!annulee(e)) bandeau = erreur(e, "parametres").texte;
      await reprendre();
    }
  }
  /** Nouvelle cérémonie : celle d'avant a servi. */
  async function reprendre() {
    vue = "passkey";
    pret = false;
    await preparer();
  }
  async function second() {
    try {
      sansPrf = !(await deuxiemeGesteAjout());
    } catch (e) {
      bandeau = erreur(e, "parametres").texte;
      if (codeDe(e) !== "reseau") await reprendre();
      return;
    }
    ajoutee = true;
    vue = "fini";
    announce(mobile ? t("account.passkeys.added") : t("account.phone.added"));
  }
  async function annulerSecond() {
    bandeau = "";
    void abandonnerAjout();
    await reprendre();
  }
  const continuer = () => navigate(apresConnexion(apres, "/account"));
</script>

<Cadre forme="panneaux" titre={vue === "cle" ? t("account.recover.title") : vue === "attente" ? t("account.device.wait.title") : vue === "fini" ? t("account.connected.title") : mobile ? t("account.recover.passkey.title") : t("account.recover.passkey.title.phone")} sous={vue === "cle" ? t("account.recover.sub") : undefined}>
  {#if bandeau}<Banner kind="danger">{bandeau}</Banner>{/if}
  <p class="sr-only" role="status" data-attente-preuve>{attente ? t("account.robot.wait") : ""}</p>

  {#if vue === "cle" && account.etat === "ouvert" && !envoi}
    <DejaConnecte but="recuperation" />
  {:else if vue === "cle"}
    <form novalidate onsubmit={(e) => e.preventDefault()}>
      <TextField label={t("account.key.field")} hint={t("account.key.field.hint")} autocomplete="off" autocapitalize="characters" spellcheck="false" error={errCle || undefined} bind:value={cle} bind:el={elCle} oninput={() => (errCle = "")} />
      <Button type="submit" busy={attente} onpress={ouvrir}>{attente ? t("account.robot.wait") : envoi ? t("account.verifying") : t("account.key.open")}</Button>
      <NoteDemo />
    </form>
  {:else if vue === "attente"}
    <AttenteAccord onfin={() => void ouverte()} onerreur={(x) => ((bandeau = x), (vue = "cle"))} onannuler={() => void (vue = "cle")} />
  {:else if vue === "passkey"}
    <p class="note info-note">{t("account.recover.passkey.body")}</p>
    {#if !mobile}<IndiceQr />{/if}
    <div class="actions">
      {#if echec}
        <Button onpress={() => ((bandeau = ""), reprendre())}>{t("common.retry")}</Button>
      {:else}
        <Button busy={!pret} disabled={!pret} onpress={creer}>{t("account.passkeys.create")}</Button>
      {/if}
      <Button variant="ghost" onpress={() => void (vue = "fini")}>{t("account.later")}</Button>
    </div>
  {:else if vue === "second"}
    <p class="note info-note">{t("account.second.body")}</p>
    <div class="actions"><Button onpress={second}>{t("account.second.go")}</Button><Button variant="ghost" onpress={annulerSecond}>{t("common.cancel")}</Button></div>
  {:else}
    {#if ajoutee}<p class="note" role="status">{mobile ? t("account.passkeys.added") : t("account.phone.added")}</p>{/if}
    {#if ajoutee && sansPrf && !mobile}<p class="note info-note" data-telephone-sans-prf>{t("account.phone.noprf")}</p>{/if}
    {#if account.recupere}<p class="note" data-recupere>{t("account.recovered.banner")}</p>{/if}
    <div class="actions"><Button onpress={continuer}>{t("account.continue")}</Button></div>
  {/if}
</Cadre>
