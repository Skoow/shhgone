// Conversations à deux sur les boîtes (plan du transport, tâche 10 ; décisions 1, 5, 9, 10, 13, 17,
// 18, 22, 23, 24) : relie le moteur (contacts/moteur.ts), l'état de l'appareil (etat.ts) et le
// transport (transport.ts). Chargé avec les contacts, jamais au chargement d'une page.
// - Une opération à la fois par conversation (`op`) : changement de l'état MLS, puis écriture de
//   l'état (MLS, boîte d'envoi, curseur, d'un bloc), puis seulement dépôt (« gardé avant envoyé ») ;
//   une opération ratée oublie la conversation en mémoire, relue de l'état écrit à la suivante.
// - `S_conv` et l'`ik` de l'autre vont au coffre privé avant tout dépôt dans la boîte (création
//   chez A, acceptation chez B) : un état absent (base perdue, nouvel appareil), illisible, un
//   `trou` ou une entrée perdue reviennent par le point de reprise (`revenir`, même identité
//   d'appareil, relue du coffre par contacts.ts).
// - A ne dépose rien avant l'acceptation, que porte le premier message de B (son profil) ; B se met
//   à jour aussitôt après (décision 18) ; ensuite, Commit de soi toutes les heures si des messages
//   sont passés depuis le précédent. Point de reprise posé après chaque Commit fusionné, le nôtre
//   ou celui de l'autre, renvoyé jusqu'au succès.
// - Rattrapage d'une boîte fini (`aJour`) : un message en attente de plus d'une époque de retard est
//   rechiffré depuis son clair, un Commit d'une époque passée retiré.
// - `conflit` (un autre onglet a pris la messagerie) : arrêt, statut `autre_onglet` (« Messagerie
//   ouverte dans un autre onglet »). Arrêt : `fermer()` (transport d'abord) avant `Etat.fermer()`.
// SECRETS : `S_conv` (coffre, moteur) et le clair des envois (état chiffré), jamais journalisés.
import { CompteError, type Net } from "../account/api";
import type { Coffre, CoffrePrive } from "../account/vaults";
import type { Conversation, IdentiteCompte, Minuteur4, MoteurContacts, Recu } from "../contacts/moteur";
import { loadSalonEngine, type SalonEngine } from "../salon/engine";
import * as api from "./api";
import type { ConvGardee, Envoi, Etat } from "./etat";
import { ouvrirTransport, type EtatEnvoi, type Signal } from "./transport";

export type Deps = {
  net: Net;
  etat: Etat;
  coffre: Coffre<CoffrePrive>;
  moteur: MoteurContacts;
  /** Identité d'appareil (celle de nos feuilles). */
  identite: IdentiteCompte;
  /** Pseudo du compte, porté par le profil que B envoie en acceptant. */
  pseudo: () => string;
  /** Contact écrit au coffre (chez A, à l'acceptation par B). */
  ajouterContact: (ik: Uint8Array, pseudo: string, verifie: boolean) => Promise<void>;
  /** Message de l'autre (enveloppe du salon, octets), état écrit. */
  recu?: (ik: Uint8Array, donnees: Uint8Array, minuteur: Minuteur4) => void;
};

/** `autre_onglet` : la messagerie s'est arrêtée dans cet onglet. */
export type Statut = "ouverte" | "autre_onglet" | "fermee";
/** `refuse` : la boîte ou l'envoi a été refusé par le serveur, l'envoi reste gardé. */
export type Remise = EtatEnvoi | "refuse";
export type Messagerie = Awaited<ReturnType<typeof ouvrirConversations>>;

const HEURE = 3_600_000;
const TIC = 60_000;
const ATTENTE_MIN = 1000;
const ATTENTE_POINT = 60_000;
const ATTENTE_RETOUR = HEURE;
const CONTROLE = { volatil: false, minuteur: 0 } as const;
/** Refus du moteur pour une trame : illisible ou hostile, seul son curseur compte. */
const REFUS = ["trame_corrompue", "en_tete_invalide", "mls_invalide", "commit_refuse", "certificat_invalide", "epoque_perdue", "non_membre", "suite_refusee"];
/** Point de reprise inutilisable : on attend un point d'une époque plus haute. */
const POINT_REFUSE = ["point_invalide", "suite_refusee", "non_membre", "certificat_invalide"];

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const unhex = (s: string) => new Uint8Array(s.match(/../g)!.map((x) => parseInt(x, 16)));
const egal = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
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
  /** Retour fait (`revenir`), écho de notre commit externe attendu : un `trou` ne le refait pas. */
  const enRetour = new Set<string>();
  const points = new Map<string, ReturnType<typeof setTimeout>>();
  /** Boîtes refusées à l'abonnement, envois refusés au dépôt. */
  const refusees = new Set<string>();
  const envoisRefuses = new Set<string>();
  const sommeils = new Set<() => void>();
  let statut: Statut = "ouverte";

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

  /** Une opération à la fois par boîte, dans l'ordre d'appel. */
  function seq<T>(boite: string, f: () => Promise<T>): Promise<T> {
    const p = (files.get(boite) ?? Promise.resolve()).then(f);
    files.set(
      boite,
      p.catch(() => undefined),
    );
    return p;
  }

  function charger(boite: string, g: ConvGardee): Conversation | null {
    let c = convs.get(boite);
    if (c) return c;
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
    for (const t of points.values()) clearTimeout(t);
    for (const f of [...sommeils]) f();
    transport.fermer();
  }

  /** `f` sur la conversation de `boite` ; en cas d'échec, la conversation est relue de l'état écrit. */
  function op<T>(boite: string, f: (c: Conversation, g: ConvGardee) => Promise<T>): Promise<T> {
    return seq(boite, async () => {
      if (statut !== "ouverte") throw new Error(statut);
      const g = d.etat.conversations.get(boite);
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

  /** État de `c` écrit avec `maj` (appliqué à l'état gardé courant). */
  function garder(boite: string, c: Conversation, maj: (g: ConvGardee) => Partial<ConvGardee>): Promise<void> {
    const mls = c.exporter();
    return d.etat.ecrire(boite, (g) => ({ ...g!, ...maj(g!), mls }));
  }

  /** Conversation neuve gardée telle que `c` l'a faite. */
  const nouvelle = (c: Conversation, o: Pick<ConvGardee, "accepte" | "qr" | "maj">): ConvGardee => ({
    ikAutre: c.ikAutre(),
    boite: c.boite(),
    ecriture: c.ecriture(),
    lecture: c.lecture(),
    mls: c.exporter(),
    curseur: 0,
    envois: [],
    actif: false,
    ...o,
  });

  async function deposer(boite: string, id: string): Promise<void> {
    try {
      await transport.envoyer(boite, id);
    } catch (e) {
      if (code(e) !== "autre_onglet" && code(e) !== "ferme") throw e;
    }
  }

  /** Point de reprise de l'époque courante, renvoyé (attente doublée jusqu'à 60 s) jusqu'au succès. */
  function poserPoint(boite: string, attente = ATTENTE_MIN) {
    clearTimeout(points.get(boite));
    points.delete(boite);
    const c = convs.get(boite);
    const g = d.etat.conversations.get(boite);
    if (!c || !g || statut !== "ouverte") return;
    let p: Uint8Array;
    try {
      p = c.point(d.identite);
    } catch (e) {
      // Commit en attente : le point suit sa fusion.
      if (code(e) === "commit_en_cours" || code(e) === "non_membre") return;
      throw e;
    }
    api.poserPoint(d.net, g.ecriture, c.epoque(), p).catch((e: unknown) => {
      if (e instanceof CompteError && e.code === "perime") return;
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
    const envoi: Envoi = { id: tirerId(), trames: c.sceller(CONTROLE, commit), depuis: Date.now(), epoque: c.epoque(), clair: null, minuteur: 0 };
    await garder(boite, c, (g) => ({ envois: [...g.envois, envoi], actif: false, maj: envoi.depuis }));
    await deposer(boite, envoi.id);
  }

  function sConvDe(ik: Uint8Array): Uint8Array {
    const x = d.coffre.valeur.conversations?.find((c) => c.ik === hex(ik));
    if (x === undefined) throw new Error("s_conv_absent");
    return unhex(x.sConv);
  }

  /**
   * Retour par le point de reprise (`S_conv` du coffre) d'une époque strictement supérieure à
   * `apres` : point lu jusqu'à en avoir un (attente doublée jusqu'à une heure), lecteurs reposés,
   * conversation et commit externe gardés, puis déposé. `curseur` : rang déjà traité.
   */
  async function retour(ik: Uint8Array, apres: number, curseur?: number): Promise<void> {
    const s = sConvDe(ik);
    const { boite: b, ecriture } = M.clesBoite(s);
    const boite = hex(b);
    let r: { conversation: Conversation; commit: Uint8Array } | undefined;
    try {
      for (let attente = ATTENTE_MIN; ; attente = Math.min(attente * 2, ATTENTE_RETOUR)) {
        if (statut !== "ouverte") throw new Error(statut);
        const p = await api.lirePoint(d.net, ecriture).catch(() => null);
        if (p !== null && p.epoque > apres) {
          try {
            r = M.revenir(d.identite, s, ik, p.point);
          } catch (e) {
            if (!POINT_REFUSE.includes(code(e))) throw e;
            apres = p.epoque;
          }
          if (r) {
            try {
              await api.creerBoite(d.net, ecriture, [r.conversation.lecture(), r.conversation.lectureAutre()]);
              break;
            } catch {
              r.conversation.free();
              r = undefined;
            }
          }
        }
        await dormir(attente);
      }
    } finally {
      s.fill(0);
    }
    const { conversation: c, commit } = r!;
    const envoi: Envoi = { id: tirerId(), trames: c.sceller(CONTROLE, commit), depuis: Date.now(), epoque: c.epoque(), clair: null, minuteur: 0 };
    const accepte = contact(hex(ik));
    try {
      await d.etat.ecrire(boite, (g) => ({
        ikAutre: ik,
        boite: b,
        ecriture,
        lecture: c.lecture(),
        mls: c.exporter(),
        curseur: curseur ?? g?.curseur ?? 0,
        // Nos Commits d'avant (et un commit externe d'un retour précédent) ne valent plus rien.
        envois: [...(g?.envois.filter((e) => e.clair !== null) ?? []), envoi],
        accepte: g?.accepte ?? accepte,
        qr: g?.qr ?? false,
        actif: g?.actif ?? false,
        maj: envoi.depuis,
      }));
    } catch (e) {
      c.free();
      throw e;
    }
    oublier(boite);
    convs.set(boite, c);
    enRetour.add(boite);
    const g = d.etat.conversations.get(boite)!;
    transport.abonner(boite, g.lecture, g.curseur);
    await deposer(boite, envoi.id);
  }

  const contact = (ik: string) => d.coffre.valeur.contacts?.some((x) => x.ik === ik) ?? false;

  /** Pseudo du profil (premier message de B), sinon null. */
  function profil(donnees: Uint8Array): string | null {
    try {
      const m = S.decoder(donnees).message;
      return m.k === "profil" ? m.pseudo : null;
    } catch {
      return null;
    }
  }

  async function recevoir(boite: string, rang: number, trame: Uint8Array): Promise<void> {
    await seq(boite, async () => {
      const g = d.etat.conversations.get(boite)!;
      const c = charger(boite, g);
      if (!c) return retour(g.ikAutre, -1, rang);
      let r: Recu | null = null;
      try {
        r = c.recevoirTrame(rang, trame);
      } catch (e) {
        if (code(e) === "entree_perdue") {
          // Un Commit de l'autre est passé avant notre retour : point d'une époque plus haute.
          const ep = c.epoque();
          oublier(boite);
          return retour(g.ikAutre, ep - 1, rang);
        }
        if (!REFUS.includes(code(e))) {
          oublier(boite);
          throw e;
        }
      }
      try {
        let accepte = g.accepte;
        if (r?.sorte === "message" && !accepte) {
          const p = profil(r.donnees);
          if (p !== null) {
            await d.ajouterContact(g.ikAutre, p, g.qr);
            accepte = true;
          }
        }
        if (r?.sorte === "commit" && r.deNous) enRetour.delete(boite);
        const abandonne = r?.sorte === "commit" && r.notreAbandonne;
        await garder(boite, c, (x) => ({
          curseur: rang,
          accepte: x.accepte || accepte,
          actif: x.actif || r?.sorte === "message",
          envois: abandonne ? x.envois.filter((e) => e.clair !== null) : x.envois,
        }));
        if (r?.sorte === "message") d.recu?.(g.ikAutre, r.donnees, r.minuteur!);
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

  /** Rattrapage fini : messages trop vieux rechiffrés depuis leur clair, Commits passés retirés. */
  async function aJour(boite: string): Promise<void> {
    if (!d.etat.conversations.has(boite)) return;
    await op(boite, async (c, g) => {
      const ep = c.epoque();
      const neufs = new Map<string, Envoi | null>();
      for (const e of g.envois) {
        if (e.clair === null) {
          if (e.epoque < ep) neufs.set(e.id, null);
        } else if (e.epoque < ep - 1) {
          const trames = c.sceller({ volatil: false, minuteur: e.minuteur as Minuteur4 }, c.envoyer(d.identite, e.clair));
          neufs.set(e.id, { ...e, id: tirerId(), trames, epoque: ep });
        }
      }
      if (neufs.size === 0) return;
      await garder(boite, c, (x) => ({ envois: x.envois.flatMap((e) => (neufs.has(e.id) ? (neufs.get(e.id) ?? []) : [e])) }));
    });
  }

  async function signaler(s: Signal): Promise<void> {
    if (s.sorte === "autre_onglet") arreter("autre_onglet");
    else if (s.sorte === "refus") refusees.add(s.boite);
    else if (s.sorte === "envoi_refuse") envoisRefuses.add(s.id);
    else {
      const boite = s.boite;
      await seq(boite, async () => {
        if (enRetour.has(boite)) return;
        oublier(boite);
        await retour(d.etat.conversations.get(boite)!.ikAutre, -1);
      });
    }
  }

  /** Commit de soi des conversations acceptées et actives, une heure après le précédent. */
  function entretenir() {
    for (const [boite, g] of d.etat.conversations)
      if (g.accepte && g.actif && Date.now() - g.maj >= HEURE) op(boite, (c) => mettreAJour(boite, c)).catch(() => undefined);
  }

  const transport = ouvrirTransport({ net: d.net, etat: d.etat, recevoir, aJour, signaler });
  const tic = setInterval(entretenir, TIC);

  for (const [boite, g] of d.etat.conversations) {
    if (charger(boite, g)) transport.abonner(boite, g.lecture, g.curseur);
    else void seq(boite, () => retour(g.ikAutre, -1)).catch(() => undefined);
  }
  // Conversations du coffre sans état ici : celles d'un contact reviennent par le point. Une demande
  // en cours n'est suivie que de l'appareil qui l'a faite ; d'ici, elle peut être refaite.
  for (const x of d.coffre.valeur.conversations ?? []) {
    if (!contact(x.ik)) continue;
    const s = unhex(x.sConv);
    const boite = hex(M.clesBoite(s).boite);
    s.fill(0);
    if (!d.etat.conversations.has(boite)) void seq(boite, () => retour(unhex(x.ik), -1)).catch(() => undefined);
  }
  entretenir();

  function boiteDe(ik: Uint8Array): string {
    for (const [boite, g] of d.etat.conversations) if (egal(g.ikAutre, ik)) return boite;
    throw new Error("conversation_inconnue");
  }

  return {
    statut: () => statut,

    /** Une conversation avec ce compte : gardée ici, ou d'un contact (au coffre, pas encore revenue) ? */
    avec(ik: Uint8Array): boolean {
      return [...d.etat.conversations.values()].some((g) => egal(g.ikAutre, ik)) || (contact(hex(ik)) && (d.coffre.valeur.conversations?.some((c) => c.ik === hex(ik)) ?? false));
    },

    /**
     * A : conversation créée pour une demande. `S_conv` au coffre, boîte créée contre un jeton
     * `demande` (`avecJeton`) avec nos deux lecteurs, demande déposée (`deposerDemande`), puis
     * conversation gardée (« pas encore acceptée », `qr` : QR de B scanné), abonnée, point posé.
     * Échec avant la garde : `S_conv` retiré du coffre, `c` reste à l'appelant.
     */
    async creer(c: Conversation, qr: boolean, avecJeton: <T>(f: (j: Uint8Array) => Promise<T>) => Promise<T>, deposerDemande: () => Promise<void>): Promise<void> {
      const ik = hex(c.ikAutre());
      const s = c.sConv();
      const sConv = hex(s);
      s.fill(0);
      await d.coffre.ecrire((p) => avecConversation(p, ik, sConv));
      try {
        await avecJeton((j) => api.creerBoite(d.net, c.ecriture(), [c.lecture(), c.lectureAutre()], j));
        await deposerDemande();
      } catch (e) {
        await d.coffre.ecrire((p) => ({ ...p, conversations: p.conversations?.filter((x) => x.ik !== ik || x.sConv !== sConv) })).catch(() => undefined);
        throw e;
      }
      const g = nouvelle(c, { accepte: false, qr, maj: Date.now() });
      const boite = hex(g.boite);
      await seq(boite, () => d.etat.ecrire(boite, () => g));
      convs.set(boite, c);
      transport.abonner(boite, g.lecture, 0);
      poserPoint(boite);
    },

    /**
     * B : conversation acceptée (`S_conv` déjà au coffre avec le contact) : gardée (mise à jour due :
     * refaite à la page suivante si celle-ci est coupée avant), abonnée, profil déposé, puis mise à
     * jour (décision 18). `c` appartient ensuite à la messagerie.
     */
    async rejoindre(c: Conversation): Promise<void> {
      const g = nouvelle(c, { accepte: true, qr: false, maj: 0 });
      const boite = hex(g.boite);
      await seq(boite, () => d.etat.ecrire(boite, () => g));
      convs.set(boite, c);
      transport.abonner(boite, g.lecture, 0);
      await op(boite, async (x) => {
        const profil = S.encoder({ id: crypto.getRandomValues(new Uint8Array(16)), heureMs: Date.now(), regle: 0, message: { k: "profil", pseudo: d.pseudo(), couleur: 0, avatar: null } });
        const envoi: Envoi = { id: tirerId(), trames: x.sceller({ volatil: false, minuteur: 1 }, x.envoyer(d.identite, profil)), depuis: Date.now(), epoque: x.epoque(), clair: profil, minuteur: 1 };
        await garder(boite, x, (y) => ({ envois: [...y.envois, envoi], actif: true }));
        await deposer(boite, envoi.id);
        await mettreAJour(boite, x);
      });
    },

    /**
     * Message (enveloppe du salon, octets) pour `ik`, minuteur 1 à 6 ; rend l'`id` de l'envoi, gardé
     * avant d'être déposé. Avant l'acceptation : `non_acceptee`.
     */
    ecrire(ik: Uint8Array, donnees: Uint8Array, minuteur: Exclude<Minuteur4, 0>): Promise<string> {
      const boite = boiteDe(ik);
      return op(boite, async (c, g) => {
        if (!g.accepte) throw new Error("non_acceptee");
        const envoi: Envoi = { id: tirerId(), trames: c.sceller({ volatil: false, minuteur }, c.envoyer(d.identite, donnees)), depuis: Date.now(), epoque: c.epoque(), clair: donnees.slice(), minuteur };
        await garder(boite, c, (x) => ({ envois: [...x.envois, envoi], actif: true }));
        await deposer(boite, envoi.id);
        return envoi.id;
      });
    },

    /** Où en est l'envoi `id` (à relire : aucun événement). */
    remise(id: string): Remise {
      for (const [boite, g] of d.etat.conversations)
        if (g.envois.some((e) => e.id === id) && (refusees.has(boite) || envoisRefuses.has(id))) return "refuse";
      return transport.etatEnvoi(id);
    },

    /** Arrêt : transport fermé, conversations libérées ; l'appelant ferme ensuite l'état. */
    fermer(): void {
      arreter("fermee");
      for (const c of convs.values()) c.free();
      convs.clear();
    },
  };
}
