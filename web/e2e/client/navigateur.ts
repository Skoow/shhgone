// Ce que Node n'a pas du navigateur, pour le client web de messagerie.

/** Web Locks simulés, une instance par navigateur ; seul le mode `ifAvailable` est servi (etat.ts). */
export function fauxVerrous(): LockManager {
  const tenus = new Set<string>();
  return {
    async request(nom: string, o: LockOptions, f: (l: Lock | null) => Promise<void> | void) {
      if (o.ifAvailable !== true) throw new Error("mode_non_simule");
      if (tenus.has(nom)) return f(null);
      tenus.add(nom);
      try {
        return await f({ name: nom, mode: "exclusive" });
      } finally {
        tenus.delete(nom);
      }
    },
  } as unknown as LockManager;
}


/**
 * Fenêtre simulée pour le transport (environnement node) : `online` sur `globalThis`, `document`
 * avec `visibilityState` ; `montrer(false)` cache la page, `montrer(true)` la remontre. À poser
 * avec `vi.stubGlobal` (retiré par `vi.unstubAllGlobals`).
 */
export function fausseFenetre(): { fenetre: EventTarget; document: EventTarget & { visibilityState: string }; montrer: (v: boolean) => void } {
  const fenetre = new EventTarget();
  const document = Object.assign(new EventTarget(), { visibilityState: "visible" });
  return {
    fenetre,
    document,
    montrer(v) {
      document.visibilityState = v ? "visible" : "hidden";
      document.dispatchEvent(new Event("visibilitychange"));
    },
  };
}
