// Clé de la liste de « Salons » (K_L) gardée sur l'appareil (décision du propriétaire du
// 16 décembre : le verrou d'ouverture, app/verrou.svelte.ts, remplace l'effacement après 60 min).
// Gardée (account/persist.ts, base du compte, chiffrée AES-256-GCM par la clé non extractible de la
// base) avec l'empreinte du compte ; jamais K_L en clair, ni dans un autre stockage du navigateur ;
// jamais la sortie PRF. Au chargement, la liste se rouvre sans passkey ; l'écran reste derrière le
// verrou. Honnêtement : c'est un verrou d'écran, la clé reste sur l'appareil.
import { effacerListe, lireListe, retirerActivite, sauverListe } from "./persist";

type Bytes = Uint8Array<ArrayBuffer>;

export type Contexte = { idb: IDBFactory; h: Uint8Array };

/** K_L (copie brute, effacée par l'appelant) gardée pour ce compte. */
export async function garder(x: Contexte, kl: Uint8Array): Promise<void> {
  await sauverListe(x.idb, x.h, kl);
}

/** Chargement : K_L gardée (octets bruts, à effacer par l'appelant), ou null. */
export async function rouvrir(x: Contexte): Promise<Bytes | null> {
  await retirerActivite(x.idb);
  return lireListe(x.idb, x.h);
}

export async function effacer(idb: IDBFactory): Promise<void> {
  await effacerListe(idb);
}
