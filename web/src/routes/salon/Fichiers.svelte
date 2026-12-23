<script lang="ts">
  // « Fichiers » du salon (v3 §14.6 ; demande du propriétaire du 9 décembre, M) : photos, vidéos
  // et documents échangés, du plus récent au plus ancien, filtrés par type (« Tout · Photos ·
  // Vidéos · Docs », une ligne qui tient à 360 px). Les vocaux n'y sont plus, ni le filtre par membre. Chaque
  // ligne : à gauche une miniature (photo affichée) ou l'icône du type (PDF, texte, tableur,
  // présentation, archive, audio, autre) ; au centre le vrai nom (nettoyé par le moteur, coupé au
  // milieu, extension gardée), en petit l'auteur, l'heure et la taille ; à droite « Télécharger »,
  // qui devient une coche une fois le fichier téléchargé sur CET appareil (état en mémoire de la
  // page, rien n'est envoyé de plus que l'accusé « Téléchargé » d'avant ; on peut retélécharger).
  // « Sélectionner » fait apparaître les cases, « Tout sélectionner », « Télécharger (N) » (une
  // archive .zip faite sur l'appareil) et « Annuler ». Tout est calculé sur l'appareil à partir des
  // messages reçus : le serveur n'apprend rien de plus. Nos pièces jamais envoyées n'y sont pas.
  import { t, getLang, type Key } from "../../i18n/i18n.svelte";
  import { formatBytes, formatClock } from "../../i18n/format";
  import * as S from "../../salon/salon.svelte";
  import type { Bulle } from "../../salon/conversation";
  import Segmented from "../../ui/Segmented.svelte";
  import Button from "../../ui/Button.svelte";
  import ConfirmDialog from "../../ui/ConfirmDialog.svelte";
  import FormatIcon from "../../ui/FormatIcon.svelte";
  import { formatOf } from "../../ui/formats";
  import { midSplitName } from "../../ui/midname";
  import { Check, Download } from "../../ui/Icon";
  import { ouvrirVisionneuse } from "../../salon/visionneuse.svelte";
  import { SvelteSet } from "svelte/reactivity";
  import { telechargesIci } from "./telecharges.svelte";

  const vue = S.vue;
  const conv = S.conversation()!;
  const lang = $derived(getLang());
  type Filtre = "tout" | "image" | "video" | "fichier";
  let filtre = $state<Filtre>("tout");
  const filtres = $derived((["tout", "image", "video", "fichier"] as const).map((v) => ({ value: v, label: t(`salon.files.f.${v}` as Key) })));
  /** Auteur d'une pièce : nom figé si son siège a été redonné depuis. */
  const auteur = (b: Bulle) => (b.moi ? t("salon.files.moi") : (conv.nomDe(b).pseudo ?? t("salon.room.participant", { n: b.siege + 1 })));
  const faits = telechargesIci(conv);

  const liste = $derived.by(() => {
    void vue.rev;
    return conv.elements
      // Jamais envoyées (échec, « Réessayer » dans la conversation), vocaux : pas dans « Fichiers ».
      .filter((e): e is Bulle => e.k === "bulle" && e.piece !== null && !e.retire && e.etat !== "echec" && e.piece.sorte !== "vocal")
      .filter((b) => filtre === "tout" || b.piece!.sorte === filtre)
      .map((b) => ({ ...b }))
      .reverse();
  });

  // Sélection (v3 §14.3) : cachée tant qu'on n'a pas touché « Sélectionner ».
  let selection = $state(false);
  const choix = new SvelteSet<string>();
  /** Fichiers cochés encore dans la liste (filtre changé, fichier effacé). */
  const choisis = $derived(liste.filter((b) => choix.has(b.cle)));
  let enCours = $state(false);
  let message = $state("");
  function annulerSelection(): void {
    selection = false;
    choix.clear();
    message = "";
  }
  async function telecharger(): Promise<void> {
    enCours = true;
    message = "";
    const bs = choisis;
    const e = await S.telechargerArchive(bs);
    enCours = false;
    if (e === null) {
      for (const b of bs) faits.add(b.cle);
      annulerSelection();
    } else message = t(e === "trop_gros" ? "salon.files.zip.gros" : e === "indisponible" ? "salon.piece.err.indisponible" : e === "sortie" ? "salon.piece.err.sortie" : e === "relu" ? "salon.piece.err.relu" : "salon.piece.err.lecture");
  }
  /** Un fichier : téléchargé, puis la coche (sauf erreur de lecture, dite dans la ligne). */
  async function telechargerUn(b: Bulle): Promise<void> {
    await S.enregistrerPiece(b);
    if (!S.pieces.erreurs[b.cle]) {
      faits.add(b.cle);
      S.fichiersOuverts.add(b.cle);
    }
  }
  /** Fichiers qui peuvent exécuter du code : avertissement avant `suite` (même règle que les partages). */
  let avis = $state("");
  let avertir = $state(false);
  let suite = async () => {};
  function prudent(bs: Bulle[], f: () => Promise<void>): void {
    const noms = bs.filter(S.pieceRisquee).map(nomFichier);
    if (noms.length === 0) return void f();
    avis = bs.length === 1 ? t("content.risky", { name: noms[0]! }) : t("dl.risky.batch", { names: noms.join(", ") });
    suite = f;
    avertir = true;
  }
  function nomFichier(b: Bulle): string {
    try {
      return S.moteur()?.nettoyerNom(b.piece!.nom) || t("salon.piece.sans.nom");
    } catch {
      return t("salon.piece.sans.nom");
    }
  }
  const ext = (nom: string) => {
    const i = nom.lastIndexOf(".");
    return i > 0 ? nom.slice(i + 1).toLowerCase() : "";
  };
</script>

<div class="fichiers" data-fichiers>
  <div class="filtres"><Segmented label={t("salon.files.type")} options={filtres} bind:value={filtre} /></div>
  {#if liste.length === 0}
    <p class="vide info-note">{t("salon.files.vide")}</p>
  {:else}
    <div class="barre" role="group" aria-label={t("salon.files.title")}>
      {#if selection}
        <Button variant="ghost" dense onpress={() => {
            if (choisis.length === liste.length) choix.clear();
            else for (const b of liste) choix.add(b.cle);
          }}>{choisis.length === liste.length ? t("salon.files.aucun") : t("salon.files.tout")}</Button>
        <Button variant="secondary" dense disabled={choisis.length === 0 || enCours} onpress={() => prudent(choisis, telecharger)}>{t("salon.files.zip", { n: choisis.length })}</Button>
        <Button variant="ghost" dense onpress={annulerSelection}>{t("common.cancel")}</Button>
      {:else}
        <span class="nb info-note">{t("salon.files.n", { n: liste.length })}</span>
        <Button variant="ghost" dense onpress={() => void (selection = true)} data-fichiers-selectionner>{t("salon.files.selectionner")}</Button>
      {/if}
    </div>
    {#if message}<p class="err" role="status">{message}</p>{/if}
    <ul class="liste">
      {#each liste as b (b.cle)}
        {@const nom = nomFichier(b)}
        {@const c = midSplitName(nom)}
        {@const u = S.pieces.urls[b.cle]}
        {@const fait = faits.has(b.cle)}
        {@const erreur = S.pieces.erreurs[b.cle]}
        <li data-fichier={b.piece!.sorte}>
          {#if selection}
            <input type="checkbox" class="coche" checked={choix.has(b.cle)} aria-label={t("salon.files.choisir", { nom })} onchange={(e) => (e.currentTarget.checked ? choix.add(b.cle) : choix.delete(b.cle))} />
          {/if}
          {#if b.piece!.sorte === "image" && u}
            <button type="button" class="vign-b" aria-label={t("salon.vis.ouvrir", { nom })} onclick={() => ouvrirVisionneuse(b.cle)}><img src={u} alt="" class="vign" /></button>
          {:else}
            <span class="ic" aria-hidden="true"><FormatIcon format={formatOf({ kind: "file", ext: ext(nom), mime: b.piece!.mime })} size={36} /></span>
          {/if}
          <div class="info">
            <bdi class="n" title={nom}><span class="tete">{c.head}</span><span class="queue">{c.tail}</span></bdi>
            <span class="m">{auteur(b)} · {formatClock(b.heureMs, lang)} · {formatBytes(b.piece!.taille, lang)}</span>
            {#if erreur}<span class="err">{t("salon.piece.err.lecture")}</span>{/if}
          </div>
          {#if b.piece!.ref || b.moi}
            <button type="button" class={["dl", { fait }]} aria-label={t(fait ? "salon.files.telecharge.nom" : "salon.files.telecharger.nom", { nom })} disabled={S.pieces.lecture[b.cle] === true} onclick={() => prudent([b], () => telechargerUn(b))} data-fichier-dl={fait ? "fait" : "a-faire"}>
              {#if fait}<Check size={20} strokeWidth={2.2} aria-hidden="true" />{:else}<Download size={20} aria-hidden="true" />{/if}
            </button>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>
<ConfirmDialog bind:open={avertir} title={t("dl.download")} message={avis} yesLabel={t("dl.risky.confirm")} noLabel={t("common.cancel")} onyes={() => suite()} />

<style>
  .fichiers {
    display: grid;
    gap: var(--sp-3);
  }
  .vide {
    margin: 0;
  }
  .barre {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-2);
    min-height: 44px;
    white-space: nowrap;
  }
  .barre .nb {
    margin: 0;
  }
  .liste {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
  }
  .liste li {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    min-height: 64px;
    padding-block: 6px;
    border-bottom: 1px solid var(--hair);
  }
  .liste li:last-child {
    border-bottom: 0;
  }
  .coche {
    flex: none;
    width: 24px;
    height: 24px;
    margin: 10px;
    accent-color: var(--accent-text);
  }
  .vign-b {
    flex: none;
    padding: 0;
    border: 0;
    background: none;
    cursor: zoom-in;
    border-radius: 8px;
  }
  .vign {
    display: block;
    width: 48px;
    height: 48px;
    object-fit: cover;
    border-radius: 8px;
  }
  .ic {
    flex: none;
    display: grid;
    place-items: center;
    width: 48px;
    height: 48px;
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
  .m {
    color: var(--text-2);
    font-size: 0.8125rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .err {
    color: var(--danger-text, var(--danger));
    font-size: 0.8125rem;
  }
  .dl {
    flex: none;
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--text-2);
    cursor: pointer;
  }
  .dl.fait {
    color: var(--accent-text);
  }
  .dl:disabled {
    opacity: 0.5;
    cursor: progress;
  }
  .dl:focus-visible,
  .vign-b:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  @media (hover: hover) {
    .dl:not(:disabled):hover {
      background: rgb(var(--fg-rgb) / 0.06);
      color: var(--text);
    }
  }
  /* Filtres sur une ligne qui défile au besoin (SM-22). */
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
</style>
