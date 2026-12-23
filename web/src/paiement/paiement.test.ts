// Paiement côté site (conception du paiement §2, §4.4, §5.6, §6.1) : couche HTTP (pass dans
// X-Shh-Pass seulement, adresses de redirection vérifiées) et pass gardés chiffrés sur l'appareil.
import { describe, expect, it } from "vitest";
import { b64u } from "../engine/pure";
import { fakeIndexedDB } from "../storage/fake-idb.test-helper";
import * as A from "./api";
import { utf8 } from "../engine/pure";
import { idbBackend } from "../storage/idb";
import { garder, garderEtat, lireEtatGarde, lirePasses, nouvelId, oublier, PASS_DB, tirerPass, type PassGarde } from "./pass";

type Seen = { method: string; url: string; headers: Record<string, string>; body: string | undefined; init: RequestInit };

function net(reply: (s: Seen) => Response | Promise<Response>) {
  const seen: Seen[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    const s: Seen = { method: init.method ?? "GET", url, headers: { ...(init.headers as Record<string, string>) }, body: init.body as string | undefined, init };
    seen.push(s);
    return reply(s);
  }) as unknown as typeof globalThis.fetch;
  return { n: { origin: "https://shh.test", fetch } as A.Net, seen };
}
const rep = (v: unknown, status = 200) => new Response(v === null ? null : JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });
const P = new Uint8Array(32).fill(7);
const demande: A.Demande = { offre: "pro", jours: 365, moyen: "crypto", renonciation: true };
const preuve: A.Preuve = { altcha: "eyJzYWx0IjoieCJ9", hp: "", shown_at: "v1.jeton" };

describe("adresses de redirection", () => {
  it("D42-54 : seulement la page de paiement d'OxaPay", () => {
    expect(A.ORIGINES).toEqual(["https://pay.oxapay.com/"]);
    expect(A.adresseSure("https://pay.oxapay.com/13355044/193139644")).toBe(true);
    for (const u of [
      "https://pay.oxapay.com/",
      "http://pay.oxapay.com/13355044/193139644",
      "https://pay.oxapay.com.evil.example/1",
      "https://api.oxapay.com/v1/payment/1",
      "https://oxapay.com/pay/1",
      "https://user@pay.oxapay.com/1",
      "https://pay.oxapay.com:8443/1",
      "https://paie.example/i/45",
      "https://btcpay.example/i/45",
      "https://nowpayments.io/payment/?iid=1",
      "/pricing",
      "",
    ])
      expect(A.adresseSure(u), u).toBe(false);
  });

  it("règle de la liste fermée (essayée sur une origine de test) : seulement ses pages", () => {
    const L = ["https://paie.example/", "https://essai.paie.example/"];
    for (const u of ["https://paie.example/i/?iid=45", "https://essai.paie.example/i/?iid=45#x"]) expect(A.adresseSure(u, L), u).toBe(true);
    for (const u of [
      "https://paie.example/",
      "http://paie.example/i/?iid=45",
      "https://paie.example.evil.example/i",
      "https://evil.example/https://paie.example/",
      "https://user@paie.example/i",
      "javascript:alert(1)",
      "https://paie.example/i x",
      "https://paie.example/i\n",
      "https://paiè.example/i",
      "/pricing",
      "",
    ])
      expect(A.adresseSure(u, L), u).toBe(false);
  });
});

describe("couche HTTP du paiement", () => {
  it("offre : moyens du serveur, ni TVA ni pays ; 404 ou réponse invalide : null", async () => {
    const { n, seen } = net(() => rep({ v: 1, moyens: ["carte", "crypto", "inconnu"], bientot: ["appel_audio"] }));
    expect(await A.lireOffre(n)).toEqual({ moyens: ["crypto"], bientot: ["appel_audio"] });
    const avec = { v: 1, moyens: ["crypto"], bientot: [] };
    expect(await A.lireOffre(net(() => rep(avec)).n)).toEqual({ moyens: ["crypto"], bientot: [] });
    // D42-53 : un ancien serveur qui enverrait encore un régime de TVA : ignoré, jamais rendu.
    expect(await A.lireOffre(net(() => rep({ ...avec, tva: { regime: "france", taux: 2000 } })).n)).toEqual({ moyens: ["crypto"], bientot: [] });
    // Un ancien serveur qui enverrait encore une liste de pays : elle est ignorée, jamais rendue.
    expect(await A.lireOffre(net(() => rep({ ...avec, pays: ["DE", "FR"] })).n)).not.toHaveProperty("pays");
    expect(seen[0]!.url).toBe("https://shh.test/api/payment");
    expect(seen[0]!.init.credentials).toBe("same-origin");
    expect(seen[0]!.init.redirect).toBe("error");
    expect(await A.lireOffre(net(() => rep({ error: "not_found" }, 404)).n)).toBeNull();
    // D42-52 : réponse du serveur sans prestataire (aucun moyen, vente « bientot ») : fermé.
    expect(await A.lireOffre(net(() => rep({ v: 1, moyens: [], vente: "bientot", bientot: [] })).n)).toBeNull();
    expect(await A.lireOffre(net(() => rep({ v: 2, moyens: [], pays: [], bientot: [] })).n)).toBeNull();
    expect(await A.lireOffre(net(() => Promise.reject(new Error("csp"))).n)).toBeNull();
  });

  it("commande : pass dans X-Shh-Pass seulement, en-tête de session transmis, corps exact, adresse de la page de paiement vérifiée (D42-54)", async () => {
    const { n, seen } = net(() => rep({ url: "https://pay.oxapay.com/13355044/193139644" }));
    // En-tête de la session du compte (D42-65), donné par account/api.ts (enteteSession).
    const SES = { "X-Essai-Session": "jeton" };
    expect(await A.commander(P, demande, preuve, n, SES)).toEqual({ url: "https://pay.oxapay.com/13355044/193139644" });
    const s = seen[0]!;
    expect(s.method).toBe("POST");
    expect(s.url).toBe("https://shh.test/api/payment/order");
    expect(s.headers["X-Shh-Pass"]).toBe(b64u(P));
    expect(s.headers["X-Essai-Session"]).toBe("jeton");
    expect(JSON.parse(s.body!)).toEqual({ offre: "pro", jours: 365, moyen: "crypto", renonciation: true, ...preuve });
    // Le serveur refuse tout champ inconnu : plus de `renouvelle` (D42-44).
    expect(Object.keys(JSON.parse(s.body!)).sort()).toEqual(["altcha", "hp", "jours", "moyen", "offre", "renonciation", "shown_at"]);
    expect(s.url + s.body).not.toContain(b64u(P));
    // Le serveur rend une adresse hors liste : jamais suivie.
    expect(await A.commander(P, demande, preuve, net(() => rep({ url: "https://evil.example/pay" })).n, SES)).toEqual({ erreur: "prestataire" });
    for (const [st, e] of [[400, "refus"], [401, "compte"], [409, "conflit"], [429, "limite"], [503, "occupe"], [502, "prestataire"], [500, "prestataire"]] as const)
      expect(await A.commander(P, demande, preuve, net(() => rep({ error: "x" }, st)).n, SES)).toEqual({ erreur: e });
    expect(await A.commander(P, demande, preuve, net(() => rep({ error: "rate" }, 429)).n, SES)).toEqual({ erreur: "debit" });
    expect(await A.commander(P, demande, preuve, net(() => rep({ error: "maintenance" }, 503)).n, SES)).toEqual({ erreur: "maintenance" });
    expect(await A.commander(P, demande, preuve, net(() => Promise.reject(new Error("x"))).n, SES)).toEqual({ erreur: "reseau" });
    await expect(A.commander(new Uint8Array(31), demande, preuve, n, SES)).rejects.toThrow("pass_invalide");
  });

  it("état et révocation", async () => {
    const e = { v: 1, etat: "payee", offre: "plus", fin: "2026-12-19", droits: ["partage_plus"] };
    const { n, seen } = net(() => rep(e));
    expect(await A.lireEtat(P, n)).toEqual({ etat: "payee", offre: "plus", fin: "2026-12-19", droits: ["partage_plus"] });
    expect(seen[0]!.url).toBe("https://shh.test/api/payment/status");
    expect(seen[0]!.headers["X-Shh-Pass"]).toBe(b64u(P));
    expect(seen[0]!.body).toBeUndefined();
    // Un serveur pas encore mis à jour qui envoie encore `renouvelle` : champ ignoré.
    expect(await A.lireEtat(P, net(() => rep({ ...e, renouvelle: true })).n)).toEqual({ etat: "payee", offre: "plus", fin: "2026-12-19", droits: ["partage_plus"] });
    for (const bad of [{ ...e, etat: "gratuit" }, { ...e, fin: "19/12/2026" }, { ...e, v: 2 }, { ...e, droits: [1] }])
      expect(await A.lireEtat(P, net(() => rep(bad)).n)).toBeNull();
    const r = net(() => rep(null, 204));
    expect(await A.revoquer(P, r.n)).toBe("ok");
    expect(r.seen[0]!.url).toBe("https://shh.test/api/payment/revoke");
    expect(r.seen[0]!.headers["X-Shh-Pass"]).toBe(b64u(P));
    for (const st of [409, 429, 500, 502]) expect(await A.revoquer(P, net(() => rep({ error: "x" }, st)).n)).toBe("erreur");
    expect(await A.revoquer(P, net(() => Promise.reject(new Error("x"))).n)).toBe("erreur");
  });
});

describe("pass gardés sur l'appareil", () => {
  const g = (over: Partial<PassGarde> = {}): PassGarde => ({ id: nouvelId(), pass: tirerPass(), offre: "plus", jours: 30, moyen: "crypto", enAttente: true, cree: 1000, ...over });

  it("lire sans base : [] et rien n'est créé", async () => {
    const idb = fakeIndexedDB();
    expect(await lirePasses(idb)).toEqual([]);
    expect([...idb.raw().keys()]).toEqual([]);
  });

  it("garder, lire (récent d'abord), oublier ; base shhdrop-pass ; aucun pass en clair", async () => {
    const idb = fakeIndexedDB();
    const a = g({ cree: 1000 });
    const b = g({ cree: 2000, offre: "pro", jours: 365, moyen: "offert", enAttente: false });
    await garder(idb, a);
    await garder(idb, b);
    expect([...idb.raw().keys()]).toEqual([PASS_DB]);
    const lus = await lirePasses(idb);
    expect(lus.map((x) => x.id)).toEqual([b.id, a.id]);
    expect(lus[0]).toEqual(b);
    // Rien du pass sur « disque » : ni ses octets, ni son base64url, même rangé en octets.
    let tout = "";
    const octets: Uint8Array[] = [];
    const walk = (v: unknown) => {
      if (v instanceof Uint8Array) octets.push(v);
      else if (typeof v === "string") tout += v;
      else if (v && typeof v === "object" && !(v instanceof CryptoKey)) for (const x of Object.values(v)) walk(x);
    };
    for (const [, stores] of idb.raw()) for (const [, m] of stores) for (const [k, v] of m) (walk(k), walk(v));
    expect(octets.length).toBeGreaterThan(0);
    for (const o of octets) tout += ` ${Buffer.from(o).toString("latin1")}`;
    for (const x of [a, b]) {
      expect(tout).not.toContain(b64u(x.pass));
      expect(octets.some((o) => Buffer.from(o).includes(Buffer.from(x.pass)))).toBe(false);
    }
    await oublier(idb, a.id);
    expect((await lirePasses(idb)).map((x) => x.id)).toEqual([b.id]);
  });

  it("enregistrement déplacé sous un autre identifiant : refusé (donnée authentifiée)", async () => {
    const idb = fakeIndexedDB();
    const a = g();
    await garder(idb, a);
    for (const [, stores] of idb.raw())
      for (const [, m] of stores) {
        const rec = m.get(a.id);
        if (rec !== undefined) {
          m.delete(a.id);
          m.set("autre", rec);
        }
      }
    expect(await lirePasses(idb)).toEqual([]);
  });

  // Compatibilité (D42-44) : un enregistrement écrit avant le retrait de l'abonnement porte
  // `renouvelle` ; il reste lisible. Un moyen retiré (« carte ») n'est plus lu (D42-52 : aucun
  // pass n'a jamais été vendu par lui).
  async function ecrireAncien(idb: IDBFactory, id: string, aad: string, clair: Record<string, unknown>): Promise<void> {
    const b = idbBackend(idb, PASS_DB);
    const key = await b.key(await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: utf8(aad + id) }, key, utf8(JSON.stringify(clair))));
    await b.put(id, { iv, ct });
  }

  it("ancien enregistrement (renouvelle) : toujours lu, `renouvelle` ignoré ; moyen retiré ou inconnu : refusé", async () => {
    const idb = fakeIndexedDB();
    const [p1, p2, p3] = [tirerPass(), tirerPass(), tirerPass()];
    await ecrireAncien(idb, "a1", "shhdrop-pass/v1/", { p: b64u(p1), offre: "plus", jours: 30, renouvelle: true, moyen: "crypto", en_attente: false, cree: 3, pays: "FR" });
    await ecrireAncien(idb, "a2", "shhdrop-pass/v1/", { p: b64u(p2), offre: "pro", jours: 365, renouvelle: false, moyen: "carte", en_attente: false, cree: 2 });
    await ecrireAncien(idb, "a3", "shhdrop-pass/v1/", { p: b64u(p3), offre: "pro", jours: 365, renouvelle: false, moyen: "cadeau", en_attente: false, cree: 1 });
    const lus = await lirePasses(idb);
    expect(lus).toEqual([{ id: "a1", pass: p1, offre: "plus", jours: 30, moyen: "crypto", enAttente: false, cree: 3 }]);
    // Rangé de nouveau (marque « dans le compte ») : relu à l'identique, sans `renouvelle`.
    await garder(idb, { ...lus[0]!, compte: true });
    expect((await lirePasses(idb))[0]).toEqual({ ...lus[0]!, compte: true });
  });

  // Compatibilité (D42-45) : avant le retrait du pays, l'enregistrement portait `pays`.
  async function clairs(idb: IDBFactory): Promise<Record<string, unknown>[]> {
    const b = idbBackend(idb, PASS_DB);
    const key = await b.key(await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]));
    const out: Record<string, unknown>[] = [];
    for (const [id, rec] of await b.all()) {
      if (/^[jce]:/.test(id)) continue;
      const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: rec.iv as Uint8Array<ArrayBuffer>, additionalData: utf8("shhdrop-pass/v1/" + id) }, key, rec.ct as Uint8Array<ArrayBuffer>);
      out.push(JSON.parse(new TextDecoder().decode(pt)) as Record<string, unknown>);
    }
    return out;
  }

  it("ancien enregistrement avec `pays` (avant D42-45) : toujours lu, champ ignoré, plus jamais écrit", async () => {
    const idb = fakeIndexedDB();
    const [p1, p2] = [tirerPass(), tirerPass()];
    await ecrireAncien(idb, "b1", "shhdrop-pass/v1/", { p: b64u(p1), offre: "plus", jours: 30, moyen: "crypto", en_attente: false, cree: 2, pays: "FR" });
    // Valeur quelconque (mal formée) : le pass n'est pas perdu pour autant.
    await ecrireAncien(idb, "b2", "shhdrop-pass/v1/", { p: b64u(p2), offre: "pro", jours: 365, moyen: "crypto", en_attente: true, cree: 1, pays: 42 });
    expect((await clairs(idb)).filter((o) => "pays" in o)).toHaveLength(2);
    const lus = await lirePasses(idb);
    expect(lus).toEqual([
      { id: "b1", pass: p1, offre: "plus", jours: 30, moyen: "crypto", enAttente: false, cree: 2 },
      { id: "b2", pass: p2, offre: "pro", jours: 365, moyen: "crypto", enAttente: true, cree: 1 },
    ]);
    for (const x of lus) expect(x).not.toHaveProperty("pays");
    // Rangé de nouveau, même par un appelant qui porterait encore le champ : il n'est plus écrit.
    await garder(idb, { ...lus[0]!, pays: "FR" } as PassGarde);
    await garder(idb, lus[1]!);
    expect((await clairs(idb)).filter((o) => "pays" in o)).toEqual([]);
    expect(await lirePasses(idb)).toEqual(lus);
  });

  it("ancien état gardé (avec `renouvelle`) : toujours lu, champ ignoré ; nouvel état : sans ce champ", async () => {
    const idb = fakeIndexedDB();
    await ecrireAncien(idb, "e:a1", "shhdrop-pass/v1/etat/", { etat: "payee", offre: "plus", fin: "2026-12-29", renouvelle: true, droits: ["partage_plus"], jour: "2026-11-30" });
    expect(await lireEtatGarde(idb, "a1")).toEqual({ etat: "payee", offre: "plus", fin: "2026-12-29", droits: ["partage_plus"], jour: "2026-11-30" });
    const e = { etat: "payee", offre: "pro" as const, fin: "2027-12-01", droits: [], jour: "2026-12-01" };
    await garderEtat(idb, "a2", e);
    expect(await lireEtatGarde(idb, "a2")).toEqual(e);
  });

  it("tirerPass : 32 octets, différents", () => {
    const x = tirerPass();
    expect(x.length).toBe(32);
    expect(b64u(x)).not.toBe(b64u(tirerPass()));
  });
});

describe("lirePasses : lecture ratée un instant", () => {
  it("base occupée au premier essai : relue, le pass reste visible (jamais « Gratuit » par erreur)", async () => {
    const idb = fakeIndexedDB();
    const g: PassGarde = { id: nouvelId(), pass: tirerPass(), offre: "plus", jours: 30, moyen: "crypto", enAttente: false, cree: 1 };
    await garder(idb, g);
    let pannes = 1;
    const capricieuse = new Proxy(idb, {
      get(t, k) {
        if (k === "open" && pannes > 0) {
          pannes--;
          return () => {
            throw new DOMException("occupée", "InvalidStateError");
          };
        }
        const v = Reflect.get(t, k);
        return typeof v === "function" ? v.bind(t) : v;
      },
    });
    expect((await lirePasses(capricieuse)).map((x) => x.id)).toEqual([g.id]);
  });
});
