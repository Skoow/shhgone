// Logo (scripts/gen-logo.mjs) et icônes du site, servis par le serveur Go.
import { expect, test } from "./fixtures";

test("en-tête : le logo est une image nommée « Shhgone », dans le lien d'accueil", async ({ page, shh }) => {
  await page.goto(shh.origin + "/unknown");
  const logo = page.locator("header a").first().getByRole("img", { name: "Shhgone" });
  await expect(logo).toBeVisible();
});

test("logo : l'élément LCP de l'accueil n'est pas le logo", async ({ page, shh }) => {
  await page.goto(shh.origin + "/");
  await page.waitForTimeout(2500);
  const lcp = await page.evaluate(
    () =>
      new Promise<string>((resolve) =>
        new PerformanceObserver((list) => {
          const e = list.getEntries().at(-1) as PerformanceEntry & { element: Element | null };
          resolve(e.element ? (e.element.closest("header") ? "header" : e.element.tagName) : "none");
        }).observe({ type: "largest-contentful-paint", buffered: true }),
      ),
  );
  expect(lcp).not.toBe("header");
});

test("icônes : liens présents dans <head>, fichiers servis (200, bon type)", async ({ page, request, shh }) => {
  await page.goto(shh.origin + "/unknown");
  const links = await page.$$eval("link[rel~='icon'], link[rel='apple-touch-icon']", (ls) =>
    ls.map((l) => (l as HTMLLinkElement).getAttribute("href")!),
  );
  expect(links.sort()).toEqual(["/apple-touch-icon.png", "/favicon-32.png", "/favicon.ico", "/favicon.svg", "/icon-192.png"]);
  const types: Record<string, RegExp> = {
    "/favicon.svg": /^image\/svg\+xml/,
    "/favicon.ico": /^image\/(x-icon|vnd\.microsoft\.icon)/,
    "/apple-touch-icon.png": /^image\/png/,
    "/favicon-32.png": /^image\/png/,
    "/icon-192.png": /^image\/png/,
    "/icon-512.png": /^image\/png/,
    "/logo.svg": /^image\/svg\+xml/,
  };
  for (const [p, type] of Object.entries(types)) {
    const res = await request.get(shh.origin + p);
    expect(res.status(), p).toBe(200);
    expect(res.headers()["content-type"], p).toMatch(type);
  }
});
