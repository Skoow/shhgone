// Moteur des contacts de la messagerie (étape 1 : identité du compte, demandes de contact,
// invitation QR ; conception messagerie 2026-12-14 §5, §6). Même module WebAssembly que le salon
// (engine/salon-wasm), chargé au premier appel de `chargerMoteurContacts()` et jamais avant :
// aucune page ne doit importer ce fichier à son ouverture (règle de rapidité du 14 décembre ;
// test « chargé à la demande » de moteur.test.ts). Mêmes gardes que salon/engine.ts : panique
// (`salon_casse`), poignée libérée, arguments contrôlés avant d'entrer dans le module.
//
// Contrat (engine/salon-wasm/src/lib.rs, engine/salon/src/demande.rs) :
// - octets en Uint8Array ; erreurs levées avec un code snake_case du moteur (`certificat_invalide`,
//   `demande_invalide`, `cle_demandes_invalide`, `cle_demandes_perimee`, `entree_invalide`, `invitation_invalide`,
//   `texte_invalide`, `lien_interdit`, `texte_trop_long`, `trop_grand`, `cle_jetons_invalide`,
//   `mls_invalide`, `non_membre`, `suite_refusee`, `commit_refuse`, `epoque_perdue`, `commit_en_cours`,
//   `entree_perdue`, `autre_appareil`, `etat_illisible`, `point_invalide`, `trame_corrompue`, `en_tete_invalide`) ou `argument_invalide`
//   (taille fausse, jour hors de 0 à 2^32 − 1, mauvais type : jamais tronqué ni arrondi) ;
// - SECRETS : la graine d'identité (32 octets, coffre privé, champ `identite`), le trousseau des
//   clés de demandes (champ `demandes`), `s_boite` (champ `boite`) et le secret du QR (champ `qr`)
//   entrent par copie, effacée dans le module ; seuls `identiteNouvelle().graine` et l'état du
//   trousseau en sortent : à ranger au coffre (la graine mise à zéro ensuite, `fill(0)`).
//   Rien n'est journalisé ;
// - transport (étape 2) : `S_conv` (`Conversation.sConv`) et l'export de l'identité vont au coffre
//   privé avec `ikAutre` ; les états exportés sont chiffrés sur l'appareil ; tous SECRETS, mis à
//   zéro après usage. La clé des trames et celle du point ne sortent jamais du module : on scelle
//   et on ouvre par la conversation (`sceller`, `recevoirTrame`) ; `clesBoite` ne rend que la
//   boîte et le jeton d'écriture. Un Commit va en trames de contrôle (minuteur 0, jamais
//   volatiles), un message applicatif jamais : sinon `en_tete_invalide` ;
// - jours : du serveur, jamais l'horloge de l'appareil ; `certifier`, `identiteCompte` : en-tête
//   `Date` ; `verifierDemande` : jour du dépôt rendu par le relevé. Seule exception, la clé de
//   demandes (trousseau, `verifierCleDemandes`, `scellerDemande`) : jour de l'appareil, car son
//   âge se juge sans croire le serveur, qui est justement celui qui la sert ;
// - une demande ouverte n'est PAS authentifiée : `verifierDemande` puis l'entrée dans la
//   conversation par le Welcome avec l'`ik` de la demande (`rejoindreConversation`) avant d'afficher quoi
//   que ce soit comme venant de ce compte ; entrée vide ou fausse : pseudo « non vérifié » ;
// - poignées `IdentiteCompte` (clé d'appareil privée, clés des KeyPackages) et `Conversation`
//   (état MLS) à libérer par `free()`.
// - clés de jetons de l'annuaire : `verifierCleJetons` (signature du serveur) avant tout usage ;
// - `verifierCleDemandes` et `messageDemande` ne servent encore qu'au rejeu des vecteurs communs
//   (moteur.test.ts).
import * as wasm from "../salon/pkg/shhdrop_salon_wasm.js";
import type { Demande, EnTete4, EntreeSignee, InvitationQr, Recu } from "../salon/pkg/shhdrop_salon_wasm.js";
import { moduleSalon, Poignee } from "../salon/engine";

export type { Demande, EnTete4, EntreeSignee, InvitationQr, Minuteur4, Recu } from "../salon/pkg/shhdrop_salon_wasm.js";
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

function enTete4(e: EnTete4): EnTete4 {
  if (typeof e !== "object" || e === null || typeof e.volatil !== "boolean") throw err("argument_invalide");
  nombre(e.minuteur);
  return e;
}

/** Poignée brute d'une identité, pour un appel déjà gardé : réservée à ce fichier. */
let brut: <T>(x: IdentiteCompte, f: (h: wasm.IdentiteCompte) => T) => T;

/** Identité MLS d'un appareil du compte (clé d'appareil certifiée par l'`IK`), dans le module. */
export class IdentiteCompte extends Poignee<wasm.IdentiteCompte> {
  static {
    brut = (x, f) => x.avec(f);
  }
  /** Certificat de la clé d'appareil (132 octets). */
  certificat(): Uint8Array {
    return this.avec((h) => h.certificat());
  }
  /** Identité d'appareil (SECRET : coffre privé, puis `fill(0)`). */
  exporter(): Uint8Array {
    return this.avec((h) => h.exporter());
  }
  /** Garde seulement les clés privées des KeyPackages `kps` (ceux publiés) ; octets faux : `mls_invalide`. */
  garderKeyPackages(kps: Uint8Array[]): void {
    for (const k of kps) octets(k);
    this.avec((h) => h.garderKeyPackages(kps));
  }
}

/** Conversation à deux (groupe MLS), dans le module. */
export class Conversation extends Poignee<wasm.Conversation> {
  /** `IK` de l'autre membre (32 octets). */
  ikAutre(): Uint8Array {
    return this.avec((h) => h.ikAutre());
  }
  /** `S_conv` (32 octets, SECRET : coffre privé, puis `fill(0)`). */
  sConv(): Uint8Array {
    return this.avec((h) => h.sConv());
  }
  /** Identifiant de la boîte (16 octets). */
  boite(): Uint8Array {
    return this.avec((h) => h.boite());
  }
  /** Jeton d'écriture (32 octets), montré au serveur seulement. */
  ecriture(): Uint8Array {
    return this.avec((h) => h.ecriture());
  }
  /** Notre jeton de lecture (32 octets). */
  lecture(): Uint8Array {
    return this.avec((h) => h.lecture());
  }
  /** Jeton de lecture de l'autre membre (32 octets). */
  lectureAutre(): Uint8Array {
    return this.avec((h) => h.lectureAutre());
  }
  epoque(): number {
    return this.avec((h) => h.epoque());
  }
  /** Commit de soi (octets MLS), en attente de son écho ; sinon `commit_en_cours`, `non_membre`. */
  mettreAJour(id: IdentiteCompte): Uint8Array {
    return brut(identite(id), (i) => this.avec((h) => h.mettreAJour(i)));
  }
  /** Trames (4 140 octets) d'un message MLS : contrôle, 1 à 16 d'un bloc ; sinon une. Refus : `en_tete_invalide`, `trop_grand`. */
  sceller(e: EnTete4, mls: Uint8Array): Uint8Array[] {
    enTete4(e);
    octets(mls);
    return this.avec((h) => h.sceller(e, mls));
  }
  /**
   * Trame reçue au rang `rang` (0 : volatile) : message de l'autre déchiffré, Commit appliqué, ou
   * ignoré ; refus : `trame_corrompue`, `en_tete_invalide`, proposition ou autre groupe
   * (`mls_invalide`), et ceux du Commit.
   */
  recevoirTrame(rang: number, trame: Uint8Array): Recu {
    nombre(rang);
    octets(trame);
    return this.avec((h) => h.recevoirTrame(rang, trame));
  }
  /** Point de reprise scellé (65 536 octets) ; sinon `commit_en_cours`, `non_membre`. */
  point(id: IdentiteCompte): Uint8Array {
    return brut(identite(id), (i) => this.avec((h) => h.point(i)));
  }
  /** État de la conversation (SECRET : chiffré sur l'appareil, puis `fill(0)`). */
  exporter(): Uint8Array {
    return this.avec((h) => h.exporter());
  }
  /** Message chiffré (octets MLS) ; `id` : l'identité de notre feuille, sinon `non_membre`. */
  envoyer(id: IdentiteCompte, donnees: Uint8Array): Uint8Array {
    octets(donnees);
    return brut(identite(id), (i) => this.avec((h) => h.envoyer(i, donnees)));
  }
}

function identite(x: unknown): IdentiteCompte {
  if (!(x instanceof IdentiteCompte)) throw err("argument_invalide");
  return x;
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
  /** Trousseau neuf des clés de demandes (état SECRET, au coffre privé) : une clé du jour `auj`, tirée de `alea` (32 octets au hasard). */
  trousseauNouveau(alea: Uint8Array, auj: number): Uint8Array;
  /** Trousseau au jour `auj` : anciennes clés de plus de 31 jours effacées, clé neuve de `alea` si la courante a 7 jours (`tourne`) ; à garder avant de publier. */
  trousseauTourner(etat: Uint8Array, alea: Uint8Array, auj: number): { etat: Uint8Array; tourne: boolean };
  /** Vrai si la clé courante n'a pas encore été acceptée par le serveur. */
  trousseauAPublier(etat: Uint8Array): boolean;
  /** Trousseau après l'acceptation de sa clé courante par le serveur, au jour `auj`. */
  trousseauPubliee(etat: Uint8Array, auj: number): Uint8Array;
  /** Clé de demandes courante (1 216 octets), son jour et son certificat (64 octets) par l'`IK` de la graine. */
  cleDemandes(etat: Uint8Array, graine: Uint8Array): { cle: Uint8Array; jour: number; cert: Uint8Array };
  /** Vérifie la clé de demandes d'un compte pour son `IK` au jour `auj`, sinon `cle_demandes_invalide` ou `cle_demandes_perimee`. */
  verifierCleDemandes(ik: Uint8Array, cleDemandes: Uint8Array, jourCle: number, sig: Uint8Array, auj: number): void;
  /** Message de demande nettoyé (une ligne, 200 graphèmes, sans lien), sinon l'erreur de la règle. */
  messageDemande(s: string): string;
  /** Demande scellée (16 384 octets) pour `ikB`, au jour `auj`, après vérification du certificat et de l'âge de sa clé. */
  scellerDemande(d: Demande, ikB: Uint8Array, cleB: Uint8Array, jourB: number, certB: Uint8Array, boiteB: Uint8Array, auj: number): Uint8Array;
  /** Demande ouverte par le trousseau (NON authentifiée) et son empreinte (demande rejouée), sinon `demande_invalide`. */
  ouvrirDemande(trousseau: Uint8Array, blob: Uint8Array, boite: Uint8Array): { demande: Demande; empreinte: Uint8Array };
  /** Entrée signée de la demande, pour son `ik`, du jour du dépôt − 2 à + 1, sinon `entree_invalide` (« non vérifié »). */
  verifierDemande(d: Demande, cleServeur: Uint8Array, jourDepot: number): EntreeSignee;
  /** Entrée d'annuaire signée par le serveur, sinon `entree_invalide`. */
  lireEntreeSignee(octets: Uint8Array, cleServeur: Uint8Array): EntreeSignee;
  /** Preuve QR (32 octets) de l'expéditeur `ik` ; `secret` : 16 octets du QR scanné. */
  preuveQr(secret: Uint8Array, ik: Uint8Array): Uint8Array;
  /** Jeton d'un QR affiché, tiré de son secret : le serveur ne connaît que lui. */
  jetonQr(secret: Uint8Array): Uint8Array;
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
  /** Conversation avec le titulaire de `kp`, certifié par `ikAttendue`, et son Welcome ; sinon `suite_refusee`, `certificat_invalide`, `mls_invalide`. */
  creerConversation(id: IdentiteCompte, kp: Uint8Array, ikAttendue: Uint8Array): { conversation: Conversation; welcome: Uint8Array };
  /** Conversation rejointe par le Welcome d'une demande, l'autre membre certifié par `ikAttendue` ; sinon `suite_refusee`, `certificat_invalide`, `mls_invalide`. */
  rejoindreConversation(id: IdentiteCompte, welcome: Uint8Array, ikAttendue: Uint8Array): Conversation;
  /** Clé de jetons (`sorte` : 1 recherche, 2 demande) signée par la clé de l'annuaire, sinon `cle_jetons_invalide`. */
  verifierCleJetons(cleServeur: Uint8Array, sorte: number, jour: number, spki: Uint8Array, sig: Uint8Array): void;
  /** Identité relue depuis son export, sinon `etat_illisible`. */
  importerIdentite(etat: Uint8Array): IdentiteCompte;
  /** Conversation relue depuis son export, sinon `etat_illisible`. */
  importerConversation(etat: Uint8Array): Conversation;
  /** Boîte (16 octets) et jeton d'écriture (32 octets) de `S_conv` (SECRET), sans aucune clé. */
  clesBoite(sConv: Uint8Array): { boite: Uint8Array; ecriture: Uint8Array };
  /** Retour par le point de reprise (identité gardée, `S_conv` et `ikAutre` du coffre) : conversation et commit à sceller en contrôle ; sinon `point_invalide`, `suite_refusee`, `non_membre`, `certificat_invalide`. */
  revenir(id: IdentiteCompte, sConv: Uint8Array, ikAutre: Uint8Array, point: Uint8Array): { conversation: Conversation; commit: Uint8Array };
};

function moteur(g: number, a: <T>(f: () => T) => T): MoteurContacts {
  return {
    identiteNouvelle: () => a(() => wasm.identiteNouvelle()),
    ikIdentite: (gr) => (octets(gr), a(() => wasm.ikIdentite(gr))),
    certifier: (gr, ap, j) => (octets(gr), octets(ap), nombre(j), a(() => wasm.certifier(gr, ap, j))),
    lireCertificat: (o) => (octets(o), a(() => wasm.lireCertificat(o))),
    codeSecurite: (x, y) => (octets(x), octets(y), a(() => wasm.codeSecurite(x, y))),
    trousseauNouveau: (al, j) => (octets(al), nombre(j), a(() => wasm.trousseauNouveau(al, j))),
    trousseauTourner: (e, al, j) => (octets(e), octets(al), nombre(j), a(() => wasm.trousseauTourner(e, al, j))),
    trousseauAPublier: (e) => (octets(e), a(() => wasm.trousseauAPublier(e))),
    trousseauPubliee: (e, j) => (octets(e), nombre(j), a(() => wasm.trousseauPubliee(e, j))),
    cleDemandes: (e, gr) => (octets(e), octets(gr), a(() => wasm.cleDemandes(e, gr))),
    verifierCleDemandes: (ik, c, jc, s, j) => (octets(ik), octets(c), nombre(jc), octets(s), nombre(j), a(() => wasm.verifierCleDemandes(ik, c, jc, s, j))),
    messageDemande: (s) => (texte(s), a(() => wasm.messageDemande(s))),
    scellerDemande: (d, ik, c, jc, s, bo, j) => (demande(d), octets(ik), octets(c), nombre(jc), octets(s), octets(bo), nombre(j), a(() => wasm.scellerDemande(d, ik, c, jc, s, bo, j))),
    ouvrirDemande: (e, b, bo) => (octets(e), octets(b), octets(bo), a(() => wasm.ouvrirDemande(e, b, bo))),
    verifierDemande: (d, k, j) => (demande(d), octets(k), nombre(j), a(() => wasm.verifierDemande(d, k, j))),
    lireEntreeSignee: (o, k) => (octets(o), octets(k), a(() => wasm.lireEntreeSignee(o, k))),
    jetonQr: (s) => (octets(s), a(() => wasm.jetonQr(s))),
    preuveQr: (s, ik) => (octets(s), octets(ik), a(() => wasm.preuveQr(s, ik))),
    verifierPreuveQr: (s, ik, p) => (octets(s), octets(ik), octets(p), a(() => wasm.verifierPreuveQr(s, ik, p))),
    boiteDemandes: (s) => (octets(s), a(() => wasm.boiteDemandes(s))),
    invitationQr: (gr, b, s) => (octets(gr), octets(b), octets(s), a(() => wasm.invitationQr(gr, b, s))),
    lireInvitationQr: (s) => (texte(s), a(() => wasm.lireInvitationQr(s))),
    identiteCompte: (gr, j) => (octets(gr), nombre(j), new IdentiteCompte(a(() => wasm.IdentiteCompte.nouvelle(gr, j)), g)),
    keyPackageCompte: (x) => brut(identite(x), (h) => wasm.keyPackageCompte(h)),
    keyPackageCompteOrdinaire: (x) => brut(identite(x), (h) => wasm.keyPackageCompteOrdinaire(h)),
    creerConversation: (x, kp, ik) => {
      octets(kp);
      octets(ik);
      const r = brut(identite(x), (h) => wasm.creerConversation(h, kp, ik));
      return { conversation: new Conversation(r.conversation, g), welcome: r.welcome };
    },
    rejoindreConversation: (x, w, ik) => (octets(w), octets(ik), new Conversation(brut(identite(x), (h) => wasm.rejoindreConversation(h, w, ik)), g)),
    verifierCleJetons: (k, so, j, spki, sig) => (octets(k), nombre(so), nombre(j), octets(spki), octets(sig), a(() => wasm.verifierCleJetons(k, so, j, spki, sig))),
    importerIdentite: (e) => (octets(e), new IdentiteCompte(a(() => wasm.IdentiteCompte.importer(e)), g)),
    importerConversation: (e) => (octets(e), new Conversation(a(() => wasm.Conversation.importer(e)), g)),
    clesBoite: (s) => (octets(s), a(() => wasm.clesBoite(s))),
    revenir: (x, s, ik, p) => {
      octets(s);
      octets(ik);
      octets(p);
      const r = brut(identite(x), (h) => wasm.revenir(h, s, ik, p));
      return { conversation: new Conversation(r.conversation, g), commit: r.commit };
    },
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
