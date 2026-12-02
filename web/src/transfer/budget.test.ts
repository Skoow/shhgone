// withBudget : une 429 dont l'attente dépasse l'échéance (quota du jour) reste une limite,
// jamais une « coupure réseau » ; une courte 429 est réessayée ; une coupure trop longue → reseau.
import { describe, expect, it } from "vitest";
import * as api from "./api";
import { LimitError, senderError, withBudget } from "./client";

describe("withBudget", () => {
  it("429 au-delà de l'échéance : refus rendu tel quel (LimitError pour la page)", async () => {
    let n = 0;
    const e = await withBudget(Date.now() + 5_000, {}, async () => {
      n++;
      throw new api.HttpError(429, "limit", undefined, 15_000);
    }).catch((x: unknown) => x);
    expect(n).toBe(1);
    expect(e).toBeInstanceOf(api.HttpError);
    const mapped = senderError(e);
    expect(mapped).toBeInstanceOf(LimitError);
    expect((mapped as LimitError).retryAfterS).toBe(15_000);
  });
  it("coupure qui dure au-delà de l'échéance : reseau", async () => {
    const e = await withBudget(Date.now() + 1_500, {}, async () => {
      throw new TypeError("Failed to fetch");
    }).catch((x: unknown) => x);
    expect((e as Error).message).toBe("reseau");
  });
  it("courte 429 : réessayée", async () => {
    let n = 0;
    const r = await withBudget(Date.now() + 10_000, {}, async () => {
      if (++n === 1) throw new api.HttpError(429, "limit", undefined, 1);
      return "ok";
    });
    expect([r, n]).toEqual(["ok", 2]);
  });
});
