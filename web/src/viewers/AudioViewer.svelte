<script lang="ts">
  // Audio reçu (UI §9.8) : <audio controls> natif. « Voir seulement » : sans téléchargement
  // dans les contrôles, menu contextuel neutralisé (dissuasion, spec §34).
  import { stallGuard } from "./stall";

  type Props = { url: string; label: string; viewOnly: boolean; onerror: () => void };
  let { url, label, viewOnly, onerror }: Props = $props();

  // Un vocal enregistré par MediaRecorder (webm) n'écrit pas sa durée : le lecteur affiche
  // 0:00 sans fin et la barre ne se déplace pas. Saut au-delà de la fin, le temps que le
  // navigateur lise tout et connaisse la durée, puis retour au début.
  function duree(e: Event) {
    const a = e.currentTarget as HTMLAudioElement;
    if (a.duration !== Infinity) return;
    const retour = () => {
      if (a.duration === Infinity) return;
      a.removeEventListener("durationchange", retour);
      a.currentTime = 0;
    };
    a.addEventListener("durationchange", retour);
    a.currentTime = Number.MAX_SAFE_INTEGER;
  }
</script>

<audio
  controls
  src={url}
  aria-label={label}
  preload="metadata"
  controlslist={viewOnly ? "nodownload" : undefined}
  onerror={onerror}
  onloadedmetadata={duree}
  use:stallGuard={{ onstall: onerror }}
  oncontextmenu={viewOnly ? (e) => e.preventDefault() : undefined}
></audio>

<style>
  audio {
    display: block;
    width: min(100%, 520px);
    color-scheme: dark;
  }
</style>
