<script lang="ts">
  // Page de gestion d'un partage (UI §9.6), ouverte par le lien de gestion, dit « lien de
  // suppression » sur « Lien prêt » (D42-74) : une carte au même visuel que celles de « Partages »
  // (Partages.svelte) : l'état en mot (« En cours » / « Terminé »), la fin sur une ligne (« Se
  // termine le 3 déc. à 16 h 15 (dans 8 h 26) », temps entre parenthèses en italique, mis à jour
  // chaque minute), les ouvertures (utilisées / permises) et « Supprimer ce partage » (avec
  // confirmation). Après suppression : « Supprimé ». Aucun nom de fichier ni contenu : le serveur ne
  // les connaît pas. Le lien de gestion (S_gestion) est pris une fois (take, qui nettoie aussi la
  // barre d'adresse) et ne vit que dans cette fermeture. Campagne d'essais du 6 décembre : suivi
  // EN DIRECT comme « Partages » (PG-4) : une lecture, puis la même surveillance
  // (POST /api/manage/watch, ce seul partage) relancée dès sa réponse tant que la page est
  // visible ; coupée quand elle est cachée, reprise (avec une lecture) à son retour. Une ligne dit
  // qu'il faut rouvrir le lien de suppression pour revenir ici (il n'est pas gardé dans
  // l'adresse, PG-5) ; un seul nom pour la page, « Suivi du partage » (titre d'onglet compris).
  import { tick, untrack } from "svelte";
  import type { LinkState } from "../app/link";
  import { followLink, href } from "../app/router.svelte";
  import { formatDayTime, formatDuration, formatEcart } from "../i18n/format";
  import { getLang, t } from "../i18n/i18n.svelte";
  import { texteDebit, texteEchecSuppression } from "../ui/debit-texte";
  import { EndedWithCauseError, LimitError, NotFoundError, destroyShare, shareStatus, watchShares } from "../index";
  import type { Cause } from "../storage/partages";
  import { causeDe, erreurDe } from "../storage/partages-relecture";
  import { announce } from "../ui/announce";
  import Button from "../ui/Button.svelte";
  import CarteMessage from "../ui/CarteMessage.svelte";
  import { File, Trash2 } from "../ui/Icon";
  import InlineConfirm from "../ui/InlineConfirm.svelte";
  import DestroyedArt from "../ui/DestroyedArt.svelte";
  import Logo from "../ui/Logo.svelte";
  import PageHeader from "../ui/PageHeader.svelte";
  import Invalid from "./Invalid.svelte";

  /** Pause après une erreur de la surveillance, avant de la relancer. */
  const PAUSE_MS = 5000;
  type Props = { take: () => LinkState | null };
  let { take }: Props = $props();
  const lang = $derived(getLang());

  const got = untrack(() => take());
  let secret: string | null = got?.kind === "m" ? got.link : null;

  type Status = { opensUsed: number; maxOpens: number; expiresInS: number; state: string };
  let status = $state.raw<Status | null>(null);
  /** Échéance (ms) d'après la dernière lecture. */
  let fin = $state(0);
  /** loading ; ready ; fini (absent du serveur : supprimé ailleurs ou échu) ; supprime (ici). */
  let phase = $state<"loading" | "ready" | "fini" | "supprime" | "incomplete">(secret === null ? "incomplete" : "loading");
  let error = $state("");
  /** Cause de la fin dite par le serveur au seul expéditeur (campagne d'essais, n° 22 et PG-6). */
  let cause = $state<Cause | undefined>(undefined);
  let pausedUntil = 0;
  let now = $state(Date.now());

  // Suppression en cours ou faite : une relecture encore en vol ne réaffiche rien.
  let deleting = false;
  const over = () => secret === null || phase === "fini" || phase === "supprime" || deleting;
  async function refresh() {
    if (over() || Date.now() < pausedUntil) return;
    try {
      const s = await shareStatus(secret!, location.origin);
      if (over()) return;
      now = Date.now();
      fin = now + s.expiresInS * 1000;
      status = s;
      error = "";
      phase = "ready";
    } catch (e) {
      if (over()) return;
      if (e instanceof NotFoundError || (e instanceof Error && e.message === "lien_invalide")) {
        cause = e instanceof EndedWithCauseError ? causeDe(e.raison) : undefined;
        secret = null;
        phase = "fini";
        return;
      }
      if (e instanceof LimitError) {
        pausedUntil = Date.now() + e.retryAfterS * 1000;
        error = e.debit ? texteDebit(e.retryAfterS) : t("manage.limit", { duration: formatDuration(e.retryAfterS, lang) });
      } else error = t("manage.network");
    }
  }

  let card: HTMLElement | undefined = $state();
  let logo: Logo | undefined = $state();

  let deleteError = $state("");
  async function remove() {
    if (secret === null) return;
    deleteError = "";
    deleting = true;
    arreter();
    try {
      await destroyShare(secret, location.origin);
    } catch (e) {
      if (!(e instanceof NotFoundError)) {
        deleting = false;
        deleteError = texteEchecSuppression(erreurDe(e));
        void suivre();
        return;
      }
    }
    // Après la réponse du serveur seulement (UI §7.4).
    if (card && typeof card.animate === "function") {
      await card.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 240, fill: "forwards" }).finished.catch(() => undefined);
    }
    secret = null;
    phase = "supprime";
    await tick();
    // Haut de page et focus au titre : CarteMessage, à son arrivée ; l'annonce, ici.
    announce(t("manage.gone"));
    await logo?.erase();
  }

  /**
   * Suivi en direct (PG-4) : la surveillance de « Partages » pour ce seul partage ; elle répond
   * dès qu'une ouverture est consommée ou que le partage disparaît, sinon après 25 s, et repart.
   */
  let suivi: AbortController | null = null;
  const attendre = (ms: number, signal: AbortSignal) =>
    new Promise<void>((ok) => {
      const id = setTimeout(ok, ms);
      signal.addEventListener("abort", () => (clearTimeout(id), ok()), { once: true });
    });
  async function suivre() {
    suivi?.abort();
    const c = (suivi = new AbortController());
    while (!c.signal.aborted && !over() && document.visibilityState === "visible") {
      if (status === null) {
        await attendre(Math.max(PAUSE_MS, pausedUntil - Date.now()), c.signal);
        if (!c.signal.aborted) await refresh();
        continue;
      }
      const connu = status;
      try {
        const [e] = await watchShares([{ manage: secret!, opensUsed: connu.opensUsed, state: connu.state }], location.origin, c.signal);
        if (c.signal.aborted || over() || !e) return;
        if (e.state === "absent") {
          cause = causeDe(e.cause);
          secret = null;
          phase = "fini";
          return;
        }
        now = Date.now();
        fin = now + e.expiresInS * 1000;
        status = { opensUsed: e.opensUsed, maxOpens: e.maxOpens, expiresInS: e.expiresInS, state: e.state };
        error = "";
      } catch (err) {
        if (c.signal.aborted || over()) return;
        let pause = PAUSE_MS;
        if (err instanceof LimitError) {
          pause = Math.max(PAUSE_MS, err.retryAfterS * 1000);
          pausedUntil = Date.now() + pause;
          error = err.debit ? texteDebit(err.retryAfterS) : t("manage.limit", { duration: formatDuration(err.retryAfterS, lang) });
        } else error = t("manage.network");
        await attendre(pause, c.signal);
      }
    }
  }
  function arreter() {
    suivi?.abort();
    suivi = null;
  }

  $effect(() => {
    untrack(() => void refresh().then(suivre));
    // Temps restant mis à jour chaque minute (au début de la minute suivante).
    let tid: ReturnType<typeof setTimeout>;
    const tic = () => {
      now = Date.now();
      tid = setTimeout(tic, 60_000 - (now % 60_000) + 50);
    };
    tid = setTimeout(tic, 60_000 - (Date.now() % 60_000) + 50);
    // Page cachée : suivi coupé (jamais en arrière-plan) ; retour : une lecture, puis le suivi.
    const back = () => {
      if (document.visibilityState !== "visible") return arreter();
      now = Date.now();
      void refresh().then(suivre);
    };
    document.addEventListener("visibilitychange", back);
    // Réseau revenu : le suivi repart tout de suite.
    const enLigne = () => {
      if (document.visibilityState === "visible") void refresh().then(suivre);
    };
    window.addEventListener("online", enLigne);
    return () => {
      secret = null; // une lecture encore en vol ne relance pas le suivi
      arreter();
      clearTimeout(tid);
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("online", enLigne);
    };
  });

  let title: HTMLHeadingElement | undefined = $state();
  $effect(() => {
    if (title) untrack(() => title?.focus({ preventScroll: true }));
  });

  // L'échéance du serveur est au quart d'heure ; arrondie à la minute pour l'affichage (comme la liste).
  const minute = (ms: number) => Math.round(ms / 60_000) * 60_000;
  // Temps restant entre l'heure affichée (échéance à la minute) et la minute commencée de l'horloge :
  // « à 10 h 41 (dans 59 min) » à 9 h 42 (sans cela, la mise à jour faite juste après le début de
  // la minute tronquait à « 58 min »).
  const minuteCommencee = (ms: number) => Math.floor(ms / 60_000) * 60_000;
  /** En cours tant que le serveur le garde et que l'échéance n'est pas passée. */
  const enCours = $derived(phase !== "fini" && (status === null || now < fin));
</script>

{#if phase === "incomplete"}
  <Invalid kind="incomplete" />
{:else if phase === "supprime"}
  <CarteMessage data-manage-deleted titre={t("manage.gone")} lignes={[t("manage.deleted.body")]} annonce={false}>
    {#snippet visuel()}
      <div class="gone-logo"><Logo bind:this={logo} /></div>
      <DestroyedArt />
    {/snippet}
    {#snippet actions()}<a href={href("/send")} onclick={(e) => followLink(e, "/send")}>{t("invalid.send")}</a>{/snippet}
  </CarteMessage>
{:else}
  <section class="manage live" aria-labelledby="m-title" aria-busy={phase === "loading" && !error ? "true" : undefined}>
    <PageHeader id="m-title" title={t("manage.title")} bind:titleEl={title} />
    <article class={["card", { fini: !enCours }]} bind:this={card} data-share-card data-manage-card data-state={phase === "fini" ? "fini" : enCours ? "actif" : "expire"}>
      <div class="hd">
        <span class="ic" aria-hidden="true"><File size={20} strokeWidth={1.75} /></span>
        <h2 class="name">{t("manage.card")}</h2>
        {#if phase !== "loading"}
          <span class={["tag", enCours ? "on" : "off"]} data-share-tag={enCours ? "en-cours" : "termine"}>{t(enCours ? "shares.tag.on" : "shares.tag.off")}</span>
        {/if}
      </div>
      {#if phase === "fini"}
        <p class="sub" data-manage-ended data-gone-cause={cause}>{cause ? t(`shares.gone.${cause}`) : t("manage.gone.body")}</p>
      {:else if status}
        <ul class="m num" role="list">
          <li class="fin" data-share-end>
            {#if enCours}
              {t("shares.ends", { date: formatDayTime(minute(fin), lang) })} <span class="rel">({t("shares.rel.future", { rel: formatEcart(minute(fin) - minuteCommencee(now), lang) })})</span>
            {:else}
              {t("shares.ended", { date: formatDayTime(minute(fin), lang) })} <span class="rel">({t("shares.rel.past", { rel: formatEcart(now - minute(fin), lang) })})</span>
            {/if}
          </li>
          <li data-opens>{t("shares.opens", { u: status.opensUsed, max: status.maxOpens })}</li>
        </ul>
        {#if status.state === "draining"}<p class="sub">{t("manage.draining")}</p>{/if}
        {#if status.state === "uploading"}<p class="sub">{t("manage.uploading")}</p>{/if}
      {:else if !error}
        <p class="sub">{t("manage.loading")}</p>
      {/if}
      {#if error}<p class="stale" role="alert">{error}</p>{/if}
      {#if phase === "fini"}
        <div class="acts">
          <a class="act" href={href("/send")} onclick={(e) => followLink(e, "/send")}>{t("invalid.send")}</a>
        </div>
      {:else if !status && error}
        <div class="acts"><Button variant="secondary" dense onpress={() => refresh().then(() => void suivre())}>{t("common.retry")}</Button></div>
      {:else if status && enCours}
        <div class="acts">
          <InlineConfirm label={t("manage.delete")} message={t("manage.delete.confirm")} confirmLabel={t("manage.delete.yes")} kind="danger" triggerVariant="danger-line" dense onconfirm={remove}>
            {#snippet icon()}<Trash2 size={18} strokeWidth={1.75} />{/snippet}
          </InlineConfirm>
        </div>
        {#if deleteError}<p class="stale" role="alert">{deleteError}</p>{/if}
        <p class="sub retour info-note" data-manage-return>{t("manage.return")}</p>
      {/if}
    </article>
  </section>
{/if}

<style>
  .manage {
    width: min(100%, 640px);
    margin-inline: auto;
    padding: var(--sp-6) var(--sp-4) var(--sp-8);
    display: grid;
    justify-items: start;
    gap: var(--sp-5);
  }
  .manage.live {
    padding-block-start: 0;
    justify-items: stretch;
    gap: var(--sp-4);
  }
  /* Carte : même visuel que celles de « Partages » (Partages.svelte .card). */
  .card {
    display: grid;
    align-content: start;
    gap: var(--sp-2);
    min-width: 0;
    padding: var(--sp-4);
    border: 1px solid var(--hair-2);
    border-radius: var(--r-xl);
    background: var(--vessel);
    box-shadow: var(--edge-hi);
  }
  .card.fini {
    background: var(--surface-1);
  }
  .hd {
    display: flex;
    align-items: center;
    gap: var(--sp-2) var(--sp-3);
    min-width: 0;
  }
  .ic {
    display: grid;
    place-items: center;
    flex: none;
    width: 36px;
    height: 36px;
    border-radius: var(--r-md, 12px);
    background: var(--surface-1);
    box-shadow: inset 0 0 0 1px var(--hair);
    color: var(--text-2);
  }
  .name {
    flex: 0 1 auto;
    min-width: 0;
    margin: 0;
    font-size: var(--fs-body, 1rem);
    font-weight: 600;
    color: var(--text);
    overflow-wrap: anywhere;
  }
  .card.fini .name {
    color: var(--text-2);
  }
  .tag {
    flex: none;
    margin-inline-start: auto;
    padding: 2px 8px;
    border-radius: 6px;
    font-size: var(--fs-small);
    font-weight: 650;
    line-height: 1.5;
    white-space: nowrap;
  }
  .tag.on {
    background: var(--accent-tint);
    color: var(--accent-text);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent-text) 35%, transparent);
  }
  .tag.off {
    background: var(--surface-2);
    color: var(--text-2);
    box-shadow: inset 0 0 0 1px var(--hair);
  }
  .m {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-1) var(--sp-4);
    margin: 0;
    padding: 0;
    list-style: none;
    color: var(--text-2);
  }
  .m .fin {
    flex-basis: 100%;
    color: var(--text);
    font-weight: 600;
  }
  /* Le temps restant ne se coupe jamais : depuis « 12 h 06 min » (PG-20), la ligne entière ne
     tient plus toujours à 402 px ; « (dans …) » passe alors d'un bloc à la ligne suivante. */
  .m .fin .rel {
    white-space: nowrap;
    font-style: italic;
    font-weight: 500;
    color: var(--text-2);
  }
  .card.fini .m .fin {
    color: var(--text-2);
  }
  .num {
    font-variant-numeric: tabular-nums;
  }
  .sub {
    margin: 0;
    color: var(--text-2);
    max-width: 62ch;
  }
  .sub {
    font-size: var(--fs-small);
  }
  .stale {
    margin: 0;
    font-size: var(--fs-small);
    color: var(--warn);
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-2);
    padding-top: var(--sp-2);
  }
  .act {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 44px;
    padding: 0 14px;
    border: 1px solid var(--hair-2);
    border-radius: 10px;
    background: rgb(var(--fg-rgb) / 0.045);
    color: var(--text);
    font-size: var(--fs-small);
    font-weight: 560;
    text-decoration: none;
  }
  .act:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  .gone-logo {
    height: 34px;
  }
  @media (hover: hover) {
    .act:hover {
      background: rgb(var(--fg-rgb) / 0.08);
    }
  }
  @media (forced-colors: active) {
    .tag {
      border: 1px solid CanvasText;
    }
  }
  @media (max-width: 899px) {
    .manage {
      padding: var(--sp-2) 0 var(--sp-6);
      justify-items: stretch;
      gap: var(--sp-4);
    }
    .card {
      border-radius: var(--r-lg);
    }
  }
  /* Petit écran : le bouton sur toute la largeur, comme dans la liste. */
  @media (max-width: 559px) {
    .acts {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
    }
    .acts > :global(*),
    .acts :global(.btn) {
      width: 100%;
    }
  }
</style>
