<script lang="ts">
  // Bouton micro du salon, façon messagerie (demande du 4 décembre, point 21 ; règles du geste :
  // salon/micro.ts). Maintenir pour enregistrer, relâcher pour envoyer, glisser vers la gauche
  // pour annuler ; toucher une fois, cliquer ou Entrée / Espace : enregistrement verrouillé, avec
  // « Supprimer » et « Envoyer » ; Échap annule. Pendant l'enregistrement, la ligne de saisie
  // devient l'enregistreur : point rouge, durée qui défile, onde du niveau du micro en direct.
  // Durée maximale : 10 min (SALON_VOCAL_MAX_S, limits.ts, spec §39.5) ; formats (capture.ts), tout en mémoire, nom du navigateur et dates
  // effacés (strip-capture.ts ; sinon « Garder tel quel » ou annuler, rien ne part en silence),
  // micro éteint à l'envoi, à l'annulation, à la limite, en arrière-plan et quand la page se ferme.
  // Le parent pose `position: relative` sur la ligne de saisie : le panneau la recouvre.
  import { tick } from "svelte";
  import { t } from "../../i18n/i18n.svelte";
  import { announce } from "../../ui/announce";
  import { CaptureFailure, clock, openStream, pickMime, stopStream, type CaptureError } from "../../media/capture";
  import { SALON_VOCAL_MAX_S } from "../../limits";
  import { startVoice, WAVE_BARS, type VoiceRecording } from "../../media/recorder";
  import { stripCaptureMeta } from "../../media/strip-capture";
  import { reducedMotion } from "../../ui/motion";
  import { auRelacher, clicFantome, palierAnnonce, partGlisse } from "../../salon/micro";
  import { ChevronLeft, Mic, Pause, Send, Trash2, X } from "../../ui/Icon";

  export type Voice = { blob: Blob; mime: string; ext: string; stripped: boolean; peaks: number[]; ms: number };
  /** `onenregistre` : appelé toutes les 3 s pendant l'enregistrement (« enregistre un vocal… »
   *  chez les autres membres, lot 4). */
  type Props = { disabled?: boolean; title?: string; ondone: (v: Voice) => void; onenregistre?: () => void };
  let { disabled = false, title, ondone, onenregistre }: Props = $props();

  /** repos ; ouverture du micro ; enregistre ; pause ; fin (nettoyage) ; arrete (limite ou arrière-plan : voix gardée, micro éteint) ; douteux (non nettoyé) ; erreur. */
  type Phase = "repos" | "ouverture" | "enregistre" | "pause" | "fin" | "arrete" | "douteux" | "erreur";
  const BARRES = 48;
  const PAS_MS = 80;
  const CALME = Array.from({ length: BARRES }, () => 0.08);

  let phase = $state<Phase>("repos");
  /** maintien : le doigt tient le bouton ; verrou : enregistrement libre, boutons Supprimer / Envoyer. */
  let mode = $state<"maintien" | "verrou">("verrou");
  let duree = $state(0);
  let niveaux = $state<number[]>(CALME);
  let glisse = $state(0); // 0 à 1 : part du glisser d'annulation
  let dx = $state(0);
  let limite = $state(false);
  let erreur = $state<CaptureError | null>(null);

  let bouton: HTMLButtonElement | undefined = $state();
  let panneau: HTMLDivElement | undefined = $state();
  let envoi: HTMLButtonElement | undefined = $state();
  let rec: VoiceRecording | null = null;
  let choisi: { mime: string; ext: string } | null = null;
  let resultat: Voice | null = null;
  let minuteur: ReturnType<typeof setInterval> | undefined;
  let gen = 0;
  let appui = false; // doigt ou bouton de souris encore baissé
  let appuiDepuis = 0;
  let relache = -Infinity; // heure du dernier relâchement (clic fantôme du toucher)
  let x0 = 0;
  let largeur = 0;
  let annonces = 0;
  const maxMs = SALON_VOCAL_MAX_S * 1000;

  const actif = $derived(phase !== "repos");
  $effect(() => {
    if (phase !== "enregistre" || !onenregistre) return;
    onenregistre();
    const id = setInterval(() => onenregistre?.(), 3_000);
    return () => clearInterval(id);
  });
  /** Mouvement réduit : chrono seul, sans onde (I1). */
  let immobile = $state(reducedMotion());
  /** Pause et reprise seulement si le navigateur les connaît (MediaRecorder.pause). */
  const pausable = typeof MediaRecorder !== "undefined" && typeof MediaRecorder.prototype?.pause === "function";
  function basculerPause(): void {
    if (!rec) return;
    if (phase === "enregistre") {
      rec.pause();
      phase = "pause";
      announce(t("salon.vocal.annonce.pause"));
    } else if (phase === "pause") {
      rec.resume();
      phase = "enregistre";
      announce(t("salon.vocal.annonce.reprise"));
    }
  }

  // --- Début -------------------------------------------------------------------------------------
  async function demarrer(m: "maintien" | "verrou") {
    if (disabled || phase !== "repos") return;
    const my = ++gen;
    mode = m;
    phase = "ouverture";
    erreur = null;
    limite = false;
    duree = 0;
    niveaux = CALME;
    annonces = 0;
    let flux: MediaStream;
    try {
      flux = await openStream(navigator.mediaDevices, "voice", "user");
    } catch (e) {
      if (my !== gen) return;
      echouer(e instanceof CaptureFailure ? e.kind : "inconnu");
      return;
    }
    if (my !== gen) return stopStream(flux); // annulé pendant l'ouverture
    const p = pickMime("voice", (x) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(x));
    if (!p) {
      stopStream(flux);
      echouer("indisponible");
      return;
    }
    // Relâché pendant l'ouverture (demande d'autorisation du navigateur) : verrouillé, jamais envoyé seul.
    if (!appui) mode = "verrou";
    choisi = p;
    let r: VoiceRecording;
    try {
      r = startVoice(flux, p, { maxMs, onlimit: () => ((limite = true), void arreter()) });
    } catch {
      stopStream(flux);
      echouer("indisponible");
      return;
    }
    rec = r;
    immobile = reducedMotion();
    minuteur = setInterval(() => {
      duree = r.elapsedMs();
      if (!immobile && r.state() === "recording") niveaux = [...niveaux.slice(1), Math.max(0.06, r.level())];
      const k = palierAnnonce(duree);
      if (k > annonces) {
        annonces = k;
        announce(t("salon.vocal.annonce.duree", { d: clock(duree) }));
      }
    }, PAS_MS);
    phase = "enregistre";
    announce(t(mode === "maintien" ? "salon.vocal.annonce.maintien" : "salon.vocal.annonce.verrou"));
    if (mode === "verrou") await focusEnvoi();
  }

  function echouer(k: CaptureError) {
    erreur = k;
    phase = "erreur";
    appui = false;
    void tick().then(() => panneau?.querySelector<HTMLButtonElement>("button")?.focus());
  }

  async function focusEnvoi() {
    await tick();
    envoi?.focus();
  }

  // --- Fin ---------------------------------------------------------------------------------------
  /** Arrête la prise et garde la voix (micro éteint) ; rend null si rien n'était en cours. */
  async function terminer(): Promise<Voice | null> {
    if (resultat) return resultat;
    if (!rec || !choisi) return null;
    clearInterval(minuteur);
    const r = rec;
    const p = choisi;
    const my = gen;
    rec = null;
    duree = r.elapsedMs();
    phase = "fin";
    const brut = await r.stop(); // micro éteint ici
    const { blob, stripped } = await stripCaptureMeta(brut);
    if (my !== gen) return null; // annulé entre-temps
    resultat = {
      blob,
      mime: p.mime.split(";")[0]!,
      ext: p.ext,
      stripped,
      peaks: r.wave(WAVE_BARS) ?? new Array<number>(WAVE_BARS).fill(0.06),
      ms: duree,
    };
    return resultat;
  }

  /** Limite atteinte ou page en arrière-plan : la voix est gardée, on attend Envoyer ou Supprimer. */
  async function arreter() {
    const v = await terminer();
    if (!v) return;
    phase = "arrete";
    announce(limite ? t("cap.limit") : t("salon.vocal.arrete"));
    if (mode === "verrou") await focusEnvoi();
  }

  async function envoyer(telQuel = false) {
    if (phase === "ouverture") return annuler(); // rien d'enregistré
    // Mesuré avant l'arrêt : « Envoyer », désactivé pendant le nettoyage, perd alors le focus.
    const avaitFocus = (panneau?.contains(document.activeElement) ?? false) || document.activeElement === bouton;
    const v = await terminer();
    if (!v) return;
    if (!v.stripped && !telQuel) {
      // Nettoyage impossible : on le dit et on demande (spec §35.3, audit F7).
      mode = "verrou";
      phase = "douteux";
      await tick();
      panneau?.querySelector<HTMLButtonElement>("[data-tel-quel]")?.focus();
      return;
    }
    remettre();
    ondone(v);
    announce(t("salon.vocal.annonce.envoye", { d: clock(v.ms) }));
    if (avaitFocus) await rendreFocus();
  }

  async function annuler() {
    const avaitFocus = panneau?.contains(document.activeElement) || document.activeElement === bouton;
    const etait = phase;
    remettre();
    if (etait !== "erreur") announce(t("salon.vocal.annonce.annule"));
    if (avaitFocus) await rendreFocus();
  }

  async function rendreFocus() {
    await tick();
    bouton?.focus();
  }

  /** Retour au repos : prise abandonnée, micro éteint, rien gardé. */
  function remettre() {
    gen++;
    clearInterval(minuteur);
    rec?.cancel();
    rec = null;
    choisi = null;
    resultat = null;
    appui = false;
    phase = "repos";
    duree = 0;
    niveaux = CALME;
    glisse = 0;
    dx = 0;
    limite = false;
    erreur = null;
  }
  $effect(() => () => remettre());

  // --- Gestes ------------------------------------------------------------------------------------
  function baisse(e: PointerEvent) {
    if (disabled || !e.isPrimary || e.button !== 0 || phase !== "repos") return;
    e.preventDefault(); // ni sélection de texte, ni menu du long appui
    try {
      bouton?.setPointerCapture(e.pointerId);
    } catch {
      /* pointeur déjà relâché */
    }
    appui = true;
    appuiDepuis = performance.now();
    x0 = e.clientX;
    largeur = bouton?.parentElement?.getBoundingClientRect().width ?? 320;
    void demarrer("maintien");
  }

  function bouge(e: PointerEvent) {
    if (!appui || mode !== "maintien" || !e.isPrimary) return;
    dx = Math.min(0, e.clientX - x0);
    glisse = partGlisse(dx, largeur);
    if (glisse >= 1) void annuler();
  }

  function releve(e: PointerEvent) {
    if (!appui || !e.isPrimary) return;
    appui = false;
    relache = performance.now();
    dx = 0;
    glisse = 0;
    if (phase === "repos" || phase === "erreur" || phase === "douteux") return;
    const voix = phase === "enregistre" || phase === "arrete" ? (rec?.elapsedMs() ?? resultat?.ms ?? null) : null;
    if (mode === "maintien" && auRelacher(performance.now() - appuiDepuis, voix) === "envoyer") {
      void envoyer();
      return;
    }
    mode = "verrou";
    if (phase === "enregistre" || phase === "arrete") {
      announce(t("salon.vocal.annonce.verrou"));
      void focusEnvoi();
    }
  }

  /** Geste interrompu par le système (appel, défilement…) : verrouillé, rien ne part, rien n'est perdu. */
  function interrompu(e: PointerEvent) {
    if (!appui || !e.isPrimary) return;
    appui = false;
    relache = performance.now();
    dx = 0;
    glisse = 0;
    if (phase !== "repos") mode = "verrou";
    if (phase === "enregistre" || phase === "arrete") void focusEnvoi();
  }

  /** Clavier (Entrée, Espace) et technologies d'assistance : un « clic » sans pointeur. */
  function clic(e: MouseEvent) {
    if (e.detail !== 0) return; // déjà traité par les événements de pointeur
    void demarrer("verrou");
  }

  /** Le clic qui suit un toucher tombe sur le panneau qui vient de s'ouvrir sous le doigt : ignoré. */
  function filtre(e: MouseEvent) {
    if (!clicFantome(performance.now() - relache, e.detail)) return;
    e.preventDefault();
    e.stopPropagation();
  }

  function touche(e: KeyboardEvent) {
    if (e.key === "Escape" && actif) {
      e.preventDefault();
      e.stopPropagation();
      void annuler();
    }
  }

  // Arrière-plan : ce qui est enregistré est gardé, le micro s'éteint ; ouverture en cours : abandon.
  function visibilite() {
    if (document.visibilityState !== "hidden") return;
    if (phase === "enregistre" || phase === "pause") {
      mode = "verrou";
      appui = false;
      void arreter();
    } else if (phase === "ouverture") remettre();
  }

  const texteErreur = $derived(
    erreur === "refuse"
      ? t("voice.err.refuse")
      : erreur === "absent"
        ? t("voice.err.absent")
        : erreur === "occupe"
          ? t("cap.err.occupe")
          : erreur === "indisponible"
            ? t("voice.err.indisponible")
            : t("cap.err.misc"),
  );
</script>

<svelte:document onvisibilitychange={visibilite} />
<svelte:window onpagehide={remettre} onkeydown={touche} />

<button
  bind:this={bouton}
  type="button"
  class={["rond", "micro", { tenu: actif && mode === "maintien" && phase !== "erreur", cache: actif && (mode === "verrou" || phase === "erreur" || phase === "douteux") }]}
  style:--niveau={phase === "enregistre" && mode === "maintien" ? (niveaux.at(-1) ?? 0) : 0}
  aria-label={t("salon.piece.vocal")}
  aria-describedby="salon-micro-aide"
  {disabled}
  {title}
  data-micro={actif ? mode : "repos"}
  onpointerdown={baisse}
  onpointermove={bouge}
  onpointerup={releve}
  onpointercancel={interrompu}
  onclick={clic}
  oncontextmenu={(e) => e.preventDefault()}
><Mic size={22} aria-hidden="true" /></button>
<span id="salon-micro-aide" class="sr-only">{t("salon.vocal.aide")}</span>

{#if actif}
  <div
    bind:this={panneau}
    class={["enreg", mode, phase]}
    role="group"
    aria-label={t("salon.vocal.titre")}
    data-enregistreur={phase}
    style:--glisse={glisse}
    onclickcapture={filtre}
  >
    {#if phase === "erreur"}
      <div class="message" role="alert">
        <p>{texteErreur}</p>
        {#if erreur === "refuse"}<p class="comment">{t("voice.err.refuse.how")}</p>{/if}
      </div>
      <button type="button" class="rond fermer" aria-label={t("common.close")} onclick={() => void annuler()}><X size={20} aria-hidden="true" /></button>
    {:else if phase === "douteux"}
      <div class="message" role="alert"><p>{t("cap.unclean")}</p></div>
      <div class="choix">
        <button type="button" class="pilule" onclick={() => void annuler()}>{t("common.cancel")}</button>
        <button type="button" class="pilule plein" data-tel-quel onclick={() => void envoyer(true)}>{t("cap.keepAsIs")}</button>
      </div>
    {:else if mode === "verrou"}
      <!-- Verrouillé (I1 du 9 décembre) : la pilule chrono et onde EN DIRECT (mouvement réduit :
           chrono seul), puis en dessous Supprimer (rond, rouge), Pause / Reprendre (si le
           navigateur sait mettre en pause) et Envoyer (rond, couleur d'accent). -->
      <div class="direct pilule-direct">
        <span class={["point", { fige: phase !== "enregistre" }]} aria-hidden="true"></span>
        <span class="duree num" role="timer" aria-label={t("salon.vocal.duree", { d: clock(duree) })} data-duree>{clock(duree)}</span>
        {#if !immobile}
          <span class={["onde", { fige: phase !== "enregistre" }]} aria-hidden="true" data-onde>
            {#each niveaux as h, i (i)}<span class="b" style:--h={h}></span>{/each}
          </span>
        {/if}
      </div>
      {#if phase === "arrete"}
        <p class="sr-only" role="status">{limite ? t("cap.limit") : t("salon.vocal.arrete")}</p>
      {/if}
      <div class="commandes">
        <button type="button" class="rond supprimer" aria-label={t("salon.vocal.supprimer")} onclick={() => void annuler()} data-vocal-supprimer><Trash2 size={20} aria-hidden="true" /></button>
        {#if pausable && (phase === "enregistre" || phase === "pause")}
          <button type="button" class="rond pause" aria-label={t(phase === "pause" ? "salon.vocal.reprendre" : "salon.vocal.pauser")} aria-pressed={phase === "pause"} onclick={basculerPause} data-vocal-pause>{#if phase === "pause"}<Mic size={20} aria-hidden="true" />{:else}<Pause size={20} aria-hidden="true" />{/if}</button>
        {/if}
        <button bind:this={envoi} type="button" class="rond envoyer" aria-label={t("salon.vocal.envoyer")} disabled={phase === "ouverture" || phase === "fin"} onclick={() => void envoyer()}><Send size={20} strokeWidth={2} aria-hidden="true" /></button>
      </div>
    {:else}
      <div class="direct">
        <span class={["point", { fige: phase !== "enregistre" }]} aria-hidden="true"></span>
        <span class="duree num" role="timer" aria-label={t("salon.vocal.duree", { d: clock(duree) })} data-duree>{clock(duree)}</span>
        {#if phase !== "arrete"}
          <span class="glisser" aria-hidden="true"><span class="invite" style:translate={`${dx * 0.6}px 0`}><ChevronLeft size={16} strokeWidth={2} />{t("salon.vocal.glisser")}</span></span>
        {:else if !immobile}
          <span class={["onde", { fige: true }]} aria-hidden="true" data-onde>
            {#each niveaux as h, i (i)}<span class="b" style:--h={h}></span>{/each}
          </span>
        {/if}
      </div>
      {#if phase !== "arrete" && !immobile}
        <span class="onde courte" aria-hidden="true" data-onde>
          {#each niveaux.slice(-12) as h, i (i)}<span class="b" style:--h={h}></span>{/each}
        </span>
      {/if}
      {#if phase === "arrete"}
        <p class="sr-only" role="status">{limite ? t("cap.limit") : t("salon.vocal.arrete")}</p>
      {/if}
    {/if}
  </div>
{/if}

<style>
  /* Bouton micro : mêmes dimensions que les autres boutons ronds de la saisie. */
  .rond {
    display: inline-grid;
    place-items: center;
    flex: none;
    width: 44px;
    height: 44px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    transition:
      background-color var(--dur-fast) var(--ease-out),
      transform var(--dur-press) var(--ease-out);
  }
  .micro {
    position: relative;
    z-index: 2;
    /* Même rond que « + » de la saisie (refonte du 13 décembre). */
    background: var(--surface-1);
    color: var(--text-2);
    box-shadow:
      inset 0 0 0 1px var(--hair-2),
      0 6px 20px -10px rgb(var(--shadow-rgb) / 0.22);
    /* Le doigt glisse sur le bouton sans faire défiler la page ni sélectionner. */
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
  }
  .micro:disabled {
    cursor: not-allowed;
    opacity: 0.45;
  }
  @media (hover: hover) {
    .micro:not(:disabled, .tenu):hover {
      background: rgb(var(--fg-rgb) / 0.06);
      color: var(--text);
    }
  }
  /* Maintenu : le bouton grossit, rouge, avec un halo qui suit la voix. */
  .micro.tenu {
    background: var(--danger);
    color: var(--bg-deep);
    transform: scale(1.18);
    box-shadow: 0 0 0 calc(4px + var(--niveau, 0) * 12px) color-mix(in srgb, var(--danger) 22%, transparent);
    transition:
      transform var(--dur-fast) var(--ease-out),
      box-shadow 90ms linear;
  }
  .micro.cache {
    visibility: hidden;
  }

  /* Panneau : recouvre la ligne de saisie (le parent la met en position relative). */
  .enreg {
    position: absolute;
    inset-block-end: 0;
    inset-inline: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    min-height: 44px;
    box-sizing: border-box;
    border-radius: 22px;
    background: var(--surface-3);
    box-shadow: inset 0 0 0 1px var(--hair-2);
    animation: entre var(--dur-fast) var(--ease-out);
  }
  /* Maintien : le bouton micro reste visible à droite, sous le doigt. */
  .enreg.maintien:not(.erreur, .douteux) {
    inset-inline-end: 52px; /* largeur du bouton (44 px) et de l'écart de la ligne (8 px) */
    padding-inline-end: 12px;
  }
  /* Téléphone étroit : tout se resserre pour que l'invite à glisser tienne en entier, onde comprise. */
  @media (max-width: 420px) {
    .enreg.maintien {
      gap: 4px;
    }
    .maintien .direct {
      gap: 6px;
      padding-inline-start: 12px;
    }
    .maintien .duree {
      min-width: 2.6em;
    }
    .maintien .invite {
      font-size: 0.8125rem;
    }
    .onde.courte {
      width: 28px;
    }
    .onde.courte .b {
      width: 2px;
    }
  }
  .enreg.erreur,
  .enreg.douteux {
    flex-wrap: wrap;
    padding: 8px 6px 8px 16px;
  }
  @keyframes entre {
    from {
      opacity: 0;
      scale: 0.98;
    }
  }
  .direct {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 10px;
    padding-inline-start: 16px;
  }
  /* Verrouillé (I1) : le panneau remplace toute la zone de saisie, sur deux rangs : la pilule du
     chrono et de l'onde, puis les trois commandes (Supprimer, Pause, Envoyer). */
  .enreg.verrou:not(.erreur, .douteux) {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
    padding: 6px 0 0;
    border-radius: 0;
    background: var(--bg);
    box-shadow: none;
  }
  .pilule-direct {
    min-height: 44px;
    padding-inline: 16px;
    border-radius: 22px;
    background: var(--surface-3);
    box-shadow: inset 0 0 0 1px var(--hair-2);
  }
  .commandes {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-2);
  }
  .commandes .supprimer {
    background: color-mix(in srgb, var(--danger) 14%, transparent);
  }
  .pause {
    background: rgb(var(--fg-rgb) / 0.08);
    color: var(--text);
  }
  .pause[aria-pressed="true"] {
    color: var(--danger);
  }
  .point {
    flex: none;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--danger);
    animation: pouls 1.2s var(--ease-in-out) infinite;
  }
  .point.fige {
    animation: none;
    background: var(--text-3);
  }
  @keyframes pouls {
    50% {
      opacity: 0.3;
      transform: scale(0.7);
    }
  }
  .duree {
    flex: none;
    min-width: 3.2em;
    color: var(--text);
    font-size: var(--fs-body);
    font-variant-numeric: tabular-nums;
  }
  /* « ‹ Glisser vers la gauche pour annuler » : suit le doigt, s'efface en approchant du seuil. */
  .glisser {
    flex: 1;
    min-width: 0;
    display: flex;
    justify-content: center;
    overflow: hidden;
  }
  .invite {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    color: var(--text-2);
    font-size: var(--fs-small);
    white-space: nowrap;
    opacity: calc(1 - var(--glisse, 0) * 0.8);
    animation: invite 1.6s var(--ease-in-out) infinite;
  }
  @keyframes invite {
    50% {
      transform: translateX(-4px);
    }
  }
  /* Onde vivante : barres DOM (pas de <canvas>), hauteur par transform ; la plus récente à droite. */
  /* Barres de largeur fixe, serrées à droite : sur une ligne étroite, les plus anciennes sortent à gauche. */
  .onde {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 3px;
    height: 28px;
    overflow: hidden;
    mask-image: linear-gradient(to right, transparent, #000 24px);
  }
  .onde.courte {
    flex: none;
    width: 46px;
    gap: 1px;
    mask-image: none;
  }
  .b {
    flex: none;
    width: 3px;
    height: 100%;
    border-radius: var(--r-pill);
    background: var(--danger);
    transform: scaleY(var(--h));
    transition: transform 90ms var(--ease-out);
  }
  .onde.fige .b {
    background: var(--text-3);
  }
  .supprimer {
    background: transparent;
    color: var(--danger);
  }
  .envoyer {
    background: var(--accent);
    color: var(--on-accent);
  }
  .envoyer :global(svg) {
    translate: -1px 1px;
  }
  .envoyer:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .fermer {
    margin-inline-start: auto;
    background: transparent;
    color: var(--text-2);
  }
  @media (hover: hover) {
    .supprimer:hover,
    .fermer:hover {
      background: rgb(var(--fg-rgb) / 0.06);
    }
    .envoyer:not(:disabled):hover {
      background: var(--accent-hover);
    }
  }
  .rond:focus-visible,
  .pilule:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  .message {
    flex: 1 1 12rem;
    min-width: 0;
  }
  .message p {
    margin: 0;
    color: var(--text);
    font-size: var(--fs-small);
    line-height: 1.4;
  }
  .message .comment {
    margin-top: 2px;
    color: var(--text-2);
  }
  .choix {
    display: flex;
    gap: var(--sp-2);
    margin-inline-start: auto;
  }
  .pilule {
    min-height: 40px;
    padding: 0 16px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    box-shadow: inset 0 0 0 1px var(--hair-2);
    color: var(--text);
    font: inherit;
    font-size: var(--fs-small);
    font-weight: 560;
    cursor: pointer;
  }
  .pilule.plein {
    background: var(--accent);
    box-shadow: none;
    color: var(--on-accent);
  }
  @media (prefers-reduced-motion: reduce) {
    .enreg,
    .point,
    .invite {
      animation: none;
    }
    .b {
      transition: none;
    }
    .micro.tenu {
      transform: none;
    }
  }
  @media (forced-colors: active) {
    .point,
    .b {
      background: CanvasText;
    }
    .enreg {
      border: 1px solid CanvasText;
    }
  }
</style>
