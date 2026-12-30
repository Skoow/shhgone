/** Allure du dessin : la découpe de l'écran, l'arrondi des coins, un pliant ouvert. Inconnu : un téléphone courant. */
export type Allure = { decoupe: "ilot" | "encoche" | "point" | "bouton"; coins: "ronds" | "moyens" | "carres"; pliant: boolean };

export function allure(marque: string | null | undefined, modele: string | null | undefined): Allure {
  const m = `${marque ?? ""} ${modele ?? ""}`.toLowerCase();
  const pliant = /\bfold/.test(m);
  const iphone = /iphone(?: (se|x|\d{1,2}))?(.*)/.exec(m);
  if (iphone) {
    const [, n = "", suite = ""] = iphone;
    const ancien = n === "se" || (Number(n) >= 1 && Number(n) <= 8);
    const encoche = n === "x" || (Number(n) >= 10 && Number(n) <= 13) || (n === "14" && !suite.includes("pro")) || (n === "16" && suite.startsWith("e"));
    return { decoupe: ancien ? "bouton" : encoche ? "encoche" : "ilot", coins: "ronds", pliant };
  }
  return { decoupe: "point", coins: /ultra/.test(m) ? "carres" : /google|pixel/.test(m) ? "ronds" : "moyens", pliant };
}
