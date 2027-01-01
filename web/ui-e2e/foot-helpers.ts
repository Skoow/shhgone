// Aides du pied de page : liens d'information, page dans une autre langue.
import type { Browser, BrowserContext, Page } from "@playwright/test";

export const foot = (page: Page) => page.locator("footer[data-foot]");

/**
 * Page dans une autre langue : la langue suit le navigateur, donc un nouvel onglet avec la locale
 * voulue.
 */
export async function pageIn(browser: Browser, locale: "en-US" | "fr-FR", url: string): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ locale });
  const page = await ctx.newPage();
  await page.goto(url);
  return { ctx, page };
}

/** Lien du pied de page (Sécurité, Confidentialité…). */
export const footLink = (page: Page, name: string | RegExp) => foot(page).getByRole("link", { name, exact: typeof name === "string" ? true : undefined });
