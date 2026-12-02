<script lang="ts">
  // Sur ordinateur (décision du 25 novembre, conception du compte §19 ; passkey toujours sur le
  // téléphone, D42-59) : ce qui va se passer quand le navigateur montre son QR « utiliser un
  // téléphone ». `titre` : la consigne mise en avant (« Scannez le code… ») ; `texte` : QR,
  // téléphone, Bluetooth. Texte seul ; l'icône est un décor.
  import { QrCode } from "../../ui/Icon";

  let { titre, texte }: { titre?: string; texte: string } = $props();
</script>

<p class="indice-qr" data-indice-qr>
  <span class="ic" aria-hidden="true"><QrCode size={20} strokeWidth={1.8} /></span>
  <span class="txt">{#if titre}<strong class="titre" data-indice-titre>{titre}</strong>{/if}<span>{texte}</span></span>
</p>

<style>
  .indice-qr {
    display: flex;
    align-items: flex-start;
    gap: var(--sp-3);
    margin: 0;
    padding: var(--sp-3) var(--sp-4);
    border: 1px solid var(--hair-2);
    border-radius: 12px;
    background: rgb(255 255 255 / 0.03);
    color: var(--text-2);
    font-size: var(--fs-small);
    line-height: 1.5;
    text-wrap: pretty;
  }
  .txt {
    display: grid;
    gap: var(--sp-1);
  }
  .titre {
    color: var(--text);
    font-size: var(--fs-body);
    font-weight: 600;
    line-height: 1.35;
  }
  .ic {
    display: grid;
    flex: none;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: 9px;
    background: var(--accent-tint);
    color: var(--accent);
  }
  @media (forced-colors: active) {
    .indice-qr {
      border-color: CanvasText;
    }
  }
</style>
