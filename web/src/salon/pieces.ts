// Pièces jointes du salon (spec salon v3 §3.4, §4.4) : chaque pièce est un paquet SHH2
// d'un seul élément sous une graine R neuve, tirée par le moteur des partages ; R (32 octets)
// voyage dans le message MLS `piece`, chiffré de bout en bout : le serveur ne reçoit que le
// conteneur chiffré, de la taille exacte de son palier. Ni le nom, ni le type, ni le contenu ne
// lui parviennent en clair (le nom et le type sont dans le message chiffré et le manifeste).
// Assemblage : chaque segment entier (en-tête, morceaux de l'élément, morceau du manifeste,
// aléa ailleurs) est fait dans un tampon de 4 Mio au plus (scellement.ts), dans un Worker quand
// le moteur en a un (décision du propriétaire du 6 décembre, campagne d'essais, SM-1), puis envoyé.
import { contentKeys, contentKeysChecked, elementSealer, forget, newSeed, openStream, readHeader, sealFinal, seedBytes, seedFromBytes, travailleurPieces } from "../engine/index";
import * as api from "./api";
import { assembler, segments, type Demande, type Reponse } from "./scellement";

/** Plus grand fichier : palier 8 000 du serveur (« 500 Mo », spec §39.1). */
export const PIECE_MAX = 524_222_464;
/** Place des fichiers d'un salon : 2 Gio (serveur : salon.Budget ; spec salon v3 §39.1, §39.5, §21 : messages et vocaux sans limite). */
export const BUDGET_SALON = 2147483648;
/** Images et vocaux affichés d'office jusqu'à 16 Mio (spec §39.5). */
export const AFFICHE_MAX = 16 * 1048576;
/**
 * Photos affichées sur demande (« Afficher la photo ») de 16 à 50 Mio (décision du propriétaire du
 * 6 décembre, campagne d'essais, SM-11) : mêmes contrôles de dimensions (`previewable`).
 */
export const PHOTO_MAX = 50 * 1048576;
/**
 * Paliers des vocaux (serveur : VocalPaliers) ; au-delà, refusé. Le plus grand (160 : 159 morceaux
 * de 64 Kio, environ 10 min 51 s à VOICE_BPS) tient un vocal de SALON_VOCAL_MAX_S (10 min).
 */
export const PALIERS_VOCAUX = [1, 16, 80, 160] as const;

export type RefPiece = { r: Uint8Array; piece: Uint8Array; palier: number };

/**
 * Cause d'une lecture de pièce ratée, pour le message : « indisponible » (404 : retirée ou
 * effacée), « sortie » (403 egress_limit : plafond de sortie de la pièce atteint sur le serveur),
 * « relu » (429 budget : ce membre a atteint sa limite de lecture de la pièce), sinon « lecture »
 * (réessayable). « sortie » et « relu » sont définitifs : jamais réessayés (`lectureDefinitive`).
 */
export function causeLecture(e: unknown): "indisponible" | "sortie" | "relu" | "lecture" {
  if (e instanceof api.SalonError && e.status === 404) return "indisponible";
  if (e instanceof api.SalonError && e.status === 403 && e.code === "egress_limit") return "sortie";
  if (e instanceof api.SalonError && e.status === 429 && e.code === "budget") return "relu";
  return "lecture";
}

/** Refus du serveur qu'aucun nouvel essai ne lèverait (plafond de sortie, budget de lecture). */
export const lectureDefinitive = (c: string | undefined): boolean => c === "sortie" || c === "relu";

/** Attentes avant chaque nouvel essai d'un segment coupé (réseau ou erreur 5xx du serveur). */
export const REPRISES_MS = [1000, 3000, 8000] as const;

/**
 * Lit un segment, repris sur place après une coupure : le téléchargement continue au segment
 * coupé au lieu de tout relire depuis le début (le serveur compte chaque octet envoyé à un
 * membre). Un refus du serveur (4xx) n'est jamais réessayé.
 */
export async function avecReprise<T>(f: () => Promise<T>, attendre: (ms: number) => Promise<void> = (ms) => new Promise((ok) => setTimeout(ok, ms))): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await f();
    } catch (e) {
      const refus = e instanceof api.SalonError && e.status < 500;
      if (refus || i >= REPRISES_MS.length) throw e;
      await attendre(REPRISES_MS[i]!);
    }
  }
}

/**
 * Attentes avant chaque nouvel essai d'un envoi de pièce coupé (réseau, 5xx : serveur qui
 * redémarre) ; la dernière se répète, jusqu'à ENVOI_PATIENCE_MS d'attente en tout.
 */
export const ENVOI_REPRISES_MS = [1000, 3000, 8000, 15000, 30000] as const;
export const ENVOI_PATIENCE_MS = 10 * 60_000;
/** Plus long Retry-After attendu sur place (au-delà : le refus remonte, « Réessayer »). */
export const PAUSE_MAX_MS = 120_000;

/**
 * Attente avant de refaire un appel d'envoi refusé (création, segment, finalisation), ou null
 * (refus à faire remonter) : coupure réseau ou 5xx → ENVOI_REPRISES_MS[i] ; 429 « rate » (limite
 * générale des requêtes) ou « limit » (places d'envoi en cours) avec un délai d'au plus PAUSE_MAX_MS →
 * ce délai (décision du propriétaire du 6 décembre, campagne d'essais, SM-3 : attendre au lieu
 * d'échouer). Le quota du jour (429 « quota ») et tout autre refus remontent.
 */
export function attenteAvantReprise(e: unknown, i: number): number | null {
  if ((e instanceof Error && e.message === "reseau") || (e instanceof api.SalonError && e.status >= 500)) return ENVOI_REPRISES_MS[Math.min(i, ENVOI_REPRISES_MS.length - 1)]!;
  if (e instanceof api.SalonError && e.status === 429 && (e.code === "limit" || e.code === "rate")) {
    const ms = Math.max(1, e.retryS ?? 1) * 1000;
    return ms <= PAUSE_MAX_MS ? ms : null;
  }
  return null;
}

const attendreParDefaut = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));
/** Attente finie, ou « Annuler » touché avant : la pièce suivante n'attend pas. */
const jusquaAbandon = (attente: Promise<void>, signal?: AbortSignal) =>
  new Promise<void>((ok, ko) => {
    const abandon = () => ko(new DOMException("Aborted", "AbortError"));
    signal?.addEventListener("abort", abandon, { once: true });
    void attente.then(ok, ko).finally(() => signal?.removeEventListener("abort", abandon));
  });

/**
 * Un appel d'envoi (segment, finalisation) avec son jeton, repris après une coupure ou un
 * redémarrage du serveur (D42-32) : coupure réseau, 5xx ou 429 « limit » → même appel après une
 * attente (`attenteAvantReprise` ; `pause` : heure de la reprise, pour le compte à rebours de la
 * bulle) ; 404 (jeton d'envoi d'avant le redémarrage) → reprise par le jeton de membre (jeton
 * neuf), une fois par appel, puis le même appel ; « prête » (finalisée avant le redémarrage) :
 * rend "prete" sans refaire l'appel. Tout autre refus (4xx) est relancé tel quel. Chaque segment
 * acquitté est sur le disque du serveur : rien d'acquitté n'est renvoyé.
 */
export class EnvoiRepris {
  private attendu = 0;
  constructor(
    private readonly n: api.Net,
    private readonly jeton: string,
    private readonly piece: Uint8Array,
    private envoi: string,
    private readonly attendre: (ms: number) => Promise<void> = attendreParDefaut,
    private readonly signal?: AbortSignal,
    private readonly pause?: (jusqua: number) => void,
    private readonly reprend?: () => void,
  ) {}

  async appel(f: (envoi: string) => Promise<void>): Promise<"fait" | "prete"> {
    let repris = false;
    for (let i = 0; ; i++) {
      if (this.signal?.aborted) throw new DOMException("Aborted", "AbortError");
      try {
        await f(this.envoi);
        return "fait";
      } catch (e) {
        if (e instanceof api.SalonError && e.status === 404 && !repris) {
          repris = true;
          const r = await this.avecPatience(() => api.reprendrePiece(this.n, this.jeton, this.piece));
          if (r.prete) return "prete";
          this.envoi = r.envoi;
          i = -1;
          continue;
        }
        await this.attente(i, e);
      }
    }
  }

  /** La reprise elle-même, patiente comme un appel (serveur encore en train de démarrer). */
  private async avecPatience<T>(f: () => Promise<T>): Promise<T> {
    for (let i = 0; ; i++) {
      try {
        return await f();
      } catch (e) {
        await this.attente(i, e);
      }
    }
  }

  private async attente(i: number, e: unknown): Promise<void> {
    const ms = attenteAvantReprise(e, i);
    if (ms === null || this.attendu + ms > ENVOI_PATIENCE_MS) throw e;
    this.attendu += ms;
    this.pause?.(Date.now() + ms);
    await jusquaAbandon(this.attendre(ms), this.signal);
    this.reprend?.();
  }
}

/**
 * Création de la pièce sur le serveur, patiente (SM-3, SM-4) : coupure réseau, 5xx ou 429
 * « limit » → même création après l'attente de `attenteAvantReprise` (`pause` : heure de la
 * reprise). Au-delà de ENVOI_PATIENCE_MS d'attente en tout, ou pour tout autre refus (quota du
 * jour, budget, salon plein…), l'erreur remonte.
 */
export async function creerPatiemment(
  n: api.Net,
  jeton: string,
  bucket: number,
  vocal: boolean,
  o: { attendre?: (ms: number) => Promise<void>; signal?: AbortSignal; pause?: (jusqua: number) => void } = {},
): Promise<{ piece: Uint8Array; envoi: string }> {
  const attendre = o.attendre ?? attendreParDefaut;
  let attendu = 0;
  for (let i = 0; ; i++) {
    if (o.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    try {
      return await api.creerPiece(n, jeton, bucket, vocal);
    } catch (e) {
      const ms = attenteAvantReprise(e, i);
      if (ms === null || attendu + ms > ENVOI_PATIENCE_MS) throw e;
      attendu += ms;
      o.pause?.(Date.now() + ms);
      await jusquaAbandon(attendre(ms), o.signal);
    }
  }
}

/** Phase d'un envoi, pour la bulle (SM-2, SM-6) : chiffrement, envoi des segments, attente imposée par le serveur. */
export type PhaseEnvoi = { k: "chiffrement" } | { k: "envoi" } | { k: "pause"; jusqua: number };

/** Paquet d'une pièce en préparation : segments chiffrés à la demande, puis la graine R. */
export type Scellement = {
  bucket: number;
  /** Segment entier `s`, chiffré (une seule fois par segment). */
  segment(s: number): Promise<Uint8Array<ArrayBuffer>>;
  /** Graine R en clair (SECRET : l'appelant l'efface après usage). Une seule fois, à la fin. */
  graine(): Promise<Uint8Array<ArrayBuffer>>;
  /** Oublie tout (graine, clés ; Worker arrêté). Toujours appelé, même après une erreur. */
  fermer(): void;
};

/** Chiffrement dans la page (développement, tests, démo, ou Worker indisponible). */
export async function scellerDansLaPage(blob: Blob, nom: string, mime: string): Promise<Scellement> {
  const seed = await newSeed();
  let keys: Awaited<ReturnType<typeof contentKeys>> | undefined;
  let sealer: Awaited<ReturnType<typeof elementSealer>> | undefined;
  const fermer = () => {
    sealer?.forget();
    forget(keys);
    forget(seed);
  };
  try {
    keys = await contentKeys(seed);
    sealer = await elementSealer(blob, 0);
    const el = sealer;
    const fin = await sealFinal([{ kind: "file", name: nom, mime, size: blob.size, first: 0, sealer: el }], keys, {});
    return { bucket: fin.bucket, segment: (s) => assembler(s, fin, el.pieces, (j) => el.piece(j)), graine: () => seedBytes(seed), fermer };
  } catch (e) {
    fermer();
    throw e;
  }
}

/** Le Worker n'a pas pu être créé, n'a pas démarré ou n'a pas reçu la demande : repli dans la page. */
export const SANS_WORKER = "pieces_worker";

/**
 * Chiffrement dans un Worker neuf (SM-1) : la page ne reçoit que les segments chiffrés et, à la
 * fin, la graine R. Un Worker qui ne démarre pas (création refusée, erreur avant « pret », module
 * non clonable) lève SANS_WORKER ; ensuite, toute erreur du Worker fait échouer la pièce.
 */
export async function scellerDansUnWorker(start: () => Promise<Worker>, module: WebAssembly.Module, blob: Blob, nom: string, mime: string): Promise<Scellement> {
  let w: Worker;
  try {
    w = await start();
  } catch {
    throw new Error(SANS_WORKER);
  }
  let pret = false;
  let ferme = false;
  // Réponses attendues, dans l'ordre des demandes (le Worker les traite une à une).
  const attentes: { ok: (r: Reponse) => void; ko: (e: Error) => void }[] = [];
  const casser = (e: Error) => {
    for (const a of attentes.splice(0)) a.ko(e);
  };
  const fermer = () => {
    if (ferme) return;
    ferme = true;
    w.terminate();
    casser(new Error("chiffrement_echec"));
  };
  w.onmessage = (m: MessageEvent<Reponse>) => attentes.shift()?.ok(m.data);
  w.onerror = (e) => {
    e.preventDefault();
    casser(new Error(pret ? "chiffrement_echec" : SANS_WORKER));
  };
  w.onmessageerror = () => casser(new Error("chiffrement_echec"));
  const demander = (d: Demande): Promise<Reponse> =>
    new Promise<Reponse>((ok, ko) => {
      if (ferme) return ko(new Error("chiffrement_echec"));
      attentes.push({ ok, ko });
      try {
        w.postMessage(d);
      } catch {
        attentes.pop();
        ko(new Error(pret ? "chiffrement_echec" : SANS_WORKER));
      }
    }).then((r) => {
      if (r.t === "erreur") throw new Error(r.code);
      return r;
    });
  try {
    const r = await demander({ t: "preparer", module, blob, nom, mime });
    if (r.t !== "pret" || !Number.isSafeInteger(r.bucket) || r.bucket < 1) throw new Error("chiffrement_echec");
    pret = true;
    const total = segments(r.bucket);
    return {
      bucket: r.bucket,
      async segment(s) {
        if (!Number.isSafeInteger(s) || s < 0 || s >= total) throw new Error("segment_invalide");
        const x = await demander({ t: "segment", s });
        if (x.t !== "segment" || x.s !== s || !(x.buf instanceof Uint8Array)) throw new Error("chiffrement_echec");
        return x.buf;
      },
      async graine() {
        const x = await demander({ t: "graine" });
        if (x.t !== "graine" || !(x.r instanceof Uint8Array) || x.r.length !== 32) throw new Error("chiffrement_echec");
        return x.r;
      },
      fermer,
    };
  } catch (e) {
    fermer();
    throw e;
  }
}

/** Worker de chiffrement si le moteur en a un (production), sinon chiffrement dans la page. */
export async function scellerPiece(blob: Blob, nom: string, mime: string): Promise<Scellement> {
  const t = await travailleurPieces();
  if (t) {
    try {
      return await scellerDansUnWorker(t.start, t.module, blob, nom, mime);
    } catch (e) {
      if (!(e instanceof Error && e.message === SANS_WORKER)) throw e;
    }
  }
  return scellerDansLaPage(blob, nom, mime);
}

/**
 * Chiffre `blob` et l'envoie comme pièce : rend sa référence (R en clair : SECRET, à mettre dans
 * le message `piece` puis à effacer par l'appelant). `vocal` : palier vocal (1, 16, 80 ou 160), hors
 * de tout budget et sans limite (serveur). `progres` : fraction envoyée ; `phase` :
 * chiffrement, envoi, attente imposée (SM-2, SM-6). Le chiffrement se fait dans un Worker quand
 * le moteur en a un (SM-1) ; le segment suivant est chiffré pendant l'envoi du segment en cours.
 */
export async function envoyerPiece(
  n: api.Net,
  jeton: string,
  blob: Blob,
  o: {
    nom: string;
    mime: string;
    vocal: boolean;
    progres?: (f: number) => void;
    phase?: (p: PhaseEnvoi) => void;
    signal?: AbortSignal;
    attendre?: (ms: number) => Promise<void>;
    sceller?: (blob: Blob, nom: string, mime: string) => Promise<Scellement>;
  },
): Promise<RefPiece> {
  if (blob.size > PIECE_MAX) throw new Error("trop_gros");
  const abandon = () => {
    if (o.signal?.aborted) throw new DOMException("Aborted", "AbortError");
  };
  abandon();
  o.phase?.({ k: "chiffrement" });
  const sc = await (o.sceller ?? scellerPiece)(blob, o.nom, o.mime);
  // Abandon (« Annuler ») : le Worker est arrêté tout de suite, sa mémoire rendue.
  const arret = () => sc.fermer();
  o.signal?.addEventListener("abort", arret);
  try {
    abandon();
    if (o.vocal && !(PALIERS_VOCAUX as readonly number[]).includes(sc.bucket)) throw new Error("vocal_trop_long");
    const pause = (jusqua: number) => o.phase?.({ k: "pause", jusqua });
    const { piece, envoi } = await creerPatiemment(n, jeton, sc.bucket, o.vocal, { attendre: o.attendre, signal: o.signal, pause });
    o.phase?.({ k: "envoi" });
    const reprise = new EnvoiRepris(n, jeton, piece, envoi, o.attendre, o.signal, pause, () => o.phase?.({ k: "envoi" }));
    let prete = false;
    const total = segments(sc.bucket);
    let suivant: Promise<Uint8Array<ArrayBuffer>> | null = sc.segment(0);
    for (let s = 0; s < total && !prete; s++) {
      abandon();
      const buf: Uint8Array<ArrayBuffer> = await suivant!;
      // Le segment suivant est chiffré (dans le Worker) pendant l'envoi de celui-ci.
      suivant = s + 1 < total ? sc.segment(s + 1) : null;
      suivant?.catch(() => undefined);
      prete = (await reprise.appel((t) => api.envoyerSegment(n, t, s, buf))) === "prete";
      o.progres?.((s + 1) / total);
    }
    if (!prete) await reprise.appel((t) => api.finaliserPiece(n, t));
    o.progres?.(1);
    const r = await sc.graine();
    return { r, piece, palier: sc.bucket };
  } finally {
    o.signal?.removeEventListener("abort", arret);
    sc.fermer();
  }
}

/** Taille d'un lot de morceaux déchiffrés gardés par la page avant de passer au Blob. */
const LOT = 8 * 1048576;

/**
 * Assemble un fichier déchiffré par lots : la page ne garde que le lot
 * en cours (8 Mio au plus) ; chaque lot plein devient un Blob, que le navigateur peut garder hors
 * de la mémoire de la page (Chromium écrit les gros Blobs sur le disque). Avant : tous les
 * morceaux, puis leur copie dans le Blob final, soit deux fois la taille du fichier au pic.
 * Chaque morceau reçu est copié puis effacé (comme avant).
 */
export class Lots {
  #faits: Blob[] = [];
  #lot: Uint8Array<ArrayBuffer>[] = [];
  enAttente = 0;
  constructor(private readonly taille = LOT) {}
  ajouter(c: Uint8Array): void {
    this.#lot.push(c.slice() as Uint8Array<ArrayBuffer>);
    this.enAttente += c.length;
    c.fill(0);
    if (this.enAttente >= this.taille) this.#vider();
  }
  #vider(): void {
    if (this.#lot.length === 0) return;
    this.#faits.push(new Blob(this.#lot));
    for (const m of this.#lot) m.fill(0);
    this.#lot = [];
    this.enAttente = 0;
  }
  blob(type: string): Blob {
    this.#vider();
    return new Blob(this.#faits, { type });
  }
}

/**
 * Lit une pièce reçue (`ref` du message `piece` ou de l'avatar d'un profil) : octets du fichier.
 * Chaque segment n'est demandé qu'une fois (une lecture par membre sur le serveur) : le premier
 * et le dernier (manifeste) sont gardés pendant la lecture, un segment coupé est repris sur place.
 * `max` : octets acceptés au plus ; une pièce plus grosse lève « trop_gros » dès le manifeste lu
 * (premier et dernier segments), sans lire le contenu (un membre ne peut pas faire télécharger 500 Mo à tous par une photo ou un avatar).
 * `progres` : fraction du fichier déchiffrée (« Lecture… 34 % », SM-15). `signal` : salon quitté ou
 * pièce effacée, plus rien n'est demandé.
 */
export async function lirePiece(n: api.Net, jeton: string, ref: RefPiece, max: number = PIECE_MAX, progres?: (f: number) => void, signal?: AbortSignal): Promise<Blob> {
  const segment = (s: number) => avecReprise(() => api.lireSegment(n, jeton, ref.piece, s, signal));
  const premier = await segment(0);
  const dernier = segments(ref.palier) - 1;
  let fin: Uint8Array<ArrayBuffer> | undefined;
  const { engagement } = await readHeader(premier);
  const seed = await seedFromBytes(ref.r);
  try {
    const keys = await contentKeysChecked(seed, engagement);
    try {
      const rd = await openStream(
        async (s) => {
          // Premier et dernier segments (4 Mio au plus chacun) gardés pendant la lecture : le
          // lecteur les redemande (en-tête, puis manifeste avant le contenu).
          if (s === 0) return premier.slice();
          if (s === dernier) return (fin ??= await segment(s)).slice();
          return segment(s);
        },
        ref.palier,
        keys,
      );
      try {
        // Taille réelle (manifeste chiffré) : la taille annoncée par le message
        // ne lie personne. Au-delà de `max`, rien d'autre n'est demandé.
        const e = rd.manifest.items[0];
        if (!e || e.size > max) throw new Error("trop_gros");
        const lots = new Lots();
        let recu = 0;
        await rd.streamItem(0, (c) => {
          recu += c.length;
          if (recu > max) {
            c.fill(0);
            throw new Error("trop_gros");
          }
          lots.ajouter(c);
          if (e.size > 0) progres?.(Math.min(1, recu / e.size));
        });
        return lots.blob(e?.kind === "file" ? "application/octet-stream" : "text/plain");
      } finally {
        rd.wipe();
        rd.free();
      }
    } finally {
      forget(keys);
    }
  } finally {
    forget(seed);
  }
}
