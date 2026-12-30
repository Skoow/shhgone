<script lang="ts">
  // Coque des pages à contenu écrit au build (pages d'information, accueil) : en-tête, menu, pied,
  // titre d'onglet et référencement de la route. Comme l'application (App.svelte, UI §12.1), un
  // « # » n'est jamais gardé dans l'adresse ni l'historique ; retiré au chargement (demarrer.ts) et
  // s'il est collé ensuite.
  import type { Snippet } from "svelte";
  import { retirerDiese } from "../app/link";
  import { router } from "../app/router.svelte";
  import { applySeo } from "../app/seo";
  import { setScreenTitle } from "../app/title";
  import { getLang } from "../i18n/i18n.svelte";
  import AppShell from "../ui/AppShell.svelte";

  let { children }: { children: Snippet } = $props();

  $effect(() => {
    void getLang();
    const name = router.current.name;
    setScreenTitle(name);
    applySeo(name);
  });
</script>

<svelte:window onhashchange={retirerDiese} />

<AppShell>
  {@render children()}
</AppShell>
