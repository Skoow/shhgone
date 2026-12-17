<script lang="ts">
  // Coque des pages à contenu écrit au build (pages d'information, accueil) : en-tête, menu, pied,
  // titre d'onglet et référencement de la route. Comme l'application (App.svelte, UI §12.1), un
  // « # » (la place des clés) n'est jamais gardé dans l'adresse ni l'historique ; retiré au
  // chargement et s'il est collé ensuite. Navigateur intégré (S4) : laissé, comme dans l'application.
  import type { Snippet } from "svelte";
  import { getDemo } from "../app/demo-hooks";
  import { inAppBrowser, isStandalone } from "../app/env";
  import { scrubAddressBar } from "../app/link";
  import { href, router } from "../app/router.svelte";
  import { applySeo } from "../app/seo";
  import { setScreenTitle } from "../app/title";
  import { getLang } from "../i18n/i18n.svelte";
  import AppShell from "../ui/AppShell.svelte";

  let { children }: { children: Snippet } = $props();
  const demo = getDemo();

  function scrub(): void {
    if (location.hash === "" || inAppBrowser(navigator.userAgent, isStandalone(window)) !== null) return;
    if (!scrubAddressBar(history, location.pathname)) scrubAddressBar(history, href("/"));
  }
  $effect(scrub);

  $effect(() => {
    void getLang();
    const name = router.current.name;
    // L'accueil : « Shhgone · promesse » (title.landing) ; « home » reste le titre de l'envoi.
    setScreenTitle(name === "home" ? "landing" : name);
    applySeo(name);
  });
</script>

<svelte:window onhashchange={scrub} />

{#snippet demoBanner()}
  {#if demo}<demo.Banner />{/if}
{/snippet}

<AppShell banner={demo ? demoBanner : undefined}>
  {@render children()}
</AppShell>
