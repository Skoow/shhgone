<script lang="ts">
  // Bandeau de maintenance programmée (D42-32) : discret, sur toutes les pages (AppShell), à
  // l'heure locale du visiteur ; en mode « redémarrage imminent », il dit de réessayer après.
  // Créations gelées (ADMIN-6) : dit dès le chargement, sans attendre un refus après préparation.
  import { gele, maintenance, texteBandeau } from "../maintenance/etat.svelte";
  import { t } from "../i18n/i18n.svelte";

  const texte = $derived(texteBandeau(maintenance.annonce) || (gele("partages") ? t("maintenance.gel") : ""));
</script>

{#if texte}
  <p class={["maint", { imminente: maintenance.annonce?.imminente === true }]} role="status" data-maintenance-banner>{texte}</p>
{/if}

<style>
  .maint {
    /* ROBUSTESSE-12 : toute la largeur (la règle générale p { max-width: 65ch } le coupait à
       gauche sur ordinateur) ; le texte reste centré. */
    max-width: none;
    margin: 0;
    padding: var(--sp-2) var(--sp-4);
    border-bottom: 1px solid var(--line);
    background: var(--surface-2);
    color: var(--text);
    font-size: var(--fs-small);
    line-height: var(--lh-small);
    text-align: center;
  }
  .imminente {
    background: var(--warn-tint);
  }
</style>
