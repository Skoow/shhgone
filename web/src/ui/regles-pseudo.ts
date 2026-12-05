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
 * d'essais, COMPTE-12 : la règle fautive passe au rouge) : `lettres` (seulement A-Z a-z 0-9 - _ :
 * tout autre caractère, espace, accent, ponctuation ou émoji, la fait passer au rouge), `longueur`,
 * `speciaux` (- et _ seulement entre deux autres caractères : ni au bord, ni doublés) ;
 * `caracteres` : les deux à la fois (règle de caractères du moteur).
 */
export type Regles = { lettres: boolean; speciaux: boolean; caracteres: boolean; longueur: boolean };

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
  const lettres = p !== "" && /^[A-Za-z0-9_-]+$/.test(p);
  const speciaux = p !== "" && /^[^-_]+(?:[-_][^-_]+)*$/.test(p);
  return { lettres, speciaux, caracteres: lettres && speciaux, longueur: n >= PSEUDO_MIN && n <= PSEUDO_MAX };
}
