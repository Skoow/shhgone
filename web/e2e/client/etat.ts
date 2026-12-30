// État de la messagerie gardé sur l'appareil (plan du transport, tâche 8 ; décisions 10, 16, 23,
// 28) : identité d'appareil exportée (avec les clés privées de ses KeyPackages), KeyPackages pas
// encore publiés, empreintes des demandes vues et, par conversation, ce que le transport relit
// pour déposer et se réabonner (boîte, jetons d'écriture et de lecture), l'état MLS exporté, le
// curseur et la boîte d'envoi. Chiffré dans la base du compte (account/persist.ts, clés
// `messagerie/…`), relu à l'ouverture, réécrit d'un bloc par conversation.
//
// Un seul onglet tient la messagerie (Web Locks `shhgone-messagerie`) ; chaque écriture est
// conditionnelle à la version lue : un onglet gelé qui reprend après avoir perdu le verrou voit sa
// première écriture sur une clé changée refusée (`conflit`), puis toutes les suivantes. Rien
// n'est envoyé avant que l'écriture qui le précède soit faite (invariant « gardé avant envoyé »).
//
// Chaque enregistrement porte l'empreinte du compte : celui d'un autre compte (changé sans « Se
// déconnecter ») est effacé à l'ouverture. Un enregistrement illisible est absent (la conversation
// revient par le coffre privé) mais sa version reste, pour le réécrire.
// SECRETS en mémoire : l'identité, l'état MLS (qui contient `S_conv`) et le clair des envois, comme
// le coffre ouvert ; une chaîne JSON le temps du chiffrement (une chaîne JavaScript ne s'efface pas).
import { ecrireMessagerie, effacerMessagerie, inscrireAvantEffacer, lireMessagerie } from "../../src/account/persist";
import { b64u, unb64u, utf8 } from "../../src/engine/pure";

type Bytes = Uint8Array<ArrayBuffer>;
type Obj = Record<string, unknown>;

/**
 * Envoi de la boîte d'envoi : `clair` : le message, null pour un Commit (décision 23) ou après
 * l'`echeance`, rechiffré avec son `minuteur` (0 : Commit) ; `epoque` : celle de la conversation à
 * sa mise en boîte ; `depuis` : mise en boîte (ms, horloge de l'appareil) ; `profil` : le profil
 * de B (acceptation), pas un message de l'utilisateur.
 */
export type Envoi = { id: string; trames: Uint8Array[]; depuis: number; echeance: number; epoque: number; clair: Uint8Array | null; minuteur: number; profil: boolean };
export type ConvGardee = {
  ikAutre: Uint8Array;
  boite: Uint8Array;
  ecriture: Uint8Array;
  lecture: Uint8Array;
  /** État MLS exporté (SECRET). */
  mls: Uint8Array;
  curseur: number;
  envois: Envoi[];
  accepte: boolean;
  /** Demande envoyée par le QR de l'autre (« vérifié » à l'acceptation). */
  qr: boolean;
  /** Messages depuis notre dernier Commit ; `maj` : heure (ms, horloge de l'appareil) de ce Commit. */
  actif: boolean;
  maj: number;
  /** Pseudo de l'autre donné par l'annuaire à la demande (recherche par pseudo), sinon "". */
  pseudo: string;
  /** Profil à déposer (acceptation gardée, profil pas encore mis en boîte). */
  profil: boolean;
  /**
   * Retour par le point en cours (écho de notre commit externe attendu) : messages mis en boîte
   * depuis, gardés même remis, pour être rechiffrés si ce retour est perdu ; sinon null.
   */
  retenus: Envoi[] | null;
  /**
   * Messages mis en boîte à l'époque courante, gardés même remis (clair, sans trames) : rechiffrés
   * et renvoyés si l'autre revient par le point de cette époque (il ne l'a jamais eue).
   */
  recents: Envoi[];
  /** `id` des envois retirés à l'échéance de leur minuteur sans avoir été remis (`expire`), les plus récents. */
  expires: string[];
  /** Envois dont le dépôt a été refusé par le serveur (retirés), avec la raison, les `REFUSES` plus récents. */
  refuses: { id: string; raison: Refus }[];
  /** `id` (hex) des enveloppes reçues, les plus récentes : un message rechiffré déjà lu n'est pas rendu deux fois. */
  vus: string[];
  /** Retour par le point impossible : plus abonnée, ses envois restent (remise `perdue`). */
  perdue: boolean;
  /** Création (ms, horloge de l'appareil) : une demande jamais acceptée est abandonnée après `ABANDON_DEMANDE_MS`. */
  cree: number;
  /** Premier échec du retour par le point en cours (ms, horloge de l'appareil), sinon null. */
  retourDepuis: number | null;
};
/**
 * `kps` : KeyPackages faits mais pas encore publiés ; `vues` : empreintes (hex) des demandes vues ;
 * `decisions` : demandes tranchées (Welcomes ouverts) depuis la dernière publication des KeyPackages ;
 * `publies` : KeyPackages du dernier lot publié (leurs clés et celles du lot précédent restent dans
 * l'identité).
 */
export type Appareil = { identite: Uint8Array | null; kps: Uint8Array[]; vues: string[]; decisions: number; publies: Uint8Array[] };

export type Etat = {
  readonly appareil: Readonly<Appareil>;
  /** Par boîte (hex). */
  readonly conversations: ReadonlyMap<string, ConvGardee>;
  /** Écritures rangées l'une après l'autre ; refus : `conflit` (et toutes les suivantes, comme après `fermer`). */
  ecrireAppareil(maj: (a: Appareil) => Appareil): Promise<void>;
  ecrire(boite: string, maj: (c: ConvGardee | undefined) => ConvGardee): Promise<void>;
  /** Conversation de `boite` effacée (même file et mêmes refus que `ecrire`). */
  effacer(boite: string): Promise<void>;
  /** Rend le verrou. */
  fermer(): void;
  /** `f` (arrêt de la messagerie) fait avant que « Se déconnecter » ferme l'état puis efface la base. */
  avantEffacer(f: () => void): void;
};

const VERROU = "shhgone-messagerie";
const APPAREIL = "messagerie/appareil";
const CONV = "messagerie/conv/";

const o = (x: Uint8Array) => b64u(x as Bytes);
function oc(v: unknown): Uint8Array {
  if (typeof v !== "string") throw new Error();
  return unb64u(v);
}
function entier(v: unknown): number {
  if (!Number.isSafeInteger(v) || (v as number) < 0) throw new Error();
  return v as number;
}
function liste(v: unknown): unknown[] {
  if (!Array.isArray(v)) throw new Error();
  return v;
}
function textes(v: unknown): string[] {
  return liste(v).map((x) => {
    if (typeof x !== "string") throw new Error();
    return x;
  });
}

const JOUR = 86_400_000;
/**
 * Minuteurs proposés à l'envoi (décision du propriétaire du 16 décembre) : Dès lu, 1 h, 1 jour,
 * 7 jours. 2 (5 min) et 6 (30 jours) ne partent plus, mais restent lus dans un état gardé.
 */
export const MINUTEURS_ENVOI = [1, 3, 4, 5] as const;
export type MinuteurEnvoi = (typeof MINUTEURS_ENVOI)[number];
/** Durée de chaque minuteur ; 1 (« Dès lu ») : borne de la boîte d'envoi ; 0 : Commit, sans clair. */
const DUREES = [0, 30 * JOUR, 300_000, 3_600_000, JOUR, 7 * JOUR, 30 * JOUR];
/** Recul de l'horloge sous `depuis` au-delà duquel une copie est échue. */
const RECUL = 300_000;

export const echeance = (minuteur: number, depuis: number): number => depuis + DUREES[minuteur]!;
/** Copie échue à `t` (horloge reculée de plus de `RECUL` comprise). */
export const echu = (e: Envoi, t: number) => t >= e.echeance || t < e.depuis - RECUL;

/**
 * Copies en clair échues effacées à `t` : clair retiré des envois (leurs trames restent), récents
 * et retenus échus retirés ; un « Dès lu » de l'utilisateur jamais dans les récents, ni dans les
 * retenus une fois sorti de la boîte d'envoi (accusé). Rien d'échu : `c` lui-même.
 */
export function purgerClairs(c: ConvGardee, t: number): ConvGardee {
  const garde = (e: Envoi) => !echu(e, t);
  const recent = (e: Envoi) => e.minuteur !== 1 && garde(e);
  const retenu = (e: Envoi) => garde(e) && (e.minuteur !== 1 || e.profil || c.envois.some((v) => v.id === e.id));
  if (!c.envois.some((e) => e.clair !== null && echu(e, t)) && c.recents.every(recent) && (c.retenus?.every(retenu) ?? true)) return c;
  return {
    ...c,
    envois: c.envois.map((e) => (e.clair !== null && echu(e, t) ? { ...e, clair: null } : e)),
    recents: c.recents.filter(recent),
    retenus: c.retenus && c.retenus.filter(retenu),
  };
}

export type Refus = "boite" | "trame";
export const REFUSES = 100;

/** Envoi `id` sorti de la file ; refusé par le serveur (`refus`), ses copies en clair aussi, et le refus gardé. */
export function sortir(c: ConvGardee, id: string, refus: Refus | null): ConvGardee {
  const autre = (e: Envoi) => e.id !== id;
  const x = { ...c, envois: c.envois.filter(autre) };
  return refus ? { ...x, recents: c.recents.filter(autre), retenus: c.retenus && c.retenus.filter(autre), refuses: [...c.refuses, { id, raison: refus }].slice(-REFUSES) } : x;
}

function deRefus(x: unknown): { id: string; raison: Refus } {
  const r = x as Obj;
  if (typeof r.id !== "string" || (r.raison !== "boite" && r.raison !== "trame")) throw new Error();
  return { id: r.id, raison: r.raison };
}

const enAppareil = (a: Appareil): Obj => ({ identite: a.identite === null ? null : o(a.identite), kps: a.kps.map(o), vues: a.vues, decisions: a.decisions, publies: a.publies.map(o) });
function deAppareil(j: Obj): Appareil {
  return { identite: j.identite === null ? null : oc(j.identite), kps: liste(j.kps).map(oc), vues: textes(j.vues), decisions: entier(j.decisions), publies: liste(j.publies).map(oc) };
}

const enEnvoi = (e: Envoi): Obj => ({ id: e.id, trames: e.trames.map(o), depuis: e.depuis, echeance: e.echeance, epoque: e.epoque, clair: e.clair === null ? null : o(e.clair), minuteur: e.minuteur, profil: e.profil });
function deEnvoi(x: unknown): Envoi {
  const e = x as Obj;
  const minuteur = entier(e.minuteur);
  if (typeof e.id !== "string" || minuteur >= DUREES.length || (e.profil !== undefined && typeof e.profil !== "boolean")) throw new Error();
  const depuis = entier(e.depuis);
  // Écrit avant les champs `echeance` et `profil` : celle de son minuteur, message de l'utilisateur.
  return { id: e.id, trames: liste(e.trames).map(oc), depuis, echeance: e.echeance === undefined ? echeance(minuteur, depuis) : entier(e.echeance), epoque: entier(e.epoque), clair: e.clair === null ? null : oc(e.clair), minuteur, profil: e.profil ?? false };
}

const enConv = (c: ConvGardee): Obj => ({
  ik_autre: o(c.ikAutre),
  boite: o(c.boite),
  ecriture: o(c.ecriture),
  lecture: o(c.lecture),
  mls: o(c.mls),
  curseur: c.curseur,
  envois: c.envois.map(enEnvoi),
  accepte: c.accepte,
  qr: c.qr,
  actif: c.actif,
  maj: c.maj,
  pseudo: c.pseudo,
  profil: c.profil,
  retenus: c.retenus?.map(enEnvoi) ?? null,
  recents: c.recents.map(enEnvoi),
  expires: c.expires,
  refuses: c.refuses,
  vus: c.vus,
  perdue: c.perdue,
  cree: c.cree,
  retour_depuis: c.retourDepuis,
});
function deConv(j: Obj): ConvGardee {
  if (typeof j.accepte !== "boolean" || typeof j.qr !== "boolean" || typeof j.actif !== "boolean" || typeof j.pseudo !== "string" || typeof j.profil !== "boolean" || (j.perdue !== undefined && typeof j.perdue !== "boolean")) throw new Error();
  const maj = entier(j.maj);
  // Écrit avant les champs `perdue`, `cree` et `retour_depuis` : pas perdue, aucun retour en cours ; `cree` = `maj` (exacte pour une demande, sans Commit avant l'acceptation).
  return {
    ikAutre: oc(j.ik_autre),
    boite: oc(j.boite),
    ecriture: oc(j.ecriture),
    lecture: oc(j.lecture),
    mls: oc(j.mls),
    curseur: entier(j.curseur),
    envois: liste(j.envois).map(deEnvoi),
    accepte: j.accepte,
    qr: j.qr,
    actif: j.actif,
    maj,
    pseudo: j.pseudo,
    profil: j.profil,
    retenus: j.retenus === null ? null : liste(j.retenus).map(deEnvoi),
    recents: liste(j.recents).map(deEnvoi),
    expires: textes(j.expires ?? []),
    refuses: liste(j.refuses ?? []).map(deRefus),
    vus: textes(j.vus),
    perdue: j.perdue ?? false,
    cree: j.cree === undefined ? maj : entier(j.cree),
    retourDepuis: j.retour_depuis == null ? null : entier(j.retour_depuis),
  };
}

/** Empreinte du compte h (jamais h lui-même). */
async function empreinte(h: Uint8Array): Promise<string> {
  const e = utf8("shhgone/v1/appareil/compte");
  const m = new Uint8Array(e.length + h.length);
  m.set(e);
  m.set(h, e.length);
  return o(new Uint8Array(await crypto.subtle.digest("SHA-256", m)));
}

function json(v: Uint8Array | null): Obj | null {
  if (v === null) return null;
  try {
    const j = JSON.parse(new TextDecoder().decode(v)) as unknown;
    return typeof j === "object" && j !== null ? (j as Obj) : null;
  } catch {
    return null;
  } finally {
    v.fill(0);
  }
}

/**
 * L'état de la messagerie du compte h, ou `autre_onglet` (un autre onglet la tient). Sans Web Locks
 * (contexte non sûr, navigateur ancien) : `verrous_absents`, rien n'est ouvert.
 */
export async function ouvrirEtat(h: Uint8Array, idb: IDBFactory, verrous: LockManager | undefined = navigator.locks): Promise<Etat | "autre_onglet"> {
  if (verrous === undefined) throw new Error("verrous_absents");
  const lacher = await new Promise<(() => void) | null>((ok, ko) => {
    verrous.request(VERROU, { ifAvailable: true }, (l) => (l === null ? ok(null) : new Promise<void>((fin) => ok(fin)))).catch(ko);
  });
  if (lacher === null) return "autre_onglet";
  try {
    return await charger(await empreinte(h), idb, lacher);
  } catch (e) {
    lacher();
    throw e;
  }
}

async function charger(c: string, idb: IDBFactory, lacher: () => void): Promise<Etat> {
  const versions = new Map<string, number>();
  const lus = new Map<string, Obj | null>();
  for (const [cle, l] of await lireMessagerie(idb)) {
    versions.set(cle, l.version);
    lus.set(cle, json(l.valeur));
  }
  if ([...lus.values()].some((j) => j !== null && j.c !== c)) {
    await effacerMessagerie(idb);
    versions.clear();
    lus.clear();
  }
  const lire = <T>(j: Obj | null | undefined, f: (j: Obj) => T): T | null => {
    if (!j) return null;
    try {
      return f(j);
    } catch {
      return null;
    }
  };
  let appareil: Appareil = lire(lus.get(APPAREIL), deAppareil) ?? { identite: null, kps: [], vues: [], decisions: 0, publies: [] };
  const conversations = new Map<string, ConvGardee>();
  for (const [cle, j] of lus) {
    const x = cle.startsWith(CONV) ? lire(j, deConv) : null;
    if (x) conversations.set(cle.slice(CONV.length), x);
  }

  let perdu = false;
  let file: Promise<unknown> = Promise.resolve();
  const enFile = (f: () => Promise<void>): Promise<void> => {
    const fait = file.then(f);
    file = fait.catch(() => undefined);
    return fait;
  };
  /** `contenu` écrit sous `cle` ; null : `cle` effacée. */
  async function poser(cle: string, contenu: Obj | null): Promise<void> {
    if (perdu) throw new Error("conflit");
    const v = contenu && utf8(JSON.stringify({ c, ...contenu }));
    try {
      const lue = versions.get(cle) ?? 0;
      if ((await ecrireMessagerie(idb, cle, v, lue)) === "conflit") {
        perdu = true;
        throw new Error("conflit");
      }
      if (v) versions.set(cle, lue + 1);
      else versions.delete(cle);
    } finally {
      v?.fill(0);
    }
  }

  // « Se déconnecter » (effacer) : messagerie arrêtée, plus d'écriture, celle en cours finie, verrou rendu.
  const arrets: (() => void)[] = [];
  const desinscrire = inscrireAvantEffacer(idb, async () => {
    for (const f of arrets) f();
    perdu = true;
    await file;
    lacher();
  });

  // Conversation illisible : effacée, ses octets ne serviraient plus (un contact revient par le coffre).
  for (const cle of lus.keys()) if (cle.startsWith(CONV) && !conversations.has(cle.slice(CONV.length))) void enFile(() => poser(cle, null)).catch(() => undefined);

  return {
    get appareil() {
      return appareil;
    },
    conversations,
    ecrireAppareil: (maj) =>
      enFile(async () => {
        const a = maj(appareil);
        await poser(APPAREIL, enAppareil(a));
        appareil = a;
      }),
    ecrire: (boite, maj) =>
      enFile(async () => {
        const x = maj(conversations.get(boite));
        await poser(CONV + boite, enConv(x));
        conversations.set(boite, x);
      }),
    effacer: (boite) =>
      enFile(async () => {
        await poser(CONV + boite, null);
        conversations.delete(boite);
      }),
    fermer() {
      perdu = true;
      desinscrire();
      lacher();
    },
    avantEffacer: (f) => void arrets.push(f),
  };
}
