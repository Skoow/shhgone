// Journal des messages gardé sur l'appareil (base `shhdrop-salon`, magasin `etats`, preuve.ts) :
// ce qui en part quand un message part (décisions du propriétaire du 6 décembre). Pur : aucun
// stockage, aucun réseau ; le décodage des enveloppes est donné par l'appelant (moteur `decoder`).
// Rien ne change au format des trames ni au serveur : les annexes d'un message (réactions,
// modifications, retraits qui le visent) sont reconnues ici, après déchiffrement, par la cible
// chiffrée qu'elles portent ; le serveur ne les distingue toujours pas d'un message.
import type { Enveloppe } from "./engine";
import type { EntreeJournal } from "./preuve";

export type Decodeur = (octets: Uint8Array) => Enveloppe;

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

/** Identifiant (hexadécimal) du message de cette entrée, sa sorte, et sa cible si c'est une annexe. */
function lire(j: EntreeJournal, dec: Decodeur): { id: string; k: string; cible: string | null; e: Enveloppe } | null {
  let e: Enveloppe;
  try {
    e = dec(j.env);
  } catch {
    return null;
  }
  const m = e.message;
  const cible = m.k === "reaction" || m.k === "modif" || m.k === "retrait" ? hex(m.cible) : null;
  return { id: hex(e.id), k: m.k, cible, e };
}

/** Octets d'une entrée retirée mis à zéro (le contenu déchiffré ne reste pas en mémoire). */
const oublier = (j: EntreeJournal) => j.env.fill(0);

/**
 * Le serveur a effacé la trame de rang `seq` (0x0E : lue par tous puis délai, ou 24 h) : son
 * entrée quitte le journal et, si c'est un message, ses annexes aussi (réactions, modifications
 * et retraits qui le visent : ils ne servent plus à rien sans lui, et la base `shhdrop-salon` ne
 * doit pas les garder). Un retrait qui part emmène le talon du message qu'il a retiré, du même
 * siège (apresRetrait : sans lui, le talon redeviendrait une bulle). Une entrée illisible n'est
 * jamais prise pour une annexe. Rend le nouveau journal ; les entrées retirées sont mises à zéro.
 */
export function sansMessage(journal: EntreeJournal[], seq: number, dec: Decodeur): EntreeJournal[] {
  const vise = journal.find((j) => j.seq === seq);
  if (!vise) return journal;
  const l = lire(vise, dec);
  const id = l?.id ?? null;
  const retire = l?.k === "retrait" ? l.cible : null;
  const out: EntreeJournal[] = [];
  for (const j of journal) {
    if (j === vise) oublier(j);
    else if (id !== null && j.seq > seq && lire(j, dec)?.cible === id) oublier(j);
    else if (retire !== null && j.seq < seq && j.siege === vise.siege && estBulle(lire(j, dec), retire)) oublier(j);
    else out.push(j);
  }
  return out;
}

/**
 * Profil répété : un membre renvoie le sien à chaque retour. Le premier (son rang départage deux
 * pseudonymes) et le dernier (photo) suffisent ; ceux d'entre les deux partent, à pseudonyme égal.
 */
export function sansRepeterProfil(journal: EntreeJournal[], siege: number, dec: Decodeur): EntreeJournal[] {
  const profils = journal.flatMap((j) => {
    const m = j.siege === siege ? lire(j, dec)?.e.message : undefined;
    return m?.k === "profil" ? [{ j, pseudo: m.pseudo }] : [];
  });
  const [a, b, c] = profils.slice(-3);
  if (!a || !b || !c || a.pseudo !== b.pseudo || b.pseudo !== c.pseudo) return journal;
  oublier(b.j);
  return journal.filter((j) => j !== b.j);
}

/** Journal plein : le plus ancien message part, avec ses annexes ; les profils (deux ou trois par membre) restent. */
export function sansLePlusAncien(journal: EntreeJournal[], dec: Decodeur): EntreeJournal[] {
  const j = journal.find((x) => lire(x, dec)?.k !== "profil") ?? journal[0];
  return j ? sansMessage(journal, j.seq, dec) : journal;
}

/** Rangs des messages (règles 1 à 3) envoyés avant `limiteMs`. */
export function envoyesAvant(journal: EntreeJournal[], limiteMs: number, dec: Decodeur): number[] {
  return journal.flatMap((j) => {
    const e = lire(j, dec)?.e;
    return e && e.regle !== 0 && e.heureMs < limiteMs ? [j.seq] : [];
  });
}

/** Conversation renouvelée au rang `depart` : tout ce qui précède part, sauf la règle d'effacement en cours. */
export function apresRenouvellement(journal: EntreeJournal[], depart: number, dec: Decodeur): EntreeJournal[] {
  const regle = journal.filter((j) => j.seq <= depart && lire(j, dec)?.k === "regle").at(-1);
  return journal.filter((j) => {
    const garde = j.seq > depart || j === regle;
    if (!garde) oublier(j);
    return garde;
  });
}

const estBulle = (l: ReturnType<typeof lire>, id: string) => l !== null && l.id === id && BULLES.has(l.k);

/**
 * Texte du talon d'un message retiré : jamais affiché (le retrait qui le suit le vide à l'écran),
 * mais le moteur refuse un texte vide.
 */
export const TEXTE_TALON = "…";

/** Sortes de message qu'un retrait vise (ce que l'écran montre comme une bulle). */
const BULLES = new Set(["texte", "reponse", "piece"]);

/**
 * Retrait pour tous du message `cible` par `auteur` (décision du propriétaire du 6 décembre : un
 * message retiré ne doit plus être nulle part, la base `shhdrop-salon` comprise). Son entrée
 * devient un talon (même identifiant, même heure, même règle, texte vide : rejoué avec le
 * retrait, il redonne « message retiré », sans rien du contenu : ni texte, ni nom de fichier, ni
 * clé de pièce) ; ses réactions et ses modifications partent ; le retrait lui-même reste (il
 * n'a que l'identifiant). Un retrait d'un autre que l'auteur du message ne change rien. Les
 * octets des entrées remplacées ou retirées sont mis à zéro.
 *
 * Rend aussi les rangs des modifications de ce message écrites par `moi` (seul l'auteur
 * modifie) : l'appelant les retire du serveur (`0x02`, qui ne vérifie que l'auteur), car elles
 * portent le texte du message. Les réactions, qui ne portent qu'un emoji et l'identifiant, ne
 * sont pas retirées du serveur : chacune lui dirait à quel message elle répondait (plus que
 * « retirée par son auteur ») ; elles s'y effacent selon leur règle, 24 h au plus.
 */
export function apresRetrait(
  journal: EntreeJournal[],
  cible: Uint8Array,
  auteur: number,
  moi: number,
  dec: Decodeur,
  enc: (e: Enveloppe) => Uint8Array,
): { journal: EntreeJournal[]; aRetirer: number[] } {
  const id = hex(cible);
  const lus = journal.map((j) => lire(j, dec));
  const i = lus.findIndex((l) => l !== null && l.id === id && BULLES.has(l.k));
  if (i >= 0 && journal[i]!.siege !== auteur) return { journal, aRetirer: [] }; // pas l'auteur
  const out: EntreeJournal[] = [];
  const aRetirer: number[] = [];
  journal.forEach((j, k) => {
    const l = lus[k];
    if (k === i && l) {
      const talon = enc({ id: l.e.id, heureMs: l.e.heureMs, regle: l.e.regle, message: { k: "texte", x: TEXTE_TALON } });
      oublier(j);
      out.push({ ...j, env: talon });
    } else if (l && l.cible === id && (l.k === "reaction" || l.k === "modif")) {
      if (l.k === "modif" && j.siege === moi && moi === auteur) aRetirer.push(j.seq);
      oublier(j);
    } else out.push(j);
  });
  return { journal: out, aRetirer };
}
