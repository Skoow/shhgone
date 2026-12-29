// Lecture des segments chiffrés d'une ouverture (destinataire) : lecture d'avance bornée et
// segments gardés de l'ouverture. Rien que du chiffré : le moteur copie chaque segment rendu
// (Uint8Array.to_vec) et l'efface lui-même. Module interne : l'interface publique est src/index.ts.
//
// - A4 : les segments 0 (en-tête) et du manifeste (dernier du palier) sont lus ensemble dès le
//   déverrouillage (`preload`), au lieu de l'un après l'autre.
// - A3 : ces deux segments, et tout autre segment lu pendant l'ouverture (la note), sont gardés
//   pendant l'ouverture, puis rendus une fois chacun au lecteur (le moteur n'en garde qu'un en cache) ; ceux qui restent sont lâchés à la fin du
//   premier enregistrement (`releaseKept`) ou à l'effacement (`clear`).
// - A2 : pendant la lecture d'un élément (`within`), la demande du segment n lance celle des
//   segments n + 1 à n + READ_AHEAD, sans dépasser le dernier segment de l'élément (aucune
//   lecture inutile : le budget de lecture de l'ouverture n'est pas entamé pour rien). En
//   mémoire : au plus READ_AHEAD segments d'avance (4 Mio chacun), plus les deux gardés.

type Seg = Uint8Array<ArrayBuffer>;

/**
 * Segments lus d'avance au plus (D42-50 : 3, 2 avant ; le serveur accepte 5 lectures simultanées
 * par ouverture) : un lien long et rapide (fibre lointaine, 4G ou 5G) attendait chaque aller-retour.
 */
export const READ_AHEAD = 3;

export type SegmentSource = {
  /** Segment n pour le lecteur du moteur. */
  get(n: number): Promise<Seg>;
  /** Lance tout de suite la lecture de ces segments et les garde (ouverture). */
  preload(ns: readonly number[]): void;
  /** Fin de l'ouverture : chaque segment gardé ne sera plus rendu qu'une fois. */
  endOpen(): void;
  /**
   * Lit l'élément dont les segments vont de `first` à `last` (lecture d'avance), un à la fois.
   * `signal` interrompt ses requêtes en cours.
   */
  within<T>(first: number, last: number, f: () => Promise<T>, signal?: AbortSignal): Promise<T>;
  /** Fin d'un enregistrement : les segments gardés qui restent sont lâchés. */
  releaseKept(): void;
  /** Lâche tout (lectures d'avance et segments gardés). */
  clear(): void;
};

/** Efface un segment jamais rendu au moteur, une fois arrivé (une erreur est ignorée). */
const zeroLater = (p: Promise<Seg>) => void p.then((s) => s.fill(0), () => undefined);

export function segmentSource(fetchOne: (n: number, signal?: AbortSignal) => Promise<Seg>): SegmentSource {
  const kept = new Map<number, { p: Promise<Seg>; given: boolean }>();
  const ahead = new Map<number, Promise<Seg>>();
  let opening = true;
  let limit = -1; // dernier segment de l'élément en cours de lecture ; -1 : pas de lecture d'avance
  let courant: AbortSignal | undefined; // celui de l'élément en cours de lecture
  let tail: Promise<unknown> = Promise.resolve();

  const start = (n: number) => {
    const p = fetchOne(n, courant);
    p.catch(() => undefined); // une lecture d'avance jamais demandée n'est pas une erreur ; demandée, elle la rend
    return p;
  };
  const dropKept = () => {
    for (const k of kept.values()) if (!k.given) zeroLater(k.p);
    kept.clear();
  };
  const dropAhead = (keep?: (n: number) => boolean) => {
    for (const [n, p] of ahead)
      if (!keep?.(n)) {
        zeroLater(p);
        ahead.delete(n);
      }
  };

  return {
    preload(ns) {
      for (const n of ns) if (!kept.has(n)) kept.set(n, { p: start(n), given: false });
    },
    endOpen() {
      opening = false;
    },
    get(n) {
      const k = kept.get(n);
      if (k !== undefined) {
        if (opening) k.given = true;
        else kept.delete(n);
        return k.p;
      }
      let p = ahead.get(n);
      ahead.delete(n);
      // Lecture hors de la fenêtre d'avance (autre élément, retour en arrière) : avance lâchée.
      dropAhead((m) => m > n && m <= n + READ_AHEAD);
      p ??= fetchOne(n, courant);
      // Segment lu pendant l'ouverture hors de ceux du préchargement (la note, D41-37, qui depuis
      // l'empaquetage contigu, campagne d'essais n° 23, peut partager son segment avec un fichier) :
      // gardé comme eux (A3), rendu une fois de plus au lecteur au lieu d'être relu. L'ouverture
      // ne lit que l'en-tête, le manifeste et la note : mémoire bornée. Une lecture en erreur
      // n'est pas gardée.
      if (opening) {
        const q = p;
        kept.set(n, { p: q, given: true });
        q.catch(() => {
          if (kept.get(n)?.p === q) kept.delete(n);
        });
      }
      for (let m = n + 1; m <= Math.min(n + READ_AHEAD, limit); m++) if (!ahead.has(m) && !kept.has(m)) ahead.set(m, start(m));
      return p;
    },
    within(first, last, f, signal) {
      const run = async () => {
        signal?.throwIfAborted();
        courant = signal;
        limit = last >= first ? last : -1;
        try {
          return await f();
        } finally {
          limit = -1;
          courant = undefined;
          dropAhead();
        }
      };
      const r = tail.then(run, run);
      tail = r.catch(() => undefined);
      return r;
    },
    releaseKept: dropKept,
    clear() {
      dropKept();
      dropAhead();
    },
  };
}
