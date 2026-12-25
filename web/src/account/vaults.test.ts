// Coffres du compte (conception compte §21.2.2, §21.5, §37.2) : forme « SHH-ACCT1 » / « SHH-PROF1 »,
// paliers, contenu JSON strict des deux coffres, fusion des écritures concurrentes, refus d'un gen
// plus petit.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CompteError } from "./api";
import {
  creerCoffre,
  ouvrir,
  PALIERS,
  priveDeJson,
  priveEnJson,
  priveVide,
  profilDeJson,
  profilEnJson,
  REGLAGES_DEFAUT,
  sceller,
  type CoffrePrive,
  type Profil,
  type Sorte,
  type Transport,
} from "./vaults";

const V = JSON.parse(readFileSync(new URL("../../../engine/vectors/compte-v3.json", import.meta.url), "utf8"));
const unhex = (s: string) => new Uint8Array(Buffer.from(s, "hex"));
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const aes = async (raw: Uint8Array) => crypto.subtle.importKey("raw", raw as Uint8Array<ArrayBuffer>, "AES-GCM", false, ["encrypt", "decrypt"]);
const H = new Uint8Array(16).fill(3);

const profil = (p: Partial<Profil> = {}): Profil => ({ pseudo: "Léa", photo: null, langue: "fr", reglages: { ...REGLAGES_DEFAUT }, pass: null, ...p });

describe("forme des coffres (vecteurs)", () => {
  for (const [section, sorte] of [
    ["coffre_prive", "prive"],
    ["coffre_profil", "profil"],
  ] as const) {
    it(`${section} : ouvre chaque vecteur et rend son JSON`, async () => {
      for (const c of V[section]) {
        const key = await aes(unhex(c.cle));
        const blob = await sceller(sorte, key, unhex(c.h), c.gen, unhex(c.json_hex), unhex(c.nonce));
        expect(hex(await ouvrir(sorte, key, unhex(c.h), blob, c.gen)), c.label).toBe(c.json_hex);
      }
    });
  }

  it("refuse : autre sorte, autre h, gen annoncé différent, octet changé, taille hors palier", async () => {
    const c = V.coffre_prive[0];
    const key = await aes(unhex(c.cle));
    const blob = unhex(c.blob);
    const nope = (s: Sorte, h: Uint8Array, b: Uint8Array, g: number) => expect(ouvrir(s, key, h, b, g)).rejects.toThrow("coffre_illisible");
    await nope("profil", unhex(c.h), blob, c.gen);
    await nope("prive", H, blob, c.gen);
    await nope("prive", unhex(c.h), blob, c.gen + 1);
    const bad = blob.slice();
    bad[100]! ^= 1;
    await nope("prive", unhex(c.h), bad, c.gen);
    await nope("prive", unhex(c.h), blob.slice(0, blob.length - 1), c.gen);
  });

  it("paliers 4, 16, 64, 256 Kio : le plus petit qui tient ; au-delà, coffre_trop_grand", async () => {
    expect(PALIERS).toEqual([4096, 16384, 65536, 262144]);
    const key = await aes(new Uint8Array(32).fill(1));
    for (const [n, palier] of [[0, 4096], [4092, 4096], [4093, 16384], [65532, 65536], [65533, 262144], [262140, 262144]] as const) {
      const b = await sceller("profil", key, H, 1, new Uint8Array(n).fill(0x61));
      expect(b.length, String(n)).toBe(palier + 45);
      expect((await ouvrir("profil", key, H, b, 1)).length).toBe(n);
    }
    await expect(sceller("profil", key, H, 1, new Uint8Array(262141))).rejects.toThrow("coffre_trop_grand");
  });
});

describe("contenu du coffre de profil", () => {
  it("aller-retour exact (photo comprise)", () => {
    const p = profil({ photo: new Uint8Array([1, 2, 3, 250]), pass: "jeton-du-pass", reglages: { proposerProfil: true } });
    expect(profilDeJson(profilEnJson(p))).toEqual(p);
  });

  it("« proposer_profil » sans effet depuis D42-65 : toujours écrit vrai (forme du coffre inchangée) ; un ancien « false » se lit", () => {
    const p = profil({ reglages: { proposerProfil: false } });
    expect(JSON.parse(new TextDecoder().decode(profilEnJson(p))).reglages).toEqual({ proposer_profil: true });
    const ancien = new TextEncoder().encode(JSON.stringify({ v: 1, pseudo: "Léa", photo: null, langue: "fr", reglages: { proposer_profil: false }, pass: null }));
    expect(profilDeJson(ancien).pseudo).toBe("Léa");
  });

  it("thème (UI §3.4) : écrit seulement s'il est choisi ; aller-retour ; inconnu lu comme absent ; mauvais type refusé", () => {
    const enc = (o: unknown) => new TextEncoder().encode(JSON.stringify(o));
    const reglagesDe = (p: ReturnType<typeof profil>) => JSON.parse(new TextDecoder().decode(profilEnJson(p))).reglages;
    expect(reglagesDe(profil({ reglages: { proposerProfil: true } }))).toEqual({ proposer_profil: true });
    for (const theme of ["light", "dark"] as const) {
      const p = profil({ reglages: { proposerProfil: true, theme } });
      expect(reglagesDe(p)).toEqual({ proposer_profil: true, theme });
      expect(profilDeJson(profilEnJson(p))).toEqual(p);
    }
    const base = { v: 1, pseudo: "Léa", photo: null, langue: "fr", pass: null };
    expect(profilDeJson(enc({ ...base, reglages: { proposer_profil: true, theme: "sepia" } })).reglages).toEqual({ proposerProfil: true });
    expect(() => profilDeJson(enc({ ...base, reglages: { proposer_profil: true, theme: 1 } }))).toThrow();
  });

  it("verrou d'ouverture : écrit seulement s'il est choisi, octet pour octet comme compte-v3.json (apps) ; délai inconnu lu comme absent ; mauvaise forme refusée", () => {
    const cas = V.coffre_profil.find((c: { label: string }) => c.label === "reglages_verrou");
    const p = profil({ pseudo: "Lea", reglages: { proposerProfil: true, verrou: { actif: false, delai: 60_000 } } });
    expect(hex(profilEnJson(p))).toBe(cas.json_hex);
    expect(profilDeJson(unhex(cas.json_hex))).toEqual(p);
    const base = { v: 1, pseudo: "Léa", photo: null, langue: "fr", pass: null };
    const enc = (o: unknown) => new TextEncoder().encode(JSON.stringify(o));
    expect(profilDeJson(enc({ ...base, reglages: { proposer_profil: true, verrou: { actif: false, delai: 7_200_000 } } })).reglages.verrou).toEqual({ actif: true, delai: 300_000 });
    for (const v of [{ actif: "non", delai: 0 }, { actif: true }, 1, null]) expect(() => profilDeJson(enc({ ...base, reglages: { proposer_profil: true, verrou: v } }))).toThrow("coffre_illisible");
  });

  it("« garder_salons » et « garder_recus » retirés : un coffre ancien qui les porte se lit, et se réécrit sans eux", () => {
    const ancien = new TextEncoder().encode(JSON.stringify({ v: 1, pseudo: "Léa", photo: null, langue: "fr", reglages: { proposer_profil: true, garder_recus: false, garder_salons: true }, pass: null }));
    const p = profilDeJson(ancien);
    expect(p.reglages).toEqual({ proposerProfil: true });
    expect(JSON.parse(new TextDecoder().decode(profilEnJson(p))).reglages).toEqual({ proposer_profil: true });
  });

  it("une photo de 64 Ko tient dans le palier de 256 Kio", async () => {
    const photo = crypto.getRandomValues(new Uint8Array(65536));
    const key = await aes(new Uint8Array(32).fill(2));
    const b = await sceller("profil", key, H, 1, profilEnJson(profil({ photo })));
    expect(b.length).toBe(262144 + 45);
    expect(profilDeJson(await ouvrir("profil", key, H, b, 1)).photo).toEqual(photo);
  });

  it("photo de plus de 64 Ko, pseudo vide, langue inconnue : refusés à l'écriture", () => {
    expect(() => profilEnJson(profil({ photo: new Uint8Array(65537) }))).toThrow("photo_trop_grande");
    expect(() => profilEnJson(profil({ pseudo: "" }))).toThrow("profil_invalide");
    expect(() => profilEnJson(profil({ langue: "de" }))).toThrow("profil_invalide");
  });

  it("rien du coffre privé dans le profil : seuls v, pseudo, photo, langue, reglages, pass sont écrits", () => {
    const p = { ...profil(), salons: [{ id: "x", s_gestion: "SECRET" }], kCompte: "SECRET" } as unknown as Profil;
    const json = new TextDecoder().decode(profilEnJson(p));
    expect(Object.keys(JSON.parse(json))).toEqual(["v", "pseudo", "photo", "langue", "reglages", "pass"]);
    expect(json).not.toContain("SECRET");
  });

  it("lecture : forme minimale des vecteurs acceptée (défauts) ; version inconnue refusée", () => {
    const enc = (o: unknown) => new TextEncoder().encode(JSON.stringify(o));
    expect(profilDeJson(enc({ v: 1, pseudo: "Léa", langue: "fr" }))).toEqual(profil());
    expect(() => profilDeJson(enc({ v: 2, pseudo: "Léa", langue: "fr" }))).toThrow("coffre_version");
    expect(() => profilDeJson(enc({ v: 1, langue: "fr" }))).toThrow("coffre_illisible");
    expect(() => profilDeJson(new Uint8Array([0xff]))).toThrow("coffre_illisible");
  });
});

describe("contenu du coffre privé", () => {
  it("vide : forme exacte du vecteur « petit »", () => {
    expect(hex(priveEnJson(priveVide()))).toBe(V.coffre_prive[0].json_hex);
  });

  it("aller-retour ; entrée sans id texte, ou id en double, refusée", () => {
    const p: CoffrePrive = { salons: [{ id: "a", s: 1 }], recus: [], rejoints: [{ id: "b" }], envois: [] };
    expect(priveDeJson(priveEnJson(p))).toEqual(p);
    const enc = (o: unknown) => new TextEncoder().encode(JSON.stringify(o));
    expect(() => priveDeJson(enc({ v: 1, salons: [{ s: 1 }], recus: [], rejoints: [], envois: [] }))).toThrow("coffre_illisible");
    expect(() => priveDeJson(enc({ v: 1, salons: [{ id: "a" }, { id: "a" }], recus: [], rejoints: [], envois: [] }))).toThrow("coffre_illisible");
    expect(() => priveDeJson(enc({ v: 3, salons: [], recus: [], rejoints: [], envois: [] }))).toThrow("coffre_version");
  });

  it("cle_verifiee : mois « AAAA-MM » seulement, écrit s'il est connu ; coffre sans lui inchangé", () => {
    const enc = (o: unknown) => new TextEncoder().encode(JSON.stringify(o));
    const p: CoffrePrive = { ...priveVide(), cleVerifiee: "2026-11" };
    expect(new TextDecoder().decode(priveEnJson(p))).toBe('{"v":1,"salons":[],"recus":[],"rejoints":[],"envois":[],"cle_verifiee":"2026-11"}');
    expect(priveDeJson(priveEnJson(p))).toEqual(p);
    expect(priveDeJson(priveEnJson(priveVide()))).not.toHaveProperty("cleVerifiee");
    for (const m of ["2026-13", "2026-1", "26-11", "2026-11-28", 202611])
      expect(() => priveDeJson(enc({ v: 1, salons: [], recus: [], rejoints: [], envois: [], cle_verifiee: m }))).toThrow("coffre_illisible");
    expect(() => priveEnJson({ ...priveVide(), cleVerifiee: "novembre" })).toThrow("coffre_invalide");
  });
});

describe("coffre privé : identité, contacts et demandes (messagerie, étape 1)", () => {
  const enc = (o: unknown) => new TextEncoder().encode(JSON.stringify(o));
  const dec = (b: Uint8Array) => new TextDecoder().decode(b);
  const ik = (n: number) => n.toString(16).padStart(2, "0").repeat(32);
  const plein = (): CoffrePrive => ({
    ...priveVide(),
    identite: "ab".repeat(32),
    contacts: [
      { ik: ik(1), pseudo: "Chloé", verifie: true, depuis: 20_801 },
      { ik: ik(2), pseudo: "Zoé", verifie: false, depuis: 0 },
    ],
    refuses: [ik(3)],
    bloques: [ik(4), ik(5)],
    boite: "cd".repeat(32),
    qr: "ef".repeat(16),
    entree: "0643686c6fc3a9" + "11".repeat(100),
    niveau: "code",
    code: "0427",
  });

  it("coffre ancien (vecteur, et avec pass et cle_verifiee) : relu et réécrit octet pour octet", () => {
    // Le vecteur « plein_4_kio » n'est pas un coffre privé (forme du sceau seulement).
    const petit = V.coffre_prive[0];
    expect(hex(priveEnJson(priveDeJson(unhex(petit.json_hex))))).toBe(petit.json_hex);
    const ancien = '{"v":1,"salons":[{"id":"a"}],"recus":[],"rejoints":[],"envois":[],"pass":[{"id":"p"}],"cle_verifiee":"2026-11"}';
    expect(dec(priveEnJson(priveDeJson(new TextEncoder().encode(ancien))))).toBe(ancien);
    expect(Object.keys(priveDeJson(new TextEncoder().encode(ancien)))).toEqual(["salons", "recus", "rejoints", "envois", "pass", "cleVerifiee"]);
  });

  it("nouveaux champs : écrits seulement s'ils existent, après les anciens, v toujours 1 ; aller-retour exact", () => {
    const p = plein();
    const o = JSON.parse(dec(priveEnJson(p)));
    expect(Object.keys(o)).toEqual(["v", "salons", "recus", "rejoints", "envois", "identite", "contacts", "refuses", "bloques", "boite", "qr", "entree", "niveau", "code"]);
    expect(o.v).toBe(1);
    expect(priveDeJson(priveEnJson(p))).toEqual(p);
    for (const k of ["identite", "contacts", "refuses", "bloques", "boite", "qr", "entree", "niveau", "code"] as const) {
      const sans = { ...p };
      delete sans[k];
      expect(Object.keys(JSON.parse(dec(priveEnJson(sans))))).not.toContain(k);
      expect(priveDeJson(priveEnJson(sans))).toEqual(sans);
    }
    // Champ inconnu d'un contact (version future) : gardé à la réécriture.
    const futur = { ...priveVide(), contacts: [{ ik: ik(1), pseudo: "Chloé", verifie: true, depuis: 1, cle: "x" }] };
    expect(priveDeJson(priveEnJson(futur as CoffrePrive))).toEqual(futur);
    // Listes vides : non écrites (comme pass), la forme d'avant reste.
    expect(dec(priveEnJson({ ...priveVide(), contacts: [], refuses: [], bloques: [] }))).toBe(dec(priveEnJson(priveVide())));
  });

  it("trousseau des clés de demandes : écrit après les autres champs, aller-retour exact", () => {
    const p = { ...plein(), demandes: "0102" + "ab".repeat(80) };
    expect(Object.keys(JSON.parse(dec(priveEnJson(p)))).at(-1)).toBe("demandes");
    expect(priveDeJson(priveEnJson(p))).toEqual(p);
  });

  it("« bloque_par » (apps) : relu et réécrit sans être perdu, après les autres champs, seulement s'il n'est pas vide ; lecture et écriture strictes", () => {
    const p = { ...plein(), demandes: "0102" + "ab".repeat(80), bloquePar: [ik(6), ik(7)] };
    const o = JSON.parse(dec(priveEnJson(p)));
    expect(Object.keys(o).at(-1)).toBe("bloque_par");
    expect(o.bloque_par).toEqual([ik(6), ik(7)]);
    expect(priveDeJson(priveEnJson(p))).toEqual(p);
    expect(dec(priveEnJson({ ...priveVide(), bloquePar: [] }))).toBe(dec(priveEnJson(priveVide())));
    const base = { v: 1, salons: [], recus: [], rejoints: [], envois: [] };
    for (const mauvais of [{ bloque_par: [ik(1), ik(1)] }, { bloque_par: ["x"] }, { bloque_par: ik(1) }, { bloque_par: [ik(0xab).toUpperCase()] }])
      expect(() => priveDeJson(enc({ ...base, ...mauvais })), JSON.stringify(mauvais)).toThrow("coffre_illisible");
    expect(() => priveEnJson({ ...priveVide(), bloquePar: [ik(1), ik(1)] })).toThrow("coffre_invalide");
  });

  it("« bloques_infos » (apps) : relu et réécrit sans être perdu, en dernier, seulement s'il n'est pas vide ; lecture et écriture strictes", () => {
    const info = { ik: ik(4), pseudo: "max", nom: "Max", depuis: 20812 };
    const p = { ...plein(), bloquePar: [ik(6)], bloquesInfos: [info, { ik: ik(8), pseudo: "", nom: "", depuis: 0 }] };
    const o = JSON.parse(dec(priveEnJson(p)));
    expect(Object.keys(o).slice(-2)).toEqual(["bloque_par", "bloques_infos"]);
    expect(Object.keys(o.bloques_infos[0])).toEqual(["ik", "pseudo", "nom", "depuis"]);
    expect(priveDeJson(priveEnJson(p))).toEqual(p);
    expect(dec(priveEnJson({ ...priveVide(), bloquesInfos: [] }))).toBe(dec(priveEnJson(priveVide())));
    const base = { v: 1, salons: [], recus: [], rejoints: [], envois: [] };
    const mauvais = [[info, info], [{ ...info, x: 1 }], [{ ik: ik(4), pseudo: "max", depuis: 1 }], [{ ...info, depuis: 1.5 }], [{ ...info, depuis: 2 ** 32 }], [{ ...info, nom: 1 }], [{ ...info, ik: "x" }], info];
    for (const m of mauvais) expect(() => priveDeJson(enc({ ...base, bloques_infos: m })), JSON.stringify(m)).toThrow("coffre_illisible");
    expect(() => priveEnJson({ ...priveVide(), bloquesInfos: [info, info] })).toThrow("coffre_invalide");
  });

  it("lecture stricte : hex de la bonne taille, ik unique, champs typés ; sinon coffre_illisible", () => {
    const base = { v: 1, salons: [], recus: [], rejoints: [], envois: [] };
    const c = { ik: ik(1), pseudo: "Chloé", verifie: true, depuis: 1 };
    for (const mauvais of [
      { identite: "ab".repeat(31) },
      { identite: "AB".repeat(32) },
      { identite: 12 },
      { boite: "cd".repeat(16) },
      { qr: "ef".repeat(32) },
      { entree: "abc" },
      { entree: "zz" },
      { entree: "" },
      { niveau: "autre" },
      { niveau: 1 },
      { demandes: "0101" },
      { demandes: "0101" + "ab".repeat(39) },
      { demandes: "0101" + "AB".repeat(40) },
      { demandes: 1 },
      { code: "12a4" },
      { code: "12345" },
      { code: 1234 },
      { contacts: {} },
      { contacts: [c, c] },
      { contacts: [{ ...c, ik: "12" }] },
      { contacts: [{ ...c, pseudo: 3 }] },
      { contacts: [{ ...c, verifie: "oui" }] },
      { contacts: [{ ...c, depuis: -1 }] },
      { contacts: [{ ...c, depuis: 2 ** 32 }] },
      { contacts: [{ ...c, depuis: 1.5 }] },
      { refuses: [ik(1), ik(1)] },
      { refuses: ["x"] },
      { bloques: [ik(0xab).toUpperCase()] },
      { bloques: "x" },
    ])
      expect(() => priveDeJson(enc({ ...base, ...mauvais })), JSON.stringify(mauvais)).toThrow("coffre_illisible");
    for (const mauvais of [{ identite: "x" }, { contacts: [c, c] }, { bloques: ["x"] }, { qr: "ab" }, { niveau: "x" }, { code: "1" }] as Partial<CoffrePrive>[])
      expect(() => priveEnJson({ ...priveVide(), ...mauvais }), JSON.stringify(mauvais)).toThrow();
  });

  it("conversations (ik, S_conv) et identité d'appareil : écrites après les champs de l'étape 1, en s_conv ; lecture stricte", () => {
    const conv = { ik: ik(1), sConv: "5c".repeat(32) };
    const p: CoffrePrive = { ...plein(), conversations: [conv, { ik: ik(2), sConv: "6d".repeat(32) }], appareil: "0a".repeat(435) };
    const o = JSON.parse(dec(priveEnJson(p)));
    expect(Object.keys(o).slice(-2)).toEqual(["conversations", "appareil"]);
    expect(o.conversations[0]).toEqual({ ik: ik(1), s_conv: "5c".repeat(32) });
    expect(priveDeJson(priveEnJson(p))).toEqual(p);
    expect(dec(priveEnJson({ ...priveVide(), conversations: [] }))).toBe(dec(priveEnJson(priveVide())));
    const base = { v: 1, salons: [], recus: [], rejoints: [], envois: [] };
    const j = { ik: ik(1), s_conv: "5c".repeat(32) };
    for (const mauvais of [
      { conversations: {} },
      { conversations: [j, j] },
      { conversations: [{ ...j, ik: "12" }] },
      { conversations: [{ ...j, s_conv: "5C".repeat(32) }] },
      { conversations: [{ ik: ik(1), sConv: "5c".repeat(32) }] },
      { appareil: "abc" },
      { appareil: "" },
      { appareil: "AB".repeat(40) },
      { appareil: "ab".repeat(4097) },
      { appareil: 3 },
    ])
      expect(() => priveDeJson(enc({ ...base, ...mauvais })), JSON.stringify(mauvais)).toThrow("coffre_illisible");
    for (const mauvais of [{ conversations: [conv, conv] }, { conversations: [{ ik: ik(1), sConv: "x" }] }, { appareil: "x" }] as Partial<CoffrePrive>[])
      expect(() => priveEnJson({ ...priveVide(), ...mauvais }), JSON.stringify(mauvais)).toThrow();
  });

  it("coffre plein (256 Kio) : contacts et blocages jusqu'à la limite ; au-delà coffre_trop_grand, coffre précédent intact", async () => {
    const key = await aes(new Uint8Array(32).fill(9));
    const { s, t } = serveur("prive");
    s.blob = await sceller("prive", key, H, 1, priveEnJson(priveVide()));
    s.gen = 1;
    const coffre = creerCoffre({ sorte: "prive", cle: key, h: H, transport: t, versJson: priveEnJson, deJson: priveDeJson, valeur: priveVide(), gen: 1 });
    const hex64 = (i: number) => i.toString(16).padStart(64, "0");
    const contacts = (n: number) => Array.from({ length: n }, (_, i) => ({ ik: hex64(i), pseudo: "Camille", verifie: false, depuis: 20_801 }));
    const bloques = (n: number) => Array.from({ length: n }, (_, i) => hex64(1_000_000 + i));
    const taille = (p: CoffrePrive) => priveEnJson(p).length;
    // Plus grand k tel que ok(k) (ok croissant puis faux) : recherche par dichotomie.
    const plusGrand = (ok: (k: number) => boolean) => {
      let [lo, hi] = [0, 1];
      while (ok(hi)) [lo, hi] = [hi, hi * 2];
      while (hi - lo > 1) {
        const m = (lo + hi) >> 1;
        if (ok(m)) lo = m;
        else hi = m;
      }
      return lo;
    };
    // Contacts sur la moitié du palier de 256 Kio, puis blocages jusqu'au dernier qui tient.
    const n = plusGrand((k) => k < 1e5 && taille({ ...priveVide(), contacts: contacts(k) }) <= PALIERS[3] / 2);
    const b = plusGrand((k) => k < 1e5 && taille({ ...priveVide(), contacts: contacts(n), bloques: bloques(k) }) + 4 <= PALIERS[3]);
    expect(b).toBeGreaterThan(1000);
    expect(n).toBeGreaterThan(1000);
    await coffre.ecrire((p) => ({ ...p, contacts: contacts(n), bloques: bloques(b) }));
    expect(s.gen).toBe(2);
    const avant = s.blob;
    await expect(coffre.ecrire((p) => ({ ...p, bloques: [...p.bloques!, hex64(2_000_000)] }))).rejects.toThrow("coffre_trop_grand");
    expect(s.blob).toBe(avant);
    expect(s.gen).toBe(2);
    expect(coffre.gen).toBe(2);
    expect(coffre.valeur.contacts).toHaveLength(n);
    expect(coffre.valeur.bloques).toHaveLength(b);
    const relu = priveDeJson(await ouvrir("prive", key, H, s.blob, s.gen));
    expect(relu.contacts).toHaveLength(n);
    expect(relu.bloques).toHaveLength(b);
    // Rien de perdu : une écriture qui retire un contact passe ensuite.
    await coffre.ecrire((p) => ({ ...p, contacts: p.contacts!.slice(1) }));
    expect(s.gen).toBe(3);
  });
});

/** Serveur de coffre en mémoire : if_gen, 409 avec le gen du serveur (§37.2). */
function serveur(sorte: Sorte) {
  const s = { blob: new Uint8Array(0), gen: 0, ecritures: 0 };
  const t: Transport = {
    lire: async () => ({ blob: s.blob, gen: s.gen }),
    ecrire: async (ifGen, blob) => {
      if (ifGen !== s.gen) throw new CompteError(409, "conflict", { gen: s.gen });
      expect(new TextDecoder().decode(blob.slice(0, 9))).toBe(sorte === "prive" ? "SHH-ACCT1" : "SHH-PROF1");
      expect(new DataView(blob.buffer, blob.byteOffset + 9, 8).getBigUint64(0)).toBe(BigInt(ifGen + 1));
      s.blob = blob;
      s.gen = ifGen + 1;
      s.ecritures++;
      return s.gen;
    },
  };
  return { s, t };
}

describe("écritures : fusion sur 409, gen plus petit refusé", () => {
  it("coffre privé : deux appareils écrivent en même temps, les deux ajouts restent", async () => {
    const key = await aes(new Uint8Array(32).fill(4));
    const { s, t } = serveur("prive");
    s.blob = await sceller("prive", key, H, 1, priveEnJson(priveVide()));
    s.gen = 1;
    const opts = { sorte: "prive" as const, cle: key, h: H, transport: t, versJson: priveEnJson, deJson: priveDeJson };
    const a = creerCoffre({ ...opts, valeur: priveVide(), gen: 1 });
    const b = creerCoffre({ ...opts, valeur: priveVide(), gen: 1 });
    await Promise.all([
      a.ecrire((p) => ({ ...p, recus: [...p.recus, { id: "lien-a" }] })),
      b.ecrire((p) => ({ ...p, salons: [...p.salons, { id: "salon-b" }] })),
    ]);
    const fin = priveDeJson(await ouvrir("prive", key, H, s.blob, s.gen));
    expect(fin.recus.map((e) => e.id)).toEqual(["lien-a"]);
    expect(fin.salons.map((e) => e.id)).toEqual(["salon-b"]);
    expect(s.gen).toBe(3);
  });

  it("coffre de profil : deux écritures concurrentes de champs différents sont fusionnées", async () => {
    const key = await aes(new Uint8Array(32).fill(5));
    const { s, t } = serveur("profil");
    s.blob = await sceller("profil", key, H, 1, profilEnJson(profil()));
    s.gen = 1;
    const opts = { sorte: "profil" as const, cle: key, h: H, transport: t, versJson: profilEnJson, deJson: profilDeJson };
    const a = creerCoffre({ ...opts, valeur: profil(), gen: 1 });
    const b = creerCoffre({ ...opts, valeur: profil(), gen: 1 });
    await Promise.all([a.ecrire((p) => ({ ...p, langue: "en" })), b.ecrire((p) => ({ ...p, pseudo: "Zoé" }))]);
    const fin = profilDeJson(await ouvrir("profil", key, H, s.blob, s.gen));
    expect(fin.langue).toBe("en");
    expect(fin.pseudo).toBe("Zoé");
  });

  it("gen plus petit que le plus grand vu : refusé (coffre_recule), rien n'est écrit", async () => {
    const key = await aes(new Uint8Array(32).fill(6));
    const { s, t } = serveur("prive");
    s.blob = await sceller("prive", key, H, 4, priveEnJson(priveVide()));
    s.gen = 4;
    const c = creerCoffre({ sorte: "prive", cle: key, h: H, transport: t, versJson: priveEnJson, deJson: priveDeJson, valeur: priveVide(), gen: 5 });
    await expect(c.relire()).rejects.toThrow("coffre_recule");
    // 409 avec un gen plus petit : même refus, aucune écriture.
    await expect(c.ecrire((p) => p)).rejects.toThrow("coffre_recule");
    expect(s.ecritures).toBe(0);
  });

  it("même coffre, lecture lente croisée par une écriture : l'une après l'autre, jamais « coffre_recule » ; 5 écritures à la fois passent toutes", async () => {
    const key = await aes(new Uint8Array(32).fill(9));
    const { s, t } = serveur("prive");
    s.blob = await sceller("prive", key, H, 1, priveEnJson(priveVide()));
    s.gen = 1;
    const lent: Transport = {
      ...t,
      lire: async () => {
        const r = await t.lire();
        await new Promise((f) => setTimeout(f, 50));
        return r;
      },
    };
    const c = creerCoffre({ sorte: "prive", cle: key, h: H, transport: lent, versJson: priveEnJson, deJson: priveDeJson, valeur: priveVide(), gen: 1 });
    await Promise.all([c.relire(), ...[1, 2, 3, 4, 5].map((i) => c.ecrire((p) => ({ ...p, salons: [...p.salons, { id: `s${i}` }] })))]);
    expect(c.valeur.salons.map((x) => x.id)).toEqual(["s1", "s2", "s3", "s4", "s5"]);
    expect(c.gen).toBe(6);
  });

  it("conflit à chaque essai : 3 envois puis l'erreur ; gen rendu inattendu : refusé", async () => {
    const key = await aes(new Uint8Array(32).fill(10));
    const { s, t } = serveur("prive");
    s.blob = await sceller("prive", key, H, 1, priveEnJson(priveVide()));
    s.gen = 1;
    let n = 0;
    const opts = { sorte: "prive" as const, cle: key, h: H, versJson: priveEnJson, deJson: priveDeJson, valeur: priveVide(), gen: 1 };
    const c = creerCoffre({ ...opts, transport: { ...t, ecrire: async () => (n++, Promise.reject(new CompteError(409, "conflict", { gen: 1 }))) } });
    await expect(c.ecrire((p) => p)).rejects.toThrow("conflict");
    expect(n).toBe(3);
    const d = creerCoffre({ ...opts, transport: { ...t, ecrire: async () => 9 } });
    await expect(d.ecrire((p) => p)).rejects.toThrow("reponse_invalide");
    expect(d.gen).toBe(1);
  });

  // COMPTE-1 et 2 (6 décembre) : chaque gen authentifié plus grand est signalé (la session le
  // retient avant toute fusion) ; un gen annoncé mais illisible ne l'est jamais.
  it("surGen : appelé pour un gen lu ou écrit plus grand, jamais pour un coffre illisible", async () => {
    const key = await aes(new Uint8Array(32).fill(8));
    const { s, t } = serveur("prive");
    s.blob = await sceller("prive", key, H, 3, priveEnJson(priveVide()));
    s.gen = 3;
    const vus: number[] = [];
    const c = creerCoffre({ sorte: "prive", cle: key, h: H, transport: t, versJson: priveEnJson, deJson: priveDeJson, valeur: priveVide(), gen: 1, surGen: async (g) => void vus.push(g) });
    await c.relire();
    await c.ecrire((p) => p);
    expect(vus).toEqual([3, 4]);
    s.blob = new Uint8Array(s.blob.length);
    s.gen = 99;
    await expect(c.relire()).rejects.toThrow("coffre_illisible");
    expect(vus).toEqual([3, 4]);
  });

  it("une erreur autre qu'un conflit passe telle quelle, sans nouvel essai", async () => {
    const key = await aes(new Uint8Array(32).fill(7));
    let n = 0;
    const t: Transport = { lire: async () => ({ blob: new Uint8Array(0), gen: 0 }), ecrire: async () => (n++, Promise.reject(new CompteError(429, "limit", { retryAfterS: 60 }))) };
    const c = creerCoffre({ sorte: "prive", cle: key, h: H, transport: t, versJson: priveEnJson, deJson: priveDeJson, valeur: priveVide(), gen: 1 });
    await expect(c.ecrire((p) => p)).rejects.toThrow("limit");
    expect(n).toBe(1);
  });
});
