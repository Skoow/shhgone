<script lang="ts">
  // Fenêtre « Chiffrement de bout en bout » (lot 4, 12 décembre) : ouverte par le cadenas à côté
  // du nom du salon. Un code de vérification par membre (le mien en tête), une phrase courte ; on
  // marque un code comparé de vive voix. Les codes ne sont plus dans les Paramètres.
  import { t } from "../../i18n/i18n.svelte";
  import * as S from "../../salon/salon.svelte";
  import { Check } from "../../ui/Icon";

  const vue = S.vue;
  const conv = S.conversation()!;
  const lignes = $derived.by(() => {
    void vue.rev;
    const autres = [...conv.presents].filter((s) => s !== conv.moi).sort((a, b) => a - b);
    return [conv.moi, ...autres]
      .map((s) => {
        const n = conv.nom(s);
        return { s, nom: n.pseudo ?? t("salon.room.participant", { n: n.numero }), couleur: conv.couleur(s), code: S.code(s), verifie: S.verifie(s) };
      })
      .filter((l) => l.code !== null);
  });
</script>

<div class="chiffrement" data-chiffrement>
  <p class="info-note" data-codes-note>{t("salon.code.comparer")}</p>
  <ul>
    {#each lignes as l (l.s)}
      <li class={`c${l.couleur}`} data-code-membre={l.s}>
        <span class="nom"><bdi>{l.nom}</bdi>{#if l.s === conv.moi}{" "}({t("salon.room.you")}){/if}</span>
        <span class="chiffres num" translate="no">{l.code}</span>
        {#if l.s !== conv.moi}
          <button type="button" class="marque" aria-pressed={l.verifie} onclick={() => S.verifier(l.s, !l.verifie)}>
            {#if l.verifie}<Check size={14} strokeWidth={2.5} aria-hidden="true" />{t("salon.code.verifie")}{:else}{t("salon.code.marquer")}{/if}
          </button>
        {/if}
      </li>
    {/each}
  </ul>
</div>

<style>
  .chiffrement {
    display: grid;
    gap: var(--sp-3);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: var(--sp-2);
  }
  li {
    display: grid;
    justify-items: center;
    gap: 2px;
    padding: var(--sp-3);
    border-radius: 12px;
    background: rgb(var(--fg-rgb) / 0.03);
    box-shadow: inset 0 0 0 1px var(--hair);
    text-align: center;
  }
  .nom {
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .chiffres {
    font-family: var(--font-mono, monospace);
    font-variant-numeric: tabular-nums;
    letter-spacing: 0.06em;
    font-size: 1.0625rem;
  }
  .marque {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 44px;
    padding: 0 var(--sp-2);
    border: 0;
    background: transparent;
    color: var(--text-2);
    font: inherit;
    font-size: 0.8125rem;
    text-decoration: underline;
    cursor: pointer;
  }
  .marque[aria-pressed="true"] {
    color: var(--accent-text);
    text-decoration: none;
    font-weight: 600;
  }
  .marque:focus-visible {
    outline: 2px solid var(--accent-text);
    border-radius: 8px;
  }
</style>
