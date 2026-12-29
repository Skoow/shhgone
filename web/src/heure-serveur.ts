// Heure du serveur, lue dans l'en-tête `Date` des réponses du compte (account/api.ts) : une horloge
// d'appareil en avance ne doit effacer aucune entrée encore active (« Partages », coffre privé).
// Avancée par performance.now(), que changer l'horloge ne touche pas ; en mémoire seulement.
let lue: { date: number; a: number } | null = null;

export function noterHeure(r: Response): void {
  const date = Date.parse(r.headers.get("Date") ?? "");
  if (date > 0) lue = { date, a: performance.now() };
}

/** Millisecondes Unix ; null : aucune réponse du serveur encore reçue. */
export const heureServeur = (): number | null => lue && lue.date + performance.now() - lue.a;
