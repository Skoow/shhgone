// Appel à deux d'une conversation, avec un vrai WebRTC (micro et caméra simulés par Chromium) : le
// son et l'image arrivent, en direct puis par notre vrai relais quand l'un des deux masque son
// adresse IP. Messages, « occupé » et appel manqué : engine/messagerie/tests/appels.rs.
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import type { Page } from "@playwright/test";
import { test } from "./appel-banc";
import type { Banc } from "./appels-page/main";
import { expect } from "./fixtures";

test.skip(({ browserName }) => browserName !== "chromium", "micro et caméra simulés : Chromium");
test.use({
  launchOptions: { ...(process.env.PW_LOCAL_CHROMIUM === "1" ? { executablePath: "/opt/pw-browsers/chromium" } : {}), args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] },
});

const PAGE = "http://localhost:9/";
let script: string;
test.beforeAll(async () => {
  const r = await build({
    configFile: false,
    logLevel: "error",
    build: { write: false, lib: { entry: fileURLToPath(new URL("./appels-page/main.ts", import.meta.url)), formats: ["iife"], name: "essai" } },
  });
  const sortie = (Array.isArray(r) ? r[0]! : r) as { output: { type: string; code?: string }[] };
  script = sortie.output.find((x) => x.type === "chunk")!.code!;
});

type Fenetre = typeof window & { banc: Banc; ouvrirBanc(relais: unknown, masque: readonly boolean[]): void };
const mesurer = (page: Page, i: number) => page.evaluate((n) => (window as Fenetre).banc.mesurer(n), i);

// Direct : tout sauf le relais (candidatPermis, e2e/client/appel.ts). « srflx », l'adresse que le relais
// renvoie en STUN, est une connexion directe aussi : la CI la retient parfois, le poste jamais.
for (const [nom, masque, chemin] of [
  ["direct", [false, false], ["host", "srflx", "prflx"]],
  ["adresse IP masquée par un seul des deux : relais", [false, true], ["relay"]],
] as const)
  test(`appel vidéo à deux, ${nom} : son et image reçus des deux côtés, caméra coupée puis remise, raccroché`, async ({ page, relais }) => {
    test.setTimeout(120_000);
    const username = `${Math.floor(Date.now() / 1000) + 600}:${"0".repeat(32)}`;
    const credential = createHmac("sha1", readFileSync(relais.secretFile, "utf8").trim()).update(username).digest("base64");
    await page.route(PAGE, (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><title>Essai</title>" }));
    await page.goto(PAGE);
    await page.addScriptTag({ content: script });
    await page.evaluate(([x, m]) => (window as Fenetre).ouvrirBanc(x, m), [{ urls: [relais.url], username, credential, ttlS: 600, gratuit: false, attenteS: 0 }, masque] as const);
    await page.evaluate(() => (window as Fenetre).banc.appeler(true));
    await expect.poll(() => page.evaluate(() => (window as Fenetre).banc.sonne())).toBe(true);
    await page.evaluate(() => (window as Fenetre).banc.decrocher());
    for (const i of [0, 1]) {
      await expect.poll(async () => (await mesurer(page, i)).images, { timeout: 60_000 }).toBeGreaterThan(20);
      await expect.poll(async () => (await mesurer(page, i)).energie, { timeout: 30_000 }).toBeGreaterThan(0);
      const m = await mesurer(page, i);
      expect(m.octetsSon).toBeGreaterThan(1_000);
      expect(m.chemin).toHaveLength(2);
      for (const c of m.chemin) expect(chemin as readonly string[]).toContain(c);
    }
    // Caméra de l'appelant coupée : plus d'image chez l'autre, le son continue ; remise : l'image revient.
    await page.evaluate(() => (window as Fenetre).banc.camera(0));
    await page.waitForTimeout(1_000);
    const coupe = await mesurer(page, 1);
    await expect.poll(async () => (await mesurer(page, 1)).octetsSon).toBeGreaterThan(coupe.octetsSon + 1_000);
    expect((await mesurer(page, 1)).images - coupe.images).toBeLessThan(5);
    await page.evaluate(() => (window as Fenetre).banc.camera(0));
    await expect.poll(async () => (await mesurer(page, 1)).images, { timeout: 30_000 }).toBeGreaterThan(coupe.images + 20);

    await page.evaluate(() => (window as Fenetre).banc.raccrocher());
    await expect.poll(() => page.evaluate(() => [0, 1].map((i) => (window as Fenetre).banc.etat(i)))).toEqual(["aucun", "aucun"]);
    expect(await page.evaluate(() => (window as Fenetre).banc.connexionsFermees())).toBe(true);
    const pistes = await page.evaluate(() => (window as Fenetre).banc.pistes());
    expect(pistes.length).toBeGreaterThanOrEqual(4);
    expect(new Set(pistes)).toEqual(new Set(["ended"]));
  });
