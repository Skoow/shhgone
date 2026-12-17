// Envoi dès l'ajout (spec §41.14, D41-19) sur le vrai serveur : deux fichiers ajoutés, l'envoi
// commence avant le clic ; l'un est retiré pendant son envoi → requête d'effacement, ses
// segments absents du disque, place rendue ; « Chiffrer et envoyer » → le destinataire ne voit
// que l'élément gardé.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { openShare } from "../src/index";
import { expect, test } from "./fixtures";
import { capturePutBodies, openFilePicker, readyHeading, sendButton, protectOn, sleep } from "./send-helpers";

const MIB = 1048576;
const SEG = 48 + 64 * 65552; // segment 0 (avec l'en-tête) ; les suivants : 64 × 65 552 octets

const fill = (n: number, seed: number) => {
  const b = Buffer.alloc(n);
  for (let i = 0; i < n; i += 997) b[i] = (i * seed) & 255;
  return b;
};

async function removeItem(page: Page, name: string) {
  const direct = page.getByRole("button", { name: `Supprimer ${name}` });
  if (await direct.isVisible()) return direct.click();
  await page.getByRole("button", { name: `Actions pour ${name}` }).click();
  await page.getByRole("dialog", { name }).getByRole("button", { name: "Supprimer" }).click();
}

test.describe("fr-FR", () => {
  test.use({ locale: "fr-FR", timezoneId: "Europe/Paris" });

  test("l'envoi commence à l'ajout ; retirer pendant l'envoi efface sur le serveur ; le destinataire ne voit que le gardé", async ({ page, shh }) => {
    test.setTimeout(120_000);
    const puts: number[] = [];
    const erases: unknown[] = [];
    // Chaque PUT après le premier est retardé : l'envoi du second fichier dure.
    await page.route(/\/api\/shares\/segments\/\d+(\?from=\d+)?$/, async (route) => {
      if (route.request().method() === "PUT") {
        puts.push(Number(/segments\/(\d+)/.exec(route.request().url())![1]));
        if (puts.length > 1) await sleep(1500);
      }
      await route.continue().catch(() => undefined);
    });
    page.on("request", (r) => {
      if (new URL(r.url()).pathname === "/api/shares/erase") erases.push(r.postDataJSON());
    });
    // Aucune erreur de page (une boucle d'effets Svelte, par exemple, figerait les lignes).
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(shh.origin + "/send");
    const chooser = openFilePicker(page);
    await (await chooser).setFiles([
      { name: "garde.bin", mimeType: "application/octet-stream", buffer: fill(3 * MIB, 3) },
      { name: "retire.bin", mimeType: "application/octet-stream", buffer: fill(13 * MIB, 7) },
    ]);
    await expect(page.locator("[data-row]")).toHaveCount(2);

    // Avant tout clic : brouillon créé, premier fichier envoyé, second en cours.
    const kept = page.locator("[data-row]").filter({ hasText: "garde.bin" });
    const gone = page.locator("[data-row]").filter({ hasText: "retire.bin" });
    await expect(kept.locator("[data-up]")).toHaveAttribute("data-up", "pret", { timeout: 30_000 });
    await expect(gone.locator("[data-up]")).toHaveAttribute("data-up", "envoi", { timeout: 30_000 });
    await expect(gone.locator("[data-lock] button")).toHaveAccessibleName(/Envoi \d+ %/);
    expect(puts[0]).toBe(0); // garde.bin (3 Mio, petit) : 48 morceaux du segment 0 partagé

    const blobs = join(shh.server.dataDir, "blobs");
    const [file] = readdirSync(blobs);
    expect(file).toBeTruthy();

    await removeItem(page, "retire.bin");
    await expect(page.locator("[data-row]")).toHaveCount(1);
    await expect.poll(() => erases.length, { timeout: 20_000 }).toBe(1);
    // 13 Mio bout à bout après garde.bin (empaquetage contigu, campagne d'essais n° 23) :
    // morceaux 48 à 255, soit la fin du segment 0 puis les segments 1 à 3. Retiré pendant
    // l'envoi de ses premières plages : seul ce qui est parti est effacé (D42-6). Trois envois en
    // vol (PUT_IN_FLIGHT, D42-50) : sa plage du segment 0 et les segments 1 et 2 sont partis
    // (dans un ordre quelconque), le segment 3 jamais. Segments 1 et 2, à lui seul : effacés ;
    // sa plage du segment 0, partagé avec garde.bin : remplacée d'aléa à finalize (void).
    // Machine lente : le segment 3 a pu être commencé (la plage du segment 0 finie), puis
    // interrompu avant d'arriver au serveur ; l'effacement le couvre alors aussi (to: 4), ce qui
    // est le bon côté (CI du 10 décembre). Jamais moins que ce qui est parti.
    const partis = puts.filter((n) => n >= 1).sort((a, b) => a - b);
    expect(partis.slice(0, 2)).toEqual([1, 2]);
    const efface = erases[0] as { from: number; to: number };
    expect(efface.from).toBe(1);
    expect([3, 4]).toContain(efface.to);
    expect(Math.max(...partis)).toBeLessThan(efface.to);
    await expect(page.getByText("Suppression sur le serveur…")).toBeHidden({ timeout: 20_000 });
    // Segments du fichier retiré : absents du disque (relus comme des zéros), le premier intact.
    const raw = readFileSync(join(blobs, file!));
    const removed = raw.subarray(SEG, Math.min(raw.length, SEG + 3 * 64 * 65552));
    expect(removed.every((x) => x === 0)).toBe(true);
    expect(raw.subarray(48, SEG).some((x) => x !== 0)).toBe(true);
    // Place rendue : la jauge ne compte plus que le fichier gardé.
    // Jauge : en tête (téléphone) ou dans la barre d'outils (ordinateur, 12 décembre).
    const jauge = page.locator(".cap, [data-outils] .og").filter({ visible: true });
    await expect(jauge).toContainText("3");
    await expect(jauge).not.toContainText("16");

    await protectOn(page); // D42-28 : mot de passe désactivé par défaut
    await sendButton(page).click();
    await expect(readyHeading(page)).toBeVisible({ timeout: 60_000 });
    const read = async (name: string) => {
    // Mot de passe masqué à l'arrivée : l'œil l'affiche d'abord.
    const g = page.getByRole("group", { name });
    const eye = g.locator("[data-reveal]");
    if ((await eye.count()) > 0 && (await eye.getAttribute("aria-pressed")) !== "true") await eye.click();
    return (await g.locator(".sr-only").first().textContent()) ?? "";
  };
    const link = await read("Lien");
    const password = await read("Mot de passe");
    const o = await openShare(link, password, shh.origin);
    expect(o.manifest.items.map((e) => e.name)).toEqual(["garde.bin"]);
    expect(Buffer.from(await o.item(0)).equals(fill(3 * MIB, 3))).toBe(true);
    await o.done();
    expect(errors).toEqual([]);
  });

  // 20 photos de 1 Mo envoient ≈ 20 Mo (et non 80 Mio de segments à moitié
  // vides) ; un petit élément retiré n'est pas effacé tout de suite (clé oubliée), ses morceaux
  // sont remplacés à finalize ; le destinataire ne le voit pas.
  test("petits fichiers empaquetés : octets envoyés ≈ somme des tailles ; petit retiré invisible pour le destinataire", async ({ page, shh }) => {
    test.setTimeout(180_000);
    // Corps des PUT (Blob depuis A1) : relus dans la page (send-helpers.ts).
    const bodies = await capturePutBodies(page);
    let finalize: Record<string, unknown> | undefined;
    const erases: unknown[] = [];
    page.on("request", (r) => {
      const path = new URL(r.url()).pathname;
      if (path === "/api/shares/erase") erases.push(r.postDataJSON());
      if (path === "/api/shares/finalize") finalize = r.postDataJSON() as Record<string, unknown>;
    });
    await page.goto(shh.origin + "/send");
    const files = Array.from({ length: 20 }, (_, i) => ({ name: `photo-${String(i + 1).padStart(2, "0")}.bin`, mimeType: "application/octet-stream", buffer: fill(1_000_000, i + 2) }));
    await (await openFilePicker(page)).setFiles(files);
    await expect(page.locator("[data-row]")).toHaveCount(20);
    await expect(page.locator("[data-up]:not([data-up=pret])")).toHaveCount(0, { timeout: 60_000 });
    const sum = 20 * 1_000_000;
    await expect.poll(() => bodies.reduce((n, b) => n + b.body.length, 0)).toBeGreaterThanOrEqual(sum);
    const putBytes = bodies.reduce((n, b) => n + b.body.length, 0);
    expect(putBytes).toBeLessThan(sum * 1.06); // morceaux de 64 Kio ; avant : 20 × 4 Mio = 80 Mio
    await removeItem(page, "photo-01.bin");
    await expect(page.locator("[data-row]")).toHaveCount(19);
    await protectOn(page); // D42-28 : mot de passe désactivé par défaut
    await sendButton(page).click();
    await expect(readyHeading(page)).toBeVisible({ timeout: 60_000 });
    expect(erases).toEqual([]);
    expect(finalize?.void).toEqual([[0, 16]]);
    const read = async (name: string) => {
    // Mot de passe masqué à l'arrivée : l'œil l'affiche d'abord.
    const g = page.getByRole("group", { name });
    const eye = g.locator("[data-reveal]");
    if ((await eye.count()) > 0 && (await eye.getAttribute("aria-pressed")) !== "true") await eye.click();
    return (await g.locator(".sr-only").first().textContent()) ?? "";
  };
    const o = await openShare(await read("Lien"), await read("Mot de passe"), shh.origin);
    const names = o.manifest.items.map((e) => e.name);
    expect(names).toHaveLength(19);
    expect(names).not.toContain("photo-01.bin");
    expect(Buffer.from(await o.item(0)).equals(files[1]!.buffer)).toBe(true);
    await o.done();
  });
});
