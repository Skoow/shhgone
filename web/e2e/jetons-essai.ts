// Jetons anonymes Pro pour les tests contre le vrai serveur (SHH_PAIEMENT=1, sans prestataire) :
// « Renouveler le salon » est réservé à Plus et Pro (D42-64) et le serveur exige un jeton.
// D42-52 : aucune vente ; le seul pass possible est un accès offert. Le pass P est tiré ici et
// inscrit directement dans paiements.db du serveur de test (comme ui-e2e/pass-helpers.ts), puis
// des jetons sont obtenus par le vrai protocole : clés publiées, requêtes en aveugle
// (RFC 9474, RSABSSA-SHA384-PSS-Deterministic, RFC 9578 type 2), signature par le serveur,
// levée de l'aveugle ici. Test seulement : l'arithmétique RSA est faite en BigInt (aucune
// bibliothèque de plus), jamais utilisée hors des tests.
import { createHash, createPublicKey, randomBytes } from "node:crypto";
import { join } from "node:path";

const JOUR = 86_400;
const b64u = (b: Uint8Array) => Buffer.from(b).toString("base64url");
const deB64u = (s: string) => new Uint8Array(Buffer.from(s, "base64url"));

/** Empreinte Q = SHA-256(« shhdrop/v2/pass » ‖ 0x00 ‖ P) (server/internal/paiement/pass.go). */
function empreinte(pass: Uint8Array): Buffer {
  return createHash("sha256").update("shhdrop/v2/pass").update(Buffer.from([0])).update(pass).digest();
}

/** Inscrit dans paiements.db un accès offert Pro de 30 jours (durée d'essai, pas un mois de date
 *  à date : seule l'émission compte ici), commencé le jour de Paris (jour du service,
 *  paris.Etiquette ; OFFRES-20, campagne d'essais du 6 décembre) ; rend le pass P (32 octets). */
export async function passOffertPro(dataDir: string): Promise<Uint8Array> {
  const p = new Uint8Array(randomBytes(32));
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(join(dataDir, "paiements.db"));
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    const j = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    const auj = Date.parse(j + "T00:00:00Z") / 1000;
    db.prepare("INSERT INTO passes(q, offre, debut_jour, fin_jour, jetons, recharge_jour, revoque, offert) VALUES(?,?,?,?,?,?,0,1)").run(empreinte(p), 2, auj, auj + 30 * JOUR, 1000, auj + 30 * JOUR);
  } finally {
    db.close();
  }
  return p;
}

const entier = (b: Uint8Array) => BigInt("0x" + (Buffer.from(b).toString("hex") || "0"));
function octets(x: bigint, n: number): Uint8Array {
  const h = x.toString(16).padStart(n * 2, "0");
  return new Uint8Array(Buffer.from(h, "hex"));
}
function puissance(b: bigint, e: bigint, m: bigint): bigint {
  let r = 1n;
  b %= m;
  while (e > 0n) {
    if (e & 1n) r = (r * b) % m;
    b = (b * b) % m;
    e >>= 1n;
  }
  return r;
}
function inverse(a: bigint, m: bigint): bigint {
  let [r0, r1, s0, s1] = [a % m, m, 1n, 0n];
  while (r1 !== 0n) {
    const q = r0 / r1;
    [r0, r1] = [r1, r0 - q * r1];
    [s0, s1] = [s1, s0 - q * s1];
  }
  if (r0 !== 1n) throw new Error("non inversible");
  return ((s0 % m) + m) % m;
}
const sha384 = (...p: Uint8Array[]) => {
  const h = createHash("sha384");
  for (const x of p) h.update(x);
  return new Uint8Array(h.digest());
};
function mgf1(graine: Uint8Array, n: number): Uint8Array {
  const out = new Uint8Array(n);
  for (let c = 0, o = 0; o < n; c++) {
    const h = sha384(graine, new Uint8Array([c >>> 24, (c >>> 16) & 255, (c >>> 8) & 255, c & 255]));
    out.set(h.subarray(0, Math.min(h.length, n - o)), o);
    o += h.length;
  }
  return out;
}
/** EMSA-PSS-ENCODE (RFC 8017 §9.1.1), SHA-384, MGF1-SHA-384, sel de 48 octets (RSABSSA-SHA384-PSS-Deterministic, RFC 9474 §5). */
function pss(msg: Uint8Array, emBits: number, sel: Uint8Array): Uint8Array {
  const emLen = Math.ceil(emBits / 8);
  const h = sha384(new Uint8Array(8), sha384(msg), sel);
  const db = new Uint8Array(emLen - 48 - 1);
  db[db.length - sel.length - 1] = 1;
  db.set(sel, db.length - sel.length);
  const masque = mgf1(h, db.length);
  for (let i = 0; i < db.length; i++) db[i]! ^= masque[i]!;
  db[0]! &= 0xff >>> (8 * emLen - emBits);
  const em = new Uint8Array(emLen);
  em.set(db);
  em.set(h, db.length);
  em[emLen - 1] = 0xbc;
  return em;
}

/** n jetons Pro du pass (5 au plus par requête, comme le site) ; base64url, prêts pour « PrivateToken token= ». */
export async function jetonsPro(origin: string, pass: Uint8Array, n: number): Promise<string[]> {
  const cles = (await (await fetch(origin + "/api/payment/tokens/keys")).json()) as { emetteur: string; cles: { offre: string; spki: string }[] };
  const c = cles.cles.find((k) => k.offre === "pro");
  if (!c) throw new Error("clé Pro absente");
  const spki = deB64u(c.spki);
  const jwk = createPublicKey({ key: Buffer.from(spki.subarray(72)), format: "der", type: "pkcs1" }).export({ format: "jwk" });
  const mod = entier(deB64u(jwk.n!));
  const e = entier(deB64u(jwk.e!));
  const k = 256;
  const kid = new Uint8Array(createHash("sha256").update(spki).digest());
  const em = new TextEncoder().encode(cles.emetteur);
  const defi = new Uint8Array([0, 2, em.length >> 8, em.length & 255, ...em, 0, 0, 0]);
  const dd = new Uint8Array(createHash("sha256").update(defi).digest());
  const out: string[] = [];
  while (out.length < n) {
    const lot = Math.min(5, n - out.length);
    const etats: { msg: Uint8Array; em: bigint; inv: bigint }[] = [];
    const requetes: string[] = [];
    for (let i = 0; i < lot; i++) {
      const msg = new Uint8Array([0, 2, ...randomBytes(32), ...dd, ...kid]);
      const m = entier(pss(msg, 2047, new Uint8Array(randomBytes(48))));
      let r = 0n;
      while (r <= 1n || r >= mod) r = entier(new Uint8Array(randomBytes(k))) % mod;
      const z = (m * puissance(r, e, mod)) % mod;
      etats.push({ msg, em: m, inv: inverse(r, mod) });
      requetes.push(b64u(new Uint8Array([0, 2, kid[31]!, ...octets(z, k)])));
    }
    const rep = await fetch(origin + "/api/payment/tokens", { method: "POST", headers: { "Content-Type": "application/json", "X-Shh-Pass": b64u(pass) }, body: JSON.stringify({ requetes }) });
    if (!rep.ok) throw new Error(`jetons : ${rep.status} ${await rep.text()}`);
    const { reponses } = (await rep.json()) as { reponses: string[] };
    reponses.forEach((s, i) => {
      const sig = (entier(deB64u(s)) * etats[i]!.inv) % mod;
      // Vérification ici (RSASSA-PSS) : une erreur de ce code de test se voit tout de suite.
      if (puissance(sig, e, mod) !== etats[i]!.em) throw new Error("signature levée invalide");
      out.push(b64u(new Uint8Array([...etats[i]!.msg, ...octets(sig, k)])));
    });
  }
  return out;
}
