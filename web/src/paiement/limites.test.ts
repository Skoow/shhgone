// Limites des formules (conception du paiement §11) : limitesDe (site) = share.Tier (serveur Go,
// server/internal/share/tier.go) : ouvertures, durées, plus grand palier.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONTENT_MAX, MAX_OPENS, TTL_HOURS, limitesDe } from "../limits";

const GO = readFileSync(new URL("../../../server/internal/share/tier.go", import.meta.url), "utf8");

describe("limites des formules", () => {
  it("gratuit inchangé ; Plus 10 Go, 2 et 3 jours ; Pro 20 Go (D42-81), 7 jours ; 10 ouvertures pour toutes (D42-90)", () => {
    expect(MAX_OPENS).toBe(10);
    expect(limitesDe("free")).toEqual({ contentMax: CONTENT_MAX, ttlHours: TTL_HOURS, maxOpens: MAX_OPENS, palier: 0 });
    expect(limitesDe("plus")).toEqual({ contentMax: 10 * 2 ** 30, ttlHours: [1, 6, 12, 24, 48, 72], maxOpens: 10, palier: 1 });
    expect(limitesDe("pro")).toEqual({ contentMax: 20 * 2 ** 30, ttlHours: [1, 6, 12, 24, 48, 72, 168], maxOpens: 10, palier: 2 });
  });
  it("mêmes valeurs que le serveur (share.Tier)", () => {
    expect(GO).toMatch(/func \(t Tier\) MaxOpensOf\(\) int \{\s*return MaxOpens\s*\}/);
    expect(GO).toMatch(/case t == Plus:\s*return h == 48 \|\| h == 72\s*case t == Pro:\s*return h == 48 \|\| h == 72 \|\| h == 168/);
    expect(GO).toMatch(/PaidBuckets = \[\]int\{81921, 163841, 327681, 491521\}/);
  });
});
