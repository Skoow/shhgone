// Lecture du son et de l'image d'un appel dans les éléments <audio> et <video> (Appel.svelte).
// Pur DOM, sans état propre (tests : appel-media.test.ts).
//
// Le son de chaque participant est joué par un <audio> à lui, jamais muet, toujours monté (même
// écran réduit), avec un flux qui ne porte QUE la piste audio (Participant.son, salon/appel.ts) :
// WebKit (Safari, et tous les navigateurs de l'iPhone) laisse muet un élément dont le flux porte
// aussi une piste vidéo sans image. Si le navigateur refuse la lecture (politique de lecture
// automatique), on le dit : bouton « Activer le son », qui relance la lecture sur un geste.

/** Ce qu'on utilise d'un élément média (HTMLMediaElement). */
export type Lecteur = Pick<HTMLMediaElement, "srcObject" | "play" | "paused">;

/**
 * Pose `flux` sur l'élément s'il a changé, puis demande la lecture (sans effet si elle a déjà
 * lieu). `bloque` : appelé avec vrai si le navigateur refuse la lecture sans geste
 * (NotAllowedError), avec faux quand elle a repris.
 */
export function lire(el: Lecteur, flux: MediaStream | null, bloque?: (oui: boolean) => void): void {
  if (el.srcObject !== flux) el.srcObject = flux;
  if (!flux) return;
  let p: Promise<void> | undefined;
  try {
    p = el.play();
  } catch (e) {
    if (refus(e)) bloque?.(true);
    return;
  }
  void p?.then(
    () => bloque?.(false),
    (e: unknown) => {
      if (refus(e)) bloque?.(true);
      // AbortError (flux remplacé pendant le chargement) : la lecture suivante le reprend.
    },
  );
}

/** Temps entre deux regards de `veiller`. */
export const VEILLE_MS = 3000;

/**
 * Son qui ne démarre pas : l'élément reste sans données (readyState < 2) alors que sa piste en
 * reçoit (ni muette, ni finie). Mesuré dans WebKit sous Linux, sous charge (7 appels sur 26) : le
 * son arrive, l'élément ne joue jamais ; flux retiré puis reposé, il joue (4 fois sur 4). Regardé toutes les 3 s,
 * rebranché au second regard de suite dans cet état. Rend l'arrêt.
 */
export function veiller(el: Lecteur & Pick<HTMLMediaElement, "readyState">, bloque?: (oui: boolean) => void): () => void {
  let deja = false;
  const id = setInterval(() => {
    const flux = el.srcObject as MediaStream | null;
    const piste = flux?.getAudioTracks()[0];
    const sansDonnees = el.readyState < 2 && piste?.readyState === "live" && !piste.muted;
    if (sansDonnees && deja) {
      el.srcObject = null;
      lire(el, flux, bloque);
    }
    deja = sansDonnees && !deja;
  }, VEILLE_MS);
  return () => clearInterval(id);
}

/**
 * Relance tous les éléments arrêtés, sur un geste de l'utilisateur (« Activer le son »). Vrai si
 * tout joue maintenant.
 */
export async function relancer(els: Iterable<Lecteur>): Promise<boolean> {
  const r = await Promise.allSettled([...els].filter((el) => el.srcObject && el.paused).map((el) => el.play()));
  return r.every((x) => x.status === "fulfilled");
}

/** Champs qui ouvrent le clavier à l'écran. */
const SAISIE = new Set(["text", "search", "email", "url", "tel", "password", "number"]);
type Actif = { tagName?: string; type?: string; isContentEditable?: boolean; readOnly?: boolean; blur?: () => void };

/**
 * Appel entrant : ferme le clavier à l'écran s'il est ouvert, en retirant le focus du champ de
 * saisie (blur), sans le donner à autre chose (la carte de l'appel est annoncée par ailleurs).
 * Rien si le focus est ailleurs (un bouton, la page). Vrai si un champ a été quitté.
 */
export function fermerClavier(doc: { activeElement: unknown }): boolean {
  const a = doc.activeElement as Actif | null;
  if (!a || typeof a.blur !== "function") return false;
  const tag = a.tagName?.toUpperCase();
  const saisie = a.isContentEditable === true || tag === "TEXTAREA" || (tag === "INPUT" && SAISIE.has((a.type ?? "text").toLowerCase()));
  if (!saisie || a.readOnly === true) return false;
  a.blur();
  return true;
}

function refus(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { name?: unknown }).name === "NotAllowedError";
}
