<script lang="ts">
  // Avatar rond (conception compte §21.15.1, §21.15.3) : la photo du profil (octets du coffre,
  // adresse blob: locale libérée au changement) ou l'initiale du pseudo, en clair sur la couleur de
  // l'app. Décoratif : le nom accessible est porté par ce qui l'entoure.
  /** `cercle` : un anneau autour (page Compte). */
  type Props = { photo: Uint8Array | null; name: string; size?: number; cercle?: boolean };
  let { photo, name, size = 36, cercle = false }: Props = $props();
  const url = $derived(photo ? URL.createObjectURL(new Blob([photo as Uint8Array<ArrayBuffer>], { type: "image/jpeg" })) : null);
  $effect(() => {
    const u = url;
    return () => {
      if (u) URL.revokeObjectURL(u);
    };
  });
  const initial = $derived([...name.trim()][0]?.toLocaleUpperCase() ?? "");
</script>

<span class={["av", { cercle }]} style:--av="{size}px" aria-hidden="true">
  {#if url}<img src={url} alt="" width={size} height={size} />{:else}{initial}{/if}
</span>

<style>
  .av {
    display: inline-grid;
    place-items: center;
    flex: none;
    width: var(--av);
    height: var(--av);
    overflow: hidden;
    border-radius: 50%;
    background: linear-gradient(160deg, color-mix(in srgb, var(--accent) 82%, #fff), var(--accent));
    color: var(--on-accent);
    font-weight: 700;
    font-size: calc(var(--av) * 0.46);
    line-height: 1;
  }
  .cercle {
    margin: 6px;
    box-shadow:
      0 0 0 3px var(--surface-1),
      0 0 0 5px color-mix(in srgb, var(--accent) 45%, transparent);
  }
  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
</style>
