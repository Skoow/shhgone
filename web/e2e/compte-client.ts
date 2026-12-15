// Compte par passkey joué sous Node pour les e2e (vrai binaire Go, SHH_COMPTES=1) : preuve
// anti-robot, inscription avec l'authentificateur logiciel (webauthn.ts), coffre privé du compte.
// Calculs de l'appareil faits comme le site (moteur WebAssembly, WebCrypto, account/vaults.ts).
import { randomBytes } from "node:crypto";
import { expect, vi } from "vitest";
import { b64u, unb64u } from "../src/engine/pure";
import type { Wasm } from "../src/engine/load";
import { loadSalonEngine } from "../src/salon/engine";
import { lienPasskey, lienSession, scellerEtiquette } from "../src/account/device";
import { sansSortiePrf } from "../src/account/webauthn";
import { enteteSession, lireCoffre, ecrireCoffre, type Net } from "../src/account/api";
import { creerCoffre, priveDeJson, priveEnJson, priveVide, profilEnJson, REGLAGES_DEFAUT, sceller, type Coffre, type CoffrePrive } from "../src/account/vaults";
import { ouvrirContacts, type Contacts } from "../src/contacts/contacts";
import { ouvrirEtat } from "../src/messagerie/etat";
import { fauxVerrous } from "../src/messagerie/faux-verrous.test-helper";
import { fakeIndexedDB } from "../src/storage/fake-idb.test-helper";
import type { Niveau } from "../src/contacts/api";
import { solveAltcha } from "./altcha";
import { Authentificateur, type Passkey } from "./webauthn";

type Bytes = Uint8Array<ArrayBuffer>;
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
  const p = await solveAltcha(defi);
  await dormir(Math.max(0, recu + 3100 - Date.now()));
  if (p.kind !== "pow") throw new Error("preuve inattendue");
  return { altcha: p.payload, hp: "", shown_at: shown_at as string };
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
};

/**
 * Inscription (passkey ES256 avec PRF), coffres de profil et privé neufs (gen 1). `n.origin` :
 * l'origine du serveur ; `web` : l'origine WebAuthn (rp.id localhost).
 */
export async function inscrire(n: Net, W: Wasm, web: string, pseudo: string, o: { photo: Uint8Array | null; appareil: string; passkey: string }): Promise<Compte> {
  const sal = await loadSalonEngine();
  const pCanon = sal.cleUnicite(sal.pseudoValide(pseudo));
  const d = await json(n, "POST", "/api/account/signup/begin", await preuve(n));
  expect(d.status).toBe(200);
  const { etape, options } = d.corps;
  expect(options.user.name).toBe("");
  expect(options.rp.id).toBe("localhost");
  expect((await json(n, "POST", "/api/account/username/check", { etape, p_canon: pCanon, pseudo: pseudo.toLowerCase() })).corps).toEqual({ libre: true });
  const auth = new Authentificateur(-7, true);
  options.user.name = pseudo; // le site met le pseudo dans la feuille du système (Q6) ; jamais envoyé
  const { credential: brut, passkey, sortie } = auth.creer(options, web);
  expect(sortie).not.toBeNull();
  // Comme un navigateur, l'authentificateur rend la sortie PRF au script ; le site la retire.
  expect(JSON.stringify(brut)).toContain(`"results"`);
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
  const profil = profilEnJson({ pseudo, photo: o.photo, langue: "fr", reglages: REGLAGES_DEFAUT, pass: null });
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
    etiquette: b64u(await scellerEtiquette(kEtiq, h, lienSession(new Uint8Array(16)), o.appareil)),
    cred_etiquette: b64u(await scellerEtiquette(kEtiq, h, lienPasskey(new Uint8Array(16)), o.passkey)),
  });
  expect(f.status).toBe(201);
  expect(f.corps.h).toBe(b64u(h));
  return { pseudo, pCanon, h, kCompte, r, aR: aR as Bytes, kekR: kekR as Bytes, auth, pk: passkey, sorties: [sortie!], kekPrf: [kekPrf], session: f.corps.session };
}

/** Coffre privé d'un compte juste inscrit (vide, gen 1), écrit par la session comme le site. */
export async function coffrePrive(n: Net, W: Wasm, c: Compte): Promise<Coffre<CoffrePrive>> {
  return creerCoffre({
    sorte: "prive",
    cle: await cleAes(W.clePrive(c.kCompte)),
    h: c.h,
    transport: { lire: () => lireCoffre(n, c.session, "prive"), ecrire: (g, b) => ecrireCoffre(n, c.session, "prive", g, b) },
    versJson: priveEnJson,
    deJson: priveDeJson,
    valeur: priveVide(),
    gen: 1,
  });
}

/** `recus` : messages reçus par la messagerie (texte), dans l'ordre. */
export type Page = { compte: Compte; coffre: Coffre<CoffrePrive>; x: Contacts; recus: string[] };

/** WebSocket du navigateur sous Node : l'en-tête Origin, que le navigateur pose, est celui du site. */
const websocketDe = (origin: string) =>
  class extends WebSocket {
    constructor(url: string | URL) {
      super(url, { headers: { Origin: origin } } as never);
    }
  };

/**
 * Page du site : contacts du compte ouverts, inscription à l'annuaire faite. `coffre` : celui d'une
 * page précédente, sinon le coffre neuf de l'inscription. Chaque page a son propre état de
 * l'appareil, vide (comme un autre appareil du compte).
 */
export async function page(n: Net, W: Wasm, compte: Compte, niveau: Niveau = "trouvable", coffre?: Coffre<CoffrePrive>): Promise<Page> {
  coffre ??= await coffrePrive(n, W, compte);
  const etat = await ouvrirEtat(compte.h, fakeIndexedDB(), fauxVerrous());
  if (etat === "autre_onglet") throw new Error("autre_onglet");
  vi.stubGlobal("WebSocket", websocketDe(n.origin));
  const recus: string[] = [];
  const x = await ouvrirContacts({ net: n, session: enteteSession(compte.session), coffre, pseudo: () => compte.pseudo, etat, recu: (_, b) => recus.push(new TextDecoder().decode(b)) });
  await x.inscrireAnnuaire(niveau);
  return { compte, coffre, x, recus };
}
