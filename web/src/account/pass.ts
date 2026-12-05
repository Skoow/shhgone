// Pass des offres payantes dans le coffre PRIVÉ du compte (conception du paiement §6.2, DP-8) :
// ouvert seulement avec le mot de passe (jamais par le séquestre du profil), pour retrouver une
// offre payée sur un autre appareil. À l'ouverture d'une session : les pass de l'appareil absents
// du coffre y sont écrits, ceux du coffre absents de l'appareil y sont rangés (base des pass de l'appareil,
// paiement/pass.ts). Le serveur du compte ne voit qu'un coffre chiffré de plus ; rien ne relie le
// compte au paiement chez nous (le serveur du paiement ne connaît pas le compte).
import { b64u, unb64u } from "../engine/pure";
import { garder, lirePasses, ORIGINES_PASS, type OriginePass, type PassGarde } from "../paiement/pass";
import type { CoffrePrive, EntreePrivee } from "./vaults";

/** Entrée du coffre : identifiant de l'enregistrement de l'appareil, pass et formule ; rien d'autre. */
export function passEnEntree(g: PassGarde): EntreePrivee {
  return { id: g.id, p: b64u(g.pass), offre: g.offre, jours: g.jours, moyen: g.moyen, cree: g.cree };
}

/**
 * Pass lu dans le coffre ; null s'il est mal formé (ignoré, jamais une erreur de session). Une
 * entrée écrite avant D42-44 porte encore `renouvelle` (ignoré). Une entrée écrite avant D42-45
 * peut porter un lieu déclaré : ignoré à la lecture, plus jamais écrit. Origines : ORIGINES_PASS.
 */
export function passDeEntree(e: EntreePrivee): PassGarde | null {
  try {
    const pass = typeof e.p === "string" ? unb64u(e.p) : null;
    if (
      pass === null ||
      pass.length !== 32 ||
      (e.offre !== "plus" && e.offre !== "pro") ||
      (e.jours !== 30 && e.jours !== 365) ||
      !(ORIGINES_PASS as readonly unknown[]).includes(e.moyen) ||
      !Number.isSafeInteger(e.cree)
    )
      return null;
    // Rangé depuis le coffre : une commande d'un autre appareil n'attend plus rien ici.
    return { id: e.id, pass, offre: e.offre, jours: e.jours, moyen: e.moyen as OriginePass, enAttente: false, cree: e.cree as number };
  } catch {
    return null;
  }
}

/** Même pass (mêmes octets), quel que soit l'identifiant. */
const meme = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * Pass écartés de la fusion (décision du propriétaire du 6 décembre, campagne d'essais, n° 14) :
 * `refuses`, pass que le serveur a refusés parce qu'ils appartiennent pour toujours à un autre
 * compte (409 `pass_autre_compte`) : jamais écrits dans le coffre, retirés du coffre s'ils y sont
 * déjà, jamais comptés comme « à ranger » ; `attente`, pass que le serveur n'a pas encore pu
 * vérifier (réseau) : pas écrits cette fois, comptés « à ranger » (réessayés). Clés : b64u du pass.
 */
export type Ecartes = { refuses?: ReadonlySet<string>; attente?: ReadonlySet<string> };

/**
 * Fusion : pass de l'appareil absents du coffre (rendus pour l'écriture, `null` si rien à écrire),
 * et pass du coffre absents de l'appareil (rangés ici). Les commandes encore en attente sur cet
 * appareil ne partent pas au coffre (un paiement non confirmé n'a rien à retrouver), ni les pass
 * écartés (`Ecartes`).
 */
export async function synchroniserPass(idb: IDBFactory, prive: CoffrePrive, ecartes: Ecartes = {}): Promise<((p: CoffrePrive) => CoffrePrive) | null> {
  const refuse = (x: PassGarde["pass"]) => ecartes.refuses?.has(b64u(x)) === true;
  const ecarte = (x: PassGarde["pass"]) => refuse(x) || ecartes.attente?.has(b64u(x)) === true;
  const ici = await lirePasses(idb);
  const ducoffre = (prive.pass ?? []).map(passDeEntree).filter((x): x is PassGarde => x !== null);
  for (const g of ducoffre) if (!refuse(g.pass) && !ici.some((x) => meme(x.pass, g.pass))) await garder(idb, { ...g, compte: true });
  await marquerRanges(idb, prive, ecartes);
  const nouveaux = ici.filter((x) => !x.enAttente && !ecarte(x.pass) && !ducoffre.some((g) => meme(g.pass, x.pass)));
  const aRetirer = (prive.pass ?? []).some((e) => typeof e.p === "string" && ecartes.refuses?.has(e.p));
  if (nouveaux.length === 0 && !aRetirer) return null;
  return (p) => {
    const garde = (p.pass ?? []).filter((e) => !(typeof e.p === "string" && ecartes.refuses?.has(e.p)));
    const deja = garde.map(passDeEntree).filter((x): x is PassGarde => x !== null);
    const ajout = nouveaux.filter((x) => !deja.some((g) => meme(g.pass, x.pass)) && !garde.some((e) => e.id === x.id));
    if (ajout.length === 0 && garde.length === (p.pass ?? []).length) return p;
    return { ...p, pass: [...garde, ...ajout.map(passEnEntree)] };
  };
}

/**
 * Pass de l'appareil présents (mêmes octets) dans le coffre `prive` tel que le serveur l'a
 * confirmé : marqués `compte` (ils suivent le compte, paiement/pass.ts retirerPassDuCompte).
 * Rend le nombre de pass utilisables (ni en attente, ni refusés pour un autre compte) qui ne sont
 * pas encore dans le coffre : à réessayer.
 */
export async function marquerRanges(idb: IDBFactory, prive: CoffrePrive, ecartes: Ecartes = {}): Promise<number> {
  const ducoffre = (prive.pass ?? []).map(passDeEntree).filter((x): x is PassGarde => x !== null);
  let manquent = 0;
  for (const g of await lirePasses(idb)) {
    if (ecartes.refuses?.has(b64u(g.pass))) continue;
    const dedans = ducoffre.some((x) => meme(x.pass, g.pass));
    if (dedans && g.compte !== true) await garder(idb, { ...g, compte: true }, { garderEtat: true });
    if (!dedans && !g.enAttente) manquent++;
  }
  return manquent;
}
