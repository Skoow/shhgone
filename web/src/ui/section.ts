// Défilement vers une section de l'accueil, sans « # » dans l'adresse (le « # » est réservé aux clés).
import { reducedMotion } from "./motion";

/** Va à la section `id`. */
export function allerSection(id: string): void {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
  el.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
}
