<script lang="ts">
  // L'application chargée à l'adresse d'une page d'information ou de l'accueil (serveur qui ne connaît pas
  // encore les pages séparées) : on demande le fichier de la page (« /security.html »). Déjà sur
  // ce fichier (il manque) : « page introuvable », jamais de boucle.
  import { onMount } from "svelte";
  import NotFound from "../routes/NotFound.svelte";

  const onFile = typeof location !== "undefined" && location.pathname.endsWith(".html");
  onMount(() => {
    // L'accueil (« / », « /en ») : index.html, en.html.
    if (!onFile) location.replace(location.pathname.endsWith("/") ? location.pathname + "index.html" : location.pathname + ".html");
  });
</script>

{#if onFile}<NotFound />{/if}
