<script lang="ts">
  // « Lien prêt » (UI §9.5) : affiché seulement après la résolution de createShare. L'avertissement
  // « plus jamais affichés » en tête ; un « ticket » : le lien, une perforation, le mot de passe
  // (masqué à l'arrivée), chacun avec sa copie ; ordinateur : l'échéance et la gestion dans une
  // colonne à droite (audit design, lot 2) ; puis « Copier le lien », « Copier le mot de passe »
  // (deux boutons séparés : décision du propriétaire du 6 décembre 2026, campagne d'essais, n° 19,
  // remplace la copie groupée de D41-29) et « Partager » (feuille : envoyer le lien vers une app,
  // copier le lien, QR code du lien seul) ; la gestion gardée d'office dans « Partages » (D42-30 : plus de lien de gestion
  // affiché, sauf si l'appareil ne peut rien garder) ; « Copier le lien de suppression » (D42-74,
  // amende D42-30 : bouton discret à part, jamais dans Partager ni dans la copie du lien, mis en
  // avant sans compte, la liste s'effaçant à la fermeture du navigateur) ; Supprimer ce partage ; « Nouveau partage », discret (rien
  // à valider : le lien marche déjà ; confirmation seulement tant que le lien et le mot de passe
  // n'ont pas été copiés, ready-copies.ts). Les valeurs ne viennent que des props (Copier lit l'état, jamais le
  // DOM) ; rien n'est écrit dans la console, le titre, l'URL ou un stockage. Sans mot de passe
  // (D42-28, `password: null`) : le lien seul (ticket sans perforation, « Copier le lien »,
  // Partager et QR du lien seul), et la phrase « quiconque a ce lien peut ouvrir ».
  import { tick, untrack } from "svelte";
  import { getDemo } from "../app/demo-hooks";
  import { followLink, href } from "../app/router.svelte";
  import { garderPartage, mesPartages, noterDetruit } from "../storage/partages.svelte";
  import { LIEN_RECU } from "../storage/partages";
  import { erreurDe } from "../storage/partages-relecture";
  import { formatDayTime } from "../i18n/format";
  import { getLang, t } from "../i18n/i18n.svelte";
  import { NotFoundError, destroyShare } from "../index";
  import { announce } from "../ui/announce";
  import { arrive } from "../ui/arrive";
  import Button from "../ui/Button.svelte";
  import { copyText } from "../ui/clipboard";
  import CopyField from "../ui/CopyField.svelte";
  import { texteEchecSuppression } from "../ui/debit-texte";
  import { Copy, Eye, KeyRound, Lock, Plus, QrCode as QrIcon, Send, Share2, Trash2 } from "../ui/Icon";
  import InlineConfirm from "../ui/InlineConfirm.svelte";
  import Logo from "../ui/Logo.svelte";
  import QrCode from "../ui/QrCode.svelte";
  import { reducedMotion } from "../ui/motion";
  import { canShareLink, haptic, shareText } from "../ui/native";
  import Sheet from "../ui/Sheet.svelte";
  import "../ui/seal.css";
  import { NOTHING_COPIED, confirmLeave, noteCopy, secured, warnOnUnload, type Copied } from "./ready-copies";

  /** `title` : nom du partage tel que le moteur l'a écrit (nettoyé) ; absent sans nom. */
  /** `password` : null pour un partage sans mot de passe (D42-28) : seul le lien est montré. */
  export type ReadyResult = { link: string; manage: string; expiresInS: number; password: string | null; title?: string };
  type Props = {
    /** null après Nouveau partage ou Supprimer : plus aucune référence aux secrets. */
    result: ReadyResult | null;
    summary: string;
    maxOpens: number;
    /** Pour « Mes partages » (D42-30) : nombre d'éléments et taille, jamais leurs noms. */
    itemsCount: number;
    sizeBytes: number;
    /** Gestion gardée dans « Mes partages » (vrai) ou non, stockage refusé (faux : lien de gestion à copier). */
    onmanagekept?: (kept: boolean) => void;
    /** Nouveau partage : retour au composeur vide. */
    ondone: () => void;
    /** Le lien et le mot de passe ont été copiés ou partagés : le Retour ne demande plus rien. */
    onsecured?: () => void;
    /** Le partage est supprimé : oublier les secrets. */
    onforget: () => void;
    /** « Nouvel envoi » après la suppression. */
    onnew: () => void;
  };
  let { result, summary, maxOpens, itemsCount, sizeBytes, onmanagekept, ondone, onsecured, onforget, onnew }: Props = $props();
  const lang = $derived(getLang());
  const demo = getDemo();

  // Ligne de fin (12 décembre) : « Actif encore 12 h · jusqu'au 12 déc. à 23 h 15 », sans « i ».
  // Heures arrondies ; minutes sous 1 h ; tenue à jour chaque minute.
  const fin = untrack(() => Date.now() + (result?.expiresInS ?? 0) * 1000);
  let now = $state(Date.now());
  $effect(() => {
    const id = setInterval(() => (now = Date.now()), 60_000);
    return () => clearInterval(id);
  });
  const actif = $derived.by(() => {
    const sec = (fin - now) / 1000;
    const date = formatDayTime(fin, lang);
    if (sec <= 0) return t("shares.ended", { date });
    const d = sec >= 3600 ? t("ready.left.h", { n: Math.round(sec / 3600) }) : t("ready.left.min", { n: Math.max(1, Math.round(sec / 60)) });
    return t("ready.actif", { d, date });
  });

  // ---------- Garde de sortie : jusqu'à la copie des deux, Nouveau partage ou Supprimer (UI §9.5, A12) ----------
  // État en mémoire seulement : quelles valeurs ont été copiées (ou partagées), jamais les valeurs.
  // Sans mot de passe (D42-28) : seul le lien est à mettre de côté.
  const noPw = untrack(() => result?.password === null);
  let copies = $state(noPw ? { ...NOTHING_COPIED, password: true } : NOTHING_COPIED);
  let finished = $state(false);
  /** Question de « Nouveau partage » : seulement ce qui n'est pas encore copié, et ce qui en reste. */
  const manque = $derived.by(() => {
    const quoi = [
      ...(copies.link ? [] : [t("ready.done.lien")]),
      ...(copies.password ? [] : [t("ready.done.mdp")]),
      ...(kept !== "non" || copies.manage ? [] : [t("ready.done.gestion")]),
    ];
    const suite = kept === "non" ? [t("ready.done.toutperdu")] : [...(copies.password ? [] : [t("ready.done.perdu")]), ...(copies.link ? [] : [t("ready.done.reste")])];
    return [t("ready.done.manque", { quoi: new Intl.ListFormat(lang).format(quoi) }), ...suite, t("ready.done.continuer")].join(" ");
  });
  function copied(what: Copied) {
    const was = secured(copies);
    copies = noteCopy(copies, what);
    if (!was && secured(copies)) onsecured?.();
  }
  // Écouteur posé par <svelte:window> ; l'état est lu au moment de l'événement : une sortie déjà
  // confirmée par la garde du routeur (secrets oubliés, `result` à null) ne redemande rien.

  // ---------- « Mes partages » (spec §33, D42-30) ----------
  // Gardé d'office, dès l'affichage (fermer l'onglet ne le perd pas) : le lien de gestion, l'heure
  // locale, la taille, le nombre d'éléments, l'échéance, le maximum d'ouvertures, le nom du
  // partage et, depuis le 5 décembre 2026, le lien de partage (« Vérifier le contenu » sans
  // compter d'ouverture) ; jamais le mot de passe ni les noms des éléments. Stockage refusé
  // (navigation privée stricte) : le lien de gestion est montré, et la garde de sortie l'attend.
  let keptId: string | null = null;
  let kept = $state<"attente" | "oui" | "non">("attente");
  $effect(() => {
    untrack(() => {
      const r = result;
      if (!r) return;
      const creeLe = Date.now();
      void garderPartage({ sorte: "envoi", gestion: r.manage, creeLe, echeance: creeLe + r.expiresInS * 1000, ouverturesMax: maxOpens, taille: sizeBytes, elements: itemsCount, ...(r.title ? { nom: r.title } : {}), ...(LIEN_RECU.test(r.link) ? { lien: r.link } : {}) }).then((id) => {
        keptId = id;
        kept = id ? "oui" : "non";
        if (id) copied("manage");
        onmanagekept?.(id !== null);
      });
    });
  });

  function warnUnload(e: BeforeUnloadEvent) {
    if (!result || !warnOnUnload(copies, finished)) return;
    e.preventDefault();
    e.returnValue = "";
  }

  // ---------- Arrivée : focus sur le titre, annonce, montée en éventail (M18) ----------
  let heading: HTMLHeadingElement | undefined = $state();
  let panel: HTMLDivElement | undefined = $state();
  $effect(() => {
    if (!heading) return;
    heading.focus({ preventScroll: true });
    haptic();
    announce(t("ready.created"));
  });
  $effect(() => {
    if (!panel || reducedMotion() || typeof panel.animate !== "function") return;
    const blocks = [...panel.querySelectorAll<HTMLElement>("[data-fan]")];
    blocks.forEach((el, i) =>
      el.animate([{ transform: "translateY(14px)", opacity: 0 }, { transform: "none", opacity: 1 }], {
        duration: 520,
        delay: Math.min(i, 2) * 60,
        easing: "cubic-bezier(0.16, 1, 0.3, 1)",
        fill: "backwards",
      }),
    );
  });

  // ---------- Partager : le lien seul, le mot de passe à part ----------
  // Décision du propriétaire du 6 décembre 2026 (campagne d'essais, n° 19, remplace la copie
  // groupée de D41-29) : plus jamais le lien et le mot de passe dans un même texte (copie,
  // feuille de partage, QR code) ; deux boutons séparés, et le rappel de les envoyer par deux
  // moyens différents.
  const canShare = canShareLink();
  let sheet = $state(false);
  let qrShown = $state(false);
  let copyNote = $state("");
  async function shareApp() {
    if (result && (await shareText(result.link)) === "shared") copied("link");
  }
  async function copyLink() {
    if (!result) return;
    const r = await copyText(result.link);
    if (r === "copied") copied("link");
    copyNote = r === "copied" ? t("ready.share.copied.link") : t("ready.share.manual.link");
    announce(copyNote);
  }
  async function copyPassword() {
    if (!result || result.password === null) return;
    const r = await copyText(result.password);
    if (r === "copied") copied("password");
    copyNote = r === "copied" ? t("ready.share.copied.pw") : t("ready.share.manual.pw");
    announce(copyNote);
  }
  // ---------- Lien de suppression (D42-74) ----------
  // Le lien de gestion (« #m… ») : il supprime le partage. Copié seul, par son propre bouton,
  // jamais avec le lien à partager ni dans la feuille « Partager » (aperçu natif compris).
  let deletionNote = $state("");
  async function copyDeletion() {
    if (!result) return;
    const r = await copyText(result.manage);
    if (r === "copied") copied("manage");
    deletionNote = r === "copied" ? t("ready.deletion.copied") : t("shares.copy.manual");
    announce(deletionNote);
  }
  /** Sans compte (ou session pas encore lue) : la liste ne vit que dans cet onglet (n° 18). */
  const sansCompte = $derived(mesPartages.mode !== "compte");
  function openSheet() {
    qrShown = false;
    copyNote = "";
    sheet = true;
  }

  // ---------- Nouveau partage, Supprimer ----------
  function done() {
    finished = true;
    ondone();
  }
  let deleteError = $state("");
  let deleted = $state(false);
  let logo: Logo | undefined = $state();
  let goneTitle: HTMLHeadingElement | undefined = $state();
  async function remove() {
    if (!result) return;
    deleteError = "";
    try {
      await destroyShare(result.manage, location.origin);
    } catch (e) {
      if (!(e instanceof NotFoundError)) {
        deleteError = texteEchecSuppression(erreurDe(e));
        return;
      }
    }
    // Après la réponse du serveur seulement : dissolution, puis message (UI §7.4).
    finished = true;
    if (keptId) void noterDetruit(keptId);
    if (panel && typeof panel.animate === "function") {
      const reduce = reducedMotion();
      const a = panel.animate(
        reduce
          ? [{ opacity: 1 }, { opacity: 0 }]
          : [
              { opacity: 1, filter: "blur(0)", transform: "none" },
              { opacity: 0, filter: "blur(2px)", transform: "translateY(-4px)" },
            ],
        { duration: reduce ? 240 : 400, easing: "cubic-bezier(0.65, 0, 0.35, 1)", fill: "forwards" },
      );
      await a.finished.catch(() => undefined);
    }
    deleted = true;
    onforget();
    await tick();
    arrive(goneTitle);
    announce(t("ready.deleted"));
    await logo?.erase();
  }
</script>

<svelte:window onbeforeunload={warnUnload} />

{#if deleted || !result}
  <section class="gone" aria-labelledby="gone-title">
    <div class="gone-logo"><Logo bind:this={logo} /></div>
    <span class="mini dashed" aria-hidden="true"></span>
    <h1 id="gone-title" class="title" tabindex="-1" bind:this={goneTitle}>{t("ready.deleted")}</h1>
    <p class="lede">{t("ready.deleted.body")}</p>
    <Button variant="primary" onpress={onnew}>{t("ready.new")}</Button>
  </section>
{:else}
  <section class="ready" aria-labelledby="ready-title">
    <div class="panel" bind:this={panel}>
      <header class="hd titre-bandeau" data-fan>
        <span class="mini" aria-hidden="true" data-capsule><Lock size={22} strokeWidth={1.9} /></span>
        <div class="hd-tx">
          <!-- Titre de niveau 1 : le composeur (et son h1) est masqué pendant cet écran. -->
          <h1 id="ready-title" class="title" tabindex="-1" data-large-title bind:this={heading}>{t("ready.title")}</h1>
          <!-- Nom du partage sous le titre (essais du 28 novembre : il était sous « Échéance »). -->
          {#if result.title}<p class="name" data-ready-name><span class="sr-only">{t("ready.name")} </span><bdi>{result.title}</bdi></p>{/if}
          <p class="meta num">{summary}</p>
        </div>
        <!-- Échéance en haut, à côté de « Lien prêt » (retour du propriétaire du 11 décembre) ; le
             détail (arrondi, effacement) dans le « i ». -->
        <p class="fin num" data-ready-facts><span class="dot" aria-hidden="true"></span><span data-ready-left>{actif}</span></p>
      </header>

      <!-- Ordinateur : deux colonnes. À gauche le « ticket » (le lien, une perforation, le mot de
           passe) et l'envoi ; à droite l'échéance et la gestion. Téléphone : une colonne, même
           ordre (celui du DOM : lien, mot de passe, informations, Supprimer, Nouveau partage). -->
      <div class="corps" data-ready-card>
        <div class="gauche">
          <!-- Le panneau : lien, trait, mot de passe (masqué à l'arrivée, œil pour l'afficher,
               copiable masqué). Rien entre les deux : la paire reste ensemble. -->
          <!-- Apparition propre au ticket (CSS, coupée en mouvement réduit), pas l'éventail data-fan. -->
          <div class={["ticket", noPw && "seul"]} data-ticket>
            <!-- Coche menthe discrète, à hauteur du libellé : cette valeur a été copiée (ou partagée). -->
            <div class="cell lien" role="group" aria-label={t("ready.link.title")}>
              <CopyField label={t("ready.link.label")} value={result.link} sansCopie oncopied={() => copied("link")} />
              {#if copies.link}<span class="sr-only" data-ready-copied>{t("ready.copied")}</span>{/if}
            </div>
            {#if result.password !== null}
              <div class="perfo" aria-hidden="true"></div>
              <div class="cell mdp" role="group" aria-label={t("ready.pw.title")}>
                <!-- Masqué à l'arrivée (demande du propriétaire, 28 novembre au soir) ; l'œil l'affiche. -->
                <CopyField label={t("ready.pw.title")} value={result.password} whole secret sansCopie oncopied={() => copied("password")} />
                {#if copies.password}<span class="sr-only" data-ready-copied>{t("ready.copied")}</span>{/if}
              </div>
            {/if}
            <!-- Boutons dans la carte du lien, sous les valeurs (12 décembre). -->
            <!-- « Copier le lien », « Copier le mot de passe » (deux boutons, campagne d'essais, n° 19),
                 puis « Partager » ; dessous, le rappel : mot de passe par un autre moyen, ou, sans mot
                 de passe, ce que le lien seul permet (spec §5.1 point 4, D42-28, ENVOI-7). -->
            <div class="cell send" data-fan>
              <Button variant="primary" onpress={copyLink}>
                {#snippet icon()}<Copy size={20} strokeWidth={1.75} />{/snippet}
                {t("ready.share.link")}
              </Button>
              {#if result.password !== null}
                <Button variant="secondary" onpress={copyPassword} data-copy-pw>
                  {#snippet icon()}<KeyRound size={20} strokeWidth={1.75} />{/snippet}
                  {t("ready.share.pw")}
                </Button>
              {/if}
              <Button variant="secondary" onpress={openSheet} aria-haspopup="dialog">
                {#snippet icon()}<Share2 size={20} strokeWidth={1.75} />{/snippet}
                {t("ready.share")}
              </Button>
            </div>
          </div>
          <div class="conseil">
            <p class="note info-note" data-ready-advice>{t(noPw ? "ready.nopw.warn" : "ready.pw.apart")}</p>
            {#if copyNote && !sheet}<p class="note" role="status">{copyNote}</p>{/if}
          </div>
          {#if demo}
            <div class="demo-zone">
              <Button variant="ghost" dense onpress={() => demo.openAsRecipient(result!.link)}>
                {#snippet icon()}<Eye size={20} strokeWidth={1.75} />{/snippet}
                {t("ready.demo.open")}
              </Button>
              <p class="demo-note" data-demo-note>{demo.readyNote}</p>
            </div>
          {/if}
        </div>

        <div class="droite" data-fan>
          <!-- Gestion gardée dans « Mes partages » (D42-30) : une phrase et le lien de la page ; le
               lien de gestion n'est montré que si l'appareil n'a rien pu garder. -->
          <h2 class="col-t sep">{t("ready.col.manage")}</h2>
          <!-- 12 décembre : un bloc plus calme ; la clé de gestion dans une tuile (icône, titre,
               consigne, bouton), puis Supprimer et Nouveau partage côte à côte en bas. -->
          {#if kept === "non"}
            <div class="manage" data-manage>
              <CopyField label={t("ready.manage.label")} value={result.manage} oncopied={() => copied("manage")} />
              <p class="hint info-note">{t("ready.manage.unkept")}</p>
            </div>
          {:else}
            <div class="manage" data-kept={kept === "oui" ? "" : undefined}>
              <p class="kept-line">
                {t("ready.kept.before")}<a href={href("/shares")} onclick={(e) => followLink(e, "/shares")} data-shares-link>{t("nav.shares")}</a><br />{t("ready.kept.after").trim()}
              </p>
            </div>
            <!-- Lien de suppression : à part, libellé et style distincts du lien à partager ; mis
                 en avant sans compte (la liste ne vit que dans cet onglet, n° 18). -->
            <div class={["deletion", "cle", { avant: sansCompte }]} data-deletion={sansCompte ? "avant" : "discret"}>
              <div class="cle-tx">
                <p class="cle-t">{t("ready.manage.label")}</p>
                <p class="deletion-warn" data-deletion-warn>{sansCompte ? t("ready.deletion.keep") : t("ready.deletion.warn")}</p>
              </div>
              <Button variant="secondary" dense onpress={copyDeletion} data-deletion-copy>
                {#snippet icon()}<Copy size={18} strokeWidth={1.75} />{/snippet}
                {t("ready.deletion.copy")}
              </Button>
              {#if deletionNote}<p class="hint" role="status" data-deletion-note>{deletionNote}</p>{/if}
            </div>
          {/if}

          <div class="pied">
          <div class="danger-zone">
            <InlineConfirm
              label={t("ready.delete")}
              message={t("ready.delete.confirm")}
              confirmLabel={t("ready.delete.yes")}
              kind="danger"
              triggerVariant="ghost"
              onconfirm={remove}
            >
              {#snippet icon()}<Trash2 size={20} strokeWidth={1.75} />{/snippet}
            </InlineConfirm>
            {#if deleteError}<p class="del-err" role="alert">{deleteError}</p>{/if}
          </div>

          <!-- Pas d'action principale : rien à « terminer », le partage marche déjà. Lien discret. -->
          <div class="done">
            {#if confirmLeave(copies)}
              <InlineConfirm
                label={t("ready.done")}
                message={manque}
                confirmLabel={t("ready.done.yes")}
                kind="warn"
                triggerVariant="ghost"
                onconfirm={done}
              >
                {#snippet icon()}<Plus size={20} strokeWidth={1.75} />{/snippet}
              </InlineConfirm>
            {:else}
              <Button variant="ghost" onpress={done}>
                {#snippet icon()}<Plus size={20} strokeWidth={1.75} />{/snippet}
                {t("ready.done")}
              </Button>
            {/if}
          </div>
          </div>
        </div>
      </div>
    </div>
  </section>

  <Sheet bind:open={sheet} title={t("ready.share.title.link")}>
    <div class="choices">
      {#if canShare}
        <Button variant="secondary" onpress={shareApp}>
          {#snippet icon()}<Send size={20} strokeWidth={1.75} />{/snippet}
          {t("ready.share.app")}
        </Button>
      {/if}
      <Button variant="secondary" onpress={copyLink}>
        {#snippet icon()}<Copy size={20} strokeWidth={1.75} />{/snippet}
        {t("ready.share.link")}
      </Button>
      <Button variant="secondary" aria-expanded={qrShown} onpress={() => void (qrShown = !qrShown)}>
        {#snippet icon()}<QrIcon size={20} strokeWidth={1.75} />{/snippet}
        {qrShown ? t("ready.qr.hide") : t("ready.qr")}
      </Button>
      {#if copyNote}<p class="note" role="status">{copyNote}</p>{/if}
    </div>
    {#if qrShown}
      <!-- Le texte au-dessus du QR code et le QR code ne portent que le lien, jamais le mot de
           passe (demande du propriétaire du 4 décembre, point 17 ; décision du propriétaire du
           6 décembre, campagne d'essais : le lien et le mot de passe se donnent toujours
           séparément). Ordre : le lien, puis le QR code dessous. -->
      <dl class="qr-txt" data-qr-textes>
        <dt>{t("ready.link.label")}</dt>
        <dd class="val" translate="no">{result.link}</dd>
      </dl>
      <figure class="qr">
        <QrCode text={result.link} label={t("ready.qr.alt.link")} />
        <figcaption>{t(noPw ? "ready.qr.caption" : "ready.qr.caption.mdp")}</figcaption>
      </figure>
    {/if}
  </Sheet>

{/if}

<style>
  /* « Copier le lien de gestion » centré (12 décembre). */
  .deletion {
    display: grid;
    justify-items: center;
    gap: var(--sp-2);
  }
  .deletion.avant {
    padding: var(--sp-3) var(--sp-4);
    border: 1px solid color-mix(in srgb, var(--warn) 35%, transparent);
    border-radius: var(--r-lg);
    background: color-mix(in srgb, var(--warn) 6%, transparent);
  }
  .deletion .hint {
    margin: 0;
  }
  .deletion-warn {
    margin: 0;
    color: var(--warn);
    font-size: var(--fs-small);
    font-weight: 560;
  }
  .name {
    margin: 0;
    font-weight: 600;
    color: var(--text);
    overflow-wrap: anywhere;
  }
  .ready,
  .gone {
    width: min(100%, 600px);
    margin-inline: auto;
    padding: var(--sp-6) var(--sp-4) var(--sp-8);
  }
  .panel {
    display: grid;
    gap: var(--sp-5);
  }
  /* Pastille cadenas et titre centrés sur le même axe (avant : pastille en haut, titre décalé). */
  .hd {
    display: flex;
    align-items: center;
    gap: var(--sp-5);
  }
  /* Une colonne (téléphone, tablette), deux à partir de 1024 px : ticket 7/12, gestion 5/12. */
  .corps,
  .gauche,
  .droite {
    display: grid;
    gap: var(--sp-5);
    align-content: start;
    min-width: 0;
  }
  @media (min-width: 1024px) {
    .ready {
      width: min(100%, 1120px);
    }
    .corps {
      grid-template-columns: minmax(0, 7fr) minmax(0, 5fr);
      gap: var(--sp-7);
    }
    .droite {
      padding: var(--sp-5) var(--sp-5) var(--sp-4);
      border: 1px solid var(--hair-2);
      border-radius: var(--r-xl);
      background:
        radial-gradient(120% 60% at 100% 0%, rgb(var(--accent-rgb) / 0.06), transparent 60%),
        var(--vessel);
      box-shadow: var(--edge-hi);
    }
  }

  /* Colonne de droite : deux groupes titrés (l'échéance, puis le suivi et la suppression),
     l'heure de fin en grand, la phrase en petit ; « Nouveau partage » en bas, discret. */
  .col-t {
    margin: 0;
    color: var(--text-3);
    font-size: var(--fs-micro);
    font-weight: 650;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .col-t.sep {
    padding-top: var(--sp-4);
    border-top: 1px solid var(--hair-2);
  }
  .droite {
    gap: var(--sp-4);
  }

  /* ---------- Le lien et le mot de passe ----------
     Un seul panneau calme (28 novembre, demande du propriétaire : l'ancien « billet » à encoches,
     perforation, reflet et halo faisait trop de couches). Fond un ton au-dessus de la page, filet
     fin ; les deux valeurs séparées par un trait. Le menthe ne vient qu'avec le geste : une valeur
     copiée a son trait, son bouton et sa coche menthe. */
  .ticket {
    display: grid;
    min-width: 0;
    border: 1px solid var(--hair-2);
    border-radius: var(--r-xl);
    background: var(--surface-1);
    box-shadow: 0 18px 40px -24px rgb(var(--shadow-rgb) / 0.7);
    animation: ticket-arrive 420ms var(--ease-out) 60ms backwards;
  }
  .ticket .cell {
    position: relative;
    min-width: 0;
    padding: var(--sp-4) var(--sp-5) var(--sp-5);
  }
  /* Entre le lien et le mot de passe : un espace seulement (chaque valeur a déjà son trait). */
  .perfo {
    height: 0;
  }
  .ticket .mdp {
    padding-top: 0;
  }
  @keyframes ticket-arrive {
    from {
      opacity: 0;
      transform: translateY(8px);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .ticket {
      animation: none;
    }
  }


  .ticket :global(.cf) {
    gap: var(--sp-2);
  }
  .ticket :global(.cf .lbl) {
    color: var(--text-2);
    font-size: var(--fs-small);
    font-weight: 600;
  }
  .ticket :global(.cf .row) {
    gap: var(--sp-3);
  }
  .ticket :global(.cf .val),
  .ticket :global(.cf .box) {
    border: 0;
    border-bottom: 1px solid var(--hair-2);
    border-radius: 0;
    background: transparent;
    transition: border-color var(--dur-fast) var(--ease-out);
  }
  .ticket :global(.cf .box .val) {
    border-bottom: 0;
  }
  .ticket :global(.cf .val) {
    padding-inline: 0;
    font-variant-numeric: tabular-nums slashed-zero;
    font-feature-settings: "tnum", "zero";
  }
  .ticket .lien :global(.cf .val) {
    font-size: 1rem;
    color: var(--text);
  }
  .ticket .mdp :global(.cf .val) {
    font-size: 1.25rem;
    letter-spacing: 0.06em;
    color: var(--text);
  }
  .ticket .mdp :global(.cf .val.masked) {
    color: var(--text-2);
    letter-spacing: 0.12em;
  }
  .ticket :global(.cf .row > .btn) {
    flex: none;
    min-height: 44px;
  }
  .ticket :global(.cf[data-copied] .val),
  .ticket :global(.cf[data-copied] .box) {
    border-bottom-color: var(--accent-text);
  }
  .ticket :global(.cf[data-copied] .box .val) {
    border-bottom: 0;
  }
  .ticket :global(.cf[data-copied] .row > .btn) {
    background: var(--accent-tint);
    border-color: rgb(var(--accent-rgb) / 0.5);
    color: var(--accent-text);
  }
  @media (forced-colors: active) {
    .ticket {
      border-color: CanvasText;
    }
  }
  .demo-zone {
    display: grid;
    justify-items: start;
    gap: var(--sp-1);
  }
  .mini {
    flex: none;
    display: grid;
    place-items: center;
    width: 96px;
    height: 60px;
    border: 2px solid var(--accent-text);
    border-radius: var(--r-pill);
    background: var(--accent-tint);
    color: var(--accent-text);
    view-transition-name: capsule;
  }
  .mini.dashed {
    border-style: dashed;
    border-color: var(--line-strong);
    background: transparent;
  }
  .hd-tx {
    display: grid;
    gap: var(--sp-1);
    min-width: 0;
  }
  .title {
    margin: 0;
    font-size: var(--fs-ready);
    font-stretch: var(--wd-ready);
    letter-spacing: var(--ls-ready);
    line-height: 1.05;
  }
  .title:focus {
    outline: none;
  }
  .meta,
  .hint {
    margin: 0;
    font-size: var(--fs-small);
    color: var(--text-2);
  }
  .send {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-3);
    align-items: center;
  }
  .choices {
    display: grid;
    gap: var(--sp-2);
  }
  .choices :global(.btn) {
    width: 100%;
    justify-content: flex-start;
  }
  .note {
    margin: 0;
    flex-basis: 100%;
    font-size: var(--fs-small);
    color: var(--text-2);
  }
  .qr {
    margin: var(--sp-4) 0 0;
    display: grid;
    justify-items: center;
    gap: var(--sp-2);
  }
  .qr-txt {
    display: grid;
    gap: 2px;
    margin: var(--sp-4) 0 0;
    min-width: 0;
  }
  .qr-txt dt {
    color: var(--text-2);
    font-size: var(--fs-small);
  }
  .qr-txt dd {
    margin: 0 0 var(--sp-2);
    font-family: var(--font-mono);
    overflow-wrap: anywhere;
  }
  .qr figcaption {
    text-align: center;
    font-size: var(--fs-small);
    color: var(--text-2);
  }
  .cell {
    min-width: 0;
  }
  .manage {
    display: grid;
    gap: var(--sp-2);
  }
  .kept-line {
    margin: 0;
    color: var(--text);
  }
  .done {
    display: grid;
    justify-items: start;
    padding-top: var(--sp-3);
    border-top: 1px solid var(--hair-2);
  }
  .danger-zone {
    display: grid;
    justify-items: start;
    gap: var(--sp-2);
  }
  .danger-zone :global(button.ghost) {
    color: var(--danger);
  }
  .del-err {
    margin: 0;
    color: var(--danger);
  }
  @media (max-width: 759px) {
    .ready {
      padding: var(--sp-2) 0 0;
    }
    .panel {
      gap: var(--sp-4);
    }
    .hd {
      gap: var(--sp-4);
      align-items: center;
    }
    .hd-tx {
      gap: var(--sp-2);
    }
    .mini {
      width: 56px;
      height: 56px;
    }
    .ticket .cell {
      padding: var(--sp-4);
    }
    .ticket .mdp {
      padding-top: 0;
    }
    .send {
      display: grid;
    }
    .send :global(.btn) {
      width: 100%;
      justify-content: center;
    }
    .danger-zone {
      justify-items: stretch;
    }
    /* « Nouveau partage » dans le fil, jamais collé en bas (rien à valider). */
    .done {
      justify-items: stretch;
      margin-block-end: var(--sp-4);
    }
  }
  .gone {
    display: grid;
    justify-items: start;
    gap: var(--sp-4);
  }
  .gone-logo {
    width: 180px;
  }
  .lede {
    margin: 0;
    color: var(--text-2);
  }
  /* Démo seulement : la mention qui remplace le texte du bandeau. */
  .demo-note {
    margin: var(--sp-2) 0 0;
    color: var(--warn);
    font-size: var(--fs-small);
  }
  /* 1.0.8 (retours du propriétaire du 11 décembre) : échéance en pastille dans l'en-tête ;
     gestion, suppression et nouveau partage dans un seul bloc calme, rangé en lignes. */
  .hd {
    flex-wrap: wrap;
    row-gap: var(--sp-2);
  }
  .fin {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin: 0 0 0 auto;
    padding: 4px 4px 4px var(--sp-3);
    border-radius: var(--r-pill);
    background: var(--accent-tint);
    color: var(--accent-text);
    font-size: var(--fs-small);
    font-weight: 600;
  }
  .fin .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--accent-text);
  }
  .droite:not(#_) {
    align-content: start;
    gap: 0;
    padding: var(--sp-2) var(--sp-4);
    border-radius: var(--r-lg);
    background: var(--surface-1);
    box-shadow: inset 0 0 0 1px var(--hair);
  }
  .droite:not(#_) > * {
    padding-block: var(--sp-3);
  }
  .droite:not(#_) > * + * {
    border-block-start: 1px solid var(--hair);
  }
  .col-t.sep:not(#_) {
    padding-top: var(--sp-3);
    border-top: 0;
  }
  .droite .done:not(#_) {
    padding-top: var(--sp-2);
  }
  .deletion.avant:not(#_) {
    padding: var(--sp-3) 0;
    border: 0;
    background: none;
  }
  .deletion-warn:not(#_) {
    color: var(--text-2);
    font-weight: 400;
  }
  /* 12 décembre : tout centré, même mise en page sur téléphone et sur ordinateur. En-tête :
     la pastille, le titre, puis la ligne de fin dessous. Ordinateur : la carte du lien centrée
     en hauteur face à la colonne de droite. */
  .hd:not(#_) {
    flex-direction: column;
    justify-content: center;
    text-align: center;
    gap: var(--sp-3);
  }
  .hd-tx:not(#_) {
    justify-items: center;
  }
  .fin:not(#_) {
    margin: 0;
    padding: 4px var(--sp-3);
  }
  @media (min-width: 1024px) {
    .corps:not(#_) {
      align-items: center;
    }
  }
  .ticket .send:not(#_) {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
    gap: var(--sp-2);
    padding-top: 0;
  }
  .ticket .send :global(.btn) {
    width: 100%;
    justify-content: center;
  }
  .conseil {
    display: grid;
    justify-items: center;
    gap: var(--sp-2);
    text-align: center;
  }
  .conseil .note {
    margin: 0;
    text-align: start;
  }
  .droite:not(#_),
  .droite:not(#_) .deletion,
  .droite:not(#_) .danger-zone,
  .droite:not(#_) .done {
    justify-items: center;
    text-align: center;
  }
  .droite:not(#_) .deletion-warn {
    text-align: center;
  }
  /* « Suivi et suppression » (12 décembre) : carte calme, sans traits entre chaque ligne. */
  .droite:not(#_) {
    gap: var(--sp-4);
    padding: var(--sp-5);
  }
  .droite:not(#_) > * {
    padding-block: 0;
  }
  .droite:not(#_) > * + * {
    border-block-start: 0;
  }
  .col-t.sep:not(#_) {
    padding: 0;
    color: var(--text);
    font-size: var(--fs-body, 1rem);
    font-weight: 650;
    letter-spacing: 0;
    text-transform: none;
  }
  .kept-line {
    color: var(--text-2);
    font-size: var(--fs-small);
  }
  .droite:not(#_) .cle {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-items: center;
    justify-items: center;
    gap: var(--sp-2) var(--sp-3);
    width: 100%;
    padding: var(--sp-4);
    border: 0;
    border-radius: var(--r-lg);
    background: rgb(var(--fg-rgb) / 0.035);
    box-shadow: inset 0 0 0 1px var(--hair);
    text-align: start;
  }
  .droite:not(#_) .cle.avant {
    padding: var(--sp-4);
    border: 0;
    background: rgb(var(--fg-rgb) / 0.035);
    box-shadow: inset 0 0 0 1px var(--hair);
  }
  .cle-tx {
    display: grid;
    justify-items: center;
    text-align: center;
    gap: 2px;
    min-width: 0;
  }
  .cle-t {
    margin: 0;
    font-weight: 600;
  }
  .cle .deletion-warn:not(#_) {
    font-size: var(--fs-small);
    line-height: 1.4;
  }
  .cle > :global(.btn),
  .cle > .hint {
    grid-column: 1 / -1;
  }
  /* Bouton à sa taille, centré sous la tuile (12 décembre : trop grand en pleine largeur). */
  .cle > :global(.btn) {
    justify-self: center;
  }
  .pied {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
    gap: var(--sp-2);
    width: 100%;
  }
  .pied:not(#_) > :is(.danger-zone, .done) {
    padding: 0;
    border: 0;
    margin: 0;
    justify-items: stretch;
  }
  .pied :global(.btn) {
    white-space: nowrap;
    width: 100%;
    justify-content: center;
  }
</style>
