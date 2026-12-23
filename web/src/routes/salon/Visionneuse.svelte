<script lang="ts">
  // Visionneuse plein écran des photos du salon (décision du propriétaire du 6 décembre, campagne
  // d'essais, n° 26 ; constat SM-14 ; v3 §14.2, §14.6) : <dialog> natif (showModal : focus piégé,
  // Échap), photo suivante ou précédente au balayage, aux flèches et aux boutons, zoom (pincer,
  // double toucher ou double clic, molette, boutons), « Enregistrer ». L'accusé « Ouvert » part
  // quand une photo s'y affiche, jamais avant. Seules des adresses blob: d'un type d'image sûr
  // (salon.svelte.ts, typeAffichage) y sont montrées ; aucune requête de plus que l'affichage
  // d'une photo dans le fil (une photo de 16 à 50 Mo n'est lue qu'ici ou par « Afficher la photo »).
  import { untrack } from "svelte";
  import { ouvrirCouche } from "../../app/precedent";
  import { t, getLang } from "../../i18n/i18n.svelte";
  import { formatBytes } from "../../i18n/format";
  import * as S from "../../salon/salon.svelte";
  import { PHOTO_MAX } from "../../salon/pieces";
  import { typeAffichage } from "../../salon/affichage";
  import { fermerVisionneuse, photosDu, visionneuse } from "../../salon/visionneuse.svelte";
  import type { Bulle } from "../../salon/conversation";
  import Button from "../../ui/Button.svelte";
  import IconButton from "../../ui/IconButton.svelte";
  import { ChevronLeft, Download, X } from "../../ui/Icon";

  const conv = S.conversation()!;
  const lang = $derived(getLang());
  const uid = $props.id();

  /** Photo montrable ici : type sûr, 50 Mo au plus, jamais refusée à l'affichage. */
  function montrable(b: Bulle): boolean {
    const p = b.piece!;
    if (S.pieceRisquee(b) || !typeAffichage("image", p.mime) || p.taille > PHOTO_MAX) return false;
    if (S.pieces.erreurs[b.cle] && b.cle !== visionneuse.cle) return false; // celle qu'on regarde dit son erreur
    return !!S.pieces.urls[b.cle] || !!p.ref;
  }
  const photos = $derived((void S.vue.rev, photosDu(conv.elements, montrable)));
  const at = $derived(visionneuse.cle === null ? -1 : photos.findIndex((b) => b.cle === visionneuse.cle));
  const cur = $derived(at >= 0 ? photos[at]! : null);
  const url = $derived(cur ? S.pieces.urls[cur.cle] : undefined);
  const erreur = $derived(cur ? S.pieces.erreurs[cur.cle] : undefined);

  let dlg: HTMLDialogElement | undefined = $state();
  let opener: Element | null = null;
  $effect(() => {
    if (!dlg) return;
    if (visionneuse.cle !== null && !dlg.open) {
      opener = document.activeElement;
      dlg.showModal();
    } else if (visionneuse.cle === null && dlg.open) dlg.close();
  });
  // « Précédent » ferme la visionneuse d'abord (décision du propriétaire du 6 décembre, n° 9).
  $effect(() => {
    if (visionneuse.cle === null) return;
    const c = untrack(() => ouvrirCouche(() => dlg?.close()));
    return () => c.fermer();
  });
  // Photo retirée ou effacée pendant qu'elle est ouverte : la visionneuse se ferme.
  $effect(() => {
    if (visionneuse.cle !== null && at < 0) fermerVisionneuse();
  });
  function fermee(): void {
    fermerVisionneuse();
    const back = opener;
    opener = null;
    if (back instanceof HTMLElement && back.isConnected) back.focus();
  }
  // Photo pas encore lue (au-delà de 16 Mo, ou pas encore affichée dans le fil) : lue ici.
  $effect(() => {
    const b = cur;
    if (b && !S.pieces.urls[b.cle] && !erreur && b.piece?.ref) void S.afficherPiece(b, true);
  });
  /** La photo s'affiche dans la visionneuse : accusé « Ouvert » (une fois) et plus « Nouveau » dans Fichiers. */
  function affichee(): void {
    if (!cur) return;
    S.fichiersOuverts.add(cur.cle);
    S.accuserPiece(cur, "piece_ouverte");
  }

  function aller(k: number): void {
    if (photos.length === 0) return;
    const b = photos[Math.max(0, Math.min(photos.length - 1, k))];
    if (b) visionneuse.cle = b.cle;
  }

  // --- Zoom et déplacement ----------------------------------------------------------------------
  const ZOOM_MAX = 4;
  let echelle = $state(1);
  let dx = $state(0);
  let dy = $state(0);
  $effect(() => {
    void visionneuse.cle;
    echelle = 1;
    dx = 0;
    dy = 0;
  });
  function zoomer(e: number): void {
    echelle = Math.max(1, Math.min(ZOOM_MAX, e));
    if (echelle === 1) dx = dy = 0;
  }
  const pointeurs = new Map<number, { x: number; y: number }>();
  /** `pince` : deux doigts ont servi, le geste n'est donc ni un balayage ni un toucher. */
  let depart: { x: number; y: number; dx: number; dy: number; echelle: number; dist: number; pince: boolean } | null = null;
  let souris = false;
  let dernierToucher = 0;
  const distance = () => {
    const [a, b] = [...pointeurs.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  function bas(e: PointerEvent): void {
    if (!(e.target instanceof Element) || e.target.closest("button")) return;
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    pointeurs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    souris = e.pointerType === "mouse";
    depart = { x: e.clientX, y: e.clientY, dx, dy, echelle, dist: distance(), pince: pointeurs.size > 1 };
  }
  function bouge(e: PointerEvent): void {
    if (!pointeurs.has(e.pointerId) || !depart) return;
    pointeurs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointeurs.size === 2 && depart.dist > 0) zoomer((depart.echelle * distance()) / depart.dist);
    else if (pointeurs.size === 1 && echelle > 1) {
      dx = depart.dx + (e.clientX - depart.x);
      dy = depart.dy + (e.clientY - depart.y);
    }
  }
  function haut(e: PointerEvent): void {
    if (!pointeurs.has(e.pointerId)) return;
    const seul = pointeurs.size === 1;
    pointeurs.delete(e.pointerId);
    const d = depart;
    const [reste] = pointeurs.values();
    depart = reste ? { ...reste, dx, dy, echelle, dist: distance(), pince: true } : null;
    if (!seul || !d || d.pince) return;
    const mx = e.clientX - d.x;
    const my = e.clientY - d.y;
    // Double toucher (doigt) : zoom ×2,5 ou retour à la taille de l'écran.
    if (e.pointerType !== "mouse" && Math.abs(mx) < 10 && Math.abs(my) < 10) {
      const maintenant = Date.now();
      if (maintenant - dernierToucher < 300) {
        zoomer(echelle > 1 ? 1 : 2.5);
        dernierToucher = 0;
      } else dernierToucher = maintenant;
      return;
    }
    // Balayage sans zoom : photo suivante ou précédente ; vers le bas : fermer.
    if (echelle > 1 || d.echelle > 1) return;
    if (Math.abs(mx) >= 48 && Math.abs(mx) > Math.abs(my)) aller(mx < 0 ? at + 1 : at - 1);
    else if (my >= 80 && Math.abs(my) > Math.abs(mx)) dlg?.close();
  }
  function annule(e: PointerEvent): void {
    pointeurs.delete(e.pointerId);
    if (pointeurs.size === 0) depart = null;
  }
  function molette(e: WheelEvent): void {
    if (!url) return;
    e.preventDefault();
    zoomer(echelle * (e.deltaY < 0 ? 1.2 : 1 / 1.2));
  }
  function touche(e: KeyboardEvent): void {
    if (e.key === "ArrowLeft") aller(at - 1);
    else if (e.key === "ArrowRight") aller(at + 1);
    else if (e.key === "+" || e.key === "=") zoomer(echelle * 1.5);
    else if (e.key === "-") zoomer(echelle / 1.5);
    else return;
    e.preventDefault();
  }
  function nom(b: Bulle): string {
    try {
      return S.moteur()?.nettoyerNom(b.piece!.nom) || t("salon.piece.sans.nom");
    } catch {
      return t("salon.piece.sans.nom");
    }
  }
  const auteur = $derived(cur ? (conv.nomDe(cur).pseudo ?? t("salon.room.participant", { n: conv.nomDe(cur).numero })) : "");
  const avancement = $derived(cur ? S.pieces.avancement[cur.cle] : undefined);
</script>

<dialog bind:this={dlg} class="vis" aria-labelledby="{uid}-t" aria-roledescription="carousel" onclose={fermee} onkeydown={touche} data-visionneuse>
  {#if cur}
    <div class="haut">
      <div class="titre">
        <h2 id="{uid}-t" class="nm" title={nom(cur)}><bdi>{nom(cur)}</bdi></h2>
        <p class="qui"><bdi>{auteur}</bdi> · {formatBytes(cur.piece!.taille, lang)}</p>
      </div>
      <span class="compte" aria-hidden="true">{t("viewer.count", { k: at + 1, n: photos.length })}</span>
      <IconButton label={t("common.close")} onpress={() => dlg?.close()}><X size={20} strokeWidth={1.75} /></IconButton>
    </div>
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="scene" onpointerdown={bas} onpointermove={bouge} onpointerup={haut} onpointercancel={annule} onwheel={molette} ondblclick={() => souris && zoomer(echelle > 1 ? 1 : 2.5)}>
      {#if url}
        <img src={url} alt={nom(cur)} draggable="false" style:transform="translate({dx}px, {dy}px) scale({echelle})" onload={affichee} onerror={() => S.imageIllisible(cur!)} />
      {:else if erreur}
        <p class="msg" role="alert">{t(`salon.piece.err.${erreur === "indisponible" || erreur === "sortie" || erreur === "relu" || erreur === "apercu" || erreur === "format" ? erreur : "lecture"}`)}</p>
      {:else}
        <div class="attente" role="status">
          <progress max="100" value={avancement ?? undefined} aria-label={nom(cur)}></progress>
          {#if avancement !== undefined}<p class="num">{t("salon.piece.lecture", { n: avancement })}</p>{/if}
        </div>
      {/if}
    </div>
    <div class="bas">
      <div class="nav">
        <IconButton label={t("viewer.prev")} disabled={at <= 0} onpress={() => aller(at - 1)}><ChevronLeft size={20} /></IconButton>
        <IconButton label={t("viewer.next")} disabled={at >= photos.length - 1} onpress={() => aller(at + 1)}><span class="flip"><ChevronLeft size={20} /></span></IconButton>
      </div>
      <div class="zoom" role="group" aria-label={t("salon.vis.zoom")}>
        <IconButton label={t("salon.vis.moins")} disabled={echelle <= 1} onpress={() => zoomer(echelle / 1.5)}><span class="sym" aria-hidden="true">−</span></IconButton>
        <span class="num pct" aria-live="polite">{Math.round(echelle * 100)} %</span>
        <IconButton label={t("salon.vis.plus")} disabled={echelle >= ZOOM_MAX} onpress={() => zoomer(echelle * 1.5)}><span class="sym" aria-hidden="true">+</span></IconButton>
      </div>
      {#if cur.piece!.ref || cur.moi}
        <Button variant="secondary" dense busy={S.pieces.lecture[cur.cle] === true} onpress={() => S.enregistrerPiece(cur!)}>
          {#snippet icon()}<Download size={18} />{/snippet}
          {t("salon.piece.enregistrer")}
        </Button>
      {/if}
    </div>
  {/if}
</dialog>

<style>
  .vis {
    box-sizing: border-box;
    width: 100vw;
    max-width: none;
    height: 100dvh;
    max-height: none;
    margin: 0;
    padding: 0;
    border: 0;
    background: var(--bg-deep);
    color: var(--text);
    overflow: hidden;
    overscroll-behavior: contain;
  }
  .vis[open] {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr) auto;
  }
  .vis::backdrop {
    background: var(--scrim);
  }
  .haut {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    min-width: 0;
    padding: max(var(--sp-2), env(safe-area-inset-top)) max(var(--sp-2), env(safe-area-inset-right)) var(--sp-2) max(var(--sp-4), env(safe-area-inset-left));
  }
  .titre {
    flex: 1;
    min-width: 0;
  }
  .nm {
    margin: 0;
    font-size: var(--fs-small);
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .qui {
    margin: 0;
    color: var(--text-2);
    font-size: var(--fs-micro);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .compte,
  .num {
    color: var(--text-2);
    font-size: var(--fs-small);
    font-variant-numeric: tabular-nums;
  }
  .scene {
    display: grid;
    place-items: center;
    min-height: 0;
    overflow: hidden;
    touch-action: none; /* pincer, balayer et déplacer sont gérés ici */
    user-select: none;
  }
  img {
    display: block;
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
    transform-origin: center;
    -webkit-user-drag: none;
  }
  .attente {
    display: grid;
    justify-items: center;
    gap: var(--sp-2);
  }
  .attente p,
  .msg {
    margin: 0;
  }
  .msg {
    color: var(--warn);
    max-width: 50ch;
    padding: var(--sp-4);
    text-align: center;
  }
  progress {
    width: 240px;
    accent-color: var(--accent-text);
  }
  .bas {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-2);
    padding: var(--sp-2) max(var(--sp-3), env(safe-area-inset-right)) max(var(--sp-2), env(safe-area-inset-bottom)) max(var(--sp-3), env(safe-area-inset-left));
  }
  .nav,
  .zoom {
    display: flex;
    align-items: center;
    gap: var(--sp-1);
  }
  .pct {
    min-width: 4.5ch;
    text-align: center;
  }
  .sym {
    font-size: 1.25rem;
    line-height: 1;
  }
  .flip {
    display: inline-flex;
    transform: scaleX(-1);
  }
  @media (prefers-reduced-motion: no-preference) {
    img {
      transition: transform 80ms linear;
    }
  }
</style>
