// Défilement vers une section de l'accueil depuis n'importe quel écran, sans « # » dans
// l'adresse (le « # » est réservé aux clés). L'accueil a sa propre page : depuis une autre, elle se
// charge, et la section voulue passe par sessionStorage, le temps d'un chargement ; l'accueil la
// reprend au montage.
import { tick } from "svelte";
import { navigate, router } from "../app/router.svelte";
import { reducedMotion } from "./motion";

const CLE = "shh-section";
const ATTENTE_MS = 2000;

/** Attend que l'élément existe (écran monté), au plus ATTENTE_MS. */
async function trouver(id: string): Promise<HTMLElement | null> {
  const fin = performance.now() + ATTENTE_MS;
  for (;;) {
    const el = document.getElementById(id);
    if (el) return el;
    if (performance.now() > fin) return null;
    await new Promise((r) => requestAnimationFrame(() => r(null)));
  }
}

async function defiler(id: string): Promise<void> {
  await tick();
  const el = await trouver(id);
  if (!el) return;
  // Une image après, pour passer après le retour en haut de la navigation.
  await new Promise((r) => requestAnimationFrame(() => r(null)));
  el.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
  el.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
}

/** Va à la section `id` de l'accueil. */
export async function allerSection(id: string): Promise<void> {
  if (router.current.name === "home") return defiler(id);
  try {
    sessionStorage.setItem(CLE, id);
  } catch {
    // Stockage refusé : l'accueil s'ouvre en haut.
  }
  navigate("/");
}

/** À l'accueil, au montage : reprend la section demandée avant un rechargement. */
export function reprendreSection(): void {
  let id: string | null = null;
  try {
    id = sessionStorage.getItem(CLE);
    sessionStorage.removeItem(CLE);
  } catch {
    return;
  }
  if (id !== null && /^[a-z0-9-]{1,40}$/.test(id)) void defiler(id);
}
