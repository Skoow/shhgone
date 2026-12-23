<script lang="ts">
  import { retrouverDuree } from "../../viewers/duree";
  // Pièce d'un message (spec §39.5, v3 §4.4) : image et vocal de 16 Mo au plus
  // affichés d'office, photo de 16 à 50 Mo sur demande (« Afficher la photo », SM-11), vidéo au
  // clic, tout fichier « Enregistrer » (octets bruts, nom nettoyé par le moteur). Une photo
  // touchée s'ouvre dans la visionneuse (décision du propriétaire du 6 décembre, n° 26). Jamais de
  // SVG ni de type hors liste dans la page ; adresses blob: révoquées à l'effacement, au retrait
  // et à la fin du salon (salon.svelte.ts). Nos pièces en cours d'envoi disent leur étape
  // (en attente, chiffrement, envoi n %, reprise dans N s) et proposent « Annuler » ; en échec,
  // « Réessayer » et « Retirer » (campagne d'essais : SM-2, SM-4, SM-6, SM-8).
  import { t, getLang } from "../../i18n/i18n.svelte";
  import { formatBytes, formatDuration } from "../../i18n/format";
  import * as S from "../../salon/salon.svelte";
  import { AFFICHE_MAX, PHOTO_MAX } from "../../salon/pieces";
  import { ralentiRestant, typeAffichage } from "../../salon/affichage";
  import { SANS_NOUVEL_ESSAI } from "../../salon/envois.svelte";
  import { ouvrirVisionneuse } from "../../salon/visionneuse.svelte";
  import type { Bulle } from "../../salon/conversation";
  import { midSplitName } from "../../ui/midname";
  import Button from "../../ui/Button.svelte";
  import ConfirmDialog from "../../ui/ConfirmDialog.svelte";
  import { FileArchive, FileText, Film, Image } from "../../ui/Icon";
  import Vocal from "./Vocal.svelte";

  /**
   * `album` : case d'un album (les accusés sont regroupés sous la grille, Conversation.svelte).
   */
  let { b, album = false }: { b: Bulle; album?: boolean } = $props();
  const auteur = $derived.by(() => {
    void S.vue.rev;
    const c = S.conversation();
    return (c ? c.nomDe(b).pseudo : null) ?? t("salon.room.participant", { n: b.siege + 1 });
  });
  const p = $derived(b.piece!);
  const url = $derived(S.pieces.urls[b.cle]);
  const erreur = $derived(S.pieces.erreurs[b.cle]);
  const lang = $derived(getLang());
  const auto = $derived((p.sorte === "image" || p.sorte === "vocal") && p.taille <= AFFICHE_MAX);
  // Photo de 16 à 50 Mo reçue : affichée sur demande seulement (SM-11).
  const surDemande = $derived(!S.pieceRisquee(b) && p.sorte === "image" && !url && !erreur && !!p.ref && p.taille > AFFICHE_MAX && p.taille <= PHOTO_MAX && typeAffichage("image", p.mime) !== null);
  // Photo ou vidéo affichée : nom et taille en une ligne discrète sous la vignette, « Enregistrer » au bout.
  const media = $derived(!!url && (p.sorte === "image" || p.sorte === "video"));
  // Fichier (ou photo, vidéo, vocal non affichés) : une ligne comme dans une messagerie,
  // icône, nom et taille, « Enregistrer » au bout.
  const fichier = $derived(!media && p.sorte !== "vocal");
  // Vocal affiché : la bulle est le lecteur (Vocal.svelte), sans nom de fichier ni « Enregistrer ».
  const vocalAffiche = $derived(!!url && p.sorte === "vocal");
  const archive = $derived(/zip|x-7z|x-rar|x-tar|gzip/.test(p.mime));
  let nom = $derived.by(() => {
    try {
      return S.moteur()?.nettoyerNom(p.nom) || t("salon.piece.sans.nom");
    } catch {
      return t("salon.piece.sans.nom");
    }
  });
  // Nom trop long : coupé au milieu, extension gardée (SM-16) ; nom complet en title.
  const coupe = $derived(midSplitName(nom));
  // En échec, plus d'essai d'office : l'écran se redessine à chaque événement du fil.
  $effect(() => {
    if (auto && p.ref && !url && !erreur) void S.afficherPiece(b);
  });

  // Nos envois (file d'envoi, envois.svelte.ts) : étape, compte à rebours d'une reprise.
  const etat = $derived(b.moi ? S.envois.etats.get(b.cle) : undefined);
  let maintenant = $state(Date.now());
  $effect(() => {
    if (etat?.k !== "pause") return;
    maintenant = Date.now();
    const id = setInterval(() => (maintenant = Date.now()), 1000);
    return () => clearInterval(id);
  });
  const reprise = $derived(etat?.k === "pause" ? ralentiRestant(etat.jusqua, maintenant) : null);
  const pct = $derived(Math.round((p.progres ?? 0) * 100));
  const lecture = $derived(S.pieces.avancement[b.cle]);
  const risque = $derived(S.pieceRisquee(b));
  const relisible = $derived(erreur === "lecture" && !!p.ref && !risque && (p.sorte === "image" || p.sorte === "vocal"));
  let avertir = $state(false);
  const enregistrer = () => (risque ? void (avertir = true) : void S.enregistrerPiece(b));
  const occupe = $derived(S.pieces.lecture[b.cle] === true);
</script>

<div class={["piece", { media, fichier }]}>
  {#if url && p.sorte === "image"}
    <!-- Toucher la photo l'ouvre dans la visionneuse ; « Ouvert » n'est envoyé qu'alors (n° 26). -->
    <button type="button" class="ouvrir" aria-label={t("salon.vis.ouvrir", { nom })} onclick={() => ouvrirVisionneuse(b.cle)}>
      <img src={url} alt={nom} class="img" onerror={() => S.imageIllisible(b)} />
    </button>
  {:else if url && p.sorte === "vocal"}
    <!-- Vocal façon messagerie (I2, I3 du 9 décembre) : pastille, ▶, onde à curseur, durée. -->
    <Vocal {url} dureeMs={p.dureeMs ?? null} siege={b.siege} {auteur} photo={!b.fige} onlecture={() => S.accuserPiece(b, "piece_ouverte")} />
  {:else if url && p.sorte === "video"}
    <!-- svelte-ignore a11y_media_has_caption -->
    <video src={url} controls playsinline preload="metadata" class="img" onloadedmetadata={retrouverDuree} onplay={() => S.accuserPiece(b, "piece_ouverte")}></video>
  {/if}
  {#if media}
    <div class="legende">
      <p class="lg"><bdi class="nom" title={nom}>{nom}</bdi><span class="sep" aria-hidden="true">·</span><span class="taille">{formatBytes(p.taille, lang)}{#if p.dureeMs} · {formatDuration(p.dureeMs / 1000, lang, { precise: true })}{/if}</span></p>
      {#if p.ref || b.moi}
        <Button variant="ghost" dense busy={occupe} onpress={enregistrer}>{t("salon.piece.enregistrer")}</Button>
      {/if}
    </div>
  {:else if !vocalAffiche}
    {#if fichier}<span class="ficone" aria-hidden="true">{#if p.sorte === "image"}<Image size={20} />{:else if p.sorte === "video"}<Film size={20} />{:else if archive}<FileArchive size={20} />{:else}<FileText size={20} />{/if}</span>{/if}
    <p class="fic">
      <bdi class="nom" title={nom}><span class="tete">{coupe.head}</span><span class="queue">{coupe.tail}</span></bdi>
      <span class="taille">{formatBytes(p.taille, lang)}{#if p.dureeMs} · {formatDuration(p.dureeMs / 1000, lang, { precise: true })}{/if}</span>
    </p>
  {/if}
  {#if b.moi && !album && (b.ouverts.length > 0 || b.telecharges.length > 0)}
    <!-- Accusés de nos pièces (v3 §14.2) : « Ouvert », « Téléchargé » (dans un groupe : par N / M). -->
    <p class="accuses">
      {#if b.ouverts.length > 0}<span>{b.attendus.length > 1 ? t("salon.piece.ouvert.par", { n: b.ouverts.length, total: b.attendus.length }) : t("salon.piece.ouvert")}</span>{/if}
      {#if b.telecharges.length > 0}<span>{b.attendus.length > 1 ? t("salon.piece.telecharge.par", { n: b.telecharges.length, total: b.attendus.length }) : t("salon.piece.telecharge")}</span>{/if}
    </p>
  {/if}
  {#if b.moi && etat && etat.k !== "echec"}
    <!-- Étape de notre envoi (SM-2, SM-6, SM-8) : barre indéterminée tant que rien n'est parti. -->
    <div class="envoi" role="status">
      <progress max="1" value={etat.k === "envoi" && p.progres ? p.progres : undefined} aria-label={t("salon.piece.envoi", { nom })}></progress>
      <p class="etape">
        {#if etat.k === "attente"}{t("salon.piece.attente")}
        {:else if etat.k === "chiffrement"}{t("salon.piece.chiffrement")}
        {:else if etat.k === "pause" && reprise !== null}{t("salon.room.ralenti", { duree: formatDuration(reprise, lang, { precise: true }) })}
        {:else}{t("salon.piece.envoi.pct", { n: pct })}{/if}
      </p>
      <Button variant="ghost" dense onpress={() => S.annulerPiece(b)}>{t("salon.piece.annuler.envoi")}</Button>
    </div>
  {:else if b.moi && etat?.k === "echec"}
    <!-- Échec (SM-4) : le même fichier, sans le rechoisir ; ou la bulle part. -->
    <div class="acts">
      {#if !SANS_NOUVEL_ESSAI.has(etat.code)}<Button variant="secondary" dense onpress={() => S.reessayerPiece(b)}>{t("salon.piece.reessayer")}</Button>{/if}
      <Button variant="ghost" dense onpress={() => S.annulerPiece(b)}>{t("salon.piece.retirer")}</Button>
    </div>
  {/if}
  {#if erreur}<p class="err" role="status">{t(`salon.piece.err.${erreur === "indisponible" || erreur === "sortie" || erreur === "relu" || erreur === "apercu" || erreur === "format" ? erreur : "lecture"}`)}</p>{/if}
  {#if !media && !vocalAffiche}
    <div class="acts">
      {#if relisible}
        <Button variant="secondary" dense busy={occupe} onpress={() => S.afficherPiece(b, true)}>{t("salon.piece.reessayer")}</Button>
      {/if}
      {#if surDemande}
        <Button variant="secondary" dense busy={occupe} onpress={() => S.afficherPiece(b, true)}>{occupe && lecture !== undefined ? t("salon.piece.lecture", { n: lecture }) : t("salon.piece.afficher")}</Button>
      {/if}
      {#if p.sorte === "video" && !url && p.ref && !risque}
        <!-- Lecture d'une vidéo : avancement en pourcentage (SM-15). -->
        <Button variant="secondary" dense busy={occupe} onpress={() => S.afficherPiece(b)}>{occupe && lecture !== undefined ? t("salon.piece.lecture", { n: lecture }) : t("salon.piece.lire")}</Button>
      {/if}
      {#if p.ref || b.moi}
        <Button variant="ghost" dense busy={occupe} onpress={enregistrer}>{t("salon.piece.enregistrer")}</Button>
      {/if}
    </div>
  {/if}
</div>
{#if risque}<ConfirmDialog bind:open={avertir} title={t("salon.piece.enregistrer")} message={t("content.risky", { name: nom })} yesLabel={t("dl.risky.confirm")} noLabel={t("common.cancel")} onyes={() => S.enregistrerPiece(b)} />{/if}

<style>
  .accuses {
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-2);
    color: var(--text-2);
    font-size: 0.8125rem;
  }
  .piece {
    display: grid;
    gap: var(--sp-1);
    min-width: 0;
  }
  .ouvrir {
    display: block;
    padding: 0;
    border: 0;
    background: none;
    cursor: zoom-in;
    border-radius: 10px;
    max-width: 100%;
  }
  .ouvrir:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  .img {
    display: block;
    max-width: 100%;
    max-height: 60vh;
    border-radius: 10px;
    background: var(--surface-3);
  }
  .fic {
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-2);
    min-width: 0;
  }
  .nom {
    font-weight: 560;
    overflow-wrap: anywhere;
  }
  /* Nom coupé au milieu (SM-16) : la tête s'efface en « … », la fin et l'extension restent. */
  .fic .nom {
    display: flex;
    min-width: 0;
    max-width: 100%;
    white-space: nowrap;
  }
  .fic .tete {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .fic .queue {
    flex: none;
    white-space: pre;
  }
  .taille {
    color: var(--text-2);
    font-size: 0.8125rem;
  }
  .fichier {
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    column-gap: var(--sp-3);
    padding-top: 2px;
  }
  .fichier > * {
    grid-column: 1 / -1;
  }
  .fichier > .ficone {
    grid-column: 1;
    grid-row: 1;
  }
  .fichier > .fic {
    grid-column: 2;
    grid-row: 1;
    display: grid;
    gap: 0;
  }
  .fichier > .acts:last-child {
    grid-column: 3;
    grid-row: 1;
  }
  .ficone {
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    border-radius: 10px;
    background: rgb(var(--fg-rgb) / 0.06);
    color: var(--text-2);
  }
  .envoi {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    column-gap: var(--sp-2);
    min-width: 0;
  }
  .envoi progress {
    flex: 1 0 100%;
  }
  .etape {
    flex: 1;
    min-width: 0;
    margin: 0;
    color: var(--text-2);
    font-size: 0.8125rem;
    font-variant-numeric: tabular-nums;
  }
  progress {
    width: 100%;
    accent-color: var(--accent-text);
  }
  .err {
    margin: 0;
    color: var(--warn);
    font-size: 0.8125rem;
    overflow-wrap: anywhere;
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-1);
  }
  /* Photo ou vidéo : la vignette donne la largeur ; la ligne du dessous (nom coupé · taille,
     « Enregistrer ») n'élargit pas la bulle (largeur 0, au moins celle de la vignette). */
  .media .img {
    min-width: min(200px, 100%);
    object-fit: contain;
  }
  .legende {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    width: 0;
    min-width: 100%;
  }
  .lg {
    display: flex;
    align-items: baseline;
    gap: 0.4em;
    flex: 1;
    min-width: 0;
    margin: 0;
    color: var(--text-2);
    font-size: 0.75rem;
    line-height: 1rem;
    white-space: nowrap;
  }
  .lg .nom {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    font-weight: 500;
  }
  .lg .sep,
  .lg .taille {
    flex: none;
    color: var(--text-3);
    font-size: inherit;
    font-variant-numeric: tabular-nums;
  }
  .legende :global(.btn) {
    flex: none;
    margin-inline-end: -8px;
  }
</style>
