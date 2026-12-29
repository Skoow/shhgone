import { describe, expect, it, vi } from "vitest";
import { cleRetourDeposer, clesRetour, colisLire, decrireDeposer, decrireLire, detruire, exclure, gestion, meta, metaPatient, reglages, rejoindre, relaisAppel, SalonError, signaler, sondeAppel, verifier, type Net } from "./api";
import { creerSalon } from "../account/api";
import { CompteError } from "../account/api";

type Vu = { url: string; init: RequestInit };
function net(status: number, body: unknown, headers: Record<string, string> = {}): { n: Net; vus: Vu[] } {
  const vus: Vu[] = [];
  const n: Net = {
    origin: "https://shhgone.test",
    fetch: async (url, init) => {
      vus.push({ url: String(url), init: init ?? {} });
      return new Response(body === undefined ? null : JSON.stringify(body), { status, headers });
    },
  };
  return { n, vus };
}
const k32 = new Uint8Array(32).fill(1);
const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64url");
const h = (v: Vu) => v.init.headers as Record<string, string>;

describe("salon/api", () => {
  it("meta : X-Shh-Access seul, même origine, sans redirection", async () => {
    const { n, vus } = net(200, { expires_in_s: 3600, salt: b64(new Uint8Array(16).fill(2)), kdf_ops: 3, kdf_mem: 67108864 });
    const m = await meta(n, k32);
    expect(m).toMatchObject({ expiresInS: 3600, kdfOps: 3, kdfMem: 67108864 });
    expect(m.salt.length).toBe(16);
    expect(vus[0]!.url).toBe("https://shhgone.test/api/rooms/meta");
    expect(h(vus[0]!)).toEqual({ "X-Shh-Access": b64(k32) });
    expect(vus[0]!.init).toMatchObject({ method: "GET", credentials: "same-origin", redirect: "error" });
  });
  it("meta (6 décembre) : places, complet et preuve anti-robot lus ; absents (serveur plus ancien) : 0, faux, faux", async () => {
    const base = { expires_in_s: 3600, salt: b64(new Uint8Array(16).fill(2)), kdf_ops: 3, kdf_mem: 67108864 };
    expect(await meta(net(200, { ...base, max_members: 7, full: true, antirobot: true }).n, k32)).toMatchObject({ maxMembers: 7, complet: true, robot: true });
    expect(await meta(net(200, base).n, k32)).toMatchObject({ maxMembers: 0, complet: false, robot: false });
    // Valeur hors bornes : ignorée (0), jamais une place de plus que le serveur.
    expect(await meta(net(200, { ...base, max_members: 99 }).n, k32)).toMatchObject({ maxMembers: 0 });
  });
  it("verifier (décision n° 6 du 6 décembre) : même route que rejoindre avec check, aucune place ; refus rendus tels quels", async () => {
    const { n, vus } = net(200, { ok: true });
    await verifier(n, k32, new Uint8Array(32).fill(5));
    expect(vus[0]!.url).toBe("https://shhgone.test/api/rooms/join");
    expect(JSON.parse(String(vus[0]!.init.body))).toEqual({ proof: b64(new Uint8Array(32).fill(5)), check: true });
    const r = net(200, { ok: true });
    await verifier(r.n, k32, k32, new Uint8Array(32).fill(6), { altcha: "A", hp: "", shown_at: "S" });
    expect(h(r.vus[0]!)["X-Shh-Manage"]).toBe(b64(new Uint8Array(32).fill(6)));
    expect(JSON.parse(String(r.vus[0]!.init.body))).toEqual({ proof: b64(k32), check: true, altcha: "A", hp: "", shown_at: "S" });
    await expect(verifier(net(200, {}).n, k32, k32)).rejects.toThrow("reponse_invalide");
    expect(await verifier(net(409, { error: "full" }).n, k32, k32).catch((x) => x)).toMatchObject({ code: "full" });
    expect(await verifier(net(429, { error: "limit", retry_after_s: 300 }).n, k32, k32).catch((x) => x)).toMatchObject({ code: "limit", retryS: 300 });
  });
  it("rejoindre : 403 antirobot rendu tel quel ; avec la preuve anti-robot, ses trois champs partent avec K_preuve_s", async () => {
    const refus = await rejoindre(net(403, { error: "antirobot" }).n, k32, k32).catch((x) => x);
    expect(refus).toBeInstanceOf(SalonError);
    expect((refus as SalonError).code).toBe("antirobot");
    const { n, vus } = net(403, { error: "full" });
    await rejoindre(n, k32, k32, undefined, { altcha: "A", hp: "", shown_at: "S" }).catch(() => undefined);
    expect(JSON.parse(String(vus[0]!.init.body))).toEqual({ proof: b64(k32), altcha: "A", hp: "", shown_at: "S" });
  });
  it("rejoindre : preuve dans le corps ; créateur : X-Shh-Manage = jeton de gestion", async () => {
    const rep = { member_token: "T".repeat(43), seat: 0, seq: 4, nonce_arrivee: b64(new Uint8Array(16).fill(3)), expires_in_s: 60, max_members: 4, members_can_destroy: false, budget_left: 10 };
    const { n, vus } = net(200, rep);
    const e = await rejoindre(n, k32, new Uint8Array(32).fill(5), new Uint8Array(32).fill(6));
    expect(e).toMatchObject({ jeton: "T".repeat(43), siege: 0, seq: 4, maxMembers: 4 });
    expect(h(vus[0]!)["X-Shh-Manage"]).toBe(b64(new Uint8Array(32).fill(6)));
    expect(JSON.parse(String(vus[0]!.init.body))).toEqual({ proof: b64(new Uint8Array(32).fill(5)) });
  });
  it("D42-102 : sièges 0 à 19 acceptés (salons de 20 places), 20 refusé", async () => {
    const rep = (seat: number) => ({ member_token: "T".repeat(43), seat, seq: 4, nonce_arrivee: b64(new Uint8Array(16).fill(3)), expires_in_s: 60, max_members: 20, members_can_destroy: false, budget_left: 10 });
    for (const s of [10, 19]) expect(await rejoindre(net(200, rep(s)).n, k32, k32)).toMatchObject({ siege: s, maxMembers: 20 });
    await expect(rejoindre(net(200, rep(20)).n, k32, k32)).rejects.toThrow("reponse_invalide");
  });
  it("réponse mal formée : reponse_invalide ; erreur : SalonError avec essais et délai", async () => {
    await expect(rejoindre(net(200, { seat: 0 }).n, k32, k32)).rejects.toThrow("reponse_invalide");
    const e = await rejoindre(net(403, { error: "bad_password", attempts_left: 4 }).n, k32, k32).catch((x) => x);
    expect(e).toBeInstanceOf(SalonError);
    expect(e).toMatchObject({ status: 403, code: "bad_password", attemptsLeft: 4 });
    const l = await meta(net(429, { error: "limit", retry_after_s: 30 }, { "Retry-After": "30" }).n, k32).catch((x) => x);
    expect(l).toMatchObject({ code: "limit", retryS: 30 });
    // SM-12 : 409 budget avec la place restante ; nombre invalide ignoré.
    expect(await meta(net(409, { error: "budget", reste: 314572800 }).n, k32).catch((x) => x)).toMatchObject({ status: 409, code: "budget", reste: 314572800 });
    expect((await meta(net(409, { error: "budget", reste: -1 }).n, k32).catch((x) => x)).reste).toBeUndefined();
    const coupe: Net = { origin: "", fetch: async () => Promise.reject(new TypeError("x")) };
    await expect(meta(coupe, k32)).rejects.toThrow("reseau");
  });
  it.each(["limit", "rate"])("metaPatient : un 429 %s court est attendu une fois, puis meta repart ; long ou répété : rendu tel quel", async (error) => {
    const ok = { expires_in_s: 3600, salt: b64(new Uint8Array(16).fill(2)), kdf_ops: 3, kdf_mem: 67108864 };
    const reponses = [new Response(JSON.stringify({ error, retry_after_s: 12 }), { status: 429, headers: { "Retry-After": "12" } }), new Response(JSON.stringify(ok), { status: 200 })];
    const appels: string[] = [];
    const n: Net = { origin: "https://shhgone.test", fetch: async (u) => (appels.push(String(u)), reponses.shift()!) };
    const attentes: number[] = [];
    const m = await metaPatient(n, k32, async (ms) => void attentes.push(ms));
    expect(m.expiresInS).toBe(3600);
    expect(attentes).toEqual([12_000]);
    expect(appels).toEqual(["https://shhgone.test/api/rooms/meta", "https://shhgone.test/api/rooms/meta"]);
    // Attente longue (blocage d'une heure) : aucun second essai.
    const long = await metaPatient(net(429, { error, retry_after_s: 3600 }, { "Retry-After": "3600" }).n, k32, async () => expect.unreachable()).catch((x) => x);
    expect(long).toMatchObject({ code: error, retryS: 3600 });
    // Second refus : rendu, pas de boucle.
    const { n: n2, vus } = net(429, { error, retry_after_s: 5 }, { "Retry-After": "5" });
    expect(await metaPatient(n2, k32, async () => undefined).catch((x) => x)).toMatchObject({ code: error });
    expect(vus).toHaveLength(2);
  });
  it("gestion, détruire, signaler, réglages, exclure", async () => {
    let r = net(200, { expires_in_s: 10, present: 2 });
    expect(await gestion(r.n, k32)).toEqual({ expiresInS: 10, present: 2 });
    r = net(200, {});
    await detruire(r.n, k32, true);
    expect(h(r.vus[0]!)).toMatchObject({ "X-Shh-Manage": b64(k32) });
    expect(h(r.vus[0]!)["X-Shh-Membre"]).toBeUndefined();
    expect(JSON.parse(String(r.vus[0]!.init.body))).toEqual({ reason: "report" });
    await detruire(r.n, k32);
    expect(h(r.vus[1]!)).toMatchObject({ "X-Shh-Manage": b64(k32) });
    await signaler(r.n, "J".repeat(43), 3);
    expect(r.vus[2]!.url).toMatch(/\/report$/);
    expect(h(r.vus[2]!)["X-Shh-Membre"]).toBe("J".repeat(43));
    expect(JSON.parse(String(r.vus[2]!.init.body))).toEqual({ categorie: 3 });
    r = net(200, { max_members: 5, expires_in_s: 3600, depuis: 0 });
    expect(await reglages(r.n, k32, { maxMembers: 5 })).toEqual({ maxMembers: 5, expiresInS: 3600, depuis: 0 });
    expect(JSON.parse(String(r.vus[0]!.init.body))).toEqual({ max_members: 5 });
    r = net(200, {});
    await exclure(r.n, k32, { siege: 2, nonce: new Uint8Array(16), r: 1, kAccesNouvelle: new Uint8Array(32).fill(9), vPreuve: k32, salt: new Uint8Array(16), kdfOps: 3, kdfMem: 67108864 });
    expect(h(r.vus[0]!)["X-Shh-Access-New"]).toBe(b64(new Uint8Array(32).fill(9)));
    expect(JSON.parse(String(r.vus[0]!.init.body))).toMatchObject({ seat: 2, r: 1, kdf_ops: 3, kdf_mem: 67108864, salt: b64(new Uint8Array(16)) });
  });
  it("renouvellement payant : dix jetons exactement, le premier en en-tête, les neuf autres dans le corps", async () => {
    const jetons = Array.from({ length: 10 }, (_, i) => String(i).repeat(472));
    const r = net(200, { max_members: 5, expires_in_s: 21600, depuis: 4 });
    await reglages(r.n, k32, { renouvelerH: 6, jetonsAnonymes: jetons });
    expect(h(r.vus[0]!).Authorization).toBe(`PrivateToken token=${jetons[0]}`);
    expect(JSON.parse(String(r.vus[0]!.init.body))).toEqual({ renouveler_h: 6, jetons: jetons.slice(1) });
    for (const faux of [jetons.slice(1), [...jetons, jetons[0]!], [...jetons.slice(1), "court"]]) await expect(reglages(r.n, k32, { renouvelerH: 6, jetonsAnonymes: faux })).rejects.toThrow("jeton_invalide");
    expect(r.vus).toHaveLength(1);
  });
});

describe("salon/api : relais d'appel", () => {
  const M = "M".repeat(43);
  it("réseau figé : la demande est coupée après 30 s", async () => {
    const delai = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => AbortSignal.abort());
    const n: Net = { origin: "https://shhgone.test", fetch: (_u, i) => new Promise((_ok, ko) => i?.signal?.aborted && ko(i.signal.reason)) };
    await expect(relaisAppel(n, M)).rejects.toThrow("reseau");
    await expect(sondeAppel(n, M)).rejects.toThrow("reseau");
    expect(delai.mock.calls).toEqual([[30_000], [30_000]]);
    delai.mockRestore();
  });
  const rep = { urls: ["turn:turn.example:3478?transport=udp", "turns:turn.example:5349?transport=tcp"], username: `1797990888:${"a".repeat(32)}`, credential: `${"b".repeat(27)}=`, ttl_s: 120, gratuit: true, attente_s: 1920 };
  it("gratuit : aucun jeton anonyme joint, même donné ; payant : jeton en en-tête, jamais dans le corps", async () => {
    const r = net(200, rep);
    expect(await relaisAppel(r.n, M, { gratuit: true, jetonAnonyme: "A".repeat(472) })).toEqual({ urls: rep.urls, username: rep.username, credential: rep.credential, ttlS: 120, gratuit: true, attenteS: 1920 });
    expect(h(r.vus[0]!)["X-Shh-Membre"]).toBe(M);
    expect(h(r.vus[0]!).Authorization).toBeUndefined();
    expect(JSON.parse(String(r.vus[0]!.init.body))).toEqual({ gratuit: true });
    await relaisAppel(r.n, M, { jetonAnonyme: "A".repeat(472) });
    expect(h(r.vus[1]!).Authorization).toBe(`PrivateToken token=${"A".repeat(472)}`);
    expect(JSON.parse(String(r.vus[1]!.init.body))).toEqual({});
    await expect(relaisAppel(r.n, M, { jetonAnonyme: "court" })).rejects.toThrow("jeton_invalide");
    expect(r.vus).toHaveLength(2);
  });
  it.each([
    ["adresse qui n'est pas un relais", { urls: ["stun:turn.example:3478"] }],
    ["adresse web", { urls: ["https://turn.example"] }],
    ["une mauvaise adresse parmi de bonnes", { urls: [...rep.urls, "stun:x:1"] }],
    ["aucune adresse", { urls: [] }],
    ["trop d'adresses", { urls: Array(5).fill(rep.urls[0]) }],
    ["identifiant", { username: "bob" }],
    ["mot de passe", { credential: "x" }],
    ["gratuit absent", { gratuit: undefined }],
    ["durée", { ttl_s: -1 }],
  ])("réponse refusée : %s", async (_, faux) => {
    await expect(relaisAppel(net(200, { ...rep, ...faux }).n, M)).rejects.toThrow("reponse_invalide");
  });
  it("sonde : n'ouvre rien, durée rendue", async () => {
    const r = net(200, { gratuit: true, ttl_s: 90 });
    expect(await sondeAppel(r.n, M)).toEqual({ gratuit: true, ttlS: 90 });
    expect(JSON.parse(String(r.vus[0]!.init.body))).toEqual({ gratuit: true, sonde: true });
    await expect(sondeAppel(net(200, { ttl_s: 90 }).n, M)).rejects.toThrow("reponse_invalide");
  });
});

describe("salon/api entrée libre (D42-113)", () => {
  const J = "J".repeat(43);
  it("description : PUT {r_d, description} et GET ; aucune (204) : null ; une erreur reste une erreur", async () => {
    const d = new Uint8Array(65536).fill(7);
    let r = net(200, {});
    await decrireDeposer(r.n, J, 12, d);
    expect(r.vus[0]!.url).toBe("https://shhgone.test/api/rooms/description");
    expect(r.vus[0]!.init.method).toBe("PUT");
    expect(h(r.vus[0]!)["X-Shh-Membre"]).toBe(J);
    expect(JSON.parse(String(r.vus[0]!.init.body))).toEqual({ r_d: 12, description: b64(d) });
    await expect(decrireDeposer(r.n, J, 12, new Uint8Array(10))).rejects.toThrow("argument_invalide");
    r = net(200, { r_d: 12, description: b64(d) });
    const o = (await decrireLire(r.n, J))!;
    expect(o.rD).toBe(12);
    expect(o.blob).toEqual(d);
    expect(r.vus[0]!.init.method).toBe("GET");
    await expect(decrireLire(net(200, { r_d: 12, description: b64(new Uint8Array(3)) }).n, J)).rejects.toThrow("reponse_invalide");
    expect(await decrireLire(net(204, undefined).n, J)).toBeNull();
    expect(await decrireLire(net(403, { error: "excluded" }).n, J).catch((x) => x)).toMatchObject({ status: 403, code: "excluded" });
  });
  it("clé de retour (1 312 octets), clés de retour (créateur), colis (1 236 octets)", async () => {
    const k = new Uint8Array(1312).fill(3);
    let r = net(200, {});
    await cleRetourDeposer(r.n, J, k);
    expect(r.vus[0]!.url).toMatch(/\/return-key$/);
    expect(JSON.parse(String(r.vus[0]!.init.body))).toEqual({ key: b64(k) });
    await expect(cleRetourDeposer(r.n, J, new Uint8Array(1280))).rejects.toThrow("argument_invalide");
    r = net(200, { keys: [{ seat: 2, nonce_arrivee: b64(new Uint8Array(16).fill(1)), key: b64(k) }] });
    const l = await clesRetour(r.n, k32);
    expect(h(r.vus[0]!)).toEqual({ "X-Shh-Manage": b64(k32) });
    expect(l).toEqual([{ siege: 2, nonce: new Uint8Array(16).fill(1), cle: k }]);
    await expect(clesRetour(net(200, { keys: [{ seat: 2, nonce_arrivee: "", key: b64(k) }] }).n, k32)).rejects.toThrow("reponse_invalide");
    await expect(clesRetour(net(200, { keys: null }).n, k32)).rejects.toThrow("reponse_invalide");
    const c = new Uint8Array(1236).fill(4);
    r = net(200, { parcel: b64(c) });
    expect(await colisLire(r.n, J)).toEqual(c);
    expect(await colisLire(net(404, { error: "no_parcel" }).n, J).catch((x) => x)).toMatchObject({ code: "no_parcel" });
  });
  it("exclure avec description, r_d et colis", async () => {
    const r = net(200, {});
    const d = new Uint8Array(65536).fill(1);
    const c = new Uint8Array(1236).fill(2);
    await exclure(r.n, k32, {
      siege: 2, nonce: new Uint8Array(16), r: 1, kAccesNouvelle: k32, vPreuve: k32, salt: new Uint8Array(16), kdfOps: 3, kdfMem: 67108864,
      entree: { rD: 9, description: d, colis: [{ siege: 3, nonce: new Uint8Array(16).fill(5), colis: c }] },
    });
    expect(JSON.parse(String(r.vus[0]!.init.body))).toMatchObject({
      r_d: 9, description: b64(d), parcels: [{ seat: 3, nonce_arrivee: b64(new Uint8Array(16).fill(5)), parcel: b64(c) }],
    });
  });
});

describe("account/api creerSalon", () => {
  it("POST /api/rooms avec X-Shh-Session et les en-têtes du salon", async () => {
    const { n, vus } = net(201, { expires_in_s: 86400 });
    expect(await creerSalon(n, "S".repeat(43), { acces: "A", gestion: "G" }, { ttl_hours: 24 })).toEqual({ expiresInS: 86400 });
    expect(vus[0]!.url).toBe("https://shhgone.test/api/rooms");
    expect(h(vus[0]!)).toMatchObject({ "X-Shh-Session": "S".repeat(43), "X-Shh-Access": "A", "X-Shh-Manage": "G" });
  });
  it("refus palier : limites du palier", async () => {
    const e = await creerSalon(net(409, { error: "palier", salons: 1, places: 4, heures: 24 }).n, "S", { acces: "A", gestion: "G" }, {}).catch((x) => x);
    expect(e).toBeInstanceOf(CompteError);
    expect(e.palier).toEqual({ salons: 1, places: 4, heures: 24 });
  });
});
