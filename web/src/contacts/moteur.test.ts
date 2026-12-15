// Moteur des contacts (identité, demandes, QR) : vecteurs communs identite-v1.json et
// demande-v1.json rejoués par la liaison wasm, comme les apps les rejoueront. Chaque section de
// refus est parcourue en entier et sans choix à la main : une section ou un cas ajouté au fichier
// est testé d'office (une section de refus sans règle de rejeu fait échouer le test).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { chargerMoteurContacts, type Demande, type MoteurContacts } from "./moteur";

type Cas = Record<string, unknown> & { label: string; error?: string };
const lire = (f: string) => JSON.parse(readFileSync(new URL(`../../../engine/vectors/${f}`, import.meta.url), "utf8"));
const I = lire("identite-v1.json");
const D = lire("demande-v1.json");
const unhex = (s: unknown) => new Uint8Array(Buffer.from(s as string, "hex"));
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const unb64u = (s: unknown) => new Uint8Array(Buffer.from(s as string, "base64url"));
const utf8 = (s: unknown) => Buffer.from(s as string, "hex").toString("utf8");

const M: MoteurContacts = await chargerMoteurContacts();

function erreur(f: () => unknown): string | null {
  try {
    f();
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

function demandeDe(v: Record<string, unknown>): Demande {
  return {
    ik: unhex(v.ik),
    entreeSignee: unhex(v.entree_signee),
    welcome: unhex(v.welcome),
    message: utf8(v.message_hex),
    preuveQr: v.preuve_qr === null ? null : unhex(v.preuve_qr),
  };
}

const enClair = (d: Demande) => ({
  ik: hex(d.ik),
  entree_signee: hex(d.entreeSignee),
  welcome: hex(d.welcome),
  message_hex: Buffer.from(d.message, "utf8").toString("hex"),
  preuve_qr: d.preuveQr === null ? null : hex(d.preuveQr),
});

const SERVEUR = unhex(D.entrees.serveur_cle);

/** Règle de rejeu de chaque section de refus (fichier → section → appel qui doit lever `error`). */
const REFUS: Record<string, Record<string, (c: Cas) => unknown>> = {
  "identite-v1.json": {
    refus: (c) => M.lireCertificat(unhex(c.octets)),
  },
  "demande-v1.json": {
    refus_cle_demandes: (c) => M.verifierCleDemandes(unhex(c.ik), unhex(c.cle_demandes), unhex(c.sig)),
    refus_entree: (c) => M.lireEntreeSignee(unhex(c.octets), SERVEUR),
    refus_ouverture: (c) => {
      let blob = unb64u(D.ouvertures[c.ouverture as number].blob_b64u);
      if (c.xor_octet !== undefined) blob[c.xor_octet as number]! ^= c.xor as number;
      if (c.longueur !== undefined) {
        const b = new Uint8Array(c.longueur as number);
        b.set(blob.subarray(0, b.length));
        blob = b;
      }
      return M.ouvrirDemande(unhex(c.graine), blob);
    },
    refus_scellement: (c) => M.scellerDemande(demandeDe(c.demande as Record<string, unknown>), unhex(c.ik), unhex(c.cle_demandes), unhex(c.cert)),
    refus_qr: (c) => M.lireInvitationQr(c.qr as string),
    refus_age_entree: (c) => M.verifierDemande(demandeDe(c.demande as Record<string, unknown>), SERVEUR, c.jour_depot as number),
    refus_cles_jetons: (c) => M.verifierCleJetons(SERVEUR, c.sorte as number, c.jour as number, unhex(c.spki), unhex(c.sig)),
  },
};

describe("vecteurs : chaque section de refus, en entier", () => {
  for (const [fichier, V] of [
    ["identite-v1.json", I],
    ["demande-v1.json", D],
  ] as const) {
    it(`${fichier} : toute section « refus… » a sa règle, chaque cas lève son erreur`, () => {
      const sections = Object.keys(V).filter((k) => k.startsWith("refus"));
      expect(sections.sort()).toEqual(Object.keys(REFUS[fichier]!).sort());
      let n = 0;
      for (const s of sections) {
        expect((V[s] as Cas[]).length, s).toBeGreaterThan(0);
        for (const c of V[s] as Cas[]) {
          expect(c.error, `${s}/${c.label}`).toEqual(expect.any(String));
          expect(erreur(() => REFUS[fichier]![s]!(c)), `${s}/${c.label}`).toBe(c.error);
          n++;
        }
      }
      expect(n).toBeGreaterThan(0);
    });
  }
});

describe("vecteurs identite-v1.json", () => {
  it("cles : graine → ik", () => {
    for (const c of I.cles) expect(hex(M.ikIdentite(unhex(c.graine))), c.label).toBe(c.ik);
  });

  it("certificats : octets exacts, relus champ par champ", () => {
    for (const c of I.certificats) {
      const o = M.certifier(unhex(c.graine), unhex(c.appareil), c.jour);
      expect(hex(o), c.label).toBe(c.octets);
      const l = M.lireCertificat(o);
      expect({ ik: hex(l.ik), appareil: hex(l.appareil), jour: l.jour }, c.label).toEqual({ ik: hex(M.ikIdentite(unhex(c.graine))), appareil: c.appareil, jour: c.jour });
    }
  });

  it("codes de sécurité", () => {
    for (const c of I.codes) expect(M.codeSecurite(unhex(c.ik_a), unhex(c.ik_b)), c.label).toBe(c.code);
  });
});

describe("vecteurs demande-v1.json", () => {
  it("cles : clé de demandes et son certificat, vérifié", () => {
    for (const c of D.cles) {
      const g = unhex(c.graine);
      expect(hex(M.ikIdentite(g)), c.label).toBe(c.ik);
      expect(hex(M.cleDemandesPublique(g)), c.label).toBe(c.cle_demandes);
      expect(hex(M.certifierCleDemandes(g)), c.label).toBe(c.sig_cle_demandes);
      M.verifierCleDemandes(unhex(c.ik), unhex(c.cle_demandes), unhex(c.sig_cle_demandes));
    }
  });

  it("boites et preuves QR (preuve changée : refusée)", () => {
    for (const c of D.boites) expect(hex(M.boiteDemandes(unhex(c.s_boite))), c.label).toBe(c.boite);
    for (const c of D.preuves_qr) {
      const p = M.preuveQr(unhex(c.secret), unhex(c.ik));
      expect(hex(p), c.label).toBe(c.preuve);
      expect(M.verifierPreuveQr(unhex(c.secret), unhex(c.ik), p)).toBe(true);
      p[31]! ^= 1;
      expect(M.verifierPreuveQr(unhex(c.secret), unhex(c.ik), p)).toBe(false);
    }
  });

  it("entrées signées", () => {
    for (const c of D.entrees.cas) {
      const e = M.lireEntreeSignee(unhex(c.octets), SERVEUR);
      expect({ pseudo: e.pseudo, ik: hex(e.ik), jour: e.jour }, c.label).toEqual({ pseudo: utf8(c.pseudo_hex), ik: c.ik, jour: c.jour });
    }
  });

  it("messages : texte nettoyé ou erreur", () => {
    for (const c of D.messages as Cas[]) {
      const f = () => M.messageDemande(utf8(c.in_hex));
      if (c.error) expect(erreur(f), c.label).toBe(c.error);
      else expect(Buffer.from(f(), "utf8").toString("hex"), c.label).toBe(c.out_hex);
    }
  });

  it("ouvertures : demande et empreinte (jamais rescellées)", () => {
    for (const c of D.ouvertures) {
      const o = M.ouvrirDemande(unhex(c.graine), unb64u(c.blob_b64u));
      expect(enClair(o.demande), c.label).toEqual(c.demande);
      expect(hex(o.empreinte), c.label).toBe(c.empreinte);
    }
  });

  it("vérifications : entrée de la demande, ou entree_invalide", () => {
    for (const c of D.verifications as Cas[]) {
      const f = () => M.verifierDemande(demandeDe(c.demande as Record<string, unknown>), SERVEUR, c.jour_depot as number);
      if (c.error) expect(erreur(f), c.label).toBe(c.error);
      else {
        const e = f();
        const x = c.entree as Record<string, unknown>;
        expect({ pseudo: e.pseudo, ik: hex(e.ik), jour: e.jour }, c.label).toEqual({ pseudo: utf8(x.pseudo_hex), ik: x.ik, jour: x.jour });
      }
    }
  });

  it("clés de jetons signées par le serveur", () => {
    for (const c of D.cles_jetons) M.verifierCleJetons(SERVEUR, c.sorte, c.jour, unhex(c.spki), unhex(c.sig));
  });

  it("QR : texte exact, relu", () => {
    for (const c of D.qr) {
      const g = unhex(c.graine);
      const q = M.invitationQr(g, unhex(c.boite), unhex(c.secret));
      expect(q, c.label).toBe(c.qr);
      const l = M.lireInvitationQr(q);
      expect({ ik: hex(l.ik), boite: hex(l.boite), secret: hex(l.secret) }).toEqual({ ik: hex(M.ikIdentite(g)), boite: c.boite, secret: c.secret });
    }
  });
});

describe("liaison", () => {
  it("identité neuve : graine de 32 octets et son ik, deux tirages différents", () => {
    const a = M.identiteNouvelle();
    const b = M.identiteNouvelle();
    expect(a.graine.length).toBe(32);
    expect(hex(a.ik)).toBe(hex(M.ikIdentite(a.graine)));
    expect(hex(a.graine)).not.toBe(hex(b.graine));
    a.graine.fill(0);
    b.graine.fill(0);
  });

  it("demande scellée pour B, ouverte par B seul, empreinte stable", () => {
    const a = M.identiteNouvelle();
    const b = M.identiteNouvelle();
    const d: Demande = { ik: a.ik, entreeSignee: new Uint8Array(0), welcome: new Uint8Array([1, 2, 3]), message: "  Salut  ", preuveQr: M.preuveQr(new Uint8Array(16).fill(7), a.ik) };
    const blob = M.scellerDemande(d, b.ik, M.cleDemandesPublique(b.graine), M.certifierCleDemandes(b.graine));
    expect(blob.length).toBe(D.constants.taille_demande);
    const o = M.ouvrirDemande(b.graine, blob);
    expect(enClair(o.demande)).toEqual(enClair({ ...d, message: "Salut" }));
    expect(hex(M.ouvrirDemande(b.graine, blob).empreinte)).toBe(hex(o.empreinte));
    expect(erreur(() => M.ouvrirDemande(a.graine, blob))).toBe("demande_invalide");
    // Clé de demandes de B certifiée par A : refusée avant tout chiffrement.
    expect(erreur(() => M.scellerDemande(d, b.ik, M.cleDemandesPublique(b.graine), M.certifierCleDemandes(a.graine)))).toBe("cle_demandes_invalide");
  });

  it("IdentiteCompte : certificat de la clé d'appareil (ik, jour) et KeyPackage ; free() libère", () => {
    const a = M.identiteNouvelle();
    const id = M.identiteCompte(a.graine, 20_801);
    const c = M.lireCertificat(id.certificat());
    expect(hex(c.ik)).toBe(hex(a.ik));
    expect(c.jour).toBe(20_801);
    const dr = M.keyPackageCompte(id);
    const ord = M.keyPackageCompteOrdinaire(id);
    expect(dr.length).toBeGreaterThan(1000);
    expect(ord.length).toBeGreaterThan(1000);
    // Même suite (0x004E) ; l'ordinaire n'a pas l'extension last_resort : plus court.
    expect([...ord.subarray(6, 8)]).toEqual([0x00, 0x4e]);
    expect(ord.length).toBeLessThan(dr.length);
    id.free();
    expect(erreur(() => id.certificat())).toBe("poignee_liberee");
    expect(erreur(() => M.keyPackageCompte(id))).toBe("poignee_liberee");
    expect(erreur(() => M.keyPackageCompteOrdinaire(id))).toBe("poignee_liberee");
  });

  it("conversation à deux : Welcome de A pour le KeyPackage de B, prouvée par les IK, messages dans les deux sens", () => {
    const a = M.identiteNouvelle();
    const b = M.identiteNouvelle();
    const idA = M.identiteCompte(a.graine, 20_801);
    const idB = M.identiteCompte(b.graine, 20_801);
    const kp = M.keyPackageCompteOrdinaire(idB);
    expect(erreur(() => M.creerConversation(idA, kp, a.ik))).toBe("certificat_invalide");
    const { conversation: cA, welcome } = M.creerConversation(idA, kp, b.ik);
    expect(hex(cA.ikAutre())).toBe(hex(b.ik));
    // Welcome d'un autre compte que celui annoncé : refusé (la demande ne vaut rien ; OpenMLS a
    // déjà effacé les clés de ce KeyPackage ordinaire, d'où un second KeyPackage pour la suite).
    const autre = M.creerConversation(idA, M.keyPackageCompteOrdinaire(idB), b.ik);
    expect(erreur(() => M.rejoindreConversation(idB, autre.welcome, M.identiteNouvelle().ik))).toBe("certificat_invalide");
    autre.conversation.free();
    const cB = M.rejoindreConversation(idB, welcome, a.ik);
    expect(hex(cB.ikAutre())).toBe(hex(a.ik));
    const t = new TextEncoder();
    expect(cB.recevoir(cA.envoyer(idA, t.encode("bonjour")))).toEqual({ type: "message", octets: t.encode("bonjour") });
    expect(cA.recevoir(cB.envoyer(idB, t.encode("salut")))).toEqual({ type: "message", octets: t.encode("salut") });
    expect(erreur(() => cA.envoyer(idB, t.encode("x")))).toBe("non_membre");
    cA.free();
    expect(erreur(() => cA.ikAutre())).toBe("poignee_liberee");
    for (const x of [cB, idA, idB]) x.free();
    expect(erreur(() => M.creerConversation(idA, kp, b.ik))).toBe("poignee_liberee");
  });

  it("arguments hors domaine : argument_invalide, jamais tronqués", () => {
    const g = new Uint8Array(32).fill(1);
    const ik = M.ikIdentite(g);
    for (const f of [
      () => M.ikIdentite(new Uint8Array(31)),
      () => M.certifier(g, new Uint8Array(32), -1),
      () => M.certifier(g, new Uint8Array(32), 2 ** 32),
      () => M.certifier(g, new Uint8Array(32), 1.5),
      () => M.certifier(g, new Uint8Array(33), 0),
      () => M.codeSecurite(ik, new Uint8Array(31)),
      () => M.preuveQr(new Uint8Array(15), ik),
      () => M.boiteDemandes(new Uint8Array(16)),
      () => M.invitationQr(g, new Uint8Array(16), new Uint8Array(17)),
      () => M.identiteCompte(g, Number.NaN),
      () => M.ouvrirDemande("x" as unknown as Uint8Array, new Uint8Array(0)),
      () => M.scellerDemande({ ik, entreeSignee: new Uint8Array(0), welcome: new Uint8Array(1), message: "", preuveQr: new Uint8Array(31) }, ik, new Uint8Array(0), new Uint8Array(64)),
      () => M.keyPackageCompte({} as never),
      () => M.keyPackageCompteOrdinaire({} as never),
      () => M.verifierCleJetons(SERVEUR, 256, 0, new Uint8Array(1), new Uint8Array(64)),
      () => M.verifierCleJetons(SERVEUR, 1, 2 ** 32, new Uint8Array(1), new Uint8Array(64)),
      () => M.verifierCleJetons(SERVEUR, 1, 0, new Uint8Array(1), new Uint8Array(63)),
      () => M.verifierDemande(demandeDe(D.verifications[0].demande), SERVEUR, 2 ** 32),
      () => M.verifierDemande(demandeDe(D.verifications[0].demande), SERVEUR, -1),
      () => M.verifierDemande(demandeDe(D.verifications[0].demande), SERVEUR, "20801" as unknown as number),
      () => M.creerConversation({} as never, new Uint8Array(1), ik),
      () => M.rejoindreConversation({} as never, new Uint8Array(1), ik),
    ])
      expect(erreur(f)).toBe("argument_invalide");
  });
});

describe("chargé à la demande", () => {
  it("aucun module du site n'importe statiquement contacts/ (hors de ce dossier et des tests) ; import() permis", () => {
    const src = new URL("..", import.meta.url).pathname;
    const statique = /(?:\bfrom|\bimport)\s*["'][^"']*contacts\//;
    const fichiers = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? fichiers(join(d, n)) : [join(d, n)]));
    const fautifs = fichiers(src)
      .filter((f) => /\.(ts|svelte|js)$/.test(f) && !/\.test\.ts$/.test(f) && !relative(src, f).startsWith("contacts/"))
      .filter((f) => statique.test(readFileSync(f, "utf8")));
    expect(fautifs).toEqual([]);
    expect(statique.test('import { x } from "../contacts/contacts";')).toBe(true);
    expect(statique.test('import "../contacts/moteur";')).toBe(true);
    expect(statique.test('const c = await import("../contacts/contacts");')).toBe(false);
  });
});
