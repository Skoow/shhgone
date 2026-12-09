<script lang="ts">
  // « Fichiers » du salon (v3 §14.6) : tous les fichiers, photos, vidéos, documents et vocaux
  // échangés, du plus récent au plus ancien, filtrés par type et par membre ; pour soi,
  // « Nouveau » tant qu'on ne l'a ni ouvert (visionneuse) ni enregistré. Tout est calculé sur
  // l'appareil à partir des messages reçus : le serveur n'apprend rien de plus. Vide au
  // renouvellement et à la fin. Campagne d'essais (SM-22) : nos pièces jamais envoyées n'y sont
  // pas ; photos et vidéos en grille, toucher une photo l'ouvre dans la visionneuse ; filtres sur
  // une ligne qui défile. Noms trop longs coupés au milieu, extension gardée (SM-16).
  import { t, getLang, type Key } from "../../i18n/i18n.svelte";
  import { formatBytes, formatClock } from "../../i18n/format";
  import * as S from "../../salon/salon.svelte";
  import type { Bulle } from "../../salon/conversation";
  import Segmented from "../../ui/Segmented.svelte";
  import Button from "../../ui/Button.svelte";
  import { SvelteSet } from "svelte/reactivity";
  import { midSplitName } from "../../ui/midname";
  import { ouvrirVisionneuse } from "../../salon/visionneuse.svelte";

  let { onvoir }: { onvoir: (cle: string) => void } = $props();
  const vue = S.vue;
  const conv = S.conversation()!;
  const lang = $derived(getLang());
  type Filtre = "tout" | "image" | "video" | "fichier" | "vocal";
  let filtre = $state<Filtre>("tout");
  let membre = $state<number | -1>(-1);
  const filtres = $derived((["tout", "image", "video", "fichier", "vocal"] as const).map((v) => ({ value: v, label: t(`salon.files.f.${v}` as Key) })));
  const nom = (s: number) => conv.nom(s).pseudo ?? t("salon.room.participant", { n: s + 1 });
  /** Auteur d'une pièce : nom figé si son siège a été redonné depuis. */
  const auteur = (b: Bulle) => conv.nomDe(b).pseudo ?? t("salon.room.participant", { n: b.siege + 1 });
  // Sélection multiple (v3 §14.3) : « Tout sélectionner », « Télécharger (N) » en une archive .zip.
  const choix = new SvelteSet<string>();
  let enCours = $state(false);
  let message = $state("");
  async function telecharger(): Promise<void> {
    enCours = true;
    message = "";
    const e = await S.telechargerArchive(liste.filter((b) => choix.has(b.cle)));
    enCours = false;
    if (e === null) choix.clear();
    else message = t(e === "trop_gros" ? "salon.files.zip.gros" : e === "indisponible" ? "salon.piece.err.indisponible" : e === "sortie" ? "salon.piece.err.sortie" : e === "relu" ? "salon.piece.err.relu" : "salon.piece.err.lecture");
  }
  const membres = $derived((void vue.rev, [{ value: -1, label: t("salon.files.tous") }, ...[...conv.presents].sort((a, b) => a - b).map((s) => ({ value: s, label: nom(s) }))]));
  const liste = $derived.by(() => {
    void vue.rev;
    return conv.elements
      // Jamais envoyées (échec, « Réessayer » dans la conversation) : pas dans « Fichiers ».
      .filter((e): e is Bulle => e.k === "bulle" && e.piece !== null && !e.retire && e.etat !== "echec")
      .filter((b) => (filtre === "tout" || b.piece!.sorte === filtre) && (membre === -1 || b.siege === membre))
      .map((b) => ({ ...b }))
      .reverse();
  });
  function nomFichier(b: Bulle): string {
    try {
      return S.moteur()?.nettoyerNom(b.piece!.nom) || t("salon.piece.sans.nom");
    } catch {
      return t("salon.piece.sans.nom");
    }
  }
</script>

<div class="fichiers">
  <div class="filtres"><Segmented label={t("salon.files.type")} options={filtres} bind:value={filtre} /></div>
  <div class="filtres"><Segmented label={t("salon.files.membre")} options={membres} bind:value={membre} /></div>
  {#if liste.length === 0}
    <p class="vide">{t("salon.files.vide")}</p>
  {:else}
    <div class="selection">
      <Button variant="ghost" dense onpress={() => {
          if (choix.size === liste.length) choix.clear();
          else for (const b of liste) choix.add(b.cle);
        }}>{choix.size === liste.length ? t("salon.files.aucun") : t("salon.files.tout")}</Button>
      <Button variant="secondary" dense disabled={choix.size === 0 || enCours} onpress={telecharger}>{t("salon.files.zip", { n: choix.size })}</Button>
    </div>
    {#if message}<p class="vide" role="status">{message}</p>{/if}
    {#if filtre === "image" || filtre === "video"}
      <!-- Photos et vidéos en grille (v3 §14.6) : toucher une photo l'ouvre dans la visionneuse. -->
      <ul class="grille">
        {#each liste as b (b.cle)}
          {@const u = S.pieces.urls[b.cle]}
          <li>
            <input type="checkbox" class="coche case" checked={choix.has(b.cle)} aria-label={t("salon.files.choisir", { nom: nomFichier(b) })} onchange={(e) => (e.currentTarget.checked ? choix.add(b.cle) : choix.delete(b.cle))} />
            {#if b.piece!.sorte === "image" && u}
              <button type="button" class="tuile" aria-label={t("salon.vis.ouvrir", { nom: nomFichier(b) })} onclick={() => ouvrirVisionneuse(b.cle)}><img src={u} alt="" /></button>
            {:else}
              <button type="button" class="tuile vide-t" aria-label={t("salon.files.voir.nom", { nom: nomFichier(b) })} onclick={() => onvoir(b.cle)}><bdi>{nomFichier(b)}</bdi></button>
            {/if}
            {#if !b.moi && !S.fichiersOuverts.has(b.cle)}<strong class="neuf">{t("salon.files.nouveau")}</strong>{/if}
          </li>
        {/each}
      </ul>
    {:else}
    <ul class="liste">
      {#each liste as b (b.cle)}
        {@const c = midSplitName(nomFichier(b))}
        <li>
          <input type="checkbox" class="coche" checked={choix.has(b.cle)} aria-label={t("salon.files.choisir", { nom: nomFichier(b) })} onchange={(e) => (e.currentTarget.checked ? choix.add(b.cle) : choix.delete(b.cle))} />
          {#if b.piece!.sorte === "image" && S.pieces.urls[b.cle]}<button type="button" class="vign-b" aria-label={t("salon.vis.ouvrir", { nom: nomFichier(b) })} onclick={() => ouvrirVisionneuse(b.cle)}><img src={S.pieces.urls[b.cle]} alt="" class="vign" /></button>{/if}
          <div class="info">
            <bdi class="n" title={nomFichier(b)}><span class="tete">{c.head}</span><span class="queue">{c.tail}</span></bdi>
            <span class="m">{auteur(b)} · {formatClock(b.heureMs, lang)} · {formatBytes(b.piece!.taille, lang)}{#if !b.moi && !S.fichiersOuverts.has(b.cle)} · <strong>{t("salon.files.nouveau")}</strong>{/if}</span>
          </div>
          <div class="acts">
            <Button variant="ghost" dense onpress={() => (S.fichiersOuverts.add(b.cle), S.enregistrerPiece(b))}>{t("salon.piece.enregistrer")}</Button>
            <Button variant="ghost" dense onpress={() => onvoir(b.cle)}>{t("salon.files.voir")}</Button>
          </div>
        </li>
      {/each}
    </ul>
    {/if}
  {/if}
</div>

<style>
  .fichiers {
    display: grid;
    gap: var(--sp-4);
  }
  .vide {
    color: var(--text-2);
  }
  .liste {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: var(--sp-3);
  }
  .liste li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-3);
  }
  .selection {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-2);
  }
  .coche {
    width: 24px;
    height: 24px;
    accent-color: var(--accent-text);
  }
  .vign {
    width: 56px;
    height: 56px;
    object-fit: cover;
    border-radius: 8px;
  }
  .info {
    display: grid;
    min-width: 0;
    flex: 1;
  }
  .n {
    display: flex;
    min-width: 0;
    font-weight: 560;
    white-space: nowrap;
  }
  .n .tete {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .n .queue {
    flex: none;
    white-space: pre;
  }
  /* Filtres sur une ligne qui défile (SM-22). */
  .filtres {
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scrollbar-width: none;
  }
  .filtres :global(.seg) {
    width: max-content;
    min-width: 100%;
    box-sizing: border-box;
  }
  .filtres :global(.opt) {
    flex: 1 0 auto;
  }
  .grille {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
    gap: 4px;
  }
  .grille li {
    position: relative;
    display: block;
  }
  .tuile {
    display: block;
    width: 100%;
    aspect-ratio: 1;
    padding: 0;
    border: 0;
    border-radius: 8px;
    overflow: hidden;
    background: var(--surface-3);
    color: var(--text-2);
    cursor: pointer;
  }
  .tuile img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .vide-t {
    padding: var(--sp-2);
    font-size: 0.75rem;
    overflow-wrap: anywhere;
  }
  .case {
    position: absolute;
    inset: 4px auto auto 4px;
    z-index: 1;
  }
  .neuf {
    position: absolute;
    inset: auto 4px 4px auto;
    padding: 0 6px;
    border-radius: 999px;
    background: rgb(5 7 10 / 0.6);
    color: #fff;
    font-size: 0.75rem;
  }
  .vign-b {
    padding: 0;
    border: 0;
    background: none;
    cursor: zoom-in;
  }
  .m {
    color: var(--text-2);
    font-size: 0.8125rem;
  }
  .acts {
    display: flex;
    gap: var(--sp-1);
  }
</style>
