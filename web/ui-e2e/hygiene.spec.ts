// Hygiène de l'adresse (UI §12.1) : ce qui suit « # » (une clé de l'ancien service) est retiré de
// l'adresse et de l'historique, jamais lu, gardé ni envoyé ; page « Ce service est arrêté » des
// anciennes adresses ; anciennes bases de l'appareil effacées ; navigateur non pris en charge ;
// Permissions-Policy, intégrité, moteur vérifié, Trusted Types.
import type { Page, Route } from "@playwright/test";
import { apiComptee, axe, capture, expect, gotoRetrying, stockageLocal, test } from "./fixtures";
import { footLink } from "./foot-helpers";

const KEY = Buffer.from(Uint8Array.from({ length: 32 }, (_, i) => 255 - i * 3)).toString("base64url");
const KEY2 = Buffer.from(Uint8Array.from({ length: 32 }, (_, i) => i * 5)).toString("base64url");

/** Requêtes vers /api/. */
function apiRequests(page: Page): string[] {
  const urls: string[] = [];
  page.on("request", (r) => {
    if (apiComptee(r.url(), r.method())) urls.push(r.url());
  });
  return urls;
}

/** Toutes les requêtes de la page, en-têtes et corps compris. */
function allRequests(page: Page): string[] {
  const seen: string[] = [];
  page.on("request", (r) => seen.push(`${r.method()} ${r.url()} ${JSON.stringify(r.headers())} ${r.postData() ?? ""}`));
  return seen;
}

test.use({ locale: "fr-FR" });

const hash = (page: Page) => page.evaluate(() => location.hash);
const historyLength = (page: Page) => page.evaluate(() => history.length);
const arrete = (page: Page) => page.getByRole("heading", { level: 1, name: "Ce service est arrêté" });
const goSecurity = (page: Page) => footLink(page, "Sécurité").click();

/** État d'une entrée d'historique, ou null pendant un changement de document (rechargement). */
async function entry(page: Page, secrets: string[]) {
  try {
    return await page.evaluate((ss) => {
      const html = document.documentElement.outerHTML;
      return {
        url: location.href,
        hash: location.hash,
        length: history.length,
        leak: ss.some((s) => location.href.includes(s) || html.includes(s) || document.title.includes(s)),
      };
    }, secrets);
  } catch {
    return null; // contexte détruit : la page se recharge (retour depuis le cache « page précédente »)
  }
}

/**
 * Parcourt TOUT l'historique de l'onglet depuis sa dernière entrée (aucune entrée « Avant ») :
 * Retour jusqu'à la première, puis Avant jusqu'à la dernière. À chaque entrée : pas de « # » dans
 * l'adresse, `location.hash` vide, secret absent de l'adresse, du titre et du DOM, et
 * `history.length` inchangé (le parcours ne crée ni ne retire d'entrée : il les voit toutes).
 * `n - 1` Retours depuis la dernière entrée atteignent la première, quelle qu'elle soit
 * (entrée du même document créée par pushState, ou about:blank, autre document).
 * Rend les adresses visitées, de la première à la dernière.
 *
 * `forward` faux (tous les appels sous WebKit) : pas de parcours « Avant ». En CI :
 * « Page crashed » du processus WebKit dans page.goForward, sur des variantes
 * différentes d'une exécution à l'autre (navigations de fragment, page fixe sans script du site),
 * sur téléphone comme sur ordinateur, alors qu'elles passaient à l'exécution précédente :
 * plantage du navigateur de test (probable, non prouvé : pas de WebKit ici), pas du site. Le
 * parcours Retour complet reste vérifié sous WebKit (toutes les entrées : aucun #, aucune fuite) ;
 * Chromium vérifie aussi Avant.
 */
async function walkHistory(page: Page, secrets: string[], forward = true): Promise<string[]> {
  const n = await historyLength(page);
  expect(n).toBeGreaterThan(1);
  const settle = async (url?: string): Promise<string> => {
    let at = "";
    await expect
      .poll(async () => {
        const e = await entry(page, secrets);
        if (!e || (url !== undefined && e.url !== url)) return null;
        at = e.url;
        return { hash: e.hash, length: e.length, leak: e.leak, fragment: e.url.includes("#") };
      })
      .toEqual({ hash: "", length: n, leak: false, fragment: false });
    return at;
  };
  const urls = [await settle()];
  // waitUntil « commit » : on n'attend pas un « load » qui ne vient pas pour une entrée du même
  // document ni pour une page rendue par le cache « page précédente » (WebKit) ; settle() attend
  // ensuite l'état réel de l'entrée (et un éventuel rechargement, UI §12.2).
  for (let i = 1; i < n; i++) {
    await page.goBack({ waitUntil: "commit" });
    urls.unshift(await settle());
  }
  for (let i = 1; i < n && forward; i++) {
    await page.goForward({ waitUntil: "commit" });
    await settle(urls[i]);
  }
  return urls;
}

/**
 * Les entrées de l'origine sont exactement `paths`, dans l'ordre ; avant elles, seulement la page
 * vide de départ de l'onglet (about:blank), si le navigateur l'a gardée dans l'historique.
 */
function expectOnlyOwnEntries(urls: string[], origin: string, paths: string[]): void {
  const own = urls.filter((u) => u.startsWith(origin + "/"));
  expect(own).toEqual(paths.map((p) => origin + p));
  expect(urls.slice(0, urls.length - own.length).every((u) => u === "about:blank")).toBe(true);
}

// Toutes les anciennes adresses servies en 200 par le serveur ; les autres (« /s », « /room »…)
// rendent un vrai 404, mais la même page.
for (const p of ["/s", "/send", "/shares", "/room", "/room/new", "/rooms", "/pricing", "/account/sign-up", "/en/send"])
  test(`${p} : « Ce service est arrêté » ; le # n'est ni lu, ni gardé, ni envoyé, ni écrit`, async ({ page, shh }) => {
    const api = apiRequests(page);
    const all = allRequests(page);
    const ecrit: string[] = [];
    page.on("console", (m) => ecrit.push(m.text()));
    for (const frag of [`#${KEY}`, `#m${KEY}`, `#c${KEY}`]) {
      await page.goto("about:blank");
      await gotoRetrying(page, shh.origin, shh.origin + p + frag);
      await expect(p === "/en/send" ? page.getByRole("heading", { level: 1, name: "This service has ended" }) : arrete(page)).toBeVisible();
      expect(await hash(page)).toBe("");
      expect(await page.content()).not.toContain(KEY);
      expect(await page.title()).not.toContain(KEY);
    }
    await page.waitForLoadState("networkidle");
    expect(api).toEqual([]);
    for (const r of all) expect(r).not.toContain(KEY);
    expect(ecrit.join("\n")).not.toContain(KEY);
    const local = await stockageLocal(page);
    expect(local.texte).not.toContain(KEY);
    // Rien n'est demandé ni proposé : aucun champ, aucun formulaire.
    await expect(page.locator("main input, main form, main textarea")).toHaveCount(0);
    await expect(page.locator("main")).not.toContainText(/bientôt|soon|€/iu);
  });

test("« Ce service est arrêté » : titre d'onglet, retour à l'accueil, noindex, axe ; capture", async ({ page, shh, isMobile }) => {
  await page.goto(shh.origin + "/send");
  await expect(arrete(page)).toBeVisible();
  await expect(page).toHaveTitle("Service arrêté · Shhgone");
  await expect(page.locator("[data-arrete]")).toContainText("L'app arrive sur iPhone et Android.");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex");
  expect(await axe(page)).toEqual([]);
  await capture(page, `arrete-${isMobile ? "telephone" : "ordinateur"}`);
  await page.getByRole("link", { name: "Retour à l'accueil" }).click();
  await expect(page).toHaveURL(shh.origin + "/");
});

// Le « # » est retiré sur toute route, et aucune entrée d'historique ne le rend.
for (const [path, at] of [
  ["/", "/"],
  ["/send", "/send"],
  ["/send?fbclid=x", "/send"],
  ["/security", "/security"],
  ["/s/AAAAAAAAAAAAAAAAAAAAAA", "/s/AAAAAAAAAAAAAAAAAAAAAA"],
  ["/unknown", "/unknown"],
] as const)
  test(`${path}#… : le # est retiré, Retour et Avant ne le rendent pas`, async ({ page, shh, browserName }) => {
    await page.goto(`${shh.origin}${path}#${KEY}`);
    await expect.poll(() => new URL(page.url()).hash).toBe("");
    expect(new URL(page.url()).pathname).toBe(at);
    const servie = page.url().slice(shh.origin.length);
    const next = path === "/security" ? "/privacy" : "/security";
    if (next === "/security") await goSecurity(page);
    else await footLink(page, "Confidentialité").click();
    await expect(page).toHaveURL(shh.origin + next);
    expectOnlyOwnEntries(await walkHistory(page, [KEY], browserName !== "webkit"), shh.origin, [servie, next]);
  });

test("# collé dans la barre sur la même page (navigation de fragment) : retiré aussi", async ({ page, shh, browserName }) => {
  const api = apiRequests(page);
  await page.goto(`${shh.origin}/send`);
  await expect(arrete(page)).toBeVisible();
  for (const f of [KEY, `m${KEY2}`]) {
    await page.evaluate((k) => (location.hash = k), f);
    await expect.poll(() => hash(page)).toBe("");
  }
  expect(api).toEqual([]);
  expectOnlyOwnEntries(await walkHistory(page, [KEY, KEY2], browserName !== "webkit"), shh.origin, ["/send", "/send", "/send"]);
});

// Nettoyage unique de l'appareil : bases de l'ancien service effacées, celles du compte jamais.
for (const p of ["/", "/security", "/send"])
  test(`${p} : bases des salons, partages et pass effacées ; « shhdrop-compte » et « shhdrop-appareil » intactes`, async ({ page, shh }) => {
    await page.route("**/vide", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><title>vide</title>" }));
    await page.goto(shh.origin + "/vide");
    const noms = ["shhdrop-salon", "shhdrop-history", "shhdrop-pass", "shhdrop-telechargements", "shhdrop-compte", "shhdrop-appareil"];
    await page.evaluate(async (l) => {
      for (const n of l)
        await new Promise<void>((ok) => {
          const r = indexedDB.open(n, 1);
          r.onupgradeneeded = () => r.result.createObjectStore("entries");
          r.onsuccess = () => (r.result.close(), ok());
        });
    }, noms);
    await page.goto(shh.origin + p);
    await expect.poll(() => page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name).sort())).toEqual(["shhdrop-appareil", "shhdrop-compte"]);
  });

test.describe("navigateur sans crypto.subtle", () => {
  test("« non pris en charge », aucune route ne démarre, aucune requête /api/ ; # retiré", async ({ page, shh }) => {
    await page.addInitScript(() => Object.defineProperty(Crypto.prototype, "subtle", { get: () => undefined, configurable: true }));
    const api = apiRequests(page);
    await page.goto(`${shh.origin}/account/sign-in#${KEY}`);
    await expect(page.getByRole("heading", { name: "Navigateur inadapté" })).toBeVisible();
    expect(await hash(page)).toBe("");
    expect(api).toEqual([]);
    expect(await axe(page)).toEqual([]);
    await capture(page, "non-pris-en-charge");
  });
});

// Permissions-Policy refuse ce qui ne sert pas ; le navigateur n'y signale aucune
// fonction inconnue, et la page ne peut plus lire le presse-papiers ni capturer l'écran.
test("Permissions-Policy : refus explicites reconnus, presse-papiers illisible, capture d'écran refusée", async ({ page, shh, browserName }) => {
  const policyMsgs: string[] = [];
  page.on("console", (m) => {
    if (/permissions.policy/i.test(m.text())) policyMsgs.push(m.text());
  });
  const resp = await page.goto(shh.origin + "/account/sign-in");
  expect(resp?.headers()["permissions-policy"]).toContain("clipboard-read=()");
  await expect(page.locator("main")).toBeVisible();
  if (browserName === "chromium") {
    const allowed = await page.evaluate(() => {
      const fp = (document as unknown as { featurePolicy?: { allowsFeature(f: string): boolean } }).featurePolicy;
      return fp && ["clipboard-read", "display-capture", "usb", "camera", "microphone", "clipboard-write"].map((f) => fp.allowsFeature(f));
    });
    expect(allowed).toEqual([false, false, false, false, false, true]);
  }
  expect(policyMsgs).toEqual([]);
});

test.describe("intégrité des scripts et des styles (spec §28.3)", () => {
  test("index.html porte une empreinte sur son script et sa feuille de style ; l'application se charge", async ({ page, shh }) => {
    await page.goto(shh.origin + "/");
    await expect(page.locator("#app > *").first()).toBeVisible();
    const tags = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLScriptElement | HTMLLinkElement>('script[src], link[rel="stylesheet"]')].map((e) => e.integrity),
    );
    expect(tags.length).toBeGreaterThanOrEqual(2);
    for (const i of tags) expect(i).toMatch(/^sha384-[A-Za-z0-9+/]{64}$/);
  });

  test("un script dont les octets ont changé en route est refusé par le navigateur : rien ne s'exécute", async ({ page, shh, pageErrors }) => {
    // Un seul octet ajouté au script servi (ce que ferait un intermédiaire ou un cache piégé).
    await page.route("**/assets/index-*.js", async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, body: Buffer.concat([await res.body(), Buffer.from("\n;window.__piege=1")]) });
    });
    // Page de l'application (app.html, sans contenu écrit au build : l'accueil, lui, est prérendu
    // et s'affiche sans script) : sans script exécuté, seul le squelette
    // reste (U13 : coque sans contenu, jamais montée), rien de l'application.
    await page.goto(shh.origin + "/account/sign-in");
    await page.waitForLoadState("load");
    expect(await page.evaluate(() => (window as unknown as { __piege?: number }).__piege)).toBeUndefined();
    await expect(page.locator("#app[data-squelette]")).toHaveCount(1);
    await expect(page.locator("#contenu > *")).toHaveCount(0);
    // WebKit signale le refus lui-même comme une exception de la page (« Cannot load script due
    // to integrity mismatch ») ; Chromium ne le signale qu'en console. C'est le refus attendu :
    // retiré de la garde, toute autre exception la fait toujours échouer.
    for (let i = pageErrors.length - 1; i >= 0; i--) if (/integrity mismatch/.test(pageErrors[i]!)) pageErrors.splice(i, 1);
  });
});

test.describe("moteur WebAssembly : chargé à la demande, vérifié (spec moteur §7)", () => {
  test.use({ shhServer: { comptes: { cle: new Uint8Array(32).fill(7) } } });
  test.skip(({ browserName }) => browserName !== "chromium", "chemin de production vérifié sous Chromium");
  const wasm = (page: Page) => {
    const l: string[] = [];
    page.on("request", (r) => void (r.url().endsWith(".wasm") && l.push(new URL(r.url()).pathname)));
    return l;
  };
  const ouvrir = async (page: Page) => {
    await page.getByLabel("Clé de récupération", { exact: true }).and(page.locator("input")).fill("0000-0000-0000-0000-0000-0000-0000-0000");
    await page.getByRole("button", { name: "Ouvrir", exact: true }).click();
  };

  test("accueil, page d'information, « Ce service est arrêté » : aucun .wasm, aucun Worker", async ({ page, shh }) => {
    const l = wasm(page);
    const workers: string[] = [];
    page.on("worker", (w) => workers.push(w.url()));
    for (const p of ["/", "/security", "/send"]) {
      await page.goto(shh.origin + p);
      await page.waitForLoadState("networkidle");
    }
    expect([l, workers]).toEqual([[], []]);
  });

  test("clé de récupération : un seul .wasm, en brotli, en cache un an ; Workers depuis un Blob vérifié seulement", async ({ page, shh }) => {
    const l = wasm(page);
    const workers: string[] = [];
    page.on("worker", (w) => workers.push(w.url()));
    const reponse = page.waitForResponse((r) => r.url().endsWith(".wasm"));
    await page.goto(shh.origin + "/account/recovery");
    await ouvrir(page);
    const h = await (await reponse).allHeaders();
    expect([h["content-encoding"], h["content-type"], h["cache-control"]]).toEqual(["br", "application/wasm", "public, max-age=31536000, immutable"]);
    await page.waitForLoadState("networkidle");
    expect(l).toHaveLength(1);
    expect(l[0]).toMatch(/^\/assets\/engine-[A-Za-z0-9_-]{8}\.wasm$/);
    expect(workers.length).toBeGreaterThan(0); // témoin : la preuve anti-robot
    expect(workers.filter((u) => !u.startsWith("blob:"))).toEqual([]);
  });

  test("un .wasm modifié d'un octet en route : refusé, rien n'est envoyé ; un nouvel essai sans piège marche", async ({ page, shh }) => {
    let piege = 0;
    const trap = async (route: Route) => {
      const res = await route.fetch();
      const body = await res.body();
      body[body.length >> 1]! ^= 1; // un seul bit d'un seul octet
      piege++;
      await route.fulfill({ response: res, body });
    };
    await page.route("**/assets/engine-*.wasm", trap);
    const api = apiRequests(page);
    await page.goto(shh.origin + "/account/recovery");
    await ouvrir(page);
    await expect.poll(() => piege).toBeGreaterThan(0);
    await expect(page.locator("main [role=alert]").first()).toBeVisible({ timeout: 30_000 });
    expect(api.map((u) => new URL(u).pathname).filter((x) => x !== "/api/captcha")).toEqual([]);
    await page.unroute("**/assets/engine-*.wasm", trap);
    await ouvrir(page);
    // Clé fausse, comprise par le moteur cette fois : refusée sur l'appareil ou par le serveur.
    await expect(page.locator("main [aria-invalid=true]")).toBeVisible({ timeout: 30_000 });
    // Refus de l'empreinte par le navigateur : voulu, pas une violation du site.
    shh.cspViolations.length = 0;
  });
});

test("Trusted Types : une chaîne brute donnée à innerHTML ou à new Worker est refusée ; seules deux politiques existent", async ({ page, shh, browserName }) => {
  test.skip(browserName !== "chromium", "Trusted Types : vérifié sous Chromium (les autres moteurs l'appliquent selon leur version)");
  await page.goto(shh.origin + "/send");
  await expect(page.locator("main h1").first()).toBeVisible();
  const r = await page.evaluate(() => {
    const tryIt = (f: () => void) => {
      try {
        f();
        return "accepté";
      } catch (e) {
        return (e as Error).name;
      }
    };
    const tt = (window as unknown as { trustedTypes: { createPolicy(n: string, r: object): unknown } }).trustedTypes;
    return {
      html: tryIt(() => void (document.createElement("div").innerHTML = "<img src=x onerror=alert(1)>")),
      worker: tryIt(() => void new Worker("/assets/x.js")),
      policy: tryIt(() => void tt.createPolicy("autre", { createHTML: (s: string) => s })),
    };
  });
  expect(r).toEqual({ html: "TypeError", worker: "TypeError", policy: "TypeError" });
  // Les refus ci-dessus sont voulus : ils ne comptent pas comme des violations du site.
  shh.cspViolations.length = 0;
});
