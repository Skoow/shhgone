// Arrière-plan causé par l'app elle-même (décision du propriétaire du 16 décembre, verrou
// d'ouverture, app/verrou.svelte.ts) : la feuille d'une cérémonie de passkey, le sélecteur de
// fichier ou l'appareil photo font passer la page en arrière-plan sur téléphone ; le verrou leur
// laisse 5 min de plus que le délai. Module sans dépendance : account/webauthn.ts l'utilise sans importer le compte.
let ceremonies = 0;
let fichier = -Infinity;
/** Un champ de fichier ouvre le sélecteur ou l'appareil photo dans ce délai. */
const FICHIER_MS = 3_000;

/** Cérémonie de passkey : `f` est appelée tout de suite (dans le geste). */
export async function pendantCeremonie<T>(f: () => Promise<T>): Promise<T> {
  ceremonies++;
  try {
    return await f();
  } finally {
    ceremonies--;
  }
}

/** Appui sur un champ de fichier, à l'instant `mono` (horloge monotone). */
export function noterFichier(mono: number): void {
  fichier = mono;
}

// Appel en cours (salon/salon.svelte.ts) : l'app est utilisée, jamais verrouillée (décision du
// propriétaire du 19 décembre).
let appel: (() => boolean) | null = null;
export function brancherAppel(f: (() => boolean) | null): void {
  appel = f;
}
export const enAppel = (): boolean => appel?.() ?? false;

/** Page passée en arrière-plan à l'instant `mono` : à cause de l'app ? */
export const causeeParLApp = (mono: number): boolean => ceremonies > 0 || mono - fichier < FICHIER_MS;

/** Tests : état remis à zéro. */
export function _remettre(): void {
  ceremonies = 0;
  fichier = -Infinity;
}
