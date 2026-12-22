<script lang="ts">
  // Options de l'envoi (UI §9.3, benchmark M4) : durée et ouvertures (phrase « S'efface dans
  // 12 h ou après 1 ouverture… » sur ordinateur), destinataire (interrupteur
  // « Autoriser le téléchargement » ; plus de sous-option du coffre), estimation du temps d'envoi.
  // Mot de passe (D42-28) : interrupteur « Protéger par un mot de passe », désactivé par défaut ;
  // activé, le mot de passe généré, « Générer un autre », « Copier » et le rappel de l'envoyer
  // par un autre moyen.
// `compact` : feuille du téléphone, une ligne d'aide au plus par réglage.
  // Choix payants : plus aucun ici ; une
  // seule ligne discrète dans l'en-tête du composeur ouvre la feuille d'information.
  import { PW_TRIES, TITLE_MAX } from "../index";
  import { PW_BLOCK_HOURS, PW_TRIES_TOTAL } from "../limits";
  import type { Options } from "../flows/options.svelte";
  import { formatTtlHours } from "../i18n/format";
  import { getLang, t } from "../i18n/i18n.svelte";
  import { texteGo } from "../paiement/go";
  import IconButton from "../ui/IconButton.svelte";
  import CopyField from "../ui/CopyField.svelte";
  import { RefreshCw, ShieldAlert, TriangleAlert } from "../ui/Icon";
  import Segmented from "../ui/Segmented.svelte";
  import Stepper from "../ui/Stepper.svelte";
  import Switch from "../ui/Switch.svelte";
  import TextField from "../ui/TextField.svelte";

  type Props = {
    options: Options;
    /** Éléments qui ne pourront pas être ouverts sans téléchargement (spec §34). */
    unviewable: string[];
    compact?: boolean;
    /**
     * Ordinateur large : « controls » (réglages, colonne du milieu) et « summary » (phrase et
     * estimation, colonne de l'envoi) ; « all » ailleurs.
     */
    part?: "all" | "controls" | "summary" | "trust";
    /** D42-81 : Go que ce partage utilisera (x) et Go restants ce mois-ci (n, null si inconnus ici). */
    go?: { x: number; n: number | null };
  };
  let { options, unviewable, compact = false, part = "all", go }: Props = $props();

  const lang = $derived(getLang());
  const ttlLabel = (h: number) => formatTtlHours(h, lang);
  const ttlOptions = $derived(options.limites.ttlHours.map((h) => ({ value: h, label: ttlLabel(h) })));
  // Ouvertures : des cases tant qu'il y en a peu
  // (gratuit : 1 à 5) ; au-delà de 6 (offres Plus et Pro, jusqu'à 10 et 20), un compteur
  // « − n + » plutôt qu'une grille de 10 ou 20 cases. `opensMax` suivra l'offre quand elle existera.
  const opensMax = $derived(options.limites.maxOpens);
  const opensOptions = $derived(Array.from({ length: opensMax }, (_, i) => ({ value: i + 1, label: String(i + 1) })));
  // Formule de ce partage (conception du paiement §11) : seulement si un pass payé est gardé sur
  // cet appareil ; Plus et Pro dépensent un jeton anonyme à la création.
  const formuleOptions = $derived(
    (["free", ...options.formules] as const).map((f) => ({ value: f, label: f === "free" ? t("offers.free") : t(`paid.badge.${f}`) })),
  );
  // Une seule durée quand les deux s'arrondissent pareil (« environ 1 s », pas « 1 s à 1 s »).
  const opensText = $derived(t("options.opens.count", { n: options.maxOpens }));

  // Phrase coupée autour des valeurs pour les mettre en avant, sans HTML dans les textes.
  const parts = $derived.by(() => {
    const ttl = ttlLabel(options.ttlHours);
    const s = t(options.protect ? "options.summary.mdp" : "options.summary", { ttl: "\u0000", opens: "\u0001" });
    return s.split(/(\u0000|\u0001)/).map((p) => (p === "\u0000" ? { b: ttl } : p === "\u0001" ? { b: opensText } : { s: p }));
  });
</script>

{#snippet summary()}
  <p class="summary">
    {#each parts as p, i (i)}{#if "b" in p}<b class="num">{p.b}</b>{:else}{p.s}{/if}{/each}
  </p>
{/snippet}
{#snippet trust()}
  {#if options.protect}
    <p class="line"><ShieldAlert size={16} strokeWidth={1.9} aria-hidden="true" /><span>{t("options.pw.lead")}</span></p>
    <p class="line"><ShieldAlert size={16} strokeWidth={1.9} aria-hidden="true" /><span>{t("options.tries", { n: PW_TRIES, h: PW_BLOCK_HOURS, total: PW_TRIES_TOTAL })}</span></p>
  {/if}
  <!-- Sans mot de passe : la phrase est déjà sous l'interrupteur (pas de répétition, 12 décembre). -->
{/snippet}
<!-- Mot de passe facultatif (D42-28) : désactivé par défaut ; activé, toujours généré (D41-15). -->
{#snippet protection()}
  <div class="block" data-protect>
    <Switch label={t("options.pw.switch")} hint={options.protect ? undefined : t("options.pw.off")} checked={options.protect} onchange={(v) => (options.protect = v)} />
    {#if options.protect}
      <div class="pw" data-pw>
        <!-- « Générer un autre » dans la ligne du mot de passe, plus de texte dessous (retour du
             propriétaire du 11 décembre ; le mot de passe est redit sur « Lien prêt »). -->
        <CopyField label={t("options.pw.label")} value={options.generated}>
          {#snippet action()}
            <IconButton label={t("options.pw.regenerate")} title={t("options.pw.regenerate")} onpress={() => options.regenerate()} data-pw-regenerate><RefreshCw size={18} strokeWidth={1.9} /></IconButton>
          {/snippet}
        </CopyField>
      </div>
    {/if}
  </div>
{/snippet}

{#if part === "summary" || part === "trust"}
  <!-- « trust » (ordinateur, 12 décembre) : sans le résumé, qui redit la durée et les ouvertures
       choisies juste au-dessus. -->
  <div class="sumpart">
    {#if part === "summary"}{@render summary()}{/if}
    <div class="trustpart">{@render trust()}</div>
  </div>
{:else}
<section class={["opts", { compact, dense: part === "controls" }]} aria-labelledby={compact ? undefined : "opts-title"} aria-label={compact ? t("options.title") : undefined}>
  {#if !compact}<h2 id="opts-title" class="h">{t("options.title")}</h2>{/if}

  <!-- Nom du partage : facultatif, dans le manifeste
       chiffré ; le destinataire le voit en titre, l'historique le garde. -->
  <div class="block" data-share-name>
    <TextField
      label={t("options.name.label")}
      bind:value={() => options.title, (v) => (options.title = v)}
      placeholder={t("options.name.placeholder")}
      hint={t("options.name.hint")}
      error={options.titleTooLong ? t("options.name.tooLong", { max: TITLE_MAX }) : undefined}
      autocomplete="off"
      {...{ autocorrect: "off" } as Record<string, string>}
      spellcheck={false}
      translate="no"
      enterkeyhint="done"
    />
  </div>

  <div class="block">
    {#if options.formules.length > 0}
      <div class="ctl" data-formule>
        <span class="cl" aria-hidden="true">{t("options.formule.label")}</span>
        <Segmented label={t("options.formule.label")} options={formuleOptions} bind:value={() => options.formule, (v) => (options.formule = v)} />
        <p class="hint info-note">{t("options.formule.hint")}</p>
        {#if go && options.formule !== "free"}
          <!-- D42-97 : x et n en jetons de 10 Mo, affichés en Go au centième. -->
          <p class={["hint", "go", go.n !== null && go.x > go.n && "over"]} data-go-utilise={go.x}>
            {go.n === null ? t("options.formule.go.sans", { x: texteGo(go.x) }) : t("options.formule.go", { x: texteGo(go.x), n: texteGo(go.n) })}
          </p>
        {/if}
      </div>
    {/if}
    <div class="ctl">
      <span class="cl" aria-hidden="true">{t("options.ttl.label")}</span>
      <!-- Plus de 4 durées (Plus, Pro) : deux rangées égales, jamais plus large que l'écran
           (correctif du 3 décembre : les 7 durées Pro dépassaient sur téléphone). -->
      <Segmented
        label={t("options.ttl.label")}
        options={ttlOptions}
        columns={ttlOptions.length > 4 ? Math.ceil(ttlOptions.length / 2) : undefined}
        bind:value={() => options.ttlHours, (v) => (options.ttlHours = v)}
      />
      <p class="hint info-note">{t("options.ttl.hint")}</p>
    </div>
    <div class="ctl">
      <span class="cl" aria-hidden="true">{t("options.opens.label")}</span>
      {#if opensMax <= 6}
        <Segmented label={t("options.opens.label")} options={opensOptions} columns={opensMax} bind:value={() => options.maxOpens, (v) => (options.maxOpens = v)} />
      {:else}
        <Stepper label={t("options.opens.label")} min={1} max={opensMax} bind:value={() => options.maxOpens, (v) => (options.maxOpens = v)} />
      {/if}
      <p class="hint info-note">{t("options.opens.hint")}</p>
    </div>
  </div>

  <!-- Mot de passe (D42-28) : choisi ici, généré sur l'appareil, montré de nouveau sous le lien
       (« Lien prêt ») s'il est activé. -->
  {@render protection()}
  {#if part === "all" && options.protect}<div class="block">{@render trust()}</div>{/if}

  <div class="block" role="group" aria-labelledby="rights-title">
    <h3 class="h3" id="rights-title">{t("options.rights.label")}</h3>
    <div class="rights">
      <Switch label={t("options.download.label")} hint={t("options.download.hint")} checked={options.allowDownload} onchange={(v) => (options.allowDownload = v)} />
    </div>
    {#if !options.allowDownload && unviewable.length > 0}
      <div class="warn" role="status">
        <TriangleAlert size={16} strokeWidth={1.9} aria-hidden="true" />
        <span>{t("options.download.warn", { n: unviewable.length })}</span>
        <button type="button" class="fix" onclick={() => (options.allowDownload = true)}>{t("options.download.label")}</button>
      </div>
    {/if}
  </div>

  <!-- Résumé en petit, en bas, juste avant le bouton de fin (retour du propriétaire du 11 décembre). -->
  {#if part === "all"}{@render summary()}{/if}
</section>
{/if}

<style>
  .opts {
    display: grid;
    gap: var(--sp-5);
    min-width: 0;
  }
  .compact {
    gap: var(--sp-4);
  }
  /* Colonne du milieu sur grand écran : réglages serrés, tout tient sans défiler. */
  .dense {
    gap: var(--sp-4);
  }
  .dense .block {
    gap: var(--sp-2);
  }
  .dense .h {
    font-size: 1.0625rem;
  }
  .sumpart {
    display: grid;
    gap: var(--sp-3);
  }
  .trustpart {
    display: grid;
    gap: var(--sp-2);
    padding-top: var(--sp-3);
    border-top: 1px solid var(--hair);
  }
  .h {
    font-size: var(--fs-h3);
    font-weight: 640;
    letter-spacing: -0.01em;
  }
  .block {
    display: grid;
    gap: var(--sp-3);
    min-width: 0;
  }
  .summary {
    margin: 0;
    color: var(--text-2);
    font-size: var(--fs-small);
    line-height: 1.4;
    font-weight: 450;
    text-wrap: pretty;
  }
  .compact .summary {
    font-size: var(--fs-small);
  }
  .summary b {
    color: var(--accent-text);
    font-weight: 680;
  }
  .ctl {
    display: grid;
    gap: 6px;
  }
  /* Ouvertures : − 1 + centré dans sa ligne (12 décembre). */
  .ctl > :global(.stepper) {
    justify-self: center;
  }
  .cl {
    color: var(--text-2);
    font-size: var(--fs-small);
    font-weight: 600;
  }
  .hint {
    margin: 0;
    color: var(--text-3);
    font-size: var(--fs-small);
  }
  .h3 {
    font-size: 1rem;
    font-weight: 640;
  }
  .line {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    margin: 0;
    color: var(--text-2);
    font-size: var(--fs-small);
    line-height: 1.45;
  }
  .line > :global(svg) {
    flex: none;
    margin-top: 2px;
    color: var(--accent-text);
  }
  .rights {
    display: grid;
    border-radius: 14px;
  }
  .pw {
    display: grid;
    gap: var(--sp-2);
    justify-items: start;
    min-width: 0;
  }
  .pw > :global(*) {
    max-width: 100%;
  }
  .pw > :global(:first-child) {
    justify-self: stretch;
  }
  /* Valeur à gauche, « Copier » à sa taille (la feuille du téléphone élargit ses boutons). */
  .pw :global(.cf .row > button) {
    flex: none;
    width: auto;
  }
  .warn {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 4px 8px;
    padding: 8px 8px 8px 12px;
    border-radius: 12px;
    background: var(--warn-tint);
    color: var(--text);
    font-size: var(--fs-small);
  }
  .warn > :global(svg) {
    color: var(--warn);
  }
  .fix {
    grid-column: 2;
    justify-self: start;
    min-height: 44px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--warn);
    font: inherit;
    font-weight: 600;
    text-decoration: underline;
    text-underline-offset: 3px;
    cursor: pointer;
  }
  @media (forced-colors: active) {
    .warn {
      border: 1px solid CanvasText;
    }
  }
  .go {
    color: var(--text);
    font-weight: 600;
  }
  .go.over {
    color: var(--danger);
  }
  /* Chaque réglage (nom, durée, ouvertures, offre) tenu par un trait à sa gauche, du libellé à la
     note : on voit où il commence et où il finit (12 décembre) ; les interrupteurs ont leur cadre. */
  [data-share-name],
  .ctl {
    padding-inline-start: 12px;
    border-inline-start: 2px solid rgb(var(--fg-rgb) / 0.12);
  }
</style>
