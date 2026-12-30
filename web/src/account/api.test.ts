// Couche HTTP du compte (conception compte §8.6 ; conception du compte par passkey §6.4) : routes
// /api/account/* seulement, jeton de session dans X-Shh-Session et nulle part ailleurs (§8.5),
// aucun secret dans l'URL, JSON strict sans null, credential toujours SANS sortie PRF.
import { describe, expect, it, vi } from "vitest";
import * as A from "./api";
import { b64u } from "../engine/pure";

type Seen = { method: string; url: string; headers: Record<string, string>; body: unknown; init: RequestInit };

const B = (n: number, v = 1) => new Uint8Array(n).fill(v);
const S = (n: number, v = 1) => b64u(B(n, v));
const JETON = S(32, 9);
const OPTS = { challenge: S(32), rpId: "shh.test" };
const CEREMONIE = { etape: S(32, 4), options: OPTS };
const COFFRES = { blob_profil: S(4141, 6), gen_profil: 1 };
const OUV = { session: S(32, 2), h: S(16, 3), cred_id: S(20, 5), enveloppes: [S(60, 4), S(60, 8)], ...COFFRES };
const RECUP = { session: S(32, 2), h: S(16, 3), env_r: S(60, 4), ...COFFRES };
const PREUVE_A: A.Preuve = { altcha: "cHJldXZl", hp: "", shown_at: "jeton" };
/** Credential tel qu'un gestionnaire non conforme le rendrait : la sortie PRF doit être retirée. */
const CRED = { id: S(20, 5), rawId: S(20, 5), type: "public-key", response: { clientDataJSON: S(10) }, clientExtensionResults: { prf: { enabled: true, results: { first: S(32, 0xee) } }, hmacGetSecret: { output1: S(32, 0xee) } } };
const CRED_NET = { ...CRED, clientExtensionResults: { prf: { enabled: true } } };
const SORTIE = S(32, 0xee);

describe("réseau figé", () => {
  it("chaque requête a un délai (2 min pour un coffre, 30 s sinon) ; dépassé : « reseau »", async () => {
    const delais: number[] = [];
    const espion = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => (delais.push(ms), AbortSignal.abort()));
    const fige = { origin: "https://shh.test", fetch: ((_u: string, i: RequestInit) => (i.signal!.aborted ? Promise.reject(new DOMException("délai", "TimeoutError")) : new Promise(() => undefined))) as unknown as typeof fetch };
    try {
      await expect(A.connexionDebut(fige)).rejects.toThrow("reseau");
      await expect(A.lireCoffre(fige, JETON, "prive")).rejects.toThrow("reseau");
      expect(delais).toEqual([30_000, 120_000]);
    } finally {
      espion.mockRestore();
    }
  });
});

const ETAT = { h: S(16, 3), cree_le: "2026-11-14", telephone: null, site: { depuis: "2026-11" }, demande: null, attend: false, cle_a_changer: false, gen_profil: 3, passkey_restante: "" };

function net(reply: (s: Seen) => Response | Promise<Response>) {
  const seen: Seen[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    const s: Seen = { method: init.method ?? "GET", url, headers: { ...(init.headers as Record<string, string>) }, body: init.body === undefined ? undefined : JSON.parse(init.body as string), init };
    seen.push(s);
    return reply(s);
  }) as unknown as typeof globalThis.fetch;
  return { n: { origin: "https://shh.test", fetch } as A.Net, seen };
}
const ok = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });

/** Chaque fonction de l'API, sa route, son corps exact, et la réponse que le serveur donne. */
const CALLS: [string, (n: A.Net) => Promise<unknown>, string, unknown, unknown][] = [
  ["connexionDebut", (n) => A.connexionDebut(n), "POST signin/begin", {}, CEREMONIE],
  // Preuve anti-robot jointe à connexion/fin (après le geste) et à recup : ses trois champs seulement.
  ["connexionFin", (n) => A.connexionFin(n, { etape: S(32), credential: CRED, persistante: true }, { ...PREUVE_A, autre: "x" } as A.Preuve), "POST signin/finish", { etape: S(32), credential: CRED_NET, persistante: true, ...PREUVE_A }, OUV],
  ["recup", (n) => A.recup(n, { aR: B(32, 2), persistante: false }, PREUVE_A), "POST recovery", { a_r: S(32, 2), persistante: false, ...PREUVE_A }, RECUP],
  ["codeTelephone", (n) => A.codeTelephone(n, JETON), "POST phone/code", {}, { code: "01234567", fin: 5 }],
  ["fermerTelephone", (n) => A.fermerTelephone(n, JETON, true), "POST phone/close", { passkey: true }, {}],
  ["demander", (n) => A.demander(n, JETON, "cle"), "POST request", { geste: "cle" }, { demande: { geste: "cle", fin: 60, accord: false, passkey: "" } }],
  ["demander", (n) => A.demander(n, JETON, "passkey_retrait", "AQ"), "POST request", { geste: "passkey_retrait", passkey: "AQ" }, { demande: null }],
  ["annulerDemande", (n) => A.annulerDemande(n, JETON), "POST request/cancel", {}, {}],
  ["reauthCle", (n) => A.reauthCle(n, JETON, B(32, 2)), "POST reauth/key", { a_r: S(32, 2) }, {}],
  ["reauthDebut", (n) => A.reauthDebut(n, JETON), "POST reauth/begin", { but: "compte" }, CEREMONIE],
  ["reauthFin", (n) => A.reauthFin(n, JETON, S(32), CRED), "POST reauth/finish", { but: "compte", etape: S(32), credential: CRED_NET }, { enveloppes: [] }],
  ["passkeys", (n) => A.passkeys(n, JETON), "GET passkeys", undefined, { passkeys: [{ cred_id: S(20), ajoutee: "2026-11", etiquette: "", be: false, prf: true }] }],
  ["passkeysDebut", (n) => A.passkeysDebut(n, JETON), "POST passkeys/begin", {}, CEREMONIE],
  ["passkeysFin", (n) => A.passkeysFin(n, JETON, { etape: S(32), credential: CRED, env: B(60), etiquette: B(64) }), "POST passkeys/finish", { etape: S(32), credential: CRED_NET, env: S(60), etiquette: S(64) }, {}],
  ["passkeysEnveloppe", (n) => A.passkeysEnveloppe(n, JETON, B(60)), "POST passkeys/envelope", { env: S(60) }, {}],
  ["passkeysNommer", (n) => A.passkeysNommer(n, JETON, B(20), B(64)), "POST passkeys/rename", { cred_id: S(20), etiquette: S(64) }, {}],
  ["passkeysRetirer", (n) => A.passkeysRetirer(n, JETON, B(20)), "POST passkeys/remove", { cred_id: S(20) }, {}],
  ["recupRenouveler", (n) => A.recupRenouveler(n, JETON, B(32), B(60)), "POST recovery/renew", { v_r: S(32), env_r: S(60) }, {}],
  ["recupEnveloppe", (n) => A.recupEnveloppe(n, JETON), "GET recovery/envelope", undefined, { env_r: S(60) }],
  ["lireCoffre", (n) => A.lireCoffre(n, JETON, "prive"), "GET vault/private", undefined, { blob: S(4141), gen: 3 }],
  ["deconnexion", (n) => A.deconnexion(n, JETON), "POST signout", {}, {}],
  ["etat", (n) => A.etat(n, JETON), "GET ", undefined, ETAT],
  ["supprimer", (n) => A.supprimer(n, JETON), "POST delete", {}, {}],
];
const SANS_SESSION = new Set(["connexionDebut", "connexionFin", "recup"]);

describe("routes et en-têtes", () => {
  it("toutes les requêtes vont à /api/account*, méthode, chemin et corps exacts, même origine, sans redirection, rien dans l'URL, aucun null", async () => {
    for (const [name, call, route, corps, res] of CALLS) {
      const { n, seen } = net(() => ok(res));
      await call(n);
      expect(seen.length, name).toBe(1);
      const s = seen[0]!;
      expect(`${s.method} ${s.url.replace(/^https:\/\/shh\.test\/api\/account\/?/, "")}`, name).toBe(route);
      expect(s.url, name).not.toContain("?");
      expect(s.init.credentials, name).toBe("same-origin");
      expect(s.init.redirect, name).toBe("error");
      expect(s.body, name).toEqual(corps);
      expect(JSON.stringify(s.body ?? {}), name).not.toContain("null");
      expect(JSON.stringify(s.body ?? {}), name).not.toContain("=");
    }
  });

  it("sortie PRF et hmac-secret : jamais dans une requête, même si le credential les porte", async () => {
    for (const [name, call, , , res] of CALLS) {
      const { n, seen } = net(() => ok(res));
      await call(n);
      const t = JSON.stringify(seen[0]!.body ?? {});
      expect(t, name).not.toContain(SORTIE);
      expect(t, name).not.toMatch(/"results"|hmacGetSecret/);
    }
  });

  it("X-Shh-Session seulement sur les routes de session, avec le jeton exact", async () => {
    for (const [name, call, , , res] of CALLS) {
      const { n, seen } = net(() => ok(res));
      await call(n);
      const h = seen[0]!.headers;
      if (SANS_SESSION.has(name)) expect(Object.keys(h).filter((k) => k.toLowerCase() === "x-shh-session"), name).toEqual([]);
      else expect(h["X-Shh-Session"], name).toBe(JETON);
    }
  });

  it("enveloppe de taille fausse : refusée avant la requête", async () => {
    const { n, seen } = net(() => ok({}));
    await expect(A.passkeysEnveloppe(n, JETON, B(59))).rejects.toThrow("enveloppe_invalide");
    expect(seen).toEqual([]);
  });
});

describe("réponses", () => {
  it("cérémonie : étape de 32 octets et options (objet) ; sinon reponse_invalide", async () => {
    expect(await A.connexionDebut(net(() => ok(CEREMONIE)).n)).toEqual({ etape: S(32, 4), options: OPTS });
    for (const bad of [{ etape: S(31), options: OPTS }, { etape: S(32), options: null }, { etape: S(32), options: [] }, { etape: S(32) }])
      await expect(A.connexionDebut(net(() => ok(bad)).n)).rejects.toThrow("reponse_invalide");
  });

  it("connexion : session, h, passkey, 0 à 4 enveloppes de 60 octets, coffres", async () => {
    const o = await A.connexionFin(net(() => ok(OUV)).n, { etape: S(32), credential: CRED, persistante: false }, PREUVE_A);
    expect(o).toEqual({ session: S(32, 2), h: B(16, 3), credId: B(20, 5), enveloppes: [B(60, 4), B(60, 8)], blobProfil: B(4141, 6), genProfil: 1 });
    for (const bad of [{ ...OUV, enveloppes: [S(59)] }, { ...OUV, enveloppes: [S(60), S(60), S(60), S(60), S(60)] }, { ...OUV, enveloppes: null }, { ...OUV, cred_id: "" }, { ...OUV, h: S(15) }])
      await expect(A.connexionFin(net(() => ok(bad)).n, { etape: S(32), credential: CRED, persistante: false }, PREUVE_A)).rejects.toThrow("reponse_invalide");
  });

  it("recup : Env_r de 60 octets ; passkeys : libellé de 64 octets ou aucun", async () => {
    expect(await A.recup(net(() => ok(RECUP)).n, { aR: B(32), persistante: false }, PREUVE_A)).toMatchObject({ envR: B(60, 4), h: B(16, 3) });
    await expect(A.recup(net(() => ok({ ...RECUP, env_r: S(61) })).n, { aR: B(32), persistante: false }, PREUVE_A)).rejects.toThrow("reponse_invalide");
    expect(await A.passkeys(net(() => ok({ passkeys: [{ cred_id: S(20), ajoutee: "2026-11", etiquette: S(64, 2), be: true, prf: false }] })).n, JETON)).toEqual([{ credId: B(20), ajoutee: "2026-11", etiquette: B(64, 2), be: true, prf: false }]);
    for (const bad of [{ passkeys: [{ cred_id: S(20), ajoutee: "2026-11", etiquette: S(63), be: true, prf: false }] }, { passkeys: [{ cred_id: S(20), ajoutee: "2026-11-02", etiquette: "", be: true, prf: false }] }, { passkeys: [{ cred_id: S(20), ajoutee: "2026-11", etiquette: "", be: "oui", prf: false }] }, { passkeys: {} }])
      await expect(A.passkeys(net(() => ok(bad)).n, JETON)).rejects.toThrow("reponse_invalide");
  });

  it("GET /api/account : date de création et téléphone connecté, forme stricte ; code de 8 chiffres", async () => {
    const VU = { creeLe: "2026-11-14", telephone: null, demande: null, attend: false, cleAChanger: false, genProfil: 3, passkeyRestante: "" };
    const lire = (v: unknown) => A.etat(net(() => ok(v)).n, JETON);
    expect(await lire(ETAT)).toEqual(VU);
    const demande = { geste: "code", fin: 60, accord: true, passkey: "" };
    expect(await lire({ ...ETAT, demande, attend: true, cle_a_changer: true })).toEqual({ ...VU, demande, attend: true, cleAChanger: true });
    for (const telephone of [{ depuis: "2026-10", passkey: "AQ" }, { depuis: null, passkey: "" }]) expect(await lire({ ...ETAT, telephone, passkey_restante: "Ag" })).toEqual({ ...VU, telephone, passkeyRestante: "Ag" });
    for (const bad of [{ cree_le: 3 }, { telephone: undefined }, { telephone: "oui" }, { telephone: { depuis: "2026", passkey: "" } }, { telephone: { depuis: "2026-10" } }, { telephone: { passkey: "" } }, { passkey_restante: undefined }, { demande: { ...demande, passkey: undefined } }, { demande: undefined }, { demande: { ...demande, geste: "autre" } }, { demande: { ...demande, fin: "60" } }, { demande: { geste: "code", fin: 60 } }, { attend: undefined }, { cle_a_changer: 1 }, { gen_profil: "3" }])
      await expect(lire({ ...ETAT, ...bad })).rejects.toThrow("reponse_invalide");
    for (const bad of [{ code: "1234567", fin: 5 }, { code: 12345678, fin: 5 }, { code: "12345678" }])
      await expect(A.codeTelephone(net(() => ok(bad)).n, JETON)).rejects.toThrow("reponse_invalide");
  });

  it("réponse mal formée (taille, type) : reponse_invalide", async () => {
    await expect(A.lireCoffre(net(() => ok({ blob: S(10), gen: "3" })).n, JETON, "prive")).rejects.toThrow("reponse_invalide");
    await expect(A.connexionDebut(net(() => new Response("pas du json")).n)).rejects.toThrow("reponse_invalide");
  });

  it("erreurs du serveur : code, date, gen, Retry-After", async () => {
    const err = async (r: Response) => {
      try {
        await A.lireCoffre(net(() => r).n, JETON, "prive");
      } catch (e) {
        return e as A.CompteError;
      }
      throw new Error("pas d'erreur");
    };
    const id = await err(ok({ error: "identifiants" }, 403));
    expect([id.status, id.code]).toEqual([403, "identifiants"]);
    expect(id).toBeInstanceOf(A.CompteError);
    expect((await err(ok({ error: "conflict", gen: 7 }, 409))).gen).toBe(7);
    const lim = await err(new Response(JSON.stringify({ error: "limit" }), { status: 429, headers: { "Retry-After": "120" } }));
    expect([lim.code, lim.retryAfterS]).toEqual(["limit", 120]);
    expect((await err(new Response("", { status: 401 }))).code).toBe("http_401");
    const ban = { id: "B-7KQ2-M9XA-00001", motif: 6 };
    expect((await err(ok({ error: "banni", ...ban, efface: "2026-12-04" }, 403))).ban).toEqual({ ...ban, efface: "2026-12-04" });
    expect((await err(ok({ error: "banni", ...ban }, 403))).ban).toEqual(ban);
    // Réponse mal formée : jamais affichée.
    for (const x of [{ motif: 11 }, { motif: 0 }, { id: "<b>" }, { efface: "demain" }]) expect((await err(ok({ error: "banni", ...ban, ...x }, 403))).ban).toBeUndefined();
  });

  it("coupure réseau : Error(\"reseau\"), sans nouvel essai", async () => {
    let n = 0;
    const f = (async () => (n++, Promise.reject(new TypeError("failed")))) as unknown as typeof fetch;
    await expect(A.deconnexion({ origin: "https://shh.test", fetch: f }, JETON)).rejects.toThrow("reseau");
    expect(n).toBe(1);
  });
});
