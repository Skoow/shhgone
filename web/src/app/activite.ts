// Activités en cours qui empêchent le reverrouillage du code d'accès après inactivité (décision du
// propriétaire du 6 décembre, campagne d'essais, n° 11 : « sauf appel ou envoi en cours »).
// Un simple compteur en mémoire : l'envoi (app/wakelock.ts, pris pendant l'envoi) et l'appel
// (routes/salon/Appel.svelte) le tiennent ; les pièces du salon en cours d'envoi sont lues par une
// sonde (salon/salon.svelte.ts) ; salon/verrou.svelte.ts le lit. Rien n'est gardé.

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
