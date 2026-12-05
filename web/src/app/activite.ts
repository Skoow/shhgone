// Activités en cours qui empêchent le reverrouillage du code d'accès après inactivité (décision du
// propriétaire du 6 décembre, campagne d'essais, n° 11 : « sauf appel ou envoi en cours »).
// Un simple compteur en mémoire : l'envoi (app/wakelock.ts, pris pendant l'envoi) et l'appel
// (routes/salon/Appel.svelte) le tiennent ; salon/verrou.svelte.ts le lit. Rien n'est gardé.

let n = 0;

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
  return n > 0;
}
