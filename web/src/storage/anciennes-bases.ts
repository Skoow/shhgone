// Bases et entrées d'onglet de l'ancien service (partages, salons, pass, historiques), effacées à
// chaque démarrage, clé comprise. Les bases du compte (account/persist.ts) et de
// l'appareil (account/appareil.ts) ne sont jamais touchées. deleteDatabase ne crée rien ; une base tenue par un
// autre onglet part dès qu'il la relâche ; aucune erreur ne remonte.
export const BASES_RETIREES: readonly string[] = [
  "shhdrop-history",
  "shhdrop-telechargements",
  "shhdrop-partages",
  "shhdrop-partages-onglet",
  "shhdrop-pass",
  "shhdrop-returns",
  "shhdrop-salon",
  "shhdrop-salon-historique",
];
const ENTREES_RETIREES: readonly string[] = ["shh.og", "shh.ol", "shhdrop-salon-lien"];
const PREFIXE_RETIRE = "shhdrop-partages-onglet:";

export function effacerAnciennesBases(idb: Pick<IDBFactory, "deleteDatabase"> | undefined = globalThis.indexedDB): void {
  for (const nom of BASES_RETIREES) {
    try {
      idb?.deleteDatabase(nom);
    } catch {
      // Navigation privée stricte, stockage refusé.
    }
  }
  try {
    for (const cle of Object.keys(sessionStorage)) if (ENTREES_RETIREES.includes(cle) || cle.startsWith(PREFIXE_RETIRE)) sessionStorage.removeItem(cle);
  } catch {
    // Stockage refusé.
  }
}
