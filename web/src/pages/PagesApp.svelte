<script lang="ts">
  // Pages d'information servies par leur propre fichier HTML (pages séparées) : Sécurité (et
  // « /verify », sa section « Vérifier cette version »), Confidentialité, Conditions,
  // Mentions légales, Signaler, Contact.
  // Seulement la coque (en-tête, menu, pied) et la page : ni moteur de chiffrement, ni
  // compte. Le même composant sert au rendu du build (contenu déjà écrit dans le
  // HTML, pour les moteurs de recherche et l'affichage avant le script) et au navigateur.
  import { router } from "../app/router.svelte";
  import InfoPage from "../routes/InfoPage.svelte";
  import Etat from "../routes/Etat.svelte";
  import type { InfoName } from "../routes/pages/content";
  import Coque from "./Coque.svelte";

  const name = $derived(router.current.name);
</script>

<Coque>
  {#if name === "etat"}
    <Etat />
  {:else if name === "verifier"}
    <!-- « /verify » (ancienne page, citée par les Releases, le README et la spec §28.4) : la page
         Sécurité, ouverte à sa section « Vérifier cette version ». -->
    <InfoPage name="securite" section="verifier" />
  {:else}
    <InfoPage name={name as InfoName} />
  {/if}
</Coque>
