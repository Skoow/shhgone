// Inscription d'un compte par passkey jouée sous Node, comme l'app la fait (le site n'inscrit plus) :
// preuve anti-robot, authentificateur logiciel (webauthn.ts), clés et coffres neufs. Sert à
// compte-sees-nothing.test.ts et aux tests navigateur de « Mon compte » (ui-e2e/compte-helpers.ts).
import { deepStrictEqual, match, notStrictEqual, strictEqual } from "node:assert/strict";
import { randomBytes } from "node:crypto";
import type { Net } from "../src/account/api";
import { lienPasskey, scellerEtiquette } from "../src/account/device";
import { priveVide } from "../src/account/vaults";
import { priveEnJson, profilEnJson, REGLAGES_DEFAUT, sceller } from "../src/account/vaults.test-helper";
import { sansSortiePrf } from "../src/account/webauthn";
import type { Wasm } from "../src/engine/load";
import { b64u, concat, unb64u, utf8 } from "../src/engine/pure";
import { solveAltcha } from "./altcha";
import { Authentificateur, type Passkey } from "./webauthn";

type Bytes = Uint8Array<ArrayBuffer>;

const ECDSA = { name: "ECDSA", namedCurve: "P-256" } as const;
/** Clé d'un téléphone (D42-119), comme l'app la garde. */
export const cleTelephone = () => crypto.subtle.generateKey(ECDSA, false, ["sign"]);
/** Champ `appareil` des ouvertures de l'app : clé publique, signature du défi. */
export async function appareil(k: CryptoKeyPair, defi: Uint8Array) {
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k.privateKey, concat(utf8("shhdrop/v3/compte/appareil\0"), defi));
  return { cle: b64u(new Uint8Array(await crypto.subtle.exportKey("raw", k.publicKey))), sig: b64u(new Uint8Array(sig)) };
}
export const alea = (n: number) => new Uint8Array(randomBytes(n)) as Bytes;
export const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function cleAes(raw: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", raw as Bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

/** Enveloppe de K_compte : nonce (12) ‖ AES-256-GCM(kek, nonce, K_compte, ad) = 60 octets. */
export async function envelopper(kek: Uint8Array, ad: Uint8Array, k: Uint8Array): Promise<Bytes> {
  const iv = alea(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: ad as Bytes }, await cleAes(kek), k as Bytes));
  const out = new Uint8Array(60) as Bytes;
  out.set(iv);
  out.set(ct, 12);
  return out;
}

/** Requête JSON (session facultative) ; corps de réponse lu en objet. */
export async function json(n: Net, method: string, path: string, body?: unknown, session?: string) {
  const r = await n.fetch(`${n.origin}${path}`, {
    method,
    headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(session ? { "X-Shh-Session": session } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const t = await r.text();
  return { status: r.status, corps: (t ? JSON.parse(t) : {}) as Record<string, any> };
}

/** Preuve ALTCHA résolue, envoyée après le délai minimal d'affichage (3 s). */
export async function preuve(n: Net) {
  const r = await n.fetch(`${n.origin}/api/captcha`);
  const recu = Date.now();
  const { shown_at, ...defi } = (await r.json()) as Record<string, unknown>;
  const altcha = await solveAltcha(defi);
  await dormir(Math.max(0, recu + 3100 - Date.now()));
  return { altcha, hp: "", shown_at: shown_at as string };
}

/** Ce que l'appareil a tiré ou calculé (jamais envoyé, sauf A_r à recup et v_r à inscription/fin). */
export type Compte = {
  pseudo: string;
  pCanon: string;
  h: Bytes;
  kCompte: Bytes;
  r: Bytes;
  aR: Bytes;
  kekR: Bytes;
  auth: Authentificateur;
  pk: Passkey;
  sorties: Bytes[];
  kekPrf: Bytes[];
  session: string;
  /** Clé du téléphone qui a créé le compte (D42-119). */
  telephone: CryptoKeyPair;
};

/**
 * Inscription (passkey ES256 avec PRF), coffres de profil et privé neufs (gen 1). `n.origin` :
 * l'origine du serveur ; `web` : l'origine WebAuthn (rp.id localhost).
 */
export async function inscrire(n: Net, W: Wasm, web: string, pseudo: string, o: { photo: Uint8Array | null; passkey: string; telephone?: Record<string, string> }): Promise<Compte> {
  const pCanon = W.pseudoCanon(W.pseudoNouveau(pseudo));
  const d = await json(n, "POST", "/api/account/signup/begin", await preuve(n));
  strictEqual(d.status, 200);
  const { etape, options } = d.corps;
  strictEqual(options.user.name, "");
  strictEqual(options.rp.id, "localhost");
  deepStrictEqual((await json(n, "POST", "/api/account/username/check", { etape, p_canon: pCanon, pseudo: pseudo.toLowerCase() })).corps, { libre: true });
  const auth = new Authentificateur(-7, true);
  options.user.name = pseudo; // le site met le pseudo dans la feuille du système (Q6) ; jamais envoyé
  const { credential: brut, passkey, sortie } = auth.creer(options, web);
  notStrictEqual(sortie, null);
  // Comme un navigateur, l'authentificateur rend la sortie PRF au script ; le site la retire.
  match(JSON.stringify(brut), /"results"/);
  const credential = sansSortiePrf(brut);
  const h = unb64u(options.user.id) as Bytes;
  const kCompte = alea(32);
  const r = alea(16);
  const { aR, vR, kekR } = W.cleRecupDerivees(r);
  const kekPrf = W.kekPrf(sortie!) as Bytes;
  const env = await envelopper(kekPrf, W.adEnveloppePrf(h, passkey.id), kCompte);
  const envR = await envelopper(kekR, W.adEnveloppeRecup(h), kCompte);
  const kProfil = await cleAes(W.cleProfilCompte(kCompte));
  const kPrive = await cleAes(W.clePrive(kCompte));
  const kEtiq = await cleAes(W.cleAppareil(kCompte));
  const profil = profilEnJson({ pseudo, photo: o.photo, langue: "fr", reglages: REGLAGES_DEFAUT, pass: null, inconnus: { telephone: o.telephone } });
  const telephone = await cleTelephone();
  const f = await json(n, "POST", "/api/account/signup/finish", {
    etape,
    credential,
    p_canon: pCanon,
    pseudo: pseudo.toLowerCase(), // seule forme envoyée : la casse affichée reste sur l'appareil
    env: b64u(env),
    v_r: b64u(vR as Bytes),
    env_r: b64u(envR),
    blob_profil: b64u(await sceller("profil", kProfil, h, 1, profil)),
    blob_prive: b64u(await sceller("prive", kPrive, h, 1, priveEnJson(priveVide()))),
    persistante: false,
    cred_etiquette: b64u(await scellerEtiquette(kEtiq, h, lienPasskey(passkey.id), o.passkey)),
    appareil: await appareil(telephone, unb64u(etape)),
  });
  strictEqual(f.status, 201);
  strictEqual(f.corps.h, b64u(h));
  return { pseudo, pCanon, h, kCompte, r, aR: aR as Bytes, kekR: kekR as Bytes, auth, pk: passkey, sorties: [sortie!], kekPrf: [kekPrf], session: f.corps.session, telephone };
}
