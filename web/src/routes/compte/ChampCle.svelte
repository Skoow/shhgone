<script lang="ts">
  // Saisie de la clé : une case par groupe, collée ou tapée d'un trait ; la case suivante prend le curseur.
  import { t } from "../../i18n/i18n.svelte";
  import GrilleCle from "./GrilleCle.svelte";

  type Props = { value: string; error?: string; hint?: string; el?: HTMLInputElement | undefined; oninput?: () => void };
  let { value = $bindable(), error, hint, el = $bindable(), oninput }: Props = $props();

  const uid = $props.id();
  const cases: (HTMLInputElement | undefined)[] = $state([]);
  const groupes = $derived(value.split("-"));
  const decrit = $derived([hint ? `${uid}-hint` : "", error ? `${uid}-err` : ""].filter(Boolean).join(" ") || undefined);
  $effect(() => void (el = cases[0]));

  function ecrire(i: number, c: HTMLInputElement) {
    const s = c.value.replace(/[\s\-‐-—−]/gu, "");
    const g = Array.from({ length: 8 }, (_, k) => groupes[k] ?? "");
    // Au plus une lettre de trop : frappe au clavier ; davantage : collage ou remplissage.
    const tape = s.length <= 5;
    // Une clé entière collée dans n'importe quelle case part de la première.
    const de = s.length > 20 ? 0 : i;
    // Lettre de trop dans une case pleine : elle va dans la suivante si celle-ci est vide.
    const reste = tape && g[i + 1] ? s.slice(0, 4) : s;
    let k = de;
    for (let p = 0; p === 0 || p < reste.length; p += 4) {
      if (k === 7) {
        g[k] = reste.slice(p);
        break;
      }
      g[k++] = reste.slice(p, p + 4);
    }
    value = g.join("-").replace(/-+$/u, "");
    c.value = g[i]!;
    oninput?.();
    const fin = Math.min(7, de + Math.floor(reste.length / 4));
    if (fin !== i && (!tape || c.selectionStart === c.value.length)) cases[fin]?.focus();
  }
  function touche(i: number, e: KeyboardEvent & { currentTarget: HTMLInputElement }) {
    if (e.key !== "Backspace" || i === 0 || e.currentTarget.value) return;
    e.preventDefault();
    cases[i - 1]?.focus();
  }
</script>

<div class="champ" role="group" aria-label={t("account.key.field")}>
  <label for={uid}>{t("account.key.field")}</label>
  <GrilleCle erreur={!!error}>
    {#snippet une(i)}
      <input
        bind:this={cases[i]}
        id={i ? undefined : uid}
        aria-label={i ? t("account.key.group", { k: i + 1 }) : undefined}
        aria-invalid={error ? "true" : undefined}
        aria-describedby={i ? undefined : decrit}
        value={groupes[i] ?? ""}
        autocomplete="off"
        autocapitalize="characters"
        spellcheck="false"
        oninput={(e) => ecrire(i, e.currentTarget)}
        onkeydown={(e) => touche(i, e)}
      />
    {/snippet}
  </GrilleCle>
  {#if hint}<p id="{uid}-hint" class="info-note">{hint}</p>{/if}
  {#if error}<p id="{uid}-err" class="err" role="alert">{error}</p>{/if}
</div>

<style>
  .champ {
    display: grid;
    gap: var(--sp-2);
  }
  label {
    font-size: var(--fs-small);
    line-height: var(--lh-small);
    font-weight: 600;
    color: var(--text-2);
  }
  p {
    margin: 0;
    font-size: var(--fs-small);
    line-height: var(--lh-small);
  }
  .err {
    color: var(--danger);
  }
</style>
