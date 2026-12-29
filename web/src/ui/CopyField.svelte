<script lang="ts">
  import { tick, type Snippet } from "svelte";
  import { t } from "../i18n/i18n.svelte";
  import { announce } from "./announce";
  import { copyText } from "./clipboard";
  import { haptic } from "./native";
  import Button from "./Button.svelte";
  import IconButton from "./IconButton.svelte";
  import { Check, Copy, Eye, EyeOff } from "./Icon";

  /**
   * `whole` : valeur montrée en entier, sur plusieurs lignes au besoin (mot de passe : ce qu'on lit = ce qu'on copie).
   * `secret` : masquée à l'arrivée, bouton œil pour l'afficher ou la
   * masquer ; « Copier » copie toujours la vraie valeur, même masquée. Masquée, elle n'est pas
   * lue par les lecteurs d'écran non plus (le bouton dit qu'elle est masquée).
   * `oncopied` : appelé après une copie réussie seulement (pas après le repli de copie à la main).
   */
  /** `action` : petit bouton dans la ligne, avant « Copier » (« Générer un autre » du mot de passe). */
  type Props = { label: string; value: string; whole?: boolean; secret?: boolean; oncopied?: () => void; action?: Snippet; sansCopie?: boolean };
  let { label, value, whole = false, secret = false, oncopied, action, sansCopie = false }: Props = $props();
  let shown = $state(false);
  const hidden = $derived(secret && !shown);
  // Autant de points que de caractères : la longueur n'est pas un secret (elle est fixe).
  const dots = $derived("•".repeat(value.length));

  // Troncature au milieu par CSS seulement (la largeur décide) : une tête qui s'ellipse et une
  // queue fixe. Le texte visible n'est pas sélectionnable : on ne peut pas copier une valeur
  // tronquée ; la copie vient toujours de `value`. Espaces gardées telles quelles (scan UX B5 :
  // l'espace à la jonction tête-queue disparaissait).
  const TAIL = 8;
  const head = $derived(value.length > TAIL ? value.slice(0, -TAIL) : "");
  const tail = $derived(value.length > TAIL ? value.slice(-TAIL) : value);

  const uid = $props.id();
  let copied = $state(false);
  let manual = $state(false);
  let manualInput: HTMLInputElement | undefined = $state();
  let timer: ReturnType<typeof setTimeout> | undefined;

  $effect(() => () => clearTimeout(timer));
  // Nouvelle valeur (« Générer un autre ») : elle n'est pas encore copiée.
  $effect(() => {
    void value;
    copied = false;
  });

  async function copy() {
    const r = await copyText(value);
    clearTimeout(timer);
    if (r === "copied") {
      manual = false;
      copied = true;
      haptic();
      announce(t("copy.done", { label }));
      timer = setTimeout(() => (copied = false), 2000);
      oncopied?.();
    } else {
      // Pas d'API ou refus : la valeur entière est montrée, sélectionnée, pour une copie à la main.
      copied = false;
      manual = true;
      announce(t("copy.manual"));
      await tick();
      manualInput?.focus();
      manualInput?.select();
    }
  }
</script>

<!-- data-copied : retour « Copié » stylable par l'écran qui l'accueille (ticket de « Lien prêt »). -->
<div class="cf" data-copied={copied ? "" : undefined}>
  <span id="{uid}-lbl" class="lbl">{label}</span>
  <div class="row">
    {#if manual}
      <input
        bind:this={manualInput}
        class="val manual"
        readonly
        translate="no"
        spellcheck="false"
        autocomplete="off"
        value={value}
        aria-labelledby="{uid}-lbl"
        aria-describedby="{uid}-hint"
      />
    {:else}
      {#if secret}
        <!-- Œil dans le rectangle de la valeur. -->
        <span class="box">
          {#if hidden}
            <span class="val vis whole masked" translate="no" aria-hidden="true" data-masked>{dots}</span>
          {:else}
            <span class="val vis whole" translate="no" aria-hidden="true">{value}</span>
          {/if}
          <span class="eye">
            <IconButton label={t(shown ? "copy.hide" : "copy.show", { label })} aria-pressed={shown} onpress={() => void (shown = !shown)} data-reveal>
              {#if shown}<EyeOff size={20} strokeWidth={1.75} />{:else}<Eye size={20} strokeWidth={1.75} />{/if}
            </IconButton>
          </span>
        </span>
      {:else if whole}
        <span class="val vis whole" translate="no" aria-hidden="true">{value}</span>
      {:else}
        <span class="val vis" translate="no" aria-hidden="true"><span class="head">{head}</span><span class="tail">{tail}</span></span>
      {/if}
      {#if !hidden}<span class="sr-only">{value}</span>{/if}
    {/if}

    <!-- Nom accessible = texte visible + suffixe masqué (WCAG 2.5.3 : le nom commence par le libellé visible). -->
    {@render action?.()}
    <!-- `sansCopie` : l'écran a déjà son bouton « Copier… » juste dessous (Lien prêt). -->
    {#if !sansCopie}
    <Button variant="secondary" dense onpress={copy}>
      {#snippet icon()}
        {#if copied}<span class="ok" data-copy-check><Check size={20} strokeWidth={2.25} /></span>{:else}<Copy size={20} strokeWidth={1.75} />{/if}
      {/snippet}
      {#if copied}<span class="ok-txt">{t("common.copied")}</span>{:else}{t("common.copy")}{/if}<span class="sr-only">{` ${label}`}</span>
    </Button>
    {/if}
  </div>
  {#if manual}<p id="{uid}-hint" class="hint info-note">{t("copy.manual")}</p>{/if}
</div>

<style>
  .cf {
    min-width: 0; /* dans une grille parente, la valeur tronquée ne doit pas élargir la colonne */
    display: grid;
    gap: var(--sp-2);
  }
  .lbl {
    font-size: var(--fs-small);
    line-height: var(--lh-small);
    font-weight: 600;
    color: var(--text-2);
  }
  .row {
    min-width: 0;
    display: flex;
    align-items: center;
    gap: var(--sp-2);
  }
  .val {
    flex: 1;
    min-width: 0;
    min-height: 48px;
    display: flex;
    align-items: center;
    padding: 0 var(--sp-4);
    border: 1px solid var(--line);
    border-radius: var(--r-md);
    background: var(--surface-1);
    color: var(--text);
    font-family: var(--font-mono);
    font-size: var(--fs-small);
    white-space: nowrap;
    overflow: hidden;
  }
  .vis {
    user-select: none;
    -webkit-user-select: none;
  }
  .head,
  .tail {
    white-space: pre;
  }
  /* Mot de passe : tout collé, sans groupe ni séparateur, plus grand pour être lu et recopié. */
  .whole {
    padding-block: var(--sp-2);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font-size: var(--fs-mono);
    letter-spacing: 0.04em;
  }
  .box {
    position: relative;
    flex: 1;
    min-width: 0;
    display: flex;
  }
  .box .val {
    padding-inline-end: 52px;
  }
  .eye {
    position: absolute;
    inset-block: 0;
    inset-inline-end: 2px;
    display: flex;
    align-items: center;
  }
  /* Œil dans un petit carré : on voit que c'est un bouton. */
  .eye :global(.ib) {
    inline-size: 36px;
    block-size: 36px;
    min-inline-size: 36px;
    min-block-size: 36px;
    border: 1px solid var(--line-strong, var(--line));
    border-radius: var(--r-sm, 8px);
  }
  /* Copié : coche verte qui se dessine et rebondit, à la place de l'icône et du mot « Copier ». */
  .ok {
    display: inline-flex;
    color: var(--accent-text);
    animation: pop 320ms var(--ease-out, ease-out);
  }
  .ok :global(svg path),
  .ok :global(svg polyline) {
    stroke-dasharray: 24;
    stroke-dashoffset: 24;
    animation: draw 300ms 80ms var(--ease-out, ease-out) forwards;
  }
  .ok-txt {
    color: var(--accent-text);
    animation: fade 220ms var(--ease-out, ease-out);
  }
  @keyframes pop {
    0% { transform: scale(0.4); opacity: 0; }
    60% { transform: scale(1.2); opacity: 1; }
    100% { transform: scale(1); }
  }
  @keyframes draw {
    to { stroke-dashoffset: 0; }
  }
  @keyframes fade {
    from { opacity: 0; transform: translateY(2px); }
  }
  @media (prefers-reduced-motion: reduce) {
    .ok,
    .ok-txt,
    .ok :global(svg path),
    .ok :global(svg polyline) {
      animation: none;
      stroke-dashoffset: 0;
    }
  }
  /* Points du masque : plus serrés, même hauteur de ligne que la valeur. */
  .masked {
    letter-spacing: 0.08em;
    color: var(--text-2);
  }
  .head {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .tail {
    flex: none;
  }
  .manual {
    font-size: max(1rem, 16px);
    border-color: var(--line-strong);
  }
  .hint {
    margin: 0;
    font-size: var(--fs-small);
    color: var(--text-3);
  }
</style>
