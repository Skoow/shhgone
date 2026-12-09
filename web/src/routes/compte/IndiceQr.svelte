<script lang="ts">
  // Sur ordinateur (décision du 25 novembre, conception du compte §19 ; passkey toujours sur le
  // téléphone, D42-59) : ce qui va se passer quand le navigateur montre son QR « utiliser un
  // téléphone ». Encadré court (2 décembre, D42-65) : un titre, deux étapes numérotées (liste
  // ordonnée), une note discrète (Bluetooth) et, à l'inscription seulement, une ligne `suite`
  // (« Pas de Bluetooth ? Créez le compte depuis votre téléphone. »). Texte seul ; l'icône et les
  // numéros des pastilles sont un décor (la liste ordonnée porte l'ordre).
  import { t } from "../../i18n/i18n.svelte";
  import { QrCode } from "../../ui/Icon";

  type Props = { titre?: string; etapes?: readonly string[]; note?: string; suite?: string };
  let { titre = t("account.qr.titre"), etapes = [t("account.qr.etape1"), t("account.qr.etape2")], note = t("account.qr.bluetooth"), suite }: Props = $props();
</script>

<div class="indice-qr" data-indice-qr>
  <p class="tete">
    <span class="ic" aria-hidden="true"><QrCode size={18} strokeWidth={1.9} /></span>
    <strong class="titre" data-indice-titre>{titre}</strong>
  </p>
  <ol class="etapes" data-indice-etapes>
    {#each etapes as e, i (i)}<li><span class="n" aria-hidden="true">{i + 1}</span><span>{e}</span></li>{/each}
  </ol>
  {#if note}<p class="note-qr info-note" data-indice-note>{note}</p>{/if}
  {#if suite}<p class="suite" data-indice-suite>{suite}</p>{/if}
</div>

<style>
  .indice-qr {
    display: grid;
    gap: var(--sp-3);
    padding: var(--sp-4);
    border: 1px solid var(--hair-2);
    border-radius: 14px;
    background: rgb(var(--fg-rgb) / 0.03);
    color: var(--text);
    font-size: var(--fs-body);
    line-height: 1.4;
  }
  .tete {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    margin: 0;
  }
  .titre {
    font-weight: 650;
  }
  .ic {
    display: grid;
    flex: none;
    place-items: center;
    width: 28px;
    height: 28px;
    border-radius: 8px;
    background: var(--accent-tint);
    color: var(--accent-text);
  }
  .etapes {
    display: grid;
    gap: var(--sp-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .etapes li {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    text-wrap: pretty;
  }
  /* Pastille numérotée à la couleur d'accent (texte --on-accent sur accent : contraste AA). */
  .n {
    display: grid;
    flex: none;
    place-items: center;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    background: var(--accent);
    color: var(--on-accent);
    font-size: 0.8125rem;
    font-weight: 750;
    line-height: 1;
  }
  .note-qr,
  .suite {
    margin: 0;
    color: var(--text-2);
    font-size: var(--fs-small);
    line-height: 1.45;
    text-wrap: pretty;
  }
  /* Note alignée sur le texte des étapes. */
  .note-qr {
    padding-inline-start: calc(24px + var(--sp-3));
  }
  .suite {
    padding-block-start: var(--sp-3);
    border-block-start: 1px solid var(--hair);
  }
  @media (forced-colors: active) {
    .indice-qr,
    .n {
      border: 1px solid CanvasText;
    }
  }
</style>
