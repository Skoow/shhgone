// Environnement : navigateur pris en charge (UI §9).

/** Capacités exigées avant toute route (UI §9). `Worker` n'est pas exigé (repli anti-robot). */
export function isSupported(g: typeof globalThis): boolean {
  const c = g.crypto as Partial<Crypto> | undefined;
  return (
    typeof c?.subtle === "object" &&
    c.subtle !== null &&
    typeof c.getRandomValues === "function" &&
    typeof g.WebAssembly === "object" &&
    g.WebAssembly !== null &&
    typeof g.Blob?.prototype?.stream === "function" &&
    typeof g.TextDecoder === "function" &&
    typeof g.AbortController === "function"
  );
}
