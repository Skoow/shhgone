<script lang="ts">
  // Clé de récupération (conception du compte par passkey §3.4, §3.5) : la vérifier sur l'appareil, ou en créer une
  // nouvelle, montrée une fois ; un groupe retapé, puis l'ancienne ne sert plus. Rien de la clé ne part. Quitter avant
  // la fin demande confirmation.
  import { tick, untrack } from "svelte";
  import { account, enregistrerNouvelleCle, groupeAVerifier, preparerNouvelleCle, verifierCle } from "../../account/session.svelte";
  import { guardUnload } from "../../app/lifecycle";
  import { leaveGuard } from "../../app/router.svelte";
  import { t } from "../../i18n/i18n.svelte";
  import { announce } from "../../ui/announce";
  import Banner from "../../ui/Banner.svelte";
  import Button from "../../ui/Button.svelte";
  import TextField from "../../ui/TextField.svelte";
  import Cadre from "./Cadre.svelte";
  import CleRecup from "./CleRecup.svelte";
  import { erreur } from "./erreurs";
  import { avecPreuve, grave } from "./preuves.svelte";
  import VerifCle from "./VerifCle.svelte";

  /** `ondemande` : la nouvelle clé attend le téléphone (D42-225) ; `creer` : elle est accordée, on commence par elle. */
  let { onretour, ondemande, creer }: { onretour: () => void; ondemande: () => Promise<void>; creer: boolean } = $props();
  let vue = $state<"ferme" | "cle" | "verif" | "fini" | "controle" | "controlee">("ferme");
  let saisie = $state("");
  let errSaisie = $state("");
  let elSaisie: HTMLInputElement | undefined = $state();

  async function controler() {
    global = errSaisie = "";
    saisie = "";
    vue = "controle";
    await tick();
    elSaisie?.focus();
  }
  async function verifier() {
    errSaisie = "";
    try {
      if (await verifierCle(saisie)) {
        saisie = "";
        vue = "controlee";
        announce(t("account.recovery.check.ok"));
      } else errSaisie = t("account.recovery.check.ko");
    } catch (e) {
      const x = erreur(e, "parametres", saisie);
      if (x.champ === "cle") errSaisie = x.texte;
      else global = x.texte;
    }
    if (errSaisie) {
      await tick();
      elSaisie?.focus();
    }
  }
  let texte = $state("");
  /** Groupe à retaper, tiré une fois par clé (COMPTE-19). */
  const groupe = $derived(texte ? groupeAVerifier() : undefined);
  /** Clé copiée ou téléchargée (CleRecup) : « Revoir la clé » ne le perd pas. */
  let sauvee = $state(false);
  let global = $state("");

  /** Clé qui a servi, ou refusée par le téléphone : la vérifier ne sert plus, seule une nouvelle compte. */
  const aChanger = $derived(account.infos?.cleAChanger || account.recupere);
  /** Clé montrée, pas encore enregistrée. */
  const enCours = $derived(vue === "cle" || vue === "verif");
  $effect(() => {
    if (!enCours) return;
    const garde = untrack(() => leaveGuard?.arm({ confirm: () => window.confirm(t(account.cleIncertaine ? "leave.recovery.unsure" : "leave.recovery")), onleave: () => undefined }));
    const fermeture = guardUnload(() => true);
    return () => (garde?.(), fermeture());
  });

  async function commencer() {
    global = "";
    try {
      const r = await grave("cle", async () => void (texte = await preparerNouvelleCle()));
      if (r === "attente") return await ondemande();
      if (r === "renonce") return;
    } catch (e) {
      return void (global = erreur(e, "parametres").texte);
    }
    sauvee = false;
    vue = "cle";
  }
  $effect(() => untrack(() => void (creer && commencer())));
  async function enregistrer() {
    global = "";
    try {
      if (!(await avecPreuve("une", enregistrerNouvelleCle))) return;
    } catch (e) {
      return void (global = account.cleIncertaine ? t("account.recovery.unsure") : erreur(e, "parametres").texte);
    }
    texte = "";
    vue = "fini";
    announce(t("account.recovery.done"));
  }
</script>

<Cadre titre={t("account.section.recovery")} {onretour}>
  {#if vue !== "fini" && account.infos?.cleAChanger}<Banner kind="warn">{t("account.recovery.refused")}</Banner>
  {:else if vue !== "fini" && account.recupere}<Banner kind="warn">{t("account.recovered.banner")}</Banner>{/if}
  <div class="carte" data-cle-compte={vue}>
    {#if vue === "ferme" || vue === "fini" || vue === "controlee"}
      {#if vue === "fini"}<p class="ok" role="status">{t("account.recovery.done")}</p>
      {:else if vue === "controlee"}<p class="ok" role="status" data-cle-verifiee>{t("account.recovery.check.ok")}</p>
      {:else}<p data-recovery-body>{t("account.recovery.body")}</p>{/if}
      <div class="actions">
        {#if vue === "ferme" && !aChanger}<Button variant="secondary" onpress={controler}>{t("account.recovery.check")}</Button>{/if}
        {#if vue === "ferme"}<Button onpress={commencer}>{t("account.recovery.new")}</Button>
        {:else}<Button onpress={onretour}>{t("account.recovery.close")}</Button>{/if}
      </div>
    {:else if vue === "controle"}
      <form novalidate onsubmit={(e) => e.preventDefault()}>
        <TextField label={t("account.key.field")} hint={t("account.recovery.check.hint")} autocomplete="off" autocapitalize="characters" spellcheck="false" error={errSaisie || undefined} bind:value={saisie} bind:el={elSaisie} oninput={() => (errSaisie = "")} />
        <div class="actions">
          <Button variant="secondary" onpress={() => void (vue = "ferme")}>{t("common.cancel")}</Button>
          <Button type="submit" onpress={verifier}>{t("account.recovery.check.go")}</Button>
        </div>
      </form>
    {:else if vue === "cle"}
      <CleRecup {texte} pseudo={account.profil?.pseudo} avertissement={t(account.cleIncertaine ? "account.recovery.unsure" : "account.recovery.notyet")} bind:sauvee onnotee={() => void (vue = "verif")} />
    {:else}
      <VerifCle {texte} groupe={groupe!} bouton={t("account.recovery.save")} onjuste={enregistrer} onrevoir={() => void (vue = "cle")} />
    {/if}
    {#if global}<p class="err" role="alert">{global}</p>{/if}
  </div>
</Cadre>

<style>
  .carte {
    display: grid;
    gap: var(--sp-5);
    padding: var(--sp-5);
    border-radius: var(--r-xl);
    background: var(--surface-1);
  }
  @media (max-width: 479px) {
    .carte {
      padding: var(--sp-5) var(--sp-4);
    }
  }
  p {
    margin: 0;
    text-align: center;
    text-wrap: pretty;
  }
  .ok {
    color: var(--accent-text);
    font-weight: 560;
  }
  .err {
    color: var(--danger);
  }
</style>
