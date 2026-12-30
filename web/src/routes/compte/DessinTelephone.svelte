<script lang="ts">
  // Un téléphone, dessiné par nous : allumé sur une conversation, ou éteint. Décor : le texte dit l'état.
  let { allume }: { allume: boolean } = $props();
</script>

<svg viewBox="0 0 88 160" width="88" height="160" class={{ eteint: !allume }} aria-hidden="true" focusable="false">
  <rect class="corps" x="1" y="1" width="86" height="158" rx="19" />
  <rect class="ecran" x="6" y="6" width="76" height="148" rx="14" />
  <rect class="camera" x="34" y="12" width="20" height="6" rx="3" />
  {#if allume}
    <circle class="autre" cx="20" cy="38" r="6" />
    <rect class="autre" x="13" y="54" width="40" height="15" rx="7.5" />
    <rect class="moi" x="33" y="75" width="42" height="15" rx="7.5" />
    <rect class="moi" x="45" y="94" width="30" height="15" rx="7.5" />
    <rect class="autre" x="13" y="115" width="32" height="15" rx="7.5" />
    <rect class="barre" x="30" y="145" width="28" height="3" rx="1.5" />
  {/if}
</svg>

<style>
  svg {
    display: block;
    margin-inline: auto;
  }
  .corps {
    fill: var(--nuit);
    stroke: rgb(var(--fg-rgb) / 0.2);
    stroke-width: 1.5;
  }
  .ecran {
    fill: var(--ciel);
  }
  .camera {
    fill: var(--nuit);
  }
  .autre {
    fill: var(--surface-1);
  }
  .moi {
    fill: var(--accent);
  }
  .barre {
    fill: rgb(var(--fg-rgb) / 0.35);
  }
  .eteint .corps {
    fill: var(--surface-3);
  }
  .eteint .ecran {
    fill: var(--surface-2);
  }
  .eteint .camera {
    fill: var(--surface-3);
  }
</style>
