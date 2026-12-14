// Moteur des contacts de la messagerie (étape 1 : identité du compte, demandes de contact,
// invitation QR ; conception messagerie 2026-12-14 §5, §6). Même module WebAssembly que le salon
// (engine/salon-wasm), chargé au premier appel de `chargerMoteurContacts()` et jamais avant :
// aucune page ne doit importer ce fichier à son ouverture (règle de rapidité du 14 décembre ;
// test « chargé à la demande » de moteur.test.ts). Mêmes gardes que salon/engine.ts : panique
// (`salon_casse`), poignée libérée, arguments contrôlés avant d'entrer dans le module.
//
// Contrat (engine/salon-wasm/src/lib.rs, engine/salon/src/demande.rs) :
// - octets en Uint8Array ; erreurs levées avec un code snake_case du moteur (`certificat_invalide`,
//   `demande_invalide`, `cle_demandes_invalide`, `entree_invalide`, `invitation_invalide`,
//   `texte_invalide`, `lien_interdit`, `texte_trop_long`, `trop_grand`) ou `argument_invalide`
//   (taille fausse, jour hors de 0 à 2^32 − 1, mauvais type : jamais tronqué ni arrondi) ;
// - SECRETS : la graine d'identité (32 octets, coffre privé, champ `identite`), `s_boite` (champ
//   `boite`) et le secret du QR (champ `qr`) entrent par copie, effacée dans le module ; seule
//   `identiteNouvelle().graine` en sort : à ranger au coffre puis à mettre à zéro (`fill(0)`).
//   Rien n'est journalisé ;
// - jours (`certifier`, `identiteCompte`) : jour du serveur (en-tête `Date`), jamais l'horloge
//   de l'appareil ;
// - une demande ouverte n'est PAS authentifiée : `verifierDemande` puis l'entrée dans la
//   conversation par le Welcome avec l'`ik` de la demande (étape suivante) avant d'afficher quoi
//   que ce soit comme venant de ce compte ; entrée vide ou fausse : pseudo « non vérifié » ;
// - poignée `IdentiteCompte` (clé d'appareil privée, clés des KeyPackages) à libérer par `free()`.
import * as wasm from "../salon/pkg/shhdrop_salon_wasm.js";
import type { Demande, EntreeSignee, InvitationQr } from "../salon/pkg/shhdrop_salon_wasm.js";
import { moduleSalon, Poignee } from "../salon/engine";

export type { Demande, EntreeSignee, InvitationQr } from "../salon/pkg/shhdrop_salon_wasm.js";
export type CertificatLu = { ik: Uint8Array; appareil: Uint8Array; jour: number };

const err = (m: string) => new Error(m);

function octets(x: unknown): Uint8Array {
  if (!(x instanceof Uint8Array)) throw err("argument_invalide");
  return x;
}

function texte(x: unknown): string {
  if (typeof x !== "string") throw err("argument_invalide");
  return x;
}

function nombre(x: unknown): number {
  if (typeof x !== "number") throw err("argument_invalide");
  return x;
}

function demande(d: Demande): Demande {
  if (typeof d !== "object" || d === null) throw err("argument_invalide");
  octets(d.ik);
  octets(d.entreeSignee);
  octets(d.welcome);
  texte(d.message);
  if (d.preuveQr !== null && d.preuveQr !== undefined) octets(d.preuveQr);
  return d;
}

/** Identité MLS d'un appareil du compte (clé d'appareil certifiée par l'`IK`), dans le module. */
export class IdentiteCompte extends Poignee<wasm.IdentiteCompte> {
  /** Certificat de la clé d'appareil (132 octets). */
  certificat(): Uint8Array {
    return this.avec((h) => h.certificat());
  }
  /** Interne : la poignée brute, pour un appel déjà gardé. */
  brut<T>(f: (h: wasm.IdentiteCompte) => T): T {
    return this.avec(f);
  }
}

export type MoteurContacts = {
  /** Identité neuve : graine (32 octets, SECRET : au coffre privé, puis `fill(0)`) et `ik`. */
  identiteNouvelle(): { graine: Uint8Array; ik: Uint8Array };
  /** `IK` (32 octets) de la graine. */
  ikIdentite(graine: Uint8Array): Uint8Array;
  /** Certificat (132 octets) de la clé d'appareil (32 octets) pour le jour du serveur. */
  certifier(graine: Uint8Array, appareil: Uint8Array, jour: number): Uint8Array;
  /** Certificat lu et vérifié, sinon `certificat_invalide`. */
  lireCertificat(octets: Uint8Array): CertificatLu;
  /** Code de sécurité (60 chiffres), le même des deux côtés. */
  codeSecurite(ikA: Uint8Array, ikB: Uint8Array): string;
  /** Clé publique de demandes (1 216 octets). */
  cleDemandesPublique(graine: Uint8Array): Uint8Array;
  /** Certificat de la clé de demandes (64 octets), signé par l'`IK`. */
  certifierCleDemandes(graine: Uint8Array): Uint8Array;
  /** Vérifie la clé de demandes d'un compte pour son `IK`, sinon `cle_demandes_invalide`. */
  verifierCleDemandes(ik: Uint8Array, cleDemandes: Uint8Array, sig: Uint8Array): void;
  /** Message de demande nettoyé (une ligne, 200 graphèmes, sans lien), sinon l'erreur de la règle. */
  messageDemande(s: string): string;
  /** Demande scellée (16 384 octets) pour `ikB`, après vérification du certificat de sa clé. */
  scellerDemande(d: Demande, ikB: Uint8Array, cleB: Uint8Array, certB: Uint8Array): Uint8Array;
  /** Demande ouverte (NON authentifiée) et son empreinte (demande rejouée), sinon `demande_invalide`. */
  ouvrirDemande(graine: Uint8Array, blob: Uint8Array): { demande: Demande; empreinte: Uint8Array };
  /** Entrée signée de la demande, pour son `ik`, sinon `entree_invalide` (« non vérifié »). */
  verifierDemande(d: Demande, cleServeur: Uint8Array): EntreeSignee;
  /** Entrée d'annuaire signée par le serveur, sinon `entree_invalide`. */
  lireEntreeSignee(octets: Uint8Array, cleServeur: Uint8Array): EntreeSignee;
  /** Preuve QR (32 octets) de l'expéditeur `ik` ; `secret` : 16 octets du QR scanné. */
  preuveQr(secret: Uint8Array, ik: Uint8Array): Uint8Array;
  /** Vrai si `preuve` est la preuve QR de `ik` pour notre `secret` (temps constant). */
  verifierPreuveQr(secret: Uint8Array, ik: Uint8Array, preuve: Uint8Array): boolean;
  /** Boîte de demandes (16 octets) de `s_boite` (32 octets, SECRET). */
  boiteDemandes(sBoite: Uint8Array): Uint8Array;
  /** Invitation QR (« shg1: », 91 caractères) : boîte (16 octets), secret à usage unique (16 octets, SECRET). */
  invitationQr(graine: Uint8Array, boite: Uint8Array, secret: Uint8Array): string;
  /** Invitation QR lue, sinon `invitation_invalide`. */
  lireInvitationQr(s: string): InvitationQr;
  /** Nouvelle clé d'appareil certifiée pour le jour du serveur. */
  identiteCompte(graine: Uint8Array, jour: number): IdentiteCompte;
  /** KeyPackage de dernier recours de l'identité d'appareil (octets MLS), à publier. */
  keyPackageCompte(id: IdentiteCompte): Uint8Array;
  /** KeyPackage ordinaire (à usage unique) de l'identité d'appareil (octets MLS), publié avec celui de dernier recours. */
  keyPackageCompteOrdinaire(id: IdentiteCompte): Uint8Array;
};

function moteur(g: number, a: <T>(f: () => T) => T): MoteurContacts {
  const id = (x: unknown): IdentiteCompte => {
    if (!(x instanceof IdentiteCompte)) throw err("argument_invalide");
    return x;
  };
  return {
    identiteNouvelle: () => a(() => wasm.identiteNouvelle()),
    ikIdentite: (gr) => (octets(gr), a(() => wasm.ikIdentite(gr))),
    certifier: (gr, ap, j) => (octets(gr), octets(ap), nombre(j), a(() => wasm.certifier(gr, ap, j))),
    lireCertificat: (o) => (octets(o), a(() => wasm.lireCertificat(o))),
    codeSecurite: (x, y) => (octets(x), octets(y), a(() => wasm.codeSecurite(x, y))),
    cleDemandesPublique: (gr) => (octets(gr), a(() => wasm.cleDemandesPublique(gr))),
    certifierCleDemandes: (gr) => (octets(gr), a(() => wasm.certifierCleDemandes(gr))),
    verifierCleDemandes: (ik, c, s) => (octets(ik), octets(c), octets(s), a(() => wasm.verifierCleDemandes(ik, c, s))),
    messageDemande: (s) => (texte(s), a(() => wasm.messageDemande(s))),
    scellerDemande: (d, ik, c, s) => (demande(d), octets(ik), octets(c), octets(s), a(() => wasm.scellerDemande(d, ik, c, s))),
    ouvrirDemande: (gr, b) => (octets(gr), octets(b), a(() => wasm.ouvrirDemande(gr, b))),
    verifierDemande: (d, k) => (demande(d), octets(k), a(() => wasm.verifierDemande(d, k))),
    lireEntreeSignee: (o, k) => (octets(o), octets(k), a(() => wasm.lireEntreeSignee(o, k))),
    preuveQr: (s, ik) => (octets(s), octets(ik), a(() => wasm.preuveQr(s, ik))),
    verifierPreuveQr: (s, ik, p) => (octets(s), octets(ik), octets(p), a(() => wasm.verifierPreuveQr(s, ik, p))),
    boiteDemandes: (s) => (octets(s), a(() => wasm.boiteDemandes(s))),
    invitationQr: (gr, b, s) => (octets(gr), octets(b), octets(s), a(() => wasm.invitationQr(gr, b, s))),
    lireInvitationQr: (s) => (texte(s), a(() => wasm.lireInvitationQr(s))),
    identiteCompte: (gr, j) => (octets(gr), nombre(j), new IdentiteCompte(a(() => wasm.IdentiteCompte.nouvelle(gr, j)), g)),
    keyPackageCompte: (x) => id(x).brut((h) => wasm.keyPackageCompte(h)),
    keyPackageCompteOrdinaire: (x) => id(x).brut((h) => wasm.keyPackageCompteOrdinaire(h)),
  };
}

/**
 * Le moteur des contacts : charge le module du salon au premier appel (un échec réseau laisse
 * réessayer). Après une panique, rend un moteur neuf ; l'ancien et ses poignées lèvent
 * `salon_casse`.
 */
export async function chargerMoteurContacts(): Promise<MoteurContacts> {
  const { g, a } = await moduleSalon();
  return moteur(g, a);
}
