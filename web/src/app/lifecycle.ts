// Cycle de vie de la page (UI §12.2, §9.4.6, §9.2.2).

/** Page restaurée du cache « page précédente » : rechargement (aucun état déchiffré ne revient). */
export function reloadIfRestored(w: Window): void {
  w.addEventListener("pageshow", (e) => {
    if ((e as PageTransitionEvent).persisted) w.location.reload();
  });
}

/** Dialogue de sortie du navigateur tant que `active()` est vrai (relu à chaque tentative). */
export function guardUnload(active: () => boolean): () => void {
  const h = (e: BeforeUnloadEvent) => {
    if (!active()) return;
    e.preventDefault();
    e.returnValue = ""; // anciens Chrome et Edge
  };
  window.addEventListener("beforeunload", h);
  return () => window.removeEventListener("beforeunload", h);
}
