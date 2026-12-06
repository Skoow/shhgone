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

/** Identifiant (hexadécimal) du message de cette entrée, et sa cible si c'est une annexe. */
function lire(j: EntreeJournal, dec: Decodeur): { id: string; cible: string | null } | null {
  let e: Enveloppe;
  try {
    e = dec(j.env);
  } catch {
    return null;
  }
  const m = e.message;
  const cible = m.k === "reaction" || m.k === "modif" || m.k === "retrait" ? hex(m.cible) : null;
  return { id: hex(e.id), cible };
}

/** Octets d'une entrée retirée mis à zéro (le contenu déchiffré ne reste pas en mémoire). */
const oublier = (j: EntreeJournal) => j.env.fill(0);

/**
 * Le serveur a effacé la trame de rang `seq` (0x0E : lue par tous puis délai, ou 24 h) : son
 * entrée quitte le journal et, si c'est un message, ses annexes aussi (réactions, modifications
 * et retraits qui le visent : ils ne servent plus à rien sans lui, et la base `shhdrop-salon` ne
 * doit pas les garder). Une entrée illisible n'est jamais prise pour une annexe. Rend le
 * nouveau journal ; les entrées retirées sont mises à zéro.
 */
export function sansMessage(journal: EntreeJournal[], seq: number, dec: Decodeur): EntreeJournal[] {
  const vise = journal.find((j) => j.seq === seq);
  if (!vise) return journal;
  const id = lire(vise, dec)?.id ?? null;
  const out: EntreeJournal[] = [];
  for (const j of journal) {
    if (j === vise || (id !== null && j.seq > seq && lire(j, dec)?.cible === id)) oublier(j);
    else out.push(j);
  }
  return out;
}
