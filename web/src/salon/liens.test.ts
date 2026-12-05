// Liens du salon (liens.ts) : lecture du fragment, et détection d'un lien de gestion dans un texte
// tapé ou collé dans la conversation (32 : il ne part jamais dans un message).
import { afterEach, describe, expect, it, vi } from "vitest";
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
describe("lien de l'onglet", () => {
  afterEach(() => vi.unstubAllGlobals());
  function memoire(): Map<string, string> {
    const m = new Map<string, string>();
    vi.stubGlobal("sessionStorage", { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) });
    return m;
  }
  it("garde l'invitation, la relit, l'oublie", () => {
    const m = memoire();
    const frag = invitation.slice(invitation.indexOf("#"));
    garderPourOnglet(frag);
    expect(lienDeLOnglet()).toBe(frag);
    expect([...m.values()]).toEqual([frag]);
    oublierLienOnglet();
    expect(lienDeLOnglet()).toBeNull();
    expect(m.size).toBe(0);
  });
  it("ne garde jamais un lien de gestion ni une forme fausse ; relit seulement une forme juste", () => {
    const m = memoire();
    garderPourOnglet(gestion.slice(gestion.indexOf("#")));
    garderPourOnglet("#cabc");
    garderPourOnglet(invitation);
    expect(m.size).toBe(0);
    m.set("shhdrop-salon-lien", "#c" + "x".repeat(10));
    expect(lienDeLOnglet()).toBeNull();
  });
  it("stockage refusé : rien n'est gardé, aucune erreur", () => {
    const refus = () => {
      throw new Error("refus");
    };
    vi.stubGlobal("sessionStorage", { getItem: refus, setItem: refus, removeItem: refus });
    expect(() => garderPourOnglet(invitation.slice(invitation.indexOf("#")))).not.toThrow();
    expect(lienDeLOnglet()).toBeNull();
    expect(() => oublierLienOnglet()).not.toThrow();
  });
});
