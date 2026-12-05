<script lang="ts">
  // Verrou (D42-88, décision du propriétaire du 3 décembre) : réglé seulement ici. Un interrupteur
  // « Verrou » ; désactivé, rien d'autre. En l'activant : un cadre compact pour choisir le code
  // (deux fois) et, sur téléphone, Face ID ; puis trois interrupteurs « Protéger : Paramètres /
  // Salons / Partages », changés seulement verrou ouvert (sinon : l'écran de déverrouillage
  // compact). Le retirer demande le code. Aucun texte explicatif ; seulement les erreurs utiles.
  // D42-105 (5 décembre) : un nouveau code compte 6 chiffres. Un code à 4 chiffres d'avant
  // s'ouvre toujours ; un bandeau propose « Passer à 6 chiffres » (code actuel, puis le nouveau
  // deux fois : changerCode, même clé de liste, Face ID gardée). `changer` : Compte.svelte ouvre
  // ce cadre directement depuis son bandeau.
  import { tick, untrack } from "svelte";
  import { t } from "../../../i18n/i18n.svelte";
  import { activer, changerCode, desactiver, protegerPage, verrou } from "../../../salon/verrou.svelte";
  import { CHIFFRES, CHIFFRES_ANCIENS, PAGES_VERROU, type PageVerrou } from "../../../storage/verrou";
  import { announce } from "../../../ui/announce";
  import Banner from "../../../ui/Banner.svelte";
  import Button from "../../../ui/Button.svelte";
  import Switch from "../../../ui/Switch.svelte";
  import TextField from "../../../ui/TextField.svelte";
  import VerrouEcran from "../../VerrouEcran.svelte";
  import BoutonVerrouiller from "../../BoutonVerrouiller.svelte";
  import { garderChiffres, texteAttente, texteEchec } from "../../verrou-texte";
  import Section from "./Section.svelte";

  /** Ouvrir tout de suite « Passer à 6 chiffres » (bandeau de Compte.svelte). */
  let { changer = false }: { changer?: boolean } = $props();

  let etape = $state<"repos" | "choisir" | "retirer" | "changer">("repos");
  let code = $state("");
  let code2 = $state("");
  /** « Passer à 6 chiffres » : le code actuel (4 chiffres). */
  let ancien = $state("");
  let bio = $state(false);
  let erreur = $state("");
  let premier: HTMLInputElement | undefined = $state();
  /** Calcul du code en cours (Argon2) : « Vérification… » sur le bouton (TRANS-3). */
  let calcul = $state(false);
  let pages: HTMLFieldSetElement | undefined = $state();
  // Attente après trop d'essais (TRANS-1) : décompte à jour chaque seconde, effacé à la fin.
  let now = $state(Date.now());
  $effect(() => {
    if (verrou.attenteJusqua <= now) return;
    const id = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(id);
  });
  const attente = $derived(Math.max(0, verrou.attenteJusqua - now));
  const enAttente = $derived(attente > 0);
  const erreurVue = $derived(enAttente && (etape === "retirer" || etape === "changer") ? t("verrou.trop") : erreur || undefined);
  const aide = $derived(enAttente && (etape === "retirer" || etape === "changer") ? texteAttente(attente) : undefined);
  async function enCalcul<T>(f: () => Promise<T>): Promise<T> {
    calcul = true;
    try {
      return await f();
    } finally {
      calcul = false;
    }
  }

  const actif = $derived(verrou.statut === "ouvert" || verrou.statut === "verrouille");
  /** Code d'avant D42-105, à remplacer. */
  const court = $derived(actif && verrou.chiffres === CHIFFRES_ANCIENS);
  // Chiffres seulement, collage compris ; nouveau code : 6 ; code posé : sa longueur.
  $effect(() => {
    const n = etape === "retirer" ? verrou.chiffres : CHIFFRES;
    const a = garderChiffres(code, n);
    const b = garderChiffres(code2, CHIFFRES);
    const c = garderChiffres(ancien, verrou.chiffres);
    if (a !== code) code = a;
    if (b !== code2) code2 = b;
    if (c !== ancien) ancien = c;
  });
  $effect(() => {
    if (changer && court) untrack(() => void commencer("changer"));
  });

  async function commencer(e: "choisir" | "retirer" | "changer") {
    etape = e;
    code = code2 = ancien = "";
    bio = false;
    erreur = "";
    await tick();
    premier?.focus();
  }
  function annuler() {
    etape = "repos";
    code = code2 = ancien = "";
    erreur = "";
  }
  async function valider(e: SubmitEvent) {
    e.preventDefault();
    erreur = "";
    const c = code;
    if (c.length !== CHIFFRES) return void (erreur = t("verrou.format", { n: CHIFFRES }));
    if (c !== code2) return void (erreur = t("verrou.differents"));
    const r = await enCalcul(() => activer(c, bio && verrou.bioPossible));
    code = code2 = "";
    if (r === "stockage") return void (erreur = t("verrou.stockage"));
    etape = "repos";
    announce(t(r === "bio" ? "verrou.bio.rate" : "verrou.on"));
    // Focus sur le groupe « Protéger » qui apparaît (TRANS-4), plus sur <body>.
    await tick();
    pages?.querySelector<HTMLElement>("input, button")?.focus();
  }
  async function retirer(e: SubmitEvent) {
    e.preventDefault();
    if (calcul || enAttente) return;
    erreur = "";
    const r = await enCalcul(() => desactiver(code));
    code = "";
    if (r !== "ok") return void (erreur = texteEchec(r));
    etape = "repos";
    announce(t("verrou.off"));
  }
  async function changerLeCode(e: SubmitEvent) {
    e.preventDefault();
    erreur = "";
    if (code.length !== CHIFFRES) return void (erreur = t("verrou.format", { n: CHIFFRES }));
    if (code !== code2) return void (erreur = t("verrou.differents"));
    if (calcul || enAttente) return;
    const r = await enCalcul(() => changerCode(ancien, code));
    ancien = code = code2 = "";
    if (r !== "ok") return void (erreur = texteEchec(r));
    etape = "repos";
    announce(t("verrou.change"));
  }
  async function proteger(p: PageVerrou, oui: boolean) {
    erreur = "";
    if (!(await protegerPage(p, oui))) erreur = t("verrou.stockage");
  }
</script>

<Section id="sec-verrou" titre={t("verrou.titre")}>
  <div class="verrou" data-lock-settings={verrou.statut}>
    {#if court && etape !== "changer" && etape !== "retirer"}
      <div data-lock-short><Banner kind="warn" action={{ label: t("verrou.court.action"), onpress: () => commencer("changer") }}>{t("verrou.court")}</Banner></div>
    {/if}
    <Switch label={t("verrou.titre")} checked={actif ? etape !== "retirer" : etape === "choisir"} onchange={(v) => (v ? (actif ? annuler() : commencer("choisir")) : actif ? commencer("retirer") : annuler())} />
    <!-- Ce que protège le code d'accès et que faire si on l'oublie (COMPTE-17). -->
    <p class="explique" data-lock-explain>{t("verrou.explication")}</p>
    {#if etape === "choisir" && !actif}
      <form class="cadre" onsubmit={valider} data-lock-setup>
        <div class="deux">
          <TextField label={t("verrou.code", { n: CHIFFRES })} bind:value={code} bind:el={premier} type="password" inputmode="numeric" pattern="[0-9]*" autocomplete="off" spellcheck={false} data-lock-new />
          <TextField label={t("verrou.confirmer")} bind:value={code2} type="password" inputmode="numeric" pattern="[0-9]*" autocomplete="off" spellcheck={false} error={erreur || undefined} data-lock-new2 />
        </div>
        {#if verrou.bioPossible}<Switch label={t("verrou.bio")} checked={bio} onchange={(v) => (bio = v)} />{/if}
        <div class="row">
          <Button type="submit" variant="primary" busy={calcul} data-lock-save>{calcul ? t("verrou.verification") : t("verrou.activer")}</Button>
          <Button variant="secondary" onpress={annuler}>{t("verrou.annuler")}</Button>
        </div>
      </form>
    {:else if etape === "changer" && court}
      <form class="cadre" onsubmit={changerLeCode} data-lock-change>
        <TextField label={t("verrou.actuel")} bind:value={ancien} bind:el={premier} type="password" inputmode="numeric" pattern="[0-9]*" autocomplete="off" spellcheck={false} data-lock-old />
        <div class="deux">
          <TextField label={t("verrou.code", { n: CHIFFRES })} bind:value={code} type="password" inputmode="numeric" pattern="[0-9]*" autocomplete="off" spellcheck={false} data-lock-new />
          <TextField label={t("verrou.confirmer")} bind:value={code2} type="password" inputmode="numeric" pattern="[0-9]*" autocomplete="off" spellcheck={false} error={erreurVue} hint={aide} data-lock-new2 />
        </div>
        <div class="row">
          <Button type="submit" variant="primary" disabled={enAttente} busy={calcul} data-lock-change-ok>{calcul ? t("verrou.verification") : t("verrou.changer")}</Button>
          <Button variant="secondary" onpress={annuler}>{t("verrou.annuler")}</Button>
        </div>
      </form>
    {:else if etape === "retirer" && actif}
      <form class="cadre" onsubmit={retirer} data-lock-remove>
        <TextField label={t("verrou.code", { n: verrou.chiffres })} bind:value={code} bind:el={premier} type="password" inputmode="numeric" pattern="[0-9]*" autocomplete="off" spellcheck={false} error={erreurVue} hint={aide} data-lock-code />
        <div class="row">
          <Button type="submit" variant="primary" disabled={enAttente} busy={calcul} data-lock-remove-ok>{calcul ? t("verrou.verification") : t("verrou.retirer")}</Button>
          <Button variant="secondary" onpress={annuler}>{t("verrou.annuler")}</Button>
        </div>
      </form>
    {:else if verrou.statut === "verrouille"}
      <VerrouEcran page="reglage" />
    {:else if verrou.statut === "ouvert"}
      <fieldset class="pages" bind:this={pages} data-lock-pages>
        <legend>{t("verrou.proteger")}</legend>
        {#each PAGES_VERROU as p (p)}
          <div data-lock-page={p}><Switch sub label={t(`verrou.page.${p}`)} checked={verrou.pages[p]} onchange={(v) => void proteger(p, v)} /></div>
        {/each}
        {#if erreur}<p class="err" role="alert">{erreur}</p>{/if}
      </fieldset>
      <BoutonVerrouiller />
    {/if}
  </div>
</Section>

<style>
  .verrou {
    display: grid;
    gap: var(--sp-3);
    min-width: 0;
  }
  .explique {
    margin: 0;
    max-width: 40rem;
    color: var(--text-2);
    font-size: var(--fs-small);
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
