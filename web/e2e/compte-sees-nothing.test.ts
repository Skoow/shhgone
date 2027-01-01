// « Le serveur ne voit rien », compte par passkey (conception 2026-11-22-compte-passkey-design.md
// §14) — CE TEST BLOQUE TOUTE MISE EN LIGNE, et toute activation de SHH_COMPTES=1.
// Vrai binaire Go (SHH_COMPTES=1, origine http://localhost:<port>), authentificateur logiciel
// (e2e/webauthn.ts : ES256 avec PRF, EdDSA sans PRF), calculs de l'appareil faits comme le site
// les fera (moteur WebAssembly : clé de récupération, HKDF des clés et des AD ; WebCrypto :
// enveloppes AES-256-GCM, coffres de src/account/vaults.ts, libellés de src/account/device.ts).
// Ce test joue l'appareil lui-même, sans écran ; le vrai site est fouillé par
// ui-e2e/compte.spec.ts.
//   A : inscription (pseudo vérifié et réservé), connexion par la passkey (enveloppe PRF
//       rouverte), coffre privé rempli de repères, deuxième passkey sans PRF, site ouvert par la clé
//       de récupération (saisie en minuscules), nouveau téléphone par le code du site (attente de 24 h, puis
//       deux preuves), nouvelle clé, export, tableau de bord.
//   B : inscription puis suppression du compte.
// Contacts, boîtes, messages, fichiers et appels : engine/messagerie/tests/vrai_serveur.rs, avec le
// moteur des apps.
// On fouille ensuite, en octets bruts, base64url/base64 et hex : le dossier de données, stdout et
// stderr, chaque requête et chaque réponse (site et tableau de bord), la mémoire du processus.
// Chaque fouille a son témoin (un repère qu'on sait présent, retrouvé).
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { b64u, unb64u, utf8 } from "../src/engine/pure";
import { loadEngine, type Wasm } from "../src/engine/load";
import { lienPasskey, scellerEtiquette } from "../src/account/device";
import { sansSortiePrf } from "../src/account/webauthn";
import type { Net } from "../src/account/api";
import { priveVide } from "../src/account/vaults";
import { priveEnJson, sceller } from "../src/account/vaults.test-helper";
import { alea, appareil, cleAes, cleTelephone, envelopper, inscrire as inscrireH, json as jsonH, preuve as preuveH, type Compte } from "./inscription";
import { capturingFetch, findIn, listFiles, needle, scanDir, scanProcessMemory, type Captured, type Needle } from "./scan";
import { startServer, type TestServer } from "./server";
import { Authentificateur } from "./webauthn";

type Bytes = Uint8Array<ArrayBuffer>;
const PSEUDO_A = "LeaRepereQx7"; // tel qu'affiché : jamais envoyé ; partent p_canon et la forme en minuscules
const PSEUDO_B = "BobRepereVw2";
const PHOTO_MARQUE = "PhotoRepereHt5wQ";
const ETIQ_PK_A = "iPhoneRepereKz4";
const ETIQ_PK_A2 = "YubiKeyRepereTq8";
const SECRET_PRIVE = new Uint8Array(randomBytes(32)) as Bytes;
const ETIQ_PK_B = "PixelRepereBv5";
const TELEPHONE = { marque: "MarqueRepere", modele: "ModeleRepere 9", systeme: "SystemeRepere 16", app: "9.8.7-repere" };
const octets = (label: string, b: Uint8Array) => needle(label, b as Bytes);
async function ouvrirEnv(kek: Uint8Array, ad: Uint8Array, env: Uint8Array): Promise<Bytes> {
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: env.slice(0, 12), additionalData: ad as Bytes }, await cleAes(kek), env.slice(12))) as Bytes;
}

describe("le serveur ne voit rien : compte par passkey", () => {
  let srv: TestServer;
  let web: string; // origine WebAuthn (rp.id localhost)
  let W: Wasm;
  const log: Captured[] = [];
  const logAdmin: Captured[] = [];
  let sessionAdmin = "";
  const marked = capturingFetch(log);
  const net = (): Net => ({ origin: srv.origin, fetch: marked });
  const json = (method: string, path: string, body?: unknown, session?: string) => jsonH(net(), method, path, body, session);
  /** Comme un navigateur : l'en-tête Origin fait la session du site. */
  const site = (method: string, path: string, body?: unknown, session?: string) =>
    jsonH({ origin: srv.origin, fetch: ((u: string, i: RequestInit) => marked(u, { ...i, headers: { ...i.headers, Origin: web } })) as typeof fetch }, method, path, body, session);
  const admin = (method: "GET" | "POST", path: string, body?: unknown) =>
    capturingFetch(logAdmin)(`${srv.adminOrigin}${path}`, {
      method,
      headers: { Authorization: `Bearer ${sessionAdmin}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  let A: Compte, B: Compte;
  let r2: Bytes, aR2: Bytes;
  let authA2: Authentificateur;
  let photo: Bytes;
  let code: string;
  const jetons: string[] = [];
  const etat: Record<string, any> = {};
  let ligneB: { credId: Bytes; cose: Bytes; vR: Bytes };
  const preuve = () => preuveH(net());
  async function inscrire(pseudo: string, photoProfil: Uint8Array | null, etiqPasskey: string): Promise<Compte> {
    const c = await inscrireH(net(), W, web, pseudo, { photo: photoProfil, passkey: etiqPasskey, telephone: TELEPHONE });
    jetons.push(c.session);
    return c;
  }

  beforeAll(async () => {
    srv = await startServer({ comptes: { cle: alea(32), admin: true } });
    const entree = await fetch(`${srv.adminOrigin}/api/session`, { method: "POST", headers: { Authorization: `Bearer ${srv.lienAdmin()}` } });
    sessionAdmin = ((await entree.json()) as { session: string }).session;
    web = srv.origin.replace("127.0.0.1", "localhost");
    W = (await loadEngine()).wasm;
    photo = alea(3000);
    for (const o of [0, 1000, 2900 - PHOTO_MARQUE.length]) photo.set(utf8(PHOTO_MARQUE), o);

    // ---- A : inscription, puis connexion par la passkey (PRF : enveloppe rouverte) ------------
    A = await inscrire(PSEUDO_A, photo, ETIQ_PK_A);
    const cd = await json("POST", "/api/account/signin/begin", {});
    expect(cd.corps.options.allowCredentials).toBeUndefined();
    const g = A.auth.obtenir(cd.corps.options, web, A.pk);
    A.sorties.push(g.sortie!);
    const kekEtiq = await cleAes(W.cleAppareil(A.kCompte));
    const cf = await json("POST", "/api/account/signin/finish", { etape: cd.corps.etape, credential: sansSortiePrf(g.credential), persistante: true, ...(await preuve()), appareil: await appareil(A.telephone, unb64u(cd.corps.etape)) });
    expect(cf.status).toBe(200);
    jetons.push(cf.corps.session);
    const kekC = W.kekPrf(g.sortie!) as Bytes;
    A.kekPrf.push(kekC);
    expect(cf.corps.enveloppes).toHaveLength(1);
    expect(await ouvrirEnv(kekC, W.adEnveloppePrf(A.h, A.pk.id), unb64u(cf.corps.enveloppes[0]))).toEqual(A.kCompte);
    const S = cf.corps.session as string;
    // Enveloppe de plus pour la passkey qui a signé (enveloppes multiples) : seule l'enveloppe part.
    const env2 = await envelopper(kekC, W.adEnveloppePrf(A.h, A.pk.id), A.kCompte);
    expect((await json("POST", "/api/account/passkeys/envelope", { env: b64u(env2) }, S)).corps).toEqual({});

    // ---- Coffre privé : secret repère ----------------------------------------------------------
    const prive = {
      ...priveVide(),
      pass: [{ id: "pass-1", secret: b64u(SECRET_PRIVE) }],
    };
    const kPrive = await cleAes(W.clePrive(A.kCompte));
    expect((await json("PUT", "/api/account/vault/private", { if_gen: 1, blob: b64u(await sceller("prive", kPrive, A.h, 2, priveEnJson(prive))) }, S)).corps).toEqual({ gen: 2 });

    // ---- Deuxième passkey, sans PRF (session récente de la connexion) --------------------------
    authA2 = new Authentificateur(-8, false);
    const pd = await json("POST", "/api/account/passkeys/begin", {}, S);
    expect(pd.status).toBe(200);
    expect(pd.corps.options.excludeCredentials).toHaveLength(1);
    const c2 = authA2.creer(pd.corps.options, web);
    expect(c2.sortie).toBeNull();
    expect((await json("POST", "/api/account/passkeys/finish", { etape: pd.corps.etape, credential: sansSortiePrf(c2.credential), env: "", etiquette: b64u(await scellerEtiquette(kekEtiq, A.h, lienPasskey(new Uint8Array(16)), ETIQ_PK_A2)) }, S)).corps).toEqual({});
    etat.passkeys = (await json("GET", "/api/account/passkeys", undefined, S)).corps;

    // ---- Téléphone perdu : le site s'ouvre par la clé de récupération, tapée en minuscules ; il donne le
    // code du nouveau téléphone, dont l'entrée ferme l'ancien ------------------------------------
    const tapee = W.cleRecupAffichage(A.r).toLowerCase();
    const r = W.cleRecupLire(utf8(tapee));
    expect(r).toEqual(A.r);
    const rc = await site("POST", "/api/account/recovery", { a_r: b64u(W.cleRecupDerivees(r).aR as Bytes), persistante: false, ...(await preuve()) });
    expect(rc.status).toBe(200);
    expect(rc.corps.blob_prive).toBeUndefined();
    jetons.push(rc.corps.session);
    expect(await ouvrirEnv(A.kekR, W.adEnveloppeRecup(A.h), unb64u(rc.corps.env_r))).toEqual(A.kCompte);
    const SR = rc.corps.session as string;
    const nd = await json("POST", "/api/account/signin/begin", {});
    const ng = A.auth.obtenir(nd.corps.options, web, A.pk);
    A.sorties.push(ng.sortie!);
    const nf = await json("POST", "/api/account/signin/finish", { etape: nd.corps.etape, credential: sansSortiePrf(ng.credential), persistante: true, ...(await preuve()), appareil: await appareil(await cleTelephone(), unb64u(nd.corps.etape)) });
    expect([nf.status, nf.corps.code_demande, Object.keys(nf.corps).sort()]).toEqual([202, true, ["code_demande", "fin", "jeton"]]);
    // Une seule preuve : le téléphone doit accepter, ou 24 h passer (D42-225).
    expect((await site("POST", "/api/account/phone/code", {}, SR)).corps.error).toBe("attente");
    expect((await site("POST", "/api/account/request", { geste: "code" }, SR)).corps.demande).toMatchObject({ geste: "code", accord: false });
    expect((await site("GET", "/api/account", undefined, SR)).corps).toMatchObject({ attend: true, demande: { geste: "code", accord: false } });
    etat.attentes = await base((db) => db.prepare("SELECT geste, fin, par_cle FROM attentes").all());
    // Deux preuves, clé et passkey : tout de suite.
    expect((await site("POST", "/api/account/reauth/key", { a_r: b64u(A.aR) }, SR)).status).toBe(200);
    const rd = await site("POST", "/api/account/reauth/begin", { but: "compte" }, SR);
    const rg = A.auth.obtenir(rd.corps.options, web, A.pk);
    A.sorties.push(rg.sortie!);
    expect((await site("POST", "/api/account/reauth/finish", { but: "compte", etape: rd.corps.etape, credential: sansSortiePrf(rg.credential) }, SR)).status).toBe(200);
    expect((await site("POST", "/api/account/request", { geste: "code" }, SR)).corps).toEqual({ demande: null });
    code = (await site("POST", "/api/account/phone/code", {}, SR)).corps.code;
    expect(code).toMatch(/^\d{8}$/);
    const nv = await json("POST", "/api/account/signin/code", { jeton: nf.corps.jeton, code });
    expect(nv.status).toBe(200);
    jetons.push(nv.corps.session);
    expect((await json("GET", "/api/account", undefined, S)).status).toBe(401);
    expect((await site("GET", "/api/account", undefined, SR)).corps.telephone).toEqual({ depuis: new Date().toISOString().slice(0, 7), passkey: b64u(A.pk.id) });
    // Nouvelle clé de récupération (proposée après usage, Q10) : seul v_r part.
    r2 = alea(16);
    const d2 = W.cleRecupDerivees(r2);
    aR2 = d2.aR as Bytes;
    expect((await site("POST", "/api/account/recovery/renew", { v_r: b64u(d2.vR as Bytes), env_r: b64u(await envelopper(d2.kekR, W.adEnveloppeRecup(A.h), A.kCompte)) }, SR)).corps).toEqual({});

    // ---- Export ; tableau de bord --------------------------------------------------------------
    etat.export = (await site("GET", "/api/account/export", undefined, SR)).corps;
    await admin("GET", "/api/state");
    await admin("POST", "/api/banned", { filtre: "", page: 0 });

    // ---- B : inscription puis suppression (session récente) ------------------------------------
    B = await inscrire(PSEUDO_B, null, ETIQ_PK_B);
    ligneB = { credId: B.pk.id, cose: B.pk.cose, vR: W.cleRecupDerivees(B.r).vR as Bytes };
    expect((await json("POST", "/api/account/delete", {}, B.session)).status).toBe(200);
    expect((await json("GET", "/api/account", undefined, B.session)).status).toBe(401);
    etat.colonnes = await base((db) => db.prepare("SELECT m.name AS t, p.name AS c, p.type AS ty FROM sqlite_master m, pragma_table_info(m.name) p WHERE m.type = 'table' ORDER BY 1, p.cid").all());
    etat.dates = await base((db) => ({
      comptes: db.prepare("SELECT cree_jour, pseudo_jour, pseudo_jour2, pseudo_jour3, vu_mois FROM comptes").all(),
      appareils: db.prepare("SELECT ajoute_mois, att_mois FROM appareils").all(),
      passkeys: db.prepare("SELECT ajoutee_mois FROM passkeys").all(),
      sessions: db.prepare("SELECT cree_mois, expire_jour FROM sessions").all(),
    }));
  }, 300_000);

  afterAll(async () => {
    await srv?.dispose();
  });

  async function base<T>(f: (db: import("node:sqlite").DatabaseSync) => T): Promise<T> {
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(join(srv.dataDir, "comptes.db"), { readOnly: true });
    try {
      return f(db);
    } finally {
      db.close();
    }
  }

  // --- Repères ------------------------------------------------------------------------------------
  const cleRecup = (label: string, r: Uint8Array) => {
    const t = W.cleRecupAffichage(r);
    return [octets(`${label} (octets)`, r), needle(`${label} (groupée)`, t), needle(`${label} (texte)`, t.replaceAll("-", "")), needle(`${label} (minuscules)`, t.toLowerCase()), needle(`${label} (minuscules, texte)`, t.replaceAll("-", "").toLowerCase())];
  };
  /** Jamais reçus par le serveur : ce qui ouvre un coffre, et ce que l'appareil garde pour lui. */
  const jamaisRecus = (): Needle[] => [
    ...[A, B].flatMap((c) => [
      octets(`K_compte de ${c.pseudo}`, c.kCompte),
      ...cleRecup(`R de ${c.pseudo}`, c.r),
      octets(`KEK_r de ${c.pseudo}`, c.kekR),
      octets(`K_prive de ${c.pseudo}`, W.clePrive(c.kCompte)),
      octets(`K_profil de ${c.pseudo}`, W.cleProfilCompte(c.kCompte)),
      octets(`K_etiquette de ${c.pseudo}`, W.cleAppareil(c.kCompte)),
      ...c.sorties.map((s, i) => octets(`sortie PRF ${i} de ${c.pseudo}`, s)),
      ...c.kekPrf.map((k, i) => octets(`KEK_prf ${i} de ${c.pseudo}`, k)),
      needle(`pseudo affiché de ${c.pseudo}`, c.pseudo),
    ]),
    ...cleRecup("R2 de A", r2),
    octets("A_r de R2", aR2),
    needle("photo", PHOTO_MARQUE),
    ...Object.entries(TELEPHONE).map(([k, v]) => needle(`téléphone déclaré : ${k}`, v)),
    needle("libellé de passkey A", ETIQ_PK_A),
    needle("libellé de passkey A2", ETIQ_PK_A2),
    needle("libellé de passkey B", ETIQ_PK_B),
    octets("secret du coffre privé", SECRET_PRIVE),
  ];
  const aR = () => [A, B].map((c) => octets(`A_r de ${c.pseudo}`, c.aR));
  /** AAGUID (modèle du gestionnaire, S84) : vu en direct dans l'enregistrement, jamais gardé ni rendu. */
  const aaguids = () => [octets("AAGUID A", A.auth.aaguid), octets("AAGUID A2", authA2.aaguid), octets("AAGUID B", B.auth.aaguid)];
  const pCanons = () => [A, B].map((c) => needle(`p_canon de ${c.pseudo}`, c.pCanon));
  const jetonsN = () => jetons.map((j, i) => needle(`jeton de session ${i}`, unb64u(j) as Bytes));

  it("disque : aucun repère, ni A_r, ni p_canon, ni jeton ; témoins retrouvés (h, clé publique, coffres)", () => {
    const fichiers = listFiles(srv.dataDir).map((f) => f.slice(srv.dataDir.length + 1));
    expect(fichiers).toContain("comptes.db");
    expect(scanDir(srv.dataDir, [...jamaisRecus(), ...aR(), ...pCanons(), ...jetonsN(), ...aaguids(), needle("code du téléphone", code)])).toEqual([]);
    const t = scanDir(srv.dataDir, [octets("h de A", A.h), octets("clé publique de A", A.pk.cose), needle("SHH-PROF1", "SHH-PROF1")]).map((x) => x.slice(x.lastIndexOf(" : ") + 3));
    expect(t).toContain("h de A");
    expect(t).toContain("clé publique de A");
    expect(t).toContain("SHH-PROF1");
  });

  it("base : seulement des BLOB et des INTEGER, sauf le pseudo affiché de l'annuaire ; aucune colonne d'AAGUID, de compteur, d'adresse ; dates au jour ou au mois, sauf l'échéance d'un geste demandé", () => {
    const cols = etat.colonnes as { t: string; c: string; ty: string }[];
    expect(cols.length).toBeGreaterThan(25);
    // Seules colonnes TEXT (schéma 12) : le pseudo affiché et sa forme canonique des comptes
    // « trouvables », pour les suggestions en tapant (décision du propriétaire du 14 décembre).
    const texte = new Set(["annuaire.pseudo_affiche", "annuaire.canon"]);
    for (const x of cols) expect(texte.has(`${x.t}.${x.c}`) ? ["TEXT"] : ["BLOB", "INTEGER"], `${x.t}.${x.c}`).toContain(x.ty);
    // Seule exception : passkeys.sign_count (schéma 4, conception du compte §6.3), le compteur de
    // signatures WebAuthn qui fait refuser une passkey clonée ; ni identité ni appareil.
    const autorisees = new Set(["passkeys.sign_count"]);
    expect(cols.filter((x) => !autorisees.has(`${x.t}.${x.c}`)).map((x) => x.c).filter((c) => /aaguid|compteur|sign|e_canon|mdp|totp|transport|cle_profil/.test(c))).toEqual([]);
    expect(cols.some((x) => x.t === "passkeys" && x.c === "sign_count" && x.ty === "INTEGER")).toBe(true);
    const jour = (v: number) => v % 86_400 === 0;
    const mois = (v: number) => new Date(v * 1000).toISOString().endsWith("-01T00:00:00.000Z");
    const d = etat.dates as { comptes: any[]; passkeys: any[]; sessions: any[]; appareils: any[] };
    expect(d.comptes).toHaveLength(1); // B supprimé
    for (const l of d.comptes) expect(jour(l.cree_jour) && jour(l.pseudo_jour) && jour(l.pseudo_jour2) && jour(l.pseudo_jour3) && mois(l.vu_mois)).toBe(true);
    expect(d.passkeys).toHaveLength(2);
    for (const l of d.passkeys) expect(mois(l.ajoutee_mois)).toBe(true);
    for (const l of d.sessions) expect(jour(l.expire_jour) && mois(l.cree_mois)).toBe(true);
    // Geste demandé : seule échéance à la minute, le temps de la demande.
    expect(etat.attentes).toEqual([{ geste: 3, fin: expect.any(Number), par_cle: 1 }]);
    expect(etat.attentes[0].fin % 60).toBe(0);
    // Le dernier téléphone du compte seulement (D42-119) : empreinte de sa clé, mois.
    expect(d.appareils).toHaveLength(1);
    for (const l of d.appareils) expect(mois(l.ajoute_mois) && l.att_mois === 0).toBe(true);
  });

  it("requêtes et réponses : rien qui ouvre un coffre ; A_r seulement dans recovery et reauth/key ; p_canon seulement où il sert ; X-Shh-Session seulement vers /api/account/*", () => {
    const hits: string[] = [];
    for (const r of log) {
      const chemin = new URL(r.url).pathname;
      const ou = `${r.method} ${chemin}`;
      const jr = jamaisRecus();
      for (const l of findIn(Buffer.from(r.url), [...jr, ...aR(), ...pCanons(), ...jetonsN()])) hits.push(`${ou} URL : ${l}`);
      for (const [k, v] of r.headers) {
        if (k === "x-shh-session") {
          if (!chemin.startsWith("/api/account")) hits.push(`${ou} : X-Shh-Session hors des routes permises`);
          continue;
        }
        for (const l of findIn(Buffer.from(`${k}: ${v}`), [...jr, ...aR(), ...pCanons(), ...jetonsN()])) hits.push(`${ou} en-tête ${k} : ${l}`);
      }
      const corps = [...jr, ...jetonsN()];
      if (!/^\/api\/account\/(recovery|reauth\/key)$/.test(chemin)) corps.push(...aR());
      if (!/^\/api\/account\/(signup\/finish|username\/check|username)$/.test(chemin)) corps.push(...pCanons());
      if (!/^\/api\/account\/(signup|passkeys)\/finish$/.test(chemin)) corps.push(...aaguids());
      for (const l of findIn(r.body, corps)) hits.push(`${ou} corps : ${l}`);
      const rep = Buffer.concat([r.response, Buffer.from(r.responseHeaders)]);
      for (const l of findIn(rep, [...jr, ...aR(), ...pCanons(), ...aaguids()])) hits.push(`${ou} réponse : ${l}`);
      // Aucune sortie PRF dans un credential (le site la retire) : jamais de « results ».
      if (r.body.includes(Buffer.from('"results"'))) hits.push(`${ou} corps : prf.results`);
    }
    expect(hits).toEqual([]);
    // Témoins : l'AAGUID est bien dans l'attestation envoyée (et nulle part gardé) ; A_r est bien parti à recup ; p_canon à inscription/fin.
    expect(log.some((r) => r.url.endsWith("/api/account/signup/finish") && findIn(r.body, [octets("AAGUID", A.auth.aaguid)]).length === 1)).toBe(true);
    expect(log.some((r) => r.url.endsWith("/api/account/recovery") && findIn(r.body, [octets("A_r", A.aR)]).length === 1)).toBe(true);
    expect(log.some((r) => r.url.endsWith("/api/account/signup/finish") && findIn(r.body, [needle("p_canon", A.pCanon)]).length === 1)).toBe(true);
  });

  it("passkeys et export : libellés chiffrés, aucun AAGUID", () => {
    const p = etat.passkeys.passkeys as Record<string, unknown>[];
    expect(p).toHaveLength(2);
    expect(p.map((x) => x.prf).sort()).toEqual([false, true]);
    expect(p.every((x) => typeof x.etiquette === "string" && (x.etiquette as string).length === 86)).toBe(true);
    const x = Buffer.from(JSON.stringify(etat.export));
    expect(findIn(x, [...jamaisRecus(), ...jetonsN(), octets("h de A", A.h)])).toEqual([]);
    expect(etat.export.passkeys).toHaveLength(2);
    expect(Object.keys(etat.export.telephone).sort()).toEqual(["ajoute", "deconnecte"]);
  });

  it("tableau de bord : jamais un h, un pseudo, un identifiant ou une clé de passkey", () => {
    expect(logAdmin.length).toBe(2);
    const tous = [...jamaisRecus(), ...pCanons(), ...jetonsN(), ...aaguids(), octets("h de A", A.h), octets("cred_id A", A.pk.id), octets("clé publique A", A.pk.cose)];
    for (const r of logAdmin) expect(findIn(Buffer.concat([r.response, Buffer.from(r.responseHeaders)]), tous), r.url).toEqual([]);
    expect(JSON.parse(logAdmin[0]!.response.toString("utf8")).comptes.comptes).toBe(1); // témoin : A (B est créé ensuite)
  });

  it("mémoire du processus serveur : ni K_compte, ni R, ni sortie PRF, ni KEK, ni pseudo affiché, ni photo, ni libellé", async () => {
    const res = await scanProcessMemory(srv.pid, jamaisRecus());
    if (!res.ok) {
      const why = `lecture de /proc/${srv.pid}/mem impossible (${res.why})`;
      if (process.env.CI) throw new Error(`[le serveur ne voit rien : compte] fouille mémoire obligatoire en CI : ${why}`);
      console.warn(`[le serveur ne voit rien : compte] fouille mémoire IGNORÉE (hors CI) : ${why}`);
      return;
    }
    expect(res.rwRegions).toBeGreaterThan(0);
    expect(res.hits).toEqual([]);
    // Témoin : la clé publique de A (pages de comptes.db dans le cache de SQLite) est retrouvée.
    const ctl = await scanProcessMemory(srv.pid, [octets("clé publique de A", A.pk.cose)]);
    expect(ctl.ok && ctl.hits).toEqual(["clé publique de A"]);
  });

  it("après suppression puis arrêt : rien de B (h, cred_id, clé publique, v_r) ; stdout et stderr propres", async () => {
    await srv.stop();
    expect(scanDir(srv.dataDir, [octets("h de B", B.h), octets("cred_id de B", ligneB.credId), octets("clé publique de B", ligneB.cose), octets("v_r de B", ligneB.vR)])).toEqual([]);
    expect(scanDir(srv.dataDir, [...jamaisRecus(), ...aR(), ...pCanons(), ...jetonsN()])).toEqual([]);
    expect(scanDir(srv.dataDir, [octets("h de A", A.h)]).length).toBeGreaterThan(0); // témoin
    const tous = [...jamaisRecus(), ...aR(), ...pCanons(), ...jetonsN(), ...aaguids(), octets("h de A", A.h)];
    expect(findIn(srv.stdout(), tous)).toEqual([]);
    expect(findIn(srv.stderr(), tous)).toEqual([]);
    expect(srv.stdout().toString("utf8")).toMatch(/^SHH_LISTENING 127\.0\.0\.1:\d+\nSHH_ADMIN_LISTENING 127\.0\.0\.1:\d+\n$/);
  });

  it("le compte par e-mail n'existe plus : ses routes répondent comme une route inconnue", async () => {
    const s2 = await startServer({ comptes: { cle: alea(32) } });
    try {
      const ref = await fetch(`${s2.origin}/api/inconnue`);
      const refCorps = await ref.text();
      for (const r of ["signup/resend", "connexion", "signin/totp", "reauth", "forgot/begin", "forgot/finish", "mdp", "email/begin", "totp/begin"]) {
        const w = await fetch(`${s2.origin}/api/account/${r}`, { method: "POST", body: "{}", headers: { "Content-Type": "application/json" } });
        expect(w.status, r).toBe(ref.status);
        expect(await w.text(), r).toBe(refCorps);
      }
    } finally {
      await s2.dispose();
    }
  });
});
