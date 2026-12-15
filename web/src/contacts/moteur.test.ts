// Moteur des contacts (identité, demandes, QR) : vecteurs communs identite-v1.json et
// demande-v1.json rejoués par la liaison wasm, comme les apps les rejoueront. Chaque section de
// refus est parcourue en entier et sans choix à la main : une section ou un cas ajouté au fichier
// est testé d'office (une section de refus sans règle de rejeu fait échouer le test).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import * as wasm from "../salon/pkg/shhdrop_salon_wasm.js";
import { chargerMoteurContacts, type Conversation, type Demande, type EnTete4, type IdentiteCompte, type MoteurContacts, type Recu } from "./moteur";

type Cas = Record<string, unknown> & { label: string; error?: string };
const lire = (f: string) => JSON.parse(readFileSync(new URL(`../../../engine/vectors/${f}`, import.meta.url), "utf8"));
const I = lire("identite-v1.json");
const D = lire("demande-v1.json");
const T = lire("transport-v1.json");
const S4 = lire("shc4-v1.json");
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
  "transport-v1.json": {},
  "shc4-v1.json": {
    // Couche « en-tete » : refusée sans clé ; « aead » : en-tête accepté, ouverture refusée.
    refus: (c) => {
      const t = unhex(c.trame);
      if (c.couche === "en-tete") return M.lireEnTete4(t);
      expect(c.couche, c.label).toBe("aead");
      M.lireEnTete4(t);
      return M.ouvrirTrame4(unhex(c.s_conv), t);
    },
  },
};

describe("vecteurs : chaque section de refus, en entier", () => {
  for (const [fichier, V] of [
    ["identite-v1.json", I],
    ["demande-v1.json", D],
    ["transport-v1.json", T],
    ["shc4-v1.json", S4],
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
      expect(n > 0).toBe(sections.length > 0);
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

const utf8b = (s: string) => new TextEncoder().encode(s);
const sha256 = async (...x: Uint8Array[]) => new Uint8Array(await crypto.subtle.digest("SHA-256", Buffer.concat(x)));
/** HKDF-SHA-256 sans sel par WebCrypto : formule à part du moteur. */
async function hkdf(s: Uint8Array, info: string): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", new Uint8Array(s), "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: utf8b(info) }, k, 256));
}

describe("vecteurs transport-v1.json", () => {
  const K = T.constants;
  it("boites : clesBoite ne rend que boite et ecriture ; clés et v refaites à part", async () => {
    for (const c of T.boites) {
      const r = M.clesBoite(unhex(c.s_conv));
      expect(Object.keys(r).sort(), c.label).toEqual(["boite", "ecriture"]);
      expect({ boite: hex(r.boite), ecriture: hex(r.ecriture) }, c.label).toEqual({ boite: c.boite, ecriture: c.ecriture });
      const s = unhex(c.s_conv);
      expect(hex(await hkdf(s, K.info_trame)), c.label).toBe(c.k_trame);
      expect(hex(await hkdf(s, K.info_point)), c.label).toBe(c.k_point);
      expect(hex(await hkdf(s, K.info_ecriture)), c.label).toBe(c.ecriture);
      const v = await sha256(utf8b(K.prefixe_verif), r.ecriture);
      expect(hex(v), c.label).toBe(c.v);
      expect(hex((await sha256(utf8b(K.prefixe_boite), v)).subarray(0, 16)), c.label).toBe(c.boite);
    }
  });

  it("lecteurs : jeton par feuille et son empreinte", () => {
    for (const c of T.lecteurs) {
      const j = M.jetonLecture(unhex(c.s_conv), unhex(c.cle_signature));
      expect(hex(j), c.label).toBe(c.jeton);
      expect(hex(M.empreinteLecteur(j)), c.label).toBe(c.empreinte);
    }
  });
});

describe("vecteurs shc4-v1.json", () => {
  it("trames : en-tête lu sans clé (volatil seulement), ouverture exacte", () => {
    for (const c of S4.trames) {
      const t = unhex(c.trame);
      expect(t.length, c.label).toBe(S4.constants.taille_trame);
      expect(M.lireEnTete4(t), c.label).toBe(c.en_tete.volatile);
      const o = M.ouvrirTrame4(unhex(c.s_conv), t);
      expect({ volatil: o.volatil, minuteur: o.minuteur, charge: hex(o.charge) }, c.label).toEqual({ volatil: c.en_tete.volatile, minuteur: c.en_tete.minuteur, charge: c.charge });
    }
  });
});

const CONTROLE: EnTete4 = { volatil: false, minuteur: 0 };
const UN_JOUR: EnTete4 = { volatil: false, minuteur: 4 };

function deux(): { idA: IdentiteCompte; idB: IdentiteCompte; ikA: Uint8Array; ikB: Uint8Array; cA: Conversation; cB: Conversation } {
  const a = M.identiteNouvelle();
  const b = M.identiteNouvelle();
  const idA = M.identiteCompte(a.graine, 20_801);
  const idB = M.identiteCompte(b.graine, 20_801);
  const { conversation: cA, welcome } = M.creerConversation(idA, M.keyPackageCompteOrdinaire(idB), b.ik);
  const cB = M.rejoindreConversation(idB, welcome, a.ik);
  a.graine.fill(0);
  b.graine.fill(0);
  return { idA, idB, ikA: a.ik, ikB: b.ik, cA, cB };
}

const lu = (r: Recu) => (r.sorte === "message" ? new TextDecoder().decode(r.donnees) : r.sorte);

/** Trames de contrôle reçues dans l'ordre à partir du rang `rang` : ce qu'a donné la dernière, après autant d'`en_cours` qu'il faut. */
function recevoirBloc(c: Conversation, rang: number, t: Uint8Array[]): Recu {
  for (const [i, x] of t.slice(0, -1).entries()) expect(c.recevoirTrame(rang + i, x)).toEqual({ sorte: "en_cours" });
  return c.recevoirTrame(rang + t.length - 1, t.at(-1)!);
}

function libere(...x: { free(): void }[]) {
  for (const y of x) y.free();
}

describe("transport", () => {
  it("clés de la boîte : les mêmes des deux côtés, clesBoite(sConv) = { boite, ecriture } ; jetons de lecture croisés", () => {
    const { idA, idB, cA, cB } = deux();
    const s = cA.sConv();
    expect(hex(cB.sConv())).toBe(hex(s));
    for (const c of [cA, cB]) expect(M.clesBoite(s)).toEqual({ boite: c.boite(), ecriture: c.ecriture() });
    expect(cA.boite().length).toBe(16);
    expect(hex(cA.lecture())).toBe(hex(cB.lectureAutre()));
    expect(hex(cB.lecture())).toBe(hex(cA.lectureAutre()));
    expect(hex(cA.lecture())).toBe(hex(M.jetonLecture(s, M.lireCertificat(idA.certificat()).appareil)));
    expect(hex(cA.lecture())).not.toBe(hex(cB.lecture()));
    s.fill(0);
    libere(cA, cB, idA, idB);
  });

  it("sceller puis recevoirTrame de l'autre côté : message et son minuteur ; rejeu : ignore ; volatil au rang 0", () => {
    const { idA, idB, cA, cB } = deux();
    const t = cA.sceller(UN_JOUR, cA.envoyer(idA, utf8b("bonjour")));
    expect(t.length).toBe(1);
    expect(t[0]!.length).toBe(S4.constants.taille_trame);
    expect(M.lireEnTete4(t[0]!)).toBe(false);
    expect(cB.recevoirTrame(1, t[0]!)).toEqual({ sorte: "message", donnees: utf8b("bonjour"), minuteur: 4 });
    expect(cB.recevoirTrame(1, t[0]!)).toEqual({ sorte: "ignore" });
    // L'expéditeur relit sa propre trame : ignorée.
    expect(cA.recevoirTrame(1, t[0]!)).toEqual({ sorte: "ignore" });
    const m = cB.envoyer(idB, utf8b("salut"));
    expect(lu(cA.recevoir(m))).toBe("salut");
    expect(cA.recevoir(m)).toEqual({ sorte: "ignore" });
    const v = cB.sceller({ volatil: true, minuteur: 1 }, cB.envoyer(idB, utf8b("vite")));
    expect(M.lireEnTete4(v[0]!)).toBe(true);
    expect(cA.recevoirTrame(0, v[0]!)).toEqual({ sorte: "message", donnees: utf8b("vite"), minuteur: 1 });
    // Le minuteur scellé arrive jusqu'à l'appareil, qui l'applique ; 30 jours compris.
    const l = cB.sceller({ volatil: false, minuteur: 6 }, cB.envoyer(idB, utf8b("long")));
    expect(cA.recevoirTrame(2, l[0]!)).toEqual({ sorte: "message", donnees: utf8b("long"), minuteur: 6 });
    // Chaque numéro de minuteur (table du moteur) revient tel quel.
    for (const minuteur of [1, 2, 3, 4, 5, 6] as const) {
      const x = cB.sceller({ volatil: false, minuteur }, cB.envoyer(idB, utf8b("m")));
      expect(cA.recevoirTrame(10 + minuteur, x[0]!)).toEqual({ sorte: "message", donnees: utf8b("m"), minuteur });
    }
    libere(cA, cB, idA, idB);
  });

  it("Commit de mise à jour en trames de contrôle, appliqué des deux côtés ; en-tête qui ne suit pas le contenu : en_tete_invalide", () => {
    const { idA, idB, cA, cB } = deux();
    const c = cA.mettreAJour(idA);
    expect(erreur(() => cA.mettreAJour(idA))).toBe("commit_en_cours");
    expect(erreur(() => cA.sceller({ volatil: true, minuteur: 1 }, c))).toBe("en_tete_invalide");
    expect(erreur(() => cA.sceller(UN_JOUR, c))).toBe("en_tete_invalide");
    expect(erreur(() => cB.sceller(CONTROLE, cB.envoyer(idB, utf8b("x"))))).toBe("en_tete_invalide");
    const t = cA.sceller(CONTROLE, c);
    expect(t.length).toBeGreaterThan(1);
    expect(recevoirBloc(cB, 10, t)).toEqual({ sorte: "commit", deNous: false, notreAbandonne: false, externe: false });
    expect(recevoirBloc(cA, 10, t)).toEqual({ sorte: "commit", deNous: true, notreAbandonne: false, externe: false });
    expect([cA.epoque(), cB.epoque()]).toEqual([2, 2]);
    expect(lu(cB.recevoirTrame(20, cA.sceller(UN_JOUR, cA.envoyer(idA, utf8b("après")))[0]!))).toBe("après");
    libere(cA, cB, idA, idB);
  });

  it("exporter / importer : conversation et identité relues, la conversation continue", () => {
    const { idA, idB, cA, cB } = deux();
    const eA = cA.exporter();
    const eId = idA.exporter();
    const cert = hex(idA.certificat());
    const s = cA.sConv();
    libere(cA, idA);
    const idA2 = M.importerIdentite(eId);
    const cA2 = M.importerConversation(eA);
    expect(hex(idA2.certificat())).toBe(cert);
    expect(hex(cA2.sConv())).toBe(hex(s));
    expect(cA2.epoque()).toBe(1);
    expect(lu(cB.recevoir(cA2.envoyer(idA2, utf8b("relue"))))).toBe("relue");
    expect(lu(cA2.recevoir(cB.envoyer(idB, utf8b("vue"))))).toBe("vue");
    expect(erreur(() => M.importerConversation(eId))).toBe("etat_illisible");
    expect(erreur(() => M.importerIdentite(eA))).toBe("etat_illisible");
    expect(erreur(() => M.importerConversation(new Uint8Array(0)))).toBe("etat_illisible");
    for (const x of [eA, eId, s]) x.fill(0);
    libere(cA2, cB, idA2, idB);
  });

  it("garderKeyPackages : seules les clés des KeyPackages gardés restent dans l'identité exportée", () => {
    const a = M.identiteNouvelle();
    const b = M.identiteNouvelle();
    const idA = M.identiteCompte(a.graine, 20_801);
    const idB = M.identiteCompte(b.graine, 20_801);
    const vieux = [M.keyPackageCompte(idB), M.keyPackageCompteOrdinaire(idB)];
    const neufs = [M.keyPackageCompte(idB), M.keyPackageCompteOrdinaire(idB)];
    const faux = neufs[1]!.slice();
    faux[20]! ^= 1;
    expect(erreur(() => idB.garderKeyPackages([faux]))).toBe("mls_invalide");
    idB.garderKeyPackages(neufs);
    const idB2 = M.importerIdentite(idB.exporter());
    const ouvre = (kp: Uint8Array) => {
      const { conversation, welcome } = M.creerConversation(idA, kp, b.ik);
      conversation.free();
      try {
        M.rejoindreConversation(idB2, welcome, a.ik).free();
        return true;
      } catch {
        return false;
      }
    };
    expect([...vieux, ...neufs].map(ouvre)).toEqual([false, false, true, true]);
    a.graine.fill(0);
    b.graine.fill(0);
    libere(idA, idB, idB2);
  });

  it("point de reprise et retour : B revient par le point (identité gardée, S_conv, IK de A), les deux continuent", () => {
    const { idA, idB, ikA, cA, cB } = deux();
    const p = cA.point(idA);
    expect(p.length).toBe(65_536);
    const s = cB.sConv();
    const eIdB = idB.exporter();
    libere(cB, idB);
    const idB2 = M.importerIdentite(eIdB);
    const faux = p.slice();
    faux[100]! ^= 1;
    expect(erreur(() => M.revenir(idB2, s, ikA, faux))).toBe("point_invalide");
    const { conversation: cB2, commit } = M.revenir(idB2, s, ikA, p);
    expect(cB2.epoque()).toBe(2);
    expect(erreur(() => cB2.point(idB2))).toBe("commit_en_cours");
    const t = cB2.sceller(CONTROLE, commit);
    expect(recevoirBloc(cA, 1, t)).toEqual({ sorte: "commit", deNous: false, notreAbandonne: false, externe: true });
    expect(recevoirBloc(cB2, 1, t)).toEqual({ sorte: "commit", deNous: true, notreAbandonne: false, externe: true });
    expect(cB2.point(idB2).length).toBe(65_536);
    expect(lu(cA.recevoir(cB2.envoyer(idB2, utf8b("de retour"))))).toBe("de retour");
    expect(lu(cB2.recevoir(cA.envoyer(idA, utf8b("bienvenue"))))).toBe("bienvenue");
    for (const x of [s, eIdB]) x.fill(0);
    libere(cA, cB2, idA, idB2);
  });

  it("ni la clé des trames ni celle du point ne sortent du module", async () => {
    const { idA, idB, cA, cB } = deux();
    const s = cA.sConv();
    const cles = [await hkdf(s, T.constants.info_trame), await hkdf(s, T.constants.info_point)];
    const c = cA.mettreAJour(idA);
    const t = cA.sceller(CONTROLE, c);
    recevoirBloc(cA, 1, t);
    recevoirBloc(cB, 1, t);
    const sorties: unknown[] = [
      s, M.clesBoite(s), cA.boite(), cA.ecriture(), cA.lecture(), cA.lectureAutre(), cA.exporter(), cB.exporter(), idA.exporter(),
      cA.point(idA), t, c, cA.sceller(UN_JOUR, cA.envoyer(idA, utf8b("x"))), M.ouvrirTrame4(s, t[0]!), cB.recevoirTrame(5, cA.sceller(UN_JOUR, cA.envoyer(idA, utf8b("y")))[0]!),
    ];
    const octetsDe = (x: unknown): Uint8Array[] => (x instanceof Uint8Array ? [x] : typeof x === "object" && x !== null ? Object.values(x).flatMap(octetsDe) : []);
    const tous = sorties.flatMap(octetsDe);
    expect(tous.length).toBeGreaterThan(15);
    for (const o of tous) for (const k of cles) expect(Buffer.from(o).includes(Buffer.from(k))).toBe(false);
    // Aucune méthode du module ne rend les clés de la boîte.
    const noms = [wasm.Conversation, wasm.IdentiteCompte].flatMap((x) => Object.getOwnPropertyNames(x.prototype)).concat(Object.keys(wasm), Object.keys(M));
    expect(noms.filter((n) => /^k[A-Z]|cles$|^cles(?!Boite$|Salon$|DepuisMaitre$)/.test(n))).toEqual([]);
    s.fill(0);
    libere(cA, cB, idA, idB);
  });

  it("arguments hors domaine : argument_invalide", () => {
    const { idA, idB, cA, cB } = deux();
    const t = cA.sceller(UN_JOUR, cA.envoyer(idA, utf8b("x")))[0]!;
    for (const f of [
      () => cB.recevoirTrame(-1, t),
      () => cB.recevoirTrame(1.5, t),
      () => cB.recevoirTrame(2 ** 53, t),
      () => cA.sceller({ volatil: false, minuteur: 7 } as unknown as EnTete4, new Uint8Array(1)),
      () => cA.sceller({ volatil: "non", minuteur: 1 } as unknown as EnTete4, new Uint8Array(1)),
      () => cA.sceller(null as unknown as EnTete4, new Uint8Array(1)),
      () => M.clesBoite(new Uint8Array(31)),
      () => M.ouvrirTrame4(new Uint8Array(33), t),
      () => M.jetonLecture(new Uint8Array(32), new Uint8Array(31)),
      () => M.empreinteLecteur(new Uint8Array(33)),
      () => M.revenir({} as never, new Uint8Array(32), new Uint8Array(32), new Uint8Array(1)),
      () => M.revenir(idA, new Uint8Array(32), new Uint8Array(31), new Uint8Array(1)),
      () => cA.point({} as never),
      () => cA.mettreAJour({} as never),
      () => M.importerConversation("x" as unknown as Uint8Array),
    ])
      expect(erreur(f)).toBe("argument_invalide");
    libere(cA, cB, idA, idB);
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
    expect(cB.recevoir(cA.envoyer(idA, t.encode("bonjour")))).toEqual({ sorte: "message", donnees: t.encode("bonjour"), minuteur: null });
    expect(cA.recevoir(cB.envoyer(idB, t.encode("salut")))).toEqual({ sorte: "message", donnees: t.encode("salut"), minuteur: null });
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
    // `import type` : effacé à la compilation, rien n'est chargé.
    const statique = /\bimport\s+(?!type\b)[^"';]*\bfrom\s*["'][^"']*contacts\/|\bimport\s*["'][^"']*contacts\/|\bexport\s[^"';]*\bfrom\s*["'][^"']*contacts\//;
    const fichiers = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? fichiers(join(d, n)) : [join(d, n)]));
    const fautifs = fichiers(src)
      .filter((f) => /\.(ts|svelte|js)$/.test(f) && !/\.test\.ts$/.test(f) && !relative(src, f).startsWith("contacts/"))
      .filter((f) => statique.test(readFileSync(f, "utf8")));
    expect(fautifs).toEqual([]);
    expect(statique.test('import { x } from "../contacts/contacts";')).toBe(true);
    expect(statique.test('import "../contacts/moteur";')).toBe(true);
    expect(statique.test('import { type X, y } from "../contacts/moteur";')).toBe(true);
    expect(statique.test('export { x } from "../contacts/moteur";')).toBe(true);
    expect(statique.test('import type { X } from "../contacts/moteur";')).toBe(false);
    expect(statique.test('const c = await import("../contacts/contacts");')).toBe(false);
  });
});
