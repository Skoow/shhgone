// Exclusion : que devient la nouvelle invitation quand le serveur refuse, ou quand sa réponse se perd.
import { expect, it, vi } from "vitest";
import * as api from "./api";
import type { ClientSalon } from "./client";
import type { SalonEngine } from "./engine";
import { exclure } from "./exclusion";

vi.mock("../engine/index", async (orig) => ({ ...(await orig<typeof import("../engine/index")>()), passwordKeyForCreate: async () => new Uint8Array(32) }));

function essai(statut: number | null, appliquee: boolean) {
  const annulees: number[] = [];
  const demandes: number[] = [];
  const c = {
    dernierR: 0,
    v4: false,
    nonceDe: () => new Uint8Array(16),
    jetonGestion: () => new Uint8Array(32),
    preparerRotation() {},
    annulerRotation: () => void annulees.push(1),
    rotationAppliquee: async (r: number) => (demandes.push(r), appliquee),
  } as unknown as ClientSalon;
  const eng = {
    clesSalon: () => ({ vPreuve: () => new Uint8Array(32), free() {} }),
    cleMaitre: () => new Uint8Array(32),
    cleAcces: () => ({ k: new Uint8Array(32), v: new Uint8Array(32) }),
  } as unknown as SalonEngine;
  const net: api.Net = {
    origin: "https://shhgone.test",
    fetch: (async () => {
      if (statut === null) throw new TypeError("coupure");
      return new Response(JSON.stringify({ error: "forbidden" }), { status: statut });
    }) as typeof fetch,
  };
  return { rendu: exclure(net, eng, c, 1), annulees, demandes };
}

it.each([null, 502])("réponse perdue (%s) mais exclusion appliquée : l'invitation est rendue, rien n'est annulé", async (statut) => {
  const e = essai(statut, true);
  const inv = await e.rendu;
  expect(inv.kLien.some((x) => x !== 0)).toBe(true);
  expect(inv.mdp).not.toBe("");
  expect([e.demandes, e.annulees]).toEqual([[1], []]);
});

it("réponse perdue et exclusion jamais appliquée : erreur, rotation annulée", async () => {
  const e = essai(null, false);
  await expect(e.rendu).rejects.toThrow("reseau");
  expect([e.demandes, e.annulees]).toEqual([[1], [1]]);
});

it("refus du serveur : annulée sans rien demander de plus", async () => {
  const e = essai(403, true);
  await expect(e.rendu).rejects.toThrow("forbidden");
  expect([e.demandes, e.annulees]).toEqual([[], [1]]);
});
