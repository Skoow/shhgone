// Un vocal ou une vidéo enregistrés par MediaRecorder (WebM) n'écrivent pas leur durée : le lecteur affiche
// 0:00 sans fin et sa barre ne se déplace pas. Saut au-delà de la fin, le temps que le navigateur
// lise tout et connaisse la durée, puis retour au début (procédé courant, aucune requête).
export function retrouverDuree(e: Event): void {
  const a = e.currentTarget as HTMLMediaElement;
  if (a.duration !== Infinity) return;
  const retour = () => {
    if (a.duration === Infinity) return;
    a.removeEventListener("durationchange", retour);
    a.currentTime = 0;
  };
  a.addEventListener("durationchange", retour);
  a.currentTime = Number.MAX_SAFE_INTEGER;
}
