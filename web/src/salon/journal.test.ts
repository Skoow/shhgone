// Journal gardé sur l'appareil (journal.ts) : un message effacé par le serveur (0x0E) part de la
// base `shhdrop-salon` avec ses annexes (réactions, modifications, retraits). Vrai moteur pour
// encoder les enveloppes ; base relue octet par octet après l'écriture (preuve.ts, faux IndexedDB).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeIndexedDB, type FakeIdb } from "../storage/fake-idb.test-helper";
import { loadSalonEngine, type Enveloppe, type Message, type SalonEngine } from "./engine";
import { sansMessage } from "./journal";
import { ecrireEtat, indexEtat, lireEtat, type EntreeJournal, type EtatGarde } from "./preuve";

let S: SalonEngine;
beforeAll(async () => {
  S = await loadSalonEngine();
});
let idb: FakeIdb;
beforeEach(() => {
  idb = fakeIndexedDB();
  vi.stubGlobal("indexedDB", idb);
});
afterEach(() => vi.unstubAllGlobals());

const id = (n: number) => new Uint8Array(16).fill(n);
const env = (n: number, message: Message): Enveloppe => ({ id: id(n), heureMs: 1_796_000_000_000, regle: 2, message });
const entree = (seq: number, siege: number, e: Enveloppe): EntreeJournal => ({ seq, siege, epoque: 1, env: S.encoder(e), vuMs: null });
const dec = (o: Uint8Array) => S.decoder(o);

function journal(): EntreeJournal[] {
  return [
    entree(10, 1, env(1, { k: "texte", x: "message qui expire" })),
    entree(11, 2, env(2, { k: "texte", x: "autre message gardé" })),
    entree(12, 2, env(3, { k: "reaction", cible: id(1), emoji: "👍" })),
    entree(13, 1, env(4, { k: "modif", cible: id(1), x: "version modifiée qui expire" })),
    entree(14, 0, env(5, { k: "reaction", cible: id(2), emoji: "😂" })),
    entree(15, 1, env(6, { k: "reponse", cible: id(1), x: "réponse gardée" })),
  ];
}

describe("sansMessage", () => {
  it("le message effacé part avec ses réactions et modifications ; le reste, les réponses comprises, reste", () => {
    const j = journal();
    const partis = [j[0]!, j[2]!, j[3]!];
    const apres = sansMessage(j, 10, dec);
    expect(apres.map((e) => e.seq)).toEqual([11, 14, 15]);
    // Octets des entrées retirées mis à zéro.
    for (const e of partis) expect(e.env.every((b) => b === 0)).toBe(true);
  });

  it("une annexe effacée seule (lue par tous puis délai) part seule ; rang inconnu : rien ne change", () => {
    const j = journal();
    expect(sansMessage(j, 12, dec).map((e) => e.seq)).toEqual([10, 11, 13, 14, 15]);
    expect(sansMessage(j, 99, dec)).toBe(j);
  });

  it("entrée illisible : jamais prise pour une annexe", () => {
    const j = [...journal(), { seq: 16, siege: 1, epoque: 1, env: new Uint8Array([1, 2, 3]), vuMs: null }];
    expect(sansMessage(j, 10, dec).map((e) => e.seq)).toEqual([11, 14, 15, 16]);
  });

  it("base relue après l'écriture : ni le message effacé ni ses annexes", async () => {
    const etat = (journal: EntreeJournal[]): EtatGarde => ({ etat: new Uint8Array([1]), jeton: "J".repeat(43), siege: 0, nonce: new Uint8Array(16), dernierSeq: 15, depart: 0, dernierR: 0, places: 4, journal, carnet: [] });
    const i = await indexEtat("J".repeat(43));
    await ecrireEtat(i, etat(sansMessage(journal(), 10, dec)), Date.now() + 3_600_000);
    const relu = await lireEtat(i);
    const textes = relu!.journal.map((e) => S.decoder(e.env).message);
    expect(textes).toEqual([
      { k: "texte", x: "autre message gardé" },
      { k: "reaction", cible: id(2), emoji: "😂" },
      { k: "reponse", cible: id(1), x: "réponse gardée" },
    ]);
    expect(JSON.stringify(textes)).not.toContain("expire");
  });
});
