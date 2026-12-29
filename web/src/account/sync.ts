// « Mes partages » de l'appareil ↔ coffre privé du compte (spec §33, D42-30, D42-69 ; conception
// compte §21.8, §37.11 A-G2 et A-G8). Fonctions pures : la session (session.svelte.ts) les applique
// à l'ouverture et à chaque ajout, retrait ou mise à jour faits sur l'appareil.
// - Listes du coffre : `envois` { id, cree, expire, gestion, taille, elements, ouvertures_max,
//   libelle? } (format d'avant le 25 novembre, inchangé) ; `salons` (salons créés) { id, cree,
//   expire, invitation, libelle, gestion, + retour? } ; `rejoints` (salons où la personne est
//   entrée, D42-69) { id, cree, expire, invitation, libelle, + retour? }. `libelle` d'un salon : son
//   nom (D42-69), "" s'il n'en a pas. Retour d'un clic : { jeton, siege, k_maitre, pseudo, couleur }
//   (+ graine_retour?, et mdp? pour un salon créé seulement, D42-113)
//   (K_maître_s vaut le mot de passe pour ce salon : il n'existe que dans ce coffre chiffré, que le
//   serveur ne peut pas ouvrir). `recus` (partages reçus et ouverts avec le compte connecté,
//   D42-75) { id, f: 2, cree, expire, lien, taille, elements, restantes, libelle? } (`restantes` :
//   ouvertures encore possibles pour d'autres à la première ouverture, date `cree`) : `lien` est le lien de
//   partage (K_lien ; sans mot de passe, il suffit à ouvrir), JAMAIS le mot de passe ; `f: 2`
//   distingue ce format de celui de l'historique retiré le 25 novembre. Une entrée d'un ancien
//   format (`recus` ou `rejoints` de cet historique) est mal formée et retirée.
// - Une entrée est identifiée d'un appareil à l'autre par son lien de gestion (salon rejoint : son
//   lien d'invitation) ; son `id` est celui de l'appareil qui l'a créée. JAMAIS le mot de passe d'un partage ni d'un salon rejoint (celui d'un salon créé : D42-113)
//   (nettoyer à la relecture). Envoi : depuis le 5 décembre 2026, son lien de partage (`lien`,
//   facultatif), pour « Vérifier le contenu » sans compter d'ouverture. L'état des relectures (ouvertures, « détruit »)
//   n'est pas synchronisé : chaque appareil relit.
// - Fusion : les entrées créées ici et absentes du coffre y entrent (partages reçus : par
//   l'écriture différée, `differer`) ; celles du coffre absentes de
//   l'appareil y viennent (origine « compte ») ; une entrée « compte » absente du coffre a été
//   retirée sur un autre appareil et part d'ici ; une entrée finie depuis 7 jours part du coffre ;
//   un salon de l'appareil sans retour (gardé avant la confirmation par passkey de la liste de
//   « Salons », ou scellé par une K_L perdue : décision du propriétaire du 6 décembre) reprend
//   celui du coffre ; un salon encore scellé n'est pas écrit dans le coffre avant la confirmation.
// Limite assumée : une entrée créée sur A, retirée sur B, revient dans le coffre à la prochaine
// connexion de A si A la garde encore (pas de pierre tombale ; elle s'efface 7 jours après sa fin).
import { cleDe, nettoyer, nettoyerRetour, perime, type Partage, type Retour } from "../storage/partages";
import type { CoffrePrive, EntreePrivee } from "./vaults";

type Liste = "envois" | "salons" | "rejoints" | "recus";
const LISTES: readonly Liste[] = ["envois", "salons", "rejoints", "recus"];
const listeDe = (p: Pick<Partage, "sorte">): Liste => (p.sorte === "envoi" ? "envois" : p.sorte === "salon" ? "salons" : p.sorte === "recu" ? "recus" : "rejoints");
/** Entrée créée ici depuis moins de ce délai : par l'écriture différée seulement (PG-3 ; délai le plus long de session.svelte.ts `delai`). */
export const RECENT_MS = 720_000;
/** Clés (cleDe) de toutes les entrées valides du coffre. */
export function clesDuCoffre(c: CoffrePrive): Set<string> {
  const s = new Set<string>();
  for (const l of LISTES)
    for (const v of c[l]) {
      const k = cleCoffre(l, v);
      if (k !== null) s.add(k);
    }
  return s;
}
/** Format des entrées `recus` (D42-75). */
const FORMAT_RECU = 2;

// Entrée libre (D42-113) : `graine_retour` (les deux listes) et `mdp` (salons créés seulement),
// écrits seulement s'ils existent : une entrée sans eux garde sa forme d'avant.
const retourVers = (r: Retour | undefined, salonCree = false) =>
  r
    ? {
        jeton: r.jeton,
        siege: r.siege,
        k_maitre: r.kMaitre,
        pseudo: r.pseudo,
        couleur: r.couleur,
        ...(r.graineRetour ? { graine_retour: r.graineRetour } : {}),
        ...(salonCree && r.mdp ? { mdp: r.mdp } : {}),
      }
    : {};
const retourDe = (v: EntreePrivee): Retour | undefined =>
  nettoyerRetour({ jeton: v.jeton, siege: v.siege, kMaitre: v.k_maitre, pseudo: v.pseudo, couleur: v.couleur, graineRetour: v.graine_retour, mdp: v.mdp });

export function versCoffre(p: Partage): EntreePrivee {
  if (p.sorte === "recu") return { id: p.id, f: FORMAT_RECU, cree: p.creeLe, expire: p.echeance, lien: p.lien, taille: p.taille, elements: p.elements, restantes: p.ouvertures, ...(p.nom !== "" ? { libelle: p.nom } : {}) };
  if (p.sorte === "rejoint") return { id: p.id, cree: p.creeLe, expire: p.echeance, invitation: p.invitation, libelle: p.nom, ...retourVers(p.retour) };
  const base = { id: p.id, cree: p.creeLe, expire: p.echeance, gestion: p.gestion };
  if (p.sorte === "envoi") return { ...base, taille: p.taille, elements: p.elements, ouvertures_max: p.ouverturesMax, ...(p.nom !== "" ? { libelle: p.nom } : {}), ...(p.lien ? { lien: p.lien } : {}) };
  return { ...base, invitation: p.invitation, libelle: p.nom, ...retourVers(p.retour, true) };
}

/** Entrée du coffre en entrée de l'appareil (origine « compte ») ; mal formée : null. */
export function deCoffre(liste: Liste, v: EntreePrivee, now: number): Partage | null {
  const envoi = liste === "envois";
  const recu = liste === "recus";
  if (recu && v.f !== FORMAT_RECU) return null;
  return nettoyer({
    id: v.id,
    sorte: envoi ? "envoi" : recu ? "recu" : liste === "salons" ? "salon" : "rejoint",
    origine: "compte",
    gestion: liste === "rejoints" || recu ? "" : v.gestion,
    invitation: envoi || recu ? "" : v.invitation,
    ...(recu || (envoi && v.lien !== undefined) ? { lien: v.lien } : {}),
    nom: (v.libelle ?? "") as string,
    taille: envoi || recu ? v.taille : 0,
    elements: envoi || recu ? v.elements : 0,
    creeLe: v.cree,
    echeance: v.expire,
    ouvertures: recu ? v.restantes : 0,
    ouverturesMax: envoi ? v.ouvertures_max : 0,
    etat: "actif",
    vuLe: typeof v.cree === "number" ? Math.min(now, v.cree) : v.cree,
    finLe: 0,
    detruitIci: false,
    retour: envoi || recu ? undefined : retourDe(v),
  });
}

const cleCoffre = (liste: Liste, v: EntreePrivee): string | null => {
  const p = deCoffre(liste, v, 0);
  return p === null ? null : cleDe(p);
};

/** Ajoute une entrée de l'appareil au coffre (même lien ou même id déjà là : rien). */
export function ajouterEntree(c: CoffrePrive, p: Partage): CoffrePrive {
  const l = listeDe(p);
  const k = cleDe(p);
  if (c[l].some((v) => v.id === p.id || cleCoffre(l, v) === k)) return c;
  return { ...c, [l]: [...c[l], versCoffre(p)] };
}

/** Retire du coffre l'entrée du même lien. */
export function retirerEntree(c: CoffrePrive, p: Partage): CoffrePrive {
  const l = listeDe(p);
  const k = cleDe(p);
  return {
    ...c,
    [l]: c[l].filter((v) => {
      const x = cleCoffre(l, v);
      return x === null ? v.id !== p.id : x !== k;
    }),
  };
}

/**
 * Mise à jour d'un salon (nom, retour, nouvelle invitation, retour oublié à la fin) : l'entrée du
 * coffre est remplacée. Entrée encore scellée (aucun retour lisible ici, liste pas confirmée) : le
 * coffre garde le sien.
 */
export function remplacerEntree(c: CoffrePrive, p: Partage): CoffrePrive {
  const l = listeDe(p);
  const k = cleDe(p);
  const vieille = c[l].find((v) => cleCoffre(l, v) === k);
  if (p.scelle && !p.retour && vieille) return c;
  return ajouterEntree(retirerEntree(c, p), p);
}

const memeSalon = (a: Partage, b: Partage): boolean => {
  const f = (p: Partage) => JSON.stringify(versCoffre({ ...p, id: "", creeLe: 0 }));
  return f(a) === f(b);
};

/**
 * `differer` (D42-75) : partages reçus ouverts sur la page « /s » (origine « local », absents du
 * coffre) ; la session les écrit par l'écriture DIFFÉRÉE (2 à 12 min, §37.11 A-G2), jamais avec
 * l'écriture immédiate de l'ouverture de session : l'heure d'écriture du coffre ne suit pas de
 * près l'ouverture du partage. Aussi (PG-3, campagne d'essais du 6 décembre) toute entrée créée
 * ici depuis moins de RECENT_MS (le délai le plus long de l'écriture différée) : un rechargement
 * juste après un envoi ne l'écrit plus aussitôt dans le coffre.
 * `retraits` (PG-2) : clés des entrées retirées ici et pas encore écrites dans le coffre ; celles
 * du coffre sont retirées (écriture immédiate de la fusion) et jamais importées de nouveau.
 * `serveur` : heure du serveur, seule à faire partir une entrée finie ; null : aucune ne part.
 * Salon changé ici (nom, retour, invitation) et pas encore écrit (page rechargée avant l'écriture
 * différée) : dans `differer`. Un seul appareil par compte : la version d'ici est la plus récente.
 */
export function fusionner(
  local: readonly Partage[],
  coffre: CoffrePrive,
  now: number,
  retraits: readonly string[] = [],
  serveur: number | null = null,
): { coffre: CoffrePrive | null; importer: Partage[]; retirer: string[]; completer: Partage[]; differer: Partage[] } {
  let change = false;
  const retires = new Set(retraits);
  // Tout ce qui n'est pas une des quatre listes (pass, mois de la clé vérifiée) est gardé tel quel.
  const garde: CoffrePrive = { ...coffre, salons: [], recus: [], rejoints: [], envois: [] };
  const duCoffre: Partage[] = [];
  for (const l of LISTES)
    for (const v of coffre[l]) {
      const p = deCoffre(l, v, now);
      // Mal formée (autre version, ancien format, appareil défaillant), finie depuis 7 jours ou en double : retirée.
      if (p === null || perime(p, serveur) || retires.has(cleDe(p)) || duCoffre.some((x) => cleDe(x) === cleDe(p))) {
        change = true;
        continue;
      }
      garde[l].push(v);
      duCoffre.push(p);
    }
  const cles = new Set(duCoffre.map(cleDe));
  const ici = new Set(local.map(cleDe));
  const importer = duCoffre.filter((p) => !ici.has(cleDe(p)));
  const retirer = local.filter((p) => p.origine === "compte" && !cles.has(cleDe(p))).map((p) => p.id);
  // Salon gardé ici sans retour ni scellé (écrit avant la confirmation, ou scellé illisible oublié) : celui du coffre.
  const completer: Partage[] = [];
  for (const p of local) {
    if (p.sorte === "envoi" || p.sorte === "recu" || p.retour || p.scelle) continue;
    const v = duCoffre.find((x) => cleDe(x) === cleDe(p));
    if (v?.retour) completer.push({ ...p, nom: p.nom || v.nom, retour: v.retour });
  }
  let c = garde;
  const differer: Partage[] = [];
  for (const p of local) {
    const v = p.retour && duCoffre.find((x) => cleDe(x) === cleDe(p));
    if (v && !memeSalon(p, v)) differer.push(p);
    if (p.origine !== "local" || cles.has(cleDe(p)) || perime(p, serveur)) continue;
    // Salon encore scellé, liste pas encore confirmée par la passkey (décision du propriétaire du
    // 6 décembre) : rien de lisible à écrire ; il entre dans le coffre à la fusion qui suit la
    // confirmation, avec son retour et son nom.
    if (p.scelle && !p.retour && p.nom === "") continue;
    if (p.sorte === "recu" || now - p.creeLe < RECENT_MS) {
      differer.push(p);
      cles.add(cleDe(p));
      continue;
    }
    const next = ajouterEntree(c, p);
    if (next !== c) {
      c = next;
      cles.add(cleDe(p));
      change = true;
    }
  }
  return { coffre: change ? c : null, importer, retirer, completer, differer };
}
