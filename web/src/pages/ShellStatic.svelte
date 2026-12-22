<script lang="ts">
  // Squelette des pages de l'application : la coque sans
  // contenu, écrite au build dans app.html (« /send », « /shares », « /rooms », compte, salon, 404) et s.html (« /s »). Avant
  // l'arrivée du script, la page montre déjà la nuit, l'aurore et le logo au lieu d'un écran vide ;
  // tout ce qui a du texte ou ne marcherait qu'avec le script est caché (base.css,
  // #app[data-squelette]). Le script le remplace au montage (main.ts, open/main.ts), en gardant l'ambiance.
  import AppShell from "../ui/AppShell.svelte";
</script>

<AppShell>{""}</AppShell>
