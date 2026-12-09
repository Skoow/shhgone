import { describe, expect, it } from "vitest";
import { parOrdreAlpha } from "./ordre";

describe("parOrdreAlpha", () => {
  it("range dans la langue donnée, accents et majuscules ignorés", () => {
    const l = ["Sécurité", "Offres", "envoyer", "Été", "Aide"];
    expect(parOrdreAlpha(l, (x) => x, "fr")).toEqual(["Aide", "envoyer", "Été", "Offres", "Sécurité"]);
  });
  it("ne modifie pas la liste d'origine ; anglais", () => {
    const l = [{ n: "Shares" }, { n: "Rooms" }, { n: "Home" }, { n: "Settings" }];
    expect(parOrdreAlpha(l, (x) => x.n, "en").map((x) => x.n)).toEqual(["Home", "Rooms", "Settings", "Shares"]);
    expect(l[0]!.n).toBe("Shares");
  });
});
