<script lang="ts">
  // Pseudo du compte (conception compte §21.5, §21.15.2 ; création de compte et page Compte).
  // Liste de règles à cocher, mise à jour à chaque frappe (28 novembre, décision du propriétaire) :
  // lettres et chiffres, longueur, majuscules et minuscules avec les caractères spéciaux
  // (ui/regles-pseudo.ts, mêmes règles que le moteur ; liste découpée le 2 décembre), puis
  // « Disponible » (vérifiée par `verifier` 400 ms après la dernière frappe, seulement quand les
  // deux premières sont tenues : aucune requête pour un pseudo déjà refusé ici), et en
  // information non bloquante « 3 changements sur 12 mois au plus ». Chaque règle a sa coche verte ou
  // sa croix rouge ET son état dit en texte (lecteurs d'écran) ; avant toute frappe, rien n'est
  // coché ni barré.
  // Dans le champ, à droite, un petit carré (rien tant que le champ est vide) : coche blanche sur fond vert quand le pseudo est
  // valide et libre, rond qui tourne pendant la vérification, croix rouge s'il est pris ou
  // invalide. Coche et croix ont une bulle (ui/Tip.svelte : survol, focus clavier, appui ; nommée
  // pour les lecteurs d'écran ; 2 décembre, décision du propriétaire) : « Disponible », « Déjà
  // pris », ou le motif précis du refus (« Caractères non autorisés », « Trop court »…).
  // Sous la liste (16 décembre, audit visuel M1 ; sous le champ depuis le 2 décembre), une ligne
  // rouge avec une petite croix dit le problème que la liste ne dit pas déjà : « Ce pseudo n'est
  // pas disponible », « - et _ doivent être entre deux lettres ou chiffres », refus du moteur.
  // Caractères et longueur : la règle rouge suffit, la ligne n'est lue que par les lecteurs
  // d'écran. Sa place est gardée : rien ne bouge. Rien tant que le champ est vide, rien quand tout
  // va bien (la coche suffit). Région polie (aria-live), reliée au champ par aria-describedby ;
  // une autre région polie dit seulement « Disponible ».
  // Réponses de `verifier` : « libre », « actuel » (pseudo actuel du compte : rien à changer),
  // « pris », « plus_tard » (pas encore d'étape : rien n'est affirmé), un code pseudo_* (message
  // de §39.4) ou « erreur » (rien d'affirmé). Une réponse d'une frappe précédente est ignorée.
  // `error` (venu de l'écran, ex. pseudo_pris à la fin) l'emporte. `relance` : changer sa valeur
  // refait la vérification (étape prête après la frappe).
  import { untrack } from "svelte";
  import { PSEUDO_MAX, PSEUDO_MIN, raisonPseudo, reglesPseudo } from "./regles-pseudo";
  import { t } from "../i18n/i18n.svelte";
  import { Check, Info, X } from "./Icon";
  import Tip from "./Tip.svelte";

  type Props = {
    value?: string;
    verifier: (p: string) => Promise<string>;
    error?: string;
    /** État courant, pour l'écran (bouton d'envoi). */
    onstatut?: (s: string) => void;
    /** Chaque frappe (l'écran efface alors une erreur venue du serveur). */
    onsaisie?: () => void;
    el?: HTMLInputElement | undefined;
    relance?: number;
    autocomplete?: "nickname" | "username";
    /** Ligne « Vu par les membres de vos salons. Corrections libres […], puis 3 changements sur 12 mois au plus. » : dans les
     *  paramètres seulement ; à l'inscription elle n'est pas montrée (demande du propriétaire, 1er décembre). */
    info?: boolean;
  };
  let { value = $bindable(""), verifier, error, onstatut, onsaisie, el = $bindable(), relance = 0, autocomplete = "nickname", info = true }: Props = $props();
  const uid = $props.id();

  // Refus venus de la vérification (serveur, moteur), dits sous le champ ; la bulle du carré
  // prend la forme courte quand il y en a une.
  type Cle = Parameters<typeof t>[0];
  const MESSAGES: Record<string, Cle> = {
    pris: "account.pseudo.taken",
    pseudo_ecritures: "account.err.pseudoEcritures",
    pseudo_reserve: "account.err.pseudoReserve",
    pseudo_caracteres: "account.err.pseudoCaracteres",
    pseudo_longueur: "account.err.pseudoLongueur",
  };
  const BULLES: Record<string, Cle> = { pris: "account.pseudo.tip.taken", pseudo_reserve: "account.pseudo.tip.reserve" };
  // "", "regles" (règles locales non tenues), "verif", "libre", "actuel", "plus_tard", "erreur",
  // ou un code (pris, pseudo_*).
  let statut = $state("");
  let seq = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => clearTimeout(timer));

  const regles = $derived(reglesPseudo(value));
  const vide = $derived(value.trim() === "");
  const reglesOk = $derived(regles.caracteres && regles.longueur);
  /** Règle de forme non tenue (null : aucune, ou champ vide). */
  const raison = $derived(raisonPseudo(value));
  const mine = $derived(
    vide
      ? ""
      : raison !== null
        ? t(`account.pseudo.err.${raison}`, { min: PSEUDO_MIN, max: PSEUDO_MAX })
        : MESSAGES[statut]
          ? t(MESSAGES[statut]!)
          : "",
  );
  const shown = $derived(error || mine);
  /** Motif déjà dit par une règle rouge de la liste : la ligne n'est lue que par les lecteurs d'écran (audit visuel M1). */
  const couverte = $derived(!error && (raison === "caracteres" || raison === "court" || raison === "long"));
  const libre = $derived(statut === "libre" || statut === "actuel");
  /** Refus : règle non tenue (après la frappe), pseudo pris ou refusé par le moteur, erreur de l'écran. */
  const refus = $derived(!!shown || (!vide && !reglesOk) || statut.startsWith("pseudo_"));
  const carre = $derived(vide && !shown ? "vide" : refus ? "ko" : statut === "verif" ? "verif" : libre ? "ok" : "attente");
  const describedBy = $derived([`${uid}-regles`, shown ? `${uid}-err` : ""].filter(Boolean).join(" "));
  /** Texte de la bulle du carré (coche ou croix seulement). */
  const bulle = $derived(
    carre === "ok"
      ? t("account.pseudo.free")
      : carre !== "ko"
        ? ""
        : !error && raison !== null
          ? t(`account.pseudo.tip.${raison}`)
          : !error && BULLES[statut]
            ? t(BULLES[statut]!)
            : shown,
  );

  type Marque = "ok" | "ko" | "neutre" | "verif";
  const marque = (tenue: boolean): Marque => (vide ? "neutre" : tenue ? "ok" : "ko");
  const ETAT_REGLE: Record<Marque, Parameters<typeof t>[0]> = { ok: "account.pseudo.rule.ok", ko: "account.pseudo.rule.ko", neutre: "account.pseudo.rule.wait", verif: "account.pseudo.rule.checking" };

  // Accents (essais du 28 novembre : « Léa » refusé, il fallait tout retaper) : la même chose sans
  // accent proposée d'un geste, si elle respecte les règles de caractères.
  const sansAccent = $derived(value.normalize("NFD").replace(/\p{M}/gu, ""));
  const proposer = $derived(!vide && !regles.caracteres && sansAccent !== value && reglesPseudo(sansAccent).caracteres);
  function prendreSansAccent() {
    value = sansAccent;
    onsaisie?.();
    planifier();
    el?.focus();
  }
  function poser(s: string) {
    statut = s;
    onstatut?.(s);
  }
  function oninput(e: Event) {
    value = (e.currentTarget as HTMLInputElement).value;
    onsaisie?.();
    planifier();
  }
  // Champ monté déjà rempli (étape suivante d'un écran), ou relance demandée : vérifié lui aussi.
  $effect(() => {
    void relance;
    untrack(() => void (value.trim() !== "" && planifier()));
  });
  function planifier() {
    const n = ++seq;
    clearTimeout(timer);
    if (value.trim() === "") return poser("");
    if (!reglesPseudo(value).caracteres || !reglesPseudo(value).longueur) return poser("regles");
    poser("verif");
    const v = value;
    timer = setTimeout(async () => {
      let r: string;
      try {
        r = await verifier(v);
      } catch {
        r = "erreur";
      }
      if (n === seq) poser(r);
    }, 400);
  }
</script>

<div class="field">
  <label for={uid}>{t("account.pseudo")}</label>
  <div class="box">
    <input
      bind:this={el}
      {value}
      {oninput}
      id={uid}
      type="text"
      {autocomplete}
      autocapitalize="off"
      spellcheck="false"
      maxlength={PSEUDO_MAX + 8}
      class={["input", { invalid: refus }]}
      aria-invalid={refus ? "true" : undefined}
      aria-describedby={describedBy}
    />
    {#if bulle}
      <span class="coin">
        <Tip label={bulle} tip={bulle} class="pf-tip" data-pseudo-tip={carre}>{@render marqueCarre()}</Tip>
      </span>
    {:else}
      <span class="coin fixe">{@render marqueCarre()}</span>
    {/if}
  </div>
  <!-- Région polie, sobre : elle ne dit que « Disponible » (ou « vérifié plus tard »). -->
  <p class="sr-only" role="status" data-dispo data-pseudo-status>{libre && !shown ? t("account.pseudo.free") : statut === "plus_tard" ? t("account.pseudo.later") : ""}</p>
  <ul id="{uid}-regles" class="regles" aria-label={t("account.pseudo.rules")} data-pseudo-regles>
    <!-- Trois lignes (demande du propriétaire, 8 décembre) : lettres et chiffres, caractères
         spéciaux permis, longueur. La place de - et _ (entre deux lettres ou chiffres) reste
         vérifiée, mais n'est dite que sous le champ, en rouge, quand elle n'est pas tenue. -->
    {@render regle(marque(regles.lettres), t("account.pseudo.rule.letters"), "lettres")}
    {@render regle(marque(regles.speciaux), t("account.pseudo.rule.special"), "speciaux")}
    {@render regle(marque(regles.longueur), t("account.pseudo.rule.length", { min: PSEUDO_MIN, max: PSEUDO_MAX }), "longueur")}
    <!-- Plus de ligne « Disponible » (retour du propriétaire, 1er décembre) : la coche du carré, dans
         le champ, le dit déjà ; un pseudo pris est dit en phrase sous le champ, et la région polie
         ci-dessus le dit aux lecteurs d'écran. -->
    {#if info}
      <li class="info" data-regle="info">
        <span class="ic" aria-hidden="true"><Info size={14} strokeWidth={2} /></span>
        <span>{t("account.pseudo.rule.info")}</span>
      </li>
    {/if}
  </ul>
  <!-- Sous la liste, place gardée (audit visuel M1) : ni la liste ni le bouton ne bougent quand
       une erreur ou la proposition sans accent paraît. Région polie toujours présente. -->
  <div class="bas">
    <p id="{uid}-err" class="err" aria-live="polite" data-pseudo-err>{#if shown}{#if !couverte}<span class="err-ic" aria-hidden="true"><X size={12} strokeWidth={3} /></span>{/if}<span class={{ "sr-only": couverte }}>{shown}</span>{/if}</p>
    {#if proposer}<p class="proposition"><button type="button" class="lien-bouton" onclick={prendreSansAccent} data-sans-accent>{t("account.pseudo.noAccent", { pseudo: sansAccent })}</button></p>{/if}
  </div>
</div>

{#snippet marqueCarre()}
  <span class={["carre", carre]} aria-hidden="true" data-field-status={carre}>
    {#if carre === "verif"}<span class="spin"></span>{:else if carre === "ok"}<Check size={16} strokeWidth={2.8} />{:else if carre === "ko"}<X size={16} strokeWidth={2.6} />{/if}
  </span>
{/snippet}

{#snippet regle(m: Marque, texte: string, id: string)}
  <li class={["r", m]} data-regle={id} data-etat={m}>
    <span class="ic" aria-hidden="true">
      {#if m === "ok"}<Check size={14} strokeWidth={2.8} />{:else if m === "ko"}<X size={14} strokeWidth={2.6} />{:else if m === "verif"}<span class="spin petit"></span>{/if}
    </span>
    <span>{texte}<span class="sr-only">{` : ${t(ETAT_REGLE[m])}`}</span></span>
  </li>
{/snippet}

<style>
  .field {
    display: grid;
    gap: var(--sp-2);
  }
  /* Erreur et proposition dans la même case : jamais ensemble, la place ne grandit pas. */
  .bas {
    display: grid;
    min-height: calc(var(--fs-small) * var(--lh-small));
  }
  .bas > * {
    grid-area: 1 / 1;
  }
  .proposition {
    margin: 0;
    font-size: var(--fs-small);
    line-height: var(--lh-small);
  }
  .lien-bouton {
    padding: 0;
    border: 0;
    background: none;
    color: var(--accent-text);
    font: inherit;
    font-size: var(--fs-small);
    text-decoration: underline;
    text-underline-offset: 3px;
    cursor: pointer;
  }
  .lien-bouton:focus-visible {
    outline: 2px solid var(--text);
    outline-offset: 2px;
  }
  label {
    font-size: var(--fs-small);
    line-height: var(--lh-small);
    font-weight: 600;
    color: var(--text-2);
  }
  .box {
    position: relative;
    display: grid;
  }
  .input {
    width: 100%;
    min-height: 48px;
    padding: 0 52px 0 var(--sp-4);
    border: 1px solid var(--line-strong);
    border-radius: var(--r-md);
    background: var(--surface-1);
    color: var(--text);
    font: inherit;
    font-size: max(1rem, 16px); /* jamais sous 16 px : iOS zoomerait au focus */
  }
  .input:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
  .input.invalid {
    border-color: var(--danger);
    outline-color: var(--danger);
  }
  /* Le petit carré dans le champ, à droite ; avec une bulle, dans un bouton de 44 px (Tip). */
  .coin {
    position: absolute;
    inset-block: 0;
    inset-inline-end: 3px;
    display: grid;
    place-items: center;
  }
  .coin.fixe {
    inset-inline-end: 12px;
    pointer-events: none;
  }
  .coin :global(.pf-tip) {
    margin: 0;
    border-radius: var(--r-md);
  }
  .carre {
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    border-radius: 7px;
    pointer-events: none;
    box-shadow: inset 0 0 0 1.5px var(--line-strong);
    color: var(--text-3);
    transition:
      background-color var(--dur-fast, 120ms) var(--ease-out, ease-out),
      box-shadow var(--dur-fast, 120ms) var(--ease-out, ease-out);
  }
  .carre.vide {
    box-shadow: none;
  }
  .carre.ok {
    background: var(--accent-text);
    box-shadow: none;
    color: var(--bg, #0b0d12);
  }
  .carre.ko {
    background: var(--danger-tint);
    box-shadow: inset 0 0 0 1.5px var(--danger);
    color: var(--danger);
  }
  .carre.verif {
    box-shadow: none;
  }
  .spin {
    width: 16px;
    height: 16px;
    border: 2px solid currentColor;
    border-right-color: transparent;
    border-radius: 50%;
    animation: pf-spin 0.8s linear infinite;
  }
  .spin.petit {
    width: 11px;
    height: 11px;
    border-width: 1.5px;
  }
  @keyframes pf-spin {
    to {
      transform: rotate(360deg);
    }
  }
  .err {
    display: flex;
    align-items: flex-start;
    gap: var(--sp-2);
    margin: 0;
    font-size: var(--fs-small);
    line-height: var(--lh-small);
    font-weight: 560;
    color: var(--danger);
  }
  .err:empty {
    display: none;
  }
  .err-ic {
    flex: none;
    display: grid;
    place-items: center;
    width: 16px;
    height: 16px;
    margin-top: 2px;
    border-radius: 50%;
    background: var(--danger-tint);
    box-shadow: inset 0 0 0 1.5px var(--danger);
  }
  .regles {
    display: grid;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: var(--fs-small);
    line-height: var(--lh-small);
    color: var(--text-2);
  }
  .regles li {
    display: flex;
    align-items: flex-start;
    gap: var(--sp-2);
  }
  .ic {
    flex: none;
    display: grid;
    place-items: center;
    width: 18px;
    height: 18px;
    margin-top: 1px;
    border-radius: 50%;
    box-shadow: inset 0 0 0 1.5px var(--line-strong);
    color: var(--text-3);
  }
  .r.ok .ic {
    background: var(--accent-text);
    box-shadow: none;
    color: var(--bg, #0b0d12);
  }
  .r.ok {
    color: var(--text);
  }
  .r.ko .ic {
    background: var(--danger-tint);
    box-shadow: inset 0 0 0 1.5px var(--danger);
    color: var(--danger);
  }
  .r.ko {
    color: var(--danger);
  }
  .r.verif .ic {
    box-shadow: none;
  }
  .info {
    color: var(--text-3);
  }
  .info .ic {
    box-shadow: none;
  }
  @media (prefers-reduced-motion: reduce) {
    .spin {
      animation: none;
    }
    .carre {
      transition: none;
    }
  }
  @media (forced-colors: active) {
    .carre,
    .ic {
      border: 1px solid CanvasText;
    }
  }
</style>
