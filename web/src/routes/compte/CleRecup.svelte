<script lang="ts">
  // Clé de récupération montrée une fois (conception du compte par passkey §3.1, §3.5) : huit
  // groupes, « Copier », « Télécharger (.txt) » (fichier fait sur l'appareil : la clé, une phrase, le
  // pseudo et le jour ; pas l'adresse du site), puis « Je l'ai notée ». Rien n'est envoyé ici.
  // « Je l'ai notée » reste grisé (aria-disabled, focalisable) tant que ni « Copier » ni
  // « Télécharger » n'a servi ; pressé quand même, une phrase annoncée dit pourquoi et le focus va
  // sur « Copier ». Rien ne bouge ni ne change de taille au clic.
  import { tick } from "svelte";
  import { fichierTexte, jourLocal, nomFichierCle } from "../../account/session.svelte";
  import { t } from "../../i18n/i18n.svelte";
  import { announce } from "../../ui/announce";
  import Button from "../../ui/Button.svelte";
  import { copyText } from "../../ui/clipboard";
  import { Check, Copy, Download } from "../../ui/Icon";
  import { telechargerTexte } from "../../ui/telecharger";
  import GrilleCle from "./GrilleCle.svelte";

  /** `sauvee` : « Copier » ou « Télécharger » a servi (gardé par l'écran : « Revoir la clé » ne le perd pas). */
  // `pseudo` : dans le fichier et dans son nom, avec le jour ; il n'est pas secret et le fichier ne
  // quitte pas l'appareil.
  type Props = { texte: string; onnotee: () => void; avertissement?: string; sauvee?: boolean; pseudo?: string };
  let { texte, onnotee, avertissement, sauvee = $bindable(false), pseudo }: Props = $props();

  const groupes = $derived(texte.split("-"));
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
    telechargerTexte(fichierTexte(texte, t("account.key.file"), lignes), nomFichierCle(t("account.key.file.prefixe"), pseudo ?? "", jour), "text/plain");
  }
</script>

<p class="note">{t("account.key.body")}</p>
<GrilleCle data-cle data-cle-champ>
  {#snippet une(i)}<span class="g">{groupes[i]}</span>{/snippet}
</GrilleCle>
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
