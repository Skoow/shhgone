// Contacts de la messagerie, étape 1 (conception messagerie 2026-12-14 §5, §6, §9 bis ; plan,
// tâche 8) : inscription à l'annuaire, recherche, QR, envoi et relève des demandes, décisions.
// Chargé à la demande (import() d'un écran, jamais au chargement d'une page).
//
// Recherche (lot du 16 décembre, décision 15) : un jeton de recherche ouvre une fenêtre de 2 min
// (60 suggestions, 10 recherches), partagée par la frappe ; échue ou épuisée, la
// requête suivante en ouvre une autre, sans erreur. La fiche de recherche ne porte pas de
// KeyPackage : il est pris à l'envoi, par la boîte de la fiche, contre un jeton de demande
// (décision 16) ; celle d'un QR le porte déjà. Une demande coûte ainsi 3 jetons de demande.
//
// Authentification (ordre imposé) :
// - envoi : `ik` du QR, ou de la fiche de recherche, comparée à celle que rend le serveur avec le
//   KeyPackage, puis creerConversation (KeyPackage certifié par cette `ik`), puis scellerDemande
//   (qui vérifie `cert_cle` et l'âge de la clé, au jour de l'appareil) ;
// - réception : ouvrirDemande, verifierDemande au jour du dépôt rendu par le relevé (entrée vide,
//   fausse ou de plus de 2 jours au dépôt : pseudo null, « non vérifié », la demande reste), puis
//   rejoindreConversation avec l'`ik` de la demande ; rien n'est rendu avant. L'expéditeur réécrit
//   son entrée avant l'envoi si elle est d'un jour passé (entreeDuJour) ;
// - le coffre est écrit avant l'accusé de relève (ack) ; un ack perdu laisse le dépôt, reconnu à la
//   relève suivante (empreinte vue, ou `ik` déjà contact, refusée ou bloquée).
// Clé de demandes tournante (24 décembre 2026) : le trousseau (clé courante et anciennes gardées
// 31 jours) vit au coffre privé (`demandes`) ; à chaque écriture de l'entrée il est tourné au jour
// de l'appareil, gardé au coffre AVANT la publication de la clé neuve, puis marqué publié.
// Secrets : la graine d'identité, le trousseau et le secret du QR ne quittent jamais l'appareil ; `s_boite` part
// seulement vers le serveur, comme preuve de propriété de la boîte (PUT /entry, relevé, effacement).
// Ils ne vivent que dans le coffre privé (et, le temps d'un appel, dans le moteur) ; rien n'est
// journalisé.
// Une demande en cours par contact : une seconde vers la même `ik` est refusée (`deja_demande`), et
// la relève ne garde que la plus récente demande authentifiée de chaque `ik`.
// État de l'appareil (messagerie/etat.ts, chiffré dans la base du compte) : l'identité d'appareil
// (clés privées des KeyPackages publiés), gardée avec ses KeyPackages AVANT leur publication et
// relue à la page suivante (aucun KeyPackage neuf : un Welcome fait avant un rechargement s'ouvre
// après), et les empreintes des demandes tranchées (écrites avant l'accusé). Quand plus aucune
// demande n'attend de décision, l'identité gardée est réécrite (clés des KeyPackages consommés
// effacées) et, après 10 décisions, 20 KeyPackages neufs sont publiés ; l'identité garde les clés
// de ce lot et du précédent (`publies`), celles des plus anciens sont effacées (en mémoire après
// l'écriture de l'état).
// Identité d'appareil au coffre privé (`appareil`), exportée avant ses KeyPackages : base perdue ou
// nouvel appareil, la même clé d'appareil revient, et avec elle les conversations (messagerie/
// conversations.ts, par le point de reprise). Deux appareils du même compte la partagent donc ;
// les tenir ouverts ensemble n'est pas pris en charge (plan B).
// Conversations : messagerie/conversations.ts, ouverte avec l'identité (inscrireAnnuaire).
// Limites (docs/suivi/2026-12-14-liste-a-faire.md, §3) :
// - en mémoire seulement : les jetons et les empreintes des demandes montrées mais pas encore
//   tranchées (montrées de nouveau à la page suivante). Un Welcome fait pour les KeyPackages d'un
//   autre appareil ne s'ouvre pas ici : le dépôt est laissé le jour du dépôt et le lendemain (l'autre
//   appareil peut encore l'ouvrir), puis acquitté ;
// - jetons émis juste avant d'être dépensés (remplir).
// L'identité reste une graine du coffre passée au moteur à chaque appel (copie effacée dans le
// module) : une poignée ne l'effacerait pas plus tôt, le coffre ouvert la garde en JavaScript.
import type { Net } from "../account/api";
import type { Coffre, CoffrePrive } from "../account/vaults";
import { egal, hex } from "../engine/pure";
import { avecConversation, ouvrirConversations, type Deps as DepsMessagerie, type Messagerie } from "../messagerie/conversations";
import type { Etat } from "../messagerie/etat";
import { jetonFinaliser, jetonPreparer } from "../paiement/moteur";
import { loadSalonEngine } from "../salon/engine";
import * as api from "./api";
import { chargerMoteurContacts, type Conversation, type Demande, type IdentiteCompte, type MoteurContacts } from "./moteur";
import { decider } from "./regles";

type Bytes = Uint8Array<ArrayBuffer>;
export type { Fiche, Niveau } from "./api";
/**
 * Fiche d'une recherche (`pseudo` : celui cherché, que l'annuaire a reconnu) ou d'un QR (`secretQr` :
 * QR scanné, preuve jointe à la demande ; un QR ne porte pas de pseudo ; `kp` : pris au scan).
 */
export type Resultat = api.Fiche & { kp?: Uint8Array; pseudo?: string; secretQr?: Uint8Array };
/** Demande reçue, authentifiée ; `pseudo` null : « non vérifié » ; `qr` : preuve d'un QR en cours. */
export type DemandeRecue = { n: number; ik: Uint8Array; sorte: "nouvelle" | "seconde"; pseudo: string | null; message: string; qr: boolean };

export type Deps = {
  net: Net;
  /** En-tête de session (account/api.ts, enteteSession). */
  session: Readonly<Record<string, string>>;
  coffre: Coffre<CoffrePrive>;
  /** Pseudo affiché du compte (coffre de profil). */
  pseudo: () => string;
  /** État de la messagerie de cet appareil (ouvert par l'appelant, qui le ferme après `fermer()`). */
  etat: Etat;
  /** Message reçu dans une conversation (messagerie/conversations.ts). */
  recu?: DepsMessagerie["recu"];
  /** Message d'appel reçu d'un contact (messagerie/appels.ts). */
  appel?: DepsMessagerie["appel"];
};

const SORTE = { recherche: 1, demande: 2 } as const;
/** Jetons demandés à la fois (100 de recherche et 150 de demande par jour). */
const LOT = { recherche: 5, demande: 3 } as const;
/** KeyPackages publiés : 1 de dernier recours (rang 0) et 19 ordinaires (20 au plus). */
const KP_ORDINAIRES = 19;
/** Décisions (Welcomes ouverts et tranchés) après lesquelles les KeyPackages sont refaits et republiés. */
const KP_RENOUVELER = 10;
/** Attente après la frappe avant une suggestion (une rafale = une requête). */
const ATTENTE_MS = 300;
/** Début de pseudo sous la forme canonique du serveur (annuaire.debutCanonique). */
const DEBUT = /^[a-hj-ln-z2-9]{3,48}$/;

const unhex = (s: string) => new Uint8Array(s.match(/../g)!.map((x) => parseInt(x, 16)));
const tirer = (n: number) => crypto.getRandomValues(new Uint8Array(n));
/** Jour de l'appareil (jours depuis 1970, UTC) : âge des clés de demandes, jugé sans le serveur. */
const aujourdhui = () => Math.floor(Date.now() / 86_400_000);
/** Refus attendu du moteur (`codes`) ; toute autre erreur (panique, poignée libérée) est relancée. */
function refus(e: unknown, ...codes: string[]): void {
  if (!(e instanceof Error && codes.includes(e.message))) throw e;
}

type Attente = { recue: DemandeRecue; conversation: Conversation; preuve: Uint8Array | null; empreinte: string; /** La nôtre lui est déjà partie, la sienne gagne : acceptée sans geste. */ croisee: boolean; enCours?: boolean };

/** Contact `k` (hex) écrit, retiré des refus. */
function avecContact(p: CoffrePrive, k: string, pseudo: string, verifie: boolean, depuis: number): CoffrePrive {
  return { ...p, contacts: [...(p.contacts ?? []).filter((c) => c.ik !== k), { ik: k, pseudo, verifie, depuis }], refuses: p.refuses?.filter((i) => i !== k) };
}

export type Contacts = Awaited<ReturnType<typeof ouvrirContacts>>;

export async function ouvrirContacts(d: Deps) {
  const M: MoteurContacts = await chargerMoteurContacts();
  let id: IdentiteCompte | undefined;
  let chargement: Promise<IdentiteCompte> | undefined;
  let cle: Promise<Bytes> | undefined;
  let messagerie: Messagerie | undefined;
  let ouverture: Promise<Messagerie> | undefined;
  let fermee = false;
  /** Dernier jour du serveur connu (`depuis` d'un contact). */
  let jour = 0;
  let frappe = 0;
  const jetons: Record<api.Sorte, Bytes[]> = { recherche: [], demande: [] };
  const vues = new Set(d.etat.appareil.vues);
  /** Dépôts au Welcome refusé (KeyPackage d'une autre page ou d'un autre appareil) : laissés à la purge. */
  const laisses = new Set<number>();
  const attente = new Map<number, Attente>();
  /** Remplissage en cours de chaque sorte de jetons (partagé par les dépenses simultanées). */
  const remplissage: Partial<Record<api.Sorte, Promise<void>>> = {};
  /** IK des demandes en cours d'envoi (réservées avant la première attente). */
  const envois = new Set<string>();
  /** QR en cours de pose : un second appui rend le même. */
  let affichage: Promise<string> | undefined;
  /** Fenêtre de recherche en cours, partagée par la frappe. */
  let fenetre: Promise<Bytes> | undefined;

  const cleServeur = () =>
    (cle ??= api.cleAnnuaire(d.net).catch((e: unknown) => {
      cle = undefined;
      throw e;
    }));

  function secret(k: "identite" | "boite" | "qr" | "demandes"): Uint8Array {
    const v = d.coffre.valeur[k];
    if (v === undefined) throw new Error("identite_absente");
    return unhex(v);
  }

  function monIk(): Uint8Array {
    const g = secret("identite");
    try {
      return M.ikIdentite(g);
    } finally {
      g.fill(0);
    }
  }

  /** Fermés pendant une attente (« Se déconnecter ») : ce qui vient d'être ouvert est fermé aussi. */
  function verifierOuverte(): void {
    if (!fermee) return;
    fonctions.fermer();
    throw new Error("ferme");
  }

  function moi(): IdentiteCompte {
    if (id === undefined) throw new Error("identite_absente");
    return id;
  }

  function conversations(): Messagerie {
    if (messagerie === undefined) throw new Error("identite_absente");
    return messagerie;
  }

  function nouveauxKps(x: IdentiteCompte): Uint8Array[] {
    const kps = [M.keyPackageCompte(x)];
    for (let i = 0; i < KP_ORDINAIRES; i++) kps.push(M.keyPackageCompteOrdinaire(x));
    return kps;
  }

  /**
   * Lot de jetons d'une sorte, sous la clé du jour du serveur signée par la clé de l'annuaire.
   * Limite (étape 2) : émis juste avant la dépense, le serveur peut relier une recherche au compte
   * par l'heure.
   */
  async function remplir(s: api.Sorte): Promise<void> {
    const [k, { emetteur, cles }] = await Promise.all([cleServeur(), api.clesJetons(d.net)]);
    // Émetteur épinglé à l'hôte du site (comme les jetons des offres, paiement/api.ts).
    if (emetteur !== new URL(d.net.origin).hostname) throw new Error("reponse_invalide");
    const auj = Math.min(...cles.map((c) => c.jour));
    const c = cles.find((x) => x.sorte === s && x.jour === auj);
    if (c === undefined) throw new Error("reponse_invalide");
    M.verifierCleJetons(k, SORTE[s], c.jour, c.spki, c.sig);
    const demandes = await Promise.all(Array.from({ length: LOT[s] }, () => jetonPreparer(c.spki, emetteur)));
    try {
      const req = { recherche: [] as Bytes[], demande: [] as Bytes[] };
      req[s] = demandes.map((x) => x.requete);
      const rep = await api.emettreJetons(d.net, d.session, req);
      for (let i = 0; i < demandes.length; i++) jetons[s].push(await jetonFinaliser(c.spki, emetteur, demandes[i]!.etat, rep[s][i]!));
    } finally {
      for (const x of demandes) x.etat.fill(0);
    }
  }

  /** `f` avec un jeton de la sorte `s` ; jeton refusé (périmé à minuit) : la réserve est jetée, `essais` autres essais. */
  async function depenser<T>(s: api.Sorte, f: (j: Bytes) => Promise<T>, essais = 1): Promise<T> {
    while (jetons[s].length === 0)
      await (remplissage[s] ??= remplir(s).finally(() => {
        remplissage[s] = undefined;
      }));
    try {
      return await f(jetons[s].shift()!);
    } catch (e) {
      // Refus « jeton » d’une route HTTP (CompteError) ou du transport des boîtes.
      if (!(e instanceof Error && e.message === "jeton")) throw e;
      jetons[s].length = 0;
      if (essais === 0) throw e;
      return depenser(s, f, essais - 1);
    }
  }

  /** `f` dans la fenêtre de recherche ; échue ou épuisée (`fenetre`) : une autre, une seule fois. */
  async function dansFenetre<T>(f: (id: Bytes) => Promise<T>): Promise<T> {
    for (let essai = 0; ; essai++) {
      const p = (fenetre ??= depenser("recherche", (j) => api.ouvrirFenetre(d.net, j)));
      try {
        return await f(await p);
      } catch (e) {
        if (fenetre === p) fenetre = undefined;
        if (essai > 0 || !(e instanceof Error && e.message === "fenetre")) throw e;
      }
    }
  }

  /** KeyPackage du compte de `f` : celui du QR, sinon pris par sa boîte (un jeton de demande), même `ik` exigée. */
  async function keyPackage(f: Resultat): Promise<Uint8Array> {
    if (f.kp !== undefined) return f.kp;
    const x = await depenser("demande", (j) => api.cleParBoite(d.net, f.boite, { pseudo: f.pseudo ?? "" }, j));
    if (x === null) throw new Error("absent");
    if (!egal(x.ik, f.ik)) throw new Error("ik_differente");
    return x.kp;
  }

  /**
   * Décision sur la demande `n` (une seule à la fois) : coffre écrit (`patch`), empreinte gardée
   * sur l'appareil (une copie du dépôt relevée plus tard est jetée), puis retirée de l'attente ;
   * l'appelant envoie ensuite l'accusé. Pendant les écritures, elle reste en attente (jamais
   * relevée de nouveau ni acquittée) ; si une écriture échoue, rien n'est acquitté.
   */
  async function trancher(n: number, patch: (x: Attente, ik: string) => (p: CoffrePrive) => CoffrePrive): Promise<Attente> {
    const x = attente.get(n);
    if (x === undefined || x.enCours) throw new Error("demande_inconnue");
    x.enCours = true;
    let gardes: Uint8Array[] | null = null;
    try {
      const k = hex(x.recue.ik);
      const f = patch(x, k);
      await d.coffre.ecrire((p) => f({ ...p, scannes: p.scannes?.filter((i) => i !== k) }));
      await d.etat.ecrireAppareil((a) => {
        const b = { ...a, vues: [...a.vues, x.empreinte], decisions: a.decisions + 1 };
        // Lu au moment de l'écriture : un Welcome ouvert par une relève est déjà dans `attente`
        // (ouverture et mise en attente sans attente entre elles, releverDemandes).
        if ([...attente.keys()].some((k) => k !== n)) return b;
        // Plus aucune demande en attente : l'identité gardée perd les clés des KeyPackages consommés ;
        // au renouvellement, celles des lots d'avant le dernier publié (une demande faite sur
        // celui-ci, déjà en route, s'ouvre encore).
        if (b.decisions < KP_RENOUVELER) return { ...b, identite: moi().exporter() };
        const neufs = nouveauxKps(moi());
        gardes = [...neufs, ...b.publies];
        const t = M.importerIdentite(moi().exporter());
        try {
          t.garderKeyPackages(gardes);
          return { ...b, identite: t.exporter(), kps: neufs, publies: neufs, decisions: 0 };
        } finally {
          t.free();
        }
      });
    } finally {
      x.enCours = false;
    }
    attente.delete(n);
    if (gardes === null) return x;
    moi().garderKeyPackages(gardes);
    // Publication perdue : refaite à la page suivante (KeyPackages gardés).
    await publierGardes().catch(() => undefined);
    return x;
  }

  /**
   * verifierDemande au jour du dépôt `j` (échec : pseudo null, « non vérifié »), puis
   * rejoindreConversation avec l'`ik` de la demande ; null : Welcome refusé (autre compte,
   * KeyPackage inconnu ou déjà servi).
   */
  function authentifier(nous: IdentiteCompte, dem: Demande, k: Uint8Array, j: number): { pseudo: string | null; conversation: Conversation } | null {
    let pseudo: string | null = null;
    try {
      pseudo = M.verifierDemande(dem, k, j).pseudo;
    } catch (e) {
      refus(e, "entree_invalide");
    }
    try {
      return { pseudo, conversation: M.rejoindreConversation(nous, dem.welcome, dem.ik) };
    } catch (e) {
      refus(e, "mls_invalide", "certificat_invalide");
      return null;
    }
  }

  /** Identité exportée `e`, si elle est celle de la graine `g` ; sinon null. */
  function importer(e: Uint8Array, g: Uint8Array): IdentiteCompte | null {
    try {
      const x = M.importerIdentite(e);
      if (egal(M.lireCertificat(x.certificat()).ik, M.ikIdentite(g))) return x;
      x.free();
    } catch (er) {
      refus(er, "etat_illisible");
    }
    return null;
  }

  /**
   * Identité d'appareil gardée pour cette graine ; sinon celle du coffre (base perdue, nouvel
   * appareil) ; sinon neuve, au coffre avant ses KeyPackages. Dans les deux derniers cas, gardée
   * avec 20 KeyPackages neufs (clés privées comprises) avant leur publication (`publierGardes`).
   */
  async function identite(g: Uint8Array, j: number): Promise<IdentiteCompte> {
    const e = d.etat.appareil.identite;
    const gardee = e === null ? null : importer(e, g);
    if (gardee) return gardee;
    const c = d.coffre.valeur.appareil;
    let x = c === undefined ? null : importer(unhex(c), g);
    try {
      if (x === null) {
        x = M.identiteCompte(g, j);
        const nue = hex(x.exporter());
        await d.coffre.ecrire((p) => ({ ...p, appareil: nue }));
      }
      const kps = nouveauxKps(x);
      const exporte = x.exporter();
      await d.etat.ecrireAppareil((a) => ({ ...a, identite: exporte, kps, publies: kps, decisions: 0 }));
      return x;
    } catch (er) {
      x?.free();
      throw er;
    }
  }

  /** KeyPackages gardés pas encore publiés (page fermée ou requête perdue avant) : publiés, puis oubliés. */
  async function publierGardes(): Promise<void> {
    const { kps } = d.etat.appareil;
    if (kps.length === 0) return;
    await api.poserKeyPackages(d.net, d.session, kps, 0);
    await d.etat.ecrireAppareil((a) => ({ ...a, kps: [] }));
  }

  /**
   * Trousseau du coffre tourné au jour `auj` de l'appareil (neuf s'il manque), gardé avant toute
   * publication ; changé entre-temps par un autre onglet : le sien.
   */
  async function trousseauDuJour(auj: number): Promise<string> {
    const c = d.coffre.valeur.demandes;
    const t = hex(c === undefined ? M.trousseauNouveau(tirer(32), auj) : M.trousseauTourner(unhex(c), tirer(32), auj).etat);
    if (t === c) return t;
    return (await d.coffre.ecrire((p) => (p.demandes === c ? { ...p, demandes: t } : p))).demandes!;
  }

  /** Entrée du compte écrite et vérifiée, gardée au coffre ; rend l'entrée et le jour du serveur. */
  async function ecrireEntree(g: Uint8Array, niveau: api.Niveau): Promise<{ entree: Uint8Array; jour: number }> {
    const ik = M.ikIdentite(g);
    const pseudo = d.pseudo();
    const auj = aujourdhui();
    const t = await trousseauDuJour(auj);
    const k = M.cleDemandes(unhex(t), g);
    const s = secret("boite");
    try {
      const r = await api.ecrireEntree(d.net, d.session, { pseudo, ik, cleDemandes: k.cle, jourCle: k.jour, certCle: k.cert, sBoite: s, niveau });
      const e = M.lireEntreeSignee(r.entree, await cleServeur());
      if (!egal(e.ik, ik) || e.pseudo !== pseudo) throw new Error("reponse_invalide");
      // Clé acceptée : notée publiée (ses anciennes seront effacées 31 jours plus tard), avec l'entrée.
      const publie = M.trousseauAPublier(unhex(t)) ? hex(M.trousseauPubliee(unhex(t), auj)) : t;
      if (publie !== t || d.coffre.valeur.entree !== hex(r.entree))
        await d.coffre.ecrire((x) => ({ ...x, entree: hex(r.entree), demandes: x.demandes === t ? publie : x.demandes }));
      jour = Math.max(jour, r.jour);
      return r;
    } finally {
      s.fill(0);
    }
  }

  /**
   * Entrée à joindre à une demande : celle du coffre si elle est lisible et au moins du jour du
   * serveur `j`, sinon réécrite (une entrée vieillie au dépôt serait jugée « non vérifié »).
   */
  async function entreeDuJour(j: number): Promise<Uint8Array> {
    // Relu : un autre onglet a pu changer niveau ou entrée depuis.
    const { entree: e, niveau } = await d.coffre.relire();
    if (e !== undefined) {
      try {
        if (M.lireEntreeSignee(unhex(e), await cleServeur()).jour >= j) return unhex(e);
      } catch (x) {
        refus(x, "entree_invalide");
      }
    }
    if (niveau === undefined) throw new Error("identite_absente");
    const g = secret("identite");
    try {
      return (await ecrireEntree(g, niveau)).entree;
    } finally {
      g.fill(0);
    }
  }

  /** Accusé de relève des dépôts `ns` d'une décision (coffre déjà écrit). */
  async function acquitter(ns: number[]): Promise<void> {
    const s = secret("boite");
    try {
      await api.acquitter(d.net, M.boiteDemandes(s), s, ns);
    } finally {
      s.fill(0);
    }
  }

  /** Jeton posé au serveur, puis secret au coffre : une pose en échec laisse l'ancien QR valable. */
  async function nouveauQr(): Promise<string> {
    const g = secret("identite");
    const s = secret("boite");
    try {
      const neuf = tirer(16);
      const boite = M.boiteDemandes(s);
      await api.poserQr(d.net, boite, s, M.jetonQr(neuf));
      await d.coffre.ecrire((p) => ({ ...p, qr: hex(neuf) }));
      return M.invitationQr(g, boite, neuf);
    } finally {
      g.fill(0);
      s.fill(0);
    }
  }

  /**
   * QR à usage unique (D42-214) : la première demande qui prouve avoir scanné celui du coffre l'use ;
   * il est remplacé avant que rien ne soit montré, et la preuve jugée gardée jusqu'à la décision.
   */
  async function remplacerQr(): Promise<void> {
    const qr = d.coffre.valeur.qr;
    const deja = d.coffre.valeur.scannes ?? [];
    const x = [...attente.values()].find((x) => x.preuve !== null && qr !== undefined && !deja.includes(hex(x.recue.ik)) && M.verifierPreuveQr(unhex(qr), x.recue.ik, x.preuve));
    if (x !== undefined) {
      const k = hex(x.recue.ik);
      const neuf = hex(tirer(16));
      await d.coffre.ecrire((p) => (p.qr === qr ? { ...p, qr: neuf, scannes: [...(p.scannes ?? []).filter((i) => i !== k), k] } : p));
    }
    for (const x of attente.values()) x.recue.qr ||= d.coffre.valeur.scannes?.includes(hex(x.recue.ik)) ?? false;
  }

  const fonctions = {
    /**
     * Entrée d'annuaire du compte (`niveau`), identité créée
     * si elle manque ; identité et niveau écrits au coffre d'abord (ils servent ensuite à
     * toute réécriture de l'entrée). Identité d'appareil relue de l'état, sinon neuve (son
     * certificat porte le jour du serveur, en-tête `Date` de la réponse) ; KeyPackages publiés
     * seulement s'ils ne l'ont pas encore été.
     */
    async inscrireAnnuaire(niveau: api.Niveau): Promise<void> {
      const p = d.coffre.valeur;
      let neuf: { identite?: string; boite?: string; qr?: string } = {};
      if (p.identite === undefined || p.boite === undefined || p.qr === undefined) {
        const g = M.identiteNouvelle();
        neuf = { identite: hex(g.graine), boite: hex(tirer(32)), qr: hex(tirer(16)) };
        g.graine.fill(0);
      }
      if (neuf.identite !== undefined || p.niveau !== niveau)
        await d.coffre.ecrire((x) => ({ ...x, identite: x.identite ?? neuf.identite, boite: x.boite ?? neuf.boite, qr: x.qr ?? neuf.qr, niveau }));
      const g = secret("identite");
      try {
        const r = await ecrireEntree(g, niveau);
        id ??= await (chargement ??= identite(g, r.jour).finally(() => {
          chargement = undefined;
        }));
        await publierGardes();
        const nous = id;
        verifierOuverte();
        messagerie ??= await (ouverture ??= ouvrirConversations({
          net: d.net,
          etat: d.etat,
          coffre: d.coffre,
          moteur: M,
          identite: nous,
          pseudo: d.pseudo,
          ajouterContact: (ik, pseudo, verifie, sConv) => d.coffre.ecrire((p) => avecConversation(avecContact(p, hex(ik), pseudo, verifie, jour), hex(ik), sConv)).then(() => undefined),
          recu: d.recu,
          appel: d.appel,
        }).finally(() => {
          ouverture = undefined;
        }));
        verifierOuverte();
      } finally {
        g.fill(0);
      }
    },

    /** Recherche par pseudo exact ; null : personne. */
    async chercher(pseudo: string): Promise<Resultat | null> {
      const f = await dansFenetre((w) => api.rechercher(d.net, pseudo, w));
      return f && { ...f, pseudo };
    },

    /**
     * Suggestions (comptes « trouvables ») après 300 ms sans frappe, à partir de 3 caractères,
     * dans la fenêtre de recherche. null : remplacée par une frappe plus récente.
     */
    async suggerer(debut: string): Promise<string[] | null> {
      const t = ++frappe;
      const canon = (await loadSalonEngine()).cleUnicite(debut);
      if (!DEBUT.test(canon)) return [];
      await new Promise((r) => setTimeout(r, ATTENTE_MS));
      if (t !== frappe) return null;
      const l = await dansFenetre((w) => api.suggerer(d.net, canon, w));
      return t === frappe ? l : null;
    },

    /** QR neuf à afficher (« shg1: »), valable dix minutes ; le précédent ne vaut plus rien (D42-214). */
    afficherQr: (): Promise<string> => (affichage ??= nouveauQr().finally(() => void (affichage = undefined))),

    /** Fiche du compte d'un QR scanné ; `ik` rendue par le serveur autre que celle du QR : `ik_differente`. */
    async chercherQr(texte: string): Promise<Resultat | null> {
      const q = M.lireInvitationQr(texte);
      const f = await depenser("demande", (j) => api.cleParBoite(d.net, q.boite, { qr: M.jetonQr(q.secret) }, j));
      if (f === null) return null;
      if (!egal(f.ik, q.ik) || !egal(f.boite, q.boite)) throw new Error("ik_differente");
      return { ...f, secretQr: q.secret };
    },

    /**
     * Demande de contact (message : une ligne, 200 graphèmes, sans lien) : KeyPackage pris (un jeton
     * `demande`, sauf QR), `S_conv` au coffre, boîte de la conversation créée (un jeton `demande`),
     * demande déposée (un autre jeton), puis
     * conversation gardée « pas encore acceptée » (messagerie/conversations.ts, `creer`) ; rien
     * n'est déposé dans la boîte avant l'acceptation. Vers soi : `meme_compte` ; conversation déjà
     * gardée avec ce compte : `deja_demande` ; compte disparu depuis la recherche : `absent`.
     */
    async envoyerDemande(f: Resultat, message: string): Promise<void> {
      const ik = monIk();
      if (egal(ik, f.ik)) throw new Error("meme_compte");
      const k = hex(f.ik);
      if (conversations().avec(f.ik) || envois.has(k)) throw new Error("deja_demande");
      envois.add(k);
      try {
        const nous = moi();
        jour = Math.max(jour, f.jour);
        const entreeSignee = await entreeDuJour(f.jour);
        const { conversation, welcome } = M.creerConversation(nous, await keyPackage(f), f.ik);
        try {
          const demande = { ik, entreeSignee, welcome, message, preuveQr: f.secretQr === undefined ? null : M.preuveQr(f.secretQr, ik) };
          const blob = M.scellerDemande(demande, f.ik, f.cleDemandes, f.jourCle, f.certCle, f.boite, aujourdhui());
          await conversations().creer(
            conversation,
            { qr: f.secretQr !== undefined, pseudo: f.pseudo ?? "" },
            (g) => depenser("demande", g, 0),
            () => depenser("demande", (j) => api.deposer(d.net, f.boite, blob, j), 0),
          );
        } catch (e) {
          conversation.free();
          throw e;
        }
      } finally {
        envois.delete(k);
      }
    },

    /**
     * Demandes en attente d'une décision : celles de la boîte, authentifiées (règles : regles.ts),
     * et celles déjà rendues. Bloquées, déjà vues, illisibles ou remplacées par une demande plus
     * récente du même compte : effacées. Au Welcome refusé (KeyPackage d'une autre page ou d'un
     * autre appareil, qui peut encore l'ouvrir) : ni rendue ni effacée tant que son jour de dépôt
     * n'est pas antérieur à la veille, effacée ensuite. Celle d'un compte dont une demande est en
     * cours de décision attend la relève suivante. Demande croisée avec une des nôtres en cours : la
     * demande de la plus petite `ik` gagne ; la sienne, gagnante, est acceptée ici sans être rendue,
     * et la nôtre retirée ; la nôtre gagnante : la sienne est jetée. Tous les lots du serveur sont lus (curseur),
     * chacun acquitté avant le suivant.
     */
    async releverDemandes(): Promise<DemandeRecue[]> {
      const nous = moi();
      const k = await cleServeur();
      const t = secret("demandes");
      const s = secret("boite");
      try {
        const b = M.boiteDemandes(s);
        let apres: { jour: number; n: number } | undefined;
        // 7 lots au plus (DemandesParBoite = 200) : un 9e relevé serait un serveur qui ne finit pas.
        for (let tour = 0; ; tour++) {
          if (tour === 8) throw new Error("reponse_invalide");
          const { depots, jour: j } = await api.relever(d.net, b, s, apres);
          jour = j;
          const jeter: number[] = [];
          // Empreinte retenue une fois la demande jugée : une erreur imprévue la laisse à relever.
          for (const { n, demande: blob, jour: depose } of depots) {
            if (attente.has(n)) continue;
            const vieux = depose < jour - 1;
            if (laisses.has(n)) {
              if (vieux) {
                laisses.delete(n);
                jeter.push(n);
              }
              continue;
            }
            let o: ReturnType<MoteurContacts["ouvrirDemande"]>;
            try {
              o = M.ouvrirDemande(t, blob, b);
            } catch (e) {
              refus(e, "demande_invalide");
              jeter.push(n);
              continue;
            }
            const dem = o.demande;
            const empreinte = hex(o.empreinte);
            const sorte = decider({ ik: hex(dem.ik), empreinte }, { ...d.coffre.valeur, vues });
            if (sorte === "ignoree" || sorte === "deja_vue") {
              vues.add(empreinte);
              jeter.push(n);
              continue;
            }
            // Demandes croisées : celle de la plus petite `ik` gagne. La nôtre gagne : la sienne est
            // jetée (il acceptera la nôtre) ; la sienne gagne : acceptée sans geste (nous l'avions
            // demandé), la nôtre retirée.
            const croisee = conversations().sortante(dem.ik) === "en_attente";
            if (croisee && hex(monIk()) < hex(dem.ik)) {
              vues.add(empreinte);
              jeter.push(n);
              continue;
            }
            const avant = [...attente.values()].find((x) => egal(x.recue.ik, dem.ik));
            if (avant?.enCours) continue;
            // Welcome ouvert (clé du KeyPackage consommée en mémoire) puis aussitôt mis en attente.
            const a = authentifier(nous, dem, k, depose);
            vues.add(empreinte);
            if (a === null) {
              if (vieux) jeter.push(n);
              else laisses.add(n);
              continue;
            }
            if (avant !== undefined) {
              avant.conversation.free();
              attente.delete(avant.recue.n);
              jeter.push(avant.recue.n);
            }
            attente.set(n, { recue: { n, ik: dem.ik, sorte, pseudo: a.pseudo, message: dem.message, qr: false }, conversation: a.conversation, preuve: dem.preuveQr, empreinte, croisee });
          }
          if (jeter.length > 0) await api.acquitter(d.net, b, s, jeter);
          if (depots.length < api.LOT_DEMANDES) break;
          const x = depots[depots.length - 1]!;
          apres = { jour: x.jour, n: x.n };
        }
        await remplacerQr();
        for (const x of [...attente.values()].filter((x) => x.croisee && !x.enCours)) {
          await fonctions.accepter(x.recue);
          await conversations().remplacee(x.recue.ik);
        }
        return [...attente.values()].filter((x) => !x.enCours).map((x) => x.recue);
      } finally {
        t.fill(0);
        s.fill(0);
      }
    },

    /**
     * Accepte : contact (« vérifié » avec la preuve du QR jugée à la relève) et `S_conv` écrits au coffre, contact retiré des refus ; puis conversation gardée,
     * profil déposé et mise à jour (messagerie/conversations.ts, `rejoindre`) ; puis accusé de relève.
     */
    async accepter(r: DemandeRecue): Promise<void> {
      const m = conversations();
      const a = attente.get(r.n);
      const s = a?.conversation.sConv();
      const sConv = s === undefined ? "" : hex(s);
      s?.fill(0);
      const x = await trancher(r.n, (a, k) => (p) => avecConversation(avecContact(p, k, a.recue.pseudo ?? "", a.recue.qr, jour), k, sConv));
      await m.rejoindre(x.conversation);
      await acquitter([r.n]);
    },

    /** Refuse sans réponse : `ik` gardée dans les refus (sa demande suivante sera « seconde »). */
    async refuser(r: DemandeRecue): Promise<void> {
      (await trancher(r.n, (_, k) => (p) => ({ ...p, refuses: [...(p.refuses ?? []).filter((i) => i !== k), k] }))).conversation.free();
      await acquitter([r.n]);
    },

    /** Bloque : ses demandes suivantes sont jetées sans réponse. */
    async bloquer(r: DemandeRecue): Promise<void> {
      (await trancher(r.n, (_, k) => (p) => ({ ...p, bloques: [...(p.bloques ?? []).filter((i) => i !== k), k], refuses: p.refuses?.filter((i) => i !== k) }))).conversation.free();
      await acquitter([r.n]);
    },

    /** Code de sécurité avec un contact (60 chiffres) ; jamais avec sa propre `IK` des deux côtés. */
    codeSecurite(ik: Uint8Array): string {
      const nous = monIk();
      if (egal(nous, ik)) throw new Error("meme_compte");
      return M.codeSecurite(nous, ik);
    },

    /** Conversations du compte (après inscrireAnnuaire, sinon `identite_absente`). */
    messagerie: conversations,

    /**
     * Ferme la messagerie (transport d'abord), libère l'identité d'appareil et les conversations
     * (efface leurs secrets dans le module). L'appelant ferme ensuite l'état (« Se déconnecter » :
     * avant de l'effacer).
     */
    fermer(): void {
      fermee = true;
      messagerie?.fermer();
      messagerie = undefined;
      for (const x of attente.values()) x.conversation.free();
      attente.clear();
      id?.free();
      id = undefined;
    },
  };
  return fonctions;
}
