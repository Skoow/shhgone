// Verrou de « Mes salons » (D42-70) : ce que le stockage de la liste (partages.svelte.ts), l'écran
// du verrou (verrou.svelte.ts) et le salon (salon.svelte.ts) partagent, en MÉMOIRE seulement : le
// verrou est-il mis sur cet appareil, et K_L (clé non extractible) une fois la liste
// déverrouillée. Sans dépendance, pour que le stockage scelle même quand l'écran du verrou n'est
// pas chargé (page d'un salon).
let cle: CryptoKey | null = null;
let actif: boolean | undefined;
const auditeurs = new Set<() => void>();

export const cleListe = (): CryptoKey | null => cle;
export function poserCle(k: CryptoKey | null): void {
  cle = k;
  if (k)
    for (const f of [...auditeurs])
      try {
        f();
      } catch {
        // un auditeur en échec ne bloque pas le déverrouillage
      }
}
/** undefined : pas encore lu (le stockage le lit avant toute écriture). */
export const verrouActif = (): boolean | undefined => actif;
export function poserActif(v: boolean | undefined): void {
  actif = v;
}
/**
 * Déconnexion (D42-91) : la base du compte, état du code d'accès compris, est effacée ; la
 * mémoire l'oublie aussi (K_L, état lu, et l'écran du code par `surOubli`). Le code d'accès est
 * à refaire après la reconnexion.
 */
const oublis = new Set<() => void>();
export function oublierVerrou(): void {
  cle = null;
  actif = undefined;
  for (const f of [...oublis])
    try {
      f();
    } catch {
      // un auditeur en échec n'empêche pas l'oubli
    }
}
export function surOubli(f: () => void): () => void {
  oublis.add(f);
  return () => void oublis.delete(f);
}
/** Liste déverrouillée : le salon ouvert réécrit son entrée (gardée sans retour pendant le verrou). */
export function surDeverrouillage(f: () => void): () => void {
  auditeurs.add(f);
  return () => void auditeurs.delete(f);
}
