// Banc Playwright : un serveur Go neuf par test, sert web/dist (fixture `shh`) ; ou la démo
// web/dist-demo servie comme par GitHub Pages (fixture `demo`).
// Gardes de fin de test : aucune violation CSP, aucune requête hors de l'origine du serveur,
// aucune exception non attrapée dans une page du contexte (garde automatique).
import AxeBuilder from "@axe-core/playwright";
import { errors, test as base, expect, type BrowserContext, type Locator, type Page, type Request } from "@playwright/test";
import { get } from "node:http";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { startServer, type StartOpts, type TestServer } from "../e2e/server";
import { startPagesServer } from "./pages-server";

const DIST = fileURLToPath(new URL("../dist", import.meta.url));
const DIST_DEMO = fileURLToPath(new URL("../dist-demo", import.meta.url));
const CAPTURES = fileURLToPath(new URL("./__captures__", import.meta.url));

export type Shh = {
  origin: string;
  server: TestServer;
  /** Violations CSP (événement securitypolicyviolation ou refus écrit dans la console). */
  cspViolations: string[];
  /** Requêtes du cadre principal vers une origine autre que `origin` (hors blob:). */
  foreignRequests: string[];
  /**
   * Pose les mêmes gardes sur un autre contexte (autre navigateur). Fait d'office pour tout
   * `browser.newContext` du test (exceptions : `pageErrors`).
   */
  garder(ctx: BrowserContext): Promise<void>;
};

/**
 * Seule violation CSP injectée par l'outil, jamais par la page : pour une capture, Playwright
 * (WebKit seulement, `shouldToggleStyleSheetToSyncAnimations`) ajoute puis retire un
 * `<style>body {}</style>` en ligne, que style-src refuse. Établi dans la trace CI du run
 * 41982565598 : le message tombe pendant « taking page screenshot », après l'audit axe.
 * Écart toléré, au plus UNE fois par canal (événement, console) et par capture, et seulement
 * pendant capture() sous WebKit ; tout autre message, ou un second, reste une violation.
 */
type HarnessWindow = { capturing: boolean; event: number; console: number };
const harness = new WeakMap<Page, HarnessWindow>();

function swallowHarnessStyle(page: Page, channel: "event" | "console", text: string): boolean {
  const w = harness.get(page);
  if (!w?.capturing || page.context().browser()?.browserType().name() !== "webkit") return false;
  const known =
    channel === "event"
      ? text.startsWith("style-src-elem inline ")
      : text.startsWith("Refused to apply a stylesheet because its hash, its nonce, or 'unsafe-inline' does not appear in the style-src directive");
  // Un refus par document de la page (cadre PDF compris) : Playwright injecte son style dans
  // chacun (CI). Au-delà du nombre de documents, c'est un vrai refus.
  if (!known || w[channel] >= page.frames().length) return false;
  w[channel]++;
  return true;
}

/**
 * Tout ce que l'origine garde dans ce navigateur, en texte : localStorage, sessionStorage et chaque
 * enregistrement d'IndexedDB (octets lus comme du texte). `bases` : enregistrements lus par base.
 */
export function stockageLocal(page: Page): Promise<{ texte: string; bases: Record<string, number> }> {
  return page.evaluate(async () => {
    const lu = <T,>(r: IDBRequest<T>) => new Promise<T>((ok, ko) => ((r.onsuccess = () => ok(r.result)), (r.onerror = () => ko(r.error))));
    const clair = (_: string, v: unknown) => {
      const b = v instanceof ArrayBuffer ? new Uint8Array(v) : ArrayBuffer.isView(v) ? new Uint8Array(v.buffer, v.byteOffset, v.byteLength) : null;
      return b ? new TextDecoder("latin1").decode(b) : v;
    };
    const bases: Record<string, number> = {};
    const textes = [JSON.stringify(localStorage), JSON.stringify(sessionStorage)];
    for (const { name } of await indexedDB.databases()) {
      const db = await lu(indexedDB.open(name!));
      bases[name!] = 0;
      for (const m of db.objectStoreNames) {
        const s = db.transaction(m).objectStore(m);
        const [cles, valeurs] = await Promise.all([lu(s.getAllKeys()), lu(s.getAll())]);
        bases[name!]! += valeurs.length;
        textes.push(name!, m, JSON.stringify([cles, valeurs], clair));
      }
      db.close();
    }
    return { texte: textes.join("\n"), bases };
  });
}

/**
 * Requête d'API comptée par les tests « aucune requête /api/ ». Exclue : GET /api/status,
 * lecture de l'horaire de maintenance (D42-32) faite par chaque page au chargement, sans aucune
 * donnée (ni clé, ni identifiant, ni témoin) : elle ne dit rien de plus que le chargement de la page.
 */
export function apiComptee(url: string, method = "GET"): boolean {
  const p = new URL(url).pathname;
  return p.startsWith("/api/") && !(method === "GET" && p === "/api/status");
}

/**
 * Sonde de disponibilité côté Node : une vraie requête GET (connexion neuve, `Connection: close`,
 * aucune connexion persistante laissée derrière elle) jusqu'à une réponse HTTP. Le serveur Go
 * lie son port avant d'écrire SHH_LISTENING, donc les connexions n'étaient jamais refusées, mais
 * « le port est ouvert » ne dit pas que la boucle d'acceptation et le gestionnaire répondent.
 * Écarte aussi toute cause serveur d'un blocage du navigateur.
 */
export async function probe(url: string, timeoutMs = 10_000): Promise<number> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      return await new Promise<number>((resolve, reject) => {
        const req = get(url, { agent: false, headers: { Connection: "close" }, timeout: 2_000 }, (res) => {
          res.resume();
          res.once("end", () => resolve(res.statusCode ?? 0));
          res.once("error", reject);
        });
        req.once("timeout", () => req.destroy(new Error("sonde : pas de réponse en 2 s")));
        req.once("error", reject);
      });
    } catch (e) {
      if (Date.now() > deadline) throw new Error(`serveur injoignable : ${url} (${(e as Error).message})`);
      await new Promise((r) => setTimeout(r, 50));
    }
  }
}

/**
 * Premier `page.goto` d'un test : relancé (au plus 2 fois) s'il expire sans aucune réponse.
 * Constat (trace CI du run 42026598153, i18n.spec.ts:72, webkit-desktop) : la requête de document
 * part, aucune réponse n'arrive en 60 s, alors que le serveur est vivant (les 40 autres tests du
 * même projet passent). Cause côté WebKit/réseau local non reproductible ici (pas de WebKit sur
 * ce poste). Le plafond de 60 s d'un test entier rendait ce défaut fatal ; un nouvel essai
 * après 15 s le surmonte. Chaque relance est consignée en annotation (jamais silencieuse), avec
 * l'état du serveur à ce moment, pour qu'une cause serveur réapparaisse dans les rapports.
 * Un `timeout` explicite du test est respecté et désactive le mécanisme. Aucune assertion de
 * contenu n'est touchée : seul le transport de la toute première requête est répété.
 */
function retryFirstGoto(page: Page, origin: string): void {
  const goto = page.goto.bind(page) as Page["goto"];
  let first = true;
  page.goto = (async (url: string, options?: Parameters<Page["goto"]>[1]) => {
    if (!first || options?.timeout !== undefined) return goto(url, options);
    first = false;
    for (let attempt = 1; ; attempt++) {
      try {
        return await goto(url, { ...options, timeout: 15_000 });
      } catch (e) {
        if (!(e instanceof errors.TimeoutError) || attempt >= 3) throw e;
        let serveur: string;
        try {
          serveur = `HTTP ${await probe(origin + "/", 3_000)}`;
        } catch (pe) {
          serveur = (pe as Error).message;
        }
        test.info().annotations.push({ type: "premier goto relancé", description: `essai ${attempt} expiré (15 s) ; serveur : ${serveur}` });
      }
    }
  }) as Page["goto"];
}

/**
 * `page.goto` d'une navigation EN COURS DE TEST (pas la première) : même relance que
 * retryFirstGoto (au plus 2 fois, 15 s chacune, jamais silencieuse). Constat (CI,
 * sees-nothing.spec.ts:22, webkit-mobile) : la navigation vers le lien, depuis about:blank, n'a
 * jamais atteint « load » en 120 s alors que la même étape passe aux autres exécutions.
 * Cause probable (non prouvée, pas de WebKit ici) : le même blocage de transport que la première
 * requête. Si la page restait vraiment bloquée à 3 essais, le test échoue comme avant.
 */
export async function gotoRetrying(page: Page, origin: string, url: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await page.goto(url, { timeout: 15_000 });
      return;
    } catch (e) {
      if (!(e instanceof errors.TimeoutError) || attempt >= 3) throw e;
      let serveur: string;
      try {
        serveur = `HTTP ${await probe(origin + "/", 3_000)}`;
      } catch (pe) {
        serveur = (pe as Error).message;
      }
      test.info().annotations.push({ type: "goto relancé", description: `essai ${attempt} expiré (15 s) ; serveur : ${serveur}` });
    }
  }
}

type Gardes = { cspViolations: string[]; foreignRequests: string[] };

/** Gardes de fin de test, sur toutes les pages du contexte : violations CSP et requêtes d'un cadre principal hors de `origin`. */
async function guard(ctx: BrowserContext, origin: string, g: Gardes = { cspViolations: [], foreignRequests: [] }): Promise<Gardes> {
  // Toute capture de la page (page.screenshot appelé par un spec, pas seulement capture()) :
  // sous WebKit, Playwright injecte une feuille de style que la CSP refuse ; ce refus-là, et
  // lui seul, est ignoré le temps de la capture (CI rouge : 92 faux échecs).
  const preparer = (page: Page) => {
    harness.set(page, { capturing: false, event: 0, console: 0 });
    const rawShot = page.screenshot.bind(page);
    page.screenshot = ((o?: Parameters<Page["screenshot"]>[0]) => during(page, () => rawShot(o))) as Page["screenshot"];
  };
  ctx.pages().forEach(preparer);
  ctx.on("page", preparer);
  await ctx.exposeBinding("__shhCsp", ({ page }, d: string) => {
    if (!swallowHarnessStyle(page, "event", d)) g.cspViolations.push(d);
  });
  await ctx.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) => {
      (window as unknown as { __shhCsp(d: string): void }).__shhCsp(
        `${e.violatedDirective} ${e.blockedURI} ${e.sourceFile}:${e.lineNumber}`,
      );
    });
  });
  ctx.on("console", (m) => {
    const page = m.page();
    if (REFUS_CSP.test(m.text()) && !(page && swallowHarnessStyle(page, "console", m.text()))) g.cspViolations.push(m.text());
  });
  ctx.on("request", (r) => {
    const u = r.url();
    if (u.startsWith("blob:") || u === CLIP_ORIGIN || !principale(r)) return;
    let o: string;
    try {
      o = new URL(u).origin;
    } catch {
      o = u;
    }
    if (o !== origin) g.foreignRequests.push(u);
  });
  return g;
}

/** Refus de la CSP écrit dans la console : « Refused to… » (WebKit, fetch) ou « …violates the following Content Security Policy directive » (Chromium). */
export const REFUS_CSP = /Refused to|violates the following Content Security Policy/;

/** Requête d'un cadre principal ; une navigation dont le cadre n'existe pas encore en est une. */
function principale(r: Request): boolean {
  try {
    return r.frame().parentFrame() === null;
  } catch {
    return true;
  }
}

function noterExceptions(ctx: BrowserContext, seen: string[]): void {
  const webkit = ctx.browser()?.browserType().name() === "webkit";
  ctx.on("weberror", (e) => {
    const err = e.error();
    // WebKit annonce ainsi un fetch vers notre propre origine coupé par un rechargement ;
    // la promesse, elle, est rejetée et attrapée par le site.
    if (webkit && /^Fetch API cannot load http: \/127\.0\.0\.1:\d+\/\S+ due to access control checks\.$/.test(`${err.name}: ${err.message}`)) return;
    seen.push(`${err.name}: ${err.message} (${e.page()?.url() ?? "?"})`);
  });
}

/** Démo servie comme par GitHub Pages (pages-server.ts) : `url` = origine + « /shhgone/ ». */
export type Demo = {
  origin: string;
  url: string;
  cspViolations: string[];
  foreignRequests: string[];
  /** Toutes les requêtes du cadre principal (aucune ne doit viser /api : le faux serveur est dans la page). */
  requests: { url: string; headers: Record<string, string>; postData: string | null }[];
};

export const test = base.extend<{ shh: Shh; demo: Demo; shhServer: Pick<StartOpts, "binary" | "env" | "comptes" | "paiement">; pageErrors: string[] }>({
  /**
   * Exceptions non attrapées (erreur levée ou promesse rejetée sans gestionnaire) de toute page
   * du contexte du test, onglets ouverts en cours de test compris (`weberror`). Automatique : un
   * test qui n'utilise ni `shh` ni `demo` est gardé aussi. Une seule fait échouer le test (« Transition
   * was skipped » passait inaperçu). Les contextes créés à la main (invités, destinataires) sont
   * gardés aussi, et n'ont le droit de joindre aucun hôte tiers.
   */
  pageErrors: [
    async ({ context, browser, browserName }, use) => {
      // WebKit seulement : l'interception de Playwright (page.route) perd parfois une partie
      // d'un corps de requête Blob quand le test retient la requête (sleep, barrière) : le
      // serveur reçoit un segment plus court que son Content-Length et répond 400. Reproduit
      // en local (WebKit 27.2, run) ; sans page.route, ou avec un corps en
      // octets, les mêmes envois passent. Défaut de l'outil, pas du site (Safari envoie le Blob
      // entier hors interception) : dans le banc WebKit, le corps Blob d'un XMLHttpRequest
      // part donc en octets, mêmes octets.
      if (browserName === "webkit")
        await context.addInitScript(() => {
          const send = XMLHttpRequest.prototype.send;
          XMLHttpRequest.prototype.send = function (this: XMLHttpRequest, b?: Parameters<XMLHttpRequest["send"]>[0]) {
            if (!(b instanceof Blob)) return send.call(this, b);
            // Annulé pendant la lecture (abort() avant send) : le navigateur ne signale alors
            // rien et send lèverait InvalidStateError ; l'annulation est signalée comme après send.
            const go = (body: XMLHttpRequestBodyInit) => {
              if (this.readyState === XMLHttpRequest.OPENED) send.call(this, body);
              else this.dispatchEvent(new ProgressEvent("abort"));
            };
            b.arrayBuffer().then(go, () => go(b));
          };
        });
      const seen: string[] = [];
      noterExceptions(context, seen);
      const nouveau = browser.newContext;
      browser.newContext = async (o) => {
        const c = await nouveau.call(browser, o);
        noterExceptions(c, seen);
        c.on("request", (r) => {
          const u = new URL(r.url());
          if (/^https?:$/.test(u.protocol) && !["127.0.0.1", "localhost"].includes(u.hostname)) seen.push(`requête vers un tiers : ${u.origin}`);
        });
        return c;
      };
      try {
        await use(seen);
      } finally {
        browser.newContext = nouveau;
      }
      expect(seen, "exception non attrapée dans la page").toEqual([]);
    },
    { auto: true },
  ],
  /**
   * Binaire et variables du serveur de test (par défaut : le binaire livré, SHH_STATIC_DIR seul) ;
   * `comptes` : compte activé (e2e/server.ts, StartOpts.comptes), pour compte.spec.ts.
   */
  shhServer: [{}, { option: true }],
  shh: async ({ page, browser, shhServer, pageErrors }, use) => {
    // 30 s : dans la CI, sous la charge des navigateurs, deux démarrages ont dépassé 10 s (job
    // appels, 17 décembre 2026 ; le serveur fait ≈ 100 fsync en démarrant). Un serveur qui
    // s'arrête échoue toujours aussitôt.
    const server = await startServer({ binary: shhServer.binary, comptes: shhServer.comptes, paiement: shhServer.paiement, env: { SHH_STATIC_DIR: DIST, ...shhServer.env }, timeoutMs: 30_000 });
    // Compte activé : le site est ouvert sur http://localhost:<port> (SHH_ORIGIN du serveur de
    // test) : c'est le rp.id des passkeys, et les navigateurs refusent une adresse IP comme rp.id.
    const nouveau = browser.newContext.bind(browser);
    const origin = shhServer.comptes ? server.origin.replace("//127.0.0.1:", "//localhost:") : server.origin;
    try {
      await probe(server.origin + "/");
      retryFirstGoto(page, origin);
      const g = await guard(page.context(), origin);
      const garder = async (ctx: BrowserContext) => {
        await guard(ctx, origin, g);
        if (ctx.browser() !== browser) noterExceptions(ctx, pageErrors);
      };
      browser.newContext = async (o) => {
        const ctx = await nouveau(o);
        await garder(ctx);
        return ctx;
      };
      await use({ origin, server, garder, ...g });
      expect(g.cspViolations).toEqual([]);
      expect(g.foreignRequests).toEqual([]);
    } finally {
      browser.newContext = nouveau;
      await server.dispose();
    }
  },
  demo: async ({ page }, use) => {
    const pages = await startPagesServer(DIST_DEMO);
    try {
      await probe(`${pages.origin}/shhgone/`);
      retryFirstGoto(page, pages.origin);
      const g = await guard(page.context(), pages.origin);
      const requests: Demo["requests"] = [];
      page.on("request", (r) => requests.push({ url: r.url(), headers: r.headers(), postData: r.postData() }));
      await use({ origin: pages.origin, url: `${pages.origin}/shhgone/`, requests, ...g });
      expect(g.cspViolations).toEqual([]);
      expect(g.foreignRequests).toEqual([]);
      expect(requests.filter((r) => /^\/api(\/|$)/i.test(new URL(r.url).pathname))).toEqual([]);
    } finally {
      await pages.close();
    }
  },
});

export { expect };

/** Exécute une capture en ignorant, sous WebKit, le seul refus CSP du style injecté par Playwright. */
async function during<T>(page: Page, shot: () => Promise<T>): Promise<T> {
  const w = harness.get(page);
  if (!w || w.capturing) return shot();
  Object.assign(w, { capturing: true, event: 0, console: 0 });
  try {
    const r = await shot();
    // Un tour de tâche dans la page : le refus du style de la capture est signalé par un événement
    // mis en file, qu'un aller-retour seul ne laisse pas toujours passer (WebKit, mesuré juste après
    // l'injection du style : 4 sur 160 arrivés après ; 0 sur 160 avec ce tour). Arrivé après, il
    // comptait comme une violation.
    await page.evaluate(() => new Promise((ok) => setTimeout(ok)));
    return r;
  } finally {
    w.capturing = false;
  }
}

/** Capture d'un élément (locator.screenshot), sous la même garde que les captures de page. */
export function captureOf(l: Locator, o: Parameters<Locator["screenshot"]>[0]): Promise<Buffer> {
  return during(l.page(), () => l.screenshot(o));
}

/**
 * Presse-papiers autorisé pour les tests. WebKit ne connaît pas « clipboard-write » : la
 * demander lève « Unknown permission », et la liste refusée reste attachée au contexte, si bien
 * que le newPage() suivant lève à son tour (CI). On ne la demande donc jamais
 * sous WebKit (l'écriture y est permise après un geste, sans permission).
 */
export async function grantClipboard(ctx: BrowserContext, origin?: string): Promise<void> {
  if (ctx.browser()?.browserType().name() === "webkit") return webkitClipboard(ctx);
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], origin === undefined ? undefined : { origin });
}

/**
 * WebKit (Playwright) ne lit pas le presse-papiers du système en mode sans tête : la page
 * témoin se fermait (« Target page… has been closed », CI). On y relève donc ce
 * que le site écrit, au point d'écriture lui-même (navigator.clipboard.writeText), sans rien
 * changer à son comportement ; readClipboard rend la dernière écriture de l'onglet.
 */
const clipWatched = new WeakSet<BrowserContext>();
async function webkitClipboard(ctx: BrowserContext): Promise<void> {
  if (clipWatched.has(ctx)) return;
  clipWatched.add(ctx);
  await ctx.addInitScript(() => {
    const c = navigator.clipboard;
    if (!c) return;
    const write = c.writeText.bind(c);
    c.writeText = async (s: string) => {
      (window as unknown as { __shhClip?: string }).__shhClip = s;
      try {
        await write(s);
      } catch {
        // l'écriture réelle peut être refusée en mode sans tête : seule la valeur compte ici
      }
    };
  });
}

/** Capture 1x dans ui-e2e/__captures__/<projet>/<nom>.png (ignoré par git, artefact CI). */
export async function capture(page: Page, nom: string): Promise<string> {
  const project = test.info().project.name;
  const dir = `${CAPTURES}/${project}`;
  mkdirSync(dir, { recursive: true });
  const path = `${dir}/${nom}.png`;
  await page.screenshot({ path });
  return path;
}

/** Audit axe WCAG 2.1 A et AA ; renvoie les violations (à comparer à []). */
export async function axe(page: Page) {
  // Contraste mesuré sur l'état final : on attend la fin des entrées (finies, ≤ 900 ms, K1). Une
  // entrée en cours a une opacité < 1 qu'axe compterait comme un défaut de contraste. Les
  // boucles d'ambiance et les animations liées au défilement ne sont pas attendues.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.timeline === document.timeline && a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
  // Toutes les règles, « meta-viewport » comprise : le zoom est permis (rétabli).
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return r.violations;
}

/**
 * Lit le presse-papiers depuis une page témoin : le site refuse `clipboard-read=`,
 * la page testée ne peut donc pas le lire elle-même. Page vierge servie par Playwright sur
 * une origine sûre (localhost) sans Permissions-Policy, puis l'onglet testé reprend la main.
 */
const CLIP_ORIGIN = "http://localhost:9/";
export async function readClipboard(page: Page): Promise<string> {
  const ctx = page.context();
  if (ctx.browser()?.browserType().name() === "webkit") {
    return page.evaluate(() => (window as unknown as { __shhClip?: string }).__shhClip ?? "");
  }
  await grantClipboard(ctx, CLIP_ORIGIN.slice(0, -1));
  const p = await ctx.newPage();
  try {
    await p.route(CLIP_ORIGIN, (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>clip</title>" }));
    await p.goto(CLIP_ORIGIN);
    await p.bringToFront();
    return await p.evaluate(() => navigator.clipboard.readText());
  } finally {
    await p.close();
    await page.bringToFront();
  }
}
