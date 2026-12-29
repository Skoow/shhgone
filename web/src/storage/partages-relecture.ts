// Suivi en direct de l'état des envois de « Mes partages » (décision du propriétaire, 28 novembre :
// le compteur d'ouvertures se met à jour tout de suite, sans attendre ni recharger ; remplace la
// relecture « au plus toutes les 5 min, avec gigue » de la spec §33.1). Tant que la page est
// affichée et visible : une surveillance (POST /api/manage/watch) à la fois, relancée dès sa
// réponse. Le serveur répond dès qu'une ouverture est consommée ou qu'un partage disparaît, sinon
// après 25 s. Page cachée ou quittée : la surveillance est coupée. Ce que voit le serveur : une
// même connexion suit ses partages ensemble (§18.18), accepté par le propriétaire.
// Plus de 40 envois en cours (PG-16, campagne d'essais du 6 décembre) : TOUS sont suivis, par lots
// de 40 (limite du serveur, surveillerMax) pris à tour de rôle, le lot des plus récents d'abord ;
// une seule surveillance à la fois (le serveur ne garde que 2 attentes par connexion). Un lot
// attend au plus 25 s : avec 2 lots, un changement se voit en 50 s au plus.
// Échéance passée selon l'horloge de l'appareil (PG-13) : l'envoi reste suivi, et « Supprimer »
// reste offert, tant que le serveur ne l'a pas dit absent, pendant GRACE_ECHEANCE_MS ; la
// réponse du serveur corrige l'échéance (horloge de l'appareil fausse ou changée).
// Salons : pas suivis (il faudrait le moteur du salon) ; leur échéance gardée fait foi, et leur
// page de gestion (« #s ») dit l'état réel.
import { LimitError, NotFoundError } from "../index";
import { CAUSES, type Cause, type Partage, type Partages, type Patch } from "./partages";

/** Envois suivis ensemble (serveur : surveillerMax). */
export const SUIVI_MAX = 40;
/** Pause après une erreur réseau ou serveur, avant de relancer la surveillance. */
export const PAUSE_ERREUR_MS = 5000;
/** Après l'échéance vue par l'appareil : encore suivi (et « Supprimer » offert) tant que le serveur ne l'a pas dit absent. */
export const GRACE_ECHEANCE_MS = 3_600_000;
/** Écart d'échéance (appareil ↔ serveur) au-delà duquel l'échéance gardée est corrigée. */
const ECART_ECHEANCE_MS = 60_000;

/**
 * État rendu par le serveur. `cause` (PG-6) : pourquoi un partage est « absent » avant son
 * échéance, si le serveur le dit (« wrong_password », « recipient », « report », « owner ») ;
 * toute autre valeur est ignorée.
 */
export type Etat = { opensUsed: number; maxOpens: number; expiresInS: number; state: string; cause?: string };
/** « debit » : limite générale des requêtes de la connexion (429 « rate », 7 décembre ; attente : debit.ts). */
export type ErreurRelecture = "reseau" | "limite" | "debit" | "serveur";
export type DepsRelecture = {
  /** Surveillance : rend les états, dans l'ordre, dès qu'un diffère de celui donné (ou après 25 s). */
  surveiller: (suivis: { gestion: string; opensUsed: number; state: string }[], signal: AbortSignal) => Promise<Etat[]>;
  detruire: (gestion: string) => Promise<void>;
  now: () => number;
  visible: () => boolean;
  sleep: (ms: number) => Promise<void>;
  /** Appelé après chaque changement écrit (la page relit la liste). */
  change?: () => void;
};

export function erreurDe(e: unknown): ErreurRelecture {
  if (e instanceof LimitError) return e.debit ? "debit" : "limite";
  if (e instanceof Error && e.message === "reseau") return "reseau";
  return "serveur";
}

/** Cause du serveur (anglais, API) → cause gardée ; inconnue : undefined. */
const CAUSES_API: Record<string, Cause> = { wrong_password: "mdp", recipient: "destinataire", report: "signalement", owner: "expediteur" };
export function causeDe(api: string | undefined): Cause | undefined {
  const c = api === undefined ? undefined : CAUSES_API[api];
  return c && CAUSES.includes(c) ? c : undefined;
}

/** État lu à l'heure `t`. */
export const patchEtat = (s: Etat, t: number): Patch => ({
  ouvertures: s.opensUsed,
  ouverturesMax: Math.max(1, s.maxOpens),
  echeance: t + Math.max(0, s.expiresInS) * 1000,
  etat: s.state === "draining" ? "epuise" : "actif",
  vuLe: t,
});
/** Absent du serveur à l'heure `t` : échu si l'échéance est passée, sinon effacé (avec sa cause si le serveur la dit). */
export function patchAbsent(p: Partage, t: number, cause?: string): Patch {
  const echu = t >= p.echeance;
  const c = echu ? undefined : causeDe(cause);
  return { etat: echu ? "expire" : "detruit", finLe: echu ? p.echeance : t, vuLe: t, ...(c ? { cause: c } : {}) };
}
export const patchDetruit = (t: number): Patch => ({ etat: "detruit", detruitIci: true, finLe: t, vuLe: t });

/**
 * Envoi à suivre à l'heure `t` : en cours selon le serveur (jamais dit absent) et, selon
 * l'horloge de l'appareil, pas échu depuis plus de GRACE_ECHEANCE_MS. Ce sont aussi les envois
 * qui gardent « Supprimer ».
 */
export const aSuivre = (p: Partage, t: number): boolean => p.sorte === "envoi" && (p.etat === "actif" || p.etat === "epuise") && t < p.echeance + GRACE_ECHEANCE_MS;

/** État connu d'une entrée, tel que le serveur l'écrit. */
const connu = (p: Partage) => ({ gestion: p.gestion, opensUsed: p.ouvertures, state: p.etat === "epuise" ? "draining" : "ready" });

/** Lots de SUIVI_MAX envois, les plus récemment créés d'abord. */
export function lots(suivis: readonly Partage[]): Partage[][] {
  const tri = [...suivis].sort((a, b) => b.creeLe - a.creeLe || (a.id < b.id ? -1 : 1));
  const out: Partage[][] = [];
  for (let i = 0; i < tri.length; i += SUIVI_MAX) out.push(tri.slice(i, i + SUIVI_MAX));
  return out;
}

export function relecteur(s: Pick<Partages, "get" | "liste" | "modifier">, d: DepsRelecture) {
  let passe: AbortController | null = null;
  const erreurs: Record<string, ErreurRelecture> = {};
  /** Prochain lot à surveiller (tour de rôle). */
  let tour = 0;

  /** Une réponse : chaque état qui diffère est écrit (le dernier état connu reste sinon). */
  async function appliquer(suivis: Partage[], etats: Etat[]): Promise<boolean> {
    const t = d.now();
    let ecrit = false;
    for (let i = 0; i < suivis.length; i++) {
      const p = suivis[i]!;
      const e = etats[i]!;
      delete erreurs[p.id];
      const cur = await s.get(p.id);
      if (!cur || cur.etat === "detruit") continue; // retiré ou supprimé ici entre-temps
      if (e.state === "absent") {
        await s.modifier(p.id, patchAbsent(cur, t, e.cause));
        ecrit = true;
      } else if (
        e.opensUsed !== cur.ouvertures ||
        (e.state === "draining") !== (cur.etat === "epuise") ||
        Math.max(1, e.maxOpens) !== cur.ouverturesMax ||
        Math.abs(t + Math.max(0, e.expiresInS) * 1000 - cur.echeance) > ECART_ECHEANCE_MS
      ) {
        await s.modifier(p.id, patchEtat(e, t));
        ecrit = true;
      }
    }
    return ecrit;
  }

  async function boucle(ctl: AbortController): Promise<void> {
    while (!ctl.signal.aborted && d.visible()) {
      const t = d.now();
      const ls = lots((await s.liste()).filter((p) => aSuivre(p, t)));
      if (ls.length === 0) return;
      const suivis = ls[tour % ls.length]!;
      tour = (tour + 1) % ls.length;
      try {
        const etats = await d.surveiller(suivis.map(connu), ctl.signal);
        if (ctl.signal.aborted) return;
        if (await appliquer(suivis, etats)) d.change?.();
      } catch (err) {
        if (ctl.signal.aborted) return;
        const m = erreurDe(err);
        for (const p of suivis) erreurs[p.id] = m;
        d.change?.();
        await d.sleep(err instanceof LimitError ? Math.max(PAUSE_ERREUR_MS, err.retryAfterS * 1000) : PAUSE_ERREUR_MS);
      }
    }
  }

  return {
    /** Erreurs de la dernière surveillance, par identifiant (l'entrée garde son dernier état connu). */
    erreurs: (): Record<string, ErreurRelecture> => ({ ...erreurs }),
    /** Réseau revenu : les erreurs passées ne sont plus dites (la surveillance relancée les redira au besoin). */
    oublierErreurs(): void {
      for (const k of Object.keys(erreurs)) delete erreurs[k];
    },
    /** Suit les envois en cours tant que la page est visible ; une seule boucle à la fois. */
    suivre(): Promise<void> {
      passe?.abort();
      const ctl = (passe = new AbortController());
      return boucle(ctl);
    },
    arreter(): void {
      passe?.abort();
      passe = null;
    },
    /**
     * « Supprimer » : geste de la personne (ni gigue ni limite), sur la carte AFFICHÉE (PG-15,
     * campagne d'essais du 6 décembre) : le serveur est TOUJOURS appelé avec son lien de gestion,
     * même si l'entrée a quitté la base entre-temps (retirée dans un autre onglet ou sur un autre
     * appareil) ; une entrée absente n'est jamais un succès sans le serveur. Rend l'erreur, ou null.
     */
    async detruire(p: Pick<Partage, "id" | "sorte" | "gestion">): Promise<ErreurRelecture | null> {
      if (p.sorte !== "envoi" || p.gestion === "") return "serveur"; // salon : par sa page de gestion
      try {
        await d.detruire(p.gestion);
      } catch (err) {
        if (!(err instanceof NotFoundError)) return erreurDe(err);
      }
      // Détruit sur le serveur : une base illisible n'en fait pas un échec.
      await s.get(p.id).then((x) => x && s.modifier(p.id, patchDetruit(d.now()))).catch(() => undefined);
      delete erreurs[p.id];
      return null;
    },
  };
}
export type Relecteur = ReturnType<typeof relecteur>;
