<script lang="ts">
  // Sur ordinateur (décision du 25 novembre, conception du compte §19 ; passkey toujours sur le
  // téléphone, D42-59) : ce qui va se passer quand le navigateur montre son QR « utiliser un
  // téléphone ». Encadré court (2 décembre, D42-65) : deux étapes numérotées (liste ordonnée) et
  // une note dans le composant « i » (Bluetooth ; à l'inscription, avec l'autre chemin). Plus de
  // titre (16 décembre, audit visuel B2 : il redisait le bouton). Les numéros des pastilles sont
  // un décor (la liste ordonnée porte l'ordre).
  import { t } from "../../i18n/i18n.svelte";

  type Props = { etapes?: readonly string[]; note?: string };
  let { etapes = [t("account.qr.etape1"), t("account.qr.etape2")], note = t("account.qr.bluetooth") }: Props = $props();
</script>

<div class="indice-qr" data-indice-qr>
  <ol class="etapes" data-indice-etapes>
    {#each etapes as e, i (i)}<li><span class="n" aria-hidden="true">{i + 1}</span><span>{e}</span></li>{/each}
  </ol>
  {#if note}<p class="note-qr info-note" data-indice-note>{note}</p>{/if}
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
  .note-qr {
    margin-block: 0;
  }
  @media (forced-colors: active) {
    .indice-qr,
    .n {
      border: 1px solid CanvasText;
    }
  }
</style>
