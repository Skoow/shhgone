// Liens du salon (liens.ts) : lecture du fragment, et détection d'un lien de gestion dans un texte
// tapé ou collé dans la conversation (32 : il ne part jamais dans un message).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeIndexedDB, type FakeIdb } from "../storage/fake-idb.test-helper";
import { b64u } from "../engine/pure";
import { garderPourOnglet, lienDeLOnglet, lienGestionDans, lienSalon, oublierLienOnglet } from "./liens";

const cle = new Uint8Array(32).map((_, i) => i * 7 + 1);
const gestion = lienSalon("https://shhgone.test", "s", cle);
const invitation = lienSalon("https://shhgone.test", "c", cle);

describe("lienGestionDans", () => {
  it("trouve le lien de gestion seul, entouré de texte, ou sans l'origine", () => {
    for (const t of [gestion, `  ${gestion}\n`, `voici ${gestion} merci`, gestion.slice(gestion.indexOf("#")), "/room" + gestion.slice(gestion.indexOf("#"))]) {
      expect(lienGestionDans(t)).toEqual(cle);
    }
  });

  it("ignore l'invitation, un texte ordinaire, un fragment trop court ou trop long, une autre longueur", () => {
    const frag = gestion.slice(gestion.indexOf("#") + 2);
    for (const t of [invitation, "bonjour", "#s" + frag.slice(1), "#s" + frag + "A", "#salon", "x#s" + b64u(new Uint8Array(31) as Uint8Array<ArrayBuffer>)]) {
      expect(lienGestionDans(t)).toBeNull();
    }
  });

  it("deux liens de gestion : le premier", () => {
    const autre = lienSalon("https://shhgone.test", "s", new Uint8Array(32).fill(9));
    expect(lienGestionDans(`${gestion} ${autre}`)).toEqual(cle);
  });
});

// Décision du propriétaire du 6 décembre (campagne d'essais, n° 4) : lien du salon gardé dans la
// mémoire de l'onglet (sessionStorage), jamais dans l'adresse ; seulement une invitation « #c… ».
// 16 décembre : chiffré par la clé non extractible de la base du salon, jamais en clair.
describe("lien de l'onglet", () => {
  let idb: FakeIdb;
  beforeEach(() => {
    idb = fakeIndexedDB();
    vi.stubGlobal("indexedDB", idb);
  });
  afterEach(() => vi.unstubAllGlobals());
  function memoire(): Map<string, string> {
    const m = new Map<string, string>();
    vi.stubGlobal("sessionStorage", { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) });
    return m;
  }
  const frag = invitation.slice(invitation.indexOf("#"));
  it("garde l'invitation chiffrée (jamais en clair), la relit après un rechargement, l'oublie", async () => {
    const m = memoire();
    await garderPourOnglet(frag);
    const garde = [...m.values()];
    expect(garde).toHaveLength(1);
    expect(garde[0]).not.toContain(frag.slice(2));
    expect(garde[0]).not.toContain(b64u(cle as Uint8Array<ArrayBuffer>));
    // Rechargement : la mémoire du module repart de zéro, la base et l'onglet restent.
    vi.resetModules();
    const relu = await import("./liens");
    expect(await relu.lienDeLOnglet()).toBe(frag);
    relu.oublierLienOnglet();
    expect(await relu.lienDeLOnglet()).toBeNull();
    expect(m.size).toBe(0);
  });
  it("un oubli pendant la garde l'emporte : rien n'est écrit", async () => {
    const m = memoire();
    const g = garderPourOnglet(frag);
    oublierLienOnglet();
    await g;
    expect(m.size).toBe(0);
  });
  it("base effacée (« Se déconnecter ») : le lien gardé ne se relit plus, et aucune clé n'est créée", async () => {
    const m = memoire();
    await garderPourOnglet(frag);
    idb.raw().get("shhdrop-salon")!.get("preuves")!.clear();
    expect(await lienDeLOnglet()).toBeNull();
    expect(idb.raw().get("shhdrop-salon")!.get("preuves")!.size).toBe(0);
    expect(m.size).toBe(1);
  });
  it("ne garde jamais un lien de gestion ni une forme fausse ; relit seulement une forme juste", async () => {
    const m = memoire();
    await garderPourOnglet(gestion.slice(gestion.indexOf("#")));
    await garderPourOnglet("#cabc");
    await garderPourOnglet(invitation);
    expect(m.size).toBe(0);
    m.set("shhdrop-salon-lien", "#c" + "x".repeat(43));
    expect(await lienDeLOnglet()).toBeNull();
  });
  it("stockage refusé : rien n'est gardé, aucune erreur", async () => {
    const refus = () => {
      throw new Error("refus");
    };
    vi.stubGlobal("sessionStorage", { getItem: refus, setItem: refus, removeItem: refus });
    await expect(garderPourOnglet(frag)).resolves.toBeUndefined();
    expect(await lienDeLOnglet()).toBeNull();
    expect(() => oublierLienOnglet()).not.toThrow();
  });
});
