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
const COFFRES = { blob_profil: S(4141, 6), gen_profil: 1, blob_prive: S(4141, 7), gen_prive: 2 };
const OUV = { session: S(32, 2), h: S(16, 3), cred_id: S(20, 5), enveloppes: [S(60, 4), S(60, 8)], ...COFFRES };
const RECUP = { session: S(32, 2), h: S(16, 3), env_r: S(60, 4), ...COFFRES };
const PREUVE_A: A.Preuve = { altcha: "cHJldXZl", hp: "", shown_at: "jeton" };
/** Credential tel qu'un gestionnaire non conforme le rendrait : la sortie PRF doit être retirée. */
const CRED = { id: S(20, 5), rawId: S(20, 5), type: "public-key", response: { clientDataJSON: S(10) }, clientExtensionResults: { prf: { enabled: true, results: { first: S(32, 0xee) } }, hmacGetSecret: { output1: S(32, 0xee) } } };
const CRED_NET = { ...CRED, clientExtensionResults: { prf: { enabled: true } } };
const SORTIE = S(32, 0xee);
/** Clé d'appareil et signature (D42-119). */
const APP = { cle: B(65, 4), sig: B(64, 5) };
const APP_NET = { cle: S(65, 4), sig: S(64, 5) };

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

const ETAT = { h: S(16, 3), cree_le: "2026-11-14", palier: "confirme", confirme_le: null, limites: { salons: 1, places: 4, heures: 24 }, salons_actifs: 0 };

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
  ["inscriptionDebut", (n) => A.inscriptionDebut(n, { altcha: "x", hp: "", shown_at: "t" }), "POST signup/begin", { altcha: "x", hp: "", shown_at: "t" }, CEREMONIE],
  [
    "inscriptionFin",
    (n) => A.inscriptionFin(n, { etape: S(32), credential: CRED, pCanon: "lea", pseudo: "Lea", env: null, vR: B(32), envR: B(60), blobProfil: B(4141), blobPrive: B(4141), persistante: false, etiquette: B(64), credEtiquette: null, appareil: APP }),
    "POST signup/finish",
    { etape: S(32), credential: CRED_NET, p_canon: "lea", pseudo: "lea", env: "", v_r: S(32), env_r: S(60), blob_profil: S(4141), blob_prive: S(4141), persistante: false, etiquette: S(64), cred_etiquette: "", appareil: APP_NET },
    { session: S(32), h: S(16) },
  ],
  ["connexionDebut", (n) => A.connexionDebut(n), "POST signin/begin", {}, CEREMONIE],
  // Preuve anti-robot jointe à connexion/fin (après le geste) et à recup : ses trois champs seulement.
  ["connexionFin", (n) => A.connexionFin(n, { etape: S(32), credential: CRED, persistante: true, etiquette: null, appareil: APP }, { ...PREUVE_A, autre: "x" } as A.Preuve), "POST signin/finish", { etape: S(32), credential: CRED_NET, persistante: true, etiquette: "", ...PREUVE_A, appareil: APP_NET }, OUV],
  ["recup", (n) => A.recup(n, { aR: B(32, 2), persistante: false, etiquette: null, appareil: APP }, PREUVE_A), "POST recovery", { a_r: S(32, 2), persistante: false, etiquette: "", ...PREUVE_A, appareil: APP_NET }, RECUP],
  ["attendre", (n) => A.attendre(n, S(32, 6), "passkey"), "POST device/wait", { jeton: S(32, 6) }, OUV],
  ["repondre", (n) => A.repondre(n, JETON, false), "POST device/answer", { accepter: false }, {}],
  ["reauthDebut", (n) => A.reauthDebut(n, JETON, "compte"), "POST reauth/begin", { but: "compte" }, CEREMONIE],
  ["reauthDebut salons", (n) => A.reauthDebut(n, JETON, "salons"), "POST reauth/begin", { but: "salons" }, CEREMONIE],
  ["reauthFin", (n) => A.reauthFin(n, JETON, "compte", S(32), CRED), "POST reauth/finish", { but: "compte", etape: S(32), credential: CRED_NET }, { enveloppes: [] }],
  ["passkeys", (n) => A.passkeys(n, JETON), "GET passkeys", undefined, { passkeys: [{ cred_id: S(20), ajoutee: "2026-11", etiquette: "", be: false, prf: true }] }],
  ["passkeysDebut", (n) => A.passkeysDebut(n, JETON), "POST passkeys/begin", {}, CEREMONIE],
  ["passkeysFin", (n) => A.passkeysFin(n, JETON, { etape: S(32), credential: CRED, env: B(60), etiquette: B(64) }), "POST passkeys/finish", { etape: S(32), credential: CRED_NET, env: S(60), etiquette: S(64) }, {}],
  ["passkeysEnveloppe", (n) => A.passkeysEnveloppe(n, JETON, B(60)), "POST passkeys/envelope", { env: S(60) }, {}],
  ["passkeysNommer", (n) => A.passkeysNommer(n, JETON, B(20), B(64)), "POST passkeys/rename", { cred_id: S(20), etiquette: S(64) }, {}],
  ["passkeysRetirer", (n) => A.passkeysRetirer(n, JETON, B(20)), "POST passkeys/remove", { cred_id: S(20) }, {}],
  ["recupRenouveler", (n) => A.recupRenouveler(n, JETON, B(32), B(60)), "POST recovery/renew", { v_r: S(32), env_r: S(60) }, {}],
  ["recupEnveloppe", (n) => A.recupEnveloppe(n, JETON), "GET recovery/envelope", undefined, { env_r: S(60) }],
  ["pseudoLibreInvite", (n) => A.pseudoLibreInvite(n, "lea", "Lea"), "POST username/available", { p_canon: "lea", pseudo: "lea" }, { libre: true }],
  ["lireCoffre", (n) => A.lireCoffre(n, JETON, "prive"), "GET vault/private", undefined, { blob: S(4141), gen: 3 }],
  ["ecrireCoffre", (n) => A.ecrireCoffre(n, JETON, "profil", 3, B(4141)), "PUT vault/profile", { if_gen: 3, blob: S(4141) }, { gen: 4 }],
  ["pseudoVerifier", (n) => A.pseudoVerifier(n, { jeton: JETON }, "lea", "Lea"), "POST username/check", { p_canon: "lea", pseudo: "lea" }, { libre: true }],
  ["pseudoVerifier (étape)", (n) => A.pseudoVerifier(n, { etape: S(32) }, "lea", "Lea"), "POST username/check", { etape: S(32), p_canon: "lea", pseudo: "lea" }, { libre: false }],
  ["changerPseudo", (n) => A.changerPseudo(n, JETON, "lea", "Lea"), "POST username", { p_canon: "lea", pseudo: "lea" }, {}],
  ["lierPass", (n) => A.lierPass(n, JETON, B(32)), "POST pass", { pass: S(32) }, {}],
  ["deconnexion", (n) => A.deconnexion(n, JETON), "POST signout", {}, {}],
  ["etiquetterSession", (n) => A.etiquetterSession(n, JETON, B(64)), "POST sessions/label", { etiquette: S(64) }, {}],
  ["etat", (n) => A.etat(n, JETON), "GET ", undefined, ETAT],
  ["sessions", (n) => A.sessions(n, JETON), "GET sessions", undefined, { sessions: [{ sid: S(16), ajoutee: "2026-11", etiquette: S(64), courante: true, persistante: false, par_recup: false }] }],
  ["fermerSession", (n) => A.fermerSession(n, JETON, { sid: S(16) }), "POST sessions/close", { sid: S(16) }, {}],
  ["fermerAutres", (n) => A.fermerSession(n, JETON, { autres: true }), "POST sessions/close", { autres: true }, {}],
  ["supprimer", (n) => A.supprimer(n, JETON), "POST delete", {}, { salons_fermes: 2 }],
];
const SANS_SESSION = new Set(["attendre", "pseudoLibreInvite", "inscriptionDebut", "inscriptionFin", "connexionDebut", "connexionFin", "recup", "pseudoVerifier (étape)"]);

describe("routes et en-têtes", () => {
  it("toutes les requêtes vont à /api/account*, méthode, chemin et corps exacts, même origine, sans redirection, rien dans l'URL, aucun null", async () => {
    for (const [name, call, route, corps, res] of CALLS) {
      const { n, seen } = net(() => ok(res, name === "inscriptionFin" ? 201 : 200));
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
      const { n, seen } = net(() => ok(res, name === "inscriptionFin" ? 201 : 200));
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
    const o = await A.connexionFin(net(() => ok(OUV)).n, { etape: S(32), credential: CRED, persistante: false, etiquette: null, appareil: APP }, PREUVE_A);
    expect(o).toEqual({ session: S(32, 2), h: B(16, 3), credId: B(20, 5), enveloppes: [B(60, 4), B(60, 8)], blobProfil: B(4141, 6), genProfil: 1, blobPrive: B(4141, 7), genPrive: 2 });
    for (const bad of [{ ...OUV, enveloppes: [S(59)] }, { ...OUV, enveloppes: [S(60), S(60), S(60), S(60), S(60)] }, { ...OUV, enveloppes: null }, { ...OUV, cred_id: "" }, { ...OUV, h: S(15) }])
      await expect(A.connexionFin(net(() => ok(bad)).n, { etape: S(32), credential: CRED, persistante: false, etiquette: null, appareil: APP }, PREUVE_A)).rejects.toThrow("reponse_invalide");
  });

  // D42-119 : nouvel appareil, 202 { attente, jeton, fin } ; device/wait rend la même forme sans
  // jeton (gardé), ou la connexion ouverte (forme de connexion/fin ou de recup).
  it("attente d'un nouvel appareil : jeton et fin ; device/wait", async () => {
    const att = { attente: true, jeton: S(32, 6), fin: 1797984000 };
    const corps = { etape: S(32), credential: CRED, persistante: false, etiquette: null, appareil: APP };
    expect(await A.connexionFin(net(() => ok(att, 202)).n, corps, PREUVE_A)).toEqual(att);
    expect(await A.recup(net(() => ok(att, 202)).n, { aR: B(32), persistante: false, etiquette: null, appareil: APP }, PREUVE_A)).toEqual(att);
    for (const bad of [{ ...att, jeton: S(31) }, { ...att, fin: -1 }, { attente: true, fin: 1 }])
      await expect(A.connexionFin(net(() => ok(bad, 202)).n, corps, PREUVE_A)).rejects.toThrow("reponse_invalide");
    expect(await A.attendre(net(() => ok({ attente: true, fin: 5 }, 202)).n, S(32, 6), "cle")).toEqual({ attente: true, jeton: S(32, 6), fin: 5 });
    expect(await A.attendre(net(() => ok(RECUP)).n, S(32, 6), "cle")).toMatchObject({ envR: B(60, 4) });
    expect(await A.attendre(net(() => ok(OUV)).n, S(32, 6), "passkey")).toMatchObject({ credId: B(20, 5) });
    await expect(A.attendre(net(() => ok(RECUP)).n, S(32, 6), "passkey")).rejects.toThrow("reponse_invalide");
  });

  it("recup : Env_r de 60 octets ; passkeys : libellé de 64 octets ou aucun", async () => {
    expect(await A.recup(net(() => ok(RECUP)).n, { aR: B(32), persistante: false, etiquette: null, appareil: APP }, PREUVE_A)).toMatchObject({ envR: B(60, 4), h: B(16, 3) });
    await expect(A.recup(net(() => ok({ ...RECUP, env_r: S(61) })).n, { aR: B(32), persistante: false, etiquette: null, appareil: APP }, PREUVE_A)).rejects.toThrow("reponse_invalide");
    expect(await A.passkeys(net(() => ok({ passkeys: [{ cred_id: S(20), ajoutee: "2026-11", etiquette: S(64, 2), be: true, prf: false }] })).n, JETON)).toEqual([{ credId: B(20), ajoutee: "2026-11", etiquette: B(64, 2), be: true, prf: false }]);
    for (const bad of [{ passkeys: [{ cred_id: S(20), ajoutee: "2026-11", etiquette: S(63), be: true, prf: false }] }, { passkeys: [{ cred_id: S(20), ajoutee: "2026-11-02", etiquette: "", be: true, prf: false }] }, { passkeys: [{ cred_id: S(20), ajoutee: "2026-11", etiquette: "", be: "oui", prf: false }] }, { passkeys: {} }])
      await expect(A.passkeys(net(() => ok(bad)).n, JETON)).rejects.toThrow("reponse_invalide");
  });

  it("appareils et suppression décodés ; forme stricte", async () => {
    const ss = await A.sessions(net(() => ok({ sessions: [{ sid: S(16, 7), ajoutee: "2026-11", etiquette: S(64, 8), courante: true, persistante: false, par_recup: true }, { sid: S(16, 9), ajoutee: "2026-10", etiquette: "", courante: false, persistante: true, par_recup: false }] })).n, JETON);
    expect(ss).toEqual([
      { sid: S(16, 7), ajoutee: "2026-11", etiquette: B(64, 8), courante: true, persistante: false, parRecup: true },
      { sid: S(16, 9), ajoutee: "2026-10", etiquette: null, courante: false, persistante: true, parRecup: false },
    ]);
    for (const bad of [{ sessions: [{ sid: S(15), ajoutee: "2026-11", etiquette: "", courante: true, persistante: false, par_recup: false }] }, { sessions: [{ sid: S(16), ajoutee: "2026-11", etiquette: "", courante: true, persistante: false }] }, { sessions: "x" }])
      await expect(A.sessions(net(() => ok(bad)).n, JETON)).rejects.toThrow("reponse_invalide");
    expect(await A.supprimer(net(() => ok({ salons_fermes: 3 })).n, JETON)).toEqual({ salonsFermes: 3 });
    await expect(A.supprimer(net(() => ok({ salons_fermes: -1 })).n, JETON)).rejects.toThrow("reponse_invalide");
  });

  it("GET /api/account : état décodé (dates ou null), forme stricte ; plus de bannissement (compte banni effacé, D42-60)", async () => {
    expect(await A.etat(net(() => ok(ETAT)).n, JETON)).toEqual({ creeLe: "2026-11-14", limites: { salons: 1, places: 4, heures: 24 }, salonsActifs: 0, offre: 0, demande: null });
    // D42-94 : `palier` et `confirme_le` (gardés pour un site ancien) ne sont pas lus ; leur absence est acceptée.
    const { palier: _p, confirme_le: _c, ...sans } = ETAT;
    expect(await A.etat(net(() => ok(sans)).n, JETON)).toEqual({ creeLe: "2026-11-14", limites: { salons: 1, places: 4, heures: 24 }, salonsActifs: 0, offre: 0, demande: null });
    // D42-86 : offre du compte ; D42-87 : compteurs de nouveaux salons retirés (ceux d'un serveur plus ancien sont ignorés).
    expect(await A.etat(net(() => ok({ ...ETAT, offre: 2 })).n, JETON)).toMatchObject({ offre: 2 });
    const ancien = await A.etat(net(() => ok({ ...ETAT, offre: 1, salons_jour: 1, salons_mois: 2, salons_mois_max: 60, recharge: "2027-01-03" })).n, JETON);
    expect(ancien).toEqual({ creeLe: "2026-11-14", limites: { salons: 1, places: 4, heures: 24 }, salonsActifs: 0, offre: 1, demande: null });
    // D42-119 : demande d'un nouvel appareil (null : aucune).
    expect(await A.etat(net(() => ok({ ...ETAT, demande: { sorte: "cle", fin: 1797984000 } })).n, JETON)).toMatchObject({ demande: { sorte: "cle", fin: 1797984000 } });
    expect(await A.etat(net(() => ok({ ...ETAT, demande: null })).n, JETON)).toMatchObject({ demande: null });
    // Acceptée, pas encore entrée : champ à part du serveur.
    expect((await A.etat(net(() => ok({ ...ETAT, demande: null, demande_acceptee: { sorte: "cle", fin: 5 } })).n, JETON)).demande).toEqual({ sorte: "cle", fin: 5, acceptee: true });
    await expect(A.etat(net(() => ok({ ...ETAT, demande_acceptee: { sorte: "autre", fin: 5 } })).n, JETON)).rejects.toThrow();
    for (const bad of [{ offre: 3 }, { offre: "1" }, { demande: { sorte: "x", fin: 1 } }, { demande: { sorte: "cle", fin: -1 } }, { demande: "cle" }])
      await expect(A.etat(net(() => ok({ ...ETAT, ...bad })).n, JETON)).rejects.toThrow();
    for (const bad of [{ ...ETAT, cree_le: 3 }, { ...ETAT, limites: null }, { ...ETAT, salons_actifs: -1 }])
      await expect(A.etat(net(() => ok(bad)).n, JETON)).rejects.toThrow("reponse_invalide");
  });

  it("réponse mal formée (taille, type) : reponse_invalide", async () => {
    await expect(A.lireCoffre(net(() => ok({ blob: S(10), gen: "3" })).n, JETON, "prive")).rejects.toThrow("reponse_invalide");
    await expect(A.inscriptionDebut(net(() => new Response("pas du json")).n, { altcha: "", hp: "", shown_at: "" })).rejects.toThrow("reponse_invalide");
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
    expect((await err(ok({ error: "pause_appareil", fin: 1797984000 }, 403))).fin).toBe(1797984000);
    expect((await err(ok({ error: "recent", fin: 1797984000 }, 403))).fin).toBeUndefined();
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
