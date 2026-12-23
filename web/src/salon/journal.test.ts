// Journal gardé sur l'appareil (journal.ts) : un message effacé par le serveur (0x0E) part de la
// base `shhdrop-salon` avec ses annexes (réactions, modifications, retraits). Vrai moteur pour
// encoder les enveloppes ; base relue octet par octet après l'écriture (preuve.ts, faux IndexedDB).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeIndexedDB, type FakeIdb } from "../storage/fake-idb.test-helper";
import { loadSalonEngine, type Enveloppe, type Message, type SalonEngine } from "./engine";
import { apresRenouvellement, apresRetrait, sansLePlusAncien, sansMessage, sansRepeterProfil } from "./journal";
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

const profil = (seq: number, siege: number, pseudo: string) => entree(seq, siege, { ...env(seq, { k: "profil", pseudo, couleur: 1, avatar: null }), regle: 0 });

describe("profils répétés et journal plein", () => {
  it("dix retours : le premier et le dernier profil restent, ceux des autres sièges aussi", () => {
    let j: EntreeJournal[] = [profil(1, 2, "Noe")];
    for (let n = 2; n < 12; n++) j = sansRepeterProfil([...j, profil(n, 1, "Lina")], 1, dec);
    expect(j.map((e) => e.seq)).toEqual([1, 2, 11]);
  });
  it("pseudonyme changé : rien n'est retiré, son rang compte", () => {
    const j = [profil(1, 1, "Lina"), profil(2, 1, "Lea"), profil(3, 1, "Lea")];
    expect(sansRepeterProfil(j, 1, dec)).toBe(j);
  });
  it("journal plein : le plus ancien message part avec ses annexes, jamais un profil", () => {
    expect(sansLePlusAncien([profil(1, 1, "Lina"), ...journal()], dec).map((e) => e.seq)).toEqual([1, 11, 14, 15]);
  });
});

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

  it("sourdine et dernier avertissement gardés ; un état écrit avant eux se lit sans", async () => {
    const e: EtatGarde = { etat: new Uint8Array([1]), jeton: "J".repeat(43), siege: 0, nonce: new Uint8Array(16), dernierSeq: 1, depart: 0, dernierR: 0, places: 4, journal: [], carnet: [], silence: 0, averti: null };
    const i = await indexEtat(e.jeton);
    const averti = { finMs: 1_796_000_000_000, seuil: 15 };
    await ecrireEtat(i, { ...e, silence: 1_796_000_000_000, averti }, Date.now() + 3_600_000);
    expect(await lireEtat(i)).toMatchObject({ silence: 1_796_000_000_000, averti });
    await ecrireEtat(i, { ...e, silence: undefined, averti: undefined } as never, Date.now() + 3_600_000);
    expect(await lireEtat(i)).toMatchObject({ silence: 0, averti: null });
  });

  it("base relue après l'écriture : ni le message effacé ni ses annexes", async () => {
    const etat = (journal: EntreeJournal[]): EtatGarde => ({ etat: new Uint8Array([1]), jeton: "J".repeat(43), siege: 0, nonce: new Uint8Array(16), dernierSeq: 15, depart: 0, dernierR: 0, places: 4, journal, carnet: [], silence: 0, averti: null });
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

describe("apresRetrait", () => {
  const enc = (e: Enveloppe) => S.encoder(e);
  // Siège 1 : auteur du message 1 (une pièce) et de sa modification ; siège 2 : une réaction.
  function salon(): EntreeJournal[] {
    return [
      entree(20, 1, env(1, { k: "piece", r: new Uint8Array(32).fill(0xab), piece: new Uint8Array(16).fill(7), palier: 1, nom: "contrat-secret.pdf", mime: "application/pdf", taille: 1000, sorte: "fichier", dureeMs: null })),
      entree(21, 2, env(2, { k: "texte", x: "autre message gardé" })),
      entree(22, 2, env(3, { k: "reaction", cible: id(1), emoji: "👍" })),
      entree(23, 1, env(4, { k: "modif", cible: id(1), x: "texte modifié secret" })),
      entree(24, 2, env(5, { k: "reponse", cible: id(1), x: "réponse gardée" })),
      entree(25, 1, env(6, { k: "retrait", cible: id(1) })),
    ];
  }

  it("talon à la place du message, réactions et modifications parties, retrait et réponses gardés", () => {
    const j = salon();
    const partis = [j[0]!, j[2]!, j[3]!];
    const r = apresRetrait(j, id(1), 1, 2, dec, enc);
    expect(r.journal.map((e) => e.seq)).toEqual([20, 21, 24, 25]);
    const talon = S.decoder(r.journal[0]!.env);
    expect(talon).toEqual({ id: id(1), heureMs: 1_796_000_000_000, regle: 2, message: { k: "texte", x: "…" } });
    expect(r.journal[0]!.siege).toBe(1);
    for (const e of partis) expect(e.env.every((b) => b === 0)).toBe(true);
    // Les modifications ne sont pas à moi (siège 2) : rien à retirer du serveur.
    expect(r.aRetirer).toEqual([]);
  });

  it("l'auteur retire aussi ses modifications du serveur (0x02), jamais les réactions", () => {
    expect(apresRetrait(salon(), id(1), 1, 1, dec, enc).aRetirer).toEqual([23]);
  });

  it("le retrait effacé par le serveur (0x0E) emmène le talon ; celui d'un autre siège, jamais", () => {
    const r = apresRetrait(salon(), id(1), 1, 2, dec, enc).journal;
    expect(sansMessage(r, 25, dec).map((e) => e.seq)).toEqual([21, 24]);
    // Retrait forgé par le siège 2 pour le message 1 du siège 1 : le message reste.
    const j = [...salon().slice(0, 2), entree(26, 2, env(7, { k: "retrait", cible: id(1) }))];
    expect(sansMessage(j, 26, dec).map((e) => e.seq)).toEqual([20, 21]);
  });

  it("retrait d'un autre que l'auteur : rien ne change", () => {
    const j = salon();
    const r = apresRetrait(j, id(1), 2, 2, dec, enc);
    expect(r.journal).toBe(j);
    expect(r.aRetirer).toEqual([]);
    expect(S.decoder(j[0]!.env).message.k).toBe("piece");
  });

  it("base relue après l'écriture : ni texte, ni nom de fichier, ni clé de pièce, ni modification", async () => {
    const etat = (journal: EntreeJournal[]): EtatGarde => ({ etat: new Uint8Array([1]), jeton: "K".repeat(43), siege: 2, nonce: new Uint8Array(16), dernierSeq: 25, depart: 0, dernierR: 0, places: 4, journal, carnet: [], silence: 0, averti: null });
    const i = await indexEtat("K".repeat(43));
    await ecrireEtat(i, etat(apresRetrait(salon(), id(1), 1, 2, dec, enc).journal), Date.now() + 3_600_000);
    const relu = await lireEtat(i);
    const messages = relu!.journal.map((e) => S.decoder(e.env).message);
    expect(messages).toEqual([
      { k: "texte", x: "…" },
      { k: "texte", x: "autre message gardé" },
      { k: "reponse", cible: id(1), x: "réponse gardée" },
      { k: "retrait", cible: id(1) },
    ]);
    const tout = relu!.journal.map((e) => Array.from(e.env)).flat();
    const contient = (aiguille: Uint8Array) => {
      for (let k = 0; k + aiguille.length <= tout.length; k++) if (aiguille.every((b, n) => tout[k + n] === b)) return true;
      return false;
    };
    const utf8 = (t: string) => new TextEncoder().encode(t);
    expect(contient(utf8("contrat-secret"))).toBe(false);
    expect(contient(utf8("modifié secret"))).toBe(false);
    expect(contient(new Uint8Array(32).fill(0xab))).toBe(false);
    // Octets bruts de la base (faux IndexedDB) : sans le contenu en clair.
    const bruts: number[] = [];
    const ramasser = (v: unknown): void => {
      if (v instanceof Uint8Array) bruts.push(...v);
      else if (v instanceof ArrayBuffer) bruts.push(...new Uint8Array(v));
      else if (typeof v === "string") bruts.push(...utf8(v));
      else if (v && typeof v === "object") for (const w of Object.values(v)) ramasser(w);
    };
    for (const stores of idb.raw().values()) for (const st of stores.values()) for (const v of st.values()) ramasser(v);
    expect(bruts.length).toBeGreaterThan(0);
    const dansBruts = (a: Uint8Array) => {
      for (let k = 0; k + a.length <= bruts.length; k++) if (a.every((b, n) => bruts[k + n] === b)) return true;
      return false;
    };
    expect(dansBruts(utf8("contrat-secret"))).toBe(false);
    expect(dansBruts(utf8("modifié secret"))).toBe(false);
  });
});

it("renouvellement : la dernière règle d'effacement reste, tout le reste d'avant part", () => {
  const j = [entree(1, 1, env(1, { k: "regle", regle: 1 })), entree(2, 1, env(2, { k: "regle", regle: 3 })), entree(3, 1, env(3, { k: "texte", x: "a" })), entree(9, 1, env(4, { k: "texte", x: "b" }))];
  expect(apresRenouvellement(j, 5, dec).map((e) => e.seq)).toEqual([2, 9]);
});
