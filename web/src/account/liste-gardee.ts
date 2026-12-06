// Clé de la liste de « Salons » (K_L) gardée 60 min sur l'appareil (décision du propriétaire du
// 6 décembre : « Garder 60 min » ; précisions du même jour). Une personne avec un compte qui
// quitte un salon et y revient, passe d'un salon à l'autre ou rouvre la page n'a pas à repasser
// sa passkey si elle n'a pas été inactive 60 min.
// - Gardé (account/persist.ts, base du compte, chiffré AES-256-GCM par la clé non
//   extractible de la base) : K_L, et l'heure de la dernière activité EN HEURE DU SERVEUR, liées
//   au compte (empreinte de h). Jamais K_L en clair, ni dans un autre stockage du navigateur ;
//   jamais la sortie PRF.
// - Fenêtre glissante : chaque visite (liste rouverte au chargement) et chaque activité (au plus
//   une écriture par minute ; un envoi ou un appel en cours compte) remettent 60 min.
// - Heure : celle du serveur (en-tête `Date` des réponses du compte déjà faites au chargement,
//   account/api.ts `heureServeur`), jamais l'horloge de l'appareil : la reculer, l'avancer ou la
//   remettre juste après la dernière activité ne dispense jamais de la passkey. Fuseau horaire et
//   heure d'été sans effet (tout est en ms UTC).
// - Au chargement, la liste n'est rouverte que si l'heure du serveur est connue, ni en retard sur
//   la dernière activité gardée (au-delà de TOLERANCE_MS, granularité d'une seconde de l'en-tête
//   `Date`), ni 60 min ou plus après elle. Sinon (hors ligne, échec, retard, 60 min) :
//   l'enregistrement est effacé et la passkey est demandée.
// Honnêtement : quelqu'un qui prend l'appareil déverrouillé dans les 60 min voit la liste (retours
// d'un clic et noms) sans passkey.
import { INACTIVITE_MS } from "../app/activite";
import { effacerListe, lireActivite, lireListe, sauverActivite, sauverListe } from "./persist";

type Bytes = Uint8Array<ArrayBuffer>;

/** Écart toléré entre deux lectures de l'heure du serveur (en-tête `Date` à la seconde). */
export const TOLERANCE_MS = 2_000;

/** Ouvrir ou effacer, d'après la dernière activité gardée et l'heure du serveur (null : inconnue). */
export function decider(derniere: number | null, serveur: number | null): "ouvrir" | "effacer" {
  if (derniere === null || serveur === null || !Number.isFinite(serveur)) return "effacer";
  if (serveur < derniere - TOLERANCE_MS) return "effacer";
  if (serveur - derniere >= INACTIVITE_MS) return "effacer";
  return "ouvrir";
}

export type Contexte = { idb: IDBFactory; h: Uint8Array; serveur: () => number | null };

/** Confirmation réussie : K_L (copie brute, effacée par l'appelant) et l'heure d'activité. */
export async function garder(x: Contexte, kl: Uint8Array): Promise<void> {
  const t = x.serveur();
  if (t === null) return; // jamais sans l'heure du serveur (la confirmation vient d'en lire une)
  await sauverListe(x.idb, x.h, kl);
  await sauverActivite(x.idb, x.h, t);
}

/** Activité : l'heure du serveur remplace la dernière gardée (la liste doit être gardée). */
export async function noterActivite(x: Contexte): Promise<void> {
  const t = x.serveur();
  if (t === null) return;
  const avant = await lireActivite(x.idb, x.h);
  if (avant === null) return; // rien de gardé (effacé ailleurs) : rien à prolonger
  await sauverActivite(x.idb, x.h, Math.max(avant, t));
}

/**
 * Chargement : K_L gardée (octets bruts, à effacer par l'appelant) si la liste peut se rouvrir ;
 * l'activité repart alors pour 60 min (une visite compte). Sinon null, et tout est effacé.
 */
export async function rouvrir(x: Contexte): Promise<Bytes | null> {
  const derniere = await lireActivite(x.idb, x.h);
  const t = x.serveur();
  if (decider(derniere, t) === "effacer") {
    await effacerListe(x.idb);
    return null;
  }
  const kl = await lireListe(x.idb, x.h);
  if (!kl) {
    await effacerListe(x.idb);
    return null;
  }
  await sauverActivite(x.idb, x.h, Math.max(derniere!, t!));
  return kl;
}

/**
 * Fermeture par inactivité DANS CET ONGLET : l'enregistrement (partagé par les onglets) est
 * effacé, sauf si un autre onglet du même appareil a noté une activité depuis moins de 60 min
 * (heure du serveur) ; il le prolonge alors, et un rechargement rouvrira la liste.
 */
export async function fermer(x: Contexte): Promise<void> {
  const derniere = await lireActivite(x.idb, x.h);
  if (decider(derniere, x.serveur()) === "effacer") await effacerListe(x.idb);
}

export async function effacer(idb: IDBFactory): Promise<void> {
  await effacerListe(idb);
}
