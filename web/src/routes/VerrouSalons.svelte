<script lang="ts">
  // Verrou facultatif de « Mes salons » (D42-70), en haut de /rooms : c'est là qu'il protège quelque
  // chose (le retour d'un clic des salons), propre à l'appareil, et une personne sans compte n'a
  // pas d'autre page de réglages. `mode` : « ecran » (liste verrouillée : code, Face ID, « Code
  // oublié ») ou « reglage » (activer, verrouiller maintenant, retirer le verrou).
  // Le code se tape masqué ; il n'est jamais gardé (seule la clé qui en est tirée sert, puis part).
  import { tick } from "svelte";
  import { formatDuration } from "../i18n/format";
  import { getLang, t } from "../i18n/i18n.svelte";
  import { activer, desactiver, deverrouiller, deverrouillerBio, reinitialiser, verrou, verrouiller, type Ouverture } from "../salon/verrou.svelte";
  import { ESSAIS_LIBRES } from "../storage/verrou";
  import { announce } from "../ui/announce";
  import Button from "../ui/Button.svelte";
  import { Lock, LockOpen, ScanFace } from "../ui/Icon";
  import InlineConfirm from "../ui/InlineConfirm.svelte";
  import Switch from "../ui/Switch.svelte";
  import TextField from "../ui/TextField.svelte";

  let { mode }: { mode: "ecran" | "reglage" } = $props();
  const lang = $derived(getLang());

  let etape = $state<"repos" | "choisir" | "retirer">("repos");
  let code = $state("");
  let code2 = $state("");
  let bio = $state(false);
  let erreur = $state("");
  let premier: HTMLInputElement | undefined = $state();
  let now = $state(Date.now());
  $effect(() => {
    if (verrou.attenteJusqua <= now) return;
    const id = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(id);
  });
  const attente = $derived(Math.max(0, verrou.attenteJusqua - now));

  const chiffres = (s: string) => s.replace(/\D/g, "").slice(0, 4);
  function texteEchec(r: Ouverture): string {
    now = Date.now();
    if (r === "stockage") return t("rooms.lock.storage");
    if (r === "attente" || verrou.attenteJusqua > now) return t("rooms.lock.wait", { d: formatDuration((verrou.attenteJusqua - now) / 1000, lang) });
    const reste = ESSAIS_LIBRES - verrou.echecs;
    return reste > 0 ? t("rooms.lock.wrong.left", { n: reste }) : t("rooms.lock.wrong");
  }
  async function ouvrir(e: SubmitEvent) {
    e.preventDefault();
    erreur = "";
    const r = await deverrouiller(chiffres(code));
    code = "";
    if (r !== "ok") {
      erreur = texteEchec(r);
      await tick();
      premier?.focus();
    }
  }
  async function ouvrirBio() {
    erreur = "";
    if ((await deverrouillerBio()) !== "ok") erreur = t("rooms.lock.bio.echec");
  }
  async function oublier() {
    const n = await reinitialiser();
    announce(t("rooms.lock.forgot.done", { n }));
  }
  async function commencer(e: "choisir" | "retirer") {
    etape = e;
    code = "";
    code2 = "";
    bio = false;
    erreur = "";
    await tick();
    premier?.focus();
  }
  async function valider(e: SubmitEvent) {
    e.preventDefault();
    erreur = "";
    const c = chiffres(code);
    if (c.length !== 4) return void (erreur = t("rooms.lock.format"));
    if (c !== chiffres(code2)) return void (erreur = t("rooms.lock.mismatch"));
    const r = await activer(c, bio && verrou.bioPossible);
    code = code2 = "";
    if (r === "stockage") return void (erreur = t("rooms.lock.storage"));
    etape = "repos";
    announce(t(r === "bio" ? "rooms.lock.bio.failed" : "rooms.lock.on"));
  }
  async function retirer(e: SubmitEvent) {
    e.preventDefault();
    erreur = "";
    const r = await desactiver(chiffres(code));
    code = "";
    if (r !== "ok") return void (erreur = texteEchec(r));
    etape = "repos";
    announce(t("rooms.lock.off"));
  }
</script>

{#if mode === "ecran"}
  <section class="ecran" aria-labelledby="verrou-t" data-rooms-locked>
    <span class="art" aria-hidden="true"><Lock size={24} strokeWidth={1.75} /></span>
    <h2 id="verrou-t" class="t">{t("rooms.lock.locked.title")}</h2>
    <p class="d">{t("rooms.lock.locked.body")}</p>
    <form class="f" onsubmit={ouvrir}>
      <TextField label={t("rooms.lock.code")} bind:value={code} bind:el={premier} type="password" inputmode="numeric" pattern="[0-9]*" maxlength={4} autocomplete="off" error={erreur || undefined} data-lock-code />
      <div class="row">
        <Button type="submit" variant="primary" disabled={attente > 0} data-lock-unlock>
          {#snippet icon()}<LockOpen size={18} strokeWidth={1.9} />{/snippet}
          {t("rooms.lock.unlock")}
        </Button>
        {#if verrou.bio && verrou.bioPossible}
          <Button variant="secondary" onpress={ouvrirBio} data-lock-bio>
            {#snippet icon()}<ScanFace size={18} strokeWidth={1.75} />{/snippet}
            {t("rooms.lock.bio")}
          </Button>
        {/if}
      </div>
    </form>
    <div class="oubli" data-lock-forgot>
      <InlineConfirm label={t("rooms.lock.forgot")} message={t("rooms.lock.forgot.confirm")} confirmLabel={t("rooms.lock.forgot.yes")} kind="danger" triggerVariant="ghost" dense onconfirm={oublier} />
    </div>
  </section>
{:else if etape === "choisir"}
  <section class="reglage ouvert" aria-labelledby="verrou-n" data-lock-setup>
    <h2 id="verrou-n" class="t">{t("rooms.lock.new.title")}</h2>
    <form class="f" onsubmit={valider}>
      <div class="deux">
        <TextField label={t("rooms.lock.code")} bind:value={code} bind:el={premier} type="password" inputmode="numeric" pattern="[0-9]*" maxlength={4} autocomplete="new-password" data-lock-new />
        <TextField label={t("rooms.lock.confirm")} bind:value={code2} type="password" inputmode="numeric" pattern="[0-9]*" maxlength={4} autocomplete="new-password" error={erreur || undefined} data-lock-new2 />
      </div>
      {#if verrou.bioPossible}
        <Switch label={t("rooms.lock.bio.use")} hint={t("rooms.lock.bio.use.hint")} checked={bio} onchange={(v) => (bio = v)} />
      {/if}
      <p class="d">{t("rooms.lock.honest")}</p>
      <div class="row">
        <Button type="submit" variant="primary" data-lock-save>{t("rooms.lock.save")}</Button>
        <Button variant="secondary" onpress={() => void (etape = "repos")}>{t("rooms.lock.cancel")}</Button>
      </div>
    </form>
  </section>
{:else if etape === "retirer"}
  <section class="reglage ouvert" aria-labelledby="verrou-r" data-lock-remove>
    <h2 id="verrou-r" class="t">{t("rooms.lock.disable.title")}</h2>
    <form class="f" onsubmit={retirer}>
      <TextField label={t("rooms.lock.code")} bind:value={code} bind:el={premier} type="password" inputmode="numeric" pattern="[0-9]*" maxlength={4} autocomplete="off" error={erreur || undefined} data-lock-code />
      <div class="row">
        <Button type="submit" variant="primary" disabled={attente > 0} data-lock-remove-ok>{t("rooms.lock.disable")}</Button>
        <Button variant="secondary" onpress={() => void (etape = "repos")}>{t("rooms.lock.cancel")}</Button>
      </div>
    </form>
  </section>
{:else}
  <section class="reglage" aria-labelledby="verrou-l" data-lock-row={verrou.statut}>
    <span class="art petit" aria-hidden="true">{#if verrou.statut === "ouvert"}<Lock size={18} strokeWidth={1.75} />{:else}<LockOpen size={18} strokeWidth={1.75} />{/if}</span>
    <div class="tx">
      <h2 id="verrou-l" class="t petit">{t("rooms.lock.title")}</h2>
      <p class="d">{t(verrou.statut === "ouvert" ? "rooms.lock.hint.on" : "rooms.lock.hint.off")}</p>
    </div>
    <div class="row fin">
      {#if verrou.statut === "ouvert"}
        <Button variant="secondary" dense onpress={() => (verrouiller(), announce(t("rooms.lock.locked.done")))} data-lock-now>
          {#snippet icon()}<Lock size={18} strokeWidth={1.75} />{/snippet}
          {t("rooms.lock.now")}
        </Button>
        <Button variant="ghost" dense onpress={() => commencer("retirer")} data-lock-disable>{t("rooms.lock.disable")}</Button>
      {:else}
        <Button variant="secondary" dense onpress={() => commencer("choisir")} data-lock-activate>{t("rooms.lock.activate")}</Button>
      {/if}
    </div>
  </section>
{/if}

<style>
  .ecran {
    display: grid;
    justify-items: center;
    gap: var(--sp-3);
    padding: var(--sp-6) var(--sp-5);
    border: 1px solid var(--hair-2);
    border-radius: var(--r-xl);
    background: var(--vessel);
    box-shadow: var(--edge-hi);
    text-align: center;
  }
  .ecran .f {
    width: min(100%, 22rem);
    text-align: start;
  }
  .ecran .row {
    justify-content: center;
  }
  .art {
    display: grid;
    place-items: center;
    flex: none;
    width: 48px;
    height: 48px;
    border-radius: var(--r-lg);
    background: var(--surface-1);
    box-shadow: inset 0 0 0 1px var(--hair);
    color: var(--accent);
  }
  .art.petit {
    width: 36px;
    height: 36px;
    border-radius: var(--r-md, 12px);
  }
  .t {
    margin: 0;
    font-size: var(--fs-h3);
    line-height: var(--lh-h3);
    font-weight: 650;
  }
  .t.petit {
    font-size: var(--fs-body, 1rem);
    line-height: 1.3;
    font-weight: 600;
  }
  .d {
    margin: 0;
    max-width: 60ch;
    color: var(--text-2);
    font-size: var(--fs-small);
  }
  .f {
    display: grid;
    gap: var(--sp-3);
  }
  .deux {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
    gap: var(--sp-3);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-2);
  }
  .reglage {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-3);
    padding: var(--sp-3) var(--sp-4);
    border: 1px solid var(--hair-2);
    border-radius: var(--r-lg);
    background: var(--surface-1);
  }
  .reglage.ouvert {
    display: grid;
    padding: var(--sp-4);
    background: var(--vessel);
  }
  .reglage .tx {
    flex: 1 1 16rem;
    display: grid;
    gap: 2px;
    min-width: 0;
  }
  .row.fin {
    margin-inline-start: auto;
  }
  .oubli {
    margin-top: var(--sp-1);
  }
  @media (max-width: 559px) {
    .row.fin {
      margin-inline-start: 0;
      width: 100%;
    }
    .row :global(.btn) {
      flex: 1 1 auto;
    }
  }
</style>
