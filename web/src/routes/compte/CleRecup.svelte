<script lang="ts">
  // Clé de récupération montrée une fois (conception du compte par passkey §3.1, écran 3 ; §3.5,
  // nouvelle clé). Monté seulement avec __COMPTES__. Huit groupes en chasse fixe, « Copier »,
  // « Télécharger (.txt) » (fichier fait sur l'appareil : la clé, une phrase, le pseudo et le jour
  // depuis le 6 décembre, COMPTE-8 ; ni adresse du site), puis « Je l'ai notée ». Rien n'est envoyé ici. Demande du propriétaire
  // (25 novembre) : « Je l'ai notée » reste grisé (aria-disabled, focalisable) tant que ni
  // « Copier » ni « Télécharger » n'a servi ; cliqué quand même, une phrase courte dit pourquoi
  // (annoncée) et le focus va sur « Copier ». 8 décembre (propriétaire) : la carte ne change pas
  // de taille au clic sur « Copier ». 16 décembre (audit visuel B3) : un seul paragraphe court,
  // le reste dans le composant « i » ; « Copier » et « Télécharger (.txt) » côte à côte, même
  // style, sous la clé ; le rappel prend la place de la ligne d'attente, sous les deux boutons
  // (rien ne bouge). Mêmes fichier et contenu qu'avant.
  import { tick } from "svelte";
  import { fichierTexte, jourLocal, nomFichierCle } from "../../account/session.svelte";
  import { t } from "../../i18n/i18n.svelte";
  import { announce } from "../../ui/announce";
  import Button from "../../ui/Button.svelte";
  import { copyText } from "../../ui/clipboard";
  import { Check, Copy, Download } from "../../ui/Icon";
  import { clickDownload } from "../../viewers/save";

  /** `sauvee` : « Copier » ou « Télécharger » a servi (gardé par l'écran : « Revoir la clé » ne le perd pas). */
  // `pseudo` (COMPTE-8, 6 décembre) : dans le fichier et dans son nom, avec le jour ; le pseudo
  // n'est pas secret et le fichier ne quitte pas l'appareil.
  type Props = { texte: string; onnotee: () => void; avertissement?: string; sauvee?: boolean; pseudo?: string };
  let { texte, onnotee, avertissement, sauvee = $bindable(false), pseudo }: Props = $props();

  let rappel = $state(false);
  /** Copie refusée par le navigateur : la clé est à recopier à la main. */
  let manuel = $state(false);
  /** « Copié » montré 2 s sur le bouton après une copie réussie. */
  let copiee = $state(false);
  let minuteur: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => clearTimeout(minuteur));
  let elCopier: HTMLButtonElement | undefined = $state();

  async function notee() {
    if (sauvee) return onnotee();
    rappel = true;
    announce(t("account.key.first"));
    await tick();
    elCopier?.focus();
  }

  async function copier() {
    sauvee = true;
    rappel = false;
    const ok = (await copyText(texte)) === "copied";
    announce(ok ? t("account.key.copied") : t("account.key.manual"));
    clearTimeout(minuteur);
    manuel = !ok;
    copiee = ok;
    if (ok) minuteur = setTimeout(() => (copiee = false), 2000);
  }
  function telecharger() {
    sauvee = true;
    rappel = manuel = false;
    const jour = jourLocal(new Date());
    const lignes = [...(pseudo ? [t("account.key.file.compte", { pseudo })] : []), t("account.key.file.jour", { jour })];
    const url = URL.createObjectURL(new Blob([fichierTexte(texte, t("account.key.file"), lignes)], { type: "text/plain;charset=utf-8" }));
    try {
      clickDownload(url, nomFichierCle(t("account.key.file.prefixe"), pseudo ?? "", jour));
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    }
  }
</script>

<p class="note">{t("account.key.body")}</p>
<p class="cle" data-cle data-cle-champ translate="no">
  {#each texte.split("-") as g, i (i)}<span class="g">{g}</span>{/each}
</p>
<div class="boutons">
  <Button variant="secondary" onpress={copier} bind:el={elCopier} data-cle-copier>
    {#snippet icon()}{#if copiee}<Check size={18} strokeWidth={2.25} aria-hidden="true" />{:else}<Copy size={18} strokeWidth={1.75} aria-hidden="true" />{/if}{/snippet}
    <!-- Les deux libellés occupent la même case : la largeur ne change pas à « Copié » (rien ne bouge). -->
    <span class="bascule" data-autre={copiee ? t("account.key.copy") : t("common.copied")}>{copiee ? t("common.copied") : t("account.key.copy")}</span>
  </Button>
  <Button variant="secondary" onpress={telecharger} data-cle-telecharger>
    {#snippet icon()}<Download size={18} strokeWidth={1.75} aria-hidden="true" />{/snippet}
    {t("account.key.download")}
  </Button>
</div>
<!-- Une seule ligne sous les deux boutons, place gardée : ce que « Je l'ai notée » attend, puis le
     rappel s'il est pressé trop tôt (visible avec « Copier », qui prend le focus) ; masquée (non
     annoncée) une fois la clé sauvée. -->
<p class={["note", { rappel: rappel || manuel, cache: sauvee && !manuel }]} data-attente aria-hidden={sauvee && !manuel ? "true" : undefined}>{manuel ? t("account.key.manual") : rappel ? t("account.key.first") : t("account.key.waiting")}</p>
<p class="info-note">{t("account.key.store")}{#if avertissement}{" "}<span data-pas-encore>{avertissement}</span>{/if}</p>
<div class="actions">
  <Button softDisabled={!sauvee} onpress={notee}>{t("account.key.noted")}</Button>
</div>

<style>
  .cle {
    margin: 0;
    padding: var(--sp-3) var(--sp-4);
    border-radius: var(--r-lg);
    background: rgb(var(--fg-rgb) / 0.04);
    box-shadow: inset 0 0 0 1px var(--line);
    display: grid;
    grid-template-columns: repeat(4, auto);
    justify-content: space-evenly;
    gap: var(--sp-2);
    font-family: var(--font-mono);
    font-size: clamp(1rem, 4.6vw, 1.15rem);
    letter-spacing: 0.06em;
  }
  .boutons {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
    gap: var(--sp-3);
  }
  /* Deux lignes gardées : le rappel, plus long, ne fait pas grandir la carte. */
  [data-attente] {
    min-height: calc(2em * var(--lh-small));
    font-size: var(--fs-small);
    line-height: var(--lh-small);
    text-align: center;
  }
  .note.rappel {
    color: var(--warn);
  }
  .bascule {
    display: inline-grid;
  }
  /* L'autre libellé, invisible, dans la même case : réserve la largeur du plus long. */
  .bascule::after {
    content: attr(data-autre);
    grid-area: 1 / 1;
    visibility: hidden;
    height: 0;
  }
  .cache {
    visibility: hidden;
  }
</style>
