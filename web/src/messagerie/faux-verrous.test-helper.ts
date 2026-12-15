// Web Locks simulés, pour les tests seulement : une instance par navigateur (deux instances : un
// onglet qui a perdu le verrou). Seul le mode `ifAvailable` est servi (messagerie/etat.ts).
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
