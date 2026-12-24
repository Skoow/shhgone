// « Le serveur ne voit rien » (spec §14), étendu aux chemins d'envoi et d'ouverture du NAVIGATEUR —
// CE TEST BLOQUE TOUTE MISE EN LIGNE. Un texte, un nom de fichier et un contenu repères sont
// envoyés par l'interface (vrai serveur, vraie preuve de travail, XHR des segments). On fouille
// ensuite, en octets bruts et en base64url / base64 : chaque requête du navigateur (URL,
// en-têtes, corps), les réponses, stdout/stderr du serveur et le dossier de données. Ni le
// contenu, ni les noms, ni le mot de passe, ni K_lien, ni l'id dérivé du lien ne doivent y être.
import { shareId, type KLien } from "../src/engine";
import { findIn, needle, scanDir, type Needle } from "../e2e/scan";
import type { Request } from "@playwright/test";
import { expect, gotoRetrying, test } from "./fixtures";
import { addText, capturePutBodies, openFilePicker, readyHeading, sendButton, protectOn } from "./send-helpers";

const TEXT = "MOT-REPERE-NAVIGATEUR-5d1e : le code de la porte est 4471";
// Aucune fenêtre de 8 caractères du nom ne doit exister dans un en-tête ordinaire : « navigate »
// (Sec-Fetch-Mode, envoyé par WebKit) donnait un faux positif sur « GET / » (CI).
const NAME = "nom-repere-fureteur-a83f.pdf";
// Nom du partage : saisi dans les options, chiffré dans le manifeste.
const TITLE = "titre-repere-fureteur-6c1d Dossier";
const CONTENT = "CONTENU-REPERE-NAVIGATEUR-0c6b ".repeat(4000);
const windows = (label: string, s: string) => Array.from({ length: s.length - 7 }, (_, i) => needle(`${label}[${i}]`, s.slice(i, i + 8)));

test.describe("fr-FR", () => {
  test.use({ locale: "fr-FR" });

  test("envoi puis ouverture par l'interface : aucune donnée claire, aucun nom, ni mot de passe ni K_lien côté serveur", async ({ page, shh, browserName }) => {
    test.setTimeout(120_000);
    const sent: { label: string; data: Buffer }[] = [];
    const texte = (h: Record<string, string>) => Object.entries(h).map(([k, v]) => `${k}: ${v}`).join("\n");
    /** Captures en cours : attendues avant la fouille. */
    const captures: Promise<unknown>[] = [];
    // En-têtes complets. Sous WebKit, Playwright ne les connaît qu'à la réponse ou à l'échec : une
    // requête encore en vol, ou annoncée deux fois (document ouvert depuis about:blank : la
    // première annonce n'a jamais de suite), n'est donc pas attendue ; ses en-têtes de l'annonce
    // sont fouillés quand même.
    const enTetes = new Map<Request, Promise<unknown>>();
    const closes = new Set<Request>();
    page.on("response", (r) => closes.add(r.request()));
    page.on("requestfailed", (r) => closes.add(r));
    page.on("request", (r) => {
      const head = texte(r.headers());
      enTetes.set(r, r.allHeaders().then((h) => sent.push({ label: `en-têtes ${new URL(r.url()).pathname}`, data: Buffer.from(texte(h)) }), () => undefined));
      sent.push({ label: `${r.method()} ${new URL(r.url()).pathname}`, data: Buffer.concat([Buffer.from(r.url() + "\n" + head + "\n"), r.postDataBuffer() ?? Buffer.alloc(0)]) });
    });
    // Lien de gestion : plus affiché sur « Lien prêt » (D42-30) ; S_gestion relu dans l'en-tête complet de la création.
    let manageHdr = "";
    page.on("request", (r) => {
      if (r.method() === "POST" && new URL(r.url()).pathname === "/api/shares") void r.allHeaders().then((h) => (manageHdr = h["x-shh-manage"] ?? manageHdr));
    });
    // Corps des PUT (Blob depuis A1) : relus dans la page, mêmes octets (send-helpers.ts).
    const putBodies = await capturePutBodies(page);
    const answers: { label: string; data: Buffer }[] = [];
    page.on("response", (r) => {
      const { pathname } = new URL(r.url());
      if (!pathname.startsWith("/api/")) return;
      captures.push(
        Promise.all([r.allHeaders(), r.body()]).then(
          ([h, b]) => answers.push({ label: `réponse ${pathname}`, data: Buffer.concat([Buffer.from(texte(h) + "\n"), b]) }),
          () => undefined, // réponse coupée par un changement de page
        ),
      );
    });

    await page.goto(shh.origin + "/send");
    await addText(page, TEXT);
    // Geste visible (téléphone : feuille « Ajouter » ; le .dropzone de l'ordinateur y est absent).
    const chooser = openFilePicker(page);
    await (await chooser).setFiles({ name: NAME, mimeType: "application/octet-stream", buffer: Buffer.from(CONTENT) });
    await expect(page.locator("[data-row]")).toHaveCount(2);
    // Nom du partage : colonne des options (ordinateur) ou feuille « Options » (téléphone).
    const nameField = () => page.getByLabel("Nom du partage (facultatif)").filter({ visible: true });
    if ((await nameField().count()) === 0) await page.getByRole("button", { name: /^Options · / }).click();
    await nameField().fill(TITLE);
    if (await page.getByRole("dialog", { name: "Options" }).isVisible()) await page.keyboard.press("Escape");
    await protectOn(page); // D42-28 : mot de passe désactivé par défaut
    await sendButton(page).click();
    await expect(readyHeading(page)).toBeVisible({ timeout: 60_000 });

    const link = (await page.getByRole("group", { name: "Lien", exact: true }).locator(".sr-only").first().textContent()) ?? "";
    // Masqué à l'arrivée (28 novembre) : l'œil l'affiche d'abord.
    await page.getByRole("group", { name: "Mot de passe", exact: true }).locator("[data-reveal]").click();
    const password = (await page.getByRole("group", { name: "Mot de passe", exact: true }).locator(".sr-only").first().textContent()) ?? "";
    expect(link).toMatch(/#[A-Za-z0-9_-]{43}$/);
    expect(password.length).toBeGreaterThanOrEqual(8);
    const kLien = new Uint8Array(Buffer.from(link.slice(link.indexOf("#") + 1), "base64url"));
    expect(kLien.length).toBe(32);
    const id = await shareId(new Uint8Array(kLien) as KLien);

    const needles: Needle[] = [
      ...windows("texte", TEXT),
      ...windows("nom", NAME.replace(/\.pdf$/, "")),
      ...windows("nom du partage", TITLE),
      needle("contenu", "CONTENU-REPERE-NAVIGATEUR-0c6b"),
      needle("mot de passe", password),
      needle("K_lien", kLien as Uint8Array<ArrayBuffer>),
      needle("K_lien (texte)", link.slice(link.indexOf("#") + 1)),
      needle("id dérivé du lien", id),
    ];

    // Témoin : la capture voit bien les en-têtes et les corps (S_gestion part, par conception, en en-tête).
    await expect.poll(() => manageHdr).toMatch(/^[A-Za-z0-9_-]{43}$/);
    await expect(page.locator("[data-manage]")).toHaveCount(0);
    const sGestion = new Uint8Array(Buffer.from(manageHdr, "base64url"));
    expect(findIn(Buffer.concat(sent.map((s) => s.data)), [needle("témoin S_gestion", sGestion as Uint8Array<ArrayBuffer>)])).toEqual(["témoin S_gestion"]);
    // Chemin d'ouverture : le destinataire ouvre le lien dans cet onglet,
    // tape le mot de passe (une fois faux, puis juste), lit le texte et enregistre le fichier
    // (faux sélecteur de fichier). Les mêmes captures couvrent ses requêtes et leurs réponses.
    await page.addInitScript(() => {
      const w = window as unknown as Record<string, unknown>;
      w.showSaveFilePicker = async () => ({
        createWritable: async () => ({ write: async () => undefined, close: async () => void (w.__closed = true), abort: async () => undefined }),
      });
    });
    await page.goto("about:blank"); // nouveau document : le script ci-dessus s'applique
    await gotoRetrying(page, shh.origin, link);
    await page.getByLabel("Mot de passe", { exact: true }).fill(password + "x");
    await page.getByRole("button", { name: "Déverrouiller" }).click();
    await expect(page.locator("#open-err").getByText(/^Mot de passe incorrect/)).toBeVisible({ timeout: 20_000 });
    await page.getByLabel("Mot de passe", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Déverrouiller" }).click();
    // Plus de Note ni de Vocal dans les partages (13 décembre) : le texte arrive en fichier « note.txt ».
    await expect(page.locator('li.row[data-kind="text"]').filter({ hasText: "note" })).toBeVisible({ timeout: 30_000 });
    // Le nom a fait l'aller-retour chiffré : titre de la page de contenu.
    await expect(page.getByRole("heading", { level: 1 }).locator("bdi")).toHaveText(TITLE);
    await page.getByRole("button", { name: `Télécharger ${NAME}` }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as Record<string, unknown>).__closed)).toBe(true);
    for (const route of ["GET /api/shares/meta", "POST /api/shares/unlock", "GET /api/shares/segments/0"])
      expect(sent.some((s) => s.label === route), route).toBe(true);
    needles.push(needle("mot de passe faux", password + "x"));

    const puts = sent.filter((s) => s.label.startsWith("PUT /api/shares/segments/"));
    expect(puts.length).toBeGreaterThan(0);
    // Chaque PUT a son corps relu ; il entre dans la fouille avec sa requête.
    await expect.poll(() => putBodies.length).toBe(puts.length);
    for (const b of putBodies) sent.push({ label: `PUT (corps) ${new URL(b.url, shh.origin).pathname}`, data: b.body });
    expect(putBodies.reduce((n, b) => n + b.body.length, 0)).toBeGreaterThan(CONTENT.length);
    await Promise.all(captures);
    await Promise.all([...enTetes].filter(([r]) => browserName !== "webkit" || closes.has(r)).map(([, p]) => p));
    // Témoin : les en-têtes complets de l'ouverture du lien sont dans la fouille.
    expect(sent.some((s) => s.label === "en-têtes /s")).toBe(true);
    // Témoins : la preuve anti-robot reçue et les segments téléchargés ont été lus en entier.
    expect(answers.some((a) => a.label === "réponse /api/captcha" && a.data.includes("challenge"))).toBe(true);
    expect(answers.filter((a) => a.label.startsWith("réponse /api/shares/segments/")).reduce((n, a) => n + a.data.length, 0)).toBeGreaterThan(CONTENT.length);
    const hits: string[] = [];
    for (const s of [...sent, ...answers]) for (const l of findIn(s.data, needles)) hits.push(`${s.label} : ${l}`);
    for (const l of findIn(Buffer.concat([shh.server.stdout(), shh.server.stderr()]), needles)) hits.push(`journal : ${l}`);
    hits.push(...scanDir(shh.server.dataDir, needles));
    expect(hits).toEqual([]);
  });
});
