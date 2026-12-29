<script lang="ts">
  // Écran d'envoi (UI §9.4) : capsule de scellement, phase, mesures réelles, coches d'étape
  // honnêtes (M3), bandeaux de coupure, de pause et de lenteur, Pause/Reprendre, Annuler.
  // « Lien prêt » n'est jamais monté ici : l'écran parent l'affiche après onsealed(), c'est-à-
  // dire après la résolution de createShare puis la fermeture du sceau.
  import { texteBandeau } from "../maintenance/etat.svelte";
  import { tick } from "svelte";
  import { setProgressTitle, setScreenTitle } from "../app/title";
  import { type Sender, type Step } from "../flows/send.svelte";
  import { GO_PAR_JOUR, GO_PAR_JOUR_RESEAU, PARTAGE_MIN, PENDING_MAX } from "../limits";
  import type { Category } from "../flows/kinds";
  import { formatBytes, formatDuration } from "../i18n/format";
  import { getLang, t, type Key } from "../i18n/i18n.svelte";
  import { cleTaille } from "../i18n/bourrage";
  import { texteGo } from "../paiement/go";
  import { announce } from "../ui/announce";
  import Banner from "../ui/Banner.svelte";
  import Button from "../ui/Button.svelte";
  import { CircleHelp, Check, Pause, Play } from "../ui/Icon";
  import InlineConfirm from "../ui/InlineConfirm.svelte";
  import PhaseList from "../ui/PhaseList.svelte";
  import SealCapsule from "../ui/SealCapsule.svelte";
  import UploadStats from "../ui/UploadStats.svelte";
  import ErrorPage from "./ErrorPage.svelte";

  type Props = {
    sender: Sender;
    items: { name: string; category: Category }[];
    bytes: number;
    /** Après la fermeture du sceau (résolution seulement). */
    onsealed: () => void;
    /** Retour au composeur (annulation, ou « Modifier l'envoi » après une erreur). */
    onexit: (why: "cancelled" | "edit") => void;
  };
  let { sender, items, bytes, onsealed, onexit }: Props = $props();
  const lang = $derived(getLang());
  const s = $derived(sender);
  const phase = $derived(s.phase);

  const MAX_NAMES = 4;
  const shownNames = $derived(items.slice(0, MAX_NAMES));
  const more = $derived(items.length > MAX_NAMES ? t("seal.more", { n: items.length - MAX_NAMES }) : "");
  const summary = $derived(t("seal.summary", { n: items.length, size: formatBytes(bytes, lang) }));

  const mode = $derived.by(() => {
    switch (phase) {
      case "idle":
      case "keys":
      case "captcha":
        return "spin" as const;
      case "upload":
        return "progress" as const;
      case "paused":
        return "paused" as const;
      case "offline":
        return "offline" as const;
      case "finalize":
        return "final" as const;
      case "sealed":
        return "sealed" as const;
      case "cancelled":
        return "cancelled" as const;
      default:
        return "error" as const;
    }
  });
  const title = $derived.by(() => {
    switch (phase) {
      case "idle":
      case "keys":
        return t("seal.keys");
      case "captcha":
        return t("seal.phase.captcha");
      case "upload":
        return t("seal.upload");
      case "paused":
        return t("seal.phase.paused");
      case "offline":
        return t("seal.phase.offline");
      case "finalize":
        return t("seal.phase.finalize");
      case "sealed":
        return t("seal.phase.sealed");
      case "cancelled":
        return t("seal.cancelled");
      default:
        return t("seal.phase.error");
    }
  });
  const sub = $derived.by(() => {
    switch (phase) {
      case "idle":
      case "keys":
        return t("seal.sub.keys");
      case "captcha":
        return t("seal.sub.captcha");
      case "upload":
      case "paused":
      case "offline":
        return t("seal.sub.upload");
      case "finalize":
        return t("seal.sub.finalize");
      case "sealed":
        return t("seal.sub.sealed");
      default:
        return "";
    }
  });
  const indeterminate = $derived(mode === "spin");
  const progress = $derived(s.total > 0 ? s.sent / s.total : 0);

  // Repère des phases (keys · captcha · upload · finalize). L'étape « Vérification anti-robot »
  // n'est montrée que si elle fait attendre (plus de CAPTCHA_VISIBLE_MS) : la preuve est
  // presque toujours prête avant l'envoi, et l'étape passait sans que personne la voie
  // (point ouvert de la reprise, 30 novembre). Une fois montrée, elle reste.
  const CAPTCHA_VISIBLE_MS = 1500;
  let captchaShown = $state(false);
  $effect(() => {
    if (phase !== "captcha" || captchaShown) return;
    const h = setTimeout(() => (captchaShown = true), CAPTCHA_VISIBLE_MS);
    return () => clearTimeout(h);
  });
  type Stage = "keys" | "captcha" | "upload" | "finalize";
  const stages = $derived<Stage[]>(captchaShown ? ["keys", "captcha", "upload", "finalize"] : ["keys", "upload", "finalize"]);
  const reached = $derived.by(() => {
    const at = (x: Stage) => Math.max(0, stages.indexOf(x));
    switch (phase) {
      case "idle":
      case "keys":
        return 0;
      case "captcha":
        return at("captcha");
      case "upload":
      case "paused":
      case "offline":
        return at("upload");
      case "finalize":
        return at("finalize");
      case "sealed":
        return stages.length;
      default:
        return s.steps.includes("chiffre") ? at("finalize") : s.createdOnServer ? at("upload") : at("captcha");
    }
  });
  const LABELS: Record<Stage, Key> = { keys: "seal.keys", captcha: "seal.phase.captcha", upload: "seal.upload", finalize: "seal.phase.finalize" };
  const phases = $derived(
    stages.map((x, i) => ({
      label: t(LABELS[x]),
      state: i < reached ? ("done" as const) : i === reached && phase !== "error" && phase !== "cancelled" ? ("doing" as const) : ("todo" as const),
    })),
  );
  const STEPS: Step[] = ["chiffre", "envoye", "scelle"];

  // ---------- Bandeaux ----------
  const lost = $derived(phase === "offline");
  const lostText = $derived.by(() => {
    const r = s.netRetry;
    if (r?.offline || (typeof navigator !== "undefined" && navigator.onLine === false)) return t("seal.offline.off");
    if (r && s.retryLeftMs !== undefined && s.retryLeftMs > 0) return t("seal.offline", { duration: formatDuration(s.retryLeftMs / 1000, lang) });
    return t("seal.offline.wait");
  });
  let restored = $state(false);
  let restoredTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    if (s.restoredAt === undefined) return;
    restored = true;
    announce(t("seal.restored"));
    clearTimeout(restoredTimer);
    restoredTimer = setTimeout(() => (restored = false), 3000);
    return () => clearTimeout(restoredTimer);
  });
  const mmss = (ms: number) => {
    const sec = Math.ceil(ms / 1000);
    return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
  };

  // ---------- Erreurs ----------
  const errorText = $derived.by(() => {
    switch (s.error) {
      case "reseau":
        return t("err.send.network");
      case "interrompu":
        return t("err.interrupted");
      case "limite": {
        // La règle d'abord, puis l'attente.
        const duration = formatDuration(s.retryAfterS ?? 60, lang, { coarse: true });
        if (s.limitKind === "debit") return t("err.rate", { duration: formatDuration(s.retryAfterS ?? 60, lang) });
        if (s.limitKind === "jour") return t("err.limit.day", { duration, n: GO_PAR_JOUR, m: GO_PAR_JOUR_RESEAU, min: formatBytes(PARTAGE_MIN, lang) });
        if (s.limitKind === "en_cours") return t("err.limit.pending", { duration, n: PENDING_MAX });
        // Refus pendant l'envoi (brouillon déjà créé) : quota d'octets du jour de la connexion.
        if (s.limitKind === "envoi") return t("err.limit.bytes", { duration });
        return t("err.limit", { duration });
      }
      case "plein":
        return t("err.full");
      case "gratuit_sature":
        return t("err.gratuitSature");
      case "gele":
        return t("err.frozen");
      case "maintenance":
        return texteBandeau() || t("err.frozen");
      case "captcha":
        return s.captchaLocal ? t("err.captcha.local") : t("err.captcha");
      case "fichier_modifie":
        return t("err.changed", { name: items[s.failedItem ?? -1]?.name ?? "?" });
      case "inclus": {
        // D42-81 : « Il vous reste {n} Go ce mois-ci ; ce partage en fait {x}. Réessayez le {date}… »
        const g = s.goManque;
        // Décision du propriétaire du 6 décembre (campagne d'essais, n° 3).
        if (g?.jour) return t("err.go.jour");
        if (g && g.reste !== null && g.recharge !== null) {
          const date = new Intl.DateTimeFormat(getLang(), { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${g.recharge}T00:00:00Z`));
          return t("err.go", { n: texteGo(g.reste), x: texteGo(g.besoin), date });
        }
        // Aucune remise à neuf avant la fin de l'offre : pas de « Réessayez le … ».
        if (g && g.reste !== null) return t("err.go.fin", { n: texteGo(g.reste), x: texteGo(g.besoin) });
        return t("err.included");
      }
      case "element":
        return t("err.element", { name: items[s.failedItem ?? -1]?.name ?? "?" });
      default:
        return t("err.unexpected");
    }
  });
  const canRetry = $derived(s.error !== undefined && s.error !== "gele" && s.error !== "maintenance" && s.error !== "fichier_modifie");
  let alertEl: HTMLParagraphElement | undefined = $state();
  $effect(() => {
    if (phase === "error") void tick().then(() => alertEl?.focus());
  });

  // ---------- Titre de l'onglet, annonces de progression (tous les 10 %) ----------
  // Pourcentage seulement, jamais un nom : « 42 % · Shhgone » ; sinon « Envoi en cours · Shhgone ».
  // La démo y ajoute son préfixe (demo/install.ts).
  const sending = $derived(phase === "upload" || phase === "paused" || phase === "offline" || phase === "finalize");
  $effect(() => {
    const lang = getLang();
    if (sending) setProgressTitle(s.percent, lang);
    else setScreenTitle("sealing");
  });
  let lastDecile = 0;
  $effect(() => {
    const d = Math.floor(s.percent / 10);
    if (sending && d > lastDecile && d < 10) {
      lastDecile = d;
      announce(t("seal.progress.say", { p: d * 10 }));
    }
  });

  // ---------- Focus, fermeture du sceau ----------
  let heading: HTMLHeadingElement | undefined = $state();
  // L'écran remplace le composeur en haut de page : sinon, « Chiffrer et envoyer » appuyé en bas
  // d'une longue liste laissait la capsule coupée sous l'en-tête (relevé).
  $effect(() => {
    scrollTo({ top: 0, behavior: "instant" });
  });
  $effect(() => {
    heading?.focus({ preventScroll: true });
  });
  let capsule: SealCapsule | undefined = $state();
  let closing = false;
  // Fermeture du sceau jouée pendant la finalisation (D2) ; arrêtée si
  // l'envoi échoue ou est annulé. « Lien prêt » suit dès la fin de la fermeture.
  $effect(() => {
    if (phase === "finalize") void tick().then(() => capsule?.begin());
    else if (phase === "error" || phase === "cancelled" || phase === "offline") capsule?.stop();
  });
  $effect(() => {
    if (phase !== "sealed" || closing) return;
    closing = true;
    // Fermeture (1 s) refusée, ou figée par un onglet caché : le lien est prêt, il s'affiche quand même.
    void Promise.race([tick().then(() => capsule?.close()), new Promise((r) => setTimeout(r, 2_000))])
      .catch(() => undefined)
      .then(() => onsealed());
  });

  function cancel() {
    sender.cancel();
    onexit("cancelled");
  }
</script>

{#if phase === "error" && s.error === "gele"}
  <!-- 503 « frozen » : drapeau de maintenance du serveur (tâche UP) ; l'envoi est gardé, « Revenir à mon envoi ». -->
  <ErrorPage kind="maintenance" level={2} onback={() => onexit("edit")} />
{:else}
<section class="sealing" aria-labelledby="seal-title">
  <div class="cap-col">
    <SealCapsule
      bind:this={capsule}
      {mode}
      {progress}
      percent={s.percent}
      {summary}
      names={shownNames}
      {more}
      sealedLabel={t("seal.phase.sealed")}
      caption={t("seal.veil")}
    />
  </div>

  <div class="info">
    <div class="phase">
      <h1 id="seal-title" class="title" tabindex="-1" bind:this={heading}>{title}</h1>
      {#if sub}<p class="sub">{sub}</p>{/if}
    </div>

    <div
      class="sr-only"
      role="progressbar"
      aria-label={t("seal.progress.label")}
      aria-valuemin="0"
      aria-valuemax="100"
      aria-valuenow={indeterminate ? undefined : s.percent}
      aria-valuetext={indeterminate ? title : `${s.percent} %`}
    ></div>

    <!-- Place des mesures gardée dès l'ouverture : rien ne saute quand l'envoi commence. -->
    <div class={["stats-slot", { reserve: phase !== "error" && phase !== "cancelled" }]}>
      {#if s.createdOnServer && phase !== "cancelled"}
        <UploadStats sent={s.sent} total={s.total} rate={s.rate} eta={s.eta} done={s.segments.done} segments={s.segments.total} />
      {/if}
    </div>

    {#if s.steps.length > 0}
      <ul class="steps" aria-label={t("seal.steps.label")}>
        {#each STEPS.filter((x) => s.steps.includes(x)) as st (st)}
          <li><Check size={18} strokeWidth={2.2} aria-hidden="true" />{t(`seal.step.${st}`)}</li>
        {/each}
      </ul>
    {/if}

    {#if lost}
      <Banner kind="warn">
        <span class="num">{lostText}</span>
        {#if s.keptMs !== undefined}<span class="kept num">{t("seal.offline.kept", { duration: formatDuration(s.keptMs / 1000, lang) })}</span>{/if}
      </Banner>
    {:else if restored && phase === "upload"}
      <Banner kind="info">{t("seal.restored")}</Banner>
    {/if}
    {#if phase === "paused" && s.pauseLeftMs !== undefined}
      <Banner kind="info"><span class="num">{t("seal.paused", { duration: mmss(s.pauseLeftMs) })}</span></Banner>
    {/if}
    {#if s.tooSlow}
      <Banner kind="warn">{t("seal.tooSlow", { h: s.limiteH })}</Banner>
    {/if}

    {#if phase === "error"}
      <div class="err">
        <p class="err-msg" role="alert" tabindex="-1" bind:this={alertEl}>{errorText}</p>
        <div class="actions">
          {#if canRetry}
            <Button variant="primary" disabled={s.retryWaitS > 0} onpress={() => sender.retry()}>
              {s.retryWaitS > 0 ? t("seal.retryIn", { duration: formatDuration(s.retryWaitS, lang, { precise: true }) }) : t("common.retry")}
            </Button>
          {/if}
          <Button variant="secondary" onpress={() => onexit("edit")}>{t("seal.edit")}</Button>
        </div>
      </div>
    {/if}

    <PhaseList {phases} />

    {#if phase !== "error" && phase !== "sealed" && phase !== "cancelled"}
      <div class="actions">
        {#if phase === "finalize" || (phase === "offline" && !s.cancellable)}
          <p class="why">{t("seal.cancel.finalize")}</p>
        {:else}
          {#if phase === "paused"}
            <Button variant="primary" onpress={() => sender.resume()}>
              {#snippet icon()}<Play size={20} strokeWidth={1.75} />{/snippet}
              {t("seal.resume")}
            </Button>
          {:else if phase === "upload" || phase === "offline"}
            <Button
              variant="secondary"
              disabled={!s.canPause}
              aria-describedby={!s.canPause && s.pausing === false && phase === "upload" ? "pause-why" : undefined}
              onpress={() => sender.pause()}
            >
              {#snippet icon()}<Pause size={20} strokeWidth={1.75} />{/snippet}
              {t("seal.pause")}
            </Button>
          {/if}
          {#if s.cancellable}
            <InlineConfirm
              label={t("seal.cancel")}
              message={t("seal.cancel.confirm")}
              confirmLabel={t("seal.cancel.yes")}
              cancelLabel={t("seal.cancel.no")}
              triggerVariant="ghost"
              kind="warn"
              onconfirm={cancel}
            />
          {/if}
        {/if}
      </div>
      {#if s.pausing}<p class="why" role="status">{t("seal.pausing")}</p>{/if}
      {#if phase === "upload" && !s.canPause && !s.pausing}<p id="pause-why" class="why">{t("seal.pause.refused", { h: s.limiteH })}</p>{/if}
    {/if}

    <!-- « Gardez cet onglet ouvert » seulement tant que l'envoi tourne. -->
    <p class="foot"><CircleHelp size={18} strokeWidth={1.75} aria-hidden="true" /><span>{t(cleTaille("seal.padding"))}{#if phase !== "error" && phase !== "cancelled" && phase !== "sealed"}{" "}{t("seal.keepOpen")}{/if}</span></p>
  </div>
</section>
{/if}

<style>
  .sealing {
    width: min(100%, 1120px);
    margin-inline: auto;
    padding: var(--sp-6) var(--sp-4) var(--sp-8);
    display: grid;
    gap: var(--sp-6);
  }
  @media (min-width: 960px) {
    .sealing {
      grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr);
      align-items: center;
      /* Centré dans la hauteur utile (sans en-tête ni pied) : plus de demi-page vide (scan UX). */
      align-content: center;
      min-height: calc(100dvh - 11rem);
      gap: var(--sp-8);
      padding-block: var(--sp-6);
    }
  }
  .cap-col {
    display: grid;
    gap: var(--sp-3);
    min-width: 0;
  }
  .info {
    display: grid;
    gap: var(--sp-5);
    min-width: 0;
  }
  .stats-slot.reserve {
    min-height: calc(2lh + var(--sp-2));
  }
  .phase {
    display: grid;
    gap: var(--sp-1);
  }
  .title {
    margin: 0;
    font-size: var(--fs-h1);
    line-height: var(--lh-h1);
    font-weight: var(--fw-h1);
    font-stretch: var(--wd-h1);
  }
  .title:focus {
    outline: none;
  }
  .sub {
    margin: 0;
    color: var(--text-2);
  }
  .steps {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-2) var(--sp-4);
  }
  .steps li {
    display: inline-flex;
    align-items: center;
    gap: var(--sp-2);
    color: var(--accent-text);
    font-weight: 600;
  }
  .kept {
    display: block;
    margin-top: var(--sp-1);
    color: var(--text-2);
  }
  .err {
    display: grid;
    gap: var(--sp-3);
    padding: var(--sp-4);
    border: 1px solid var(--danger);
    border-radius: var(--r-md);
    background: var(--danger-tint);
  }
  .err-msg {
    margin: 0;
  }
  .err-msg:focus {
    outline: none;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-3);
  }
  .why {
    margin: 0;
    font-size: var(--fs-small);
    color: var(--text-2);
  }
  .foot {
    margin: 0;
    display: flex;
    gap: var(--sp-2);
    font-size: var(--fs-small);
    color: var(--text-2);
  }
  .foot :global(svg) {
    flex: none;
    margin-top: 2px;
  }
  @media (max-width: 759px) {
    .actions {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
    }
    .actions :global(.btn) {
      width: 100%;
      justify-content: center;
    }
  }
</style>
