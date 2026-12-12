<script lang="ts">
  // Nom du salon dans l'en-tête de la conversation (D42-69) : « Salon » tant qu'il n'a pas de nom.
  // Le créateur seul (rôle rendu par le moteur, dans le groupe) a un petit crayon : le nom est
  // nettoyé par le moteur (1 à 40 points de code), puis part dans un Commit MLS chiffré ; il
  // s'affiche ici à l'écho, comme chez tous les membres (et chez qui entrera plus tard : il est
  // dans le contexte du groupe, donné à l'arrivant par son Welcome).
  import { tick } from "svelte";
  import { t } from "../../i18n/i18n.svelte";
  import { announce } from "../../ui/announce";
  import { Check, Pencil, X } from "../../ui/Icon";
  import * as S from "../../salon/salon.svelte";

  /** `apres` : cadenas et sablier, à droite du nom (lot 4, 12 décembre). */
  let { apres }: { apres?: import("svelte").Snippet } = $props();
  const vue = S.vue;
  let edition = $state(false);
  let brouillon = $state("");
  let erreur = $state("");
  let champ: HTMLInputElement | undefined = $state();
  let crayon: HTMLButtonElement | undefined = $state();

  const peutRenommer = $derived(vue.createur && vue.dansLeGroupe);
  /** Points de code du nom tapé, espaces autour retirées (aide seulement : le moteur nettoie et tranche). */
  const longueur = $derived([...brouillon.trim()].length);

  async function ouvrir() {
    brouillon = vue.nom ?? "";
    erreur = "";
    edition = true;
    await tick();
    champ?.focus();
    champ?.select();
  }
  async function fermer() {
    edition = false;
    await tick();
    crayon?.focus();
  }
  // Refus AVANT l'envoi (nom invalide, ancienne version dans le groupe) : dit dans le formulaire.
  // Envoyé : le succès n'est annoncé qu'à l'écho du Commit (`vue.renommage` « accepte »).
  function valider(e: SubmitEvent) {
    e.preventDefault();
    const r = S.renommerSalon(brouillon);
    if (r === "ok" || r === "deja") return void fermer();
    // Deux messages (SALON-ACCES-16) : vide (ou seulement des espaces), ou trop long.
    const vide = r === "invalide" && [...brouillon.trim()].length <= 40;
    erreur = t(vide ? "salon.nom.vide" : r === "invalide" ? "salon.nom.invalide" : r === "ancienne_version" ? "salon.nom.ancienne" : "salon.nom.impossible");
  }
  $effect(() => {
    const r = vue.renommage;
    if (r?.etat === "accepte") announce(t("salon.nom.envoye"));
  });
</script>

{#if edition}
  <form class="nom-ed" onsubmit={valider} data-salon-nom-form>
    <label class="sr" for="salon-nom">{t("salon.nom.label")}</label>
    <!-- 40 points de code après nettoyage : le moteur tranche. Le champ ne coupe plus rien en
         silence (CONV-13 : 41 émojis étaient tronqués à 40 par maxlength, compté en UTF-16) ; un
         compteur s'affiche près de la limite, et un nom trop long est refusé avec un message. -->
    <input id="salon-nom" bind:this={champ} bind:value={brouillon} maxlength="400" autocomplete="off" spellcheck="false" placeholder={t("salon.nom.exemple")} aria-invalid={erreur ? "true" : undefined} aria-describedby={erreur ? "salon-nom-err" : undefined} onkeydown={(e) => e.key === "Escape" && (e.preventDefault(), void fermer())} />
    <button type="submit" class="ic" aria-label={t("salon.nom.enregistrer")}><Check size={18} aria-hidden="true" /></button>
    <button type="button" class="ic" aria-label={t("salon.nom.annuler")} onclick={() => void fermer()}><X size={18} aria-hidden="true" /></button>
    {#if longueur > 30}<span class={["compte", { trop: longueur > 40 }]} aria-live="polite" data-salon-nom-compte>{t("salon.nom.compteur", { n: longueur })}</span>{/if}
    {#if erreur}<p class="err" id="salon-nom-err" role="alert">{erreur}</p>{/if}
  </form>
{:else}
  <div class="nom">
    <h1 tabindex="-1" data-salon-nom>{#if vue.nom}<bdi translate="no">{vue.nom}</bdi>{:else}{t("title.salon")}{/if}</h1>
    {#if vue.renommage?.etat === "attente"}<span class="etat" role="status" data-salon-nom-etat="attente">{t("salon.nom.attente")}</span>{/if}
    {#if peutRenommer}
      <button type="button" class="crayon" bind:this={crayon} aria-label={t(vue.nom ? "salon.nom.renommer" : "salon.nom.nommer")} onclick={() => void ouvrir()} data-salon-renommer><Pencil size={14} aria-hidden="true" /></button>
    {/if}
    {@render apres?.()}
  </div>
  {#if vue.renommage?.etat === "refuse"}<p class="err" role="alert" data-salon-nom-etat="refuse">{t(vue.renommage.raison === "ancienne_version" ? "salon.nom.ancienne" : "salon.nom.abandon")}</p>{/if}
{/if}

<style>
  .nom {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
  }
  h1 {
    margin: 0;
    min-width: 0;
    font-size: 1.0625rem;
    font-weight: 650;
    line-height: 1.25;
    letter-spacing: -0.01em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  h1:focus {
    outline: none;
  }
  .crayon {
    flex: none;
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--text-2);
    cursor: pointer;
  }
  .crayon:hover {
    background: var(--surface-2);
    color: var(--text);
  }
  .crayon:focus-visible,
  .ic:focus-visible {
    outline: 2px solid var(--accent-text);
    outline-offset: 1px;
  }
  .nom-ed {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
    min-width: 0;
  }
  .nom-ed input {
    flex: 1 1 8rem;
    min-width: 0;
    height: 32px;
    padding: 0 8px;
    border: 1px solid var(--hair-2);
    border-radius: 8px;
    background: var(--vessel);
    color: var(--text);
    font: inherit;
    font-size: 1rem;
  }
  .ic {
    flex: none;
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    padding: 0;
    border: 0;
    border-radius: 8px;
    background: var(--surface-2);
    color: var(--text);
    cursor: pointer;
  }
  .compte {
    flex: none;
    color: var(--text-2);
    font-size: 0.8125rem;
    font-variant-numeric: tabular-nums;
  }
  .compte.trop {
    color: var(--danger);
    font-weight: 600;
  }
  .err {
    flex-basis: 100%;
    margin: 0;
    color: var(--danger);
    font-size: 0.8125rem;
  }
  .etat {
    flex: none;
    color: var(--text-3);
    font-size: 0.8125rem;
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
</style>
