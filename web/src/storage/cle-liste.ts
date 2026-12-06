// Clé de la liste de « Salons » (K_L) en MÉMOIRE seulement (décision du propriétaire du 6 décembre :
// code d'accès retiré, confirmation par passkey sur Salons). Ce que le stockage de la liste
// (partages.svelte.ts), la confirmation (salon/confirmation.svelte.ts) et le salon
// (salon/salon.svelte.ts) partagent : le scellé est-il en service (toujours avec un compte sur
// l'appareil), et K_L (clé AES-GCM non extractible) une fois la personne confirmée par sa passkey.
// Sans dépendance, pour que le stockage scelle même quand la confirmation n'est pas chargée (page
// d'un salon). Rien n'est gardé ici ; la clé gardée 60 min sur l'appareil (« Garder 60 min »,
// décision du propriétaire du 6 décembre) est l'affaire de account/liste-gardee.ts : au-delà de
// 60 min sans activité, un rechargement ou un autre onglet redemandent la passkey.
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
        // un auditeur en échec ne bloque pas l'ouverture de la liste
      }
}
/** Retours et noms des salons écrits scellés (compte sur l'appareil) ; undefined : pas encore lu. */
export const scelleActif = (): boolean | undefined => actif;
export function poserActif(v: boolean | undefined): void {
  actif = v;
}
/** Déconnexion : la base du compte est effacée ; la mémoire oublie aussi K_L (et la confirmation, par `surOubli`). */
const oublis = new Set<() => void>();
export function oublierCleListe(): void {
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
/** Liste ouverte : le salon ouvert réécrit son entrée (gardée sans retour tant que la liste était fermée). */
export function surOuverture(f: () => void): () => void {
  auditeurs.add(f);
  return () => void auditeurs.delete(f);
}
