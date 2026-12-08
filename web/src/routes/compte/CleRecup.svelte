<script lang="ts">
  // Clé de récupération montrée une fois (conception du compte par passkey §3.1, écran 3 ; §3.5,
  // nouvelle clé). Monté seulement avec __COMPTES__. Sept groupes en chasse fixe, « Copier »,
  // « Télécharger (.txt) » (fichier fait sur l'appareil : la clé, une phrase, le pseudo et le jour
  // depuis le 6 décembre, COMPTE-8 ; ni adresse du site), puis « Je l'ai notée ». Rien n'est envoyé ici. Demande du propriétaire
  // (25 novembre) : « Je l'ai notée » reste grisé (aria-disabled, focalisable) tant que ni
  // « Copier » ni « Télécharger » n'a servi ; cliqué quand même, une phrase courte dit pourquoi
  // (role=status, annoncée) et le focus va sur « Copier ». 28 novembre (essais) : troisième geste
  // « Je l'ai recopiée à la main », pour qui la note sur papier sans passer par le presse-papiers ;
  // une phrase dit dès l'arrivée ce que le bouton attend. 8 décembre (propriétaire) : ce troisième
  // geste est retiré (« ne fait rien ») ; « Télécharger (.txt) » centré ; la carte ne change plus
  // de taille au clic sur « Copier ». 2 décembre (D42-65, demande du
  // propriétaire) : « Copier » dans le champ de la clé, à droite (comme les champs de « Lien
  // prêt ») ; « Télécharger (.txt) » juste dessous ; mêmes fichier et contenu qu'avant.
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
    copiee = ok;
    if (ok) minuteur = setTimeout(() => (copiee = false), 2000);
  }
  function telecharger() {
    sauvee = true;
    rappel = false;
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
<!-- Juste au-dessus du champ (« Copier » y prend le focus) : visible sans défiler sur téléphone. -->
<p class="note rappel" role="status" data-rappel>{rappel ? t("account.key.first") : ""}</p>
<!-- Champ de la clé, « Copier » dedans, à droite (dessous sur un écran étroit). -->
<div class="champ" data-cle-champ>
  <p class="cle" data-cle translate="no">
    {#each texte.split("-") as g, i (i)}<span class="g">{g}</span>{/each}
  </p>
  <Button variant="secondary" dense onpress={copier} bind:el={elCopier} data-cle-copier>
    {#snippet icon()}{#if copiee}<Check size={18} strokeWidth={2.25} aria-hidden="true" />{:else}<Copy size={18} strokeWidth={1.75} aria-hidden="true" />{/if}{/snippet}
    <!-- Les deux libellés occupent la même case : la largeur ne change pas à « Copié » (la carte ne bouge pas). -->
    <span class="bascule" data-autre={copiee ? t("account.key.copy") : t("common.copied")}>{copiee ? t("common.copied") : t("account.key.copy")}</span>
  </Button>
</div>
<div class="sous">
  <Button variant="secondary" onpress={telecharger} data-cle-telecharger>
    {#snippet icon()}<Download size={18} strokeWidth={1.75} aria-hidden="true" />{/snippet}
    {t("account.key.download")}
  </Button>
</div>
<p class="note">{t("account.key.store")}</p>
{#if avertissement}<p class="note warn" data-pas-encore>{avertissement}</p>{/if}
<div class="actions">
  <Button softDisabled={!sauvee} onpress={notee}>{t("account.key.noted")}</Button>
</div>
<!-- Place gardée une fois la clé sauvée : la carte garde sa taille (texte masqué, non annoncé). -->
<p class={["note", { cache: sauvee || rappel }]} data-attente aria-hidden={sauvee || rappel ? "true" : undefined}>{t("account.key.waiting")}</p>

<style>
  .champ {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-3);
    padding: var(--sp-3) var(--sp-3) var(--sp-3) var(--sp-4);
    border-radius: var(--r-lg);
    background: rgb(var(--fg-rgb) / 0.04);
    box-shadow: inset 0 0 0 1px var(--line);
  }
  .cle {
    flex: 1 1 16rem;
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-2) var(--sp-3);
    font-family: var(--font-mono);
    font-size: 1.15rem;
    letter-spacing: 0.06em;
    overflow-wrap: anywhere;
  }
  /* Écran étroit : « Copier » sous la clé, toute la largeur du champ. */
  @media (max-width: 479px) {
    .champ {
      padding: var(--sp-3);
    }
    .champ :global(button) {
      flex: 1 1 100%;
    }
  }
  .sous {
    display: flex;
    justify-content: center;
  }
  .rappel {
    color: var(--warn);
  }
  .rappel:empty {
    display: none;
  }
  .warn {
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
