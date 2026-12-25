import http from "node:http";
import { expect, test } from "./fixtures";

const V: Record<string, (h: string) => string> = {
  base: (h) => h,
  "sans crossorigin": (h) => h.replace(/(<link rel="stylesheet") crossorigin/g, "$1"),
  "sans integrity": (h) => h.replace(/(<link rel="stylesheet"[^>]*?) integrity="[^"]*"/g, "$1"),
  "sans les deux": (h) => h.replace(/(<link rel="stylesheet") crossorigin([^>]*?) integrity="[^"]*"/g, "$1$2"),
  "sans modulepreload": (h) => h.replace(/<link rel="modulepreload"[^>]*>/g, ""),
  "sans fetchpriority": (h) => h.replace(/ fetchpriority="low"/g, ""),
  "styles avant scripts": (h) => { const l = h.match(/<link rel="stylesheet"[^>]*>/g)!; return l.reduce((x, y) => x.replace(y, ""), h).replace("<title>", l.join("") + "<title>"); },
};
for (const [nom, f] of Object.entries(V))
  test.fail("zz css " + nom, async ({ page, shh }) => {
    const u = new URL(shh.origin), n: Record<string, number> = {};
    const s = http.createServer((q, r) => {
      const c = q.url!.split("/").pop()!;
      if (/\.(css|js)$/.test(c)) n[c] = (n[c] ?? 0) + 1;
      const html = q.url === "/send";
      const p = http.request({ host: u.hostname, port: u.port, path: q.url, method: q.method, headers: { ...q.headers, host: u.host, ...(html ? { "accept-encoding": "identity" } : {}) } }, (a) => {
        if (!html) { r.writeHead(a.statusCode!, a.headers); return void a.pipe(r); }
        let b = ""; a.setEncoding("utf8"); a.on("data", (d) => (b += d)); a.on("end", () => { const h = { ...a.headers }; delete h["content-length"]; delete h["transfer-encoding"]; r.writeHead(a.statusCode!, h); r.end(f(b)); });
      });
      p.on("error", () => r.destroy()); q.pipe(p);
    });
    await new Promise<void>((k) => s.listen(0, "127.0.0.1", k));
    await page.goto(`http://${u.hostname}:${(s.address() as { port: number }).port}/send`);
    await expect(page.locator("main h1").first()).toBeVisible();
    await page.waitForTimeout(1000);
    const css = Object.entries(n).filter(([k]) => k.endsWith(".css")), js = Object.entries(n).filter(([k]) => k.endsWith(".js"));
    console.log("MESURE", test.info().project.name, "|", nom, "| css", css.length, "demandes", css.reduce((x, y) => x + y[1], 0), "| js", js.length, "demandes", js.reduce((x, y) => x + y[1], 0));
    s.closeAllConnections(); s.close();
  });
