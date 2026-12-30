import { describe, expect, it } from "vitest";
import { parOrdreAlpha } from "./ordre";

describe("parOrdreAlpha", () => {
  it("range dans la langue donnée, accents et majuscules ignorés", () => {
    const l = ["Sécurité", "Compte", "envoyer", "Été", "Aide"];
    expect(parOrdreAlpha(l, (x) => x, "fr")).toEqual(["Aide", "Compte", "envoyer", "Été", "Sécurité"]);
  });
  it("ne modifie pas la liste d'origine ; anglais", () => {
    const l = [{ n: "Status" }, { n: "Report" }, { n: "Home" }, { n: "Settings" }];
    expect(parOrdreAlpha(l, (x) => x.n, "en").map((x) => x.n)).toEqual(["Home", "Report", "Settings", "Status"]);
    expect(l[0]!.n).toBe("Status");
  });
});
