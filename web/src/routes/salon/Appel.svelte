<script lang="ts">
  // Appel audio ou vidéo du salon (conception des appels ; logique : salon/appel.ts).
  // On nous appelle (D42-67) : une carte au milieu du salon, qui appelle, décrocher (vert, à
  // gauche) ou refuser (rouge, à droite). Bandeau « Appel en cours » pour qui n'y est pas ; dans l'appel, un écran
  // plein écran (D42-66) : participants au centre (photo du profil, halo de sa couleur quand il
  // parle), durée, temps restant d'un appel gratuit (barre qui se vide), gros boutons ronds :
  // micro, caméra, sortie du son (seulement si le navigateur sait la choisir et en voit au moins
  // deux, APPELS-18), ajouter un participant,
  // raccrocher (rouge). « Réduire » rend la conversation et garde une barre avec les participants
  // en petit. Le son de chacun passe par un <audio> à lui, toujours monté (les tuiles restent
  // montées en réduit), avec un flux qui ne porte que le son ; l'image par un <video> muet, seulement
  // caméra allumée (bogue du 9 décembre : aucun son entre deux iPhone, salon/appel.ts, Participant).
  // Lecture refusée par le navigateur : « Activer le son ».
  // Après un appel gratuit, le décompte de l'attente (30 min, serveur) est dit sous l'en-tête.
  // Campagne d'essais du 6 décembre : appel entrant, arrivées et départs annoncés aux lecteurs
  // d'écran, focus sur le micro après « Décrocher » (APPELS-17) ; départ pour fin de l'appel
  // gratuit dit (APPELS-10) ; seul une minute, raccroché (n° 29) ; connexion au salon perdue
  // montrée (APPELS-20) ; appel complet à 6 (n° 28).
  import { tick } from "svelte";
  import { t } from "../../i18n/i18n.svelte";
  import { texteDebit } from "../../ui/debit-texte";
  import { announce, retirerAnnonce } from "../../ui/announce";
  import { href } from "../../app/router.svelte";
  import * as S from "../../salon/salon.svelte";
  import { APPEL_MAX, type Appele } from "../../salon/appel";
  import { suivreParole } from "../../salon/parole";
  import { fermerClavier, lire, relancer, veiller } from "../../salon/appel-media";
  import Button from "../../ui/Button.svelte";
  import IconButton from "../../ui/IconButton.svelte";
  import Avatar from "./Avatar.svelte";
  import ChoixAppel from "./ChoixAppel.svelte";
  import { Mic, MicOff, Video, VideoOff, Phone, PhoneOff, SwitchCamera, Volume, Users, ChevronDown, UserPlus, Maximize } from "../../ui/Icon";

  const vue = S.vue;
  const conv = S.conversation()!;
  const etat = $derived((void vue.rev, S.appel()?.etat ?? "aucun"));
  const participants = $derived((void vue.rev, S.appel()?.participants ?? []));
  const erreur = $derived((void vue.rev, S.appel()?.erreur ?? null));
  const finProche = $derived((void vue.rev, S.appel()?.finProche ?? false));
  const micro = $derived((void vue.rev, S.appel()?.micro ?? true));
  const camera = $derived((void vue.rev, S.appel()?.camera ?? false));
  const apercu = $derived((void vue.rev, S.appel()?.apercu ?? null));
  const face = $derived((void vue.rev, S.appel()?.face ?? "user"));
  const sonnerie = $derived((void vue.rev, S.appel()?.sonnerie ?? null));
  const appeles = $derived((void vue.rev, [...(S.appel()?.appeles ?? new Map<number, Appele>())]));
  const manque = $derived((void vue.rev, S.appel()?.manque ?? null));
  const departs = $derived((void vue.rev, S.appel()?.departs ?? []));
  const limiteJour = $derived((void vue.rev, (S.appel()?.limiteJour ?? null) !== null));
  // Complet à 6, l'arrivant compris (n° 28) : « Rejoindre » inactif.
  const complet = $derived(participants.length >= APPEL_MAX);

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
  const temps = $derived((void vue.rev, void tic, S.appel()?.temps() ?? { duree: null, reste: null, attente: 0, seul: null, limite: 0 }));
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
    // Échap réduit l'appel, sauf s'il ferme d'abord une fenêtre ouverte (APPELS-16).
    const touche = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector("dialog[open]")) reduit = true;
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
  /**
   * Sortie du son : bouton seulement si le navigateur sait la choisir (setSinkId) et en voit au
   * moins deux (conception des appels §5.1 ; APPELS-18) ; sinon (iPhone, la plupart des
   * téléphones), le son suit les réglages de l'appareil. Les apps (D42-20) pourront basculer
   * écouteur et haut-parleur.
   */
  function changerSortie(): void {
    if (sorties.length < 2) return;
    sortie = (sortie + 1) % sorties.length;
    for (const v of ecran?.querySelectorAll("audio") ?? []) poserSortie(v);
  }

  // Lecteurs d'écran (APPELS-17) : l'appel entrant est dit sans prendre le focus (on peut être
  // en train d'écrire) ; arrivées, départs et raccroché proche aussi.
  let sonnerieDite: string | null = null;
  let texteSonnerie = "";
  $effect(() => {
    const s = sonnerie;
    const cle = s && etat !== "dans" && etat !== "entree" ? `${s.de}:${s.video}` : null;
    if (cle !== null && cle !== sonnerieDite && s) {
      // Clavier fermé s'il était ouvert (demande du 9 décembre), sans donner le focus à autre chose.
      fermerClavier(document);
      texteSonnerie = `${t("salon.appel.sonne", { nom: nom(s.de) })}. ${t(s.video ? "salon.appel.sonne.video" : "salon.appel.sonne.audio")}. ${t("salon.appel.sonne.choix")}`;
      announce(texteSonnerie);
    }
    if (cle === null && sonnerieDite !== null) retirerAnnonce(texteSonnerie);
    sonnerieDite = cle;
  });
  let vus = new Set<number>();
  $effect(() => {
    const ici = new Set(etat === "dans" ? participants.map((p) => p.siege) : []);
    if (etat === "dans") for (const s of ici) if (!vus.has(s)) announce(t("salon.appel.arrive", { nom: nom(s) }));
    vus = ici;
  });
  let departsDits = new Set<(typeof departs)[number]>();
  $effect(() => {
    for (const d of departs) if (!departsDits.has(d)) announce(t(d.gratuit ? "salon.appel.depart.gratuit" : "salon.appel.depart", { nom: nom(d.siege) }));
    departsDits = new Set(departs);
  });
  let seulDit = false;
  $effect(() => {
    const seul = temps.seul !== null;
    if (seul && !seulDit) announce(t("salon.appel.seul.fin", { duree: horloge(temps.seul ?? 0) }));
    seulDit = seul;
  });

  /** Décroche, puis le focus va au micro (premier bouton de l'appel ; APPELS-17). */
  async function decrocher(): Promise<void> {
    await S.appel()?.decrocher();
    await tick();
    if (S.appel()?.etat === "dans") document.querySelector<HTMLElement>("[data-appel-micro]")?.focus();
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

  /**
   * Allume la tuile (attribut data-parle) tant que le son de ce siège (« moi » : notre micro) porte
   * une voix. Un numéro, pas un objet : l'écoute n'est pas refaite à chaque mise à jour de l'écran.
   */
  function parole(node: HTMLElement, qui: number | "moi" | null) {
    let arret = () => {};
    let suivi: number | "moi" | null | undefined;
    const suivre = (x: number | "moi" | null) => {
      if (x === suivi) return;
      suivi = x;
      arret();
      node.removeAttribute("data-parle");
      arret = x === null ? () => {} : suivreParole(async () => (await S.appel()?.energie(x === "moi" ? null : x)) ?? null, (oui) => node.toggleAttribute("data-parle", oui));
    };
    suivre(qui);
    return {
      update: suivre,
      destroy: () => arret(),
    };
  }

  function nom(s: number): string {
    const n = conv.nom(s);
    return n.pseudo ?? t("salon.room.participant", { n: n.numero });
  }

  /**
   * Branche une image (flux vidéo seul) sur un élément <video> muet (srcObject n'est pas un attribut).
   * La tuile prend la forme réelle de l'image (--ratio, largeur / hauteur), suivie quand elle change
   * (téléphone tourné, caméra retournée) : l'image remplit la tuile sans rien couper (bogue du
   * 11 décembre : une image de téléphone en hauteur, coupée dans une tuile 16/9, ne montrait que le
   * milieu du visage).
   */
  function image(node: HTMLVideoElement, f: MediaStream | null) {
    const forme = () => {
      if (node.videoWidth > 0 && node.videoHeight > 0) node.parentElement?.style.setProperty("--ratio", String(node.videoWidth / node.videoHeight));
    };
    node.addEventListener("loadedmetadata", forme);
    node.addEventListener("resize", forme);
    lire(node, f);
    return {
      update: (x: MediaStream | null) => lire(node, x),
      destroy() {
        node.removeEventListener("loadedmetadata", forme);
        node.removeEventListener("resize", forme);
        node.parentElement?.style.removeProperty("--ratio");
        node.srcObject = null;
      },
    };
  }

  // Lecture du son refusée par le navigateur (politique de lecture automatique) : bouton visible.
  const bloques = new Set<HTMLMediaElement>();
  let sonBloque = $state(false);
  function marquer(el: HTMLMediaElement, oui: boolean): void {
    if (oui) bloques.add(el);
    else bloques.delete(el);
    sonBloque = bloques.size > 0;
  }
  /** Branche le son d'un participant (flux audio seul) sur son élément <audio>, jamais muet. */
  function son(node: HTMLAudioElement, f: MediaStream | null) {
    poserSortie(node);
    lire(node, f, (oui) => marquer(node, oui));
    const arret = veiller(node, (oui) => marquer(node, oui));
    return {
      update: (x: MediaStream | null) => lire(node, x, (oui) => marquer(node, oui)),
      destroy() {
        arret();
        marquer(node, false);
        node.srcObject = null;
      },
    };
  }
  /** « Activer le son » : un geste de l'utilisateur, la lecture est relancée. */
  async function activerSon(): Promise<void> {
    const els = [...(ecran?.querySelectorAll("audio") ?? [])];
    await relancer(els);
    for (const el of els) marquer(el, el.paused && el.srcObject !== null);
  }
</script>

<ChoixAppel bind:open={ajout} sieges={candidats} ajouter places={Math.max(0, APPEL_MAX - 1 - participants.length - appeles.filter(([, e]) => e === "sonne").length)} onchoix={(pour) => S.appel()?.sonner(pour)} />

{#if sonnerie && etat !== "dans" && etat !== "entree"}
  <!-- On nous appelle : au milieu du salon, sans prendre le focus (on peut être en train d'écrire). -->
  <div class={["sonnerie", `c${conv.couleur(sonnerie.de)}`]} role="alertdialog" aria-labelledby="sonnerie-qui" aria-describedby="sonnerie-sorte" data-sonnerie>
    <span class="onde" aria-hidden="true"><Avatar siege={sonnerie.de} nom={nom(sonnerie.de)} taille={72} /></span>
    <p class="qui" id="sonnerie-qui">{t("salon.appel.sonne", { nom: nom(sonnerie.de) })}</p>
    <p class="sorte" id="sonnerie-sorte">{t(sonnerie.video ? "salon.appel.sonne.video" : "salon.appel.sonne.audio")}</p>
    <div class="repondre">
      <span class="choix-rond">
        <button type="button" class="rond vert" aria-label={t("salon.appel.decrocher")} disabled={attente > 0} onclick={() => void decrocher()}>
          {#if sonnerie.video}<Video size={26} aria-hidden="true" />{:else}<Phone size={26} aria-hidden="true" />{/if}
        </button>
        <span aria-hidden="true">{t("salon.appel.decrocher")}</span>
      </span>
      <span class="choix-rond">
        <button type="button" class="rond rouge" aria-label={t("salon.appel.refuser")} onclick={() => S.refuserAppel()}><PhoneOff size={26} aria-hidden="true" /></button>
        <span aria-hidden="true">{t("salon.appel.refuser")}</span>
      </span>
    </div>
  </div>
{/if}

{#if manque && etat !== "dans" && etat !== "entree"}
  <!-- Appel reçu pendant l'attente des appels gratuits : ni sonnerie ni vibration, refus envoyé
       tout seul ; une ligne discrète le dit (n° 28). -->
  <p class="appel-err attente" role="status" data-appel-manque>
    <span>{t("salon.appel.manque", { nom: nom(manque.de), duree: horloge(attente) })}</span>
    <a href={href("/pricing")} target="_blank" rel="noopener noreferrer">{t("salon.appel.offres")}</a>
    <button type="button" class="fermer" onclick={() => S.appel()?.oublierManque()}>{t("salon.appel.manque.fermer")}</button>
  </p>
{:else if erreur === "gratuit" || erreur === "finit" || (attente > 0 && etat !== "dans")}
  <!-- Fin d'un appel gratuit (ou appel gratuit en cours qui se termine : APPELS-3), puis
       l'attente avant le suivant (décompte du serveur). Les offres s'ouvrent dans un autre
       onglet, pour que le salon reste ouvert dans celui-ci. -->
  <p class="appel-err attente" role="status" id="appel-attente" data-appel-attente>
    <span>
      {#if erreur === "gratuit"}{t("salon.appel.err.gratuit")}{:else if erreur === "finit"}{t("salon.appel.err.finit")}{/if}
      {#if attente > 0}{t("salon.appel.attente", { duree: horloge(attente) })}{/if}
      {t("salon.appel.illimite")}
    </span>
    <a href={href("/pricing")} target="_blank" rel="noopener noreferrer">{t("salon.appel.offres")}</a>
  </p>
{:else if erreur === "debit"}
  <!-- Limite générale des requêtes de la connexion (429 « rate », 7 décembre). -->
  <p class="appel-err" role="alert">{texteDebit(Math.max(1, temps.limite))}</p>
{:else if erreur && erreur !== "attente" && etat !== "dans"}
  <p class="appel-err" role="alert">{t(`salon.appel.err.${erreur}`, { n: APPEL_MAX })}</p>
{/if}
{#if appeles.length > 0 && etat !== "dans"}
  <!-- Raccroché sans que personne ne vienne : pourquoi, quelques secondes. -->
  <div class="appel-err" role="status" data-appel-issue>
    {#each appeles as [s, e] (s)}<p>{t(`salon.appel.appele.${e}`, { nom: nom(s) })}</p>{/each}
  </div>
{/if}
{#if etat === "sonne" && !sonnerie}
  <div class="appel-bandeau" role="status" data-appel="sonne">
    <span>{t(complet ? "salon.appel.encours.complet" : "salon.appel.encours", { n: participants.length, max: APPEL_MAX })}</span>
    <span class="actions">
      <Button variant="secondary" dense disabled={attente > 0 || complet} onpress={() => void S.appel()?.rejoindre(false)}>{t("salon.appel.rejoindre")}</Button>
      <Button variant="secondary" dense disabled={attente > 0 || complet} onpress={() => void S.appel()?.rejoindre(true)}>{t("salon.appel.rejoindre.video")}</Button>
    </span>
  </div>
{:else if etat === "entree"}
  <p class="appel-bandeau" role="status" data-appel="entree">{t("salon.appel.entree")}</p>
{:else if etat === "dans"}
  <section class={["ecran", { reduit, video: camera || participants.some((p) => p.video) }]} aria-label={t("salon.appel.titre")} data-appel="dans" bind:this={ecran}>
    {#if temps.reste !== null}
      <div class={["jauge", { fin: temps.reste <= 15 }]} aria-hidden="true"><span style:transform={`scaleX(${part})`}></span></div>
    {/if}
    {#if reduit}<span class="tel" aria-hidden="true"><Phone size={24} /></span>{/if}
    <header class="haut">
      <p class="infos">
        <span class="nb" data-appel-nb><Users size={16} aria-hidden="true" />{#if reduit}<span aria-hidden="true">{participants.length + 1}</span><span class="sr-only">{t("salon.appel.participants", { n: participants.length + 1 })}</span>{:else}{t("salon.appel.participants", { n: participants.length + 1 })}{/if}</span>
        {#if temps.duree !== null}<span class="duree" data-appel-duree><span class="sr-only">{t("salon.appel.duree")} </span>{horloge(temps.duree)}</span>{/if}
        {#if temps.reste !== null}
          <span class={["gratuit", { fin: temps.reste <= 15 }]} data-appel-reste>{t(reduit ? "salon.appel.gratuit.court" : "salon.appel.gratuit.reste", { duree: horloge(temps.reste) })}</span>
        {/if}
      </p>
      {#if !reduit}
        <IconButton label={t("salon.appel.reduire")} variant="secondary" onpress={() => {
            reduit = true;
          }}><ChevronDown size={20} /></IconButton>
      {/if}
    </header>
    {#if vue.connexion === "coupe" && !reduit}
      <!-- Le bandeau du salon est caché par l'écran d'appel : dit ici (APPELS-20). -->
      <p class="avis alerte" role="status" data-appel-salon-coupe>{t("salon.appel.salon.coupe")}</p>
    {/if}
    {#if erreur === "camera" && !reduit}
      <p class="avis alerte" role="alert" data-appel-camera>{t("salon.appel.err.camera")}</p>
    {/if}
    {#if limiteJour && !reduit}
      <p class="avis" role="status" data-appel-limite-jour>{t("salon.appel.limite.jour")}</p>
    {/if}
    {#if sonBloque}
      <!-- Le navigateur a refusé de jouer le son sans geste : un geste le relance. -->
      <p class="avis alerte son-bloque" role="status" data-appel-son-bloque>
        <span>{t("salon.appel.son.bloque")}</span>
        <Button variant="secondary" dense onpress={() => void activerSon()}>{t("salon.appel.son.activer")}</Button>
      </p>
    {/if}
    {#if finProche && !reduit}
      <p class="avis" role="status" data-appel-fin>{t("salon.appel.fin.proche")}</p>
    {/if}
    <div class="centre">
      <!-- Les tuiles restent montées en réduit : le son des autres passe par leur <audio>. -->
      <!-- À deux, l'autre filmé : son image en grand, la nôtre en vignette dans un coin. -->
      <ul class={["tuiles", { duo: participants.length === 1 && participants[0]!.video }]} data-n={participants.length + 1}>
        <li class={["tuile moi", `c${conv.couleur(conv.moi)}`, { video: camera && apercu }]} use:parole={micro ? "moi" : null}>
          {#if camera && apercu}
            <video use:image={apercu} muted playsinline autoplay class:miroir={face === "user"} aria-hidden="true"></video>
          {:else}
            <Avatar siege={conv.moi} nom={vue.monPseudo ?? ""} taille={88} />
          {/if}
          <span class="nom">{vue.monPseudo} ({t("salon.room.you")}){#if !micro}<span class="muet"><MicOff size={14} /></span>{/if}</span>
        </li>
        {#each participants as p (p.siege)}
          <li class={["tuile", `c${conv.couleur(p.siege)}`, { video: p.video }]} title={nom(p.siege)} data-siege={p.siege} data-lien={p.lien} use:parole={p.siege}>
            <!-- Son : toujours là, jamais muet ; image : seulement caméra allumée, muette. -->
            <!-- Sans « autoplay » : la lecture est demandée par play() (appel-media.ts), dont le refus est vu. -->
            <audio use:son={p.son} data-son={p.siege}></audio>
            {#if p.video && p.image}<video use:image={p.image} muted playsinline autoplay aria-hidden="true"></video>{/if}
            {#if !p.video}<Avatar siege={p.siege} nom={nom(p.siege)} taille={88} />{/if}
            <span class="nom">{nom(p.siege)}{#if p.muet}<span class="muet"><MicOff size={14} aria-hidden="true" /><span class="sr-only">{t("salon.appel.muet")}</span></span>{/if}{#if p.lien !== "lie"}<span class="lien"> · {t(p.lien === "coupe" ? "salon.appel.coupe" : "salon.appel.connexion")}</span>{/if}</span>
          </li>
        {/each}
      </ul>
      {#if !reduit}
        {#if appeles.length > 0 || departs.length > 0}
          <ul class="appeles" aria-live="polite" data-appeles>
            {#each appeles as [s, e] (s)}
              <li class={e}>{t(`salon.appel.appele.${e}`, { nom: nom(s) })}</li>
            {/each}
            <!-- Départs (annoncés à part aux lecteurs d'écran) : pourquoi un gratuit est parti (APPELS-10). -->
            {#each departs as d (d.siege)}
              <li class="depart" aria-hidden="true" data-appel-depart>{t(d.gratuit ? "salon.appel.depart.gratuit" : "salon.appel.depart", { nom: nom(d.siege) })}</li>
            {/each}
          </ul>
        {/if}
        <!-- Seul dans l'appel : l'attente, le raccroché dans une minute (n° 29), et le rappel de ce
             qui protège l'appel. -->
        {#if participants.length === 0}
          <div class="seul">
            <p>{t("salon.appel.seul")}</p>
            {#if temps.seul !== null}<p class="decompte" data-appel-seul>{t("salon.appel.seul.fin", { duree: horloge(temps.seul) })}</p>{/if}
            <p class="note info-note">{t("salon.appel.note")}</p>
          </div>
        {/if}
      {/if}
    </div>
    <!-- Boutons : tous de la même taille, ronds, leur nom dessous. -->
    <div class="commandes" data-commandes>
      <span class="cmd">
        <IconButton label={t(micro ? "salon.appel.micro.couper" : "salon.appel.micro.activer")} variant="secondary" aria-pressed={!micro} onpress={() => S.appel()?.basculerMicro()} data-appel-micro>
          {#if micro}<Mic size={24} />{:else}<MicOff size={24} />{/if}
        </IconButton>
        <span class="lib" aria-hidden="true">{t("salon.appel.lib.micro")}</span>
      </span>
      {#if !reduit}
        <span class="cmd">
          <IconButton label={t(camera ? "salon.appel.camera.eteindre" : "salon.appel.camera.allumer")} variant="secondary" aria-pressed={camera} onpress={() => void S.appel()?.basculerCamera()}>
            {#if camera}<Video size={24} />{:else}<VideoOff size={24} />{/if}
          </IconButton>
          <span class="lib" aria-hidden="true">{t("salon.appel.lib.camera")}</span>
        </span>
        {#if camera && deuxCameras}
          <span class="cmd">
            <IconButton label={t("salon.appel.camera.retourner")} variant="secondary" onpress={() => void S.appel()?.retournerCamera()}>
              <SwitchCamera size={24} />
            </IconButton>
            <span class="lib" aria-hidden="true">{t("salon.appel.lib.retourner")}</span>
          </span>
        {/if}
        {#if peutSortie && sorties.length > 1}
          <span class="cmd">
            <IconButton label={t("salon.appel.sortie", { nom: sorties[sortie]?.nom ?? "" })} variant="secondary" onpress={changerSortie} data-appel-sortie>
              <Volume size={24} />
            </IconButton>
            <span class="lib" aria-hidden="true">{t("salon.appel.lib.son")}</span>
          </span>
        {/if}
        <span class="cmd">
          <IconButton label={t("salon.appel.ajouter")} variant="secondary" onpress={() => (ajout = true)} disabled={participants.length + 1 >= APPEL_MAX} data-appel-ajouter>
            <UserPlus size={24} />
          </IconButton>
          <span class="lib" aria-hidden="true">{t("salon.appel.lib.ajouter")}</span>
        </span>
      {:else}
        <span class="cmd">
          <IconButton label={t("salon.appel.agrandir")} variant="secondary" onpress={() => {
              reduit = false;
            }}>
            <Maximize size={24} />
          </IconButton>
          <span class="lib" aria-hidden="true">{t("salon.appel.lib.agrandir")}</span>
        </span>
      {/if}
      <span class="cmd raccrocher">
        <IconButton label={t("salon.appel.raccrocher")} variant="danger" onpress={() => S.appel()?.quitter()}>
          <PhoneOff size={24} />
        </IconButton>
        <span class="lib" aria-hidden="true">{t("salon.appel.lib.raccrocher")}</span>
      </span>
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
    box-shadow: 0 24px 64px rgb(var(--shadow-rgb) / 0.45);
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
      box-shadow: 0 0 0 0 color-mix(in srgb, var(--pc, var(--accent-text)) 55%, transparent);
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
    display: flex;
    flex-direction: column;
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
    background: var(--accent-text);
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
  .avis.alerte {
    background: var(--warn-tint);
    color: var(--warn);
  }
  .fermer {
    margin-inline-start: auto;
    padding: 2px 8px;
    border: 1px solid var(--line);
    border-radius: var(--r-sm);
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }
  /* Le centre de l'écran : participants, état des appelés, boutons, ensemble au milieu. */
  /* Participants et boutons ensemble au milieu de l'écran (marges automatiques de part et d'autre). */
  .centre {
    display: flex;
    flex: 0 1 auto;
    flex-direction: column;
    align-items: center;
    justify-content: safe center;
    gap: 20px;
    min-height: 0;
    margin-top: auto;
    overflow: auto;
  }
  .ecran:not(.reduit) .commandes {
    margin-bottom: auto;
    padding-top: 16px;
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
  /* Image : la tuile a la forme réelle de l'image (--ratio, posé par image()), donc rien n'est
     coupé ; sa taille est bornée en largeur (--lmax) et en hauteur (--hmax). */
  .tuile.video {
    --lmax: min(100vw - 48px, 480px);
    --hmax: 42dvh;
    width: auto;
    height: min(var(--hmax), calc(var(--lmax) / var(--ratio, 1.7778)));
    aspect-ratio: var(--ratio, 16 / 9);
  }
  /* Seul avec sa caméra, ou l'image de l'autre à deux : aussi grande que l'écran le permet, au-dessus
     des boutons. */
  .ecran:not(.reduit) .tuiles[data-n="1"] .tuile.video,
  .ecran:not(.reduit) .tuiles.duo .tuile:not(.moi) {
    --lmax: min(100vw - 32px, 1100px);
    --hmax: calc(100dvh - 240px);
  }
  /* Seul : place gardée sous l'image pour l'attente et son décompte. */
  .ecran:not(.reduit) .tuiles[data-n="1"] .tuile.video {
    --hmax: max(140px, calc(100dvh - 400px));
  }
  /* À deux : notre vignette dans le coin, par-dessus l'image de l'autre. */
  /* La liste prend la largeur de l'image de l'autre : la vignette reste dans son coin. */
  .ecran:not(.reduit) .tuiles.duo {
    position: relative;
    width: auto;
  }
  .ecran:not(.reduit) .tuiles.duo .moi {
    --lmax: 28vw;
    --hmax: 22dvh;
    position: absolute;
    top: 14px;
    right: 14px;
    z-index: 1;
    max-width: 140px;
    box-shadow: 0 4px 18px rgb(0 0 0 / 0.35);
  }
  .ecran:not(.reduit) .tuiles.duo .moi:not(.video) {
    width: min(28vw, 112px);
    height: auto;
  }
  .ecran:not(.reduit) .tuiles.duo .moi :global(.avatar) {
    --t: 56px !important;
  }
  .ecran:not(.reduit) .tuiles.duo .moi .nom {
    display: none;
  }
  /* Téléphone, dès 3 participants : deux colonnes, tout le monde visible sans défiler (APPELS-14). */
  @media (max-width: 599px) {
    .ecran:not(.reduit) .tuiles:not([data-n="1"]):not([data-n="2"]) {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
    }
    .ecran:not(.reduit) .tuiles:not([data-n="1"]):not([data-n="2"]) .tuile {
      width: 100%;
      height: auto;
      aspect-ratio: 3 / 4;
    }
    .ecran:not(.reduit) .tuiles:is([data-n="5"], [data-n="6"]) .tuile {
      aspect-ratio: 1;
    }
  }
  .tuile[data-lien="lie"] {
    border-color: var(--line-strong);
  }
  /* Qui parle : halo de sa couleur autour de la tuile (mesure locale, salon/parole.ts). */
  .tuile:global([data-parle]) {
    border-color: var(--pc, var(--accent-text));
    box-shadow:
      0 0 0 3px var(--pc, var(--accent-text)),
      0 0 28px 6px color-mix(in srgb, var(--pc, var(--accent-text)) 50%, transparent);
  }
  /* Et un anneau de sa couleur autour du rond de sa photo (demande du 5 décembre), qui respire
     doucement tant qu'il parle. */
  .tuile :global(.avatar) {
    border-radius: 50%;
    transition: box-shadow var(--dur-fast) var(--ease-out);
  }
  .tuile:global([data-parle]) :global(.avatar) {
    box-shadow:
      0 0 0 3px var(--surface-1),
      0 0 0 6px var(--pc, var(--accent-text));
    animation: anneau 1.2s var(--ease-out) infinite alternate;
  }
  @keyframes anneau {
    to {
      box-shadow:
        0 0 0 3px var(--surface-1),
        0 0 0 8px color-mix(in srgb, var(--pc, var(--accent-text)) 75%, transparent);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .tuile,
    .jauge span,
    .rond {
      transition: none;
    }
    .tuile:global([data-parle]) :global(.avatar) {
      animation: none;
    }
    .onde {
      animation: none;
      box-shadow: 0 0 0 4px color-mix(in srgb, var(--pc, var(--accent-text)) 55%, transparent);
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
    /* Toujours blanc sur fond sombre, quel que soit le thème : il est posé sur l'image (APPELS-13). */
    background: rgb(0 0 0 / 0.6);
    color: #fff;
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
  .appeles .absent,
  .appeles .attente,
  .appeles .depart {
    color: var(--text-3);
  }
  .seul .decompte {
    color: var(--text);
    font-variant-numeric: tabular-nums;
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
  /* Commandes : boutons ronds tous de la même taille, leur nom dessous ; raccrocher en rouge. */
  .commandes {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 14px 18px;
    padding-bottom: 8px;
  }
  .cmd {
    display: grid;
    justify-items: center;
    gap: 6px;
    width: 64px;
  }
  .cmd :global(.ib) {
    width: 64px;
    height: 64px;
    border-radius: 50%;
  }
  .lib {
    color: var(--text-2);
    font-size: var(--fs-micro);
    line-height: 1.1;
    text-align: center;
    white-space: nowrap;
  }
  /* Boutons à deux états (micro coupé, caméra allumée) : enfoncés, ils passent en plein (couleur
     du texte, icône de la couleur du fond) avec un anneau autour, séparé par un liseré du fond ;
     mêmes couleurs que le texte sur le fond, donc contrastées (AA) dans les deux thèmes. */
  .ecran {
    --fond-cmd: var(--bg-deep);
  }
  .cmd :global(.ib[aria-pressed="true"]) {
    border-color: var(--text);
    background: var(--text);
    color: var(--fond-cmd);
    box-shadow:
      0 0 0 3px var(--fond-cmd),
      0 0 0 5px var(--text);
  }
  @media (hover: hover) {
    .cmd :global(.ib[aria-pressed="true"]:hover:not(:disabled)) {
      background: var(--text-2);
      color: var(--fond-cmd);
    }
  }
  .cmd :global(.ib[aria-pressed="true"]:focus-visible) {
    outline: 2px solid var(--accent-text);
    outline-offset: 7px;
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
      gap: 12px 10px;
    }
    .cmd {
      width: 58px;
    }
    .cmd :global(.ib) {
      width: 58px;
      height: 58px;
    }
  }

  /* Écran réduit : une barre au-dessus de la conversation. À gauche un grand téléphone, au
     milieu les participants (photos) avec le nombre et la durée dessous, à droite les boutons. */
  .ecran.reduit {
    position: relative;
    inset: auto;
    z-index: 2;
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    grid-template-areas:
      "tel gens cmd"
      "tel infos cmd";
    align-items: center;
    gap: 2px 12px;
    padding: 10px 12px;
    border-bottom: 1px solid var(--line);
    background: var(--surface-2);
    --fond-cmd: var(--surface-2);
  }
  .tel {
    grid-area: tel;
    display: grid;
    place-items: center;
    width: 48px;
    height: 48px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--accent-text) 18%, transparent);
    color: var(--accent-text);
  }
  .ecran.reduit .haut {
    grid-area: infos;
    min-width: 0;
    align-self: start;
  }
  .ecran.reduit .infos {
    gap: 2px 10px;
    font-size: var(--fs-micro);
    white-space: nowrap;
  }
  .ecran.reduit .nb {
    gap: 4px;
  }
  .ecran.reduit .gratuit {
    padding: 1px 8px;
  }
  .ecran.reduit .centre {
    grid-area: gens;
    flex-direction: row;
    justify-content: flex-start;
    align-self: end;
    margin: 0;
  }
  .ecran.reduit .tuiles {
    flex-wrap: nowrap;
    justify-content: flex-start;
    gap: 4px;
    width: auto;
    padding: 6px;
    overflow-x: auto;
  }
  .ecran.reduit .tuile,
  .ecran.reduit .tuile.video {
    width: 32px;
    height: auto;
    aspect-ratio: 1;
    border-radius: 50%;
  }
  .ecran.reduit .tuile:global([data-parle]) {
    box-shadow:
      0 0 0 2px var(--pc, var(--accent-text)),
      0 0 10px 2px color-mix(in srgb, var(--pc, var(--accent-text)) 50%, transparent);
  }
  .ecran.reduit .tuile :global(.avatar) {
    --t: 32px !important;
  }
  .ecran.reduit .nom {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .ecran.reduit .commandes {
    grid-area: cmd;
    flex-wrap: nowrap;
    gap: 8px;
    padding: 0;
  }
  .ecran.reduit .cmd {
    gap: 3px;
    width: 54px;
  }
  .ecran.reduit .cmd :global(.ib) {
    width: 40px;
    height: 40px;
  }
  .ecran.reduit .lib {
    font-size: 0.625rem;
  }
  .ecran.reduit .son-bloque {
    grid-column: 1 / -1;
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
  .son-bloque {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
  }
  @media (forced-colors: active) {
    .cmd :global(.ib[aria-pressed="true"]) {
      border-color: Highlight;
      background: Highlight;
      color: HighlightText;
      box-shadow: none;
      outline: 2px solid Highlight;
      outline-offset: 3px;
    }
    .tuile,
    .jauge,
    .rond {
      border: 1px solid CanvasText;
    }
  }
</style>
