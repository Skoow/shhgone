<script lang="ts">
  // Accueil (« / », « /en ») : la coque et la page, écrites au build (référencement) puis
  // remplacées au montage par la page vivante.
  import Coque from "../pages/Coque.svelte";
  import Accueil from "./Accueil.svelte";
</script>

<Coque><Accueil /></Coque>
