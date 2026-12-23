// Appels à deux dans les conversations (conception de la messagerie §9) : gratuits, audio et vidéo,
// sans limite de durée hors celle du relais (4 h), entre contacts. Un `Appel` par contact
// (salon/appel.ts), ses messages en trames volatiles de la conversation (conversations.ts), le média
// en direct, par le relais si le direct échoue ou si l'un des deux masque son adresse IP.
// - Places : 0 pour la plus petite clé d'identité, 1 pour l'autre, la même chose des deux côtés.
// - Un seul appel à la fois : un autre contact qui appelle pendant ce temps lit « occupé », et nous
//   avons un appel manqué. L'appel s'arrête dès qu'il est refusé, occupé ou sans réponse.
// - Limite : rien n'est gardé par le serveur ; un contact hors ligne ne sonne pas.
import type { Relais } from "../appel/relais";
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

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const occupe = (a: Appel) => a.etat === "dans" || a.etat === "entree";

export function ouvrirAppels(d: Deps) {
  const { ik: nous, signaler, relais, masquerIp, change, manque, sonnerie, ...navigateur } = d;
  const appels = new Map<string, Appel>();
  /** Contact dont l'appel sonne ici, tant que nous n'avons ni accepté ni refusé. */
  let sonne: { k: string; video: boolean } | null = null;
  const issues = new Map<string, Issue>();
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

  function avec(ik: Uint8Array): Appel {
    const k = hex(ik);
    let a = appels.get(k);
    if (a === undefined) {
      const x = new Appel({
        ...navigateur,
        moi: 1 - place(ik),
        envoyer: (m) => signaler(ik, m),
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
      await avec(ik).rejoindre(video, [place(ik)]);
    },

    /** Refuse l'appel de `ik` qui sonne. */
    refuser(ik: Uint8Array): void {
      if (sonne?.k === hex(ik)) sonne = null;
      avec(ik).refuser();
    },

    /** Message d'appel reçu du contact `ik`. */
    recu(ik: Uint8Array, m: MessageAppel): void {
      if (fermee) return;
      if (!pris(hex(ik))) return avec(ik).recu(place(ik), m);
      if (m.k !== "appel_sonne") return;
      signaler(ik, { k: "appel_refus", appel: m.appel, attente: true });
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
