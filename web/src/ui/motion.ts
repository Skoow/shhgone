// Mouvement (UI §7.5, §7.6). Aucune bibliothèque.
const REDUCE = "(prefers-reduced-motion: reduce)";

/** Lue à chaque appel : la préférence peut changer pendant la visite. */
export function reducedMotion(): boolean {
  try {
    return globalThis.matchMedia?.(REDUCE).matches === true;
  } catch {
    return false;
  }
}
