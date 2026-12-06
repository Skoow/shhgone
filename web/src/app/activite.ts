// Activités en cours qui empêchent de redemander la passkey après inactivité (décision du
// propriétaire du 6 décembre, campagne d'essais, n° 11 : « sauf appel ou envoi en cours » ; depuis
// la décision du propriétaire du 6 décembre « code d'accès retiré, confirmation par passkey sur
// Salons », elle ne referme plus que la liste de « Salons »).
// Un simple compteur en mémoire : l'envoi (app/wakelock.ts, pris pendant l'envoi) et l'appel
// (routes/salon/Appel.svelte) le tiennent ; les pièces du salon en cours d'envoi sont lues par une
// sonde (salon/salon.svelte.ts) ; salon/confirmation.svelte.ts le lit. Rien n'est gardé.

/**
 * Une heure sans activité (pointeur, clavier, défilement), même onglet visible, sauf pendant un
 * envoi ou un appel (n° 11 ; TRANS-6) : la liste de « Salons » se referme et la passkey est
 * redemandée.
 */
export const INACTIVITE_MS = 60 * 60_000;

let n = 0;
const sondes = new Set<() => boolean>();

/** Ajoute une question « envoi en cours ? » lue à chaque contrôle d'inactivité. */
export function ajouterSonde(f: () => boolean): void {
  sondes.add(f);
}

/** Tient le compteur ; la fonction rendue le relâche (une seule fois). */
export function retenirActivite(): () => void {
  n++;
  let fait = false;
  return () => {
    if (fait) return;
    fait = true;
    n--;
  };
}

/** Vrai pendant un envoi ou un appel. */
export function activiteEnCours(): boolean {
  if (n > 0) return true;
  for (const f of sondes) if (f()) return true;
  return false;
}
