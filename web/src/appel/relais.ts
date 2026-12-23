// Identifiants du relais d'appel rendus par le serveur (TURN « REST » ; salon : POST /api/rooms/call ;
// conversations : demande 0x08 sur la connexion des boîtes).
/**
 * `gratuit` : appel gratuit d'un salon (D42-66), coupé par le relais à `ttlS` ; `attenteS` : délai
 * avant le prochain appel gratuit dans ce salon, compté depuis la réponse (0 sinon).
 */
export type Relais = { urls: string[]; username: string; credential: string; ttlS: number; gratuit: boolean; attenteS: number };

const URL_RELAIS = /^turns?:[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?(:[0-9]{1,5})?(\?transport=(udp|tcp))?$/;

/** Réponse du serveur vérifiée, sinon null. */
export function lireRelais(r: Record<string, unknown>): Relais | null {
  const { urls, username, credential, ttl_s: ttlS, gratuit = false, attente_s: attenteS = 0 } = r;
  if (!Array.isArray(urls) || urls.length < 1 || urls.length > 4 || !urls.every((u) => typeof u === "string" && URL_RELAIS.test(u))) return null;
  if (typeof username !== "string" || !/^[0-9]{1,12}:[0-9a-f]{32}$/.test(username) || typeof credential !== "string" || !/^[A-Za-z0-9+/]{27}=$/.test(credential)) return null;
  if (typeof gratuit !== "boolean" || !Number.isSafeInteger(ttlS) || !Number.isSafeInteger(attenteS) || (ttlS as number) < 0 || (attenteS as number) < 0) return null;
  return { urls: urls as string[], username, credential, ttlS: ttlS as number, gratuit, attenteS: attenteS as number };
}
