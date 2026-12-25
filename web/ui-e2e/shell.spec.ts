import { axe, capture, expect, test } from "./fixtures";
import { horsEcran } from "./mise-en-page";

test("l'accueil se charge sous la CSP, sans violation ni requête tierce", async ({ page, shh }) => {
  const res = await page.goto(shh.origin + "/");
  expect(res?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const csp = res?.headers()["content-security-policy"] ?? "";
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("frame-ancestors 'none'");
  expect(await axe(page)).toEqual([]);
  await capture(page, "accueil");
});

// Spec §32 : les liens sont sous « /s#… » ; /s/ et /m/ ne sont pas des routes (404 de
// l'interface), « noindex » comme toute page qui n'est pas publique (audit du 28 novembre).
for (const p of ["/s/x", "/m/x"]) {
  test(`${p} : 404 de l'interface, X-Robots-Tag: noindex`, async ({ page, shh }) => {
    const res = await page.goto(shh.origin + p);
    expect(res?.status()).toBe(404); // vrai statut
    expect(res?.headers()["x-robots-tag"]).toBe("noindex");
    await expect(page.getByRole("heading", { name: /^(Page introuvable|Page not found)$/ })).toBeVisible();
  });
}

test.describe("fr-FR", () => {
  test.use({ locale: "fr-FR" });
test("pied de page (UI5) : Produit, Confiance, Légal ; langue, nettoyage, À propos ; sans traceur ; © ; version du build ; visible en bas de l'accueil, téléphone compris", async ({ page, shh, isMobile }) => {
  await page.goto(shh.origin + "/");
  const foot = page.locator("footer[data-foot]");
  await foot.scrollIntoViewIfNeeded();
  await expect(foot).toBeVisible();
  // Trois groupes titrés, ordinateur comme téléphone (2 décembre : sur téléphone, deux colonnes
  // alignées à gauche, plus de liens centrés deux par deux) ; chaque liste garde son nom.
  for (const c of ["Confiance", "Légal", "Aide"]) {
    await expect(foot.getByText(c, { exact: true })).toBeVisible();
    await expect(foot.getByRole("list", { name: c })).toBeVisible();
  }
  if (isMobile) {
    // Téléphone (12 décembre) : trois colonnes côte à côte, liens centrés dans leur colonne, cibles
    // de 44 px, sans défilement horizontal.
    const boites = await foot.locator(".fl").evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ x: Math.round((r.left + r.width / 2) / 8), h: r.height })));
    expect(new Set(boites.map((b) => b.x)).size).toBe(3);
    for (const b of boites) expect(b.h).toBeGreaterThanOrEqual(44);
    expect(await horsEcran(page)).toEqual([]);
  }
  // Sans compte, plus de colonne « Produit » (« Offres » retiré du pied).
  await expect(foot.getByText("Produit", { exact: true })).toHaveCount(0);
  // Plus de « Téléchargements » (page retirée, D42-33).
  await expect(foot.getByRole("link", { name: /^Téléchargements/ })).toHaveCount(0);
  // Plus d'« Envoyer », de « Partages » ni de « Discussion » dans le pied : le logo, l'en-tête et le menu y mènent.
  for (const l of ["Envoyer", "Partages"]) await expect(foot.getByRole("link", { name: new RegExp(`^${l}$`) })).toHaveCount(0);
  await expect(foot.getByText(/^Salon/)).toHaveCount(0);
  // Phrase de l'hébergeur de la démo : dans la démo seulement.
  await expect(foot.locator("[data-demo-host]")).toHaveCount(0);
  // Plus d'« Offres » ni de « Licence » : la licence est dite sur GitHub.
  for (const l of ["Sécurité", "Confidentialité", "Open source sur GitHub", "Signaler un abus", "Conditions d'utilisation et de vente", "Mentions légales", "Contact", "État du service"])
    await expect(foot.getByRole("link", { name: new RegExp(`^${l}`) })).toBeVisible();
  for (const l of ["Offres", "Licence"]) await expect(foot.getByRole("link", { name: new RegExp(`^${l}`) })).toHaveCount(0);
  // 7 liens (« Vérifier cette version » est une section de Sécurité, plus un lien à part ; « Contact »
  // ajouté le 25 novembre), plus le logo (retour à l'accueil, UI7) et « Version xxxxxxx », qui mène
  // à cette section ; « État du service » ajouté le 28 novembre (D42-34).
  // Plus de lien « English / Français » (D42-108, 8 décembre) : la version est en bas à droite.
  await expect(foot.getByRole("link")).toHaveCount(10);
  await expect(foot.locator("[data-langue-lien]")).toHaveCount(0);
  const [sig, ver, pied] = await Promise.all([foot.locator(".base .sig").boundingBox(), foot.locator("[data-build]").boundingBox(), foot.locator(".base").boundingBox()]);
  expect(ver!.x + ver!.width).toBeGreaterThan(pied!.x + pied!.width - 2);
  expect(ver!.x).toBeGreaterThan(sig!.x + sig!.width);
  await expect(foot.getByRole("link", { name: /^Vérifier cette version$/ })).toHaveCount(0);
  await expect(foot.getByRole("link", { name: "Shhgone, accueil" })).toBeVisible();
  await expect(foot.getByRole("link", { name: /^Open source/ })).toHaveAttribute("href", "https://github.com/Skoow/shhgone");
  await expect(foot.getByRole("link", { name: /^Open source/ })).toHaveAttribute("rel", "noopener noreferrer");
  // Retours UI9 : plus de mention « aucune publicité » ; le nom en bas à gauche, « © 2026 » à côté.
  await expect(foot.getByText(/publicité/)).toHaveCount(0);
  await expect(foot.locator(".base .sig")).toHaveText(/^Shhgone\s*©\s2026$/);
  await expect(foot.locator("[data-build]")).toHaveText(/^Version ([0-9a-f]{7}|dev|\d+\.\d+\.\d+)$/);
  await expect(foot.locator("[data-build]")).toHaveAttribute("href", "/verify");
  // Ni liste de langues ni nettoyage automatique.
  await expect(foot.getByRole("combobox")).toHaveCount(0);
  await expect(foot.getByRole("group", { name: "Langue" })).toHaveCount(0);
  // Un seul interrupteur : le thème, 9 décembre ; aucun nettoyage automatique.
  await expect(foot.getByRole("switch")).toHaveCount(1);
  await expect(foot.getByRole("switch", { name: "Thème sombre" })).toBeVisible();
  // Plus de « À propos » (pied B) : la phrase de la marque le dit déjà.
  await expect(foot.getByText("Shhgone chiffre sur votre appareil avant l'envoi.", { exact: false })).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(600); // fin des apparitions au défilement
  expect(await axe(page)).toEqual([]);
});

// D42-33 (28 novembre) : page « Téléchargements » retirée. Jamais dans le menu ni le pied de page,
// adresse introuvable ; la base `shhdrop-telechargements` d'avant est supprimée à la visite.
test("Téléchargements retiré : ni menu ni pied de page, adresse introuvable, ancienne base supprimée", async ({ page, shh, isMobile }) => {
  const foot = page.locator("footer[data-foot]");
  await page.goto(shh.origin + "/security");
  // Une base d'avant, activée sur cet appareil.
  await page.evaluate(
    () =>
      new Promise<void>((ok) => {
        const r = indexedDB.open("shhdrop-telechargements");
        r.onupgradeneeded = () => r.result.createObjectStore("meta");
        r.onsuccess = () => {
          const t = r.result.transaction("meta", "readwrite");
          t.objectStore("meta").put(true, "flag:on");
          t.oncomplete = () => (r.result.close(), ok());
        };
      }),
  );
  for (const path of ["/", "/security"]) {
    await page.goto(shh.origin + path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(foot.getByRole("link", { name: /^Téléchargements/ })).toHaveCount(0);
    if (isMobile) {
      await page.getByRole("banner").getByRole("button", { name: "Ouvrir le menu" }).click();
      await expect(page.locator("[data-menu]").getByRole("link", { name: /^Téléchargements/ })).toHaveCount(0);
      await page.keyboard.press("Escape");
    }
    await expect.poll(() => page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name))).not.toContain("shhdrop-telechargements");
  }
  const r = await page.goto(shh.origin + "/downloads");
  expect(r!.status()).toBe(404);
});
});

test("référencement : robots.txt et sitemap.xml ; pages publiques indexées, pages privées « noindex »", async ({ page, request, shh }) => {
  const robots = await request.get(shh.origin + "/robots.txt");
  expect(robots.status()).toBe(200);
  expect(await robots.text()).toContain("Sitemap: https://shhgone.com/sitemap.xml");
  const map = await request.get(shh.origin + "/sitemap.xml");
  expect(map.status()).toBe(200);
  expect(map.headers()["content-type"]).toMatch(/xml/);
  const locs = [...(await map.text()).matchAll(/<loc>https:\/\/shhgone\.com([^<]*)<\/loc>/g)].map((m) => m[1]);
  // Pages bilingues : chaque page indexée et sa version « /en ».
  expect(locs).toEqual(["/", "/security", "/privacy", "/pricing", "/terms", "/legal", "/contact"].flatMap((p) => [p, p === "/" ? "/en" : "/en" + p]));
  const meta = (n: string) => page.locator(`meta[name="${n}"]`);
  const og = (n: string) => page.locator(`meta[property="${n}"]`);
  for (const p of locs) {
    const res = await page.goto(shh.origin + p);
    expect(res?.headers()["x-robots-tag"], p).toBeUndefined();
    await expect(meta("robots"), p).toHaveAttribute("content", "index, follow");
    await expect(page.locator('link[rel="canonical"]'), p).toHaveAttribute("href", shh.origin + p);
    await expect(page.locator('link[rel="alternate"][hreflang]'), p).toHaveCount(3);
    expect((await meta("description").getAttribute("content"))!.length, p).toBeGreaterThan(40);
    expect((await meta("description").getAttribute("content"))!.length, p).toBeLessThanOrEqual(155);
    // Aperçu de lien écrit au build (adresses de production, shhgone.com) ; le script ne le change pas.
    await expect(og("og:url"), p).toHaveAttribute("content", "https://shhgone.com" + p);
    await expect(og("og:image"), p).toHaveAttribute("content", "https://shhgone.com/og-image.png");
    await expect(page.locator('script[type="application/ld+json"]'), p).toHaveCount(p === "/" || p === "/en" ? 1 : 0);
    // Un robot d'indexation n'a pas de stockage : « /en… » vaut choix de l'anglais sur l'appareil
    // (décision du propriétaire du 6 décembre, campagne d'essais, n° 16) et renverrait les pages
    // françaises suivantes vers leur version « /en ».
    await page.evaluate(() => localStorage.clear());
  }
  const img = await request.get(shh.origin + "/og-image.png");
  expect([img.status(), img.headers()["content-type"]]).toEqual([200, "image/png"]);
  for (const p of ["/send", "/report", "/verify", "/unknown"]) {
    const res = await page.goto(shh.origin + p);
    expect(res?.headers()["x-robots-tag"], p).toBe("noindex");
    await expect(meta("robots"), p).toHaveAttribute("content", "noindex");
    await expect(page.locator('link[rel="canonical"]'), p).toHaveCount(0);
    await expect(og("og:url"), p).toHaveCount(0);
  }
  // Barre oblique finale : une seule adresse par page (301).
  const slash = await request.get(shh.origin + "/security/", { maxRedirects: 0 });
  expect([slash.status(), slash.headers()["location"]]).toEqual([301, "/security"]);
  // Un partage ouvert (« /s#clé ») n'est jamais indexé, et la canonique ne garde aucun fragment.
  await page.goto(shh.origin + "/s#AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
  await expect(meta("robots")).toHaveAttribute("content", "noindex");
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
});

test("translate=no et meta notranslate", async ({ page, shh }) => {
  await page.goto(shh.origin + "/send");
  await expect(page.locator("html")).toHaveAttribute("translate", "no");
  await expect(page.locator('meta[name="google"]')).toHaveAttribute("content", "notranslate");
});

test("les gardes enregistrent une requête tierce et une violation CSP", async ({ page, shh }) => {
  // Preuve que les gardes de fin de test fonctionnent ; on les vide ensuite pour ne pas échouer.
  await page.goto(shh.origin + "/send");
  await page.evaluate(() => void fetch("http://127.0.0.1:1/x").catch(() => {}));
  await expect.poll(() => shh.cspViolations.length).toBeGreaterThan(0);
  // Navigation du cadre principal vers une origine tierce, servie par route() : aucun réseau,
  // même comportement dans tous les moteurs (WebKit attend longtemps un port fermé).
  await page.route("http://tiers.invalid/**", (r) => r.fulfill({ contentType: "text/html", body: "<title>t</title>" }));
  await page.goto("http://tiers.invalid/");
  expect(shh.foreignRequests).toContain("http://tiers.invalid/");
  shh.cspViolations.length = 0;
  shh.foreignRequests.length = 0;
});

test("capture() n'avale pas une vraie violation CSP", async ({ page, shh }) => {
  await page.goto(shh.origin + "/send");
  // Violation réelle de la page avant la capture, puis capture : elle doit rester enregistrée.
  await page.evaluate(() => void fetch("http://127.0.0.1:1/x").catch(() => {}));
  await expect.poll(() => shh.cspViolations.length).toBeGreaterThan(0);
  await capture(page, "garde-violation");
  expect(shh.cspViolations.some((v) => v.includes("connect-src"))).toBe(true);
  shh.cspViolations.length = 0;
  // Style en ligne de la page, après la capture : refusé et enregistré (hors fenêtre de capture).
  await page.evaluate(() => {
    const st = document.createElement("style");
    st.textContent = "body{color:red}";
    document.head.append(st);
  });
  await expect.poll(() => shh.cspViolations.length).toBeGreaterThan(0);
  shh.cspViolations.length = 0;
});

test("vitesse : JS et CSS servis compressés (brotli) ; fichiers à empreinte en cache un an, page jamais en cache", async ({ page, shh, browserName }) => {
  const seen: { url: string; enc: string; cache: string }[] = [];
  page.on("response", async (r) => {
    if (/\/assets\/index-[^/]+\.(js|css)$/.test(r.url())) {
      const h = await r.allHeaders();
      seen.push({ url: r.url(), enc: h["content-encoding"] ?? "", cache: h["cache-control"] ?? "" });
    }
  });
  const doc = await page.goto(shh.origin + "/send");
  expect((await doc!.allHeaders())["cache-control"]).toBe("no-store");
  // L'application démarre : le JS compressé a été décodé et exécuté.
  await expect(page.locator("main h1").first()).toBeVisible();
  expect([...new Set(seen.map((s) => s.url.split(".").pop()))].sort()).toEqual(["css", "js"]);
  // Chaque fichier téléchargé une seule fois. Exception : WebKit 27.2 redemande une feuille de style qui porte
  // une empreinte SRI (mesuré le 25 décembre 2026 : sans elle, une seule demande). L'empreinte reste.
  const recus = await page.evaluate(() =>
    (performance.getEntriesByType("resource") as PerformanceResourceTiming[])
      .filter((e) => /\/assets\/index-[^/]+\.(js|css)$/.test(e.name))
      .map((e) => ({ fichier: e.name.split(".").pop(), octets: e.transferSize, par: e.initiatorType })),
  );
  const fois = (f: string) => recus.filter((e) => e.fichier === f && e.octets > 0).length;
  expect(fois("js"), JSON.stringify(recus)).toBe(1);
  expect(browserName === "webkit" ? [1, 2] : [1], JSON.stringify(recus)).toContain(fois("css"));
  for (const s of seen) {
    // WebKit sous Linux n'annonce brotli qu'en HTTPS : en HTTP (serveur de test), il reçoit la
    // variante gzip, précompressée elle aussi (CI). Les autres reçoivent brotli.
    expect(s.enc, s.url).toBe(browserName === "webkit" ? "gzip" : "br");
    // Le nom porte l'empreinte du contenu, et index.html (jamais en cache) fixe ce nom et son
    // empreinte SRI : un fichier en cache ne peut pas être une autre version.
    expect(s.cache, s.url).toBe("public, max-age=31536000, immutable");
  }
});
