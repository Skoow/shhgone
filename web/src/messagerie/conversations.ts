// Conversations à deux sur les boîtes (plan du transport, tâche 10 ; décisions 1, 5, 9, 10, 13, 17,
// 18, 22, 23, 24) : relie le moteur (contacts/moteur.ts), l'état de l'appareil (etat.ts) et le
// transport (transport.ts). Chargé avec les contacts, jamais au chargement d'une page.
// - Une opération à la fois par conversation (`op`) : changement de l'état MLS, puis écriture de
//   l'état (MLS, boîte d'envoi, curseur, d'un bloc), puis seulement dépôt (« gardé avant envoyé ») ;
//   une opération ratée oublie la conversation en mémoire, relue de l'état écrit à la suivante.
// - `S_conv` et l'`ik` de l'autre vont au coffre privé avant tout dépôt dans la boîte (création
//   chez A, acceptation chez B). Une conversation acceptée revient par le point de reprise
//   (`revenir`, même identité d'appareil, relue du coffre par contacts.ts) : état absent (base
//   perdue, nouvel appareil, page coupée avant l'état), illisible, `trou` ou entrée perdue. Au
//   retour, notre commit externe part en premier, puis nos messages en attente, rechiffrés depuis
//   leur clair à l'époque atteinte, puis notre profil si l'état était absent ; ceux mis en boîte
//   pendant le retour restent gardés (`retenus`) jusqu'à l'écho du commit externe. Au retour de
//   l'autre (son commit externe, appliqué), nos messages de l'époque qu'il quitte, en attente ou
//   déjà remis (`recents`), sont rechiffrés et renvoyés : il n'a jamais eu cette époque.
// - Demande en cours (A, pas encore acceptée) : rien n'est déposé dans la boîte avant le profil de
//   B, jamais de retour par le point (le profil de B, chiffré à l'époque 1, deviendrait illisible).
//   État illisible ou trou : la demande est laissée ; elle ne bloque pas une nouvelle demande d'une
//   autre page (seule une demande faite dans cette page la bloque), qui remplace son `S_conv` au
//   coffre ; la demande remplacée reste écoutée jusqu'à son abandon (son profil la remet au coffre).
//   Avant l'acceptation, seul le profil est lu ; son pseudo, déclaré par B, n'est pas gardé : le
//   contact prend celui de la recherche (annuaire), "" par un QR. Jamais acceptée après
//   `ABANDON_DEMANDE_MS`, ou boîte inconnue à l'abonnement : abandonnée (`S_conv` retiré du coffre
//   s'il est le sien, état effacé, plus abonnée).
// - Retour borné : point relu pendant `RETOUR_MAX_MS` au plus depuis le premier échec répondu par le
//   serveur (une coupure réseau ne compte pas ; gardé dans l'état, enregistrement minimal sans état ici : la borne survit au rechargement), ou jusqu'à `INCONNUE_MAX` réponses
//   « boîte inconnue » de suite ; ensuite la conversation est gardée `perdue` (même sans état ici),
//   plus abonnée, ses envois rendent `perdue` et ses opérations finissent par l'erreur `perdue`.
// - B garde l'acceptation avec « profil dû », refait à l'ouverture si la page est coupée avant ; B
//   se met à jour aussitôt après (décision 18) ; ensuite, Commit de soi toutes les heures si des
//   messages sont passés depuis le précédent. Point de reprise posé après chaque Commit fusionné,
//   le nôtre ou celui de l'autre, renvoyé jusqu'au succès.
// - Trame refusée par le moteur (illisible, hostile, ou refus imprévu) : seul son curseur est écrit,
//   sauf, pour une conversation acceptée, une époque à venir (Commit manqué : retour par le point)
//   et le retour d'un autre appareil du compte (statut `autre_appareil`, voir `recevoir`).
// - Module du salon cassé (`salon_casse`) ou état impossible à écrire : arrêt, statut montré ;
//   jamais de reconnexion sans fin.
// - Rattrapage d'une boîte fini (`aJour`) : un message en attente de plus d'une époque de retard est
//   rechiffré depuis son clair (après les envois restants), un Commit d'une époque passée retiré.
// - Copies en clair (boîte d'envoi, `recents`, `retenus`) effacées à l'échéance de leur minuteur
//   (etat.ts, `purgerClairs`) : à l'ouverture, à chaque écriture et par une minuterie sur la plus
//   proche échéance (une horloge reculée n'efface qu'à l'écriture suivante) ; purge ratée : refaite
//   après une attente doublée jusqu'à 60 s. Un envoi échu garde ses trames ; à rechiffrer, il est
//   retiré, gardé `expire` (aussi un message remis dont la copie gardée pour un retour est échue :
//   l'autre ne l'aura jamais).
// - Messages d'appel (`signalerAppel`, conception §9) : trames volatiles, relayées en direct et
//   jamais rangées. Chiffrées comme un message, l'état écrit AVANT l'envoi (une clé de message ne
//   sert qu'une fois, même si la page est coupée) ; perdues si l'autre n'écoute pas. Reçues d'un
//   contact seulement ; tout autre contenu volatil est ignoré, un refus du moteur aussi.
// - `conflit` (un autre onglet a pris la messagerie) : arrêt, statut `autre_onglet` (« Messagerie
//   ouverte dans un autre onglet »). Arrêt : `fermer()` (transport d'abord) avant `Etat.fermer()` ;
//   « Se déconnecter » (account/persist.ts, `effacer`) les fait dans cet ordre avant d'effacer.
// SECRETS : `S_conv` (coffre, moteur) et le clair des envois (état chiffré), jamais journalisés.
import type { Net } from "../account/api";
import type { Coffre, CoffrePrive } from "../account/vaults";
import type { Conversation, IdentiteCompte, Minuteur4, MoteurContacts, Recu } from "../contacts/moteur";
import type { Relais } from "../appel/relais";
import { egal, hex } from "../engine/pure";
import type { MessageAppel } from "../salon/appel";
import { loadSalonEngine, type SalonEngine } from "../salon/engine";
import { echeance, echu, MINUTEURS_ENVOI, purgerClairs, type ConvGardee, type Envoi, type Etat, type MinuteurEnvoi } from "./etat";
import { ouvrirTransport, type EtatEnvoi, type Signal } from "./transport";

export type Deps = {
  net: Net;
  etat: Etat;
  coffre: Coffre<CoffrePrive>;
  moteur: MoteurContacts;
  /** Identité d'appareil (celle de nos feuilles). */
  identite: IdentiteCompte;
  /** Pseudo du compte, porté par le profil (simple signal d'acceptation chez l'autre). */
  pseudo: () => string;
  /**
   * Chez A, à l'acceptation par B : contact et `S_conv` (hex) de cette conversation écrits au coffre
   * d'une seule écriture (le coffre désigne toujours la conversation acceptée).
   */
  ajouterContact: (ik: Uint8Array, pseudo: string, verifie: boolean, sConv: string) => Promise<void>;
  /**
   * Message de l'autre (enveloppe du salon, octets) ; jamais avant l'acceptation. Attendu avant
   * l'écriture du curseur : remis au moins une fois (rejet : rien d'écrit, la trame est relue et
   * remise de nouveau ; l'appelant écarte le doublon par l'`id` de l'enveloppe).
   */
  recu?: (ik: Uint8Array, donnees: Uint8Array, minuteur: Minuteur4) => Promise<void>;
  /** Message d'appel d'un contact. */
  appel?: (ik: Uint8Array, m: MessageAppel) => void;
};

/**
 * Arrêtée dans cet onglet : `autre_onglet` (« Messagerie ouverte dans un autre onglet ») ;
 * `autre_appareil` (« Messagerie ouverte sur un autre appareil », la rouvrir ici la reprend) ;
 * `moteur_casse` (module du salon arrêté par une panique) et `stockage` (état impossible à écrire,
 * `ECHECS` fois de suite) : « Recharger ».
 */
export type Statut = "ouverte" | "autre_onglet" | "autre_appareil" | "moteur_casse" | "stockage" | "fermee";
/**
 * `refuse_trame`, `refuse_boite` : dépôt refusé par le serveur (raison du refus), l'envoi est
 * retiré avec ses copies en clair (remise finale, gardée dans l'état : `refuses`) ; `refuse_boite` aussi pour un
 * envoi gardé d'une boîte refusée à l'abonnement, jusqu'au rattrapage suivant ; `boite_suspendue` :
 * envoi gardé d'une boîte suspendue jusqu'à la prochaine ouverture (trame reçue impossible à
 * traiter) ; `expire` : minuteur fini avant la remise, à rechiffrer sans clair, retiré.
 */
export type Remise = EtatEnvoi | "refuse_boite" | "refuse_trame" | "boite_suspendue" | "expire" | "perdue";
/** Demande envoyée : pas encore acceptée, ou abandonnée dans cette page (son état est effacé). */
export type Sortante = "en_attente" | "abandonnee";
export type Messagerie = Awaited<ReturnType<typeof ouvrirConversations>>;

const HEURE = 3_600_000;
/** Retour par le point : essais pendant 24 h au plus, ou jusqu'à 3 « boîte inconnue » de suite. */
export const RETOUR_MAX_MS = 86_400_000;
export const INCONNUE_MAX = 3;
/** Demande jamais acceptée : abandonnée après 29 jours (sa boîte vide est purgée entre 29 et 30 jours, au jour UTC du serveur). */
export const ABANDON_DEMANDE_MS = 29 * 24 * HEURE;
const TIC = 60_000;
const ATTENTE_MIN = 1000;
const ATTENTE_POINT = 60_000;
/** Erreurs qui passent d'elles-mêmes : l'opération est refaite plus tard, et ne dit rien de la boîte. */
const PASSAGERES = ["reseau", "limite", "boite_pleine"];
const ATTENTE_RETOUR = HEURE;
/** Écritures de l'état ratées de suite (hors `conflit`) avant l'arrêt `stockage`. */
const ECHECS = 3;
/** Essais de la création de boîte et du dépôt de la demande. */
const ESSAIS = 5;
/** En-tête d'un message d'appel : volatil, aucun minuteur à suivre. */
const VOLATIL = { volatil: true, minuteur: 1 } as const;
const CONTROLE = { volatil: false, minuteur: 0 } as const;
/** Enveloppes reçues retenues par conversation (doublons d'un retour). */
const VUS = 1000;
/** Envois `expire` retenus par conversation. */
const EXPIRES = 100;
/** Plus longue attente d'une minuterie (2^31 − 1 ms). */
const MAX_MINUTERIE = 2 ** 31 - 1;
/** Point de reprise inutilisable : on attend un point d'une époque plus haute. */
const POINT_REFUSE = ["point_invalide", "suite_refusee", "non_membre", "certificat_invalide"];

const unhex = (s: string) => new Uint8Array(s.match(/../g)!.map((x) => parseInt(x, 16)));
const tirerId = () => hex(crypto.getRandomValues(new Uint8Array(16)));
const code = (e: unknown) => (e instanceof Error ? e.message : "");

/** Coffre avec la conversation (`ik`, `S_conv`, hex), qui remplace celle du même `ik`. */
export function avecConversation(p: CoffrePrive, ik: string, sConv: string): CoffrePrive {
  return { ...p, conversations: [...(p.conversations ?? []).filter((c) => c.ik !== ik), { ik, sConv }] };
}

export async function ouvrirConversations(d: Deps) {
  const M = d.moteur;
  const S: SalonEngine = await loadSalonEngine();
  /** Conversations relues de l'état (par boîte, hex). */
  const convs = new Map<string, Conversation>();
  const files = new Map<string, Promise<unknown>>();
  /** Demandes faites dans cette page (`ik` hex) : une seconde vers le même compte est refusée. */
  const demandees = new Set<string>();
  /** Demandes abandonnées dans cette page (`ik` hex). */
  const abandonnees = new Set<string>();
  const points = new Map<string, ReturnType<typeof setTimeout>>();
  /** Boîtes refusées à l'abonnement (jusqu'au rattrapage suivant), suspendues. */
  const refusees = new Set<string>();
  const suspendues = new Set<string>();
  let purge: ReturnType<typeof setTimeout> | undefined;
  let attentePurge = ATTENTE_MIN;
  const sommeils = new Set<() => void>();
  /** Boîtes rattrapées depuis l'ouverture (`aJour`) : ce qui suit arrive en direct. */
  const rattrapees = new Set<string>();
  let statut: Statut = "ouverte";
  let echecs = 0;

  function dormir(ms: number): Promise<void> {
    return new Promise((ok) => {
      const fin = () => {
        clearTimeout(t);
        sommeils.delete(fin);
        ok();
      };
      const t = setTimeout(fin, ms);
      sommeils.add(fin);
    });
  }

  /** Boîtes dont le retour attend un point utilisable (file `seq` tenue). */
  const enRetour = new Set<string>();

  /** Une opération à la fois par boîte, dans l'ordre d'appel ; module du salon cassé : arrêt. */
  function seq<T>(boite: string, f: () => Promise<T>): Promise<T> {
    const p = (files.get(boite) ?? Promise.resolve()).then(f);
    files.set(
      boite,
      p.catch((e: unknown) => {
        if (code(e) === "salon_casse") arreter("moteur_casse");
      }),
    );
    return p;
  }

  /**
   * Écriture de l'état (aussi celles du transport), copies en clair échues effacées ; puis
   * minuterie réglée sur la plus proche échéance. `ECHECS` ratées de suite : arrêt.
   */
  function ecrire(boite: string, maj: (g: ConvGardee | undefined) => ConvGardee): Promise<void> {
    return d.etat.ecrire(boite, (g) => purgerClairs(maj(g), Date.now())).then(
      () => {
        echecs = 0;
        planifier();
      },
      (e: unknown) => {
        if (code(e) !== "conflit" && ++echecs >= ECHECS) arreter("stockage");
        throw e;
      },
    );
  }

  function planifier(apres = -Infinity) {
    clearTimeout(purge);
    if (statut !== "ouverte") return;
    let t = Infinity;
    for (const g of d.etat.conversations.values()) for (const e of [...g.envois, ...g.recents, ...(g.retenus ?? [])]) if (e.clair !== null && e.echeance > apres) t = Math.min(t, e.echeance);
    if (t !== Infinity) purge = setTimeout(purger, Math.min(Math.max(t - Date.now(), 0), MAX_MINUTERIE));
  }

  /**
   * Conversations avec une copie échue réécrites (l'écriture efface et replanifie) ; échec : refaite
   * plus tard. Hors de `seq` : un retour par le point la tient jusqu'à 24 h.
   */
  function purger() {
    const t = Date.now();
    planifier(t);
    for (const [boite, g] of d.etat.conversations)
      if (purgerClairs(g, t) !== g) {
        ecrire(boite, (x) => {
          if (!x) throw new Error("conversation_inconnue"); // effacée entre-temps
          return x;
        }).then(
          () => void (attentePurge = ATTENTE_MIN),
          (e: unknown) => {
            if (code(e) === "conflit") arreter("autre_onglet");
            if (statut !== "ouverte") return;
            clearTimeout(purge);
            purge = setTimeout(purger, attentePurge);
            attentePurge = Math.min(attentePurge * 2, ATTENTE_POINT);
          },
        );
      }
  }

  function charger(boite: string, g: ConvGardee): Conversation | null {
    let c = convs.get(boite);
    if (c) return c;
    // Enregistrement minimal (retour sans état ici) : rien à importer.
    if (g.mls.length === 0) return null;
    try {
      c = M.importerConversation(g.mls);
    } catch (e) {
      if (code(e) === "etat_illisible") return null;
      throw e;
    }
    convs.set(boite, c);
    return c;
  }

  function oublier(boite: string) {
    convs.get(boite)?.free();
    convs.delete(boite);
  }

  function arreter(s: Statut) {
    if (statut !== "ouverte") return;
    statut = s;
    clearInterval(tic);
    clearTimeout(purge);
    for (const t of points.values()) clearTimeout(t);
    for (const f of [...sommeils]) f();
    transport.fermer();
  }

  /** `f` sur la conversation de `boite` ; en cas d'échec, la conversation est relue de l'état écrit. */
  function op<T>(boite: string, f: (c: Conversation, g: ConvGardee) => Promise<T>): Promise<T> {
    return seq(boite, async () => {
      if (statut !== "ouverte") throw new Error(statut);
      const g = d.etat.conversations.get(boite);
      if (g?.perdue) throw new Error("perdue");
      const c = g && charger(boite, g);
      if (!c) throw new Error("conversation_inconnue");
      try {
        return await f(c, g);
      } catch (e) {
        oublier(boite);
        if (code(e) === "conflit") arreter("autre_onglet");
        throw e;
      }
    });
  }

  /**
   * État de `c` écrit avec `maj` (appliqué à l'état gardé courant) ; les messages qu'il met en boîte
   * vont aussi aux `recents`, qui ne gardent que ceux de l'époque courante.
   */
  function garder(boite: string, c: Conversation, maj: (g: ConvGardee) => Partial<ConvGardee>): Promise<void> {
    const mls = c.exporter();
    const ep = c.epoque();
    return ecrire(boite, (g) => {
      const x = { ...g!, ...maj(g!), mls };
      const neufs = x.envois.filter((e) => e.clair !== null && !g!.envois.some((v) => v.id === e.id)).map((e) => ({ ...e, trames: [] }));
      return { ...x, recents: [...x.recents, ...neufs].filter((e) => e.epoque >= ep) };
    });
  }

  /**
   * Clairs de `l` rechiffrés à l'époque courante de `c` (un par clair, dans l'ordre) ; `echus` :
   * messages dont le minuteur est fini (sans clair), retirés au lieu d'être rechiffrés.
   */
  function rechiffrer(c: Conversation, l: Envoi[]): { refaits: Envoi[]; echus: string[] } {
    const t = Date.now();
    const vus = new Set<string>();
    const vifs = l.filter((e) => e.clair !== null && !echu(e, t));
    return {
      refaits: vifs.filter((e) => !vus.has(hex(e.clair!)) && vus.add(hex(e.clair!))).map((e) => ({ ...chiffrer(c, e.clair!, e.minuteur), depuis: e.depuis, echeance: e.echeance, profil: e.profil })),
      echus: l.filter((e) => e.minuteur !== 0 && !vifs.includes(e)).map((e) => e.id),
    };
  }

  const expirer = (g: ConvGardee | undefined, echus: string[]) => [...(g?.expires ?? []), ...echus].slice(-EXPIRES);

  /** Conversation neuve gardée telle que `c` l'a faite. */
  const nouvelle = (c: Conversation, o: Pick<ConvGardee, "accepte" | "qr" | "maj" | "pseudo" | "profil">): ConvGardee => ({
    ikAutre: c.ikAutre(),
    boite: c.boite(),
    ecriture: c.ecriture(),
    lecture: c.lecture(),
    mls: c.exporter(),
    curseur: 0,
    envois: [],
    actif: false,
    retenus: null,
    recents: [],
    expires: [],
    refuses: [],
    vus: [],
    perdue: false,
    cree: Date.now(),
    retourDepuis: null,
    ...o,
  });

  /** Message `clair` (enveloppe du salon) chiffré à l'époque courante de `c`. */
  function chiffrer(c: Conversation, clair: Uint8Array, minuteur: number): Envoi {
    const depuis = Date.now();
    return { id: tirerId(), trames: c.sceller({ volatil: false, minuteur: minuteur as Minuteur4 }, c.envoyer(d.identite, clair)), depuis, echeance: echeance(minuteur, depuis), epoque: c.epoque(), clair, minuteur, profil: false };
  }

  /** Commit (sans clair) mis en boîte. */
  function sceller(c: Conversation, commit: Uint8Array): Envoi {
    const depuis = Date.now();
    return { id: tirerId(), trames: c.sceller(CONTROLE, commit), depuis, echeance: depuis, epoque: c.epoque(), clair: null, minuteur: 0, profil: false };
  }

  /** Profil (enveloppe du salon) chiffré : le premier message de B, qui porte l'acceptation. */
  const profil = (c: Conversation): Envoi => ({
    ...chiffrer(c, S.encoder({ id: crypto.getRandomValues(new Uint8Array(16)), heureMs: Date.now(), regle: 0, message: { k: "profil", pseudo: d.pseudo(), couleur: 0, avatar: null } }), 1),
    profil: true,
  });

  /** Enveloppe du salon lue : profil ou non, `id` (hex) ; illisible : null. */
  function lire(donnees: Uint8Array): { profil: boolean; id: string } | null {
    try {
      const e = S.decoder(donnees);
      return { profil: e.message.k === "profil", id: hex(e.id) };
    } catch {
      return null;
    }
  }

  /**
   * `f`, refaite (attente doublée jusqu'à 60 s, `ESSAIS` fois au plus : chaque essai dépense un
   * jeton `demande`) tant que le réseau coupe (ou que le serveur dit `limite` : à refaire) et que
   * la messagerie est ouverte.
   */
  async function insister<T>(f: () => Promise<T>): Promise<T> {
    for (let essai = 1, attente = ATTENTE_MIN; ; essai++, attente = Math.min(attente * 2, ATTENTE_POINT)) {
      try {
        return await f();
      } catch (e) {
        if ((code(e) !== "reseau" && code(e) !== "limite") || statut !== "ouverte" || essai === ESSAIS) throw e;
      }
      await dormir(attente);
      if (statut !== "ouverte") throw new Error(statut);
    }
  }

  async function deposer(boite: string, id: string): Promise<void> {
    try {
      await transport.envoyer(boite, id);
    } catch (e) {
      if (code(e) !== "autre_onglet" && code(e) !== "ferme") throw e;
    }
  }

  /**
   * Point de reprise de l'époque courante, renvoyé (attente doublée jusqu'à 60 s) jusqu'au succès
   * si l'erreur est passagère ; refus du moteur (Commit en attente : le point suit sa fusion ; autre : abandonné jusqu'au Commit
   * suivant).
   */
  function poserPoint(boite: string, attente = ATTENTE_MIN) {
    clearTimeout(points.get(boite));
    points.delete(boite);
    const c = convs.get(boite);
    const g = d.etat.conversations.get(boite);
    if (!c || !g || statut !== "ouverte") return;
    let p: Uint8Array;
    try {
      p = c.point(d.identite);
    } catch {
      return;
    }
    transport.poserPoint(g.ecriture, p).catch((e: unknown) => {
      if (!PASSAGERES.includes(code(e))) return;
      points.set(
        boite,
        setTimeout(() => poserPoint(boite, Math.min(attente * 2, ATTENTE_POINT)), attente),
      );
    });
  }

  async function mettreAJour(boite: string, c: Conversation): Promise<void> {
    let commit: Uint8Array;
    try {
      commit = c.mettreAJour(d.identite);
    } catch (e) {
      if (code(e) === "commit_en_cours") return;
      throw e;
    }
    const envoi = sceller(c, commit);
    await garder(boite, c, (g) => ({ envois: [...g.envois, envoi], actif: false, maj: envoi.depuis }));
    await deposer(boite, envoi.id);
  }

  /** B : profil dû mis en boîte, déposé, puis mise à jour (décision 18). */
  function deposerProfil(boite: string): Promise<void> {
    return op(boite, async (c, g) => {
      if (!g.profil) return;
      const envoi = profil(c);
      await garder(boite, c, (x) => ({ envois: [...x.envois, envoi], actif: true, profil: false }));
      await deposer(boite, envoi.id);
      await mettreAJour(boite, c);
    });
  }

  const contact = (ik: string) => d.coffre.valeur.contacts?.some((x) => x.ik === ik) ?? false;

  function boiteDeSConv(sConv: string): string {
    const s = unhex(sConv);
    try {
      return hex(M.clesBoite(s).boite);
    } finally {
      s.fill(0);
    }
  }

  /** Boîte (hex) de la conversation de `ik` (hex) gardée au coffre, sinon null. */
  function boiteDuCoffre(ik: string): string | null {
    const x = d.coffre.valeur.conversations?.find((c) => c.ik === ik);
    return x === undefined ? null : boiteDeSConv(x.sConv);
  }

  /** Demande en cours encore la nôtre (son `S_conv` est celui du coffre) ; sinon remplacée ou ratée. */
  const courante = (boite: string, g: ConvGardee) => g.accepte || boiteDuCoffre(hex(g.ikAutre)) === boite;

  function sConvDe(ik: Uint8Array): Uint8Array {
    const x = d.coffre.valeur.conversations?.find((c) => c.ik === hex(ik));
    if (x === undefined) throw new Error("s_conv_absent");
    return unhex(x.sConv);
  }

  /** Curseur seul écrit (trame refusée sans conversation lisible). */
  const curseurSeul = (boite: string, rang: number) => ecrire(boite, (g) => ({ ...g!, curseur: rang }));

  /** Boîte oubliée ici : conversation libérée, point et transport arrêtés. */
  function lacher(boite: string) {
    oublier(boite);
    clearTimeout(points.get(boite));
    points.delete(boite);
    transport.oublier(boite);
  }

  /**
   * Conversation acceptée sans état ici : enregistrement minimal, les seules clés de sa boîte (`mls`
   * vide) ; notre profil reste dû (l'autre peut ne jamais l'avoir eu).
   */
  function minimale(ik: Uint8Array, b: Uint8Array, ecriture: Uint8Array): ConvGardee {
    const vide = new Uint8Array(0);
    return { ikAutre: ik, boite: b, ecriture, lecture: vide, mls: vide, curseur: 0, envois: [], accepte: true, qr: false, actif: false, maj: 0, pseudo: "", profil: true, retenus: null, recents: [], expires: [], refuses: [], vus: [], perdue: false, cree: Date.now(), retourDepuis: null };
  }

  /** Retour impossible : conversation gardée `perdue`, lâchée ; rejette `perdue`. */
  async function perdre(ik: Uint8Array, b: Uint8Array, ecriture: Uint8Array): Promise<never> {
    const boite = hex(b);
    await ecrire(boite, (x) => ({ ...(x ?? minimale(ik, b, ecriture)), perdue: true }));
    lacher(boite);
    throw new Error("perdue");
  }

  /**
   * Retour d'une conversation acceptée par le point de reprise (`S_conv` du coffre) d'une époque
   * strictement supérieure à `apres` : point lu jusqu'à en avoir un (attente doublée jusqu'à une
   * heure ; `RETOUR_MAX_MS` après le premier échec gardé, ou après `INCONNUE_MAX` « boîte inconnue » de suite : `perdre`),
   * lecteurs reposés. Gardés d'un bloc : la conversation, notre commit externe, puis nos messages
   * en attente ou retenus d'un retour perdu, rechiffrés à l'époque atteinte (jamais déposés avant
   * ce commit), puis notre profil si l'état était absent (page coupée entre le coffre et l'état chez
   * B, ou nouvel appareil) ; puis déposés dans cet ordre. `curseur` : rang déjà traité.
   */
  async function retour(ik: Uint8Array, apres: number, curseur?: number): Promise<void> {
    const s = sConvDe(ik);
    const { boite: b, ecriture } = M.clesBoite(s);
    const boite = hex(b);
    let r: { conversation: Conversation; commit: Uint8Array } | undefined;
    try {
      let debut = d.etat.conversations.get(boite)?.retourDepuis ?? null;
      for (let attente = ATTENTE_MIN, inconnues = 0; ; attente = Math.min(attente * 2, ATTENTE_RETOUR)) {
        if (statut !== "ouverte") throw new Error(statut);
        // Sans vraie réponse du serveur, on ne sait rien de la boîte : l'essai n'est pas compté.
        let compte = true;
        const p = await transport.lirePoint(ecriture).catch((e: unknown) => {
          compte = !PASSAGERES.includes(code(e));
          return null;
        });
        if (statut !== "ouverte") throw new Error(statut); // arrêt pendant la lecture : rien n'est compté
        if (p === "inconnue") inconnues++;
        else if (p !== null) inconnues = 0;
        if (typeof p === "object" && p !== null && p.epoque > apres) {
          try {
            r = M.revenir(d.identite, s, ik, p.point);
          } catch (e) {
            if (!POINT_REFUSE.includes(code(e))) throw e;
            apres = p.epoque;
          }
          if (r) {
            try {
              await transport.creer(ecriture, [r.conversation.lecture(), r.conversation.lectureAutre()]);
              break;
            } catch (e) {
              r.conversation.free();
              r = undefined;
              compte = !PASSAGERES.includes(code(e));
            }
          }
        }
        if (!compte) {
          enRetour.add(boite);
          await dormir(Math.min(attente, ATTENTE_POINT));
          continue;
        }
        if (debut === null) {
          const t = Date.now();
          await ecrire(boite, (x) => ({ ...(x ?? minimale(ik, b, ecriture)), retourDepuis: t }));
          debut = t;
        }
        if (inconnues >= INCONNUE_MAX || Date.now() - debut >= RETOUR_MAX_MS) break;
        enRetour.add(boite);
        await dormir(attente);
      }
    } finally {
      enRetour.delete(boite);
      s.fill(0);
    }
    if (r === undefined) return perdre(ik, b, ecriture);
    const { conversation: c, commit } = r;
    const g = d.etat.conversations.get(boite);
    let envois: Envoi[];
    try {
      const { refaits, echus } = rechiffrer(c, [...(g?.envois ?? []), ...(g?.retenus ?? [])]);
      if (g === undefined || g.profil) refaits.push(profil(c));
      envois = [sceller(c, commit), ...refaits];
      await ecrire(boite, (x) => ({
        ikAutre: ik,
        boite: b,
        ecriture,
        lecture: c.lecture(),
        mls: c.exporter(),
        curseur: curseur ?? x?.curseur ?? 0,
        envois,
        accepte: true,
        qr: x?.qr ?? false,
        actif: (x?.actif ?? false) || refaits.length > 0,
        maj: envois[0]!.depuis,
        pseudo: x?.pseudo ?? "",
        profil: false,
        retenus: refaits,
        recents: refaits.map((e) => ({ ...e, trames: [] })),
        expires: expirer(x, echus),
        refuses: x?.refuses ?? [],
        vus: x?.vus ?? [],
        perdue: false,
        cree: x?.cree ?? Date.now(),
        retourDepuis: null,
      }));
      if (statut !== "ouverte") throw new Error(statut);
    } catch (e) {
      c.free();
      throw e;
    }
    oublier(boite);
    convs.set(boite, c);
    const x = d.etat.conversations.get(boite)!;
    transport.abonner(boite, x.lecture, x.curseur);
    for (const e of envois) await deposer(boite, e.id);
  }

  /** Retour d'une conversation acceptée ; sans `S_conv` au coffre (coffre changé ailleurs) : curseur seul ; perdue : rien. */
  function retourOuCurseur(boite: string, g: ConvGardee, apres: number, rang: number): Promise<void> {
    return retour(g.ikAutre, apres, rang).catch((e: unknown) => {
      if (code(e) === "perdue") return;
      if (code(e) !== "s_conv_absent") throw e;
      return curseurSeul(boite, rang);
    });
  }

  async function recevoir(boite: string, rang: number, trame: Uint8Array): Promise<void> {
    await seq(boite, async () => {
      const g = d.etat.conversations.get(boite)!;
      const c = charger(boite, g);
      if (!c) return g.accepte ? retourOuCurseur(boite, g, -1, rang) : curseurSeul(boite, rang);
      let r: Recu | null;
      try {
        r = c.recevoirTrame(rang, trame);
      } catch (e) {
        const ep = c.epoque();
        oublier(boite);
        if (g.accepte) {
          // Un Commit de l'autre est passé avant notre retour : point d'une époque plus haute.
          if (code(e) === "entree_perdue") return retourOuCurseur(boite, g, ep - 1, rang);
          // Commit manqué (trame d'une époque à venir) : point d'une époque plus haute que la nôtre.
          if (code(e) === "epoque_perdue") return retourOuCurseur(boite, g, ep, rang);
          // Un autre appareil du compte est revenu par le point : relu au rattrapage (cet appareil
          // vient d'ouvrir la messagerie), il la reprend ; ensuite, il s'arrête, rien d'écrit (un
          // seul appareil à la fois). Rouvert, il la reprend, ici ou par `epoque_perdue` (même
          // lecteur que l'autre appareil : le serveur a pu passer ce commit).
          if (code(e) === "autre_appareil") {
            if (!rattrapees.has(boite)) return retourOuCurseur(boite, g, ep, rang);
            arreter("autre_appareil");
            throw e;
          }
        }
        if (code(e) === "salon_casse") throw e;
        // Illisible, hostile, ou refus imprévu du moteur : seul son curseur compte.
        return curseurSeul(boite, rang);
      }
      try {
        const message = r?.sorte === "message" ? r : null;
        const env = message && lire(message.donnees);
        const leProfil = env?.profil ?? false;
        const doublon = env !== null && g.vus.includes(env.id);
        if (leProfil && !g.accepte) {
          const s = c.sConv();
          const sConv = hex(s);
          s.fill(0);
          await d.ajouterContact(g.ikAutre, g.pseudo, g.qr, sConv);
        }
        const abandonne = r?.sorte === "commit" && r.notreAbandonne;
        const echo = r?.sorte === "commit" && r.deNous;
        // Retour de l'autre par le point : il n'a jamais eu l'époque quittée ; nos messages de
        // cette époque, en attente ou déjà remis, sont rechiffrés et renvoyés.
        if (message !== null && !leProfil && !doublon && g.accepte) await d.recu?.(g.ikAutre, message.donnees, message.minuteur);
        const ep = c.epoque();
        const re = r?.sorte === "commit" && r.externe && !r.deNous ? rechiffrer(c, [...g.recents, ...g.envois].filter((e) => e.epoque < ep).sort((x, y) => x.depuis - y.depuis)) : null;
        await garder(boite, c, (x) => ({
          curseur: rang,
          accepte: x.accepte || leProfil,
          actif: x.actif || message !== null,
          envois: re ? [...x.envois.filter((e) => e.epoque >= ep), ...re.refaits] : abandonne ? x.envois.filter((e) => e.minuteur !== 0) : x.envois,
          retenus: echo ? null : x.retenus,
          expires: expirer(x, re?.echus ?? []),
          vus: env !== null && !doublon ? [...x.vus, env.id].slice(-VUS) : x.vus,
          // Une trame lue : la conversation marche, un ancien retour raté ne compte plus.
          retourDepuis: null,
        }));
        for (const e of re?.refaits ?? []) await deposer(boite, e.id);
        if (r?.sorte === "commit") {
          if (abandonne) await mettreAJour(boite, c);
          poserPoint(boite);
        }
      } catch (e) {
        oublier(boite);
        throw e;
      }
    });
  }

  async function volatile(boite: string, trame: Uint8Array): Promise<void> {
    await op(boite, async (c, g) => {
      if (!g.accepte || g.retenus !== null || !contact(hex(g.ikAutre))) return;
      const r = c.recevoirTrame(0, trame);
      if (r.sorte !== "message") throw new Error("pas_un_message"); // l'état gardé est relu (op)
      await garder(boite, c, () => ({}));
      const m = messageAppel(r.donnees);
      if (m !== null) d.appel?.(g.ikAutre, m);
    }).catch(() => undefined);
  }

  function messageAppel(donnees: Uint8Array): MessageAppel | null {
    try {
      const m = S.decoder(donnees).message;
      return m.k === "appel_present" || m.k === "appel_fin" || m.k === "appel_signal" || m.k === "appel_sonne" || m.k === "appel_refus" ? m : null;
    } catch {
      return null;
    }
  }

  /** Rattrapage fini : refus oubliés, messages trop vieux rechiffrés (rangés en dernier), Commits passés retirés. */
  async function aJour(boite: string): Promise<void> {
    rattrapees.add(boite);
    refusees.delete(boite);
    if (!d.etat.conversations.has(boite)) return;
    await op(boite, async (c, g) => {
      const ep = c.epoque();
      const vieux = g.envois.filter((e) => (e.minuteur === 0 ? e.epoque < ep : e.epoque < ep - 1));
      if (vieux.length === 0) return;
      const { refaits, echus } = rechiffrer(c, vieux);
      const ids = new Set(vieux.map((e) => e.id));
      await garder(boite, c, (x) => ({ envois: [...x.envois.filter((e) => !ids.has(e.id)), ...refaits], expires: expirer(x, echus) }));
    });
  }

  /**
   * `fermeture` (4003, 4007) : comptée par le transport ; `envoi_refuse` : déjà gardé dans l'état
   * (`refuses`) ; `trop_de_boites` : rien (pas une boîte inconnue, la conversation reste).
   */
  async function signaler(s: Signal): Promise<void> {
    if (s.sorte === "autre_onglet") arreter("autre_onglet");
    else if (s.sorte === "refus") {
      refusees.add(s.boite);
      if (d.etat.conversations.get(s.boite)?.accepte === false) await abandonner(s.boite, true);
    } else if (s.sorte === "boite_suspendue") suspendues.add(s.boite);
    else if (s.sorte === "trou") {
      const boite = s.boite;
      await seq(boite, async () => {
        const g = d.etat.conversations.get(boite)!;
        // Demande en cours : pas de retour ; retour déjà fait : il attend l'écho de son commit.
        if (!g.accepte || g.retenus !== null) return;
        // Une époque de retard admise : notre dernier point a pu ne pas être posé.
        const c = charger(boite, g);
        const apres = c ? c.epoque() - 2 : -1;
        oublier(boite);
        await retour(g.ikAutre, apres).catch((e: unknown) => {
          if (code(e) !== "perdue" && code(e) !== "s_conv_absent") throw e;
        });
      });
    }
  }

  const echue = (g: ConvGardee) => !g.accepte && Date.now() - g.cree >= ABANDON_DEMANDE_MS;

  /**
   * Demande jamais acceptée échue (`inconnue` : sa boîte, à tout âge) : `S_conv` retiré du coffre
   * s'il est le sien, état effacé, lâchée ; une nouvelle demande au même compte est permise.
   * `signale` faux : pas montrée « abandonnée » (demande croisée remplacée par la sienne).
   */
  function abandonner(boite: string, inconnue = false, signale = true): Promise<void> {
    return seq(boite, async () => {
      const g = d.etat.conversations.get(boite);
      if (g === undefined || g.accepte || (!inconnue && !echue(g))) return;
      const ik = hex(g.ikAutre);
      if (courante(boite, g)) await d.coffre.ecrire((p) => ({ ...p, conversations: p.conversations?.filter((x) => x.ik !== ik || boiteDeSConv(x.sConv) !== boite) }));
      await d.etat.effacer(boite);
      lacher(boite);
      demandees.delete(ik);
      if (signale) abandonnees.add(ik);
    }).catch((e: unknown) => {
      if (code(e) === "conflit") arreter("autre_onglet");
    });
  }

  /** Demandes échues abandonnées ; Commit de soi des conversations acceptées et actives, une heure après le précédent. */
  function entretenir() {
    for (const [boite, g] of d.etat.conversations)
      if (echue(g)) void abandonner(boite);
      else if (g.accepte && g.actif && !g.perdue && Date.now() - g.maj >= HEURE) op(boite, async (c, x) => {
          // Rejugé à l'exécution : un retour a pu tenir la file des heures.
          if (Date.now() - x.maj >= HEURE) await mettreAJour(boite, c);
        }).catch(() => undefined);
  }

  d.etat.avantEffacer(() => fermer());
  const transport = ouvrirTransport({ net: d.net, etat: { conversations: d.etat.conversations, ecrire }, recevoir, volatile, relire: (b) => curseurSeul(b, 0), aJour, signaler });
  const tic = setInterval(entretenir, TIC);
  purger();

  for (const [boite, g] of d.etat.conversations) {
    // Perdue ; demande échue (abandonnée par `entretenir`). Une demande remplacée (redemande) est
    // écoutée jusque-là : son profil remet son S_conv au coffre (ajouterContact).
    if (g.perdue || echue(g)) continue;
    if (charger(boite, g)) {
      transport.abonner(boite, g.lecture, g.curseur);
      if (g.profil) deposerProfil(boite).catch(() => undefined);
    } else if (g.accepte) void seq(boite, () => retour(g.ikAutre, -1)).catch(() => undefined);
  }
  // Conversations du coffre sans état ici : celles d'un contact reviennent par le point.
  for (const x of d.coffre.valeur.conversations ?? []) {
    const boite = boiteDuCoffre(x.ik)!;
    if (contact(x.ik) && !d.etat.conversations.has(boite)) void seq(boite, () => retour(unhex(x.ik), -1)).catch(() => undefined);
  }
  entretenir();

  /** Boîte de la conversation avec `ik` : l'acceptée, sinon la demande en cours. */
  function boiteDe(ik: Uint8Array): string {
    let enCours: string | undefined;
    for (const [boite, g] of d.etat.conversations)
      if (egal(g.ikAutre, ik)) {
        if (g.accepte) return boite;
        if (courante(boite, g)) enCours = boite;
      }
    if (enCours === undefined) throw new Error("conversation_inconnue");
    return enCours;
  }

  return {
    statut: () => statut,

    /** Une conversation avec ce compte : acceptée (ici ou au coffre), ou demandée dans cette page ? */
    avec(ik: Uint8Array): boolean {
      const k = hex(ik);
      return demandees.has(k) || contact(k) || [...d.etat.conversations.values()].some((g) => g.accepte && egal(g.ikAutre, ik));
    },

    /**
     * A : conversation créée pour une demande (`pseudo` : celui de la recherche, "" par un QR ;
     * `qr` : QR de B scanné). `S_conv` au coffre, conversation gardée « pas encore acceptée », boîte
     * créée contre un jeton `demande` (`avecJeton`) avec nos deux lecteurs, demande déposée
     * (`deposerDemande`), puis abonnée, point posé. Coupure réseau : création et dépôt refaits, 5
     * fois au plus (une demande déposée deux fois est reconnue chez B à son empreinte). Refus net
     * sans dépôt peut-être arrivé : `S_conv` retiré du coffre (l'état gardé n'est plus celui d'une
     * demande en cours), `c` reste à l'appelant ; dépôt peut-être arrivé (coupure), ou messagerie
     * arrêtée pendant le dépôt : gardés, la demande reste en cours (suivie à la page suivante).
     */
    async creer(c: Conversation, o: { qr: boolean; pseudo: string }, avecJeton: <T>(f: (j: Uint8Array) => Promise<T>) => Promise<T>, deposerDemande: () => Promise<void>): Promise<void> {
      const ik = hex(c.ikAutre());
      const s = c.sConv();
      const sConv = hex(s);
      s.fill(0);
      abandonnees.delete(ik);
      const g = nouvelle(c, { accepte: false, qr: o.qr, maj: Date.now(), pseudo: o.pseudo, profil: false });
      const boite = hex(g.boite);
      await d.coffre.ecrire((p) => avecConversation(p, ik, sConv));
      const retirer = () => d.coffre.ecrire((p) => ({ ...p, conversations: p.conversations?.filter((x) => x.ik !== ik || x.sConv !== sConv) })).catch(() => undefined);
      try {
        await seq(boite, () => ecrire(boite, () => g));
        await insister(() => avecJeton((j) => transport.creer(c.ecriture(), [c.lecture(), c.lectureAutre()], j)));
      } catch (e) {
        await retirer();
        throw e;
      }
      let ambigu = false;
      try {
        await insister(() =>
          deposerDemande().catch((e: unknown) => {
            ambigu ||= code(e) === "reseau";
            throw e;
          }),
        );
      } catch (e) {
        if (!ambigu && statut === "ouverte") await retirer();
        throw e;
      }
      if (statut !== "ouverte") throw new Error(statut);
      demandees.add(ik);
      convs.set(boite, c);
      transport.abonner(boite, g.lecture, 0);
      poserPoint(boite);
    },

    /**
     * B : conversation acceptée (`S_conv` déjà au coffre avec le contact) : gardée avec le profil dû
     * (refait à la page suivante si celle-ci est coupée avant ; la mise à jour aussi, `maj` 0),
     * abonnée, profil déposé, puis mise à jour (décision 18). `c` appartient ensuite à la messagerie.
     */
    async rejoindre(c: Conversation): Promise<void> {
      const g = nouvelle(c, { accepte: true, qr: false, maj: 0, pseudo: "", profil: true });
      const boite = hex(g.boite);
      try {
        await seq(boite, () => ecrire(boite, () => g));
        if (statut !== "ouverte") throw new Error(statut);
      } catch (e) {
        c.free();
        throw e;
      }
      convs.set(boite, c);
      transport.abonner(boite, g.lecture, 0);
      await deposerProfil(boite);
    },

    /**
     * Message (enveloppe du salon, octets) pour `ik`, minuteur de `MINUTEURS_ENVOI` (sinon
     * `minuteur_refuse`) ; rend l'`id` de l'envoi, gardé avant d'être déposé (et retenu pendant un
     * retour). Avant l'acceptation : `non_acceptee`. Point de reprise attendu (jusqu'à 24 h) :
     * `retour_en_cours`, tout de suite, plutôt qu'un message gardé nulle part.
     */
    ecrire(ik: Uint8Array, donnees: Uint8Array, minuteur: MinuteurEnvoi): Promise<string> {
      if (!(MINUTEURS_ENVOI as readonly number[]).includes(minuteur)) return Promise.reject(new Error("minuteur_refuse"));
      const boite = boiteDe(ik);
      if (enRetour.has(boite)) return Promise.reject(new Error("retour_en_cours"));
      return op(boite, async (c, g) => {
        if (!g.accepte) throw new Error("non_acceptee");
        const envoi = chiffrer(c, donnees.slice(), minuteur);
        await garder(boite, c, (x) => ({ envois: [...x.envois, envoi], actif: true, retenus: x.retenus && [...x.retenus, envoi] }));
        await deposer(boite, envoi.id);
        return envoi.id;
      });
    },

    /**
     * Message d'appel pour le contact `ik` ; faux s'il ne peut pas partir maintenant (hors ligne,
     * retour en cours, rattrapage) : l'appelant réessaie. Les messages partent dans l'ordre des appels.
     */
    signalerAppel(ik: Uint8Array, m: MessageAppel): boolean {
      if (statut !== "ouverte" || !contact(hex(ik))) return false;
      const boite = boiteDe(ik);
      const g = d.etat.conversations.get(boite)!;
      if (!g.accepte || g.perdue || g.retenus !== null || enRetour.has(boite) || !transport.pret(boite)) return false;
      const clair = S.encoder({ id: crypto.getRandomValues(new Uint8Array(16)), heureMs: Date.now(), regle: 0, message: m });
      op(boite, async (c) => {
        const [trame] = c.sceller(VOLATIL, c.envoyer(d.identite, clair));
        await garder(boite, c, () => ({}));
        transport.volatil(boite, trame!);
      }).catch(() => undefined);
      return true;
    },

    /** Identifiants du relais pour un appel avec le contact `ik`. */
    async relais(ik: Uint8Array): Promise<Relais> {
      return transport.relais(boiteDe(ik));
    },

    /** Nos demandes en cours vers `ik` retirées sans être montrées abandonnées (demande croisée : la sienne a gagné). */
    async remplacee(ik: Uint8Array): Promise<void> {
      for (const [boite, g] of d.etat.conversations) if (!g.accepte && egal(g.ikAutre, ik)) await abandonner(boite, true, false);
    },

    /** Demande envoyée à `ik` (`en_attente`, `abandonnee`), sinon null. */
    sortante(ik: Uint8Array): Sortante | null {
      for (const [boite, g] of d.etat.conversations) if (!g.accepte && egal(g.ikAutre, ik) && courante(boite, g)) return "en_attente";
      return abandonnees.has(hex(ik)) ? "abandonnee" : null;
    },

    /** Où en est l'envoi `id` (à relire : aucun événement). */
    remise(id: string): Remise {
      for (const [boite, g] of d.etat.conversations) {
        if (g.expires.includes(id)) return "expire";
        const refus = g.refuses.find((r) => r.id === id);
        if (refus) return refus.raison === "boite" ? "refuse_boite" : "refuse_trame";
        if (g.perdue && g.envois.some((e) => e.id === id)) return "perdue";
        if (refusees.has(boite) && g.envois.some((e) => e.id === id)) return "refuse_boite";
        if (suspendues.has(boite) && g.envois.some((e) => e.id === id)) return "boite_suspendue";
      }
      return transport.etatEnvoi(id);
    },

    /** Arrêt : transport fermé, conversations libérées ; l'appelant ferme ensuite l'état. */
    fermer,
  };

  function fermer(): void {
    arreter("fermee");
    for (const c of convs.values()) c.free();
    convs.clear();
  }
}
