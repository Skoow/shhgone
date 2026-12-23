<script lang="ts">
  // Parcours d'envoi (UI §9.2 à §9.5) : composeur → scellement → « Lien prêt ». Le composeur
  // n'est jamais détruit pendant l'envoi : il est masqué (`hidden`, `inert`) et revient intact
  // après une annulation ou une erreur ; « Nouveau partage » le remonte vide.
  // Les secrets (lien, lien de gestion, mot de passe) ne vivent que dans le sender et les props
  // de Ready, oubliés à Nouveau partage ou Supprimer.
  import { flushSync, tick } from "svelte";
  import { getDemo } from "../app/demo-hooks";
  import { gate } from "../flows/clean-gate";
  import { digestAsync } from "../flows/digest.svelte";
  import { setScreenTitle } from "../app/title";
  import { leaveGuard, router } from "../app/router.svelte";
  import { createWakeLock } from "../app/wakelock";
  import { solvePow } from "../captcha/pow";
  import { categoryOf } from "../flows/kinds";
  import { createSender, type Sender, type SendOpts } from "../flows/send.svelte";
  import { formatBytes } from "../i18n/format";
  import { getLang, t } from "../i18n/i18n.svelte";
  import { createDraft, destroyShare, type Draft, type TtlHours } from "../index";
  import { chunksNeeded, jetonsPour, segmentsOfChunks } from "../engine/pure";
  import { limitesDe, type Formule } from "../limits";
  import { formulesDisponibles, GoManquants, jetonsRestantsLocal, planifierReapprovisionnement, prendreJeton, prendreJetons, refusCles } from "../paiement/jetons";
  import { idbDuNavigateur } from "../paiement/pass";
  import { announce } from "../ui/announce";
  import Banner from "../ui/Banner.svelte";
  import { runTransition } from "../ui/viewTransition";
  import Compose, { type SendState } from "./Compose.svelte";
  import Ready from "./Ready.svelte";
  import Sealing from "./Sealing.svelte";

  type Props = {
    /** Vrai de l'appui sur « Chiffrer et envoyer » jusqu'à « Lien prêt » (langue figée, dépôt ignoré). */
    onbusy?: (busy: boolean) => void;
    /** Vrai pendant le scellement seulement : menus et pied désactivés. Sur « Lien prêt », ils
     *  restent actifs et passent par la garde de sortie (confirmation si rien n'est copié). */
    onlock?: (locked: boolean) => void;
  };
  let { onbusy, onlock }: Props = $props();

  type View = "compose" | "sealing" | "ready";
  let view = $state<View>("compose");
  let composeKey = $state(0);
  let sender = $state.raw<Sender | null>(null);
  let sent = $state.raw<{ names: { name: string; category: ReturnType<typeof categoryOf> }[]; bytes: number; ttlHours: number; maxOpens: number } | null>(null);
  let note = $state("");

  // Démo : preuve factice acceptée par le faux serveur seulement. Production : preuve de travail
  // dans un Worker (aucun repli : le repli reCAPTCHA, jamais construit, est retiré).
  const demo = getDemo();
  let powAbort: AbortController | undefined;
  function solveCaptcha(challenge: unknown) {
    if (demo) return demo.solveCaptcha(challenge);
    powAbort = new AbortController();
    return solvePow(challenge, powAbort.signal);
  }

  // Brouillon d'envoi (spec §41.14) : créé au premier fichier, chaque fichier envoyé dès son
  // ajout ; détruit (keepalive) si la liste est vidée, la page quittée ou l'écran démonté.
  let uploadVersion = $state(0);
  let removing = $state(0);
  // Formule du partage (conception du paiement §11) : Plus ou Pro seulement si un pass payé est
  // gardé sur cet appareil ; le brouillon la reçoit à sa création (fixée pour sa vie) et dépense
  // alors un jeton anonyme. Démo : jamais (aucun serveur).
  let formules = $state<Formule[]>([]);
  let formule: Formule = "free";
  // S17 : clé de jetons différente de celle déjà annoncée pour ce jour (jetons.ts) : la formule
  // touchée n'est plus proposée aujourd'hui et un avertissement le dit.
  let cleDifferente = $state(false);
  // D42-81 : Go encore disponibles ce mois-ci, par formule (estimés sur l'appareil, sans requête
  // de plus : l'état lu par formulesDisponibles) ; relus après chaque dépense.
  let jetonsRestants = $state.raw<Partial<Record<"plus" | "pro", { reste: number; recharge: string; prochaine: string | null } | null>>>({});
  async function relireGo(idb: NonNullable<ReturnType<typeof idbDuNavigateur>>, l: readonly Formule[]) {
    const out: Partial<Record<"plus" | "pro", { reste: number; recharge: string; prochaine: string | null } | null>> = {};
    for (const f of l) if (f !== "free") out[f] = await jetonsRestantsLocal(idb, f).catch(() => null);
    jetonsRestants = out;
  }
  $effect(() => {
    const idb = demo ? null : idbDuNavigateur();
    if (idb === null) return;
    let vivant = true;
    void Promise.all([formulesDisponibles(idb), refusCles(idb)])
      .then(([l, r]) => {
        if (!vivant) return;
        formules = l.filter((f) => !r.formules.includes(f));
        cleDifferente = r.avertir && l.length > 0;
        return relireGo(idb, formules);
      })
      .catch(() => undefined);
    return () => {
      vivant = false;
    };
  });
  // S16 : après chaque dépense, la réserve est refaite à une heure tirée au hasard (jetons.ts),
  // pour que le partage payant suivant ne déclenche pas d'émission au même moment.
  function jetonDe(f: Formule): (() => Promise<string>) | undefined {
    if (f === "free") return undefined;
    return async () => {
      const idb = idbDuNavigateur();
      if (idb === null) throw new Error("aucun_jeton");
      // D42-81 : Go restants lus avant la dépense (un refus oublie l'état gardé).
      const avant = jetonsRestants[f] ?? null;
      try {
        const j = await prendreJeton(idb, f);
        planifierReapprovisionnement(idb, f);
        void relireGo(idb, formules);
        return j;
      } catch (e) {
        // Limite du jour (décision du propriétaire du 6 décembre, campagne d'essais, n° 3).
        if (e instanceof GoManquants && e.motif === "jour") throw new GoManquants(f, goDeLaListe(), null, null, "jour");
        // Plus aucun Go selon le dernier état lu : « Il vous reste 0 Go ; ce partage en fait {x} »,
        // x estimé sur les fichiers de la liste ; estimation contredite : message général.
        if (e instanceof Error && e.message === "aucun_jeton" && avant !== null && avant.reste < 1) {
          throw new GoManquants(f, goDeLaListe(), avant.reste, avant.prochaine);
        }
        if (e instanceof Error && e.message === "cle_differente") {
          cleDifferente = true;
          formules = formules.filter((x) => x !== f);
        }
        throw e;
      }
    };
  }
  /** D42-97 : jetons (10 Mo) du partage d'après les fichiers de la liste, au moins 1. */
  function goDeLaListe(): number {
    try {
      return jetonsPour(segmentsOfChunks(chunksNeeded(lastList.map((x) => x.data.size))));
    } catch {
      return 1;
    }
  }
  // D42-97 : jetons d'un paiement (1 jeton = 10 Mo envoyés, 100 au plus), pris ensemble ; GoManquants si la
  // réserve du mois ne suffit pas (message « Il vous reste … Go »).
  function jetonsDe(f: Formule): ((n: number) => Promise<{ jetons: string[]; rendre: () => Promise<void> }>) | undefined {
    if (f === "free") return undefined;
    return async (n) => {
      const idb = idbDuNavigateur();
      if (idb === null) throw new Error("aucun_jeton");
      try {
        const lot = await prendreJetons(idb, f, n);
        planifierReapprovisionnement(idb, f);
        void relireGo(idb, formules);
        return lot;
      } catch (e) {
        // « ce partage en fait {x} » : Go du partage entier à ce palier, pas seulement ce qui manque.
        if (e instanceof GoManquants) throw new GoManquants(f, goDeLaListe(), e.reste, e.recharge, e.motif);
        if (e instanceof Error && e.message === "cle_differente") {
          cleDifferente = true;
          formules = formules.filter((x) => x !== f);
        }
        throw e;
      }
    };
  }
  // Fichiers de la liste (relus pour recommencer l'envoi quand la formule change).
  let lastList: { id: string; data: Blob }[] = [];
  function onformule(f: Formule) {
    if (f === formule) return;
    formule = f;
    // Nouvelle formule : nouveau brouillon (l'ancien est abandonné, ses envois effacés) et les
    // fichiers déjà ajoutés recommencent sous la nouvelle formule.
    void draft.abandon();
    renouveler();
  }
  /** Brouillon neuf pour la même composition : les fichiers de la liste repartent. */
  function renouveler() {
    draft = newDraft();
    if (shownPassword !== undefined) draft.password(shownPassword);
    draft.warm();
    if (draftUsed) draft.sync(lastList);
    removing = 0;
    uploadVersion++;
  }
  function newDraft(): Draft {
    const d = createDraft(typeof location === "undefined" ? "http://localhost" : location.origin, {
      solveCaptcha,
      auto: true,
      palier: limitesDe(formule).palier,
      jeton: jetonDe(formule),
      jetons: jetonsDe(formule),
      // Dernier verrou avant le chiffrement : seul un contenu déclaré prêt par le composeur
      // (nettoyé, ou « Envoyer tel quel » choisi) est chiffré (flows/clean-gate.ts, spec §35.2).
      prepare: gate,
      // Empreinte déjà calculée pour la ligne du fichier (flows/digest), écrite dans le manifeste.
      sha256: digestAsync,
      onChange: () => {
        if (d !== draft) return;
        uploadVersion++;
        removing = d.removing;
      },
    });
    return d;
  }
  let draft: Draft = newDraft();
  let draftUsed = false;
  // Page d'envoi (« /send ») : défi anti-robot demandé dès l'arrivée (A6) ; le minimum de 3 s
  // du serveur s'écoule pendant que la personne choisit ses fichiers.
  $effect(() => {
    draft.warm();
  });
  // Mot de passe affiché par le composeur : K_mdp calculé pendant la composition (A5). Le
  // brouillon le reçoit de nouveau quand il est remplacé (liste vidée, envoi fini).
  // null : partage sans mot de passe (D42-28), rien à calculer.
  let shownPassword: string | null | undefined;
  function onpassword(pw: string | null) {
    shownPassword = pw;
    draft.password(pw);
  }
  function onitems(list: { id: string; data: Blob }[]) {
    lastList = list;
    if (list.length === 0 && draftUsed) {
      void draft.abandon();
      draft = newDraft();
      if (shownPassword !== undefined) draft.password(shownPassword);
      draft.warm();
      draftUsed = false;
      removing = 0;
      uploadVersion++;
      return;
    }
    if (list.length > 0) draftUsed = true;
    draft.sync(list);
  }

  // Démontage (autre route, démo « Ouvrir comme destinataire ») : plus d'envoi en cours. L'envoi
  // est annulé (le partage créé est détruit), la preuve de travail arrêtée, le brouillon abandonné
  // (une finalisation qui attend échoue aussitôt) et les secrets oubliés.
  $effect(() => () => {
    onbusy?.(false);
    onlock?.(false);
    stop();
    powAbort?.abort();
    disarm?.();
    void draft.abandon();
  });

  // Bouton Retour pendant l'envoi et sur « Lien prêt » : confirmation, sinon on reste.
  let disarm: (() => void) | undefined;
  /** « Lien prêt » : lien et mot de passe déjà copiés ou partagés, le Retour ne demande plus rien. */
  let readySecured = false;
  /** « Lien prêt » : la gestion du partage est gardée dans « Mes partages » (D42-30) ; sinon le lien de gestion est à copier aussi. */
  let readyManageKept = true;
  function guard() {
    disarm?.();
    readySecured = false;
    readyManageKept = true;
    disarm = leaveGuard?.arm({
      confirm: () => (view === "ready" ? readySecured || window.confirm(t(!readyManageKept ? "leave.ready.manage" : sender?.result?.password === null ? "leave.ready.link" : "leave.ready")) : window.confirm(t("leave.sending"))),
      onleave: () => {
        disarm = undefined;
        unloadArmed = false;
        stop();
        powAbort?.abort();
        const wasReady = view === "ready";
        if (scellement()) renouveler(); // l'ancien brouillon est clos par sa finalisation
        sender = null;
        sent = null;
        if (wasReady) composeKey++;
        setView("compose");
      },
    });
  }
  /**
   * Sortie sans « Nouveau partage » : l'envoi est annulé ; pendant la finalisation (plus annulable,
   * UI §9.4.5) ou la fermeture du sceau, le partage, dont personne n'aura vu le lien, est supprimé
   * dès qu'il existe. Après « Lien prêt », le partage reste (le lien a pu être copié).
   */
  let running: Promise<void> | undefined;
  const scellement = () => view === "sealing" && (sender?.phase === "finalize" || sender?.phase === "sealed");
  function stop() {
    const s = sender;
    if (!s) return;
    if (scellement() && running) {
      const d = draft;
      void running.then(() => {
        const r = s.result;
        s.forget();
        if (r) void destroyShare(r.manage, location.origin).catch(() => undefined);
        void d.abandon(); // finalisation échouée : ses envois sont effacés
      });
      return;
    }
    if (s.cancellable) s.cancel();
    s.forget();
  }
  function unguard() {
    const d = disarm;
    disarm = undefined;
    d?.();
  }

  const wake = typeof document === "undefined" ? undefined : createWakeLock();
  $effect(() => () => wake?.dispose());

  let unloadArmed = $state(false);
  $effect(() => {
    if (!unloadArmed) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  });

  /** Transition en cours : « Lien prêt » attend la fin de celle du scellement. Un petit envoi
   *  se scelle en moins de temps que l'animation ; la seconde transition coupait alors la
   *  première, d'où la saccade à l'ouverture (retour du 10 décembre). */
  let transition: Promise<void> = Promise.resolve();
  let vueDemandee = 0;

  function setView(v: View) {
    // Retour au composeur (annuler, modifier, nouvel envoi) : glissement inverse sur téléphone.
    // Une demande plus récente (annuler, nouvel envoi) l'emporte sur « Lien prêt » en attente.
    const n = ++vueDemandee;
    const go = () => (n === vueDemandee ? runTransition(() => flushSync(() => (view = v)), { back: v === "compose" }) : Promise.resolve());
    transition = (v === "ready" ? transition.then(go) : go()).catch(() => undefined);
    onbusy?.(v !== "compose");
    onlock?.(v === "sealing");
  }

  function start(state: SendState) {
    // Double envoi : un seul parcours à la fois. Le garde porte sur `sender` (posé tout de suite),
    // pas sur `view` : l'écran change après la transition de vue, plus tard sous WebKit, et un
    // second clic lançait alors une seconde finalisation (refusée, « transfert interrompu »).
    // `sender` repasse à null à chaque retour au composeur (exit, reset, forget).
    if (sender) return;
    note = "";
    const ids = state.ids;
    const d = draft;
    const s = createSender({
      createShare: (_origin, items, o) => d.finalize(items.map((item, k) => ({ id: ids[k]!, item })), o),
      solveCaptcha,
      wakeLock: wake,
      onBeforeUnload: (armed) => (unloadArmed = armed),
      onStep: (st) => announce(t(`seal.step.${st}`)),
      onAutoResume: () => announce(t("seal.autoresume")),
    });
    sender = s;
    sent = {
      names: state.items.map((i) => ({ name: i.name, category: categoryOf(i.kind, i.name, i.mime) })),
      bytes: state.items.reduce((n, i) => n + (i.data instanceof Blob ? i.data.size : i.data.byteLength), 0),
      ttlHours: state.ttlHours,
      maxOpens: state.maxOpens,
    };
    const opts: SendOpts = {
      origin: location.origin,
      base: import.meta.env.BASE_URL,
      ttlHours: state.ttlHours as TtlHours,
      maxOpens: state.maxOpens,
      password: state.password,
      rights: state.rights,
      keepTtlH: state.keepTtlH,
      ...(state.title === undefined ? {} : { title: state.title }),
    };
    guard();
    setView("sealing");
    running = s.start(state.items, opts);
  }

  function focusSend() {
    const b = document.querySelector<HTMLButtonElement>(".sendbar button.primary, .sendbar button:last-of-type");
    b?.focus();
  }

  async function exit(why: "cancelled" | "edit") {
    const s = sender;
    note = why === "cancelled" ? (s?.createdOnServer ? t("seal.cancelled.created") : t("seal.cancelled")) : "";
    powAbort?.abort();
    unguard();
    s?.forget();
    sender = null;
    sent = null;
    setView("compose");
    await tick();
    focusSend();
    if (note) announce(note);
  }

  function sealed() {
    unloadArmed = false;
    // Brouillon finalisé : le prochain envoi aura le sien (le composeur, remonté vide, redonne
    // son nouveau mot de passe).
    draft = newDraft();
    draftUsed = false;
    shownPassword = undefined;
    setView("ready");
  }

  /** Nouveau partage (Lien prêt ou après Supprimer) : composeur vide, plus aucune référence aux secrets. */
  function reset() {
    unguard();
    sender?.forget();
    sender = null;
    sent = null;
    composeKey++;
    setView("compose");
  }
  function forget() {
    unguard(); // partage supprimé : plus rien à perdre
    sender?.forget();
    sender = null;
  }

  // pagehide pendant l'envoi : abort (le partage créé est détruit en keepalive), arrêt du Worker.
  function onPageHide(e: PageTransitionEvent) {
    sender?.cancel();
    powAbort?.abort();
    // Page gardée en cache (bfcache) : elle peut revenir ; sinon le brouillon est détruit.
    // K_mdp calculé d'avance : effacé dans les deux cas (recalculé au retour de la page).
    if (!e.persisted) void draft.abandon();
    else draft.password("");
  }
  function onPageShow(e: PageTransitionEvent) {
    if (e.persisted && shownPassword !== undefined) draft.password(shownPassword);
  }
  function onOffline() {
    sender?.markOffline();
  }

  const lang = $derived(getLang());
  // Titre de l'onglet (scan UX B9) ; pendant le scellement, Sealing.svelte le tient.
  $effect(() => {
    void lang;
    if (view === "compose") setScreenTitle("home");
    else if (view === "ready") setScreenTitle("ready");
  });
  const summary = $derived(sent ? t("seal.summary", { n: sent.names.length, size: formatBytes(sent.bytes, lang) }) : "");
</script>

<svelte:window onpagehide={onPageHide} onpageshow={onPageShow} onoffline={onOffline} />

<!-- Inerte dès l'appui sur Envoyer : la transition de vue arrive plus tard. -->
<div class="compose-host" hidden={view !== "compose"} inert={view !== "compose" || sender !== null}>
  {#if note && view === "compose"}
    <div class="note"><Banner kind="info" action={{ label: t("common.close"), onpress: () => {
          note = "";
        } }}>{note}</Banner></div>
  {/if}
  {#if cleDifferente && view === "compose"}
    <div class="note" data-cle-differente><Banner kind="danger">{t("offers.keys.mismatch")}</Banner></div>
  {/if}
  {#key composeKey}
    <Compose
      active={view === "compose"}
      onsend={start}
      {onitems}
      {onpassword}
      {onformule}
      {formules}
      {jetonsRestants}
      uploadOf={(id) => draft.status(id)}
      dayOf={() => draft.day()}
      {uploadVersion}
      onretry={(id) => draft.retry(id)}
      {removing}
    />
  {/key}
</div>

{#if view === "sealing" && sender && sent}
  <Sealing {sender} items={sent.names} bytes={sent.bytes} onsealed={sealed} onexit={exit} />
{:else if view === "ready" && sent}
  <Ready
    result={sender?.result ?? null}
    {summary}
    ttlHours={sent.ttlHours}
    maxOpens={sent.maxOpens}
    itemsCount={sent.names.length}
    sizeBytes={sent.bytes}
    onmanagekept={(k) => (readyManageKept = k)}
    ondone={reset}
    onsecured={() => (readySecured = true)}
    onforget={forget}
    onnew={reset}
  />
{/if}

<style>
  .compose-host[hidden] {
    display: none;
  }
  .note {
    width: min(100% - 2 * var(--sp-4), 1120px);
    margin: var(--sp-4) auto 0;
  }
</style>
