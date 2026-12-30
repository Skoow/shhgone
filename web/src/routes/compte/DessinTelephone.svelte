<script lang="ts">
  // Un téléphone, dessiné par nous : allumé sur une conversation, ou éteint. Il rappelle la forme du modèle déclaré
  // (découpe de l'écran, coins, pliant ouvert), sans marque ni copie. Décor : le texte dit l'état.
  import { allure } from "./allure";

  let { allume, marque = null, modele = null }: { allume: boolean; marque?: string | null | undefined; modele?: string | null | undefined } = $props();
  const a = $derived(allure(marque, modele));
  const l = $derived(a.pliant ? 136 : 80);
  const r = $derived({ ronds: 19, moyens: 14, carres: 6 }[a.coins]);
  const c = $derived(4 + l / 2);
  const bouton = $derived(a.decoupe === "bouton");
  const haut = $derived(bouton ? 18 : 6);
</script>

<svg viewBox="0 0 {l + 8} 160" width={l + 8} height="160" class={{ eteint: !allume }} aria-hidden="true" focusable="false" data-allure="{a.decoupe} {a.coins}{a.pliant ? ' pliant' : ''}">
  <rect class="touche" x="1.5" y="42" width="3" height="13" rx="1.5" />
  <rect class="touche" x="1.5" y="59" width="3" height="13" rx="1.5" />
  <rect class="touche" x={l + 3.5} y="50" width="3" height="20" rx="1.5" />
  <rect class="corps" x="4" y="1" width={l} height="158" rx={r} />
  <rect class="ecran" x="8.5" y={haut} width={l - 9} height={160 - 2 * haut} rx={bouton ? 2 : Math.max(r - 4.5, 2)} />
  {#if a.pliant}<rect class="pli" x={c - 0.5} y="6" width="1" height="148" />{/if}
  {#if a.decoupe === "ilot"}<rect class="camera" x={c - 10} y="11" width="20" height="6" rx="3" />
  {:else if a.decoupe === "encoche"}<path class="camera" d="M{c - 17} 5.5h34c-2 0-2.5 1.2-2.5 3a4 4 0 0 1-4 4h-21a4 4 0 0 1-4-4c0-1.8-.5-3-2.5-3z" />
  {:else if a.decoupe === "point"}<circle class="camera" cx={a.pliant ? 4 + l * 0.75 : c} cy="13.5" r="2.8" />
  {:else}<rect class="prise" x={c - 9} y="8.5" width="18" height="2.5" rx="1.25" /><circle class="rond" cx={c} cy="150.5" r="5.5" />{/if}
  {#if allume}
    <circle class="autre" cx="21" cy="38" r="6" />
    <rect class="autre" x="15" y="54" width="38" height="15" rx="7.5" />
    <rect class="moi" x={l - 45} y="75" width="38" height="15" rx="7.5" />
    <rect class="moi" x={l - 35} y="94" width="28" height="15" rx="7.5" />
    <rect class="autre" x="15" y="115" width="30" height="15" rx="7.5" />
    {#if !bouton}<rect class="barre" x={c - 13} y="147" width="26" height="2.5" rx="1.25" />{/if}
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
  .touche {
    fill: color-mix(in srgb, var(--nuit) 70%, var(--text-3));
  }
  .ecran {
    fill: var(--ciel);
  }
  .camera {
    fill: var(--nuit);
  }
  .prise {
    fill: rgb(255 255 255 / 0.3);
  }
  .rond {
    fill: none;
    stroke: rgb(255 255 255 / 0.4);
    stroke-width: 1.2;
  }
  .pli {
    fill: rgb(var(--fg-rgb) / 0.12);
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
  .eteint .corps,
  .eteint .camera,
  .eteint .touche {
    fill: var(--surface-3);
  }
  .eteint .ecran {
    fill: var(--surface-2);
  }
</style>
