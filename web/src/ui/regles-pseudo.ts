// Règles du pseudo montrées pendant la saisie (création de compte, page Compte ; 28 novembre).
// Simple affichage : la règle qui fait foi reste celle du moteur (`shhdrop_core::texte::
// pseudo_valide`, engine/core/src/texte.rs : PSEUDO_MIN, PSEUDO_MAX, A-Z a-z 0-9, et `-` `_` entre
// deux lettres ou chiffres (D42-47), après nettoyage), appliquée par verifierSaisie puis par le serveur. Ces deux fonctions la reprennent
// pour la liste à cocher, et regles-pseudo.test.ts vérifie qu'elles disent la même chose que les
// vecteurs communs (engine/vectors/compte-v3.json, section `pseudo`) et que les bornes sont celles
// du moteur. Aucune requête ici.

/** Bornes du moteur (texte.rs, PSEUDO_MIN et PSEUDO_MAX), en graphèmes. */
export const PSEUDO_MIN = 2;
export const PSEUDO_MAX = 24;

/** Comme le moteur : contrôles et caractères invisibles retirés, espaces au bord retirées, NFC. */
function nettoyer(v: string): string {
  return v
    .normalize("NFC")
    .replace(/[\p{Cc}\p{Default_Ignorable_Code_Point}]/gu, "")
    .trim();
}

function graphemes(s: string): number {
  const Seg = (Intl as { Segmenter?: typeof Intl.Segmenter }).Segmenter;
  return Seg ? [...new Seg(undefined, { granularity: "grapheme" }).segment(s)].length : [...s].length;
}

/**
 * Règles montrées (2 décembre, D42-65 : liste découpée ; réécrites le 6 décembre, campagne
 * d'essais, COMPTE-12 : la règle fautive passe au rouge ; puis le 8 décembre, demande du
 * propriétaire : trois lignes « Lettres majuscules et minuscules, chiffres », « Caractères
 * spéciaux : - et _ », « De 2 à 24 caractères ») : `lettres` (toute lettre ou tout chiffre est
 * de A-Z a-z 0-9 : un accent ou un chiffre d'une autre écriture la fait passer au rouge),
 * `speciaux` (tout autre caractère, espace, ponctuation ou émoji, est - ou _), `longueur` ;
 * `separateur` (- et _ seulement entre deux lettres ou chiffres : ni au bord, ni doublés) n'est
 * plus une ligne de la liste, seulement dit sous le champ quand elle n'est pas tenue ;
 * `caracteres` : les trois à la fois (règle de caractères du moteur).
 */
export type Regles = { lettres: boolean; speciaux: boolean; separateur: boolean; caracteres: boolean; longueur: boolean };

/** Pourquoi la forme de `v` est refusée (2 décembre : dit sous le champ et dans la bulle). */
export type RaisonPseudo = "caracteres" | "separateur" | "court" | "long";

/**
 * La première règle de forme que `v` ne tient pas, ou null (tenues toutes, ou saisie vide : rien
 * n'est dit tant que le champ est vide). Caractères hors de A-Z a-z 0-9 - _ d'abord, puis
 * séparateur (« - » ou « _ ») au bord ou doublé, puis longueur.
 */
export function raisonPseudo(v: string): RaisonPseudo | null {
  const p = nettoyer(v);
  if (p === "") return null;
  if (!/^[A-Za-z0-9_-]+$/.test(p)) return "caracteres";
  if (!/^[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)*$/.test(p)) return "separateur";
  const n = graphemes(p);
  return n < PSEUDO_MIN ? "court" : n > PSEUDO_MAX ? "long" : null;
}

/** Chaque règle tenue ou non par la saisie `v` (vide : aucune n'est tenue). */
export function reglesPseudo(v: string): Regles {
  const p = nettoyer(v);
  const n = graphemes(p);
  const cars = [...p];
  const lettreOuChiffre = (c: string) => /[\p{L}\p{N}\p{M}]/u.test(c);
  const lettres = p !== "" && cars.every((c) => !lettreOuChiffre(c) || /[A-Za-z0-9]/.test(c));
  const speciaux = p !== "" && cars.every((c) => lettreOuChiffre(c) || c === "-" || c === "_");
  const separateur = p !== "" && /^[^-_]+(?:[-_][^-_]+)*$/.test(p);
  return { lettres, speciaux, separateur, caracteres: lettres && speciaux && separateur, longueur: n >= PSEUDO_MIN && n <= PSEUDO_MAX };
}
