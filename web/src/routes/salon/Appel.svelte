<script lang="ts">
  // Appel audio ou vidéo du salon (conception des appels ; logique : salon/appel.ts).
  // Bandeau « Appel en cours » pour qui n'y est pas ; dans l'appel, un écran d'appel plein écran
  // (D42-66) : participants, durée, temps restant d'un appel gratuit (barre qui se vide), micro,
  // caméra, sortie audio (quand le navigateur sait la choisir), raccrocher ; « Réduire » rend la
  // conversation et garde un bandeau d'appel. Chaque <video> distant porte aussi le son : les
  // tuiles restent montées quand l'écran est réduit. Après un appel gratuit, le décompte de
  // l'attente (30 min, serveur) est dit sous l'en-tête.
  import { t } from "../../i18n/i18n.svelte";
  import { href } from "../../app/router.svelte";
  import * as S from "../../salon/salon.svelte";
  import { APPEL_MAX } from "../../salon/appel";
  import { ecouterParole } from "../../salon/parole";
  import Button from "../../ui/Button.svelte";
  import IconButton from "../../ui/IconButton.svelte";
  import { Mic, MicOff, Video, VideoOff, PhoneOff, SwitchCamera, Volume, Users, ChevronDown } from "../../ui/Icon";

  const vue = S.vue;
  const conv = S.conversation()!;
  const etat = $derived((void vue.rev, S.appel()?.etat ?? "aucun"));
  const participants = $derived((void vue.rev, S.appel()?.participants ?? []));
  const erreur = $derived((void vue.rev, S.appel()?.erreur ?? null));
  const finProche = $derived((void vue.rev, S.appel()?.finProche ?? false));
  const micro = $derived((void vue.rev, S.appel()?.micro ?? true));
  const camera = $derived((void vue.rev, S.appel()?.camera ?? false));
  const local = $derived((void vue.rev, S.appel()?.local ?? null));
  const face = $derived((void vue.rev, S.appel()?.face ?? "user"));

  // Horloge de l'écran (une fois par seconde) : durée, temps restant, décompte de l'attente.
  let tic = $state(0);
  $effect(() => {
    const id = setInterval(() => tic++, 1000);
    return () => clearInterval(id);
  });
  const temps = $derived((void vue.rev, void tic, S.appel()?.temps() ?? { duree: null, reste: null, attente: 0 }));
  // Avec un pass Plus ou Pro sur l'appareil, l'attente des appels gratuits ne s'applique pas.
  const attente = $derived(vue.offreAppel ? 0 : temps.attente);

  /** « 1:05 », « 12:40 », « 1:02:09 ». */
  function horloge(s: number): string {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const x = String(s % 60).padStart(2, "0");
    return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${x}` : `${m}:${x}`;
  }
  // Barre de l'appel gratuit : part restante des 2 minutes.
  const part = $derived(temps.reste === null ? 1 : Math.max(0, Math.min(1, temps.reste / 120)));

  /** Écran réduit : la conversation reprend la place, un bandeau garde l'appel. */
  let reduit = $state(false);
  $effect(() => {
    if (etat !== "dans") reduit = false;
  });
  // Plein écran : la page dessous ne défile plus ; Échap réduit.
  $effect(() => {
    if (etat !== "dans" || reduit) return;
    const avant = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    // Le salon (position fixe, z-index propre) passe au-dessus de la barre du site.
    document.documentElement.classList.add("appel-plein");
    const touche = (e: KeyboardEvent) => {
      if (e.key === "Escape") reduit = true;
    };
    addEventListener("keydown", touche);
    return () => {
      document.documentElement.style.overflow = avant;
      document.documentElement.classList.remove("appel-plein");
      removeEventListener("keydown", touche);
    };
  });

  /** Plusieurs caméras (téléphone) : bouton pour passer de l'une à l'autre. Lu une fois la caméra autorisée. */
  let deuxCameras = $state(false);
  $effect(() => {
    if (!camera || deuxCameras) return;
    void navigator.mediaDevices
      ?.enumerateDevices?.()
      .then((l) => (deuxCameras = l.filter((d) => d.kind === "videoinput").length > 1))
      .catch(() => {});
  });

  // Sortie audio (haut-parleur, casque…) : seulement où le navigateur sait la choisir
  // (setSinkId : pas sur iPhone ni dans Safari, où le bouton n'apparaît pas) et s'il y en a plusieurs.
  const peutSortie = typeof HTMLMediaElement !== "undefined" && "setSinkId" in HTMLMediaElement.prototype;
  let sorties = $state<{ id: string; nom: string }[]>([]);
  let sortie = $state(0);
  $effect(() => {
    if (etat !== "dans" || !peutSortie) return;
    void navigator.mediaDevices
      ?.enumerateDevices?.()
      .then((l) => {
        const vus = new Set<string>();
        sorties = l
          .filter((d) => d.kind === "audiooutput" && d.deviceId !== "communications")
          .filter((d) => (vus.has(d.groupId) && d.deviceId !== "default" ? false : (vus.add(d.groupId), true)))
          .map((d, i) => ({ id: d.deviceId, nom: d.label || t("salon.appel.sortie.n", { n: i + 1 }) }));
        sortie = 0;
      })
      .catch(() => {});
  });
  let ecran = $state<HTMLElement | null>(null);
  function poserSortie(v: HTMLMediaElement): void {
    const id = sorties[sortie]?.id;
    if (!peutSortie || id === undefined) return;
    void (v as HTMLMediaElement & { setSinkId(id: string): Promise<void> }).setSinkId(id).catch(() => {});
  }
  function changerSortie(): void {
    if (sorties.length < 2) return;
    sortie = (sortie + 1) % sorties.length;
    for (const v of ecran?.querySelectorAll("video") ?? []) poserSortie(v);
  }

  // Écran gardé allumé pendant l'appel (repris au retour sur l'onglet, que le navigateur le relâche).
  $effect(() => {
    if (etat !== "dans" || !("wakeLock" in navigator)) return;
    let verrou: WakeLockSentinel | null = null;
    let fini = false;
    const prendre = () => {
      if (fini || document.visibilityState !== "visible") return;
      void navigator.wakeLock
        .request("screen")
        .then((v) => (fini ? void v.release() : (verrou = v)))
        .catch(() => {});
    };
    prendre();
    document.addEventListener("visibilitychange", prendre);
    return () => {
      fini = true;
      document.removeEventListener("visibilitychange", prendre);
      void verrou?.release().catch(() => {});
    };
  });

  /** Allume la tuile (attribut data-parle) tant que son flux porte une voix. */
  function parole(node: HTMLElement, f: MediaStream | null) {
    let arret = () => {};
    const suivre = (x: MediaStream | null) => {
      arret();
      node.removeAttribute("data-parle");
      arret = x ? ecouterParole(x, (oui) => node.toggleAttribute("data-parle", oui)) : () => {};
    };
    suivre(f);
    return {
      update: suivre,
      destroy: () => arret(),
    };
  }

  function nom(s: number): string {
    const n = conv.nom(s);
    return n.pseudo ?? t("salon.room.participant", { n: n.numero });
  }
  const initiale = (s: string) => [...s.trim()][0]?.toLocaleUpperCase() ?? "";

  /** Branche un flux sur un élément <video> (srcObject n'est pas un attribut). */
  function flux(node: HTMLVideoElement, f: MediaStream | null) {
    const poser = (x: MediaStream | null) => {
      if (node.srcObject !== x) node.srcObject = x;
      if (x) void node.play().catch(() => {});
    };
    poserSortie(node);
    poser(f);
    return {
      update: poser,
      destroy() {
        node.srcObject = null;
      },
    };
  }
</script>

{#if erreur === "gratuit" || (attente > 0 && etat !== "dans")}
  <!-- Fin d'un appel gratuit, puis l'attente avant le suivant (décompte du serveur). Les offres
       s'ouvrent dans un autre onglet, pour que le salon reste ouvert dans celui-ci. -->
  <p class="appel-err attente" role="status" id="appel-attente" data-appel-attente>
    <span>
      {#if erreur === "gratuit"}{t("salon.appel.err.gratuit")}{/if}
      {#if attente > 0}{t("salon.appel.attente", { duree: horloge(attente) })}{/if}
      {t("salon.appel.illimite")}
    </span>
    <a href={href("/pricing")} target="_blank" rel="noopener noreferrer">{t("salon.appel.offres")}</a>
  </p>
{:else if erreur && erreur !== "attente"}
  <p class="appel-err" role="alert">{t(`salon.appel.err.${erreur}`, { n: APPEL_MAX })}</p>
{/if}
{#if etat === "sonne"}
  <div class="appel-bandeau" role="status" data-appel="sonne">
    <span>{t("salon.appel.encours", { n: participants.length })}</span>
    <span class="actions">
      <Button variant="secondary" dense disabled={attente > 0} onpress={() => void S.appel()?.rejoindre(false)}>{t("salon.appel.rejoindre")}</Button>
      <Button variant="secondary" dense disabled={attente > 0} onpress={() => void S.appel()?.rejoindre(true)}>{t("salon.appel.rejoindre.video")}</Button>
    </span>
  </div>
{:else if etat === "entree"}
  <p class="appel-bandeau" role="status" data-appel="entree">{t("salon.appel.entree")}</p>
{:else if etat === "dans"}
  <section class={["ecran", { reduit }]} aria-label={t("salon.appel.titre")} data-appel="dans" bind:this={ecran}>
    {#if temps.reste !== null}
      <div class={["jauge", { fin: temps.reste <= 15 }]} aria-hidden="true"><span style:transform={`scaleX(${part})`}></span></div>
    {/if}
    <header class="haut">
      <p class="infos">
        <span class="nb" data-appel-nb><Users size={16} aria-hidden="true" />{t("salon.appel.participants", { n: participants.length + 1 })}</span>
        {#if temps.duree !== null}<span class="duree" data-appel-duree><span class="sr-only">{t("salon.appel.duree")} </span>{horloge(temps.duree)}</span>{/if}
        {#if temps.reste !== null}
          <span class={["gratuit", { fin: temps.reste <= 15 }]} data-appel-reste>{t("salon.appel.gratuit.reste", { duree: horloge(temps.reste) })}</span>
        {/if}
      </p>
      {#if reduit}
        <span class="actions">
          <Button variant="secondary" dense onpress={() => {
              reduit = false;
            }}>{t("salon.appel.agrandir")}</Button>
          <IconButton label={t("salon.appel.raccrocher")} variant="danger" onpress={() => S.appel()?.quitter()}><PhoneOff size={20} /></IconButton>
        </span>
      {:else}
        <IconButton label={t("salon.appel.reduire")} variant="secondary" onpress={() => {
            reduit = true;
          }}><ChevronDown size={20} /></IconButton>
      {/if}
    </header>
    {#if finProche}
      <p class="avis" role="status" data-appel-fin>{t("salon.appel.fin.proche")}</p>
    {/if}
    <ul class="tuiles" data-n={participants.length + 1}>
      <li class="tuile moi" use:parole={micro ? local : null}>
        {#if camera && local}
          <video use:flux={local} muted playsinline autoplay class:miroir={face === "user"} aria-hidden="true"></video>
        {:else}
          <span class="pastille" aria-hidden="true">{initiale(vue.monPseudo ?? "")}</span>
        {/if}
        <span class="nom">{vue.monPseudo} ({t("salon.room.you")}){#if !micro}<span class="muet"><MicOff size={14} /></span>{/if}</span>
      </li>
      {#each participants as p (p.siege)}
        <li class={["tuile", `c${conv.couleur(p.siege)}`]} data-siege={p.siege} data-lien={p.lien} use:parole={p.flux}>
          <!-- Toujours présent : il joue le son même quand la caméra est éteinte ou l'écran réduit. -->
          <video use:flux={p.flux} playsinline autoplay class:cache={!p.video} aria-hidden="true"></video>
          {#if !p.video}<span class="pastille" aria-hidden="true">{initiale(nom(p.siege))}</span>{/if}
          <span class="nom">{nom(p.siege)}{#if p.lien !== "lie"}<span class="lien"> · {t(p.lien === "coupe" ? "salon.appel.coupe" : "salon.appel.connexion")}</span>{/if}</span>
        </li>
      {/each}
    </ul>
    <!-- Seul dans l'appel : l'attente et le rappel de ce qui protège l'appel. -->
    {#if participants.length === 0}
      <div class="seul">
        <p role="status">{t("salon.appel.seul")}</p>
        <p class="note">{t("salon.appel.note")}</p>
      </div>
    {/if}
    <div class="commandes">
      <IconButton label={t(micro ? "salon.appel.micro.couper" : "salon.appel.micro.activer")} variant="secondary" aria-pressed={!micro} onpress={() => S.appel()?.basculerMicro()}>
        {#if micro}<Mic size={22} />{:else}<MicOff size={22} />{/if}
      </IconButton>
      <IconButton label={t(camera ? "salon.appel.camera.eteindre" : "salon.appel.camera.allumer")} variant="secondary" aria-pressed={camera} onpress={() => void S.appel()?.basculerCamera()}>
        {#if camera}<Video size={22} />{:else}<VideoOff size={22} />{/if}
      </IconButton>
      {#if camera && deuxCameras}
        <IconButton label={t("salon.appel.camera.retourner")} variant="secondary" onpress={() => void S.appel()?.retournerCamera()}>
          <SwitchCamera size={22} />
        </IconButton>
      {/if}
      {#if sorties.length > 1}
        <IconButton label={t("salon.appel.sortie", { nom: sorties[sortie]?.nom ?? "" })} variant="secondary" onpress={changerSortie} data-appel-sortie>
          <Volume size={22} />
        </IconButton>
      {/if}
      <IconButton label={t("salon.appel.raccrocher")} variant="danger" onpress={() => S.appel()?.quitter()}>
        <PhoneOff size={22} />
      </IconButton>
    </div>
  </section>
{/if}

<style>
  .appel-err,
  .appel-bandeau {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
    margin: 0;
    padding: 8px 16px;
    border-bottom: 1px solid var(--line);
    background: var(--surface-2);
    color: var(--text);
    font-size: var(--fs-small);
  }
  .appel-err {
    color: var(--danger);
  }
  /* Pas une panne : une explication, au ton du texte ; le décompte en chiffres réguliers. */
  .appel-err.attente {
    justify-content: flex-start;
    color: var(--text);
    font-variant-numeric: tabular-nums;
  }
  .attente a {
    color: inherit;
    text-decoration: underline;
    text-decoration-thickness: 1px;
    text-underline-offset: 3px;
  }
  .actions {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  /* Reste visible sous la barre du site pendant qu'on lit ou écrit dans la conversation. */
  .appel-bandeau,
  .ecran.reduit {
    position: sticky;
    top: 64px; /* hauteur de la barre du site (AppShell .bar) */
    z-index: 2;
  }
  @media (max-height: 500px) and (orientation: landscape) {
    .appel-bandeau,
    .ecran.reduit {
      top: 0;
    }
  }

  /* Écran d'appel : tout l'écran, au-dessus du site ; marges des encoches respectées. */
  .ecran {
    position: fixed;
    inset: 0;
    z-index: 50;
    display: grid;
    grid-template-rows: auto auto 1fr auto auto;
    gap: 12px;
    padding: max(12px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) max(16px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));
    background: var(--bg-deep);
    color: var(--text);
  }
  .jauge {
    position: absolute;
    inset: 0 0 auto;
    height: 3px;
    background: var(--hair);
  }
  .jauge span {
    display: block;
    height: 100%;
    background: var(--accent);
    transform-origin: left;
    transition: transform 1s linear;
  }
  .jauge.fin span {
    background: var(--warn);
  }
  .haut {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  .infos {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 14px;
    margin: 0;
    color: var(--text-2);
    font-size: var(--fs-small);
    font-variant-numeric: tabular-nums;
  }
  .nb {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .duree {
    color: var(--text);
    font-weight: 600;
  }
  .gratuit {
    padding: 2px 10px;
    border-radius: 999px;
    background: var(--surface-2);
    color: var(--text);
  }
  .gratuit.fin {
    background: var(--warn-tint);
    color: var(--warn);
  }
  .avis {
    margin: 0;
    padding: 8px 12px;
    border-radius: var(--r-md);
    background: var(--surface-2);
    font-size: var(--fs-small);
  }
  .tuiles {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
    grid-auto-rows: minmax(0, 1fr);
    align-content: center;
    gap: 10px;
    min-height: 0;
    margin: 0;
    padding: 0;
    list-style: none;
    overflow: auto;
  }
  /* Deux personnes sur un téléphone en hauteur : l'une au-dessus de l'autre, plein cadre. */
  @media (max-width: 599px) {
    .tuiles[data-n="2"] {
      grid-template-columns: 1fr;
    }
  }
  .tuile {
    position: relative;
    display: grid;
    place-items: center;
    min-height: 120px;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: 16px;
    background: var(--surface-1);
    transition:
      border-color 160ms ease,
      box-shadow 160ms ease;
  }
  .tuile[data-lien="lie"] {
    border-color: var(--line-strong);
  }
  /* Qui parle : liseré et halo menthe (mesure locale, salon/parole.ts). */
  .tuile:global([data-parle]) {
    border-color: var(--accent);
    box-shadow: 0 0 0 2px rgb(95 227 181 / 0.35);
  }
  @media (prefers-reduced-motion: reduce) {
    .tuile,
    .jauge span {
      transition: none;
    }
  }
  video {
    width: 100%;
    height: 100%;
    object-fit: cover;
    background: var(--bg-deep);
  }
  .moi video.miroir {
    transform: scaleX(-1);
  }
  /* Caméra éteinte : l'élément reste (il joue le son) mais ne montre rien. */
  video.cache {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
    pointer-events: none;
  }
  .pastille {
    display: grid;
    place-items: center;
    width: 72px;
    height: 72px;
    border-radius: 50%;
    background: var(--surface-3);
    color: var(--text);
    font-size: 1.75rem;
    font-weight: 600;
  }
  .nom {
    position: absolute;
    inset: auto 8px 8px 8px;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    width: fit-content;
    max-width: calc(100% - 16px);
    padding: 3px 10px;
    overflow: hidden;
    border-radius: var(--r-sm);
    background: var(--scrim);
    color: var(--text);
    font-size: var(--fs-micro);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .muet {
    display: inline-flex;
  }
  .seul {
    display: grid;
    gap: 4px;
    text-align: center;
  }
  .seul p {
    margin: 0;
    color: var(--text-2);
    font-size: var(--fs-small);
  }
  .seul .note {
    max-width: 46ch;
    margin-inline: auto;
    color: var(--text-3);
    font-size: var(--fs-micro);
  }
  /* Commandes : boutons ronds, raccrocher en rouge, au pouce en bas de l'écran. */
  .commandes {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 14px;
  }
  .commandes :global(.ib) {
    width: 56px;
    height: 56px;
    border-radius: 50%;
  }

  /* Écran réduit : un bandeau ; les tuiles restent montées (le son passe par elles) mais cachées. */
  .ecran.reduit {
    inset: auto;
    display: block;
    padding: 8px 16px;
    border-bottom: 1px solid var(--line);
    background: var(--surface-2);
  }
  .ecran.reduit .tuiles,
  .ecran.reduit .commandes,
  .ecran.reduit .seul,
  .ecran.reduit .avis {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    pointer-events: none;
  }
  .ecran.reduit .jauge {
    inset: auto 0 0;
  }
  @media (forced-colors: active) {
    .tuile,
    .jauge {
      border: 1px solid CanvasText;
    }
  }
</style>
