// Le téléphone tel que l'app le déclare (conception du compte par passkey §3.7) : champ `telephone` du coffre de
// profil, écrit par l'app seule. Le serveur ne le voit pas et rien ne le prouve : chaque champ est jugé seul, un
// champ faux est ignoré. Vecteurs communs avec le moteur : engine/vectors/telephone-v1.json.

export type TelephoneDeclare = {
  marque: string | null;
  modele: string | null;
  systeme: string | null;
  app: string | null;
  /** Dernière ouverture, à la minute, UTC (« 2026-12-30T16:48Z »). */
  vu: string | null;
};

/** Lettres, chiffres, ponctuation, symboles, espaces simples ; ni contrôle, ni inversion de sens, ni invisible. */
const LISIBLE = /^(?! )(?:[\p{L}\p{N}\p{P}\p{S}]| (?! |$))+$/u;
const INVISIBLE = /\p{Default_Ignorable_Code_Point}/u;
const texte = (v: unknown, max: number): string | null => (typeof v === "string" && [...v].length <= max && LISIBLE.test(v) && !INVISIBLE.test(v) ? v : null);

const AVANCE_MS = 300_000;
/** Vraie minute, pas dans l'avenir (5 min d'écart d'horloge admises). */
function moment(v: unknown, maintenant: number): string | null {
  if (typeof v !== "string" || !/^2\d{3}-\d{2}-\d{2}T\d{2}:\d{2}Z$/.test(v)) return null;
  const t = Date.parse(v);
  return !Number.isNaN(t) && new Date(t).toISOString().startsWith(v.slice(0, 16)) && t <= maintenant + AVANCE_MS ? v : null;
}

/** `v` : le champ `telephone` du coffre ; null : absent ou illisible en entier. */
export function telephoneDeclare(v: unknown, maintenant: number): TelephoneDeclare | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const t = {
    marque: texte(o.marque, 40),
    modele: texte(o.modele, 60),
    systeme: texte(o.systeme, 40),
    app: texte(o.app, 20),
    vu: moment(o.vu, maintenant),
  };
  return Object.values(t).some((x) => x !== null) ? t : null;
}

/** « Google Pixel 9 » ; la marque n'est pas répétée ; null : inconnu. */
export function nomTelephone(t: TelephoneDeclare | null): string | null {
  if (!t?.modele) return t?.marque ?? null;
  const { marque, modele } = t;
  return !marque || modele.toLowerCase().startsWith(marque.toLowerCase()) ? modele : `${marque} ${modele}`;
}
