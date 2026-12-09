// Les chiffres affichés (limits.ts) sont ceux que le serveur impose : on les lit dans le code Go.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BUCKETS, CHUNK, MANIFEST_MAX } from "./engine/pure";
import { UPLOAD_WINDOW_MS } from "./flows/send.svelte";
import { APPEL_ATTENTE_MIN, APPEL_GRATUIT_MIN, APPELS_PAR_JOUR, CONTENT_MAX, GO_PAR_JOUR, GO_PAR_JOUR_RESEAU, MAX_ITEMS, MAX_OPENS, PARTAGE_MIN, PENDING_MAX, PIECES_PAR_SALON_GO, PIECES_SALONS_GO, PW_BLOCK_HOURS, PW_TRIES, PW_TRIES_TOTAL, SALONS, TTL_HOURS, TTL_MAX_HOURS } from "./limits";

const go = (f: string) => readFileSync(new URL(`../../server/internal/${f}`, import.meta.url), "utf8");

describe("limites : mêmes valeurs côté serveur (Go)", () => {
  const service = go("share/service.go");
  const sizing = go("share/sizing.go");
  it("D42-104 : Go gratuits par jour (connexion, réseau), plus de nombre de partages ; envois en préparation à la fois", () => {
    const lim = go("limits/limits.go");
    const gib = (name: string) => Number(new RegExp(`\\b${name}\\s*=\\s*(\\d+) << 30`).exec(lim)?.[1]);
    expect(gib("BytesPer64")).toBe(GO_PAR_JOUR);
    expect(gib("BytesPer48")).toBe(GO_PAR_JOUR_RESEAU);
    expect([GO_PAR_JOUR, GO_PAR_JOUR_RESEAU]).toEqual([4, 12]);
    // Chaque partage gratuit compte au moins 10 Mio (limits.PartageMin) : 409 au plus par jour.
    expect(Number(/\bPartageMin\s*=\s*(\d+) << 20/.exec(lim)?.[1]) * 2 ** 20).toBe(PARTAGE_MIN);
    expect(PARTAGE_MIN).toBe(10 * 2 ** 20);
    expect(Math.floor((GO_PAR_JOUR * 2 ** 30) / PARTAGE_MIN)).toBe(409);
    // Plus aucun nombre de partages gratuits par jour (CreatesPer64, CreatesPer48 retirés).
    expect(lim).not.toMatch(/\bCreatesPer(64|48)\b/);
    // D42-109 : la limite des salons créés du jour par compte est dans le gestionnaire des salons
    // (salon/jour.go), plus dans le limiteur par connexion.
    expect(lim).not.toMatch(/SalonCreatesParCompte|salonCpt/);
    expect(/PendingPer64\s*=\s*(\d+)/.exec(lim)?.[1]).toBe(String(PENDING_MAX));
    expect(/pendingRetry\s*=\s*60 \* time\.Second/.test(lim)).toBe(true); // seuil « en cours » de send.svelte.ts
  });
  it("D42-109 : salons créés par jour et places, par offre", () => {
    const p = go("compte/parametres.go");
    const lu = (nom: string) => {
      const m = new RegExp(`${nom}\\s*=\\s*Limites\\{Salons: (\\d+), Places: (\\d+), Heures: (\\d+)`).exec(p);
      return { parJour: Number(m?.[1]), places: Number(m?.[2]), heures: Number(m?.[3]) };
    };
    expect(lu("limitesGratuit")).toEqual(SALONS.free); // D42-94 : plus de paliers « neuf » ni « confirmé »
    expect(lu("limitesPlus")).toEqual(SALONS.plus);
    expect(lu("limitesPro")).toEqual(SALONS.pro);
    // 20 places au plus (D42-102) : sièges 0 à 19 (salon/api.ts, PLACES_MAX), plafond technique du serveur.
    const placesMax = Number(/export const PLACES_MAX = (\d+);/.exec(readFileSync(new URL("./salon/creation.ts", import.meta.url), "utf8"))?.[1]);
    expect(placesMax).toBe(20);
    expect(/\tnbSieges\s*=\s*(\d+)/.exec(go("salon/salon.go"))?.[1]).toBe(String(placesMax));
    for (const f of ["free", "plus", "pro"] as const) expect(SALONS[f].places).toBe(placesMax);
    // Durées d'un salon (décision du propriétaire du 6 décembre) : celles proposées (DUREES) sont
    // celles du serveur (dureeSalonValide), la plus longue est celle de Pro, et chaque offre en a
    // une dans la liste.
    const durees = (/export const DUREES: readonly Duree\[\] = \[([^\]]*)\];/.exec(readFileSync(new URL("./salon/creation.ts", import.meta.url), "utf8"))?.[1] ?? "").split(",").map(Number);
    expect(durees).toEqual([1, 6, 12, 24, 72, 168]);
    expect(Math.max(...durees)).toBe(SALONS.pro.heures);
    for (const f of ["free", "plus", "pro"] as const) expect(durees).toContain(SALONS[f].heures);
    const eff = go("salon/effacement.go");
    expect(/DureeSalonGratuitHeures\s*=\s*(\d+)/.exec(eff)?.[1]).toBe(String(SALONS.free.heures));
    expect(/DureeSalonMaxHeures\s*=\s*7 \* 24/.test(eff)).toBe(true);
    expect(/h == 3\*24/.test(eff)).toBe(true);
  });
  it("6 décembre : espace des fichiers envoyés dans les salons, par compte et par salon, celui du serveur", () => {
    const p = go("salon/pieces.go");
    const gio = (nom: string) => Number(new RegExp(`\\t${nom}\\s+int64 = (\\d+) << 30`).exec(p)?.[1]);
    expect({ free: gio("BudgetGratuit"), plus: gio("BudgetPlus"), pro: gio("BudgetPro") }).toEqual(PIECES_SALONS_GO);
    expect(Number(/\tBudget int64 = (\d+)/.exec(p)?.[1])).toBe(PIECES_PAR_SALON_GO * 1024 ** 3);
  });
  it("D42-91 : appel gratuit, minutes par appel puis minutes d'attente", () => {
    const a = go("salon/appels.go");
    expect(/AppelGratuitDuree\s*=\s*(\d+) \* time\.Minute/.exec(a)?.[1]).toBe(String(APPEL_GRATUIT_MIN));
    expect(/AttenteGratuite\s*=\s*(\d+) \* time\.Minute/.exec(a)?.[1]).toBe(String(APPEL_ATTENTE_MIN));
  });
  it("campagne d'essais n° 30 : salons avec appels par jour, Plus et Pro", () => {
    const p = go("paiement/appels.go");
    expect(/case Plus:\s*return (\d+)/.exec(p)?.[1]).toBe(String(APPELS_PAR_JOUR.plus));
    expect(/case Pro:\s*return (\d+)/.exec(p)?.[1]).toBe(String(APPELS_PAR_JOUR.pro));
  });
  it("essais de mot de passe (campagne d'essais, n° 22) : par connexion, durée du blocage, filet du total", () => {
    expect(/maxAttempts\s*=\s*(\d+)/.exec(service)?.[1]).toBe(String(PW_TRIES_TOTAL));
    const essais = go("share/essais.go");
    expect(/EssaisParConnexion\s*=\s*(\d+)/.exec(essais)?.[1]).toBe(String(PW_TRIES));
    expect(/BlocageEssais\s*=\s*(\d+) \* time\.Hour/.exec(essais)?.[1]).toBe(String(PW_BLOCK_HOURS));
  });
  it("ouvertures : 1 à MAX_OPENS", () => {
    // Formules payantes : la borne vient de la formule ; gratuit : MaxOpens.
    expect(service).toContain("r.MaxOpens < 1 || r.MaxOpens > t.MaxOpensOf() ||");
    const tier = readFileSync(new URL("../../server/internal/share/tier.go", import.meta.url), "utf8");
    expect(tier).toMatch(/func \(t Tier\) MaxOpensOf\(\) int \{[\s\S]*?\n\treturn MaxOpens\n\}/);
    expect(/\nconst MaxOpens = (\d+)\n/.exec(service)?.[1]).toBe(String(MAX_OPENS));
  });
  it("durées proposées", () => {
    const m = /func validTTL\(h int\) bool \{ return ([^}]*) \}/.exec(service)?.[1] ?? "";
    expect([...m.matchAll(/h == (\d+)/g)].map((x) => Number(x[1]))).toEqual([...TTL_HOURS]);
    expect(Math.max(...TTL_HOURS)).toBe(TTL_MAX_HOURS);
  });
  it("taille : plus grand palier du serveur moins la réserve du manifeste", () => {
    const b = /var Buckets = \[\]int\{([^}]*)\}/.exec(sizing)?.[1] ?? "";
    const goBuckets = b.split(",").map((x) => Number(x.trim()));
    expect(goBuckets).toEqual([...BUCKETS]);
    expect(CONTENT_MAX).toBe(goBuckets.at(-1)! * CHUNK - 4 - MANIFEST_MAX);
  });
  it("éléments par partage (le serveur ne les voit pas : chiffrés dans le manifeste)", () => {
    expect(MAX_ITEMS).toBe(200);
  });
  it("taille : 2 Gio de données ; le plus grand palier est celui de la spec (32 769 morceaux)", () => {
    expect(CONTENT_MAX).toBe(2 ** 31);
    expect(BUCKETS.at(-1)).toBe(32769);
  });
  it("délai d'envoi : 6 h, comme uploadWindow et purgeWindow du serveur", () => {
    expect(/uploadWindow\s*=\s*(\d+) \* 3600/.exec(service)?.[1]).toBe(String(UPLOAD_WINDOW_MS / 3600_000));
    expect(/purgeWindow\s*=\s*(\d+) \* 3600/.exec(service)?.[1]).toBe(String(UPLOAD_WINDOW_MS / 3600_000));
  });
  it("quotas du jour : 4 Gio par connexion (deux partages pleins), 12 Gio par /48 ; abandonnés 12 et 24 Gio", () => {
    const lim = go("limits/limits.go");
    const gib = (name: string) => Number(new RegExp(`\\b${name}\\s*=\\s*(\\d+) << 30`).exec(lim)?.[1]);
    expect(gib("BytesPer64") * 2 ** 30).toBe(2 * CONTENT_MAX);
    expect(gib("BytesPer48")).toBe(3 * gib("BytesPer64"));
    expect([gib("AbandonedPer64"), gib("AbandonedPer48")]).toEqual([12, 24]);
  });
  it("D42-104 : part gratuite du stockage, 50 % par défaut (share.GratuitPartDefaut, config.GratuitPartDefaut)", () => {
    expect(/const GratuitPartDefaut = (\d+)/.exec(go("share/gratuit.go"))?.[1]).toBe("50");
    expect(/const GratuitPartDefaut = (\d+)/.exec(go("config/config.go"))?.[1]).toBe("50");
  });
  it("stockage total par défaut : 200 Gio", () => {
    expect(/StorageMaxBytes: (\d+),/.exec(go("config/config.go"))?.[1]).toBe(String(200 * 2 ** 30));
  });
});

describe("durées de capture", () => {
  it("D42-104 : une seule durée pour toutes les offres, vidéo 5 min, vocal 30 min", async () => {
    const m = await import("./limits");
    expect(m.CAPTURE_MAX_S).toEqual({ video: 300, voice: 1800 });
    expect(Object.keys(m)).not.toContain("CAPTURE_TIER");
    expect(Object.keys(m)).not.toContain("CAPTURE_UPSELL");
  });
  it("salon : vocal de 10 min au plus (spec §39.5), qui tient dans le plus grand palier vocal du serveur", async () => {
    const m = await import("./limits");
    const { VOICE_BPS } = await import("./media/capture");
    expect(m.SALON_VOCAL_MAX_S).toBe(600);
    expect(m.CAPTURE_MAX_S.voice).toBe(1800); // la page d'envoi garde 30 min
    const liste = (s: string | undefined) => s?.split(",").map((x) => Number(x.trim()));
    const PALIERS_VOCAUX = liste(/export const PALIERS_VOCAUX = \[([\d, ]+)\] as const/.exec(readFileSync(new URL("./salon/pieces.ts", import.meta.url), "utf8"))?.[1]) ?? [];
    expect(liste(/var VocalPaliers = \[\]int\{([\d, ]+)\}/.exec(go("salon/pieces.go"))?.[1])).toEqual(PALIERS_VOCAUX);
    expect(PALIERS_VOCAUX).toEqual([1, 16, 80, 160]);
    // Contenu du plus grand palier : un morceau de moins (manifeste), en clair.
    const max = Math.max(...PALIERS_VOCAUX);
    const capacite = (max - 1) * CHUNK;
    const dixMinutes = (m.SALON_VOCAL_MAX_S * VOICE_BPS) / 8;
    expect(dixMinutes).toBe(9_600_000);
    // Marge d'au moins 5 % pour le débit variable et le conteneur.
    expect(capacite).toBeGreaterThan(dixMinutes * 1.05);
    // Le palier vocal d'avant (80) ne tenait pas 10 min à ce débit.
    expect(79 * CHUNK).toBeLessThan(dixMinutes);
  });
});
