// Appels à deux dans les conversations (conception de la messagerie §9) : un `Appel` par contact
// (salon/appel.ts), ses messages en trames volatiles de la conversation (conversations.ts), le média
// en direct, par le relais si le direct échoue ou si « Masquer mon adresse IP » est activé.
// - Places : 0 pour la plus petite clé d'identité, 1 pour l'autre, la même chose des deux côtés.
// - Un seul appel en cours : en prendre un raccroche l'autre. Pendant un appel, un autre contact qui
//   appelle s'affiche sans sonnerie.
// - Limite : rien n'est gardé par le serveur ; un contact hors ligne ne sonne pas.
import type { Relais } from "../appel/relais";
import { Appel, type DepsAppel, type MessageAppel } from "../salon/appel";

type Navigateur = Omit<DepsAppel, "moi" | "envoyer" | "droit" | "relaisGratuit" | "direct" | "change" | "sonnerie">;
export type Deps = Navigateur & {
  /** Notre clé d'identité. */
  ik: Uint8Array;
  signaler: (ik: Uint8Array, m: MessageAppel) => boolean;
  relais: (ik: Uint8Array) => Promise<Relais>;
  /** « Masquer mon adresse IP » : relais seulement. */
  masquerIp: () => boolean;
  /** L'état affiché de l'appel avec `ik` a changé. */
  change: (ik: Uint8Array) => void;
  sonnerie: NonNullable<DepsAppel["sonnerie"]>;
};
export type Appels = ReturnType<typeof ouvrirAppels>;

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const occupe = (a: Appel) => a.etat === "dans" || a.etat === "entree";

export function ouvrirAppels(d: Deps) {
  const { ik: nous, signaler, relais, masquerIp, change, sonnerie, ...navigateur } = d;
  const appels = new Map<string, Appel>();
  /** Son voulu par chaque appel ; un seul est joué, celui de l'appel en cours d'abord. */
  const sons = new Map<string, "entrant" | "sortant">();
  let joue: "entrant" | "sortant" | null = null;
  let fermee = false;

  function majSon(): void {
    const enCours = [...appels].find(([, a]) => occupe(a))?.[0];
    const mode = (enCours === undefined ? [...sons.values()][0] : sons.get(enCours)) ?? null;
    if (mode === joue) return;
    joue = mode;
    sonnerie(mode);
  }

  const place = (ik: Uint8Array) => (hex(nous) < hex(ik) ? 1 : 0);

  function avec(ik: Uint8Array): Appel {
    const k = hex(ik);
    let a = appels.get(k);
    if (a === undefined) {
      a = new Appel({
        ...navigateur,
        moi: 1 - place(ik),
        envoyer: (m) => signaler(ik, m),
        droit: async () => ({ relais: await relais(ik), ttlS: 0, limiteJour: null }),
        relaisGratuit: () => Promise.reject(new Error("appel_gratuit")),
        direct: () => !masquerIp(),
        sonnerie: (mode) => {
          if (mode === null) sons.delete(k);
          else sons.set(k, mode);
          majSon();
        },
        change: () => {
          if (fermee) return;
          majSon();
          change(ik);
        },
      });
      appels.set(k, a);
    }
    return a;
  }

  /** Raccroche tout autre appel que celui avec `ik`. */
  function seul(ik: Uint8Array): Appel {
    const a = avec(ik);
    for (const b of appels.values()) if (b !== a && occupe(b)) b.quitter();
    return a;
  }

  return {
    /** Appel avec `ik` (état, personnes, micro, caméra), ou undefined s'il n'y en a jamais eu. */
    de: (ik: Uint8Array): Appel | undefined => appels.get(hex(ik)),

    /** Appelle le contact `ik`. */
    appeler: (ik: Uint8Array, video: boolean): Promise<void> => seul(ik).rejoindre(video, [place(ik)]),

    /** Accepte l'appel de `ik` qui sonne. */
    decrocher: (ik: Uint8Array): Promise<void> => seul(ik).decrocher(),

    /** Message d'appel reçu du contact `ik`. */
    recu(ik: Uint8Array, m: MessageAppel): void {
      if (!fermee) avec(ik).recu(place(ik), m);
    },

    /** Page quittée ou messagerie fermée. */
    fermer(): void {
      for (const a of appels.values()) a.fermer();
      fermee = true;
      appels.clear();
      sons.clear();
      majSon();
    },
  };
}
