// « Le serveur ne voit rien », compte par passkey (conception 2026-11-22-compte-passkey-design.md
// §14) — CE TEST BLOQUE TOUTE MISE EN LIGNE, et toute activation de SHH_COMPTES=1.
// Vrai binaire Go (SHH_COMPTES=1, origine http://localhost:<port>), authentificateur logiciel
// (e2e/webauthn.ts : ES256 avec PRF, EdDSA sans PRF), calculs de l'appareil faits comme le site
// les fera (moteur WebAssembly : clé de récupération, HKDF des clés et des AD ; WebCrypto :
// enveloppes AES-256-GCM, coffres de src/account/vaults.ts, libellés de src/account/device.ts).
// Ce test joue l'appareil lui-même, sans écran ; le vrai site est fouillé par
// ui-e2e/compte.spec.ts.
//   A : inscription (pseudo vérifié et réservé), connexion par la passkey (enveloppe PRF
//       rouverte), coffre privé rempli de liens repères, deuxième passkey sans PRF, nouvel
//       appareil par la clé de récupération (saisie en minuscules), nouvelle clé, salon créé avec
//       la session, export, tableau de bord.
//   B : inscription puis suppression du compte.
//   C et D (contacts, messagerie étape 1, src/contacts/contacts.ts) : inscription à l'annuaire, C
//       trouve D (suggestions, recherche, QR) et lui envoie une demande avec un message ; D
//       l'accepte (liste de contacts dans son coffre privé). E (« introuvable », pseudo affiché
//       jamais gardé) écrit à D, qui refuse ; E redemande d'une page neuve (« seconde »), D bloque.
//       C et D s'écrivent ensuite par leur boîte (messagerie, étape 2 : WebSocket des boîtes et
//       points de reprise, lignes « Conversation » et « Connexion d'un appareil » du §11 de la
//       conception de la messagerie, un test chacune).
// On fouille ensuite, en octets bruts, base64url/base64 et hex : le dossier de données, stdout et
// stderr, chaque requête et chaque réponse (site et tableau de bord), la mémoire du processus.
// Chaque fouille a son témoin (un repère qu'on sait présent, retrouvé).
import { createPrivateKey, createPublicKey, hkdfSync, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { b64u, unb64u, utf8 } from "../src/engine/pure";
import { loadEngine, type Wasm } from "../src/engine/load";
import * as salonWasm from "../src/salon/pkg/shhdrop_salon_wasm.js";
import { lienPasskey, lienSession, scellerEtiquette } from "../src/account/device";
import { sansSortiePrf } from "../src/account/webauthn";
import type { Net } from "../src/account/api";
import { priveEnJson, priveVide, sceller, type CoffrePrive } from "../src/account/vaults";
import type { Niveau } from "../src/contacts/api";
import { defiRecup } from "../src/account/appareil";
import { fakeIndexedDB } from "../src/storage/fake-idb.test-helper";
import { alea, appareil, cleAes, envelopper, hex, page, reseauWs, inscrire as inscrireH, json as jsonH, preuve as preuveH, type Compte, type Page } from "./compte-client";
import { ClientSalon } from "./salon-client";
import { capturingFetch, findIn, listFiles, needle, scanDir, scanProcessMemory, type Captured, type Needle } from "./scan";
import { startServer, type TestServer } from "./server";
import { Authentificateur } from "./webauthn";

type Bytes = Uint8Array<ArrayBuffer>;
const ADMIN = "JetonAdminRepere_" + randomBytes(32).toString("base64url");
const PSEUDO_A = "LeaRepereQx7"; // tel qu'affiché : jamais envoyé ; partent p_canon et la forme en minuscules
const PSEUDO_B = "BobRepereVw2";
const PHOTO_MARQUE = "PhotoRepereHt5wQ";
const ETIQ_PK_A = "iPhoneRepereKz4";
const ETIQ_PK_A2 = "YubiKeyRepereTq8";
const ETIQ_APPAREIL = "AppareilRepereWm3";
const LIEN_RECU = new Uint8Array(randomBytes(32)) as Bytes;
const INVITATION = new Uint8Array(randomBytes(32)) as Bytes;
const PSEUDO_C = "CloeRepereNz6"; // contacts : pseudo affiché envoyé à l'annuaire (« trouvable »)
const PSEUDO_D = "DanRepereWx5";
const PSEUDO_E = "EveRepereJm3"; // « introuvable » : envoyé à l'écriture de l'entrée, jamais gardé
const ETIQ_PK_B = "PixelRepereBv5";
const ETIQ_PK_C = "MacRepereCs7";
const ETIQ_PK_D = "TabletteRepereDh2";
const ETIQ_PK_E = "MontreRepereEf9";
const MESSAGE = "DemandeRepereJk8 bonjour";
const TEXTE_C = "MessageRepereCq4 de C";
const TEXTE_D = "MessageRepereDz7 de D";
/** Seules routes de l'annuaire qui portent la session (écriture de l'entrée, KeyPackages, jetons). */
const ECRITURE_ANNUAIRE = /^\/api\/directory\/(entry|keypackages|tokens)$/;
const octets = (label: string, b: Uint8Array) => needle(label, b as Bytes);
/**
 * Clé tirée de `S_conv` comme le moteur (engine/salon/src/transport.rs, `cles_boite` : HKDF-SHA-256
 * sans sel, 32 octets) : `k_trame` (« shhgone/v1/boite/trame ») et `k_point` (« …/point »), qui ne
 * sortent jamais du moteur ; refaites ici pour les chercher.
 */
const cleBoite = (sConv: Uint8Array, info: "trame" | "point") => new Uint8Array(hkdfSync("sha256", sConv, new Uint8Array(0), `shhgone/v1/boite/${info}`, 32)) as Bytes;

/** Champ `k` du coffre privé tel que le coffre l'écrit (`"k":[…]`), retrouvé dans son JSON. */
function formeCoffre(v: CoffrePrive, k: "contacts" | "refuses" | "bloques"): string {
  const j = new TextDecoder().decode(priveEnJson(v));
  const f = `"${k}":${JSON.stringify(JSON.parse(j)[k])}`;
  expect(j).toContain(f);
  return f;
}

/**
 * Clé privée d'appareil (graine Ed25519, 32 octets) retrouvée dans la mémoire du module : le
 * moteur ne l'expose pas ; OpenMLS la range près de sa clé publique `pub`.
 */
function clePriveeAppareil(pub: Uint8Array): Bytes {
  const mem = Buffer.from(salonWasm.initSync(undefined as never).memory.buffer);
  const pkcs8 = Buffer.from("302e020100300506032b657004220420", "hex");
  for (let p = mem.indexOf(pub); p >= 0; p = mem.indexOf(pub, p + 1))
    for (let q = Math.max(0, p - 1024) & ~3; q < Math.min(mem.length - 32, p + 1024); q += 4) {
      const s = mem.subarray(q, q + 32);
      const x = createPublicKey(createPrivateKey({ key: Buffer.concat([pkcs8, s]), format: "der", type: "pkcs8" })).export({ format: "jwk" }).x!;
      if (Buffer.from(x, "base64url").equals(pub)) return new Uint8Array(s) as Bytes;
    }
  throw new Error("clé privée d'appareil introuvable dans le module");
}

async function ouvrirEnv(kek: Uint8Array, ad: Uint8Array, env: Uint8Array): Promise<Bytes> {
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: env.slice(0, 12), additionalData: ad as Bytes }, await cleAes(kek), env.slice(12))) as Bytes;
}

describe("le serveur ne voit rien : compte par passkey", () => {
  let srv: TestServer;
  let web: string; // origine WebAuthn (rp.id localhost)
  let W: Wasm;
  const log: Captured[] = [];
  const logAdmin: Captured[] = [];
  const marked = capturingFetch(log);
  const net = (): Net => ({ origin: srv.origin, fetch: marked });
  const json = (method: string, path: string, body?: unknown, session?: string) => jsonH(net(), method, path, body, session);
  const admin = (method: "GET" | "POST", path: string, body?: unknown) =>
    capturingFetch(logAdmin)(`${srv.adminOrigin}${path}`, {
      method,
      headers: { Authorization: `Bearer ${ADMIN}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  let A: Compte, B: Compte;
  let E: Page;
  let r2: Bytes, aR2: Bytes;
  let authA2: Authentificateur;
  let photo: Bytes;
  const jetons: string[] = [];
  const etat: Record<string, any> = {};
  let ligneB: { credId: Bytes; cose: Bytes; vR: Bytes };
  /** Contacts : ce que les appareils de C et D gardent pour eux. */
  const contacts: Needle[] = [];
  /** Ce que les boîtes ne reçoivent jamais (le reste du serveur, si) : IK, h et pseudos de C et D. */
  const comptesCD: Needle[] = [];

  const preuve = () => preuveH(net());
  async function inscrire(pseudo: string, photoProfil: Uint8Array | null, etiqPasskey: string): Promise<Compte> {
    const c = await inscrireH(net(), W, web, pseudo, { photo: photoProfil, appareil: ETIQ_APPAREIL, passkey: etiqPasskey });
    jetons.push(c.session);
    return c;
  }

  beforeAll(async () => {
    srv = await startServer({ comptes: { cle: alea(32), admin: ADMIN } });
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
    const cf = await json("POST", "/api/account/signin/finish", { etape: cd.corps.etape, credential: sansSortiePrf(g.credential), persistante: true, etiquette: b64u(await scellerEtiquette(kekEtiq, A.h, lienSession(new Uint8Array(16)), ETIQ_APPAREIL)), ...(await preuve()), appareil: await appareil(A.idbApp, unb64u(cd.corps.etape)) });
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

    // ---- Coffre privé : liens repères ----------------------------------------------------------
    const now = Date.now();
    const prive = {
      ...priveVide(),
      recus: [{ id: "recu-1", cree: now, expire: now + 3_600_000, lien: `${srv.origin}/s#${b64u(LIEN_RECU)}`, taille: 10, elements: 1, format: "texte" }],
      rejoints: [{ id: "salon-1", cree: now, expire: now + 3_600_000, invitation: `${srv.origin}/#c${b64u(INVITATION)}`, libelle: "x" }],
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

    // ---- Nouvel appareil : la clé de récupération, tapée en minuscules ; il attend l'accord de
    // l'appareil connu (D42-119), donné par la session S après un geste de passkey ----------------
    const tapee = W.cleRecupAffichage(A.r).toLowerCase();
    const r = W.cleRecupLire(utf8(tapee));
    expect(r).toEqual(A.r);
    const idbB = fakeIndexedDB();
    const pr = await preuve();
    const att = await json("POST", "/api/account/recovery", { a_r: b64u(W.cleRecupDerivees(r).aR as Bytes), persistante: false, etiquette: "", ...pr, appareil: await appareil(idbB, await defiRecup(pr.altcha)) });
    expect([att.status, att.corps.attente, Object.keys(att.corps).sort()]).toEqual([202, true, ["attente", "fin", "jeton"]]);
    const attendre = () => json("POST", "/api/account/device/wait", { jeton: att.corps.jeton });
    expect((await attendre()).status).toBe(202);
    expect((await json("GET", "/api/account", undefined, S)).corps.demande).toEqual({ sorte: "cle", fin: att.corps.fin });
    // Session récente sans geste : refusée ; geste de passkey (reauth) de moins de 2 min : accepté.
    expect((await json("POST", "/api/account/device/answer", { accepter: true }, S)).corps).toEqual({ error: "recent" });
    const rd = await json("POST", "/api/account/reauth/begin", { but: "compte" }, S);
    const rg = A.auth.obtenir(rd.corps.options, web, A.pk);
    expect((await json("POST", "/api/account/reauth/finish", { but: "compte", etape: rd.corps.etape, credential: sansSortiePrf(rg.credential) }, S)).status).toBe(200);
    expect((await json("POST", "/api/account/device/answer", { accepter: true }, S)).corps).toEqual({});
    const rc = await attendre();
    expect(rc.status).toBe(200);
    jetons.push(rc.corps.session);
    expect(await ouvrirEnv(A.kekR, W.adEnveloppeRecup(A.h), unb64u(rc.corps.env_r))).toEqual(A.kCompte);
    const SR = rc.corps.session as string;
    // Nouvelle clé de récupération (proposée après usage, Q10) : seul v_r part.
    r2 = alea(16);
    const d2 = W.cleRecupDerivees(r2);
    aR2 = d2.aR as Bytes;
    expect((await json("POST", "/api/account/recovery/renew", { v_r: b64u(d2.vR as Bytes), env_r: b64u(await envelopper(d2.kekR, W.adEnveloppeRecup(A.h), A.kCompte)) }, SR)).corps).toEqual({});
    etat.sessions = (await json("GET", "/api/account/sessions", undefined, SR)).corps;

    // ---- Salon créé avec la session ; export ; tableau de bord ---------------------------------
    await ClientSalon.creer({ origin: web, fetch: marked }, { maxMembers: 4, session: SR }); // origine du WebSocket = SHH_ORIGIN
    etat.export = (await json("GET", "/api/account/export", undefined, SR)).corps;
    await admin("GET", "/api/accounts");
    await admin("POST", "/api/banned", { filtre: "", page: 0 });

    // ---- B : inscription puis suppression (session récente) ------------------------------------
    B = await inscrire(PSEUDO_B, null, ETIQ_PK_B);
    ligneB = { credId: B.pk.id, cose: B.pk.cose, vR: W.cleRecupDerivees(B.r).vR as Bytes };
    expect((await json("POST", "/api/account/delete", {}, B.session)).corps).toEqual({ salons_fermes: 0 });
    expect((await json("GET", "/api/account", undefined, B.session)).status).toBe(401);
    etat.colonnes = await base((db) => db.prepare("SELECT m.name AS t, p.name AS c, p.type AS ty FROM sqlite_master m, pragma_table_info(m.name) p WHERE m.type = 'table' ORDER BY 1, p.cid").all());
    etat.dates = await base((db) => ({
      comptes: db.prepare("SELECT cree_jour, pseudo_jour, pseudo_jour2, pseudo_jour3, vu_mois, refus_fin FROM comptes").all(),
      appareils: db.prepare("SELECT ajoute_mois FROM appareils").all(),
      demandes: db.prepare("SELECT fin_jour FROM demandes_appareil").all(),
      passkeys: db.prepare("SELECT ajoutee_mois FROM passkeys").all(),
      sessions: db.prepare("SELECT cree_mois, expire_jour FROM sessions").all(),
    }));

    // ---- Contacts : C trouve D (suggestions, recherche, QR), lui écrit ; D accepte. E (hors de
    // l'annuaire) écrit à D ; D refuse, E redemande d'une page neuve (« seconde »), D bloque ----
    // Origine localhost : l'émetteur des jetons est l'hôte de SHH_ORIGIN.
    const n: Net = { origin: web, fetch: marked };
    /**
     * Clé privée d'appareil, cherchée juste après l'inscription à l'annuaire, tant que le tas du
     * module est neuf ; sa clé publique est dans le certificat (ik ‖ appareil ‖ …) des KeyPackages.
     */
    const clePrivee = (c: Compte) => {
      const corps = (route: string) => JSON.parse(log.find((x) => x.url.endsWith(route) && x.headers.some(([k, v]) => k === "x-shh-session" && v === c.session))!.body.toString("utf8"));
      const ik = Buffer.from(unb64u(corps("/api/directory/entry").ik));
      const kp = Buffer.from(unb64u(corps("/api/directory/keypackages").kps[0]));
      const i = kp.indexOf(ik);
      expect(i).toBeGreaterThanOrEqual(0);
      return clePriveeAppareil(kp.subarray(i + 32, i + 64));
    };
    const ouvrir = async (pseudo: string, etiquette: string, niveau?: Niveau) => {
      const c = await inscrire(pseudo, null, etiquette);
      const p = await page(n, W, c, niveau);
      contacts.push(octets(`clé privée d'appareil de ${pseudo}`, clePrivee(c)));
      return p;
    };
    const C = await ouvrir(PSEUDO_C, ETIQ_PK_C);
    const D = await ouvrir(PSEUDO_D, ETIQ_PK_D);
    E = await ouvrir(PSEUDO_E, ETIQ_PK_E, "introuvable");
    expect(await C.x.suggerer(PSEUDO_D.slice(0, 5))).toEqual([PSEUDO_D]);
    expect(await C.x.chercher(PSEUDO_D)).not.toBeNull();
    const ficheD = (await C.x.chercherQr(await D.x.afficherQr()))!;
    const qrD = D.coffre.valeur.qr!;
    // Témoin du coffre : écritures du coffre privé de C (sa session) faites par la demande.
    etat.avantDemande = log.length;
    etat.sessionC = C.compte.session;
    await C.x.envoyerDemande(ficheD, MESSAGE);
    const [recue] = await D.x.releverDemandes();
    expect(recue).toMatchObject({ message: MESSAGE, qr: true, pseudo: PSEUDO_C });
    await D.x.accepter(recue!);
    expect(D.coffre.valeur.contacts).toHaveLength(1);
    // Conversation de C et D par leur boîte : profil de D (acceptation), mise à jour de D, un message chacun.
    await vi.waitFor(() => expect(C.coffre.valeur.contacts).toHaveLength(1), { timeout: 30_000 });
    await C.x.messagerie().ecrire(ficheD.ik, utf8(TEXTE_C), 5);
    await D.x.messagerie().ecrire(recue!.ik, utf8(TEXTE_D), 5);
    await vi.waitFor(() => expect([C.recus, D.recus]).toEqual([[TEXTE_D], [TEXTE_C]]), { timeout: 30_000 });
    const sConv = C.coffre.valeur.conversations![0]!.sConv;
    expect(D.coffre.valeur.conversations).toEqual([{ ik: hex(recue!.ik), sConv }]);
    // Témoin de la dérivation : un cas de transport-v1.json (sinon une fouille vide passerait).
    const v = (JSON.parse(readFileSync(new URL("../../engine/vectors/transport-v1.json", import.meta.url), "utf8")) as { boites: { s_conv: string; k_trame: string; k_point: string }[] }).boites[0]!;
    expect([hex(cleBoite(Buffer.from(v.s_conv, "hex"), "trame")), hex(cleBoite(Buffer.from(v.s_conv, "hex"), "point"))]).toEqual([v.k_trame, v.k_point]);
    const s = Buffer.from(sConv, "hex");
    contacts.push(
      octets("S_conv de C et D", s),
      octets("k_trame de C et D", cleBoite(s, "trame")),
      octets("k_point de C et D", cleBoite(s, "point")),
      needle("message de C", TEXTE_C),
      needle("message de D", TEXTE_D),
    );
    comptesCD.push(octets("IK de C", recue!.ik), octets("IK de D", ficheD.ik), ...[C, D].flatMap(({ compte: c }) => [octets(`h de ${c.pseudo}`, c.h), needle(`pseudo de ${c.pseudo}`, c.pseudo), needle(`pseudo de ${c.pseudo} (minuscules)`, c.pseudo.toLowerCase())]));
    await E.x.envoyerDemande((await E.x.chercher(PSEUDO_D))!, "");
    const [premiere] = await D.x.releverDemandes();
    expect(premiere).toMatchObject({ sorte: "nouvelle", pseudo: PSEUDO_E });
    await D.x.refuser(premiere!);
    const refuses = formeCoffre(D.coffre.valeur, "refuses");
    const E2 = await page(n, W, E.compte, "introuvable", E.coffre);
    await E2.x.envoyerDemande((await E2.x.chercher(PSEUDO_D))!, "");
    const [seconde] = await D.x.releverDemandes();
    expect(seconde).toMatchObject({ sorte: "seconde", pseudo: PSEUDO_E });
    await D.x.bloquer(seconde!);
    expect(D.coffre.valeur.bloques).toEqual([hex(seconde!.ik)]);
    for (const { compte: c, coffre } of [C, D, E])
      contacts.push(
        octets(`graine d'identité de ${c.pseudo}`, Buffer.from(coffre.valeur.identite!, "hex")),
        octets(`secret du QR de ${c.pseudo}`, Buffer.from(coffre.valeur.qr!, "hex")),
        // Trousseau : 2 octets d'en-tête, puis l'aléa (32 octets) de la clé de demandes courante.
        octets(`clé privée de demandes de ${c.pseudo}`, Buffer.from(coffre.valeur.demandes!.slice(4, 68), "hex")),
      );
    contacts.push(
      octets("secret du QR scanné de D", Buffer.from(qrD, "hex")),
      needle("message de la demande", MESSAGE),
      needle("liste de contacts de D", formeCoffre(D.coffre.valeur, "contacts")),
      needle("refus de D", refuses),
      needle("blocages de D", formeCoffre(D.coffre.valeur, "bloques")),
      needle("compte bloqué par D (ik hex)", D.coffre.valeur.bloques![0]!),
    );
    etat.coffreC = C.coffre.valeur;
    for (const x of [C, D, E, E2]) x.x.fermer();
    await admin("GET", "/api/accounts");
  }, 300_000);

  afterAll(async () => {
    await srv?.dispose();
  });

  async function base<T>(f: (db: import("node:sqlite").DatabaseSync) => T, nom = "comptes.db"): Promise<T> {
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(join(srv.dataDir, nom), { readOnly: true });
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
    needle("libellé de passkey A", ETIQ_PK_A),
    needle("libellé de passkey A2", ETIQ_PK_A2),
    ...[ETIQ_PK_B, ETIQ_PK_C, ETIQ_PK_D, ETIQ_PK_E].map((e) => needle(`libellé de passkey ${e}`, e)),
    needle("nom d'appareil", ETIQ_APPAREIL),
    octets("lien reçu", LIEN_RECU),
    octets("invitation", INVITATION),
    ...contacts,
  ];
  /**
   * Pseudo affiché de E (« introuvable ») : reçu à l'écriture de son entrée (comparé au compte,
   * signé dans l'entrée rendue), jamais gardé. Comme A_r, absent du disque et des sorties ; la
   * mémoire n'est pas fouillée (tampons des requêtes reçues, jamais remis à zéro par Go).
   */
  const pseudoE = () => [needle("pseudo affiché de E (introuvable)", PSEUDO_E)];
  const aR = () => [A, B].map((c) => octets(`A_r de ${c.pseudo}`, c.aR));
  /** AAGUID (modèle du gestionnaire, S84) : vu en direct dans l'enregistrement, jamais gardé ni rendu. */
  const aaguids = () => [octets("AAGUID A", A.auth.aaguid), octets("AAGUID A2", authA2.aaguid), octets("AAGUID B", B.auth.aaguid)];
  const pCanons = () => [A, B, E.compte].map((c) => needle(`p_canon de ${c.pseudo}`, c.pCanon));
  const jetonsN = () => jetons.map((j, i) => needle(`jeton de session ${i}`, unb64u(j) as Bytes));

  it("disque : aucun repère, ni A_r, ni p_canon, ni jeton ; témoins retrouvés (h, clé publique, coffres)", () => {
    const fichiers = listFiles(srv.dataDir).map((f) => f.slice(srv.dataDir.length + 1));
    expect(fichiers).toContain("comptes.db");
    expect(scanDir(srv.dataDir, [...jamaisRecus(), ...aR(), ...pseudoE(), ...pCanons(), ...jetonsN(), ...aaguids()])).toEqual([]);
    const t = scanDir(srv.dataDir, [octets("h de A", A.h), octets("clé publique de A", A.pk.cose), needle("SHH-PROF1", "SHH-PROF1")]).map((x) => x.slice(x.lastIndexOf(" : ") + 3));
    expect(t).toContain("h de A");
    expect(t).toContain("clé publique de A");
    expect(t).toContain("SHH-PROF1");
  });

  it("base : seulement des BLOB et des INTEGER, sauf le pseudo affiché de l'annuaire ; aucune colonne d'AAGUID, de compteur, d'adresse ; dates au jour ou au mois", () => {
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
    const d = etat.dates as { comptes: any[]; passkeys: any[]; sessions: any[]; appareils: any[]; demandes: any[] };
    expect(d.comptes).toHaveLength(1); // B supprimé
    for (const l of d.comptes) expect(jour(l.cree_jour) && jour(l.pseudo_jour) && jour(l.pseudo_jour2) && jour(l.pseudo_jour3) && mois(l.vu_mois) && jour(l.refus_fin)).toBe(true);
    expect(d.passkeys).toHaveLength(2);
    for (const l of d.passkeys) expect(mois(l.ajoutee_mois)).toBe(true);
    for (const l of d.sessions) expect(jour(l.expire_jour) && mois(l.cree_mois)).toBe(true);
    // Appareils connus (D42-119) : clé publique et mois d'ajout ; aucune demande restée.
    expect(d.appareils).toHaveLength(2);
    for (const l of d.appareils) expect(mois(l.ajoute_mois)).toBe(true);
    expect(d.demandes).toEqual([]);
  });

  it("requêtes et réponses : rien qui ouvre un coffre ; A_r seulement dans recup ; p_canon seulement où il sert ; X-Shh-Session seulement vers /api/account/*, POST /api/rooms et l'écriture de l'annuaire", () => {
    const hits: string[] = [];
    for (const r of log) {
      const chemin = new URL(r.url).pathname;
      const ou = `${r.method} ${chemin}`;
      const jr = [...jamaisRecus(), ...(r.method === "PUT" && chemin === "/api/directory/entry" ? [] : pseudoE())];
      for (const l of findIn(Buffer.from(r.url), [...jr, ...aR(), ...pCanons(), ...jetonsN()])) hits.push(`${ou} URL : ${l}`);
      for (const [k, v] of r.headers) {
        if (k === "x-shh-session") {
          if (!chemin.startsWith("/api/account") && !(chemin === "/api/rooms" && r.method === "POST") && !ECRITURE_ANNUAIRE.test(chemin)) hits.push(`${ou} : X-Shh-Session hors des routes permises`);
          continue;
        }
        for (const l of findIn(Buffer.from(`${k}: ${v}`), [...jr, ...aR(), ...pCanons(), ...jetonsN()])) hits.push(`${ou} en-tête ${k} : ${l}`);
      }
      const corps = [...jr, ...jetonsN()];
      if (chemin !== "/api/account/recovery") corps.push(...aR());
      if (!/^\/api\/account\/(signup\/finish|username\/check|username)$/.test(chemin)) corps.push(...pCanons());
      if (!/^\/api\/account\/(signup|passkeys)\/finish$/.test(chemin)) corps.push(...aaguids());
      for (const l of findIn(r.body, corps)) hits.push(`${ou} corps : ${l}`);
      const rep = Buffer.concat([r.response, Buffer.from(r.responseHeaders)]);
      for (const l of findIn(rep, [...jr, ...aR(), ...pCanons(), ...aaguids()])) hits.push(`${ou} réponse : ${l}`);
      // Aucune sortie PRF dans un credential (le site la retire) : jamais de « results ».
      if (r.body.includes(Buffer.from('"results"'))) hits.push(`${ou} corps : prf.results`);
    }
    expect(hits).toEqual([]);
    // Témoins : l'AAGUID est bien dans l'attestation envoyée (et nulle part gardé) ; A_r est bien parti à recup ; le jeton vers POST /api/rooms ; p_canon à inscription/fin.
    expect(log.some((r) => r.url.endsWith("/api/account/signup/finish") && findIn(r.body, [octets("AAGUID", A.auth.aaguid)]).length === 1)).toBe(true);
    expect(log.some((r) => r.url.endsWith("/api/account/recovery") && findIn(r.body, [octets("A_r", A.aR)]).length === 1)).toBe(true);
    expect(log.some((r) => r.url.endsWith("/api/rooms") && r.method === "POST" && r.headers.some(([k]) => k === "x-shh-session"))).toBe(true);
    expect(log.some((r) => r.url.endsWith("/api/account/signup/finish") && findIn(r.body, [needle("p_canon", A.pCanon)]).length === 1)).toBe(true);
    expect(log.some((r) => r.method === "PUT" && r.url.endsWith("/api/directory/entry") && findIn(r.body, [needle("pseudo de E", PSEUDO_E)]).length === 1)).toBe(true);
  });

  it("contacts : fenêtre de recherche, recherche, suggestions, QR et boîte de demandes sans session ; ni graine, ni clé d'appareil, ni secret du QR, ni message, ni liste de contacts, de refus ou de blocages", () => {
    const routes = log.map((r) => ({ r, chemin: new URL(r.url).pathname })).filter(({ chemin }) => /^\/api\/(directory|requests)\//.test(chemin));
    const sansSession = routes.filter(({ chemin }) => !ECRITURE_ANNUAIRE.test(chemin));
    expect(sansSession.filter(({ r }) => r.headers.some(([k]) => k === "x-shh-session" || k === "cookie")).map(({ r, chemin }) => `${r.method} ${chemin}`)).toEqual([]);
    // Témoins : chaque route a servi ; la demande est partie scellée (16 Kio) ; les jetons, avec la session.
    const vues = new Set(sansSession.map(({ chemin }) => chemin.replace(/^\/api\/requests\/[^/]+/, "/api/requests/B")));
    for (const c of ["/api/directory/window", "/api/directory/search", "/api/directory/suggest", "/api/requests/B/qr", "/api/requests/B/key", "/api/requests/B", "/api/requests/B/read", "/api/requests/B/ack"]) expect(vues, c).toContain(c);
    expect(routes.some(({ r, chemin }) => /^\/api\/requests\/[^/]+$/.test(chemin) && r.body.length === 16_384)).toBe(true);
    expect(routes.some(({ r, chemin }) => chemin === "/api/directory/tokens" && r.headers.some(([k]) => k === "x-shh-session"))).toBe(true);
    // Repères des contacts (C, D, E : graine, clé d'appareil, QR, clé privée de demandes ; QR scanné, message, contacts, refus, blocages) fouillés avec jamaisRecus.
    expect(contacts).toHaveLength(23);
  });

  it("boîtes, ligne « Connexion d'un appareil » : tout par le WebSocket des boîtes, sans session ; ni IK, ni h, ni pseudo, ni S_conv, ni clé, ni texte ; toute trame 4 140 o, tout point 65 536 o", () => {
    expect(log.filter((r) => new URL(r.url).pathname.startsWith("/api/boxes")).map((r) => `${r.method} ${r.url}`)).toEqual([]);
    const interdits = [...jamaisRecus(), ...comptesCD, ...jetonsN()];
    // WebSocket : l'adresse seule, sans paramètre ni sous-protocole.
    expect(reseauWs.connexions.length).toBeGreaterThan(0);
    for (const c of reseauWs.connexions) expect(c.arguments.map(String)).toEqual([`${web.replace(/^http/, "ws")}/api/boxes/ws`]);
    let depots = 0;
    let trames = 0;
    let creations = 0;
    let points = 0;
    for (const { envoye, m } of reseauWs.messages) {
      expect(findIn(Buffer.from(m), interdits)).toEqual([]);
      // Création : 0x05 ‖ id (16) ‖ écriture (32) ‖ n ‖ n jetons de lecture (32) ‖ longueur u16 ‖ jeton `demande`, rien d'autre.
      if (envoye && m[0] === 0x05) {
        creations++;
        const o = 50 + m[49]! * 32;
        expect(m.length).toBe(o + 2 + ((m[o]! << 8) | m[o + 1]!));
      }
      // Point : 0x06 ‖ id (16) ‖ écriture (32) ‖ point scellé (65 536).
      if (envoye && m[0] === 0x06) {
        points++;
        expect(m.length).toBe(49 + 65_536);
      }
      // Dépôt : 0x02 ‖ id (16) ‖ écriture (32) ‖ n ‖ n trames ; trame relayée : 0x81 ‖ boîte (16) ‖ rang (8) ‖ trame.
      if (envoye && m[0] === 0x02) {
        depots += m[49]!;
        let o = 50;
        for (let i = 0; i < m[49]!; i++) o += [4140, 512, 1024, 2048][(m[o + 4]! >> 1) & 3]!;
        expect(m.length).toBe(o);
      }
      if (!envoye && m[0] === 0x81) {
        trames++;
        expect([512, 1024, 2048, 4140]).toContain(m.length - 25);
      }
    }
    // Témoins : l'IK de C, cherchée sous ses formes, est bien dans l'écriture de son entrée d'annuaire ;
    // un Commit en plusieurs trames déposé, des trames relayées.
    expect(log.some((r) => r.url.endsWith("/api/directory/entry") && findIn(r.body, comptesCD).includes("IK de C"))).toBe(true);
    expect(reseauWs.messages.some(({ envoye, m }) => envoye && m[0] === 0x02 && m[49]! >= 2)).toBe(true);
    expect(depots).toBeGreaterThan(3);
    expect(trames).toBeGreaterThan(3);
    expect(creations).toBeGreaterThan(0);
    expect(points).toBeGreaterThan(0);
  });

  it("boîtes, ligne « Conversation » : messagerie.db n'a que les colonnes prévues, des jours sans heure, des trames de 512 à 4 140 o et des points de 65 536 o ; ni compte, ni IK, ni pseudo, ni contenu ; coffre privé envoyé chiffré", async () => {
    const cols = await base((db) => db.prepare("SELECT m.name AS t, p.name AS c FROM sqlite_master m, pragma_table_info(m.name) p WHERE m.type = 'table' ORDER BY 1, p.cid").all(), "messagerie.db");
    expect(cols.map((x) => `${x.t}.${x.c}`)).toEqual([
      ...["fichier", "l"].map((c) => `attendus.${c}`),
      ...["boite", "v", "cree", "dernier", "rang", "trou", "epoque", "point", "fermee"].map((c) => `boites.${c}`),
      // Fichiers : `fin` est la seule heure de la base, ronde.
      ...["fichier", "boite", "auteur", "morceaux", "fin", "masque"].map((c) => `fichiers.${c}`),
      ...["boite", "l", "curseur"].map((c) => `lecteurs.${c}`),
      // Point d'un grand groupe, en morceaux scellés de 65 536 o.
      ...["boite", "epoque", "i", "point"].map((c) => `morceaux_point.${c}`),
      ...["boite", "rang", "jour", "id", "trame"].map((c) => `trames.${c}`),
    ]);
    const jour = Math.floor(Date.now() / 86_400_000);
    const l = await base(
      (db) => ({
        boites: db.prepare("SELECT cree, dernier, epoque, length(point) AS point FROM boites").all(),
        trames: db.prepare("SELECT DISTINCT jour, length(trame) AS n FROM trames").all(),
        lecteurs: db.prepare("SELECT count(*) AS n FROM lecteurs").get(),
      }),
      "messagerie.db",
    );
    // Une boîte par demande (C à D, puis deux de E), chacune avec ses deux lecteurs et son point.
    expect(l.boites).toHaveLength(3);
    for (const x of l.boites) expect([Math.abs((x.cree as number) - jour) <= 1, Math.abs((x.dernier as number) - jour) <= 1, x.point]).toEqual([true, true, 65_536]);
    expect(Math.max(...l.boites.map((x) => x.epoque as number))).toBeGreaterThanOrEqual(2);
    for (const x of l.trames) expect([512, 1024, 2048, 4140]).toContain(x.n);
    for (const x of l.trames) expect(Math.abs((x.jour as number) - jour)).toBeLessThanOrEqual(1);
    expect(l.lecteurs).toEqual({ n: 6 });
    expect(scanDir(srv.dataDir, comptesCD).filter((x) => /messagerie\.db/.test(x))).toEqual([]);
    // Coffre privé : S_conv y est (témoin, JSON en clair sur l'appareil), jamais dans une requête
    // (jamaisRecus, fouillé dans chaque corps, coffre privé chiffré compris) ; le coffre a bien été
    // envoyé après l'écriture de la conversation.
    expect(findIn(Buffer.from(new TextDecoder().decode(priveEnJson(etat.coffreC))), contacts.filter((x) => x.label === "S_conv de C et D"))).toEqual(["S_conv de C et D"]);
    const coffreC = log.slice(etat.avantDemande).filter((r) => r.method === "PUT" && r.url.endsWith("/api/account/vault/private") && r.headers.some(([k, v]) => k === "x-shh-session" && v === etat.sessionC));
    expect(coffreC.length).toBeGreaterThan(0);
  });

  it("passkeys, sessions et export : libellés chiffrés, aucun AAGUID, session par la clé marquée", () => {
    const p = etat.passkeys.passkeys as Record<string, unknown>[];
    expect(p).toHaveLength(2);
    expect(p.map((x) => x.prf).sort()).toEqual([false, true]);
    expect(p.every((x) => typeof x.etiquette === "string" && (x.etiquette as string).length === 86)).toBe(true);
    expect((etat.sessions.sessions as Record<string, unknown>[]).filter((s) => s.par_recup)).toHaveLength(1);
    const x = Buffer.from(JSON.stringify(etat.export));
    expect(findIn(x, [...jamaisRecus(), ...jetonsN(), octets("h de A", A.h)])).toEqual([]);
    expect(etat.export.passkeys).toHaveLength(2);
    // Appareils connus (D42-119) : celui de l'inscription et celui accepté pour la clé.
    expect(etat.export.appareils.map((a: Record<string, unknown>) => [a.refuse, (a.cle_pub as string).length])).toEqual([[false, 87], [false, 87]]);
  });

  it("tableau de bord : jamais un h, un pseudo, un identifiant ou une clé de passkey", () => {
    expect(logAdmin.length).toBe(3);
    const tous = [...jamaisRecus(), ...pseudoE(), ...pCanons(), ...jetonsN(), ...aaguids(), octets("h de A", A.h), octets("cred_id A", A.pk.id), octets("clé publique A", A.pk.cose)];
    for (const r of logAdmin) expect(findIn(Buffer.concat([r.response, Buffer.from(r.responseHeaders)]), tous), r.url).toEqual([]);
    expect(JSON.parse(logAdmin[0]!.response.toString("utf8")).comptes).toBe(1); // témoin : A (B est créé ensuite)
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
    expect(scanDir(srv.dataDir, [...jamaisRecus(), ...aR(), ...pseudoE(), ...pCanons(), ...jetonsN()])).toEqual([]);
    expect(scanDir(srv.dataDir, [octets("h de A", A.h)]).length).toBeGreaterThan(0); // témoin
    const tous = [...jamaisRecus(), ...aR(), ...pseudoE(), ...pCanons(), ...jetonsN(), ...aaguids(), octets("h de A", A.h)];
    expect(findIn(srv.stdout(), tous)).toEqual([]);
    expect(findIn(srv.stderr(), tous)).toEqual([]);
    expect(srv.stdout().toString("utf8")).toMatch(/^SHH_LISTENING 127\.0\.0\.1:\d+\nSHH_ADMIN_LISTENING 127\.0\.0\.1:\d+\n$/);
  });

  it("le compte par e-mail n'existe plus : ses routes répondent comme une route inconnue ; ancienne variable SMTP refusée au démarrage", async () => {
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
    await expect(startServer({ comptes: { cle: alea(32) }, env: { SHH_SMTP_HOST: "smtp.exemple.fr" } })).rejects.toThrow(/SHH_SMTP_HOST/);
  });
});
