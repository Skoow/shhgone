import { afterEach, describe, expect, it, vi } from "vitest";
import { BadResponse, REPONSE_MS, HttpError, captcha, create, ctx, destroy, done, finalize, getSegment, grow, JETONS_PAR_PAIEMENT, meta, pay, putSegment, report, resume, retryAfterHeader, status, surveiller, unlock, watch, type Categorie, type FinalizeBody } from "./api";
import { couvert, goDeJetons, jetonsPour, OCTETS_PAR_JETON, type KAcces, type KPreuve, type SGestion } from "../engine/pure";

const FIN: FinalizeBody = {
  salt: "s".repeat(22),
  kdf_ops: 3,
  kdf_mem: 67108864,
  proof_v: "p".repeat(43),
  envelope: "e".repeat(80),
  ttl_hours: 1,
  max_opens: 2,
  bucket: 400,
  header: "h".repeat(64),
  tail: "t".repeat(87403),
};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("nouveaux essais (routes rejouables hors envoi)", () => {
  it("coupure persistante : 1 + 5 essais, attentes 0,5 → 8 s, puis « reseau »", async () => {
    vi.useFakeTimers();
    const at: number[] = [];
    const f = vi.fn(async () => {
      at.push(Date.now());
      throw new TypeError("fetch failed");
    });
    const p = getSegment(ctx("http://x", { fetch: f as unknown as typeof fetch }), "t", 0, 1);
    const r = expect(p).rejects.toThrow("reseau");
    await vi.runAllTimersAsync();
    await r;
    expect(at.slice(1).map((t, i) => t - at[i]!)).toEqual([500, 1000, 2000, 4000, 8000]);
  });

  it("4xx : aucun nouvel essai ; 5xx : nouvel essai", async () => {
    const res = (s: number) => new Response(JSON.stringify({ error: s === 404 ? "not_found" : "internal" }), { status: s });
    const f404 = vi.fn(async () => res(404));
    await expect(getSegment(ctx("http://x", { fetch: f404 as unknown as typeof fetch }), "t", 0, 1)).rejects.toBeInstanceOf(HttpError);
    expect(f404).toHaveBeenCalledTimes(1);

    let n = 0;
    const f5xx = vi.fn(async () => (++n < 3 ? res(500) : new Response(new Uint8Array(1))));
    await getSegment(ctx("http://x", { fetch: f5xx as unknown as typeof fetch, retryDelayMs: 1 }), "t", 0, 1);
    expect(f5xx).toHaveBeenCalledTimes(3);
  });

  it("dernier essai : l'erreur réelle est relancée, pas « reseau »", async () => {
    const short = vi.fn(async () => new Response(new Uint8Array(3)));
    await expect(getSegment(ctx("http://x", { fetch: short as unknown as typeof fetch, retryDelayMs: 1 }), "t", 0, 10)).rejects.toBeInstanceOf(BadResponse);
    expect(short).toHaveBeenCalledTimes(6);
    const err500 = vi.fn(async () => new Response('{"error":"internal"}', { status: 500 }));
    const e = await getSegment(ctx("http://x", { fetch: err500 as unknown as typeof fetch, retryDelayMs: 1 }), "t", 0, 10).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(HttpError);
    expect((e as HttpError).status).toBe(500);
  });

  /** Connexion morte : rien ne répond, seul le signal y met fin. */
  const muet = () => vi.fn((_u: unknown, i?: RequestInit) => new Promise<Response>((_, ko) => i!.signal!.addEventListener("abort", () => ko(new DOMException("x", "AbortError")))));

  it("serveur muet : abandonné après REPONSE_MS, puis nouvel essai ou « reseau »", async () => {
    vi.useFakeTimers();
    const f = muet();
    const r = expect(done(ctx("http://x", { fetch: f as unknown as typeof fetch }), "t")).rejects.toThrow("reseau");
    await vi.advanceTimersByTimeAsync(REPONSE_MS + 500);
    expect(f).toHaveBeenCalledTimes(2);
    await vi.runAllTimersAsync();
    await r;
    expect(f).toHaveBeenCalledTimes(6);
  });

  it("réponse commencée : un corps lent n'est pas coupé", async () => {
    vi.useFakeTimers();
    const corps = new ReadableStream({ start: (c) => void setTimeout(() => (c.enqueue(new Uint8Array(1)), c.close()), 5 * REPONSE_MS) });
    const f = vi.fn(async () => new Response(corps));
    const p = getSegment(ctx("http://x", { fetch: f as unknown as typeof fetch }), "t", 0, 1);
    await vi.advanceTimersByTimeAsync(5 * REPONSE_MS);
    expect((await p).length).toBe(1);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("annulation pendant l'attente entre deux essais : AbortError tout de suite", async () => {
    vi.useFakeTimers();
    const f = vi.fn(async (_u: unknown, i?: RequestInit) => {
      if (i!.signal!.aborted) throw new DOMException("x", "AbortError");
      throw new TypeError("coupure");
    });
    const ac = new AbortController();
    const r = expect(getSegment(ctx("http://x", { fetch: f as unknown as typeof fetch }), "t", 0, 1, ac.signal)).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(100); // premier essai échoué, attente de 500 ms
    ac.abort();
    await vi.advanceTimersByTimeAsync(0);
    await r;
  });

  it("longue attente demandée (429, une heure) : dite tout de suite, pas subie en silence", async () => {
    const f = vi.fn(async () => new Response('{"error":"limit","retry_after_s":3600}', { status: 429 }));
    await expect(getSegment(ctx("http://x", { fetch: f as unknown as typeof fetch }), "t", 0, 1)).rejects.toMatchObject({ status: 429, retryAfterS: 3600 });
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe("envoi : PUT de segment et finalize sans essai interne (le budget de createShare réessaie)", () => {
  it("putSegment : un seul appel de l'Uploader ; erreur HTTP → HttpError (retry_after_s lu) ; coupure transmise", async () => {
    const up = vi.fn(async () => ({ status: 429, json: { error: "limit", retry_after_s: 9 } }));
    const c = ctx("http://x", { upload: up });
    const e = await putSegment(c, "t", 2, new Uint8Array(4), () => undefined).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(HttpError);
    expect([(e as HttpError).status, (e as HttpError).retryAfterS]).toEqual([429, 9]);
    expect(up).toHaveBeenCalledTimes(1);
    expect(up.mock.calls[0]).toEqual([
      "http://x/api/shares/segments/2",
      { Authorization: "Bearer t", "Content-Type": "application/octet-stream" },
      new Uint8Array(4),
      expect.any(Function),
      undefined,
    ]);
    const cut = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(putSegment(ctx("http://x", { upload: cut }), "t", 0, new Uint8Array(1), () => undefined)).rejects.toBeInstanceOf(TypeError);
    expect(cut).toHaveBeenCalledTimes(1);
    const ok = vi.fn(async () => ({ status: 204, json: null }));
    await putSegment(ctx("http://x", { upload: ok }), "t", 0, new Uint8Array(1), () => undefined);
  });

  it("finalize : un seul appel ; coupure → « reseau » ; signal transmis à fetch", async () => {
    const f = vi.fn(async (_: RequestInfo | URL, _i?: RequestInit): Promise<Response> => {
      throw new TypeError("fetch failed");
    });
    await expect(finalize(ctx("http://x", { fetch: f as unknown as typeof fetch, retryDelayMs: 1 }), "t", FIN)).rejects.toThrow("reseau");
    expect(f).toHaveBeenCalledTimes(1);
    const ac = new AbortController();
    const g = vi.fn(async (_: RequestInfo | URL, _i?: RequestInit) => new Response('{"expires_in_s":5}'));
    expect(await finalize(ctx("http://x", { fetch: g as unknown as typeof fetch }), "t", FIN, ac.signal)).toBe(5);
    expect(g.mock.calls[0]![1]!.signal).toBe(ac.signal);
  });

  it("finalize annulé : AbortError (pas « reseau »)", async () => {
    const ac = new AbortController();
    const f = vi.fn(async () => {
      ac.abort();
      throw new DOMException("Aborted", "AbortError");
    });
    await expect(finalize(ctx("http://x", { fetch: f as unknown as typeof fetch }), "t", FIN, ac.signal)).rejects.toMatchObject({ name: "AbortError" });
  });
});

it("destroy avec S_gestion : keepalive si demandé", async () => {
  const f = vi.fn(async (_: RequestInfo | URL, _i?: RequestInit) => new Response(null, { status: 204 }));
  const c = ctx("http://x", { fetch: f as unknown as typeof fetch });
  await destroy(c, { sGestion: new Uint8Array(32) as SGestion }, true);
  await destroy(c, { sGestion: new Uint8Array(32) as SGestion });
  expect(f.mock.calls.map((x) => x[1]!.keepalive)).toEqual([true, undefined]);
});

describe("choix du transport des segments", () => {
  class X {}
  it("XMLHttpRequest présent et fetch non fourni → XMLHttpRequest ; fetch fourni → fetch", async () => {
    vi.stubGlobal("XMLHttpRequest", X);
    const { xhrUploader } = await import("./upload");
    expect(ctx("http://x").upload).toBe(xhrUploader);
    const f = vi.fn(async (_: RequestInfo | URL, _i?: RequestInit) => new Response(null, { status: 204 }));
    const c = ctx("http://x", { fetch: f as unknown as typeof fetch });
    expect(c.upload).not.toBe(xhrUploader);
    await c.upload("http://x/a", {}, new Uint8Array(1), () => undefined);
    expect(f).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
    expect(ctx("http://x").upload).not.toBe(xhrUploader); // Node : pas de XMLHttpRequest
  });
});

it("captcha : défi sans shown_at, sel du défi lu ; échéance sur l'horloge monotone", async () => {
  vi.useFakeTimers({ toFake: ["Date", "performance"] });
  const t = performance.now();
  const body = { algorithm: "SHA-256", challenge: "c", maxNumber: 1, salt: "s?expires=1800000030&", signature: "g", shown_at: "j" };
  const f = vi.fn(async () => new Response(JSON.stringify(body), { headers: { Date: new Date(1_800_000_000_000).toUTCString() } }));
  const r = await captcha(ctx("http://x", { fetch: f as unknown as typeof fetch }));
  expect(r).toMatchObject({
    challenge: { algorithm: "SHA-256", challenge: "c", maxNumber: 1, salt: "s?expires=1800000030&", signature: "g" },
    shownAt: "j",
    salt: "s?expires=1800000030&",
    receivedAt: t,
    expiresAt: t + 30_000,
  });
});

describe("API v2 (spec §29.8)", () => {
  it("create : corps bucket et preuve seulement ; K_accès et S_gestion en en-tête ; réponse upload_token et segments", async () => {
    const f = vi.fn(async (_: RequestInfo | URL, _i?: RequestInit) => new Response('{"upload_token":"u","segments":7}', { status: 201 }));
    const body = { bucket: 400, hp: "", shown_at: "t", altcha: "x" };
    const ka = new Uint8Array(32).fill(1) as KAcces, sg = new Uint8Array(32).fill(2) as SGestion;
    expect(await create(ctx("http://x", { fetch: f as unknown as typeof fetch }), ka, sg, body)).toEqual({ uploadToken: "u", segments: 7 });
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe("http://x/api/shares");
    expect(JSON.parse(String(init!.body))).toEqual(body);
    const h = new Headers(init!.headers);
    expect(h.get("X-Shh-Access")).toBe(Buffer.from(ka).toString("base64url"));
    expect(h.get("X-Shh-Manage")).toBe(Buffer.from(sg).toString("base64url"));
    expect(h.get("Content-Type")).toBe("application/json");
  });
  it("aucun chemin ne porte d'identifiant ; gestion par /api/manage/* (spec §32)", async () => {
    const urls: string[] = [];
    const bodies: unknown[] = [];
    const heads: Headers[] = [];
    const f = vi.fn(async (u: RequestInfo | URL, i?: RequestInit) => {
      urls.push(`${i?.method} ${String(u)}`);
      bodies.push(i?.body);
      heads.push(new Headers(i?.headers));
      const p = new URL(String(u)).pathname;
      if (p.endsWith("/meta")) return new Response('{"expires_in_s":1,"salt":"s","kdf":{"ops":3,"mem":1},"bucket":1,"segments":1,"opens_left":1}');
      if (p.endsWith("/status")) return new Response('{"opens_used":0,"max_opens":1,"expires_in_s":1,"state":"ready"}');
      if (p.includes("/segments/")) return new Response(new Uint8Array(1));
      return new Response(null, { status: 204 });
    });
    const c = ctx("http://x", { fetch: f as unknown as typeof fetch, retryDelayMs: 1 });
    const ka = new Uint8Array(32) as KAcces, kp = new Uint8Array(32) as KPreuve, sg = new Uint8Array(32).fill(9) as SGestion;
    await meta(c, ka);
    await getSegment(c, "t", 3, 1);
    await done(c, "t");
    await destroy(c, { kAcces: ka, kPreuve: kp, grant: "g" });
    await destroy(c, { sGestion: sg });
    await status(c, sg);
    expect(urls).toEqual([
      "GET http://x/api/shares/meta",
      "GET http://x/api/shares/segments/3",
      "POST http://x/api/shares/done",
      "POST http://x/api/shares/destroy",
      "POST http://x/api/manage/destroy",
      "GET http://x/api/manage/status",
    ]);
    // Gestion : S_gestion en en-tête seulement, corps vide.
    expect(bodies[4]).toBeUndefined();
    expect(heads[4]!.get("X-Shh-Manage")).toBe(Buffer.from(sg).toString("base64url"));
    expect(heads[5]!.get("X-Shh-Manage")).toBe(Buffer.from(sg).toString("base64url"));
    // Destruction par le destinataire : corps exact, preuve et octroi (signalement : test plus bas).
    expect(String(bodies[3])).toBe(`{"proof":"${Buffer.from(kp).toString("base64url")}","grant":"g"}`);
  });
  it("finalize : jeton en en-tête, corps JSON exact", async () => {
    const f = vi.fn(async (_: RequestInfo | URL, _i?: RequestInit) => new Response('{"expires_in_s":5}'));
    await finalize(ctx("http://x", { fetch: f as unknown as typeof fetch }), "t", FIN);
    const init = f.mock.calls[0]![1]!;
    expect(new Headers(init.headers).get("Authorization")).toBe("Bearer t");
    expect(new Headers(init.headers).get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(init.body))).toEqual(FIN);
  });
  it("unlock : envelope de 80 caractères base64url exigée (60 octets) ; sinon BadResponse", async () => {
    const env = Buffer.alloc(60, 7).toString("base64url");
    const reply = (envelope: unknown) =>
      vi.fn(async () => new Response(JSON.stringify({ download_token: "d", segments: 1, envelope, grant: "g".repeat(54), opens_left: 2, last_open: 0 })));
    const k = new Uint8Array(32) as KAcces, p = new Uint8Array(32) as KPreuve;
    const r = await unlock(ctx("http://x", { fetch: reply(env) as unknown as typeof fetch }), k, p);
    expect(r.envelope).toEqual(new Uint8Array(60).fill(7));
    for (const bad of [undefined, 5, env.slice(1), env + "A", env.slice(0, 79) + "=", env.slice(0, 79) + "\n", env.slice(0, 78) + "+/"]) {
      await expect(unlock(ctx("http://x", { fetch: reply(bad) as unknown as typeof fetch }), k, p), String(bad)).rejects.toBeInstanceOf(BadResponse);
    }
  });
  it("unlock : octroi de 54 caractères exigé ; X-Shh-Grant envoyé seulement s'il est donné (spec §41.4)", async () => {
    const env = Buffer.alloc(60, 7).toString("base64url");
    const reply = (grant: unknown) => vi.fn(async (_u: string, _i: RequestInit) => new Response(JSON.stringify({ download_token: "d", segments: 1, envelope: env, grant, opens_left: 0, last_open: 1 })));
    const k = new Uint8Array(32) as KAcces, p = new Uint8Array(32) as KPreuve;
    const f = reply("g".repeat(54));
    expect((await unlock(ctx("http://x", { fetch: f as unknown as typeof fetch }), k, p)).grant).toBe("g".repeat(54));
    expect(new Headers(f.mock.calls[0]![1].headers).has("X-Shh-Grant")).toBe(false);
    const f2 = reply("g".repeat(54));
    await unlock(ctx("http://x", { fetch: f2 as unknown as typeof fetch }), k, p, "h".repeat(54));
    expect(new Headers(f2.mock.calls[0]![1].headers).get("X-Shh-Grant")).toBe("h".repeat(54));
    for (const bad of [undefined, "g".repeat(53), "g".repeat(53) + "="]) {
      await expect(unlock(ctx("http://x", { fetch: reply(bad) as unknown as typeof fetch }), k, p), String(bad)).rejects.toBeInstanceOf(BadResponse);
    }
  });
});

describe("unlock : last_open (D42-22)", () => {
  it("entier 0 ou 1 exigé (même longueur de réponse) ; 1 seulement à 0 ouverture restante ; sinon BadResponse", async () => {
    const env = Buffer.alloc(60, 7).toString("base64url");
    const reply = (left: number, last: unknown) =>
      vi.fn(async () => new Response(JSON.stringify({ download_token: "d", segments: 1, envelope: env, grant: "g".repeat(54), opens_left: left, last_open: last })));
    const k = new Uint8Array(32) as KAcces, p = new Uint8Array(32) as KPreuve;
    const go = (left: number, last: unknown) => unlock(ctx("http://x", { fetch: reply(left, last) as unknown as typeof fetch }), k, p);
    expect((await go(0, 1)).lastOpen).toBe(true);
    expect((await go(0, 0)).lastOpen).toBe(false);
    expect((await go(2, 0)).lastOpen).toBe(false);
    for (const [left, last] of [[2, 1], [0, undefined], [0, null], [0, true], [0, false], [0, "1"], [0, "0"], [0, 2], [0, -1], [0, 0.5], [0, 1.5], [0, -0.0001]] as const) {
      await expect(go(left, last), `${left} ${String(last)}`).rejects.toBeInstanceOf(BadResponse);
    }
  });
});

describe("Retry-After (tâche UP : compte à rebours de la page « trop de demandes »)", () => {
  it("délai en secondes seulement ; date HTTP, vide ou farfelu ignorés", () => {
    const h = (v?: string) => new Headers(v === undefined ? {} : { "Retry-After": v });
    expect(retryAfterHeader(h("42"))).toBe(42);
    expect(retryAfterHeader(h(" 7 "))).toBe(7);
    for (const v of [undefined, "", "-1", "1.5", "Wed, 21 Oct 2026 07:28:00 GMT", "9999999999"]) expect(retryAfterHeader(h(v)), String(v)).toBeUndefined();
  });
  it("429 sans retry_after_s dans le corps (mandataire) : l'en-tête est lu", async () => {
    const f = vi.fn(async () => new Response("<html>trop</html>", { status: 429, headers: { "Retry-After": "42" } }));
    const e = await finalize(ctx("http://x", { fetch: f as unknown as typeof fetch }), "t", FIN).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(HttpError);
    expect((e as HttpError).retryAfterS).toBe(42);
  });
});

describe("watch (spec §41.8) : 204 alive, 410 gone, 404 stop, le reste retry (3, F2)", () => {
  const at = (status: number, body = "") => vi.fn(async () => new Response(status === 204 ? null : body, { status }));
  it("chaque réponse, jeton en en-tête, jamais dans l'adresse", async () => {
    const f = at(204);
    expect(await watch(ctx("http://x", { fetch: f as unknown as typeof fetch }), "jeton", undefined)).toBe("alive");
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://x/api/shares/watch");
    expect(JSON.stringify(init.headers)).toContain("jeton");
    expect(await watch(ctx("http://x", { fetch: at(410, '{"error":"gone"}') as unknown as typeof fetch }), "t")).toBe("gone");
    expect(await watch(ctx("http://x", { fetch: at(404, '{"error":"not_found"}') as unknown as typeof fetch }), "t")).toBe("stop");
    for (const [st, b] of [[410, '{"error":"autre"}'], [429, "{}"], [500, "{}"], [502, ""]] as const)
      expect(await watch(ctx("http://x", { fetch: at(st, b) as unknown as typeof fetch, retryDelayMs: 1 }), "t"), String(st)).toBe("retry");
    const coupe = vi.fn(async () => Promise.reject(new TypeError("réseau coupé")));
    expect(await watch(ctx("http://x", { fetch: coupe as unknown as typeof fetch, retryDelayMs: 1 }), "t")).toBe("retry");
  });
});

describe("valeurs de meta bornées aux maxima de l'offre", () => {
  const META = { expires_in_s: 3600, salt: "s", kdf: { ops: 3, mem: 1 }, bucket: 1, segments: 1, opens_left: 2 };
  const call = (body: unknown, grant?: string) =>
    meta(ctx("http://x", { fetch: (async () => new Response(JSON.stringify(body))) as unknown as typeof fetch, retryDelayMs: 1 }), new Uint8Array(32) as KAcces, grant);
  it("dans les bornes : accepté (7 jours + 15 min d'arrondi, 10 ouvertures : partage créé avant la limite de 5)", async () => {
    expect((await call({ ...META, expires_in_s: 168 * 3600 + 900, opens_left: 10 })).opensLeft).toBe(10);
    expect((await call({ ...META, expires_in_s: 0 })).expiresInS).toBe(0);
  });
  it.each([
    ["échéance de 99 999 999 s", { expires_in_s: 99_999_999 }],
    ["échéance au-delà de 7 jours + 15 min", { expires_in_s: 168 * 3600 + 901 }],
    ["échéance négative", { expires_in_s: -1 }],
    ["999 999 ouvertures", { opens_left: 999_999 }],
    ["21 ouvertures", { opens_left: 21 }],
  ])("%s → BadResponse", async (_, over) => {
    await expect(call({ ...META, ...over })).rejects.toBeInstanceOf(BadResponse);
  });
});


it("signalement : catégorie entière 1 à 10 seulement, refusée AVANT toute requête (conception compte §21.10.1) ; octroi dans le corps, réponse {detruit}", async () => {
  const sent: string[] = [];
  const f = vi.fn(async (_u: string, init?: RequestInit) => {
    sent.push(String(init?.body));
    return String(init?.body).includes('"report"')
      ? new Response(JSON.stringify({ detruit: sent.length % 2 === 0 ? 1 : 0 }), { status: 200, headers: { "Content-Type": "application/json" } })
      : new Response(null, { status: 204 });
  });
  const c = ctx("http://x", { fetch: f as unknown as typeof fetch, retryDelayMs: 1 });
  const a = { kAcces: new Uint8Array(32) as KAcces, kPreuve: new Uint8Array(32) as KPreuve };
  const got: boolean[] = [];
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) got.push(await report(c, a, n as Categorie, "g"));
  expect(sent.map((b) => JSON.parse(b).categorie)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  expect(sent.every((b) => JSON.parse(b).grant === "g")).toBe(true);
  expect(got).toEqual([false, true, false, true, false, true, false, true, false, true]);
  for (const bad of [0, 11, 1.5, -1, NaN]) await expect(report(c, a, bad as Categorie, "g")).rejects.toThrow("categorie_invalide");
  expect(f).toHaveBeenCalledTimes(10);
  // Sans signalement (destruction par la dernière ouverture) : ni reason ni categorie, octroi exigé.
  await destroy(c, { ...a, grant: "g" });
  expect(JSON.parse(sent.at(-1)!)).toEqual({ proof: Buffer.from(new Uint8Array(32)).toString("base64url"), grant: "g" });
});

describe("D42-97 : Go payés par tranches de 10 Mo envoyées", () => {
  it("jetonsPour : segments × 4 Mo arrondis aux 10 Mo, au moins 1 ; couvert ; Go affichés au centième", () => {
    expect(OCTETS_PAR_JETON).toBe(10 * 2 ** 20);
    expect([0, 1, 2, 3, 5, 6, 25, 26, 520, 538, 2560, 5120].map(jetonsPour)).toEqual([1, 1, 1, 2, 2, 3, 10, 11, 208, 216, 1024, 2048]);
    for (const b of [-1, 1.5, Number.NaN]) expect(() => jetonsPour(b)).toThrow("taille_invalide");
    // share.Couvert : le segment n tient entier dans les jetons payés.
    expect([couvert(1, 1), couvert(2, 1), couvert(2, 2), couvert(4, 2), couvert(5, 2), couvert(-1, 9), couvert(0, 0)]).toEqual([true, false, true, true, false, false, false]);
    // 10 240 jetons = 100 Go ; 208 jetons (2,03 Gio envoyés) : 2,03 Go ; 1 jeton : 0,01 Go, jamais 0.
    expect([10240, 30720, 15360, 208, 1, 0, 21700].map(goDeJetons)).toEqual([100, 300, 150, 2.03, 0.01, 0, 211.91]);
  });

  it("grow : corps {bucket} seul, jamais de jeton ; pay : jetons dans le corps (pas dans l'en-tête), total rendu ; mal formés refusés sans requête", async () => {
    const corps: unknown[] = [];
    const entetes: string[] = [];
    const f = vi.fn(async (u: RequestInfo | URL, i?: RequestInit) => {
      const r = new Request(u, i);
      corps.push([new URL(r.url).pathname, JSON.parse(await r.text())]);
      entetes.push(JSON.stringify([...r.headers]));
      return new URL(r.url).pathname === "/api/shares/pay" ? new Response('{"payes":3}', { status: 200 }) : new Response(null, { status: 204 });
    });
    const c = ctx("http://x", { fetch: f as unknown as typeof fetch });
    const j = ["A".repeat(472), "B".repeat(472)];
    await grow(c, "t", 81921);
    expect(await pay(c, "t", j)).toBe(3);
    expect(corps).toEqual([["/api/shares/grow", { bucket: 81921 }], ["/api/shares/pay", { jetons: j }]]);
    expect(entetes.some((h) => h.includes("PrivateToken"))).toBe(false);
    for (const bad of [[], ["A".repeat(471)], ["A".repeat(471) + "="], Array(JETONS_PAR_PAIEMENT + 1).fill("A".repeat(472))]) {
      await expect(pay(c, "t", bad)).rejects.toThrow("jeton_invalide");
    }
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("pay : un seul essai (jamais rejoué : un jeton ne se dépense qu'une fois) ; resume lit payes (0 si absent)", async () => {
    let n = 0;
    const f = vi.fn(async () => {
      n++;
      return new Response(null, { status: 503 });
    });
    const c = ctx("http://x", { fetch: f as unknown as typeof fetch, retryDelayMs: 1 });
    await expect(pay(c, "t", ["A".repeat(472)])).rejects.toBeInstanceOf(HttpError);
    expect(n).toBe(1);
    const r = (o: unknown) => ctx("http://x", { fetch: (async () => new Response(JSON.stringify(o), { status: 200 })) as unknown as typeof fetch });
    const sg = new Uint8Array(32) as unknown as SGestion;
    expect(await resume(r({ upload_token: "u", bucket: 400, segments: 512, payes: 4 }), sg)).toMatchObject({ payes: 4 });
    expect(await resume(r({ upload_token: "u", bucket: 400, segments: 512 }), sg)).toMatchObject({ payes: 0 });
  });
});

describe("D42-82, D42-104 : Go gratuits du jour (Mes capacités)", () => {
  it("dayAllowance : octets du jour ; invalide → null ; échec → null ; aucune session envoyée", async () => {
    const { dayAllowance } = await import("./api");
    const rep = (o: unknown, s = 200) => vi.fn(async (_u: RequestInfo | URL, _i?: RequestInit) => new Response(JSON.stringify(o), { status: s }));
    let f = rep({ day_left: 5 });
    expect(await dayAllowance(ctx("http://x", { fetch: f as unknown as typeof fetch }))).toEqual({ left: 5 });
    expect(JSON.stringify([...new Request(f.mock.calls[0]![0], f.mock.calls[0]![1]).headers]).toLowerCase()).not.toContain("session");
    for (const o of [{ day_left: -1 }, { day_left: "5" }, { day_left: 1.5 }, {}]) {
      f = rep(o);
      expect(await dayAllowance(ctx("http://x", { fetch: f as unknown as typeof fetch }))).toBeNull();
    }
    f = rep({ error: "x" }, 404);
    expect(await dayAllowance(ctx("http://x", { fetch: f as unknown as typeof fetch }))).toBeNull();
    // Plafond du jour : gardé seulement s'il est cohérent avec ce qui reste.
    f = rep({ day_left: 5, day_max: 9 });
    expect(await dayAllowance(ctx("http://x", { fetch: f as unknown as typeof fetch }))).toEqual({ left: 5, max: 9 });
    for (const day_max of [4, 0, "9", 9.5]) {
      f = rep({ day_left: 5, day_max });
      expect(await dayAllowance(ctx("http://x", { fetch: f as unknown as typeof fetch }))).toEqual({ left: 5 });
    }
  });
});

describe("suivi de plusieurs partages (/api/manage/watch)", () => {
  const G = new Uint8Array(32) as unknown as SGestion;
  const lire = (o: unknown, n = 1) =>
    surveiller(ctx("http://x", { fetch: (async () => new Response(JSON.stringify(o))) as unknown as typeof fetch }), Array.from({ length: n }, () => ({ sGestion: G, opensUsed: 0, state: "ready" })));
  const ETAT = { opens_used: 1, max_opens: 3, expires_in_s: 60, state: "ready" };

  it("états lus dans l'ordre ; cause connue gardée, mal formée ignorée", async () => {
    expect(await lire({ etats: [ETAT, { ...ETAT, state: "absent", cause: "wrong_password" }, { ...ETAT, cause: "<b>" }] }, 3)).toEqual([
      { opensUsed: 1, maxOpens: 3, expiresInS: 60, state: "ready" },
      { opensUsed: 1, maxOpens: 3, expiresInS: 60, state: "absent", cause: "wrong_password" },
      { opensUsed: 1, maxOpens: 3, expiresInS: 60, state: "ready" },
    ]);
  });

  it("nombre d'états différent, champ manquant ou mal typé : réponse refusée", async () => {
    for (const o of [{}, { etats: [] }, { etats: [ETAT, ETAT] }, { etats: [{ ...ETAT, max_opens: undefined }] }, { etats: [{ ...ETAT, state: 3 }] }])
      await expect(lire(o), JSON.stringify(o)).rejects.toBeInstanceOf(BadResponse);
  });
});
