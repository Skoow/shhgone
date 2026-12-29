// Règles du pseudo montrées pendant la saisie (création de compte, page Compte ; 28 novembre).
// Simple affichage : la règle qui fait foi reste celle du moteur (`shhdrop_core::texte::
// pseudo_nouveau`, engine/core/src/texte.rs : PSEUDO_NOUVEAU_MIN, PSEUDO_MAX, A-Z a-z 0-9 et `_`, sauf `_` en
// premier (D42-159), après nettoyage), appliquée par verifierSaisie puis par le serveur. Ces deux fonctions la reprennent
// pour la liste à cocher, et regles-pseudo.test.ts vérifie qu'elles disent la même chose que les
// vecteurs communs (engine/vectors/compte-v3.json, section `pseudo`) et que les bornes sont celles
// du moteur. Aucune requête ici.

/** Bornes du moteur (texte.rs, PSEUDO_NOUVEAU_MIN et PSEUDO_MAX), en graphèmes. */
export const PSEUDO_MIN = 3;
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

/** Lettres et chiffres de `p` : 2 au moins (« a__ » est trop court). */
const nbAlnum = (p: string) => p.replace(/[^A-Za-z0-9]/g, "").length;

/**
 * Règles montrées : `lettres` (toute lettre ou tout chiffre est de A-Z a-z 0-9 : un accent ou un
 * chiffre d'une autre écriture la fait passer au rouge), `speciaux` (tout autre caractère, espace,
 * ponctuation ou émoji, est _), `longueur` ; `debut` (pas de _ en premier) n'est pas une ligne de
 * la liste, seulement dit sous le champ ; `caracteres` : les trois à la fois (règle du moteur).
 */
export type Regles = { lettres: boolean; speciaux: boolean; debut: boolean; caracteres: boolean; longueur: boolean };

/** Pourquoi la forme de `v` est refusée (dit sous le champ et dans la bulle). */
export type RaisonPseudo = "caracteres" | "debut" | "court" | "long";

/** La première règle de forme que `v` ne tient pas, ou null (toutes tenues, ou saisie vide). */
export function raisonPseudo(v: string): RaisonPseudo | null {
  const p = nettoyer(v);
  if (p === "") return null;
  if (!/^\w+$/.test(p)) return "caracteres";
  if (p.startsWith("_")) return "debut";
  return p.length < PSEUDO_MIN || nbAlnum(p) < 2 ? "court" : p.length > PSEUDO_MAX ? "long" : null;
}

/** Chaque règle tenue ou non par la saisie `v` (vide : aucune n'est tenue). */
export function reglesPseudo(v: string): Regles {
  const p = nettoyer(v);
  const n = graphemes(p);
  const cars = [...p];
  const lettreOuChiffre = (c: string) => /[\p{L}\p{N}\p{M}]/u.test(c);
  const lettres = p !== "" && cars.every((c) => !lettreOuChiffre(c) || /[A-Za-z0-9]/.test(c));
  const speciaux = p !== "" && cars.every((c) => lettreOuChiffre(c) || c === "_");
  const debut = p !== "" && !p.startsWith("_");
  const caracteres = lettres && speciaux && debut;
  return { lettres, speciaux, debut, caracteres, longueur: n >= PSEUDO_MIN && n <= PSEUDO_MAX && (!caracteres || nbAlnum(p) >= 2) };
}
