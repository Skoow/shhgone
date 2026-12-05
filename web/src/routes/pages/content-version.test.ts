// Page Sécurité, « Vérifier cette version » d'un site construit avec un numéro publié
// (SHH_VERSION, Release) : la page cite le numéro et le commit, et ses commandes vérifient
// ce numéro-là (demande du 4 décembre). Sans numéro : content.test.ts (« dev »).
import { describe, expect, test, vi } from "vitest";

vi.mock("../../app/build", () => ({ BUILD_ID: "abcdef0", VERSION: "1.0.1", SHOWN: "1.0.1" }));

const { infoPage } = await import("./content");

describe("site d'une Release : version 1.0.1", () => {
  const sub = (lang: "fr" | "en", id: string) =>
    infoPage("securite", lang).blocks.find((b) => b.id === "verifier")!.sub!.find((s) => s.id === id)!;

  test("la version et son commit, une idée par paragraphe", () => {
    expect(sub("fr", "version").p).toEqual([
      "Ce site annonce la version 1.0.1, construite depuis le commit abcdef0.",
      "Sur la page des versions publiées (lien dans les détails techniques, en bas de cette page), la version « web-v1.0.1 » doit nommer ce même commit.",
    ]);
    expect(sub("en", "version").p).toEqual([
      "This site announces version 1.0.1, built from commit abcdef0.",
      'On the page of published versions (link in the technical details, at the bottom of this page), version "web-v1.0.1" must name this same commit.',
    ]);
  });

  test("les commandes vérifient 1.0.1", () => {
    for (const lang of ["fr", "en"] as const) {
      const c = sub(lang, "commandes");
      expect(c.code?.[0]).toBe("v=1.0.1");
      expect(c.p?.join(" ")).toContain("1.0.1");
      expect(c.p?.join(" ")).not.toContain("1.0.0");
    }
  });
});
