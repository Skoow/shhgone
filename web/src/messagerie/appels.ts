// Appels à deux dans les conversations (conception de la messagerie §9) : gratuits, audio et vidéo,
// sans limite de durée hors celle du relais (4 h), entre contacts. Un `Appel` par contact
// (salon/appel.ts), ses messages en trames volatiles de la conversation (conversations.ts), le média
// en direct, par le relais si le direct échoue ou si l'un des deux masque son adresse IP.
// - Places : 0 pour la plus petite clé d'identité, 1 pour l'autre, la même chose des deux côtés.
// - Un seul appel à la fois : un autre contact qui appelle pendant ce temps lit « occupé », et nous
//   avons un appel manqué. L'appel s'arrête dès qu'il est refusé, occupé ou sans réponse.
// - Une trame volatile se perd si la connexion coupe, ou si deux Commits passent pendant son trajet :
//   présence et sonnerie sont redites tant que ça sonne ; un appel déjà sonné ici ne ressonne pas, son
//   refus ou sa présence dans l'appel est redit.
// - Limite : rien n'est gardé par le serveur ; un contact hors ligne ne sonne pas.
import type { Relais } from "../appel/relais";
import { egal, hex } from "../engine/pure";
import { Appel, type DepsAppel, type MessageAppel } from "../salon/appel";

type Navigateur = Omit<DepsAppel, "moi" | "envoyer" | "droit" | "relaisGratuit" | "masquerIp" | "change" | "sonnerie">;
export type Deps = Navigateur & {
  /** Notre clé d'identité. */
  ik: Uint8Array;
  signaler: (ik: Uint8Array, m: MessageAppel) => boolean;
  relais: (ik: Uint8Array) => Promise<Relais>;
  /** « Masquer mon adresse IP ». */
  masquerIp: () => boolean;
  /** L'état affiché de l'appel avec `ik` a changé. */
  change: (ik: Uint8Array) => void;
  /** Appel de `ik` resté sans réponse, ou arrivé pendant un autre. */
  manque: (ik: Uint8Array, video: boolean) => void;
  sonnerie: NonNullable<DepsAppel["sonnerie"]>;
};
/** Fin d'un appel que nous avons lancé et que personne n'a pris. */
export type Issue = "refus" | "occupe" | "absent";
export type Appels = ReturnType<typeof ouvrirAppels>;

/** Intervalle des redites de la sonnerie. */
export const REDITE_MS = 5_000;

const occupe = (a: Appel) => a.etat === "dans" || a.etat === "entree";

export function ouvrirAppels(d: Deps) {
  const { ik: nous, signaler, relais, masquerIp, change, manque, sonnerie, ...navigateur } = d;
  const appels = new Map<string, Appel>();
  /** Contact dont l'appel sonne ici, tant que nous n'avons ni accepté ni refusé. */
  let sonne: { k: string; video: boolean } | null = null;
  const issues = new Map<string, Issue>();
  /** Sonnerie à redire, par contact appelé. */
  const redites = new Map<string, MessageAppel>();
  /** Dernier appel de chaque contact qui a sonné ici (ou reçu pendant un autre), et notre refus. */
  const sonnes = new Map<string, { appel: Uint8Array; refus?: MessageAppel }>();
  let fermee = false;

  const place = (ik: Uint8Array) => (hex(nous) < hex(ik) ? 1 : 0);

  function suivre(ik: Uint8Array, a: Appel): void {
    const k = hex(ik);
    if (a.sonnerie !== null) sonne ??= { k, video: a.sonnerie.video };
    else if (sonne?.k === k && a.etat !== "entree") {
      const { video } = sonne;
      sonne = null;
      if (a.etat !== "dans") manque(ik, video);
    }
    const r = a.participants.length === 0 ? [...a.appeles.values()][0] : undefined;
    if (r !== undefined && r !== "sonne") {
      issues.set(k, r === "attente" ? "occupe" : r);
      a.quitter();
    }
  }

  const presence = (ik: Uint8Array, a: Appel, appel: Uint8Array) =>
    signaler(ik, { k: "appel_present", appel, video: a.camera, ...(a.micro ? {} : { muet: true }), ...(masquerIp() ? { masque: true } : {}) });

  function redire(ik: Uint8Array, a: Appel, m: MessageAppel & { k: "appel_sonne" }): void {
    const k = hex(ik);
    redites.set(k, m);
    d.plusTard(REDITE_MS, () => {
      if (fermee || redites.get(k) !== m) return;
      if (a.etat !== "dans" || a.appeles.get(place(ik)) !== "sonne") return void redites.delete(k);
      presence(ik, a, m.appel);
      signaler(ik, m);
      redire(ik, a, m);
    });
  }

  function avec(ik: Uint8Array): Appel {
    const k = hex(ik);
    let a = appels.get(k);
    if (a === undefined) {
      const x = new Appel({
        ...navigateur,
        moi: 1 - place(ik),
        envoyer: (m) => {
          if (!signaler(ik, m)) return false;
          if (m.k === "appel_sonne") redire(ik, x, m);
          return true;
        },
        droit: async () => ({ relais: await relais(ik), ttlS: 0, limiteJour: null }),
        relaisGratuit: () => Promise.reject(new Error("appel_gratuit")),
        masquerIp,
        sonnerie,
        change: () => {
          if (fermee) return;
          suivre(ik, x);
          change(ik);
        },
      });
      appels.set(k, (a = x));
    }
    return a;
  }

  /** Un autre appel que celui de `k` est en cours ou sonne. */
  const pris = (k: string) => (sonne !== null && sonne.k !== k) || [...appels].some(([l, a]) => l !== k && occupe(a));

  return {
    /** Appel avec `ik` (état, personne, micro, caméra), ou undefined s'il n'y en a jamais eu. */
    de: (ik: Uint8Array): Appel | undefined => appels.get(hex(ik)),

    /** Pourquoi notre dernier appel à `ik` n'a pas été pris. */
    issue: (ik: Uint8Array): Issue | undefined => issues.get(hex(ik)),

    /** Appelle le contact `ik` ; `appel_en_cours` si un autre appel est en cours ou sonne. */
    async appeler(ik: Uint8Array, video: boolean): Promise<void> {
      if (pris(hex(ik))) throw new Error("appel_en_cours");
      issues.delete(hex(ik));
      redites.delete(hex(ik));
      await avec(ik).rejoindre(video, [place(ik)]);
    },

    /** Refuse l'appel de `ik` qui sonne. */
    refuser(ik: Uint8Array): void {
      const k = hex(ik);
      if (sonne?.k === k) sonne = null;
      const s = sonnes.get(k);
      if (s !== undefined && avec(ik).sonnerie !== null) s.refus = { k: "appel_refus", appel: s.appel };
      avec(ik).refuser();
    },

    /** Message d'appel reçu du contact `ik`. */
    recu(ik: Uint8Array, m: MessageAppel): void {
      if (fermee) return;
      const k = hex(ik);
      if (m.k === "appel_sonne") {
        const s = sonnes.get(k);
        if (s !== undefined && egal(s.appel, m.appel)) {
          const a = appels.get(k);
          if (s.refus !== undefined) signaler(ik, s.refus);
          else if (a?.etat === "dans") presence(ik, a, m.appel);
          return;
        }
      }
      if (!pris(k)) {
        const a = avec(ik);
        const muet = a.sonnerie === null;
        a.recu(place(ik), m);
        if (m.k === "appel_sonne" && muet && a.sonnerie !== null) sonnes.set(k, { appel: m.appel });
        return;
      }
      if (m.k !== "appel_sonne") return;
      const refus = { k: "appel_refus", appel: m.appel, attente: true } as const;
      sonnes.set(k, { appel: m.appel, refus });
      signaler(ik, refus);
      manque(ik, m.video);
    },

    /** Page quittée ou messagerie fermée. */
    fermer(): void {
      fermee = true;
      for (const a of appels.values()) a.fermer();
      appels.clear();
      sonne = null;
    },
  };
}
