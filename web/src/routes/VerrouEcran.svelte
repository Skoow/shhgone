<script lang="ts">
  // Écran de déverrouillage compact (D42-88) : seul contenu d'une page protégée (Paramètres,
  // Salons, Partages) tant que le verrou est fermé ; aussi dans le réglage du verrou de
  // Paramètres, quand Paramètres n'est pas protégé mais que le verrou est fermé. Code masqué
  // (jamais gardé), Face ID au choix, « Code oublié » (propose « Se déconnecter », D42-91). Nommé
  // « Code d'accès » dans l'interface (D42-91). Aucun texte explicatif : seulement les
  // messages d'erreur utiles (code incorrect, attente). Un déverrouillage vaut pour toutes les
  // pages pendant la session (K_L en mémoire, salon/verrou.svelte.ts).
  import { tick } from "svelte";
  import { t } from "../i18n/i18n.svelte";
  import { accountFlag } from "../app/account-flag.svelte";
  import { navigate } from "../app/router.svelte";
  import { deverrouiller, deverrouillerBio, verrou } from "../salon/verrou.svelte";
  import type { PageVerrou } from "../storage/verrou";
  import { garderChiffres, texteAttente, texteEchec } from "./verrou-texte";
  import { announce } from "../ui/announce";
  import Button from "../ui/Button.svelte";
  import { Lock, LockOpen, ScanFace } from "../ui/Icon";
  import InlineConfirm from "../ui/InlineConfirm.svelte";
  import TextField from "../ui/TextField.svelte";

  /** Page protégée affichée (nom stable pour les tests) ; « reglage » : dans Paramètres, non protégé. */
  let { page }: { page: PageVerrou | "reglage" } = $props();

  let code = $state("");
  let erreur = $state("");
  let champ: HTMLInputElement | undefined = $state();
  let now = $state(Date.now());
  $effect(() => {
    if (verrou.attenteJusqua <= now) return;
    const id = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(id);
  });
  const attente = $derived(Math.max(0, verrou.attenteJusqua - now));
  // Attente en cours (TRANS-1, TRANS-2) : dite dès l'affichage de l'écran (rechargement compris),
  // avec un décompte qui se met à jour chaque seconde (texte d'aide, non annoncé) ; l'alerte
  // « Trop d'essais » n'est lue qu'une fois ; la fin de l'attente est annoncée et efface le message.
  const enAttente = $derived(attente > 0);
  let etaitEnAttente = false;
  $effect(() => {
    if (enAttente) etaitEnAttente = true;
    else if (etaitEnAttente) {
      etaitEnAttente = false;
      erreur = "";
      announce(t("verrou.attente.fin"));
    }
  });
  // Calcul du code (Argon2, ~2 s) en cours : bouton occupé, « Vérification… » (TRANS-3).
  let calcul = $state(false);

  // Longueur du code posé (D42-105 : 6 ; 4 pour un code d'avant) ; chiffres seulement, collage
  // compris (« 123 456 » → « 123456 »).
  $effect(() => {
    const c = garderChiffres(code, verrou.chiffres);
    if (c !== code) code = c;
  });
  /** Après l'ouverture, le focus va au titre de la page qui apparaît (TRANS-4, proposition A). */
  async function focusTitre() {
    await tick();
    document.querySelector<HTMLElement>("main h1")?.focus();
  }
  async function ouvrir(e: SubmitEvent) {
    e.preventDefault();
    if (calcul || enAttente) return;
    erreur = "";
    calcul = true;
    let r: Awaited<ReturnType<typeof deverrouiller>>;
    try {
      r = await deverrouiller(code);
    } finally {
      calcul = false;
    }
    code = "";
    if (r !== "ok") {
      now = Date.now();
      erreur = texteEchec(r, now);
      await tick();
      champ?.focus();
    } else if (page !== "reglage") await focusTitre();
  }
  async function ouvrirBio() {
    erreur = "";
    if ((await deverrouillerBio()) !== "ok") erreur = t("verrou.bio.echec");
    else if (page !== "reglage") await focusTitre();
  }
  // « Code oublié » (D42-91) : « Se déconnecter » (confirmé) ; la déconnexion efface la base du
  // compte, code d'accès compris ; à la reconnexion avec la passkey, il est à refaire. La page ne
  // passe à la connexion qu'après la déconnexion (comme Compte.svelte).
  async function oublier() {
    if (!accountFlag.logout) return;
    await accountFlag.logout();
    announce(t("account.logout.done"));
    navigate("/account/sign-in");
  }
</script>

<section class={["ecran", page === "reglage" && "dans-reglage"]} aria-labelledby="verrou-t" data-lock-screen={page}>
  <h2 id="verrou-t" class="t"><Lock size={18} strokeWidth={1.9} aria-hidden="true" />{t("verrou.ferme")}</h2>
  <form class="f" onsubmit={ouvrir}>
    <TextField
      label={t("verrou.code", { n: verrou.chiffres })}
      bind:value={code}
      bind:el={champ}
      type="password"
      inputmode="numeric"
      pattern="[0-9]*"
      autocomplete="off"
      spellcheck={false}
      error={enAttente ? t("verrou.trop") : erreur || undefined}
      hint={enAttente ? texteAttente(attente) : undefined}
      data-lock-code
    />
    <div class="row">
      <Button type="submit" variant="primary" disabled={enAttente} busy={calcul} data-lock-unlock>
        {#snippet icon()}<LockOpen size={18} strokeWidth={1.9} />{/snippet}
        {calcul ? t("verrou.verification") : t("verrou.ouvrir")}
      </Button>
      {#if verrou.bio && verrou.bioPossible}
        <Button variant="secondary" onpress={ouvrirBio} data-lock-bio>
          {#snippet icon()}<ScanFace size={18} strokeWidth={1.75} />{/snippet}
          {t("verrou.bio")}
        </Button>
      {/if}
    </div>
  </form>
  <div class="oubli" data-lock-forgot>
    <InlineConfirm label={t("verrou.oubli")} message={t("verrou.oubli.confirm")} confirmLabel={t("verrou.oubli.oui")} kind="danger" triggerVariant="ghost" dense onconfirm={oublier} />
  </div>
</section>

<style>
  .ecran {
    display: grid;
    gap: var(--sp-3);
    width: 100%;
    max-width: 22rem;
    margin: var(--sp-5) auto;
    padding: var(--sp-4);
    border-radius: var(--r-lg);
    background: var(--surface-1);
    box-shadow: inset 0 0 0 1px var(--hair);
  }
  .dans-reglage {
    margin: 0;
    max-width: none;
    padding: 0;
    background: none;
    box-shadow: none;
  }
  .t {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    margin: 0;
    font-size: var(--fs-body);
    font-weight: 650;
  }
  .f {
    display: grid;
    gap: var(--sp-3);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-2);
  }
  .oubli {
    justify-self: start;
  }
</style>
