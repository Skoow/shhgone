// Offres du compte (offres.ts) : coffre privé et appareil réunis par les octets du pass, état
// gardé ici seulement (aucune requête). Parcours « Pass et compte » de la conception du paiement
// §6.4 qui ne dépendent que de l'état du serveur : fin de période, révocation (remboursement,
// litige, exploitant, suppression du compte depuis un autre appareil).
import { describe, expect, it } from "vitest";
import type { EtatGarde, PassGarde } from "../paiement/pass";
import { offresDe, passConnus } from "./offres";
import { passEnEntree } from "./pass";
import { priveVide } from "./vaults";

const pass = (n: number, o: Partial<PassGarde> = {}): PassGarde => ({ id: `id${n}`, pass: new Uint8Array(32).fill(n), offre: "plus", jours: 30, moyen: "crypto", enAttente: false, cree: n, ...o });
const etat = (o: Partial<EtatGarde> = {}): EtatGarde => ({ etat: "payee", offre: "plus", fin: "2026-12-29", droits: [], jour: "2026-11-28", ...o });
const AUJ = "2026-11-28";

describe("passConnus", () => {
  it("appareil et coffre réunis sans doublon (l'enregistrement de l'appareil d'abord) ; commande en attente exclue", () => {
    const a = pass(1);
    const b = pass(2);
    const attente = pass(3, { enAttente: true });
    const prive = { ...priveVide(), pass: [passEnEntree({ ...a, id: "autre" }), passEnEntree(b)] };
    expect(passConnus(prive, [a, attente]).map((g) => g.id)).toEqual(["id1", "id2"]);
    expect(passConnus(undefined, [attente])).toEqual([]);
  });
});

describe("offresDe", () => {
  it("la fin lue au serveur (état gardé) fait foi ; sans état gardé, fin inconnue", async () => {
    const l = await offresDe([pass(1), pass(2)], async (id) => (id === "id1" ? etat({ fin: "2027-01-28" }) : null), AUJ);
    expect(l).toEqual([
      { id: "id1", offre: "plus", fin: "2027-01-28", offert: false },
      { id: "id2", offre: "plus", fin: null, offert: false },
    ]);
  });

  it("fin de période, révocation (remboursement, litige, exploitant, compte supprimé ailleurs), paiement non abouti : plus d'offre", async () => {
    const etats: Record<string, EtatGarde> = {
      id1: etat({ fin: AUJ }), // fin exclue : aujourd'hui n'est plus valable
      id2: etat({ etat: "revoquee", fin: AUJ }),
      id3: etat({ etat: "non_aboutie" }),
      id4: etat({ etat: "inconnue", fin: null, offre: null }), // purgé
    };
    expect(await offresDe([pass(1), pass(2), pass(3), pass(4)], async (id) => etats[id] ?? null, AUJ)).toEqual([]);
  });

  it("pass payé, pass d'avant D42-44 (moyen carte) et accès offert ; Pro d'abord", async () => {
    const l = await offresDe(
      [pass(1), pass(2, { moyen: "carte" }), pass(3, { offre: "pro", moyen: "offert" })],
      async (id) => (id === "id1" ? etat() : id === "id3" ? etat({ offre: "pro" }) : null),
      AUJ,
    );
    expect(l.map((a) => [a.id, a.offert])).toEqual([
      ["id3", true],
      ["id1", false],
      ["id2", false],
    ]);
  });
});
