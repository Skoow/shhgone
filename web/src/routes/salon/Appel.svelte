<script lang="ts">
  // Appel audio ou vidéo du salon (conception des appels ; logique : salon/appel.ts).
  // On nous appelle (D42-67) : une carte au milieu du salon, qui appelle, décrocher (vert) ou
  // refuser (rouge). Bandeau « Appel en cours » pour qui n'y est pas ; dans l'appel, un écran
  // plein écran (D42-66) : participants au centre (photo du profil, halo de sa couleur quand il
  // parle), durée, temps restant d'un appel gratuit (barre qui se vide), gros boutons ronds :
  // micro, caméra, sortie du son (quand le navigateur sait la choisir), ajouter un participant,
  // raccrocher (rouge). « Réduire » rend la conversation et garde une barre avec les participants
  // en petit. Chaque <video> distant porte aussi le son : les tuiles restent montées en réduit.
  // Après un appel gratuit, le décompte de l'attente (30 min, serveur) est dit sous l'en-tête.
  import { t } from "../../i18n/i18n.svelte";
  import { href } from "../../app/router.svelte";
  import * as S from "../../salon/salon.svelte";
  import { APPEL_MAX, type Appele } from "../../salon/appel";
  import { ecouterParole } from "../../salon/parole";
  import Button from "../../ui/Button.svelte";
  import IconButton from "../../ui/IconButton.svelte";
  import Avatar from "./Avatar.svelte";
  import ChoixAppel from "./ChoixAppel.svelte";
  import { Mic, MicOff, Video, VideoOff, Phone, PhoneOff, SwitchCamera, Volume, Users, ChevronDown, UserPlus } from "../../ui/Icon";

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
  const sonnerie = $derived((void vue.rev, S.appel()?.sonnerie ?? null));
  const appeles = $derived((void vue.rev, [...(S.appel()?.appeles ?? new Map<number, Appele>())]));

  // Ajouter un participant : les autres membres en ligne qui ne sont pas dans l'appel.
  let ajout = $state(false);
  const candidats = $derived.by(() => {
    void vue.rev;
    const dans = new Set(participants.map((p) => p.siege));
    return [...conv.presents].filter((s) => s !== conv.moi && !dans.has(s) && conv.presence.get(s)?.enLigne === true).sort((a, b) => a - b);
  });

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

<ChoixAppel bind:open={ajout} sieges={candidats} ajouter onchoix={(pour) => S.appel()?.sonner(pour)} />

{#if sonnerie && etat !== "dans" && etat !== "entree"}
  <!-- On nous appelle : au milieu du salon, sans prendre le focus (on peut être en train d'écrire). -->
  <div class={["sonnerie", `c${conv.couleur(sonnerie.de)}`]} role="alertdialog" aria-labelledby="sonnerie-qui" aria-describedby="sonnerie-sorte" data-sonnerie>
    <span class="onde" aria-hidden="true"><Avatar siege={sonnerie.de} nom={nom(sonnerie.de)} taille={72} /></span>
    <p class="qui" id="sonnerie-qui">{t("salon.appel.sonne", { nom: nom(sonnerie.de) })}</p>
    <p class="sorte" id="sonnerie-sorte">{t(sonnerie.video ? "salon.appel.sonne.video" : "salon.appel.sonne.audio")}</p>
    <div class="repondre">
      <span class="choix-rond">
        <button type="button" class="rond rouge" aria-label={t("salon.appel.refuser")} onclick={() => S.appel()?.refuser()}><PhoneOff size={26} aria-hidden="true" /></button>
        <span aria-hidden="true">{t("salon.appel.refuser")}</span>
      </span>
      <span class="choix-rond">
        <button type="button" class="rond vert" aria-label={t("salon.appel.decrocher")} disabled={attente > 0} onclick={() => void S.appel()?.decrocher()}>
          {#if sonnerie.video}<Video size={26} aria-hidden="true" />{:else}<Phone size={26} aria-hidden="true" />{/if}
        </button>
        <span aria-hidden="true">{t("salon.appel.decrocher")}</span>
      </span>
    </div>
  </div>
{/if}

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
{#if etat === "sonne" && !sonnerie}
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
  <section class={["ecran", { reduit, video: camera || participants.some((p) => p.video) }]} aria-label={t("salon.appel.titre")} data-appel="dans" bind:this={ecran}>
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
          <IconButton label={t(micro ? "salon.appel.micro.couper" : "salon.appel.micro.activer")} variant="secondary" aria-pressed={!micro} onpress={() => S.appel()?.basculerMicro()}>
            {#if micro}<Mic size={18} />{:else}<MicOff size={18} />{/if}
          </IconButton>
          <Button variant="secondary" dense onpress={() => {
              reduit = false;
            }}>{t("salon.appel.agrandir")}</Button>
          <span class="raccrocher"><IconButton label={t("salon.appel.raccrocher")} variant="danger" onpress={() => S.appel()?.quitter()}><PhoneOff size={18} /></IconButton></span>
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
    <div class="centre">
      <ul class="tuiles" data-n={participants.length + 1}>
        <li class={["tuile moi", `c${conv.couleur(conv.moi)}`, { video: camera && local }]} use:parole={micro ? local : null}>
          {#if camera && local}
            <video use:flux={local} muted playsinline autoplay class:miroir={face === "user"} aria-hidden="true"></video>
          {:else}
            <Avatar siege={conv.moi} nom={vue.monPseudo ?? ""} taille={88} />
          {/if}
          <span class="nom">{vue.monPseudo} ({t("salon.room.you")}){#if !micro}<span class="muet"><MicOff size={14} /></span>{/if}</span>
        </li>
        {#each participants as p (p.siege)}
          <li class={["tuile", `c${conv.couleur(p.siege)}`, { video: p.video }]} data-siege={p.siege} data-lien={p.lien} use:parole={p.flux}>
            <!-- Toujours présent : il joue le son même quand la caméra est éteinte ou l'écran réduit. -->
            <video use:flux={p.flux} playsinline autoplay class:cache={!p.video} aria-hidden="true"></video>
            {#if !p.video}<Avatar siege={p.siege} nom={nom(p.siege)} taille={88} />{/if}
            <span class="nom">{nom(p.siege)}{#if p.lien !== "lie"}<span class="lien"> · {t(p.lien === "coupe" ? "salon.appel.coupe" : "salon.appel.connexion")}</span>{/if}</span>
          </li>
        {/each}
      </ul>
      {#if appeles.length > 0}
        <ul class="appeles" aria-live="polite" data-appeles>
          {#each appeles as [s, e] (s)}
            <li class={e}>{t(`salon.appel.appele.${e}`, { nom: nom(s) })}</li>
          {/each}
        </ul>
      {/if}
      <!-- Seul dans l'appel : l'attente et le rappel de ce qui protège l'appel. -->
      {#if participants.length === 0}
        <div class="seul">
          <p role="status">{t("salon.appel.seul")}</p>
          <p class="note">{t("salon.appel.note")}</p>
        </div>
      {/if}
      <div class="commandes">
        <IconButton label={t(micro ? "salon.appel.micro.couper" : "salon.appel.micro.activer")} variant="secondary" aria-pressed={!micro} onpress={() => S.appel()?.basculerMicro()}>
          {#if micro}<Mic size={26} />{:else}<MicOff size={26} />{/if}
        </IconButton>
        <IconButton label={t(camera ? "salon.appel.camera.eteindre" : "salon.appel.camera.allumer")} variant="secondary" aria-pressed={camera} onpress={() => void S.appel()?.basculerCamera()}>
          {#if camera}<Video size={26} />{:else}<VideoOff size={26} />{/if}
        </IconButton>
        {#if camera && deuxCameras}
          <IconButton label={t("salon.appel.camera.retourner")} variant="secondary" onpress={() => void S.appel()?.retournerCamera()}>
            <SwitchCamera size={26} />
          </IconButton>
        {/if}
        {#if sorties.length > 1}
          <IconButton label={t("salon.appel.sortie", { nom: sorties[sortie]?.nom ?? "" })} variant="secondary" onpress={changerSortie} data-appel-sortie>
            <Volume size={26} />
          </IconButton>
        {/if}
        <IconButton label={t("salon.appel.ajouter")} variant="secondary" onpress={() => (ajout = true)} data-appel-ajouter>
          <UserPlus size={26} />
        </IconButton>
        <span class="raccrocher">
          <IconButton label={t("salon.appel.raccrocher")} variant="danger" onpress={() => S.appel()?.quitter()}>
            <PhoneOff size={26} />
          </IconButton>
        </span>
      </div>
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

  /* Appel entrant : carte au milieu de l'écran, au-dessus de la conversation. */
  .sonnerie {
    position: fixed;
    top: 50%;
    left: 50%;
    z-index: 40;
    display: grid;
    justify-items: center;
    gap: 6px;
    width: min(calc(100vw - 32px), 340px);
    padding: 24px 20px 20px;
    border: 1px solid var(--line-strong);
    border-radius: 24px;
    background: var(--surface-1);
    box-shadow: 0 24px 64px rgb(0 0 0 / 0.45);
    text-align: center;
    transform: translate(-50%, -50%);
  }
  .onde {
    display: grid;
    place-items: center;
    margin-bottom: 6px;
    border-radius: 50%;
    animation: onde 1.6s ease-out infinite;
  }
  @keyframes onde {
    0% {
      box-shadow: 0 0 0 0 color-mix(in srgb, var(--pc, var(--accent)) 55%, transparent);
    }
    100% {
      box-shadow: 0 0 0 22px transparent;
    }
  }
  .qui {
    margin: 0;
    font-size: var(--fs-h4, 1.125rem);
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .sorte {
    margin: 0;
    color: var(--text-2);
    font-size: var(--fs-small);
  }
  .repondre {
    display: flex;
    justify-content: center;
    gap: 56px;
    margin-top: 16px;
  }
  .choix-rond {
    display: grid;
    justify-items: center;
    gap: 6px;
    color: var(--text-2);
    font-size: var(--fs-micro);
  }
  .rond {
    display: grid;
    place-items: center;
    width: 64px;
    height: 64px;
    border: 0;
    border-radius: 50%;
    color: #fff;
    cursor: pointer;
    transition: transform var(--dur-press, 120ms) var(--ease-out, ease-out);
  }
  .rond:active {
    transform: scale(0.94);
  }
  .rond:focus-visible {
    outline: 2px solid var(--text);
    outline-offset: 3px;
  }
  .rond:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .vert {
    background: #1e9e5a;
  }
  .rouge {
    background: #d93a3a;
  }

  /* Écran d'appel : tout l'écran, au-dessus du site ; marges des encoches respectées. */
  .ecran {
    position: fixed;
    inset: 0;
    z-index: 50;
    display: grid;
    grid-template-rows: auto auto 1fr;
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
  /* Le centre de l'écran : participants, état des appelés, boutons, ensemble au milieu. */
  .centre {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 20px;
    min-height: 0;
    overflow: auto;
  }
  .tuiles {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-content: center;
    gap: 14px;
    width: 100%;
    max-width: 1100px;
    margin: 0;
    padding: 6px;
    list-style: none;
  }
  .tuile {
    position: relative;
    display: grid;
    place-items: center;
    flex: none;
    width: clamp(136px, 38vw, 210px);
    aspect-ratio: 1;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: 20px;
    background: var(--surface-1);
    transition:
      border-color 160ms ease,
      box-shadow 160ms ease;
  }
  /* Image : une tuile plus large, au format de la caméra. */
  .tuile.video {
    width: min(100%, 480px);
    aspect-ratio: 16 / 9;
  }
  .tuile[data-lien="lie"] {
    border-color: var(--line-strong);
  }
  /* Qui parle : halo de sa couleur autour de la tuile (mesure locale, salon/parole.ts). */
  .tuile:global([data-parle]) {
    border-color: var(--pc, var(--accent));
    box-shadow:
      0 0 0 3px var(--pc, var(--accent)),
      0 0 28px 6px color-mix(in srgb, var(--pc, var(--accent)) 50%, transparent);
  }
  @media (prefers-reduced-motion: reduce) {
    .tuile,
    .jauge span,
    .rond {
      transition: none;
    }
    .onde {
      animation: none;
      box-shadow: 0 0 0 4px color-mix(in srgb, var(--pc, var(--accent)) 55%, transparent);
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
  .nom {
    position: absolute;
    inset: auto 8px 8px 8px;
    display: inline-flex;
    align-items: center;
    justify-self: center;
    gap: 4px;
    width: fit-content;
    max-width: calc(100% - 16px);
    margin-inline: auto;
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
  .appeles {
    display: grid;
    gap: 4px;
    margin: 0;
    padding: 0;
    list-style: none;
    color: var(--text-2);
    font-size: var(--fs-small);
    text-align: center;
  }
  .appeles .refus,
  .appeles .absent {
    color: var(--text-3);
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
  /* Commandes : gros boutons ronds au centre ; raccrocher rond et rouge. */
  .commandes {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 16px;
  }
  .commandes :global(.ib) {
    width: 64px;
    height: 64px;
    border-radius: 50%;
  }
  .raccrocher :global(.ib) {
    border-color: transparent;
    background: #d93a3a;
    color: #fff;
  }
  .raccrocher :global(.ib:hover) {
    background: #c22f2f;
  }
  @media (max-width: 420px) {
    .commandes {
      gap: 12px;
    }
    .commandes :global(.ib) {
      width: 58px;
      height: 58px;
    }
  }

  /* Écran réduit : une barre au-dessus de la conversation, les participants en petit (les tuiles
     restent montées : le son passe par elles), micro, agrandir, raccrocher. */
  .ecran.reduit {
    position: relative;
    inset: auto;
    z-index: 2;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
    padding: 8px 12px;
    border-bottom: 1px solid var(--line);
    background: var(--surface-2);
  }
  /* Une ligne : participants à gauche, boutons à droite ; durée et temps restant dessous. */
  .ecran.reduit {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 4px 12px;
  }
  .ecran.reduit .haut {
    display: contents;
  }
  .ecran.reduit .infos {
    grid-column: 1 / -1;
    grid-row: 2;
    font-size: var(--fs-micro);
  }
  .ecran.reduit .actions {
    grid-column: 2;
    grid-row: 1;
    flex-wrap: nowrap;
  }
  .ecran.reduit .actions :global(.ib) {
    width: 40px;
    height: 40px;
    border-radius: 50%;
  }
  .ecran.reduit .centre {
    grid-column: 1;
    grid-row: 1;
    flex-direction: row;
    justify-content: flex-start;
    overflow: hidden;
  }
  .ecran.reduit .tuiles {
    overflow-x: auto;
  }
  .ecran.reduit .tuiles {
    flex-wrap: nowrap;
    gap: 6px;
    width: auto;
    padding: 4px;
  }
  .ecran.reduit .tuile,
  .ecran.reduit .tuile.video {
    width: 40px;
    aspect-ratio: 1;
    border-radius: 50%;
  }
  .ecran.reduit .tuile:global([data-parle]) {
    box-shadow:
      0 0 0 2px var(--pc, var(--accent)),
      0 0 12px 2px color-mix(in srgb, var(--pc, var(--accent)) 50%, transparent);
  }
  .ecran.reduit .tuile :global(.avatar) {
    --t: 40px !important;
  }
  .ecran.reduit .nom,
  .ecran.reduit .commandes,
  .ecran.reduit .seul,
  .ecran.reduit .appeles,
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
  .c0 { --pc: var(--p0); }
  .c1 { --pc: var(--p1); }
  .c2 { --pc: var(--p2); }
  .c3 { --pc: var(--p3); }
  .c4 { --pc: var(--p4); }
  .c5 { --pc: var(--p5); }
  .c6 { --pc: var(--p6); }
  .c7 { --pc: var(--p7); }
  .c8 { --pc: var(--p8); }
  .c9 { --pc: var(--p9); }
  @media (forced-colors: active) {
    .tuile,
    .jauge,
    .rond {
      border: 1px solid CanvasText;
    }
  }
</style>
