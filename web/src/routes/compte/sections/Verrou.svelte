<script lang="ts">
  // Verrou (D42-88, décision du propriétaire du 3 décembre) : réglé seulement ici. Un interrupteur
  // « Verrou » ; désactivé, rien d'autre. En l'activant : un cadre compact pour choisir le code
  // (deux fois) et, sur téléphone, Face ID ; puis trois interrupteurs « Protéger : Paramètres /
  // Salons / Partages », changés seulement verrou ouvert (sinon : l'écran de déverrouillage
  // compact). Le retirer demande le code. Aucun texte explicatif ; seulement les erreurs utiles.
  import { tick } from "svelte";
  import { t } from "../../../i18n/i18n.svelte";
  import { activer, desactiver, protegerPage, verrou } from "../../../salon/verrou.svelte";
  import { PAGES_VERROU, type PageVerrou } from "../../../storage/verrou";
  import { announce } from "../../../ui/announce";
  import Button from "../../../ui/Button.svelte";
  import Switch from "../../../ui/Switch.svelte";
  import TextField from "../../../ui/TextField.svelte";
  import VerrouEcran from "../../VerrouEcran.svelte";
  import { texteEchec } from "../../verrou-texte";
  import Section from "./Section.svelte";

  let etape = $state<"repos" | "choisir" | "retirer">("repos");
  let code = $state("");
  let code2 = $state("");
  let bio = $state(false);
  let erreur = $state("");
  let premier: HTMLInputElement | undefined = $state();

  const actif = $derived(verrou.statut === "ouvert" || verrou.statut === "verrouille");
  const chiffres = (s: string) => s.replace(/\D/g, "").slice(0, 4);

  async function commencer(e: "choisir" | "retirer") {
    etape = e;
    code = code2 = "";
    bio = false;
    erreur = "";
    await tick();
    premier?.focus();
  }
  function annuler() {
    etape = "repos";
    code = code2 = "";
    erreur = "";
  }
  async function valider(e: SubmitEvent) {
    e.preventDefault();
    erreur = "";
    const c = chiffres(code);
    if (c.length !== 4) return void (erreur = t("verrou.format"));
    if (c !== chiffres(code2)) return void (erreur = t("verrou.differents"));
    const r = await activer(c, bio && verrou.bioPossible);
    code = code2 = "";
    if (r === "stockage") return void (erreur = t("verrou.stockage"));
    etape = "repos";
    announce(t(r === "bio" ? "verrou.bio.rate" : "verrou.on"));
  }
  async function retirer(e: SubmitEvent) {
    e.preventDefault();
    erreur = "";
    const r = await desactiver(chiffres(code));
    code = "";
    if (r !== "ok") return void (erreur = texteEchec(r));
    etape = "repos";
    announce(t("verrou.off"));
  }
  async function proteger(p: PageVerrou, oui: boolean) {
    erreur = "";
    if (!(await protegerPage(p, oui))) erreur = t("verrou.stockage");
  }
</script>

<Section id="sec-verrou" titre={t("verrou.titre")}>
  <div class="verrou" data-lock-settings={verrou.statut}>
    <Switch label={t("verrou.titre")} checked={actif ? etape !== "retirer" : etape === "choisir"} onchange={(v) => (v ? (actif ? annuler() : commencer("choisir")) : actif ? commencer("retirer") : annuler())} />
    {#if etape === "choisir" && !actif}
      <form class="cadre" onsubmit={valider} data-lock-setup>
        <div class="deux">
          <TextField label={t("verrou.code")} bind:value={code} bind:el={premier} type="password" inputmode="numeric" pattern="[0-9]*" maxlength={4} autocomplete="new-password" data-lock-new />
          <TextField label={t("verrou.confirmer")} bind:value={code2} type="password" inputmode="numeric" pattern="[0-9]*" maxlength={4} autocomplete="new-password" error={erreur || undefined} data-lock-new2 />
        </div>
        {#if verrou.bioPossible}<Switch label={t("verrou.bio")} checked={bio} onchange={(v) => (bio = v)} />{/if}
        <div class="row">
          <Button type="submit" variant="primary" data-lock-save>{t("verrou.activer")}</Button>
          <Button variant="secondary" onpress={annuler}>{t("verrou.annuler")}</Button>
        </div>
      </form>
    {:else if etape === "retirer" && actif}
      <form class="cadre" onsubmit={retirer} data-lock-remove>
        <TextField label={t("verrou.code")} bind:value={code} bind:el={premier} type="password" inputmode="numeric" pattern="[0-9]*" maxlength={4} autocomplete="off" error={erreur || undefined} data-lock-code />
        <div class="row">
          <Button type="submit" variant="primary" disabled={verrou.attenteJusqua > Date.now()} data-lock-remove-ok>{t("verrou.retirer")}</Button>
          <Button variant="secondary" onpress={annuler}>{t("verrou.annuler")}</Button>
        </div>
      </form>
    {:else if verrou.statut === "verrouille"}
      <VerrouEcran page="reglage" />
    {:else if verrou.statut === "ouvert"}
      <fieldset class="pages" data-lock-pages>
        <legend>{t("verrou.proteger")}</legend>
        {#each PAGES_VERROU as p (p)}
          <div data-lock-page={p}><Switch sub label={t(`verrou.page.${p}`)} checked={verrou.pages[p]} onchange={(v) => void proteger(p, v)} /></div>
        {/each}
        {#if erreur}<p class="err" role="alert">{erreur}</p>{/if}
      </fieldset>
    {/if}
  </div>
</Section>

<style>
  .verrou {
    display: grid;
    gap: var(--sp-3);
    min-width: 0;
  }
  .cadre {
    display: grid;
    gap: var(--sp-3);
    max-width: 24rem;
    padding: var(--sp-4);
    border-radius: var(--r-lg);
    background: var(--surface-1);
    box-shadow: inset 0 0 0 1px var(--hair);
  }
  .deux {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--sp-3);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-2);
  }
  .pages {
    display: grid;
    gap: var(--sp-1);
    margin: 0;
    padding: 0;
    border: 0;
    min-width: 0;
  }
  legend {
    padding: 0;
    margin-bottom: var(--sp-1);
    color: var(--text-2);
    font-size: var(--fs-small);
    font-weight: 600;
  }
  .err {
    margin: 0;
    color: var(--danger);
    font-size: var(--fs-small);
  }
</style>
