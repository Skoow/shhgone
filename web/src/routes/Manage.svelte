<script lang="ts">
  // Page de gestion d'un partage (UI §9.6), ouverte par le lien de gestion, dit « lien de
  // suppression » sur « Lien prêt » (D42-74) : une carte au même visuel que celles de « Partages »
  // (Partages.svelte) : l'état en mot (« En cours » / « Terminé »), la fin sur une ligne (« Se
  // termine le 3 déc. à 16 h 15 (dans 8 h 26) », temps entre parenthèses en italique, mis à jour
  // chaque minute), les ouvertures (utilisées / permises) et « Supprimer ce partage » (avec
  // confirmation). Après suppression : « Supprimé ». Aucun nom de fichier ni contenu : le serveur ne
  // les connaît pas. Le lien de gestion (S_gestion) est pris une fois (take, qui nettoie aussi la
  // barre d'adresse) et ne vit que dans cette fermeture. Relecture toutes les 60 s tant que la page
  // est visible, et au retour sur l'onglet.
  import { tick, untrack } from "svelte";
  import type { LinkState } from "../app/link";
  import { followLink, href } from "../app/router.svelte";
  import { formatDayTime, formatDuration, formatEcart } from "../i18n/format";
  import { getLang, t } from "../i18n/i18n.svelte";
  import { LimitError, NotFoundError, destroyShare, shareStatus } from "../index";
  import { announce } from "../ui/announce";
  import { arrive } from "../ui/arrive";
  import { File, Trash2 } from "../ui/Icon";
  import InlineConfirm from "../ui/InlineConfirm.svelte";
  import DestroyedArt from "../ui/DestroyedArt.svelte";
  import Logo from "../ui/Logo.svelte";
  import PageHeader from "../ui/PageHeader.svelte";
  import Invalid from "./Invalid.svelte";

  /** Relecture automatique (UI §9.6.4) : toutes les 60 s tant que la page est visible. */
  const REFRESH_MS = 60_000;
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
  let pausedUntil = 0;
  let now = $state(Date.now());

  // Suppression en cours ou faite : une relecture encore en vol ne réaffiche rien.
  let deleting = false;
  let readAt: number | null = null;
  const over = () => secret === null || phase === "fini" || phase === "supprime" || deleting;
  async function refresh() {
    if (over() || Date.now() < pausedUntil) return;
    try {
      const s = await shareStatus(secret!, location.origin);
      if (over()) return;
      readAt = now = Date.now();
      fin = readAt + s.expiresInS * 1000;
      status = s;
      error = "";
      phase = "ready";
    } catch (e) {
      if (over()) return;
      if (e instanceof NotFoundError || (e instanceof Error && e.message === "lien_invalide")) {
        secret = null;
        phase = "fini";
        return;
      }
      if (e instanceof LimitError) {
        pausedUntil = Date.now() + e.retryAfterS * 1000;
        error = t("manage.limit", { duration: formatDuration(e.retryAfterS, lang) });
      } else error = t("manage.network");
      if (phase === "loading") phase = "ready";
    }
  }

  let card: HTMLElement | undefined = $state();
  let goneTitle: HTMLHeadingElement | undefined = $state();
  let logo: Logo | undefined = $state();

  let deleteError = $state("");
  async function remove() {
    if (secret === null) return;
    deleteError = "";
    deleting = true;
    try {
      await destroyShare(secret, location.origin);
    } catch (e) {
      if (!(e instanceof NotFoundError)) {
        deleting = false;
        deleteError = t("manage.delete.net");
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
    arrive(goneTitle);
    announce(t("manage.gone"));
    await logo?.erase();
  }

  $effect(() => {
    untrack(() => void refresh());
    const id = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, REFRESH_MS);
    // Temps restant mis à jour chaque minute (au début de la minute suivante).
    let tid: ReturnType<typeof setTimeout>;
    const tic = () => {
      now = Date.now();
      tid = setTimeout(tic, 60_000 - (now % 60_000) + 50);
    };
    tid = setTimeout(tic, 60_000 - (Date.now() % 60_000) + 50);
    // Retour sur l'onglet après plus d'une minute : relu tout de suite (jamais en arrière-plan).
    const back = () => {
      if (document.visibilityState !== "visible") return;
      now = Date.now();
      if (readAt !== null && Date.now() - readAt >= REFRESH_MS) void refresh();
    };
    document.addEventListener("visibilitychange", back);
    return () => {
      clearInterval(id);
      clearTimeout(tid);
      document.removeEventListener("visibilitychange", back);
    };
  });

  let title: HTMLHeadingElement | undefined = $state();
  $effect(() => {
    if (title) untrack(() => title?.focus({ preventScroll: true }));
  });

  // L'échéance du serveur est au quart d'heure ; arrondie à la minute pour l'affichage (comme la liste).
  const minute = (ms: number) => Math.round(ms / 60_000) * 60_000;
  /** En cours tant que le serveur le garde et que l'échéance n'est pas passée. */
  const enCours = $derived(phase !== "fini" && (status === null || now < fin));
</script>

{#if phase === "incomplete"}
  <Invalid kind="incomplete" />
{:else if phase === "supprime"}
  <section class="manage" aria-labelledby="m-gone" data-manage-deleted>
    <div class="gone-logo"><Logo bind:this={logo} /></div>
    <DestroyedArt />
    <h1 id="m-gone" class="title" tabindex="-1" bind:this={goneTitle}>{t("manage.gone")}</h1>
    <p class="lede">{t("manage.deleted.body")}</p>
    <p><a class="send" href={href("/")} onclick={(e) => followLink(e, "/")}>{t("invalid.send")}</a></p>
  </section>
{:else}
  <section class="manage live" aria-labelledby="m-title" aria-busy={phase === "loading" ? "true" : undefined}>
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
        <p class="sub" data-manage-ended>{t("manage.gone.body")}</p>
      {:else if status}
        <ul class="m num" role="list">
          <li class="fin" data-share-end>
            {#if enCours}
              {t("shares.ends", { date: formatDayTime(minute(fin), lang) })} <span class="rel">({t("shares.rel.future", { rel: formatEcart(minute(fin) - now, lang) })})</span>
            {:else}
              {t("shares.ended", { date: formatDayTime(minute(fin), lang) })} <span class="rel">({t("shares.rel.past", { rel: formatEcart(now - minute(fin), lang) })})</span>
            {/if}
          </li>
          <li data-opens>{t("shares.opens", { u: status.opensUsed, max: status.maxOpens })}</li>
        </ul>
        {#if status.state === "draining"}<p class="sub">{t("manage.draining")}</p>{/if}
        {#if status.state === "uploading"}<p class="sub">{t("manage.uploading")}</p>{/if}
      {:else}
        <p class="sub">{t("manage.loading")}</p>
      {/if}
      {#if error}<p class="stale" role="alert">{error}</p>{/if}
      {#if phase === "fini"}
        <div class="acts">
          <a class="act" href={href("/")} onclick={(e) => followLink(e, "/")}>{t("invalid.send")}</a>
        </div>
      {:else if status && enCours}
        <div class="acts">
          <InlineConfirm label={t("manage.delete")} message={t("manage.delete.confirm")} confirmLabel={t("manage.delete.yes")} kind="danger" triggerVariant="danger-line" dense onconfirm={remove}>
            {#snippet icon()}<Trash2 size={18} strokeWidth={1.75} />{/snippet}
          </InlineConfirm>
        </div>
        {#if deleteError}<p class="stale" role="alert">{deleteError}</p>{/if}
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
  /* « Supprimé » : même échelle que les pages d'état (ui/StatusPage.svelte). */
  .title {
    margin: 0;
    font-size: clamp(2rem, 1.5rem + 2vw, 3rem);
    font-weight: 700;
    font-stretch: var(--wd-display, 112%);
    line-height: 1.05;
    letter-spacing: -0.03em;
  }
  .title:focus {
    outline: none;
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
    color: var(--accent);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 35%, transparent);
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
  .m .fin .rel {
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
  .sub,
  .lede {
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
    box-shadow: var(--edge-hi);
    color: var(--text);
    font-size: var(--fs-small);
    font-weight: 560;
    text-decoration: none;
  }
  .act:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .gone-logo {
    height: 34px;
  }
  /* Lien d'action dessiné en bouton secondaire, comme les pages d'état (ui/StatusPage.svelte). */
  .send {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 48px;
    padding: 0 20px;
    border-radius: 12px;
    background: rgb(var(--fg-rgb) / 0.045);
    box-shadow: inset 0 0 0 1px var(--hair-2), var(--edge-hi);
    color: var(--text);
    font-size: 0.9375rem;
    font-weight: 560;
    text-decoration: none;
  }
  @media (hover: hover) {
    .send:hover,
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
    .send {
      width: 100%;
      min-height: 52px;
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
