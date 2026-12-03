<script lang="ts">
  // Verrou des listes (D42-70, étendu à « Reçus » par D42-79), en haut de /rooms (`liste`
  // « salons ») et de la vue « Reçus » de /shares (`liste` « recus ») : c'est là qu'il protège
  // quelque chose (le retour d'un clic des salons, les liens des partages reçus), propre à
  // l'appareil. Un seul verrou : même code, même Face ID, un déverrouillage vaut pour les deux.
  // `mode` : « ecran » (liste verrouillée : code, Face ID, « Code oublié ») ou « reglage »
  // (activer, verrouiller maintenant, retirer le verrou ; « Verrouiller aussi Reçus », désactivé
  // par défaut, seulement verrou mis, ou proposé à l'activation depuis « Reçus »).
  // Le code se tape masqué ; il n'est jamais gardé (seule la clé qui en est tirée sert, puis part).
  import { tick } from "svelte";
  import { formatDuration } from "../i18n/format";
  import { getLang, t } from "../i18n/i18n.svelte";
  import { activer, desactiver, deverrouiller, deverrouillerBio, reinitialiser, verrou, verrouiller, verrouillerRecus, type Ouverture } from "../salon/verrou.svelte";
  import { ESSAIS_LIBRES } from "../storage/verrou";
  import { announce } from "../ui/announce";
  import Button from "../ui/Button.svelte";
  import { Lock, LockOpen, ScanFace } from "../ui/Icon";
  import InlineConfirm from "../ui/InlineConfirm.svelte";
  import Switch from "../ui/Switch.svelte";
  import TextField from "../ui/TextField.svelte";

  let { mode, liste = "salons" }: { mode: "ecran" | "reglage"; liste?: "salons" | "recus" } = $props();
  const recusVue = $derived(liste === "recus");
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
    const avecRecus = verrou.recus;
    const n = await reinitialiser();
    announce(t(avecRecus ? "rooms.lock.forgot.done.recus" : "rooms.lock.forgot.done", { n }));
  }
  /** « Verrouiller aussi Reçus » (D42-79) : sans code pour l'activer ; liste ouverte pour l'enlever. */
  async function basculerRecus(oui: boolean) {
    erreur = "";
    if (!(await verrouillerRecus(oui))) return void (erreur = t("rooms.lock.storage"));
    announce(t(oui ? "recus.lock.on" : "recus.lock.off"));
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
    // Depuis « Reçus » : le verrou mis masque aussi cette liste (c'est ce qui était demandé).
    const r = await activer(c, bio && verrou.bioPossible, recusVue);
    code = code2 = "";
    if (r === "stockage") return void (erreur = t("rooms.lock.storage"));
    etape = "repos";
    announce(t(r === "bio" ? "rooms.lock.bio.failed" : recusVue ? "recus.lock.on" : "rooms.lock.on"));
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
  <section class="ecran" aria-labelledby="verrou-t" data-rooms-locked={recusVue ? undefined : ""} data-recus-locked={recusVue ? "" : undefined}>
    <span class="art" aria-hidden="true"><Lock size={24} strokeWidth={1.75} /></span>
    <h2 id="verrou-t" class="t">{t(recusVue ? "recus.lock.locked.title" : "rooms.lock.locked.title")}</h2>
    <p class="d">{t(recusVue ? "recus.lock.locked.body" : "rooms.lock.locked.body")}</p>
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
      <InlineConfirm label={t("rooms.lock.forgot")} message={t(verrou.recus ? "rooms.lock.forgot.confirm.recus" : "rooms.lock.forgot.confirm")} confirmLabel={t("rooms.lock.forgot.yes")} kind="danger" triggerVariant="ghost" dense onconfirm={oublier} />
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
      {#if recusVue}<p class="d" data-lock-recus-note>{t("recus.lock.setup.note")}</p>{/if}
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
{:else if recusVue}
  <!-- « Reçus » (D42-79) : le même verrou ; ici, seulement ce qui touche cette liste. -->
  {@const protege = verrou.recus && verrou.statut !== "inactif"}
  <section class="reglage" aria-labelledby="verrou-l" data-lock-row={verrou.statut} data-lock-recus={protege ? "on" : "off"}>
    <span class="art petit" aria-hidden="true">{#if protege}<Lock size={18} strokeWidth={1.75} />{:else}<LockOpen size={18} strokeWidth={1.75} />{/if}</span>
    <div class="tx">
      <h2 id="verrou-l" class="t petit">{t("recus.lock.title")}</h2>
      <p class="d">{t(protege ? "rooms.lock.hint.on" : verrou.statut === "inactif" ? "recus.lock.hint.off" : "recus.lock.hint.same")}</p>
      {#if erreur}<p class="d err" role="alert">{erreur}</p>{/if}
    </div>
    <div class="row fin">
      {#if protege}
        <Button variant="secondary" dense onpress={() => (verrouiller(), announce(t("recus.lock.locked.done")))} data-lock-now>
          {#snippet icon()}<Lock size={18} strokeWidth={1.75} />{/snippet}
          {t("rooms.lock.now")}
        </Button>
        <Button variant="ghost" dense onpress={() => basculerRecus(false)} data-lock-recus-off>{t("recus.lock.off.button")}</Button>
      {:else if verrou.statut === "inactif"}
        <Button variant="secondary" dense onpress={() => commencer("choisir")} data-lock-activate>{t("rooms.lock.activate")}</Button>
      {:else}
        <Button variant="secondary" dense onpress={() => basculerRecus(true)} data-lock-recus-on>
          {#snippet icon()}<Lock size={18} strokeWidth={1.75} />{/snippet}
          {t("recus.lock.on.button")}
        </Button>
      {/if}
    </div>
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
    {#if verrou.statut === "ouvert"}
      <!-- Réglage séparé, désactivé par défaut (D42-79) : le même verrou masque aussi « Reçus ». -->
      <div class="recus" data-lock-recus-switch>
        <Switch label={t("recus.lock.switch")} hint={t("recus.lock.switch.hint")} checked={verrou.recus} onchange={(v) => void basculerRecus(v)} />
        {#if erreur}<p class="d err" role="alert">{erreur}</p>{/if}
      </div>
    {/if}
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
  .recus {
    flex: 1 1 100%;
    display: grid;
    gap: var(--sp-1);
    padding-top: var(--sp-3);
    border-top: 1px solid var(--hair);
  }
  .err {
    color: var(--danger);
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
