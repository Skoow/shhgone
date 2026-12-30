// Défi anti-robot (GET /api/captcha) : lu par routes/compte/preuve.ts, résolu par pow.ts.
import { erreur, type Net } from "../account/api";

/** Délai minimal entre la réception du défi et la requête : le serveur refuse avant 3 s ; 100 ms de marge. */
export const DEFI_MIN_MS = 3100;
/** Un défi sert 2 min ; le serveur l'accepte 10 min (captchaTTL). */
export const DEFI_VIE_MS = 120_000;

export type Defi = {
  /** Ce que pow.ts résout (réponse du serveur sans shown_at). */
  challenge: Record<string, unknown>;
  /** Jeton signé de l'heure d'émission, lié au sel du défi. */
  shownAt: string;
  /** Réception (performance.now()) ; jamais comparée à l'horloge du serveur. */
  recu: number;
};

export async function lireDefi(n: Net): Promise<Defi> {
  let r: Response;
  try {
    r = await n.fetch(`${n.origin}/api/captcha`, { credentials: "same-origin", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new Error("reseau");
  }
  if (!r.ok) throw await erreur(r);
  const v: unknown = await r.json().catch(() => null);
  if (typeof v !== "object" || v === null || typeof (v as { shown_at?: unknown }).shown_at !== "string") throw new Error("reponse_invalide");
  const { shown_at, ...challenge } = v as { shown_at: string };
  return { challenge, shownAt: shown_at, recu: performance.now() };
}
