// Limite générale des requêtes de la connexion (429 {"error":"rate"} avec Retry-After ; décision
// du propriétaire du 7 décembre 2026 : 600 requêtes par minute et par connexion, au moins 10 fois
// l'usage le plus intense d'une personne). Sans Svelte ni réseau : chaque client d'API (partages,
// compte, salon, paiement) note ici le refus qu'il reçoit ; un écran qui ne garde que le code du
// refus y relit l'attente. Un seul compteur par connexion côté serveur : une seule échéance ici,
// la plus tardive vue. Rien n'est écrit nulle part (mémoire de la page seulement).

/** Code JSON du refus de la limite générale des requêtes. */
export const CODE_DEBIT = "rate";

let jusqua = 0;

/** Refus 429 « rate » reçu : la connexion est freinée retryS secondes (60 si le serveur ne l'a pas dit). */
export function noterDebit(retryS: number | undefined, now: number = Date.now()): void {
  const s = retryS !== undefined && Number.isFinite(retryS) && retryS > 0 ? retryS : 60;
  jusqua = Math.max(jusqua, now + s * 1000);
}

/** Vrai pour le refus de la limite générale des requêtes (et seulement lui). */
export function estDebit(status: number, code: unknown): boolean {
  return status === 429 && code === CODE_DEBIT;
}

/** Secondes avant que la connexion puisse réessayer (au moins 1). */
export function attenteDebitS(now: number = Date.now()): number {
  return Math.max(1, Math.ceil((jusqua - now) / 1000));
}

/** Tests : oublie l'échéance. */
export function _oublierDebit(): void {
  jusqua = 0;
}
