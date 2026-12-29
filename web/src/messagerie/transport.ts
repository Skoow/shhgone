// Transport des boîtes (plan du transport, tâche 9 ; décisions 5, 9, 10, 15, 23 ; lot du 16
// décembre, tâche 7) : une seule connexion WebSocket par appareil, sans session (GET
// /api/boxes/ws ; protocole : server/internal/boites/protocole.go, octets d'exemple :
// engine/vectors/boites-ws-v1.json). Seul fichier de messagerie/ qui ouvre un WebSocket, et toute
// opération qui nomme une boîte passe par lui (aucune requête HTTP : source-rules.test.ts).
// - Abonnement de toutes les boîtes à chaque connexion, par messages de 64, depuis le curseur
//   gardé ; jamais deux fois la même boîte sur une connexion (4003) ; au-delà de 1 024 boîtes
//   (4007), les suivantes sont signalées `trop_de_boites` (pas « inconnues » : rien n'est abandonné).
// - Création, pose et lecture du point (`creer`, `poserPoint`, `lirePoint`) : requêtes à
//   identifiant, envoyées dès la connexion ouverte (ouverte au besoin) ; connexion perdue avant la
//   réponse : rejetées `reseau` (à refaire ; une création refaite est sans effet de plus) ; refus du
//   serveur : rejetées avec son code (`boite_inconnue`, `boite_pleine`, `limite`, `jeton`,
//   `perime`, `requete`…).
// - Boîte relue jusqu'à `0x85`, puis `aJour` attendu, puis seulement renvoi des envois restants
//   (relus dans l'état gardé : rien ne part qui n'y soit d'abord écrit).
// - Une file en ordre par boîte : un seul dépôt à la fois, le premier envoi gardé ; le suivant
//   part à l'accusé (un commit externe passe ainsi toujours avant les messages rechiffrés qui le
//   suivent). Dépôts étalés comme le seau du serveur (10 par seconde, rafale 30).
// - Trame reçue (taille exacte, sinon connexion coupée) : rang 0 (volatile) :
//   remise à `volatile`, ni curseur ni acquittement ; rang ≤ curseur ignoré ;
//   identique à une trame d'un envoi → envoi retiré (état écrit) ; `recevoir` attendu (état
//   écrit) ; puis acquittement du dernier rang du lot, aussitôt (le serveur ignore sans
//   transaction un rang déjà acquitté). `recevoir` rejeté : rien d'acquitté, connexion coupée, la
//   boîte est relue depuis son curseur après l'attente ; rejeté `ECHECS_RECU_MAX` fois de suite
//   (une erreur `reseau` n'est pas comptée) :
//   boîte suspendue jusqu'à la prochaine ouverture (plus abonnée, signalée), sans couper.
// - Accusé (`0x82`) → envoi retiré, dépôt suivant ; refus « boîte pleine » ou « limite » → même
//   envoi redéposé plus tard ; refus « boîte » ou « trame » → envoi retiré avec ses copies en
//   clair, signalé, dépôt suivant.
// - Coupure : reconnexion après un délai tiré entre la moitié et le tout de 1 s doublée jusqu'à
//   60 s (`crypto.getRandomValues` : après un redémarrage du serveur, les appareils ne reviennent
//   pas tous ensemble), remise à 1 s si la connexion a duré 15 s ; pas ouverte en 15 s :
//   abandonnée ; fermée en 4003 ou 4007 (refus du protocole) : signalée, et comptée comme un échec (jamais remise à 1 s). Réseau revenu
//   (`online`) ou page revenue au premier plan après `CACHEE_MS` (`visibilitychange`) : la
//   connexion attendue est ouverte aussitôt, celle qui est ouverte est renouvelée (après une mise
//   en veille ou un changement de réseau, elle peut être morte sans que le navigateur le sache).
//   Limite : une connexion morte au premier plan, sans changement de réseau, n'est vue qu'à sa
//   fermeture par le navigateur (le serveur ne ping qu'au niveau WebSocket, invisible ici).
// - `conflit` à une écriture (l'état appartient à un autre onglet) : arrêt définitif, signalé.
import type { Net } from "../account/api";
import { lireRelais, type Relais } from "../appel/relais";
import { egal, hex } from "../engine/pure";
import { sortir, type Envoi, type Etat, type Refus } from "./etat";

type Bytes = Uint8Array<ArrayBuffer>;
export type Signal =
  | { sorte: "trou" | "refus" | "boite_suspendue" | "trop_de_boites"; boite: string }
  | { sorte: "envoi_refuse"; boite: string; id: string; raison: Refus }
  | { sorte: "fermeture"; code: 4003 | 4007 }
  | { sorte: "autre_onglet" };
/** `recevoir` rejeté pour une même boîte, de suite (hors erreur `reseau`), avant de la suspendre. */
export const ECHECS_RECU_MAX = 3;
export type EtatEnvoi = "envoi" | "depose" | "pas_encore_remis";

export type Deps = {
  net: Net;
  etat: Pick<Etat, "conversations" | "ecrire">;
  /**
   * Trame de rang > curseur. Résolue quand l'état (MLS et curseur) est écrit, trame illisible ou
   * hostile (`en_tete_invalide`…) comprise : son curseur est écrit aussi. Rejetée seulement si une
   * écriture rate (`conflit` : arrêt ; autre : trame relue après reconnexion) ; le transport
   * n'écrit jamais le curseur lui-même.
   */
  recevoir: (boite: string, rang: number, trame: Uint8Array) => Promise<void>;
  /** Trame volatile (rang 0) d'une autre connexion ; ne rejette jamais. */
  volatile: (boite: string, trame: Uint8Array) => Promise<void>;
  /**
   * Curseur gardé au-delà du dernier rang de la boîte (rang menteur, ou serveur restauré) : à écrire
   * à 0, la boîte est relue de ce qui n'est pas acquitté.
   */
  relire: (boite: string) => Promise<void>;
  /** Fin du rattrapage d'une boîte, avant le renvoi de ses envois restants. */
  aJour: (boite: string) => Promise<void>;
  /**
   * `trou` (0x86, à tout moment : retour par le point), `refus` (0x84 : boîte inconnue ou lecture
   * refusée), `trop_de_boites` (au-delà de 1 024 boîtes : pas abonnée sur cette connexion),
   * `envoi_refuse` (0x83 boîte ou trame : l'envoi est déjà
   * retiré), `boite_suspendue` (`recevoir` rejeté `ECHECS_RECU_MAX` fois), `fermeture` (4003,
   * 4007), `autre_onglet` (arrêt). `envoi_refuse` attendu avant le dépôt suivant de la boîte.
   */
  signaler: (s: Signal) => Promise<void> | void;
};

/** Arrêt : `fermer()` avant `Etat.fermer()` (sinon l'écriture en cours voit `conflit` : `autre_onglet`). */
export type Transport = {
  /** `boite` en hex ; `depuis` : le curseur gardé. Boîte connue, autre lecture ou autre `depuis` : réabonnée. */
  abonner(boite: string, lecture: Uint8Array, depuis: number): void;
  /** Dépose l'envoi `id` gardé dans la boîte d'envoi (boîte suspendue : gardé) ; refus : `envoi_absent`, `non_abonne`, `autre_onglet`, `ferme`. */
  envoyer(boite: string, id: string): Promise<void>;
  /** Boîte oubliée (conversation perdue) : trames en attente jetées, plus de dépôt ni d'acquittement, plus réabonnée. */
  oublier(boite: string): void;
  etatEnvoi(id: string): EtatEnvoi;
  /** Crée la boîte du jeton d'écriture contre un jeton `demande`, ou, sans jeton, remplace ses lecteurs (jetons de lecture) ; rend la boîte (16 octets). */
  creer(ecriture: Uint8Array, lecteurs: Uint8Array[], jeton?: Uint8Array): Promise<Uint8Array>;
  /** Pose le point de reprise scellé (65 536 octets, époque lue dedans) ; époque déjà atteinte : `perime`. */
  poserPoint(ecriture: Uint8Array, point: Uint8Array): Promise<void>;
  /** Point gardé et son époque ; `absent` : boîte connue, aucun point encore ; `inconnue` : boîte effacée ou jeton faux. */
  lirePoint(ecriture: Uint8Array): Promise<{ epoque: number; point: Uint8Array } | "absent" | "inconnue">;
  /** Boîte abonnée, à jour, connexion ouverte : une trame volatile peut partir. */
  pret(boite: string): boolean;
  /** Trame volatile envoyée (relayée en direct, jamais rangée : perdue si personne n'écoute) ; faux si pas `pret`. */
  volatil(boite: string, trame: Uint8Array): boolean;
  /** Identifiants du relais d'appel pour une boîte abonnée ; `requete` : pas d'appels sur ce serveur. */
  relais(boite: string): Promise<Relais>;
  fermer(): void;
};

const ABONNER = 0x01, DEPOSER = 0x02, LU = 0x03, VOLATIL = 0x04, CREER = 0x05, POSER_POINT = 0x06, LIRE_POINT = 0x07, RELAIS = 0x08;
const TRAME = 0x81, ACCUSE = 0x82, REFUS = 0x83, REFUSE = 0x84, A_JOUR = 0x85, TROU = 0x86, RESULTAT = 0x87;
/** Marque locale (jamais reçue) : boîte au-delà de MAX_ABONNEMENTS, passée par la file de la boîte. */
const TROP = 0x00;
const REFUS_BOITE = 1, REFUS_PLEINE = 2, REFUS_LIMITE = 4;
/** Codes de refus (0x83), table commune du serveur. */
const CODES = ["", "boite_inconnue", "boite_pleine", "trame", "limite", "jeton", "perime", "no_point", "requete"];
const TAILLES_TRAME = [512, 1024, 2048, 4140], TAILLE_POINT = 65536;
const LOT = 64, MAX_ABONNEMENTS = 1024;
const ATTENTE_MIN = 1000, ATTENTE_MAX = 60_000, STABLE_MS = 15_000, CACHEE_MS = 30_000, OUVERTURE_MS = 15_000;
const REMIS_MS = 10_000, RELANCE_PLEINE_MS = 60_000, RELANCE_LIMITE_MS = 1000;
const DEPOT_PAR_S = 10, DEPOT_RAFALE = 30;

type Message = { gen: number; m: Uint8Array };
/** Requête 0x05 à 0x08 : connexion sur laquelle elle est partie (0 : pas encore). */
type Requete = { m: Bytes; gen: number; ok: (d: Uint8Array) => void; ko: (e: Error) => void };
type Boite = {
  hex: string;
  octets: Bytes;
  lecture: Uint8Array;
  curseur: number;
  file: Message[];
  occupe: boolean;
  /** Connexion sur laquelle la boîte est abonnée, et à jour (dépôts permis). */
  abonnee: number;
  pret: number;
  /** Rang à acquitter, et dernier rang acquitté sur cette connexion. */
  aAcquitter: number;
  acquis: number;
  /** Envoi déposé, ni accusé ni refusé ; relance après « boîte pleine » ou « limite ». */
  enVol: string | null;
  relance: ReturnType<typeof setTimeout> | undefined;
  /** `recevoir` rejeté de suite, coupures de réseau non comptées. */
  echecs: number;
};

const deHex = (h: string) => Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));
const conflit = (e: unknown) => e instanceof Error && e.message === "conflit";
const invalide = () => new Error("reponse_invalide");
const reseau = (e: unknown) => e instanceof Error && e.message === "reseau";

function u64(b: Uint8Array, o: number): number | null {
  const n = new DataView(b.buffer, b.byteOffset, b.byteLength).getBigUint64(o);
  return n <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(n) : null;
}
function message(t: number, ...p: (Uint8Array | number[])[]): Bytes {
  const m = new Uint8Array(1 + p.reduce((s, x) => s + x.length, 0));
  m[0] = t;
  let o = 1;
  for (const x of p) {
    m.set(x, o);
    o += x.length;
  }
  return m;
}
/** Seau de jetons : `prendre()` vrai s'il en reste un (rempli de `parS` par seconde, `rafale` au plus). */
function seau(parS: number, rafale: number): () => boolean {
  let jetons = rafale;
  let t0 = performance.now();
  return () => {
    const t = performance.now();
    jetons = Math.min(rafale, jetons + ((t - t0) * parS) / 1000);
    t0 = t;
    if (jetons < 1) return false;
    jetons--;
    return true;
  };
}

function enU64(n: number): Uint8Array {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, BigInt(n));
  return b;
}
const enU16 = (n: number) => [n >> 8, n & 0xff];

export function ouvrirTransport(d: Deps): Transport {
  const boites = new Map<string, Boite>();
  const suspendues = new Set<string>();
  /** Boîte de chaque dépôt envoyé (accusé, refus). */
  const enVol = new Map<string, string>();
  /** Requêtes en attente de réponse, par identifiant (hex). */
  const requetes = new Map<string, Requete>();
  const aAcquitter = new Set<Boite>();
  const aDeposer = new Set<Boite>();
  const jetonDepot = seau(DEPOT_PAR_S, DEPOT_RAFALE);
  let ws: WebSocket | null = null;
  let gen = 0;
  let abonnements = 0;
  let attente = ATTENTE_MIN;
  let reconnexion: ReturnType<typeof setTimeout> | undefined;
  let ouverture: ReturnType<typeof setTimeout> | undefined;
  let ouverte = 0;
  let minuteurDepot: ReturnType<typeof setTimeout> | undefined;
  let fin: "ferme" | "autre_onglet" | null = null;
  let cachee = 0;

  const ouvert = () => ws !== null && ws.readyState === WebSocket.OPEN;
  const envoiDe = (boite: string, id: string): Envoi | undefined => d.etat.conversations.get(boite)?.envois.find((e) => e.id === id);

  function connecter() {
    reconnexion = undefined;
    gen++;
    abonnements = 0;
    const g = gen;
    const s = new WebSocket(d.net.origin.replace(/^http/, "ws") + "/api/boxes/ws");
    s.binaryType = "arraybuffer";
    ws = s;
    clearTimeout(ouverture);
    ouverture = setTimeout(() => {
      if (ws !== s) return;
      s.close();
      perdue();
    }, OUVERTURE_MS);
    s.onopen = () => {
      if (ws !== s) return;
      clearTimeout(ouverture);
      ouverte = performance.now();
      abonnerSur([...boites.values()]);
      for (const r of requetes.values()) envoyerRequete(r);
    };
    s.onmessage = (e) => {
      if (e.data instanceof ArrayBuffer) recu(g, new Uint8Array(e.data));
    };
    s.onclose = (e) => {
      if (ws !== s) return;
      const refus = e.code === 4003 || e.code === 4007;
      if (refus) void d.signaler({ sorte: "fermeture", code: e.code as 4003 | 4007 });
      else if (ouverte > 0 && performance.now() - ouverte >= STABLE_MS) attente = ATTENTE_MIN;
      perdue();
    };
  }

  function perdue() {
    clearTimeout(ouverture);
    ws = null;
    ouverte = 0;
    rejeter(new Error("reseau"));
    if (fin) return;
    const moitie = attente / 2;
    reconnexion = setTimeout(connecter, attente - (crypto.getRandomValues(new Uint16Array(1))[0]! * moitie) / 65536);
    attente = Math.min(attente * 2, ATTENTE_MAX);
  }

  /** Réseau ou page revenus (`renouveler` : la connexion ouverte peut être morte). */
  function reveiller(renouvelle: boolean) {
    if (fin) return;
    attente = ATTENTE_MIN;
    if (ws === null && reconnexion !== undefined) {
      clearTimeout(reconnexion);
      connecter();
    } else if (ws !== null && renouvelle) renouveler();
  }
  const enLigne = () => reveiller(true);
  function visibilite() {
    if (document.visibilityState === "hidden") cachee = performance.now();
    else if (cachee > 0) {
      reveiller(performance.now() - cachee >= CACHEE_MS);
      cachee = 0;
    }
  }
  addEventListener("online", enLigne);
  document.addEventListener("visibilitychange", visibilite);

  /** Ferme la connexion et en ouvre une neuve aussitôt (abonnements à refaire, requêtes parties rejetées `reseau`). */
  function renouveler() {
    const s = ws;
    ws = null;
    ouverte = 0;
    s?.close(1000);
    rejeter(new Error("reseau"), true);
    connecter();
  }

  /** Requêtes rejetées (`parties` : seulement celles déjà envoyées). */
  function rejeter(e: Error, parties = false) {
    for (const [id, r] of requetes)
      if (!parties || r.gen !== 0) {
        requetes.delete(id);
        r.ko(e);
      }
  }

  function envoyerRequete(r: Requete) {
    if (!ouvert()) return;
    r.gen = gen;
    ws!.send(r.m);
  }

  /** Requête 0x05 à 0x08 ; résolue avec les données de 0x87, rejetée au refus (0x83) ou à la perte de la connexion. */
  function demander(t: number, ...p: (Uint8Array | number[])[]): Promise<Uint8Array> {
    if (fin) return Promise.reject(new Error(fin));
    const id = crypto.getRandomValues(new Uint8Array(16));
    return new Promise((ok, ko) => {
      const r: Requete = { m: message(t, id, ...p), gen: 0, ok, ko };
      requetes.set(hex(id), r);
      if (ouvert()) envoyerRequete(r);
      else if (ws === null && reconnexion === undefined) connecter();
    });
  }

  function abonnerSur(l: Boite[]) {
    if (!ouvert()) return;
    for (const b of l.splice(MAX_ABONNEMENTS - abonnements)) {
      b.file.push({ gen, m: message(TROP, b.octets) });
      void pomper(b);
    }
    for (let i = 0; i < l.length; i += LOT) {
      const lot = l.slice(i, i + LOT);
      ws!.send(message(ABONNER, [lot.length >> 8, lot.length & 0xff], ...lot.flatMap((b) => [b.octets, b.lecture, enU64(b.curseur)])));
      for (const b of lot) {
        b.abonnee = gen;
        b.acquis = 0;
      }
    }
    abonnements += l.length;
  }

  function recu(g: number, m: Uint8Array) {
    let cle: string | undefined;
    if (m[0] === TRAME && !TAILLES_TRAME.includes(m.length - 25)) {
      if (g === gen && ws) couper();
      return;
    }
    const r = (m[0] === RESULTAT || (m[0] === REFUS && m.length === 18)) && m.length >= 17 ? requetes.get(hex(m.subarray(1, 17))) : undefined;
    if (r !== undefined && r.gen === g) {
      requetes.delete(hex(m.subarray(1, 17)));
      if (m[0] === RESULTAT) r.ok(m.slice(17));
      else r.ko(new Error(CODES[m[17]!] ?? "reponse_invalide"));
      return;
    }
    if (m[0] === TRAME || ((m[0] === REFUSE || m[0] === TROU) && m.length === 17) || (m[0] === A_JOUR && m.length === 25)) cle = hex(m.subarray(1, 17));
    else if ((m[0] === ACCUSE && m.length === 25) || (m[0] === REFUS && m.length === 18)) cle = enVol.get(hex(m.subarray(1, 17)));
    const b = cle === undefined ? undefined : boites.get(cle);
    if (!b) return;
    b.file.push({ gen: g, m });
    void pomper(b);
  }

  async function pomper(b: Boite) {
    if (b.occupe) return;
    b.occupe = true;
    let x: Message | undefined;
    try {
      while (b.file.length > 0 && !fin) await traiter(b, (x = b.file.shift()!));
    } catch (e) {
      b.file = [];
      if (conflit(e)) arreter("autre_onglet");
      else if (boites.get(b.hex) !== b) return;
      else if (x!.m[0] === TRAME && !reseau(e) && ++b.echecs >= ECHECS_RECU_MAX) {
        lacher(b);
        suspendues.add(b.hex);
        void d.signaler({ sorte: "boite_suspendue", boite: b.hex });
      } else if (ws) couper();
    } finally {
      b.occupe = false;
    }
    if (b.aAcquitter > b.acquis) {
      aAcquitter.add(b);
      acquitter();
    }
  }

  /** Écriture d'état ratée (hors conflit) : la boîte est relue depuis son curseur à la reconnexion. */
  function couper() {
    const s = ws!;
    ws = null;
    s.close(1000);
    perdue();
  }

  async function traiter(b: Boite, { gen: g, m }: Message) {
    switch (m[0]) {
      case TRAME: {
        const rang = u64(m, 17);
        const trame = m.subarray(25);
        if (rang === 0) return d.volatile(b.hex, trame);
        if (rang === null || rang <= b.curseur) return;
        const e = d.etat.conversations.get(b.hex)?.envois.find((x) => x.trames.some((t) => egal(t, trame)));
        if (e) await retirer(b.hex, e.id);
        await d.recevoir(b.hex, rang, trame);
        b.echecs = 0;
        b.curseur = rang;
        b.aAcquitter = rang;
        return;
      }
      case ACCUSE: {
        const id = hex(m.subarray(1, 17));
        enVol.delete(id);
        await retirer(b.hex, id);
        if (b.enVol === id) {
          b.enVol = null;
          pousser(b);
        }
        return;
      }
      case REFUS: {
        const id = hex(m.subarray(1, 17));
        enVol.delete(id);
        if (b.enVol !== id) return;
        if (m[17] === REFUS_PLEINE || m[17] === REFUS_LIMITE) {
          b.enVol = null;
          return relancer(b, m[17] === REFUS_PLEINE ? RELANCE_PLEINE_MS : RELANCE_LIMITE_MS);
        }
        const raison = m[17] === REFUS_BOITE ? "boite" : "trame";
        await retirer(b.hex, id, raison);
        b.enVol = null;
        await d.signaler({ sorte: "envoi_refuse", boite: b.hex, id, raison });
        return pousser(b);
      }
      case REFUSE:
        return d.signaler({ sorte: "refus", boite: b.hex });
      case TROP:
        return d.signaler({ sorte: "trop_de_boites", boite: b.hex });
      case TROU:
        return d.signaler({ sorte: "trou", boite: b.hex });
      case A_JOUR:
        if (g !== gen) return;
        if (b.curseur > (u64(m, 17) ?? Infinity)) {
          await d.relire(b.hex);
          b.file = [];
          b.curseur = 0;
          b.aAcquitter = 0;
          if (ws) renouveler();
          return;
        }
        await d.aJour(b.hex);
        if (g !== gen || fin || b.abonnee !== gen) return;
        b.pret = gen;
        b.aAcquitter = Math.max(b.aAcquitter, b.curseur);
        b.enVol = null;
        clearTimeout(b.relance);
        b.relance = undefined;
        pousser(b);
    }
  }

  /** `refus` : copies en clair retirées aussi, refus gardé (remise finale). */
  async function retirer(boite: string, id: string, refus: Refus | null = null) {
    if (envoiDe(boite, id)) await d.etat.ecrire(boite, (c) => sortir(c!, id, refus));
  }

  function relancer(b: Boite, ms: number) {
    b.relance = setTimeout(() => {
      b.relance = undefined;
      pousser(b);
    }, ms);
  }

  /** Dépose le premier envoi gardé de `b`, si rien n'y est en vol ni suspendu (sinon : à l'accusé, à la relance). */
  function pousser(b: Boite) {
    const e = d.etat.conversations.get(b.hex)?.envois[0];
    if (!e || !ouvert() || b.pret !== gen || b.enVol !== null || b.relance !== undefined) return;
    if (!jetonDepot()) {
      aDeposer.add(b);
      minuteurDepot ??= setTimeout(() => {
        minuteurDepot = undefined;
        const l = [...aDeposer];
        aDeposer.clear();
        for (const x of l) pousser(x);
      }, 1000 / DEPOT_PAR_S);
      return;
    }
    const c = d.etat.conversations.get(b.hex)!;
    ws!.send(message(DEPOSER, deHex(e.id), c.ecriture, [e.trames.length], ...e.trames));
    b.enVol = e.id;
    enVol.set(e.id, b.hex);
  }

  function acquitter() {
    if (!ouvert()) return;
    for (const b of aAcquitter) {
      aAcquitter.delete(b);
      if (b.aAcquitter <= b.acquis || b.abonnee !== gen) continue;
      ws!.send(message(LU, b.octets, b.lecture, enU64(b.aAcquitter)));
      b.acquis = b.aAcquitter;
    }
  }

  function arreter(r: "ferme" | "autre_onglet") {
    if (fin) return;
    fin = r;
    removeEventListener("online", enLigne);
    document.removeEventListener("visibilitychange", visibilite);
    rejeter(new Error(r));
    for (const t of [reconnexion, ouverture, minuteurDepot, ...[...boites.values()].map((b) => b.relance)]) clearTimeout(t);
    const s = ws;
    ws = null;
    s?.close(1000);
    if (r === "autre_onglet") void d.signaler({ sorte: "autre_onglet" });
  }

  /** Boîte retirée de cette connexion et des suivantes : trames en attente jetées, plus de dépôt ni d'acquittement. */
  function lacher(b: Boite) {
    boites.delete(b.hex);
    b.file = [];
    b.abonnee = b.pret = 0;
    clearTimeout(b.relance);
    aAcquitter.delete(b);
    aDeposer.delete(b);
  }

  const pret = (boite: string) => ouvert() && boites.get(boite)?.pret === gen;

  return {
    abonner(boite, lecture, depuis) {
      if (fin || suspendues.has(boite)) return;
      const x = boites.get(boite);
      if (x) {
        if (egal(x.lecture, lecture) && x.curseur === depuis) return;
        x.lecture = lecture;
        x.curseur = depuis;
        x.aAcquitter = 0;
        if (ws) renouveler();
        return;
      }
      const b: Boite = { hex: boite, octets: deHex(boite), lecture, curseur: depuis, file: [], occupe: false, abonnee: 0, pret: 0, aAcquitter: 0, acquis: 0, enVol: null, relance: undefined, echecs: 0 };
      boites.set(boite, b);
      if (ws) abonnerSur([b]);
      else if (reconnexion === undefined) connecter();
    },
    async envoyer(boite, id) {
      if (fin) throw new Error(fin);
      const e = envoiDe(boite, id);
      if (!e) throw new Error("envoi_absent");
      const b = boites.get(boite);
      if (b) pousser(b);
      else if (!suspendues.has(boite)) throw new Error("non_abonne");
    },
    oublier(boite) {
      const b = boites.get(boite);
      if (b) lacher(b);
    },
    etatEnvoi(id) {
      for (const c of d.etat.conversations.values()) {
        const e = c.envois.find((x) => x.id === id);
        if (e) return Date.now() - e.depuis >= REMIS_MS ? "pas_encore_remis" : "envoi";
      }
      return "depose";
    },
    async creer(ecriture, lecteurs, jeton) {
      const d = await demander(CREER, ecriture, [lecteurs.length], ...lecteurs, enU16(jeton?.length ?? 0), jeton ?? []);
      if (d.length !== 16) throw invalide();
      return d;
    },
    async poserPoint(ecriture, point) {
      if ((await demander(POSER_POINT, ecriture, point)).length !== 0) throw invalide();
    },
    async lirePoint(ecriture) {
      let d: Uint8Array;
      try {
        d = await demander(LIRE_POINT, ecriture);
      } catch (e) {
        if (e instanceof Error && e.message === "no_point") return "absent";
        if (e instanceof Error && e.message === "boite_inconnue") return "inconnue";
        throw e;
      }
      const epoque = d.length === TAILLE_POINT ? u64(d, 4) : null;
      if (epoque === null) throw invalide();
      return { epoque, point: d };
    },
    pret,
    volatil(boite, trame) {
      if (!pret(boite)) return false;
      ws!.send(message(VOLATIL, d.etat.conversations.get(boite)!.ecriture, trame));
      return true;
    },
    async relais(boite) {
      const b = boites.get(boite);
      if (!b) throw new Error("non_abonne");
      const r = await demander(RELAIS, b.octets, b.lecture);
      let x: Relais | null = null;
      try {
        x = lireRelais(JSON.parse(new TextDecoder().decode(r)) as Record<string, unknown>);
      } catch {
        // pas du JSON : refusé plus bas
      }
      if (x === null) throw invalide();
      return x;
    },
    fermer: () => arreter("ferme"),
  };
}
